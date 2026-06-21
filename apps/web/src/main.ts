import { runTest01 } from './tests/01-wdk-main-thread';
import { runTest02 } from './tests/02-wdk-web-worker';
import { runTest03 } from './tests/03-comlink-bridge';
import { runTest04 } from './tests/04-webcrypto-vault';
import { runTest05 } from './tests/05-eip3009-signing';
import { runTest06 } from './tests/06-x402-payments';
import { renderResult } from './lib/runner';

console.log('[phase0] harness boot � main thread ready');

const app = document.getElementById('app');
if (!app) {
  throw new Error('No #app element found in index.html');
}

const results = document.createElement('section');
results.id = 'results';
app.appendChild(results);

async function runAll() {
  for (const [label, fn] of [
    ['Test 01 (WDK main-thread canary)', runTest01],
    ['Test 02 (WDK in Web Worker, EVM + Solana)', runTest02],
    ['Test 03 (Comlink Bridge � sequential, concurrent, BigInt, error propagation)', runTest03],
    ['Test 04 (WebCrypto Vault � round-trip + wrong-pw + tampered-ciphertext + linearity)', runTest04],
    ['Test 05 (EIP-3009 Signing � ethers sign in worker ? viem recover on main)', runTest05],
    ['Test 06 (x402 Payments � sign EIP-3009 authorization, encode X-PAYMENT, verify)', runTest06],
  ] as const) {
    const s = document.createElement('p');
    s.textContent = `Running ${label}�`;
    results.appendChild(s);
    const r = await fn();
    s.remove();
    renderResult(r, results);
    console.log(`[${r.id}]`, JSON.stringify(r, null, 2));
  }
}

runAll().catch((err: unknown) => {
  console.error('[main] uncaught:', err);
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error && err.stack ? err.stack : undefined;
  renderResult(
    {
      id: '01',
      name: 'Test runner UNCAUGHT',
      status: 'fail',
      evidence: message,
      notes: stack,
    },
    results
  );
});
