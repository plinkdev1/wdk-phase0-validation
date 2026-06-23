// WDK Spark browser/Worker viability probe.
//
// Phase-0-style: each load-bearing step is timed and recorded, so even a
// partial result (e.g. bundles + boots + imports, but network to Spark
// operators is blocked in the sandbox) is captured as evidence rather than
// a bare throw.
//
// The wrapper has NO offline address-derivation path: getAccount(0) calls
// SparkWallet.getOrCreateWallet() (gRPC-web to Spark operators), and
// getAddress() calls wallet.getSparkAddress(). So this probes the real
// question: does the Spark SDK browser build bundle, boot in a Worker, and
// initialize a wallet.
import WalletManagerSpark from '@tetherto/wdk-wallet-spark';

type Step = { step: string; ok: boolean; ms: number; detail?: unknown; error?: string };

// BIP-39 canonical test vector — throwaway, never funded.
const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function summarize(v: unknown): unknown {
  if (typeof v === 'string') return v.length > 140 ? v.slice(0, 140) + '…' : v;
  if (typeof v === 'bigint') return v.toString() + 'n';
  if (v && typeof v === 'object') return `<${(v as object).constructor?.name || 'object'}>`;
  return v;
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout after ${ms}ms (${label})`)), ms)),
  ]);
}

async function timed<T>(step: string, fn: () => Promise<T> | T, steps: Step[], timeoutMs = 0): Promise<T> {
  const t0 = performance.now();
  try {
    const raw = fn();
    const r = timeoutMs ? await withTimeout(Promise.resolve(raw), timeoutMs, step) : await raw;
    steps.push({ step, ok: true, ms: +(performance.now() - t0).toFixed(1), detail: summarize(r) });
    return r as T;
  } catch (e: unknown) {
    const err = e as { stack?: string; message?: string };
    steps.push({ step, ok: false, ms: +(performance.now() - t0).toFixed(1), error: String(err?.message || err) , detail: err?.stack?.split('\n').slice(0, 4).join(' | ') });
    throw e;
  }
}

self.onmessage = async () => {
  const steps: Step[] = [];
  const result: Record<string, unknown> = { ua: navigator.userAgent, hasBuffer: typeof (globalThis as any).Buffer !== 'undefined' };
  try {
    // 1. Module import already happened at top-of-file (if we got here, the
    //    browser bundle for the Spark SDK loaded inside the Worker).
    steps.push({ step: 'import @tetherto/wdk-wallet-spark (top-level)', ok: true, ms: 0, detail: typeof WalletManagerSpark });

    // 2. Construct the manager (pure, no network).
    const wm = await timed(
      'new WalletManagerSpark(mnemonic, {MAINNET})',
      () => new WalletManagerSpark(MNEMONIC, { network: 'MAINNET', sparkscan: {} } as any),
      steps,
    );

    // 3. getAccount(0) → SparkWallet.getOrCreateWallet — the network gate.
    const account: any = await timed(
      'getAccount(0) → SparkWallet.getOrCreateWallet (gRPC-web)',
      () => (wm as any).getAccount(0),
      steps,
      30_000,
    );

    // 4. Derive Spark address.
    result.address = await timed('getAddress() → wallet.getSparkAddress()', () => account.getAddress(), steps, 20_000);

    // 5. Read balance (sparkscan REST path, plain fetch).
    result.balanceSats = (await timed('getBalance()', async () => (await account.getBalance()) as bigint, steps, 20_000)).toString() + 'n';
  } catch {
    // each failure already recorded in steps
  }
  result.steps = steps;
  self.postMessage(result);
};
