/// <reference lib="webworker" />

import * as Comlink from 'comlink';
import WDK from '@tetherto/wdk';
import WalletManagerEvm from '@tetherto/wdk-wallet-evm';
import WalletManagerSolana from '@tetherto/wdk-wallet-solana';
import { PLASMA_TESTNET, createVault } from '@wdk-phase0/shared';
import { indexedDbVaultStorage } from '../lib/indexed-db-vault-storage';

// Phase 0 Comlink-wrapped worker. Hosts WDK (Tests 02, 03, 05) AND the vault
// prototype (Test 04). Same worker process verifies WebCrypto + IndexedDB +
// EIP-712 signing + WDK + Solana coexist — the shape Phase 1 wdk-web-core
// will hold.
//
// Note on EvmSigner type in eip3009_sign:
// wdk.getAccount returns IWalletAccountWithProtocols (abstract base across
// chains). EVM-specific methods like signTypedData live on WalletAccountEvm,
// which is the concrete runtime type for an EVM-registered chain. The local
// EvmSigner cast documents the runtime contract without pulling in WDK's
// private class type. Phase 1's wdk-web-core would expose a typed registry
// that obviates this cast.

let wdk: WDK | null = null;
const vault = createVault(indexedDbVaultStorage);

const api = {
  async init(args: {
    mnemonic: string;
    evmRpc: string;
    solanaRpc: string;
  }): Promise<void> {
    wdk = new WDK(args.mnemonic);
    wdk.registerWallet('plasma-testnet', WalletManagerEvm, {
      provider: args.evmRpc,
      chainId: PLASMA_TESTNET.chainId,
    });
    // @ts-expect-error TS2345 — pnpm private-field nominality. See
    // wallet-worker.ts file-level comment for the full diagnosis.
    wdk.registerWallet('solana-devnet', WalletManagerSolana, {
      provider: args.solanaRpc,
    });
  },

  async call(
    method: string,
    params: { chain?: string; index?: number } = {}
  ): Promise<unknown> {
    if (!wdk) {
      throw new Error('WDK not initialized — call init() first');
    }
    const index = params.index ?? 0;

    switch (method) {
      case 'account.getAddress': {
        if (!params.chain) {
          throw new Error(`Missing required param "chain" for method "${method}"`);
        }
        const account = await wdk.getAccount(params.chain, index);
        return account.getAddress();
      }
      case 'account.getBalance': {
        if (!params.chain) {
          throw new Error(`Missing required param "chain" for method "${method}"`);
        }
        const account = await wdk.getAccount(params.chain, index);
        return account.getBalance();
      }
      default:
        throw new Error(`Unknown method: "${method}"`);
    }
  },

  // EIP-712 / EIP-3009 typed-data signing (Test 05).
  async eip3009_sign(args: {
    payload: {
      domain: object;
      types: object;
      primaryType?: string;
      message: object;
    };
  }): Promise<{ signature: string; signerAddress: string }> {
    if (!wdk) {
      throw new Error('WDK not initialized — call init() first');
    }
    // Narrow to the EVM-specific signer surface — see file-level comment.
    type EvmSigner = {
      signTypedData(typedData: {
        domain: object;
        types: object;
        message: object;
      }): Promise<string>;
      getAddress(): Promise<string>;
    };
    const account = (await wdk.getAccount(
      'plasma-testnet',
      0
    )) as unknown as EvmSigner;
    // Explicitly pick the three fields WDK consumes — drops `primaryType`
    // from the viem-style builder rather than relying on structural typing.
    // Ethers infers the primary type from the single non-EIP712Domain key
    // in `types` automatically.
    const signature = await account.signTypedData({
      domain: args.payload.domain,
      types: args.payload.types,
      message: args.payload.message,
    });
    const signerAddress = await account.getAddress();
    return { signature, signerAddress };
  },

  // Vault API (Test 04) — flat methods for Comlink type ergonomics.
  async vault_store(args: { password: string; plaintext: string }): Promise<void> {
    await vault.store(args);
  },
  async vault_load(args: { password: string }): Promise<string> {
    return vault.load(args);
  },
  async vault_clear(): Promise<void> {
    await vault.clear();
  },
  async vault_tamper(): Promise<void> {
    await indexedDbVaultStorage.tamperCiphertext();
  },
  async vault_benchmark_kdf(args: { iterations: number }): Promise<number> {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const baseKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode('phase0-linearity-benchmark-password'),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const t0 = performance.now();
    await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: args.iterations },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    return performance.now() - t0;
  },

  async dispose(): Promise<void> {
    wdk?.dispose();
    wdk = null;
  },
};

Comlink.expose(api);
