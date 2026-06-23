# Spark / Lightning — Browser & Web-Worker Viability

**Date:** 2026-06-23 · **Result:** ✅ **PASS — browser-viable, zero patching** · **Harness:** [`./harness`](./harness) (isolated; *not* part of this repo's pnpm workspace)

A Phase-1 capability check that extends the Phase-0 harness to the hardest case in the WDK family: a **Bare-first** wallet module.

## Why this is the load-bearing test

WDK is officially a **Bare / Node / React-Native** SDK — the browser is *not* a first-party target. The entire WDK ecosystem I built (extension, Next.js wallet, checkout) is the browser/MV3 port Tether doesn't ship. `@tetherto/wdk-wallet-spark` is the sharpest test of that thesis: it depends on `@buildonspark/bare` + `bare-node-runtime` (a literal Bare runtime). If *this* runs in a browser Web Worker on the unchanged Phase-0 polyfill recipe, the browser-port story holds across the whole stack — not just the EVM/Solana core.

## Method

- **Under test:** `@tetherto/wdk-wallet-spark@1.0.0-beta.20` → `@buildonspark/spark-sdk@0.8.6` (browser build) + `@tetherto/wdk-wallet`.
- **Bundler:** Vite 5 + `vite-plugin-node-polyfills` (Buffer/process/global + `protocolImports`) — the exact Phase-0 `apps/web` recipe. ES-module Web Worker.
- **Runtime:** headless Chromium 149; wallet logic in a dedicated Worker; each step timed + error-captured.
- **Seed:** BIP-39 canonical test vector (`abandon …×11 about`), MAINNET, never funded.

## Result — all gates green

| Gate | Result | Evidence |
|---|---|---|
| Browser bundle | ✅ | clean `vite build`; worker chunk **6.37 MB** |
| Worker import | ✅ | `WalletManagerSpark` → `function` inside the Worker |
| Construct manager | ✅ 47 ms | `new WalletManagerSpark(seed, {network:'MAINNET'})` |
| Wallet init (network) | ✅ 1.7 s | `getAccount(0)` → `SparkWallet.getOrCreateWallet` reached Spark mainnet operators over **gRPC-web** (no CORS/transport blocker) |
| Address derivation | ✅ | `spark1pgss85kzu8r3kerhnvxwzzasls3wz3tycfdc4f6d4wgp5trmsel3x8jgad52lz` (deterministic across runs) |
| Balance read | ✅ 1.2 s | `getBalance()` via SparkScan REST → `0n` (correct for unfunded) |

Zero console errors, zero page errors. Raw evidence: [`spark-validation.png`](./spark-validation.png) · [`spark-result.json`](./spark-result.json).

![Spark wallet module running in a headless-Chromium Web Worker — import, construct, getOrCreateWallet over gRPC-web, Spark address, balance](./spark-validation.png)

## Why it works (resolution analysis — the load-bearing detail)

- The wrapper's package `exports` are `pear` / `bare` / `default`. `default` → `index.js` is **generic**; only `bare.js` / `pear.js` pull `bare-node-runtime/global`. The Bare coupling is **not** on the browser path.
- The wrapper's internal `imports` map `#libs/spark-sdk` has only `pear` / `bare` / `default` (no `browser` condition), so a browser bundler falls through to `default` → re-exports the package root `@buildonspark/spark-sdk`.
- `@buildonspark/spark-sdk` ships a real **browser build** (`nice-grpc-web` + `buffer` + `abortcontroller-polyfill`). Vite client builds don't activate the `node` condition, so the SDK resolves to its browser build automatically. **Browser viability comes via the SDK's own browser target — not the wrapper's stated intent.**

## Findings banked

- **F-SPARK-01 — Browser-viable, zero patching.** The Phase-0 polyfill recipe is sufficient; no alias/shim/condition override needed. *Doc-gold:* the official docs scope WDK to Bare/Node/RN — this proves the browser story extends to a Bare-first module.
- **F-SPARK-02 — No offline address derivation.** `getAddress()` needs a live `SparkWallet` from `getOrCreateWallet` (network + gRPC-web). The worklet must hold the initialized wallet; "show my address offline" requires caching the address in the vault after first init.
- **F-SPARK-03 — 6.37 MB worker chunk for Spark alone.** Hard lazy-load-per-chain requirement (already an ADR); Spark must never be in the default worklet bundle.
- **F-SPARK-04 — Two balance paths.** gRPC (`SparkReadonlyClient.getAvailableBalance`) vs SparkScan REST (`api.sparkscan.io`). REST is browser-trivial + CORS-friendly; recommended for browser reads (pass `config.sparkscan`).
- **F-SPARK-05 — CSP `connect-src`.** Production wallets must allow the Spark operator gRPC-web origin(s) + `api.sparkscan.io` (parallels the Phase-0 MV3 `wasm-unsafe-eval` finding).
- **F-SPARK-06 — Capability surface beyond send/receive.** BOLT11 Lightning invoices (create/pay), Spark invoices, single-use + static deposit addresses, cooperative on-chain BTC withdraw, token transfers — basis for a Lightning tab in the wallet roadmap.

## Reproduce it

> The harness is **intentionally isolated** from this repo's pnpm workspace (it pulls a ~6.4 MB Spark SDK browser bundle). Run it on its own:

```bash
cd spark-browser-validation/harness
pnpm install
pnpm build && pnpm preview     # then open http://localhost:4178
```

The page spawns a Web Worker that constructs the Spark wallet, derives its address, and reads balance; the stepwise JSON is rendered on-page and parked on `window.__RESULT__` so a headless capture can read it deterministically. [`spark-result.json`](./spark-result.json) is one such capture.

## Caveat — MV3 not yet covered

Validated on the **template (Vite / Web-Worker)** path. The extension **MV3 (crxjs)** path may need the `@noble/hashes` v1↔v2 shim noted in the extension roadmap — re-validate in MV3 before shipping Spark there.

> **Deep-dive + fix plan:** the `@noble/hashes` v1↔v2 conflict between `wdk-wallet-btc` (v1, extensionless `./hmac`) and `wdk-wallet-spark` (v2) is fully root-caused — including the phantom dependency in `wdk-wallet-btc` — with a ranked set of solutions in [`NOBLE-HASHES-V1-V2-CONFLICT.md`](./NOBLE-HASHES-V1-V2-CONFLICT.md). This is the load-bearing blocker for shipping Bitcoin + Spark in one bundle.

## Where this feeds

This de-risks adding **Spark / Lightning as a first-class chain family** in the shared `@wdk-starter/wdk-web-core` engine (full BOLT11 scope), lazy-loaded, with a Lightning-aware UI. It is also a concrete **Tether Partner Program Track-2** signal: proving a Bare-first module in-browser is exactly the kind of ecosystem contribution that track rewards.
