import * as Comlink from 'comlink';
import { mnemonicToAccount } from 'viem/accounts';
import type { TestResult } from '@wdk-phase0/shared';
import { PLASMA_TESTNET } from '@wdk-phase0/shared';

/**
 * Test 03 — Comlink Bridge.
 *
 * Wraps a sibling Worker with Comlink's typed RPC proxy. Validates:
 *   - Sequential calls succeed (5 in a row, latency measured per call)
 *   - Concurrent calls succeed via Promise.all (Comlink correlation, no deadlock)
 *   - Avg latency under 50ms (excluding init + first call which include WDK boot)
 *
 * Master Agent embedded checks (Session 01 ack of Test 03):
 *   - BigInt round-trip: getBalance() returns bigint; assert typeof === 'bigint'
 *     on the main thread to catch any Comlink proxy coercion.
 *   - Error propagation: deliberately call with an unregistered chain name;
 *     assert the rejection carries the worker's original error message.
 */

type WorkerApi = {
  init(args: { mnemonic: string; evmRpc: string; solanaRpc: string }): Promise<void>;
  call(method: string, params?: { chain?: string; index?: number }): Promise<unknown>;
  dispose(): Promise<void>;
};

const SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';

export async function runTest03(): Promise<TestResult> {
  const t0 = performance.now();
  const meta = { id: '03' as const, name: 'Comlink Bridge' };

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
    // Init
    const tInit = performance.now();
    await api.init({
      mnemonic,
      evmRpc: import.meta.env.PLASMA_TESTNET_RPC?.trim() || PLASMA_TESTNET.rpcUrl,
      solanaRpc: SOLANA_DEVNET_RPC,
    });
    const initMs = performance.now() - tInit;
    findings.push(`init: ${initMs.toFixed(0)}ms`);

    // Canary call — also serves as the "first call" baseline that we exclude
    // from the latency average (it includes WDK getAccount bootstrap).
    const expectedEvm = mnemonicToAccount(mnemonic).address;
    const tFirst = performance.now();
    const firstAddr = await api.call('account.getAddress', {
      chain: 'plasma-testnet',
      index: 0,
    });
    const firstMs = performance.now() - tFirst;
    findings.push(`first call (excluded from avg): ${firstMs.toFixed(1)}ms`);

    if (firstAddr !== expectedEvm) {
      failures.push(
        `EVM address mismatch via Comlink: got "${String(firstAddr)}", expected "${expectedEvm}"`
      );
    } else {
      findings.push('canary getAddress matches viem reference');
    }

    // Master Agent flag #1: BigInt round-trip via Comlink
    const balance = await api.call('account.getBalance', {
      chain: 'plasma-testnet',
      index: 0,
    });
    const balanceType = typeof balance;
    findings.push(`getBalance returned typeof "${balanceType}" (value: ${String(balance)})`);
    if (balanceType !== 'bigint') {
      failures.push(
        `BigInt coerced to ${balanceType} through Comlink — expected native bigint`
      );
    } else {
      findings.push('BigInt survives Comlink postMessage as native bigint');
    }

    // Five sequential calls — measure latency
    const seqLatencies: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      const addr = await api.call('account.getAddress', {
        chain: 'plasma-testnet',
        index: 0,
      });
      const lat = performance.now() - t;
      seqLatencies.push(lat);
      if (addr !== expectedEvm) {
        failures.push(`sequential call ${i + 1} returned wrong address: ${String(addr)}`);
      }
    }
    const seqAvg = seqLatencies.reduce((a, b) => a + b, 0) / seqLatencies.length;
    const seqMax = Math.max(...seqLatencies);
    findings.push(
      `sequential 5x getAddress: [${seqLatencies.map((l) => l.toFixed(1)).join(', ')}]ms ` +
        `avg=${seqAvg.toFixed(1)}ms max=${seqMax.toFixed(1)}ms`
    );
    if (seqAvg >= 50) {
      failures.push(`sequential avg latency ${seqAvg.toFixed(1)}ms >= 50ms spec target`);
    }

    // Five concurrent calls — Promise.all, validates Comlink correlation IDs
    const tConc = performance.now();
    const concResults = await Promise.all([
      api.call('account.getAddress', { chain: 'plasma-testnet', index: 0 }),
      api.call('account.getAddress', { chain: 'plasma-testnet', index: 0 }),
      api.call('account.getAddress', { chain: 'plasma-testnet', index: 0 }),
      api.call('account.getAddress', { chain: 'plasma-testnet', index: 0 }),
      api.call('account.getAddress', { chain: 'plasma-testnet', index: 0 }),
    ]);
    const concTotalMs = performance.now() - tConc;
    findings.push(`concurrent 5x getAddress: total ${concTotalMs.toFixed(0)}ms`);

    const allSame = concResults.every((a) => a === concResults[0]);
    if (!allSame) {
      failures.push(
        `concurrent calls returned different addresses — Comlink correlation likely broken: ${concResults
          .map((a) => String(a))
          .join(', ')}`
      );
    } else if (concResults[0] !== expectedEvm) {
      failures.push(
        `concurrent calls returned same but wrong address: ${String(concResults[0])}`
      );
    } else {
      findings.push('concurrent calls all returned correctly-correlated address');
    }

    // Master Agent flag #2: error propagation
    let errorMessage: string | null = null;
    try {
      await api.call('account.getAddress', {
        chain: 'nonexistent-chain-deliberate-throw',
        index: 0,
      });
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
    }
    if (errorMessage === null) {
      failures.push('worker did not reject on invalid chain — error not propagated');
    } else {
      findings.push(`error propagated to main thread: "${errorMessage}"`);
    }

    await api.dispose();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    failures.push(`uncaught test error: ${message}`);
  } finally {
    worker.terminate();
  }

  console.log('[test-03] findings:\n  ' + findings.join('\n  '));
  if (failures.length > 0) {
    console.log('[test-03] failures:\n  ' + failures.join('\n  '));
  }

  return {
    ...meta,
    status: failures.length === 0 ? 'pass' : 'fail',
    evidence:
      failures.length === 0
        ? findings.find((f) => f.startsWith('sequential 5x')) ?? 'all sub-checks passed'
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
