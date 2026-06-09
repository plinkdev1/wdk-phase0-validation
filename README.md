# wdk-phase0-validation

Phase 0 validation harness for WDK browser-context viability.

Validates that `@tetherto/wdk` + wallet modules run inside:
- Browser main thread
- Web Worker (Next.js template path)
- MV3 service worker (browser extension path)

Plus WebCrypto vault round-trip, Comlink RPC bridge, EIP-3009 signing
against Plasma, Plasma testnet RPC reachability, and a real testnet
XPL transfer.

**Status:** Bootstrapping. See `VALIDATION_REPORT.md` for results
once tests are run.

**Not a product artifact.** Research repo — informs Phase 1 architecture
in the sibling product repos.
