import * as Comlink from 'comlink';
import type { TestResult } from '@wdk-phase0/shared';

/**
 * Test 04 — WebCrypto Vault Round-Trip.
 *
 * Validates the Phase 0 vault prototype (which is the Phase 1 wdk-web-core
 * Vault prototype, per Master Agent Session 01 §3) inside a dedicated Worker
 * via Comlink. Four verification paths:
 *
 *   1. Happy path — round-trip recovers original plaintext byte-for-byte.
 *   2. Wrong password — vault.load with wrong password MUST throw
 *      (AES-GCM auth tag rejection), never return scrambled garbage.
 *   3. Tampered ciphertext — flip a byte in stored ciphertext, vault.load
 *      with correct password MUST throw (AES-GCM auth tag rejection).
 *   4. PBKDF2 linearity check (Master Agent Test 04 §1 amendment) —
 *      benchmark deriveKey at 600k and 1.2M iterations; ratio must be in
 *      [1.7×, 2.3×] to confirm iterations are genuinely honored by
 *      WebCrypto (not silently capped or bypassed).
 *
 * Plus a wall-clock capture for PBKDF2 (informs Phase 1 unlock UX).
 */

type WorkerApi = {
  vault_store(args: { password: string; plaintext: string }): Promise<void>;
  vault_load(args: { password: string }): Promise<string>;
  vault_clear(): Promise<void>;
  vault_tamper(): Promise<void>;
  vault_benchmark_kdf(args: { iterations: number }): Promise<number>;
};

const PASSWORD = 'correct-horse-battery-staple-phase0-test-vault';
const WRONG_PASSWORD = 'wrong-password-deliberate-mismatch';
const PLAINTEXT =
  'phase 0 test plaintext — represents a 12-word mnemonic plus passphrase entropy 1234567890';

export async function runTest04(): Promise<TestResult> {
  const t0 = performance.now();
  const meta = { id: '04' as const, name: 'WebCrypto Vault Round-Trip' };

  const worker = new Worker(
    new URL('../workers/comlink-worker.ts', import.meta.url),
    { type: 'module' }
  );
  const api = Comlink.wrap<WorkerApi>(worker);

  const findings: string[] = [];
  const failures: string[] = [];

  try {
    // Ensure clean slate — previous test runs leave a blob in IDB across reloads.
    await api.vault_clear();

    // === Path 1: happy round-trip + PBKDF2 wall-clock ===
    const tStore = performance.now();
    await api.vault_store({ password: PASSWORD, plaintext: PLAINTEXT });
    const storeMs = performance.now() - tStore;
    findings.push(`vault.store wall-clock: ${storeMs.toFixed(0)}ms (PBKDF2-dominated)`);

    const tLoad = performance.now();
    const recovered = await api.vault_load({ password: PASSWORD });
    const loadMs = performance.now() - tLoad;
    findings.push(`vault.load wall-clock: ${loadMs.toFixed(0)}ms (PBKDF2-dominated)`);

    if (recovered !== PLAINTEXT) {
      failures.push(
        `plaintext mismatch on round-trip — recovered length ${recovered.length} vs original ${PLAINTEXT.length}`
      );
    } else {
      findings.push('round-trip recovers exact original plaintext (byte-identical)');
    }

    const avgPbkdf2 = (storeMs + loadMs) / 2;
    findings.push(`PBKDF2 avg wall-clock (store+load)/2: ${avgPbkdf2.toFixed(0)}ms`);
    if (avgPbkdf2 < 200) {
      findings.push(
        `PBKDF2 wall-clock under 200ms — fast hardware (Chrome WebCrypto with native acceleration). ` +
          `Linearity check below empirically confirms iterations are honored.`
      );
    } else if (avgPbkdf2 > 2000) {
      findings.push(
        `?? PBKDF2 slower than 2000ms — Phase 1 unlock UX needs loading indicator`
      );
    } else {
      findings.push('PBKDF2 wall-clock within Master Agent target band (200-2000ms)');
    }

    // === Path 2: wrong password rejection ===
    let wrongPwError: string | null = null;
    let wrongPwErrorName: string | null = null;
    try {
      await api.vault_load({ password: WRONG_PASSWORD });
    } catch (err) {
      wrongPwError = err instanceof Error ? err.message : String(err);
      wrongPwErrorName = err instanceof Error ? err.name : null;
    }
    if (wrongPwError === null) {
      failures.push(
        'CRITICAL SECURITY: wrong password did NOT throw — AES-GCM auth tag failed to reject. Vault unsafe.'
      );
    } else {
      findings.push(
        `wrong password rejected loud: ${wrongPwErrorName ?? 'Error'} — "${wrongPwError}" ` +
          `(empty message is WebCrypto spec-mandated to prevent side-channel leaks)`
      );
    }

    // === Path 3: tampered ciphertext rejection ===
    await api.vault_tamper(); // flips one byte in stored ciphertext
    let tamperedError: string | null = null;
    let tamperedErrorName: string | null = null;
    try {
      await api.vault_load({ password: PASSWORD });
    } catch (err) {
      tamperedError = err instanceof Error ? err.message : String(err);
      tamperedErrorName = err instanceof Error ? err.name : null;
    }
    if (tamperedError === null) {
      failures.push(
        'CRITICAL SECURITY: tampered ciphertext did NOT throw — AES-GCM auth tag failed. Vault unsafe.'
      );
    } else {
      findings.push(
        `tampered ciphertext rejected loud: ${tamperedErrorName ?? 'Error'} — "${tamperedError}"`
      );
    }

    // === Path 4: PBKDF2 linearity sanity check (Master Agent §1 amendment) ===
    // If WebCrypto silently capped iterations, scaling would not be linear.
    // 600k vs 1.2M must produce ~2× wall-clock to prove iterations honored.
    const t600k = await api.vault_benchmark_kdf({ iterations: 600_000 });
    const t1_2m = await api.vault_benchmark_kdf({ iterations: 1_200_000 });
    const ratio = t1_2m / t600k;
    findings.push(
      `PBKDF2 linearity benchmark: 600k=${t600k.toFixed(0)}ms, 1.2M=${t1_2m.toFixed(0)}ms, ratio=${ratio.toFixed(2)}×`
    );
    if (ratio < 1.7 || ratio > 2.3) {
      failures.push(
        `PBKDF2 linearity broken — ratio ${ratio.toFixed(2)}× outside expected [1.7, 2.3]. ` +
          `Iteration count may not be honored by WebCrypto — escalate as potential security finding.`
      );
    } else {
      findings.push(
        `? PBKDF2 600k iterations verified honored (linear scaling: ${ratio.toFixed(2)}× within [1.7, 2.3])`
      );
    }

    // Cleanup
    await api.vault_clear();
    findings.push('vault.clear succeeded — blob deleted');
  } catch (err) {
    failures.push(
      `uncaught test error: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    worker.terminate();
  }

  console.log('[test-04] findings:\n  ' + findings.join('\n  '));
  if (failures.length > 0) {
    console.log('[test-04] failures:\n  ' + failures.join('\n  '));
  }

  return {
    ...meta,
    status: failures.length === 0 ? 'pass' : 'fail',
    evidence:
      failures.length === 0
        ? findings.find((f) => f.startsWith('? PBKDF2 600k')) ?? 'all sub-checks passed'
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
