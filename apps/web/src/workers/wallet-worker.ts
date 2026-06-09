/// <reference lib="webworker" />

import WDK from '@tetherto/wdk';
import WalletManagerEvm from '@tetherto/wdk-wallet-evm';
import WalletManagerSolana from '@tetherto/wdk-wallet-solana';
import { PLASMA_TESTNET } from '@wdk-phase0/shared';

// Phase 0 wallet worker for Test 02.
// Raw postMessage protocol — Test 03 will wrap a sibling worker with Comlink.
// Validates that WDK + EVM module + Solana module all initialize and operate
// correctly inside a dedicated Web Worker, including the Buffer polyfill
// propagating from the vite-plugin-node-polyfills config.
//
// Note on the @ts-expect-error below:
// `@tetherto/wdk`, `@tetherto/wdk-wallet-evm`, and `@tetherto/wdk-wallet-solana`
// each ship their own copy of `@tetherto/wdk-wallet` (the base class). pnpm
// does not dedupe these into a single shared instance, so TypeScript treats
// the private `_seed` field declared by each copy as nominally distinct.
// `WalletManagerEvm` happens to align with `@tetherto/wdk`'s parent class;
// `WalletManagerSolana` does not, by accident of resolution order. Runtime
// behavior is unaffected. Worth flagging upstream — fixing peer-dep
// declarations in the @tetherto wallet packages would resolve this cleanly.

interface RunMessage {
  type: 'run';
  mnemonic: string;
  evmRpc: string;
  solanaRpc: string;
}

type Phase =
  | 'init'
  | 'register-evm'
  | 'register-solana'
  | 'getAccount-evm'
  | 'getAddress-evm'
  | 'getBalance-evm'
  | 'getAccount-solana'
  | 'getAddress-solana';

self.addEventListener('message', async (e: MessageEvent<RunMessage>) => {
  if (e.data?.type !== 'run') return;

  let wdk: WDK | null = null;
  let phase: Phase = 'init';

  try {
    const t0 = performance.now();

    wdk = new WDK(e.data.mnemonic);

    phase = 'register-evm';
    wdk.registerWallet('plasma-testnet', WalletManagerEvm, {
      provider: e.data.evmRpc,
      chainId: PLASMA_TESTNET.chainId,
    });

    phase = 'register-solana';
    // @ts-expect-error TS2345 — WalletManagerSolana extends a separate copy
    // of WalletManager than WDK's resolved instance; structurally compatible,
    // nominally distinct private fields. See file-level comment above.
    wdk.registerWallet('solana-devnet', WalletManagerSolana, {
      provider: e.data.solanaRpc,
    });

    const bootMs = performance.now() - t0;

    phase = 'getAccount-evm';
    const evmAccount = await wdk.getAccount('plasma-testnet', 0);

    phase = 'getAddress-evm';
    const evmAddress = await evmAccount.getAddress();

    // getBalance is the spec's Test 02 step — also implicitly exercises
    // Plasma testnet RPC, doubling as a partial Test 06 signal.
    phase = 'getBalance-evm';
    const evmBalance = await evmAccount.getBalance();

    phase = 'getAccount-solana';
    const solanaAccount = await wdk.getAccount('solana-devnet', 0);

    phase = 'getAddress-solana';
    const solanaAddress = await solanaAccount.getAddress();

    const totalMs = performance.now() - t0;

    self.postMessage({
      type: 'result',
      ok: true,
      bootMs,
      totalMs,
      evmAddress,
      evmBalanceWeiStr: evmBalance.toString(),
      solanaAddress,
    });
  } catch (err) {
    self.postMessage({
      type: 'result',
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
      phase,
    });
  } finally {
    try {
      wdk?.dispose();
    } catch {
      // ignore dispose errors
    }
  }
});
