# WDK Phase 0 Validation Report

**Date:** 2026-05-16
**Dev Agent session:** 01
**Environment:** Windows · Node v22.22.1 · pnpm 10.15.1 · Chrome + Brave (Chromium)
**Validation repo:** https://github.com/plinkdev1/wdk-phase0-validation
**Git state at session close:** 11 commits on `develop`, `main` intentionally untouched (merge gate sits with Master Agent's session-close approval)

## Executive Summary

Phase 0 validated WDK's viability for browser-class JS contexts across five load-bearing functional tests (01–05), one polyfill audit deliverable (08), and one MV3 service-worker integration test (09). **7 of 9 tests passed**, 1 partial (06 — signal banked through Test 02), 1 skipped with cause (07 — faucet unavailable). Every M1 proposal load-bearing architectural claim now has a passing Phase 0 test backing it. Six doc-gold findings captured for proactive disclosure to Tether's WDK team.

## 1. Pinned Versions

### `@tetherto/*` (pinned exact — no version ranges)
- `@tetherto/wdk@1.0.0-beta.9`
- `@tetherto/wdk-wallet-evm@1.0.0-beta.12`
- `@tetherto/wdk-wallet-solana@1.0.0-beta.8`

### Critical runtime dependencies
- `viem@^2.21.0`
- `comlink@^4.4.1` (pinned at session close — was `latest` during dev)
- `bip39@^3.1.0`
- `sodium-javascript@^0.8.0`
- `buffer@^6.0.3` · `process@^0.11.10` · `stream-browserify@^3.0.0`

### Build dependencies
- `vite@^5.4.0` (resolved 5.4.21)
- `vite-plugin-node-polyfills@^0.22.0`
- `@crxjs/vite-plugin@^2.0.0-beta.21` (apps/extension only)
- `typescript@^5.5.0`

For exact resolved versions of the full transitive tree, see `pnpm-lock.yaml`.

## 2. Test Results

| # | Test | Status | Evidence | Notes |
|---|---|---|---|---|
| 01 | WDK Main Thread | ✅ Pass | `0x1d02850cdDD0A9e4A89809077419d6afdA398048` matches viem BIP-44 derivation byte-for-byte | 77ms; F-BIP39-01 surfaced + mitigated |
| 02 | WDK Web Worker (EVM + Solana) | ✅ Pass | EVM addr identical to main thread; Solana `97yQUAdzXG9icqvRYCADaMNfmmh7dzYmVvDosEZd7wYH` valid base58; Plasma RPC reachable (getBalance=0 wei) | 43ms boot+register; F-WDK-03/04, F-POLYFILL-01/02 |
| 03 | Comlink Bridge | ✅ Pass | Sequential 5× avg 0.1ms (target <50ms), concurrent 5× total 0ms, BigInt native typeof, error message verbatim | Comlink PRD-locked as Phase 1 message-bus |
| 04 | WebCrypto Vault Round-Trip | ✅ Pass | Round-trip byte-identical; wrong-pw + tampered ciphertext both reject `OperationError`; PBKDF2 linearity 1.99× (600k vs 1.2M) | F-WEBCRYPTO-01, F-VAULT-01 |
| 05 | EIP-3009 Signing | ✅ Pass | Cross-impl: ethers signing in worker → viem `recoverTypedDataAddress` on main → byte-identical signer | M1 §5.3 worklet-fidelity claim now empirically backed; F-WDK-05/06 |
| 06 | Plasma RPC Reachability | ⚠️ Partial | `getBalance` from Test 02 returned 0 wei (RPC reachable); no standalone test run | Partial signal sufficient for Phase 0 — Phase 1 product exercises RPC continuously |
| 07 | Plasma XPL Transfer | ⏭️ Skipped | 4 faucet options blocked (gas.zip disabled · QuickNode needs mainnet ETH · Chainlink dispenses LINK not XPL · Chainstack needs 0.08 mainnet ETH) | Master Agent accepted skip; no real-value commitments needed |
| 08 | Polyfill Audit | ✅ Pass | §3 fully populated with Vite working recipe + Next.js webpack-translation recipe + dead-end list | F-POLYFILL-01/02 consolidated |
| 09 | MV3 Service Worker | ✅ Pass | WDK in MV3 SW: 86ms cold init, EVM addr survives SW termination via `chrome.storage.local` cache restore | F-MV3-01, F-MV3-02 — two new architectural findings |

**Legend:** ⬜ Not started · ✅ Pass · ❌ Fail · ⚠️ Pass with caveats · ⏭️ Skipped

## 3. Polyfill Audit (Test 08)

**Status:** ✅ Pass — full recipe validated across Tests 01-05 on Vite + Web Worker context.

### 3.1 Findings

Three findings emerged from Tests 01-05 polyfill discovery (full detail in `07_PHASE_0_FINDINGS_LIVING_DOC.md`):

- **F-POLYFILL-01 — `sodium-javascript` must be an explicit dependency.** `@tetherto/wdk-wallet-evm`'s memory-safe signing key path (`@tetherto/wdk-wallet-evm/src/memory-safe/signing-key.js`) imports `sodium-universal`, which has `sodium-javascript` as an optional peer. Without it, the EVM wallet manager throws on construction. Fix: `pnpm --filter web add sodium-javascript`.

- **F-POLYFILL-02 — Buffer/global/process polyfills required (Vite + Web Worker).** `bip39.mnemonicToEntropy` calls `Buffer.from(entropyBytes)` internally. Without the global `Buffer` polyfill, this throws `ReferenceError: Buffer is not defined`, which `bip39.validateMnemonic` silently swallows in a try/catch and returns `false` — surfacing as a confusing "invalid mnemonic" error for valid 12-word mnemonics. Fix: `vite-plugin-node-polyfills` with `{ globals: { Buffer: true, global: true, process: true }, protocolImports: true }`.

- **F-BIP39-01 cross-reference — bip39 silent-failure trap.** The polyfill recipe is non-optional precisely because the BIP-39 library swallows `ReferenceError: Buffer is not defined` inside `validateMnemonic`. Without the Buffer polyfill, valid mnemonics report as invalid with no actionable error. This is doc-gold #1 for Phase 1 troubleshooting docs and a proactive disclosure candidate for Tether's WDK team.

### 3.2 Working recipe — Vite (apps/web)

`apps/web/vite.config.ts` (excerpt):

```typescript
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig({
  envDir: '../../',
  envPrefix: ['VITE_', 'TEST_', 'WDK_', 'PLASMA_'],
  plugins: [
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
      protocolImports: true,
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true },
});
```

`apps/web/package.json` runtime dependencies that constitute the rest of the recipe:

```jsonc
{
  "@tetherto/wdk": "1.0.0-beta.9",
  "@tetherto/wdk-wallet-evm": "1.0.0-beta.12",
  "@tetherto/wdk-wallet-solana": "1.0.0-beta.8",
  "sodium-javascript": "^0.8.0",
  "buffer": "^6.0.3",
  "process": "^0.11.10",
  "stream-browserify": "^3.0.0",
  "bip39": "^3.1.0",
  "comlink": "^4.4.1",
  "viem": "^2.21.0",
  "@noble/curves": "*",
  "@noble/hashes": "*"
}
```

**Validated against:** Tests 01 (main thread), 02 (Web Worker, EVM + Solana), 03 (Comlink Bridge), 04 (WebCrypto Vault), 05 (EIP-3009 Signing). Production build clean, all 5 tests pass on Chrome.

### 3.3 Next.js webpack-translation recipe (Phase 1 Template Wallet)

Phase 1's Next.js Template Wallet must reproduce the same polyfill envelope using webpack. Equivalent `next.config.js`:

```javascript
const webpack = require('webpack');

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.plugins.push(
        new webpack.ProvidePlugin({
          Buffer: ['buffer', 'Buffer'],
          process: 'process/browser',
        })
      );
      config.resolve.fallback = {
        ...config.resolve.fallback,
        buffer: require.resolve('buffer/'),
        process: require.resolve('process/browser'),
        stream: require.resolve('stream-browserify'),
        fs: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
```

**Translation mapping (Vite → webpack):**

| Vite plugin option | webpack equivalent | Notes |
|---|---|---|
| `globals: { Buffer: true }` | `ProvidePlugin({ Buffer: ['buffer', 'Buffer'] })` | Same effect: `Buffer` available globally |
| `globals: { process: true }` | `ProvidePlugin({ process: 'process/browser' })` | Next.js 15+ may require `'process/browser.js'` explicitly |
| `globals: { global: true }` | Not needed | `globalThis` is universal in modern browsers |
| `protocolImports: true` | `resolve.fallback` mappings | Manual mapping per Node module |

### 3.4 MV3 service worker recipe (Phase 1 Browser Extension) — NEW from Test 09

Critical: the apps/web recipe does NOT transparently work in the MV3 SW context. F-MV3-01 surfaced during Test 09: `vite-plugin-node-polyfills`'s chunk-injection hook does not visit `@crxjs/vite-plugin`'s synthetic SW entry. Two additional steps required:

**Step 1 — `apps/extension/src/polyfill-globals.ts` (side-effect module):**
```typescript
import { Buffer } from 'buffer';
import process from 'process';
(globalThis as { Buffer?: typeof Buffer }).Buffer = Buffer;
(globalThis as { process?: typeof process }).process = process;
(globalThis as { global?: typeof globalThis }).global = globalThis;
```

**Step 2 — Import it FIRST in `background.ts`:**
```typescript
import './polyfill-globals';  // MUST be first
import WDK from '@tetherto/wdk';
// ... rest of imports
```

ES module evaluation order guarantees the side-effect module's body runs before any subsequent import is evaluated, including the WDK module tree that depends on `Buffer` on globalThis. Cannot use dynamic-import bootstrap — Chrome's MV3 contract requires `chrome.runtime.onMessage` listeners be registered synchronously at top-level SW evaluation.

**Step 3 — Allow WASM in MV3 manifest CSP (F-MV3-02):**
```typescript
content_security_policy: {
  extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
}
```

Required because WDK transitively loads three WASM-using hash libraries (`blake2b-wasm`, `sha256-wasm`, `sha512-wasm`) via the `sodium-universal → sodium-javascript` chain. The `blake2b@2.1.4` wrapper probes WASM support synchronously at module-load by calling `WebAssembly.Module()`, which throws under MV3's default CSP. `'wasm-unsafe-eval'` is Chrome's sanctioned source for WASM in extension contexts.

### 3.5 Worker context propagation (verified in Test 02)

`vite-plugin-node-polyfills` propagates Buffer/global/process globals to dedicated Web Worker chunks **automatically** — no per-context configuration required. Verified empirically in Test 02. (This propagation does NOT extend to MV3 SW entries built by `@crxjs/vite-plugin` — see §3.4.)

### 3.6 What we tried that turned out unnecessary

To save Phase 1 cycles, dead-end list:

- **`crypto-browserify`** — not needed. WebCrypto (`crypto.subtle`) is universally available across browser main thread, Web Worker, and MV3 service worker. WDK's vault module uses WebCrypto directly (Test 04 confirms 600k PBKDF2 iterations honored via hardware acceleration).
- **`assert`, `path`, `url` polyfills** — not imported on WDK's default export path. Required only by the `bare` export condition (Pear/Bare runtime), which the browser path does not select. See F-WDK-03.
- **`bare-crypto`, `bare-tls`** — same as above. Live behind `./bare.js` in WDK's package exports. Default browser resolution skips them entirely.
- **Custom `crypto.randomFillSync` shim** — modern WebCrypto's `crypto.getRandomValues` is what `bip39` actually uses on the browser path. No shim required.
- **Custom keccak256 module** — viem and ethers both ship their own keccak256 implementations.
- **`tls`, `net`, `dns` polyfills** — declined with `false` fallbacks. Not reachable on the WDK default path. Explicit `false` prevents webpack from emitting "module not found" warnings during build.

### 3.7 Version sensitivity

The recipe was validated against the dependency versions in §3.2. General guidance for Phase 1:

- `vite-plugin-node-polyfills` — minor/patch updates likely safe; major-version updates re-test against Tests 01-05.
- `sodium-javascript@^0.8.0` — version validated; no immediate plan to update.
- `buffer`, `process`, `stream-browserify` — stable, well-trodden polyfills; updates extremely unlikely to break.
- `@tetherto/wdk-*` packages — at beta. Track Tether's release cadence. Each new beta should re-run Tests 01-05 to catch interface drift (the `registerWallet` rename caught in Session 01 is precedent).

## 4. Bundle Size Observations

### apps/web (Tests 01-05, full WDK + EVM + Solana + Comlink)
| Asset | Raw | Gzip |
|---|---|---|
| Main bundle | 720 KB | 273 KB |
| `wallet-worker` chunk (Test 02) | 710 KB | — |
| `comlink-worker` chunk (Tests 03/05) | 716 KB | — |

**Modules transformed:** 775. Solana module accounts for ~99 modules / +81 KB gzipped over the EVM-only baseline (compare apps/extension below).

### apps/extension (Test 09, EVM-only MV3 service worker)
| Asset | Raw | Gzip |
|---|---|---|
| SW bundle (`background.ts-*.js`) | 626 KB | 237 KB |
| Popup bundle | 2.3 KB | 1.2 KB |
| `service-worker-loader.js` (@crxjs stub) | 0.05 KB | — |
| Rendered `manifest.json` | 0.49 KB | — |

**Modules transformed:** 357. ~420 fewer than apps/web due to: no Solana, no Comlink, no viem in the SW.

### Phase 1 implications (F-BUNDLE-01)
The MV3 service worker bundle at 626 KB is well above Chrome's recommended SW size for fast cold-start. Each cold spawn requires parsing 626 KB of JS. Phase 1 browser extension **must** code-split per chain module (lazy-load Solana, etc.) to keep the SW boot path lean. Dynamic-import per chain module is therefore a Phase 1 architecture requirement, not optional optimization.

## 5. Surprises & Unknowns (Findings Banked)

Twelve findings captured across the session. Full stable-ID detail in `07_PHASE_0_FINDINGS_LIVING_DOC.md`. Summary by impact category:

### Doc-gold findings (6) — proactive Tether disclosure candidates
- **F-BIP39-01** — bip39 silent failure trap (Buffer ReferenceError swallowed inside `validateMnemonic`, surfaces as false "invalid mnemonic")
- **F-WDK-02** — Standard BIP-44 address parity (m/44'/60'/0'/0/0 — WDK/ethers/viem all derive byte-identical)
- **F-WDK-03** — WDK conditional exports (`default` vs `bare`) — browser path correctly avoids `bare-crypto`/`bare-tls`
- **F-WDK-04** — pnpm private-field nominality (registering Solana wallet manager requires `@ts-expect-error`; upstream fix: move `@tetherto/wdk-wallet` to peerDependencies)
- **F-VAULT-01** — WebCrypto `OperationError` has empty message by spec (Phase 1 UX must collapse wrong-pw + tampered into single generic error message; cannot distinguish them by design)
- **F-MV3-02** — WDK transitively requires WebAssembly (`blake2b-wasm` + `sha256-wasm` + `sha512-wasm` via `sodium-universal → sodium-javascript`). MV3 manifest must include `'wasm-unsafe-eval'` CSP source.

### Architecture findings (3) — Phase 1 architectural items
- **F-WDK-05/06** — `wdk.getAccount(chain, index)` returns abstract `IWalletAccountWithProtocols`, doesn't narrow to chain-specific concrete type. Tests 05 and 09 each needed a local `EvmSigner` cast. Phase 1 wdk-web-core needs a typed registry.
- **F-MV3-01** — `vite-plugin-node-polyfills` auto-injection does not visit `@crxjs/vite-plugin`'s SW entry (separate rollup input). Phase 1 browser extension needs explicit `polyfill-globals.ts` side-effect module imported FIRST in SW entry.
- **F-BUNDLE-01** — Solana module adds ~99 modules / +81 KB gzipped to bundle. Phase 1 needs lazy-load per chain module (mandatory, not optional).

### Performance findings (1)
- **F-WEBCRYPTO-01** — Chrome PBKDF2-SHA256 is hardware-accelerated; 600k iterations complete in ~100ms (linearity 1.99× empirically verified at 600k vs 1.2M, proving iterations are honored not capped). Phase 1 unlock UX needs adaptive spinner (threshold >300ms measured), not unconditional spinner.

### Operational findings (2)
- **Spec count drift** — Spec §4 heading reads "Eight Validations" but §5.4 template defines 9 tests. Master Agent confirmed 9 is canonical for Session 01. Future spec versions should correct the heading.
- **`comlink: "latest"`** — was set during scaffold; pinned to `^4.4.1` at session close to avoid silent updates.

## 6. Recommended ADR Updates

Living findings doc tracks 11 ADR candidates for Phase 1. Master Agent drafts these at Phase 1 kickoff.

### From original PRDs (preserve, refine if needed)
- ADR-001 through ADR-007 (original Phase 1 architectural decisions)

### New from Phase 0 findings
- **ADR-008 — Polyfill recipe codification per framework.** Vite for apps/web prototype (validated). Webpack for Next.js Template Wallet (translation recipe documented). Explicit polyfill-globals.ts + `'wasm-unsafe-eval'` CSP for MV3 SW (Test 09 finding).
- **ADR-009 — BIP-44 address parity locked.** Use m/44'/60'/0'/0/0 as the standard derivation path. Verified equivalence across WDK/ethers/viem.
- **ADR-010 — Comlink as Phase 1 message-bus.** Locked after Test 03 demonstrated sub-1ms steady-state latency, native BigInt preservation, and verbatim error propagation.
- **ADR-011 — MV3 service worker bootstrap pattern.** polyfill-globals.ts side-effect module imported first in background.ts (F-MV3-01). `'wasm-unsafe-eval'` in extension_pages CSP (F-MV3-02). Plus lazy-load per chain module to keep SW bundle lean (F-BUNDLE-01).

## 7. Open Issues for Master Agent Review

### Non-blocking
- **Test 06 (Plasma RPC Reachability)** — partial signal from Test 02's `getBalance` call only; no standalone test run. Phase 1 product code exercises RPC continuously, so this is likely sufficient. Master Agent may decide whether a Phase 0 supplemental run is warranted.
- **Test 07 (Plasma XPL Transfer)** — all four faucet acquisition paths blocked. Master Agent accepted skip mid-session. Phase 1 strategy for testnet XPL acquisition is an open question worth surfacing with Tether's team early in Phase 1.

### Architectural items deferred to Phase 1
- **F-WDK-05/06 typed account registry** — wdk-web-core API design should expose chain-typed account accessors (e.g., `getEvmAccount(chain)`) to avoid the abstract-base-type casts demonstrated in Tests 05 and 09.
- **F-BUNDLE-01 lazy chain modules** — both products need dynamic-import per chain. Trivial in Vite/Next.js; needs explicit specification in Phase 1 PRDs.
- **F-MV3-02 WASM disclosure** — proactive note to Tether's WDK team that sodium-javascript's transitive WASM (`blake2b-wasm`/`sha256-wasm`/`sha512-wasm`) forces `'wasm-unsafe-eval'` CSP in MV3 extensions. A future WDK could ship pure-JS hash primitives or make sodium-universal lazy for chains that don't need it (EVM doesn't need any of these — ethers/viem handle keccak256 + secp256k1 independently).

### No remaining blockers open.

## 8. M1 Proposal Evidence Base (Cross-Reference)

Every load-bearing architectural claim in `04_M1_ARCHITECTURE_PROPOSAL_NEXTJS.md` is now backed by a passing Phase 0 test:

| M1 Section | Claim | Phase 0 Evidence |
|---|---|---|
| §3 | Plasma EVM + chain config viable | Tests 01 + 02 |
| §4.2 | Worklet-analog mapping (Worker as Bare-equivalent) | Test 02 (Worker output byte-identical to main thread) |
| §4.4 | Worker boundary guarantees (BigInt preservation, verbatim error propagation, sub-ms steady-state latency) | Test 03 |
| §5.3 | EIP-3009 signing flow in Worker context | Test 05 (cross-implementation ethers→viem recovery match) |
| §7 | Vault security model (PBKDF2 + AES-GCM authenticated encryption, both negative paths reject loud) | Test 04 (incl. linearity 1.99×) |

Browser extension PRD claims additionally backed by Test 09 (MV3 SW lifecycle + chrome.storage state persistence + F-MV3-01/02 mitigation recipe).

---

## Addendum â€” Phase 1 capability checks (added post-Phase-0)

As Phase 1 features landed in the sibling product repos, the harness was
extended to validate them in the same browser/worker contexts:

- **Test 06 â€” x402 payments (EIP-3009 "exact" scheme).** x402's canonical EVM
  scheme is a signed `transferWithAuthorization`, so a WDK wallet can pay an HTTP
  402 challenge and a facilitator can verify it. Test 06 runs the full round-trip
  in-browser: the Worker signs the EIP-3009 authorization, the payment is packed
  into the base64 `X-PAYMENT` header and decoded back, a facilitator recovers the
  payer (viem) and checks recipient/amount/validity, and a tampered-amount
  negative control confirms the signature is bound to the value. No on-chain
  settlement (a Phase 1 facilitator/relayer concern). Backs the x402 integration
  shipped in `wdk-protocol-eip3009`, the wallet engine, and `wdk-checkout`.

- **Test 10 — Spark / Lightning (Bare-first WDK module) in the browser.**
  `@tetherto/wdk-wallet-spark` is a **Bare-first** wallet module (it depends on
  `@buildonspark/bare` + `bare-node-runtime`); the official WDK docs scope it to
  Bare / Node / React-Native. This check asks whether it nonetheless runs in a browser
  Web Worker on the unchanged Phase-0 polyfill recipe — the sharpest test of the
  browser-port thesis behind the whole ecosystem. **Result: ✅ PASS, zero patching.**

  | Gate | Result | Evidence |
  |---|---|---|
  | Browser bundle (Vite) | ✅ | clean build; worker chunk **6.37 MB** |
  | Worker import | ✅ | `WalletManagerSpark` resolves to `function` inside the Worker |
  | Construct manager | ✅ 47 ms | `new WalletManagerSpark(seed, {network:'MAINNET'})` |
  | Wallet init (network) | ✅ 1.7 s | `getAccount(0)` → `SparkWallet.getOrCreateWallet` reached Spark mainnet operators over **gRPC-web** — no CORS/transport blocker |
  | Address derivation | ✅ | `spark1pgss85kzu8r3kerhnvxwzzasls3wz3tycfdc4f6d4wgp5trmsel3x8jgad52lz` (deterministic) |
  | Balance read | ✅ 1.2 s | `getBalance()` via SparkScan REST → `0n` (correct for unfunded) |

  Zero console/page errors. Seed = BIP-39 canonical test vector (never funded), MAINNET.
  Runnable harness, screenshot, and machine-readable result:
  [`spark-browser-validation/`](./spark-browser-validation/).

  **Why it works (resolution analysis):** the wrapper's `default` export is generic (only
  the `bare`/`pear` conditions pull `bare-node-runtime`), and its internal `#libs/spark-sdk`
  import has no `browser` condition, so a browser bundler falls through to the package root
  `@buildonspark/spark-sdk` — which ships a real **browser build** (`nice-grpc-web` + `buffer`
  + `abortcontroller-polyfill`). Browser viability therefore arrives via the SDK's own browser
  target, confirming the WDK browser-port story extends to Bare-first modules, not just the
  EVM/Solana core.

  **Findings banked (6):**
  - **F-SPARK-01** — Browser-viable with zero patching; the Phase-0 polyfill recipe is sufficient (no alias/shim/condition override). Doc-gold: extends the browser story to a Bare-first module.
  - **F-SPARK-02** — No offline address derivation: `getAddress()` requires a live `SparkWallet` from `getOrCreateWallet` (network + gRPC-web). Product must cache the address in the vault after first init.
  - **F-SPARK-03** — 6.37 MB worker chunk for Spark alone → hard lazy-load-per-chain requirement (already an ADR); Spark must never sit in the default worklet bundle.
  - **F-SPARK-04** — Two balance paths: gRPC vs SparkScan REST (`api.sparkscan.io`). REST is browser-trivial and CORS-friendly; recommended for browser reads.
  - **F-SPARK-05** — Production CSP `connect-src` must allow the Spark operator gRPC-web origin(s) + `api.sparkscan.io` (parallels the MV3 `wasm-unsafe-eval` finding).
  - **F-SPARK-06** — Rich capability surface beyond send/receive: BOLT11 Lightning invoices (create/pay), Spark invoices, single-use + static deposit addresses, cooperative on-chain BTC withdraw, token transfers — basis for a Lightning tab in the wallet roadmap.

  **Caveat:** validated on the template (Vite / Web-Worker) path; the extension **MV3** (crxjs)
  path may need the `@noble/hashes` v1↔v2 shim noted in the extension roadmap — re-validate in
  MV3 before shipping Spark there.
