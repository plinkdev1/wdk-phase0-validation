import * as Comlink from 'comlink';
import { recoverTypedDataAddress } from 'viem';
import { buildTransferWithAuthorization, PLASMA_TESTNET } from '@wdk-phase0/shared';
import type { TestResult } from '@wdk-phase0/shared';

/**
 * Test 05 — EIP-712 / EIP-3009 typed-data signing.
 *
 * The strongest worklet-fidelity artifact for the M1 proposal (Master Agent
 * Session 01 §10). Proves the Worker can perform real cryptographic signing
 * work — not just key derivation, but EIP-712 typed-data signing of an
 * EIP-3009 TransferWithAuthorization payload that mirrors what Plasma's
 * zero-fee USDT relayer would consume in production.
 *
 * Signing happens inside the Worker via WDK's account.signTypedData (which
 * internally uses ethers's EIP-712 implementation). Recovery happens on the
 * main thread via viem's recoverTypedDataAddress. The cross-implementation
 * match (ethers sign ? viem recover ? original signer) is stronger evidence
 * than self-validating with WDK's verifyTypedData would be.
 *
 * Note: Domain values use PLASMA_MAINNET / PLASMA_USDT0 per the shared
 * builder, per Plasma docs. Test 05 does NOT submit to the relayer — only
 * validates signature shape and ecrecover correctness. Submission to a real
 * relayer is a Phase 1 concern (requires a server-side API key, out of
 * Phase 0 scope per spec §6).
 */

const SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';

type WorkerApi = {
  init(args: { mnemonic: string; evmRpc: string; solanaRpc: string }): Promise<void>;
  call(method: string, params?: { chain?: string; index?: number }): Promise<unknown>;
  eip3009_sign(args: {
    payload: ReturnType<typeof buildTransferWithAuthorization>;
  }): Promise<{ signature: string; signerAddress: string }>;
  dispose(): Promise<void>;
};

export async function runTest05(): Promise<TestResult> {
  const t0 = performance.now();
  const meta = { id: '05' as const, name: 'EIP-3009 Signing' };

  const mnemonic = import.meta.env.TEST_MNEMONIC?.trim();
  if (!mnemonic) {
    return {
      ...meta,
      status: 'fail',
      evidence: 'TEST_MNEMONIC missing from .env',
      durationMs: performance.now() - t0,
    };
  }

  const worker = new Worker(
    new URL('../workers/comlink-worker.ts', import.meta.url),
    { type: 'module' }
  );
  const api = Comlink.wrap<WorkerApi>(worker);

  const findings: string[] = [];
  const failures: string[] = [];

  try {
    await api.init({
      mnemonic,
      evmRpc: import.meta.env.PLASMA_TESTNET_RPC?.trim() || PLASMA_TESTNET.rpcUrl,
      solanaRpc: SOLANA_DEVNET_RPC,
    });

    // Query the worker for its actual EVM signer address. Used as `from` in
    // the payload (EIP-3009 contract execution requires from === recovered).
    const signerAddress = (await api.call('account.getAddress', {
      chain: 'plasma-testnet',
      index: 0,
    })) as `0x${string}`;
    findings.push(`worker signer address: ${signerAddress}`);

    // Build the EIP-3009 payload via the shared builder.
    // Random 32-byte nonce, default validity bracket (now-60s .. now+3600s),
    // 1 USDT0 (6 decimals = 1_000_000 raw units), dummy recipient.
    const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
    const nonceHex = ('0x' +
      Array.from(nonceBytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')) as `0x${string}`;

    const payload = buildTransferWithAuthorization({
      from: signerAddress,
      to: '0x0000000000000000000000000000000000000001' as `0x${string}`,
      valueRaw: 1_000_000n,
      nonce: nonceHex,
    });
    findings.push(
      `payload: TransferWithAuthorization from=${payload.message.from} to=${payload.message.to} value=${payload.message.value} nonce=${payload.message.nonce.slice(0, 14)}…`
    );

    // Sign in worker
    const tSign = performance.now();
    const { signature, signerAddress: workerReportedSigner } = await api.eip3009_sign({ payload });
    const signMs = performance.now() - tSign;
    findings.push(`signTypedData wall-clock (worker round-trip): ${signMs.toFixed(1)}ms`);
    findings.push(`signature: ${signature.slice(0, 20)}…${signature.slice(-10)} (length ${signature.length})`);

    if (workerReportedSigner.toLowerCase() !== signerAddress.toLowerCase()) {
      failures.push(
        `worker-reported signer (${workerReportedSigner}) != signer queried before signing (${signerAddress})`
      );
    }

    // Validate signature format: 0x + 130 hex chars = 65 bytes (r + s + v)
    if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) {
      failures.push(
        `signature shape invalid — expected 0x[a-fA-F0-9]{130}, got "${signature.slice(0, 30)}…" (length ${signature.length})`
      );
    } else {
      findings.push('signature shape valid (65-byte r+s+v hex, EIP-2098 non-compact)');
    }

    // Cross-implementation recovery: viem's recoverTypedDataAddress with the
    // same domain/types/message + worker-produced signature MUST return the
    // signer. This is the worklet-fidelity proof: ethers signing (in worker)
    // round-trips through viem recovery (on main thread) back to the
    // expected signer. Independent crypto implementations agree on the
    // EIP-712 typed-data hash.
    const tRecover = performance.now();
    const recovered = await recoverTypedDataAddress({
      domain: payload.domain,
      types: payload.types,
      primaryType: payload.primaryType,
      message: payload.message,
      signature: signature as `0x${string}`,
    });
    const recoverMs = performance.now() - tRecover;
    findings.push(`viem recoverTypedDataAddress wall-clock (main thread): ${recoverMs.toFixed(1)}ms`);
    findings.push(`recovered signer: ${recovered}`);

    if (recovered.toLowerCase() !== signerAddress.toLowerCase()) {
      failures.push(
        `signer mismatch — ethers signed as ${signerAddress}, viem recovered as ${recovered}. ` +
          `Cross-implementation EIP-712 hashing inconsistency.`
      );
    } else {
      findings.push(
        `? cross-implementation match: ethers signing (worker) ? viem recovery (main) ? original signer ${signerAddress}`
      );
    }

    await api.dispose();
  } catch (err) {
    failures.push(
      `uncaught test error: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    worker.terminate();
  }

  console.log('[test-05] findings:\n  ' + findings.join('\n  '));
  if (failures.length > 0) {
    console.log('[test-05] failures:\n  ' + failures.join('\n  '));
  }

  return {
    ...meta,
    status: failures.length === 0 ? 'pass' : 'fail',
    evidence:
      failures.length === 0
        ? findings.find((f) => f.startsWith('? cross-implementation match')) ?? 'all sub-checks passed'
        : failures[0],
    notes: [
      'FINDINGS:',
      ...findings.map((f) => '  • ' + f),
      ...(failures.length > 0
        ? ['', 'FAILURES:', ...failures.map((f) => '  ? ' + f)]
        : []),
    ].join('\n'),
    durationMs: performance.now() - t0,
  };
}
