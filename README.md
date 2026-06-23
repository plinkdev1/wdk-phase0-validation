<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./brand/phase0-lockup-ondark.png" />
  <img src="./brand/phase0-lockup-onlight.png" alt="WDK · Phase 0" width="380" />
</picture>

# WDK Phase 0 — Validation & Proof of Concept

**The de-risking phase behind the WDK ecosystem.** Before writing a line of product code, I
proved that Tether's [Wallet Development Kit (WDK)](https://docs.wallet.tether.io) actually runs —
correctly, securely, byte-for-byte — in every browser execution context the products would need.
I banked the findings, locked the architecture, then built four products on top of it.

[![Tests](https://img.shields.io/badge/validation-7%2F9_passed%20·%201_partial%20·%201_skipped-3fb950.svg)](./VALIDATION_REPORT.md)
[![Findings](https://img.shields.io/badge/findings_banked-18-FB451E.svg)](./VALIDATION_REPORT.md#5-surprises--unknowns-findings-banked)
[![Bare-first in browser](https://img.shields.io/badge/Bare--first_WDK-runs_in--browser_✅-FB451E.svg)](#phase-1-capability-checks--bare-first-in-the-browser)
[![Contexts](https://img.shields.io/badge/contexts-main_·_worker_·_MV3_SW-1f6feb.svg)](#what-it-validated)

</div>

---

## Why this repo exists — the methodology

The WDK ecosystem I built (a [browser extension wallet](https://github.com/plinkdev1/wdk-wallet-extension),
a [Next.js template wallet](https://github.com/plinkdev1/wdk-wallet-template), a
[WooCommerce checkout](https://github.com/plinkdev1/wdk-checkout-and-woocommerce-plugin), and an
[EIP-3009 protocol module](https://github.com/plinkdev1/wdk-protocol-eip3009)) all share one engine
and one set of hard assumptions: that WDK can hold keys, derive addresses, sign, and reach chains
**inside a browser, a Web Worker, and an MV3 service worker**.

Rather than build-then-discover, I ran a **proof-of-concept gate first.** This repo is that gate: a
small, throwaway harness whose only job was to turn every load-bearing architectural assumption into
a test that either passes with evidence or fails loudly — *before* any product depended on it. The
findings became Architecture Decision Records; the ADRs became the products.

> **This is the PoC/PRD layer of the process, made visible.** It is deliberately *not* a product —
> it's the evidence base that let the products be built with confidence instead of hope.

## What it validated

Nine load-bearing tests across the three execution contexts the products run in:

| # | Test | Result | What it proved |
|---|---|:--:|---|
| 01 | WDK on the main thread | ✅ | BIP-44 address derives **byte-identical to viem** (`0x1d02…8048`) |
| 02 | WDK in a Web Worker (EVM + Solana) | ✅ | Worker output identical to main thread; Plasma RPC reachable; Solana base58 valid |
| 03 | Comlink RPC bridge | ✅ | Sub-1ms steady-state; **BigInt preserved**; error messages verbatim across the boundary |
| 04 | WebCrypto vault round-trip | ✅ | AES-256-GCM + PBKDF2-SHA-512 (600k); wrong-password & tampered-ciphertext both reject |
| 05 | EIP-3009 signing | ✅ | Cross-impl: ethers signs in the worker → viem recovers the **identical signer** on main |
| 06 | Plasma RPC reachability | ⚠️ | `getBalance` reachable (partial signal via Test 02; products exercise RPC continuously) |
| 07 | Plasma XPL transfer | ⏭️ | Skipped — all four testnet faucets blocked; no real-value commitment needed for Phase 0 |
| 08 | Polyfill audit | ✅ | A working browser polyfill recipe for **Vite, Next.js/webpack, and MV3** |
| 09 | MV3 service worker | ✅ | WDK boots in 86ms cold; key state survives SW termination via `chrome.storage` |

Full evidence, versions, bundle-size analysis and recipes: **[`VALIDATION_REPORT.md`](./VALIDATION_REPORT.md)**.

## What came out of it

- **18 findings banked** (12 from Phase 0 + 6 `F-SPARK-*` from the Bare-first browser check), 6 of them "doc-gold" — proactive disclosure candidates for Tether's WDK team
  (e.g. `bip39` silently swallowing a missing-`Buffer` error and reporting valid mnemonics as invalid;
  WDK's transitive WASM forcing a `'wasm-unsafe-eval'` MV3 CSP; the abstract account-type cast).
- **A reusable polyfill recipe** per framework (Vite / webpack / MV3 service worker) — later codified in
  the shared `@wdk-starter/wdk-web-core` engine.
- **Locked architecture decisions (ADRs)** — Comlink as the worker message bus, BIP-44 derivation
  parity, the WebCrypto vault model, the MV3 bootstrap pattern, lazy-load-per-chain for SW bundle size.
- **Four products**, each built directly on this evidence base. Every load-bearing claim in the M1
  architecture proposals maps to a passing test here (see [§8 of the report](./VALIDATION_REPORT.md#8-m1-proposal-evidence-base-cross-reference)).

## Phase 1 capability checks — Bare-first in the browser

Phase 0 proved the *core* WDK (EVM/Solana) runs in browser contexts. As the Phase 1 products
landed, I kept extending the harness to validate higher-order capabilities in the **same**
main-thread / Web-Worker contexts — and to pressure-test the ecosystem's central thesis:

> **WDK is officially a Bare / Node / React-Native SDK — the browser is _not_ a first-party
> target.** Our entire ecosystem (extension, Next.js wallet, checkout) is the browser/MV3 port
> Tether itself doesn't ship. If that thesis holds, even a *Bare-first* wallet module should run
> in a browser Web Worker through the Phase-0 polyfill recipe — unchanged.

**It does.** Two capability checks back this:

- **x402 / EIP-3009 payments** — full HTTP-402 round-trip signed in a Worker, verified on the main
  thread, with a tamper-negative control (see the [report addendum](./VALIDATION_REPORT.md#addendum--phase-1-capability-checks-added-post-phase-0)).
- **Spark / Lightning (`@tetherto/wdk-wallet-spark`)** — a **Bare-first** module
  (`@buildonspark/bare` + `bare-node-runtime`) that the official docs scope to Bare/Node/RN. It
  **bundles, boots in an ES-module Web Worker, reaches Spark mainnet operators over gRPC-web,
  derives a Spark address, and reads balance — zero console errors, zero patching.** The Phase-0
  Vite polyfill recipe was sufficient on its own.

<div align="center">
  <img src="./spark-browser-validation/spark-validation.png" alt="Spark wallet module running in a headless-Chromium Web Worker: import, construct, getOrCreateWallet over gRPC-web, Spark address, balance — all gates green" width="640" />
  <br/><sub>Headless Chromium 149 · <code>@tetherto/wdk-wallet-spark</code> in an ES-module Web Worker · all six gates green</sub>
</div>

**Why it's a differentiator:** browser viability arrives "for free" via the Spark SDK's own browser
build — proving the WDK browser-port story extends across the whole family, not just the EVM/Solana
core. Full method, resolution analysis, the six `F-SPARK-*` findings, and a runnable harness live in
**[`spark-browser-validation/`](./spark-browser-validation/)**.

## Run it yourself

```bash
pnpm install
pnpm --filter web dev          # tests 01–06, 08 in the browser + Web Worker
pnpm --filter extension build  # test 09 — load apps/extension/dist as an unpacked MV3 extension
```

`apps/web` runs the main-thread / Web-Worker / vault / signing / x402 checks; `apps/extension`
carries the MV3 service-worker validation. Results are written up in `VALIDATION_REPORT.md`.

## Not a product — a methodology artifact

This repo is intentionally raw: it's the research that de-risked the ecosystem, kept public so the
**process** is as inspectable as the products. If you're reviewing the WDK bounty submissions, this is
the "why we were confident" behind them. The polished, tested, documented results live in the four
product repositories linked above.

---

<div align="center"><sub>Part of the <a href="https://docs.wallet.tether.io">WDK</a> ecosystem · Phase 0 → Phase 1 products</sub></div>
