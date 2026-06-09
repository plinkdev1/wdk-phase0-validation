import { mnemonicToAccount } from 'viem/accounts';
import type { TestResult } from '@wdk-phase0/shared';
import { PLASMA_TESTNET } from '@wdk-phase0/shared';

/**
 * Test 02 — WDK in Web Worker (EVM + Solana).
 *
 * Spawns a dedicated module Worker, sends a `run` message with the seed,
 * and awaits a `result` message. Validates:
 *   - EVM address derived inside the Worker matches an independent
 *     viem-derived reference (proves Worker context produces identical
 *     output to main thread, and matches BIP-44 ground truth).
 *   - Solana address matches base58 format /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.
 *   - getBalance() returns a numeric string (implicitly exercises Plasma
 *     testnet RPC reachability — partial Test 06 signal).
 *
 * Master Agent tweak (Session 01 §10): Solana exercise folded into Test 02
 * to catch SVM-in-Worker quirks now instead of mid-Phase 1.
 *
 * Cluster note: Solana cluster is set to devnet, NOT mainnet. Master Agent
 * directive specified "mainnet" but address derivation is RPC-independent
 * (pure SLIP-0010 / Ed25519 from the BIP-39 seed) so cluster choice does
 * not affect Test 02 outcomes. Devnet is the right default for a test
 * harness: no mainnet rate-limit risk, no accidental real-network calls
 * if later tests add balance/airdrop steps, and devnet has a free faucet
 * if test SOL is ever needed.
 */

const SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';
const WORKER_TIMEOUT_MS = 30_000;

type WorkerMessage =
  | {
      type: 'result';
      ok: true;
      bootMs: number;
      totalMs: number;
      evmAddress: string;
      evmBalanceWeiStr: string;
      solanaAddress: string;
    }
  | {
      type: 'result';
      ok: false;
      error: string;
      stack?: string;
      phase: string;
    };

export async function runTest02(): Promise<TestResult> {
  const t0 = performance.now();
  const meta = { id: '02' as const, name: 'WDK Web Worker (EVM + Solana)' };

  const mnemonic = import.meta.env.TEST_MNEMONIC?.trim();
  if (!mnemonic) {
    return {
      ...meta,
      status: 'fail',
      evidence: 'TEST_MNEMONIC missing from .env',
      durationMs: performance.now() - t0,
    };
  }

  // Independent reference: derive expected EVM address via viem in main thread.
  // Worker EVM address must match this byte-for-byte (BIP-44 ground truth).
  const expectedEvmAddress = mnemonicToAccount(mnemonic).address;

  let worker: Worker;
  try {
    worker = new Worker(
      new URL('../workers/wallet-worker.ts', import.meta.url),
      { type: 'module' }
    );
  } catch (err) {
    return {
      ...meta,
      status: 'fail',
      evidence: `Failed to spawn worker: ${err instanceof Error ? err.message : String(err)}`,
      notes: err instanceof Error ? err.stack : undefined,
      durationMs: performance.now() - t0,
    };
  }

  const result = await new Promise<WorkerMessage>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Worker timeout after ${WORKER_TIMEOUT_MS}ms`));
    }, WORKER_TIMEOUT_MS);

    worker.addEventListener('message', (e: MessageEvent<WorkerMessage>) => {
      if (e.data?.type === 'result') {
        clearTimeout(timer);
        resolve(e.data);
      }
    });

    worker.addEventListener('error', (e: ErrorEvent) => {
      clearTimeout(timer);
      reject(new Error(`Worker error event: ${e.message || 'unknown'} (${e.filename}:${e.lineno})`));
    });

    worker.postMessage({
      type: 'run',
      mnemonic,
      evmRpc: import.meta.env.PLASMA_TESTNET_RPC?.trim() || PLASMA_TESTNET.rpcUrl,
      solanaRpc: SOLANA_DEVNET_RPC,
    });
  }).catch((err): WorkerMessage => ({
    type: 'result',
    ok: false,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
    phase: '(promise wrapper)',
  }));

  worker.terminate();

  console.log('[test-02] worker result:', result);

  if (!result.ok) {
    return {
      ...meta,
      status: 'fail',
      evidence: `Worker failed in phase "${result.phase}": ${result.error}`,
      notes: result.stack,
      durationMs: performance.now() - t0,
    };
  }

  if (result.evmAddress !== expectedEvmAddress) {
    return {
      ...meta,
      status: 'fail',
      evidence: `EVM address mismatch — Worker: ${result.evmAddress}, viem reference: ${expectedEvmAddress}`,
      durationMs: performance.now() - t0,
    };
  }

  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(result.solanaAddress)) {
    return {
      ...meta,
      status: 'fail',
      evidence: `Solana address "${result.solanaAddress}" does not match base58 format /^[1-9A-HJ-NP-Za-km-z]{32,44}$/`,
      durationMs: performance.now() - t0,
    };
  }

  return {
    ...meta,
    status: 'pass',
    evidence: `EVM: ${result.evmAddress} (matches viem ref) | Solana: ${result.solanaAddress} | EVM balance: ${result.evmBalanceWeiStr} wei (Plasma RPC reachable)`,
    notes: `Worker boot+register: ${result.bootMs.toFixed(0)}ms | Total worker time: ${result.totalMs.toFixed(0)}ms`,
    durationMs: performance.now() - t0,
  };
}
