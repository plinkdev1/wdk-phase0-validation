# Upstream contribution — `@tetherto/wdk-wallet-btc` declares no `@noble/hashes`

> **Ready to file** against `tetherto/wdk-wallet-btc` (we can't push to the
> `tetherto` org from here). This is the *source* fix for the conflict we worked
> around locally with `pnpm.packageExtensions` (see
> [`NOBLE-HASHES-V1-V2-CONFLICT.md`](./NOBLE-HASHES-V1-V2-CONFLICT.md)). Filing it
> fixes the problem for **every** consumer of the WDK, not just ours.

---

## 1. GitHub issue (copy-paste)

**Title:** `wdk-wallet-btc` imports `@noble/hashes` without declaring it (phantom dependency) → breaks when another package pulls `@noble/hashes` v2

**Body:**

`@tetherto/wdk-wallet-btc` imports `@noble/hashes` subpaths but does **not** list
`@noble/hashes` in its `package.json` (`dependencies` or `peerDependencies`):

```js
// node_modules/@tetherto/wdk-wallet-btc/src/wallet-account-btc.js
import { hmac } from '@noble/hashes/hmac'   // extensionless
import { sha256 } from '@noble/hashes/sha2' // extensionless
```

Because the dependency is undeclared, the package resolves whatever
`@noble/hashes` happens to be hoisted into its reach. That works by luck today,
but **any** sibling package that introduces `@noble/hashes` **v2** flips the
resolution — and v2 **removed the extensionless subpath exports**
(`"./hmac"` → only `"./hmac.js"` now), so the imports above throw:

```
Error: Package subpath './hmac' is not defined by "exports" in
  …/node_modules/@noble/hashes/package.json
  imported from …/@tetherto/wdk-wallet-btc/src/wallet-account-btc.js
```

### Reproduction
1. Install `@tetherto/wdk-wallet-btc` together with `@tetherto/wdk-wallet-spark`
   (whose dependency tree hard-pins `@noble/hashes@2.x`) in one pnpm workspace.
2. Import the BTC wallet (or run any code path that loads `wallet-account-btc`).
3. Resolution throws `Package subpath './hmac' is not defined`.

We hit this building a browser wallet that ships **both** Bitcoin and Spark/Lightning
in one bundle.

### Root cause
A **phantom (undeclared) dependency**. `wdk-wallet-btc` uses `@noble/hashes` (v1
semantics — the extensionless `./hmac`, `./sha2`) but doesn't declare it, so it
cannot pin the version it actually needs.

### Impact
Anyone combining `wdk-wallet-btc` with a package on `@noble/hashes` v2 (e.g.
`wdk-wallet-spark`) gets a hard resolution failure. This blocks shipping Bitcoin +
Spark in a single app.

### Suggested fix
Declare the dependency at the version the package is written against (v1, which
publishes the extensionless subpaths) — see the PR below. Optionally, migrate the
imports to the extensionful form (`@noble/hashes/hmac.js`, `/sha2.js`) and move to
`@noble/hashes` v2 to align the whole `@tetherto/*` suite on one major.

---

## 2. PR (the minimal fix)

**Title:** fix: declare the `@noble/hashes` dependency (it is imported but undeclared)

**Change** — add `@noble/hashes` to `dependencies` in
`@tetherto/wdk-wallet-btc/package.json`, pinned to the v1 line whose extensionless
subpath exports the source imports rely on:

```diff
   "dependencies": {
+    "@noble/hashes": "^1.8.0",
     …existing deps…
   }
```

**Why `^1.8.0`:** the source imports `@noble/hashes/hmac` and `@noble/hashes/sha2`
(extensionless). `@noble/hashes` **v1.8.0** publishes both `"./hmac"` and
`"./hmac.js"`; **v2** publishes only `"./hmac.js"`. Declaring `^1.8.0` makes the
package resolve a compatible v1 deterministically, regardless of what else is in
the tree, and lets v2-pinned siblings (Spark) install their own copy side-by-side.

**PR description:**

> `wdk-wallet-btc` imports `@noble/hashes` (`/hmac`, `/sha2`) but does not declare
> it. With nothing pinning the version, a workspace that also installs a package
> on `@noble/hashes` v2 (e.g. `@tetherto/wdk-wallet-spark`) makes BTC resolve v2,
> whose `exports` dropped the extensionless `./hmac` — a hard runtime/bundle break.
> This declares the dependency at the v1 line the code is written against, so BTC
> resolves a compatible copy deterministically and coexists with v2 consumers.
> No source changes; behaviour is unchanged on a clean install. (A follow-up could
> migrate to v2's extensionful imports to unify the suite on one major.)

---

## 3. Suite-wide note (optional, higher-leverage)

The same audit applied across `@tetherto/*` would catch any other phantom crypto
deps and is the clean long-term fix: **align the wallet packages on a single
`@noble/hashes` major.** Today `wdk-wallet-btc` is effectively v1 and
`wdk-wallet-spark` is v2; unifying them removes the dual-version requirement (and
our `packageExtensions` workaround) entirely.

---

*Drafted 2026-06-23 from the resolution in `NOBLE-HASHES-V1-V2-CONFLICT.md`.*
