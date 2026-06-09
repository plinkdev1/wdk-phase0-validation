import WDK from '@tetherto/wdk';
import WalletManagerEvm from '@tetherto/wdk-wallet-evm';
import { validateMnemonic, wordlists } from 'bip39';
import { PLASMA_TESTNET } from '@wdk-phase0/shared';
import type { TestResult } from '@wdk-phase0/shared';

async function sha256First16Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

/**
 * Test 01 — WDK in Main Thread, instrumented for "valid in Node, invalid in browser"
 * diagnostic. Logs:
 *   - SHA-256 of trimmed mnemonic (to compare with Node-side check-mnemonic.mjs)
 *   - bip39 wordlist sanity (count must be 2048; first/last entries)
 *   - per-word browser-side wordlist check
 */
export async function runTest01(): Promise<TestResult> {
  const t0 = performance.now();
  const meta = { id: '01' as const, name: 'WDK Main Thread' };

  const rawMnemonic = import.meta.env.TEST_MNEMONIC;
  const trimmedMnemonic = rawMnemonic?.trim();

  // bip39 wordlist sanity
  const wlEnglish = wordlists.english;
  const wlInfo = {
    count: wlEnglish?.length ?? 0,
    first: wlEnglish?.[0],
    last: wlEnglish?.[2047],
  };
  console.log('[test-01] bip39 wordlist sanity:', wlInfo);

  if (!trimmedMnemonic) {
    return {
      ...meta,
      status: 'fail',
      evidence: 'TEST_MNEMONIC missing from .env',
      durationMs: performance.now() - t0,
    };
  }

  // Browser SHA-256 of the trimmed mnemonic — compare with Node side
  const sha = await sha256First16Hex(trimmedMnemonic);

  // Per-word check, browser-side
  const words = trimmedMnemonic.split(/\s+/).filter(Boolean);
  const perWord = words.map((w, i) => ({
    i: i + 1,
    len: w.length,
    inList: wlEnglish?.includes(w) ?? false,
  }));
  console.log('[test-01] per-word browser check:', perWord);

  const bip39Valid = validateMnemonic(trimmedMnemonic);

  const diag = {
    sha256_first16: sha,
    wordlist_count: wlInfo.count,
    wordlist_first: wlInfo.first,
    wordlist_last: wlInfo.last,
    word_count: words.length,
    all_words_in_list: perWord.every((w) => w.inList),
    bip39Valid,
  };
  console.log('[test-01] diagnostic:', diag);

  if (!bip39Valid) {
    return {
      ...meta,
      status: 'fail',
      evidence: 'TEST_MNEMONIC fails BIP-39 validation in browser',
      notes: JSON.stringify(diag, null, 2),
      durationMs: performance.now() - t0,
    };
  }

  const rpcUrl = import.meta.env.PLASMA_TESTNET_RPC?.trim() || PLASMA_TESTNET.rpcUrl;
  let wdk: WDK | null = null;
  try {
    wdk = new WDK(trimmedMnemonic);
    wdk.registerWallet('plasma-testnet', WalletManagerEvm, {
      provider: rpcUrl,
      chainId: PLASMA_TESTNET.chainId,
    });
    const account = await wdk.getAccount('plasma-testnet', 0);
    const address = await account.getAddress();

    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return {
        ...meta,
        status: 'fail',
        evidence: `Address "${address}" does not match EVM format`,
        notes: JSON.stringify(diag, null, 2),
        durationMs: performance.now() - t0,
      };
    }

    return {
      ...meta,
      status: 'pass',
      evidence: `Derived address: ${address}`,
      notes: `RPC: ${rpcUrl}\nDiag: ${JSON.stringify(diag)}`,
      durationMs: performance.now() - t0,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ...meta,
      status: 'fail',
      evidence: message,
      notes: JSON.stringify(diag, null, 2),
      durationMs: performance.now() - t0,
    };
  } finally {
    try { wdk?.dispose(); } catch { /* ignore */ }
  }
}
