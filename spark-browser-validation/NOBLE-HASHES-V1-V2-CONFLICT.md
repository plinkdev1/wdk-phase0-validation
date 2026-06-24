# `@noble/hashes` v1 ↔ v2 — the WDK **Bitcoin × Spark** dependency conflict

> **Status:** ✅ **RESOLVED (2026-06-23)** — the §7.1 `pnpm.packageExtensions`
> approach was applied and **verified end-to-end** on both products (see §0).
> **Owner priority:** HIGH — this was the single blocker between "Spark/Lightning is
> wired in the engine" and "Spark/Lightning ships as a first-class, bundled chain on
> every surface." The clean local fix is also the basis for a credible **upstream
> contribution to the Tether WDK ecosystem** (§7.4), which remains open.
> **Date raised:** 2026-06-23. **Context:** discovered while wiring Unit 1.3
> (Spark/Lightning) into `@wdk-starter/wdk-web-core`.

---

## 0. Resolution — applied + verified (2026-06-23)

**Fix (§7.1):** add `pnpm.packageExtensions` to each workspace root so
`@tetherto/wdk-wallet-btc` declares the dependency it was importing as a phantom:

```jsonc
"pnpm": {
  "packageExtensions": {
    "@tetherto/wdk-wallet-btc": { "dependencies": { "@noble/hashes": "^1.8.0" } }
  }
}
```

pnpm then gives BTC its **own** `@noble/hashes` v1 (extensionless `./hmac` present)
in its nested `node_modules`, while `@tetherto/wdk-wallet-spark` keeps v2 — the two
majors coexist. Spark was re-installed as a real engine dependency and
`protocols/spark.ts` switched back to a **literal** dynamic import (its own lazy
chunk, F-SPARK-03).

**Verified at every layer, on both products (extension + template):**

| Layer | Result |
|---|---|
| pnpm install | BTC resolves `@noble/hashes` **v1** locally; Spark resolves **v2** — no break |
| tsc + vitest | engine **220/220** green (incl. `worker/entry` → BTC `@noble/hashes/hmac`) |
| Vite / Rollup / **crxjs MV3** (extension) | `pnpm -F extension build` ✅ — 7316 modules, 30 MB dist, BOLT11 + Spark chunks, no `hmac` error |
| Next.js / **webpack** (template) | `next build` ✅ — compiled, static pages generated, no `hmac` error |

BTC + Spark now coexist in a **single bundle on both bundlers** — unblocking
**Lightning / Spark as a first-class, shippable chain family**.

> **MV3 runtime caveat (separate from this conflict):** the bundles build, but an
> MV3 service worker may still restrict *runtime* `import()` (F-MV3-04). The
> template (Web-Worker host) is unaffected and is the validated Spark runtime; the
> MV3 runtime path should be confirmed in-browser before shipping Spark there.

> **Still open — the upstream contribution (§7.4):** the real defect is in the
> published `@tetherto/wdk-wallet-btc` (a phantom `@noble/hashes` dependency). The
> `packageExtensions` entry fixes it for *our* consumers; filing it upstream fixes
> it for everyone. **Ready-to-file issue + PR:**
> [`UPSTREAM-wdk-wallet-btc-noble-hashes.md`](./UPSTREAM-wdk-wallet-btc-noble-hashes.md).

---

## 1. TL;DR

`@tetherto/wdk-wallet-btc` and `@tetherto/wdk-wallet-spark` cannot currently live
in the **same install/bundle** because they require **incompatible majors of
`@noble/hashes`**:

| Package | Needs | Imports |
|---|---|---|
| `@tetherto/wdk-wallet-btc@1.0.0-beta.9` | `@noble/hashes` **v1** semantics | `@noble/hashes/hmac`, `@noble/hashes/sha2` (**extensionless**) |
| `@tetherto/wdk-wallet-spark@1.0.0-beta.20` → `@buildonspark/spark-sdk@0.8.6` | `@noble/hashes` **v2.2.0** (hard pin) | v2 APIs / `@noble/hashes/hmac.js` (**extensionful**) |

`@noble/hashes` **v2 removed the extensionless subpath exports** that v1 published.
So when Spark's v2 wins the resolution, BTC's `import … from '@noble/hashes/hmac'`
throws `Package subpath './hmac' is not defined by "exports"`, and the entire
Bitcoin chain (and every test/build that loads the worker) breaks.

There are **two compounding root causes** (§4). The recommended fix (§7.1) is a
declarative `pnpm.packageExtensions` entry that pins BTC to v1 while Spark keeps
v2 — clean dual-version coexistence, no patch files, no behavior risk. It still
needs cross-bundler verification (§8).

**Interim state (shipped):** Spark is wired into the engine but the SDK is an
*app-provided optional dependency* loaded via a non-literal dynamic `import()`,
so it is **not** in the engine's dependency graph and cannot destabilize BTC.
That keeps the engine green today; it does **not** make Spark *run* in a shipped
app. This document is about removing that asterisk.

---

## 2. Why this is load-bearing

- **It gates first-class Spark.** Until BTC and Spark coexist in one bundle, the
  wallet can't ship Bitcoin **and** Lightning together — which is the whole point
  of "Bitcoin base layer + Spark L2."
- **It is the sharpest test of the browser-port thesis.** WDK is officially
  Bare/Node/RN-first; we are the browser/MV3 port. A clean, reproducible fix to a
  real cross-package incompatibility in the `@tetherto/*` suite is exactly the
  kind of ecosystem contribution that gets noticed (Tether Partner Program
  Track-2). See §7.4 for the upstream framing.
- **It is a class of bug, not a one-off.** Any future `@tetherto/*` package that
  pins a newer `@noble/*` major will hit the same wall. Fixing the *mechanism*
  (declared, pinned crypto deps) inoculates the whole stack.

---

## 3. The exact failure

Installing `@tetherto/wdk-wallet-spark` into the engine workspace (`pnpm add`)
flips the hoisted `@noble/hashes` to v2. Then:

```
Error: Package subpath './hmac' is not defined by "exports" in
  …/node_modules/.pnpm/node_modules/@noble/hashes/package.json
  imported from …/@tetherto/wdk-wallet-btc/src/wallet-account-btc.js
```

A partial revert (removing Spark from `package.json` + lockfile) left the store
inconsistent and produced the inverse error — `Cannot find package
'@noble/hashes'` from the same BTC file — until a **clean reinstall**
(`rm -rf node_modules && pnpm install --frozen-lockfile`) restored BTC → v1.8.0
and a green suite. The fragility of recovery is itself a symptom of root cause #1.

---

## 4. Root cause (two compounding issues)

### 4.1 Phantom dependency in `@tetherto/wdk-wallet-btc`
`wallet-account-btc.js` imports:

```js
import … from '@noble/hashes/hmac'   // extensionless
import … from '@noble/hashes/sha2'   // extensionless
```

…but **`@noble/hashes` is not listed in `wdk-wallet-btc`'s `package.json`** (no
`dependencies` and no `peerDependencies` entry — verified). It is a *phantom
(undeclared) dependency*: BTC works only as long as a compatible `@noble/hashes`
happens to be **hoisted into its resolution reach** (today, transitively, a v1.x
— e.g. via `@noble/curves` / `@scure/*`). Because the version is unpinned and
undeclared, **any** package that introduces a different `@noble/hashes` into the
workspace can change what BTC resolves. This is the real defect; the export
change below is just what makes it *fatal*.

### 4.2 `@noble/hashes` v2 dropped the extensionless subpath exports
Authoritative `exports` maps (from the npm registry):

- **v1.8.0** publishes **both** `"./hmac"` (extensionless) **and** `"./hmac.js"`:
  ```json
  "./hmac":    { "import": "./esm/hmac.js", "require": "./hmac.js" },
  "./hmac.js": { "import": "./esm/hmac.js", "require": "./hmac.js" }
  ```
- **v2.2.0** publishes **only** the extensionful form:
  ```json
  "./hmac.js": "./hmac.js"      // and NO "./hmac" key
  ```

So v2 is **not** a drop-in for code that imports the extensionless `./hmac`
(`./sha2`, etc.). BTC does exactly that → hard break under v2.

> Note: v1.8.0 having *both* forms is why a global bundler alias
> `@noble/hashes/x → @noble/hashes/x.js` "almost" works but is the wrong tool —
> see §6.

---

## 5. Evidence (gathered 2026-06-23)

- `npm view @noble/hashes dist-tags` → `latest: 2.2.0`.
- `npm view @noble/hashes@2.2.0 exports` → has `./hmac.js`, **no** `./hmac`.
- `npm view @noble/hashes@1.8.0 exports` → has **both** `./hmac` and `./hmac.js`.
- `@tetherto/wdk-wallet-btc@1.0.0-beta.9` source imports `@noble/hashes/hmac` and
  `@noble/hashes/sha2`; its `package.json` has **no** `@noble/hashes` entry.
- `@tetherto/wdk-wallet-spark@1.0.0-beta.20` `dependencies`:
  `@buildonspark/spark-sdk@0.8.6`, `@noble/curves ^1.9.7`, **`@noble/hashes 2.2.0`**,
  `@scure/bip32 1.7.0`, `bare-node-runtime`, … (note it pins **both** `@noble/curves@1`
  *and* `@noble/hashes@2`, i.e. v1/v2 coexistence already happens inside Spark's
  own tree — a positive signal for the dual-version approach in §7.1).
- Multiple `@noble/hashes` v1.x already coexist in the working tree
  (1.3.2, 1.3.3, 1.4.0, 1.8.0) — pnpm side-by-side installs are normal here.

---

## 6. Why the naive fixes fail

- **Global bundler alias** `@noble/hashes/<x>` → `@noble/hashes/<x>.js` (the first
  thing tried in the extension roadmap): breaks BTC when BTC is on a v1 that
  *only* has the extensionless key, because the alias points it at a `./hmac.js`
  that v1's `exports` may not publish. A single global alias can't serve both a
  v1 importer and a v2 importer — they need *opposite* rewrites.
- **Just revert the Spark install** (today's interim): keeps the engine green but
  Spark never actually runs in a shipped app. Not a solution, a deferral.
- **One global `@noble/hashes` version** (override to a single major): v2 has no
  extensionless `./hmac`, and v1 can't satisfy Spark's hard `2.2.0` pin / v2 APIs.
  No single *unpatched* version satisfies both.

---

## 7. Solution space (ranked)

### 7.1 ✅ RECOMMENDED — fix the phantom dep declaratively; let v1 and v2 coexist
The cleanest, lowest-risk, reproducible fix. Use pnpm's **`packageExtensions`** to
inject the missing, pinned dependency into BTC's manifest at install time:

```jsonc
// root package.json of each consuming workspace
"pnpm": {
  "packageExtensions": {
    "@tetherto/wdk-wallet-btc": {
      "dependencies": { "@noble/hashes": "^1.8.0" }
    }
  }
}
```

Effect: BTC **always** resolves `@noble/hashes@^1.8.0` (extensionless `./hmac`
present) from its own `node_modules`, regardless of what else is installed; Spark
independently resolves `@noble/hashes@2.2.0`. pnpm installs both; each importer's
nearest `node_modules` wins. Bundlers (Vite, webpack/Next, crxjs) resolve
per-importer, so two small copies coexist (cost: ~tens of KB, negligible).

- **Pros:** declarative, committed, reproducible; **zero risk to BTC's runtime
  behavior** (it stays on v1); no patch files; no source edits; no bundler plugin.
- **Cons / must-verify:** that the bundler keeps the two copies distinct on every
  surface (§8). Spark already mixes `@noble/curves@1` + `@noble/hashes@2`
  internally, so dual-version is a proven-tolerable pattern.
- **Variant:** if a shared *transitive* (e.g. `@scure/bip32`, `@noble/curves`)
  gets deduped onto the wrong major for one side, add a scoped `pnpm.overrides`
  (e.g. `"@tetherto/wdk-wallet-btc>@noble/hashes": "1.8.0"`) to pin that edge.

### 7.2 Patch v2 to re-add extensionless exports, then standardize on v2
`pnpm patch @noble/hashes@2.2.0` → add back `"./hmac": "./hmac.js"`,
`"./sha2": "./sha2.js"`, … to the `exports` map; then `pnpm.overrides` the tree to
v2. One version everywhere, standard resolution, bundler-trivial.

- **Pros:** single version; smallest bundle; no dual-copy concerns.
- **Cons / must-verify:** **BTC's runtime correctness on v2.** v2 is ESM-only and
  restructured; the `hmac(hash, key, msg)` / `sha256` surfaces BTC uses are
  *likely* stable but **must be runtime-tested** (BTC address derivation + a real
  signed PSBT) before trusting. Patch files are committed via
  `pnpm.patchedDependencies` and reproducible.

### 7.3 Per-importer bundler resolver (fallback if 7.1/7.2 don't hold in a bundler)
A small `resolveId` plugin (Vite) + equivalent (webpack) that rewrites the
`@noble/hashes` subpath **conditionally on the importer's resolved version**
(append `.js` only when the importer is on v2, leave bare for v1). Package it once
as a shared config consumed by all three surfaces.

- **Pros:** works even if pnpm dedup is uncooperative.
- **Cons:** per-bundler code to maintain (Vite for template, crxjs/Vite for MV3,
  webpack/turbopack for Next); the most moving parts.

### 7.4 ⭐ Upstream / strategic — fix it at the source (the Tether contribution)
The real defect is in the published package. File an issue + PR to the WDK team:

1. **`@tetherto/wdk-wallet-btc` must declare `@noble/hashes`** (pinned to a major)
   in its `package.json`. Phantom deps are a latent break for every consumer.
2. **Align the `@tetherto/*` wallet suite on a single `@noble/hashes` major** (or
   make each package tolerant of v2's extensionful-only exports). Today BTC (v1)
   and Spark (v2) are split.
3. Optionally raise with `@noble/hashes` whether v2 can ship back-compat
   extensionless aliases (low cost, high ecosystem value).

This is the highest-leverage outcome: it removes the problem for *everyone* and is
a concrete, well-documented contribution to the Tether SDK suite.

---

## 8. Recommended plan + verification checklist
1. Apply **§7.1** (`packageExtensions`) in `wdk-wallet-extension`, `wdk-wallet-template`
   (and the bounty monorepos) root `package.json`.
2. Install `@tetherto/wdk-wallet-spark` as a real (optional) dep again and flip the
   engine's dynamic import back to a **static/literal** specifier (better for
   bundler code-splitting) once coexistence holds.
3. Verify, on **each surface**, that BTC and Spark both work in one build:
   - [ ] `pnpm typecheck` + full `vitest` green in `wdk-web-core` (node).
   - [ ] **Template (Vite / Web Worker):** Bitcoin send + Spark address/balance in
         one bundle; confirm two `@noble/hashes` copies resolve, no `./hmac` error.
   - [ ] **Extension (crxjs / MV3 SW):** same, in the service-worker build — this
         is the surface the roadmap flagged as unverified.
   - [ ] Bundle-size delta from the second `@noble/hashes` copy is acceptable.
   - [ ] BTC address derivation + a real signed tx still match references
         (regression guard, especially if §7.2 is chosen).
4. If 7.1 holds across bundlers → done. If a bundler de-dupes incorrectly → add the
   scoped override (7.1 variant) or fall back to 7.3.
5. Open the upstream issue/PR (§7.4) regardless of the local fix.

---

## 9. Open questions to resolve when we return
- Does `@noble/hashes@2` change any API BTC relies on (beyond the export paths)?
  (Decides whether §7.2's single-version path is safe.)
- Which transitive actually feeds BTC its v1 today (`@noble/curves`? `@scure/bip32`?
  `@scure/base`?) — confirms where to pin if dedup misbehaves.
- Does crxjs/Vite MV3 emit a working chunk with both majors present? (The Spark
  harness proved v2 alone bundles for a plain Web Worker; MV3 + BTC-v1 is untested.)
- Is the Bare-worklet path (WDK's intended mobile runtime) worth offering as an
  alternative Spark host that sidesteps browser bundling entirely?

---

## 10. Cross-references
- `spark-browser-validation/README.md` — proof Spark runs in a browser Web Worker
  (findings F-SPARK-01..06); §"Caveat — MV3 not yet covered".
- `wdk-wallet-extension` / `wdk-wallet-template`: `packages/wdk-web-core/src/protocols/spark.ts`
  (the decoupled, lazy wiring) and `ROADMAP.md` Phase 2 "Lightning / Spark".
- Engine `CHANGELOG.md` → Unreleased → "Spark / Lightning engine wiring".
