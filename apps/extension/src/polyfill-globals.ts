// Side-effect polyfill module — Phase 0 Test 09 / F-MV3-01.
//
// This file is imported FIRST by background.ts. ES module evaluation order
// guarantees that this file's body runs before any subsequent import in
// background.ts is evaluated. The globals are set up in time for WDK,
// bip39, sodium-javascript, and the rest of the WDK dependency tree to
// find them when their own module-load code runs.
//
// Why this exists:
//   vite-plugin-node-polyfills auto-injects Buffer/process/global into
//   apps/web's main chunk and Worker chunks. But @crxjs/vite-plugin
//   builds the MV3 service worker as its own rollup entry, and the
//   polyfill plugin's chunk-injection hook does NOT visit that entry.
//   Without this file, SW registration fails with "Status code: 15"
//   (top-level module evaluation throws ReferenceError: Buffer is not
//   defined inside sodium-javascript or bip39's mnemonicToEntropy).
//
// Why not a dynamic-import bootstrap:
//   chrome.runtime.onMessage listeners MUST be registered synchronously
//   at the top level of the SW evaluation, per Chrome's MV3 contract.
//   Dynamic-import indirection defers the listener registration to a
//   microtask, which Chrome treats as a deferred listener and may drop
//   incoming messages.
//
// Phase 1 implication:
//   docs/troubleshooting.md of the browser extension product MUST document
//   this polyfill-globals.ts pattern explicitly. Proactive disclosure to
//   Tether's WDK team is also warranted — this is a non-obvious failure
//   mode that future MV3 integrators will hit.

import { Buffer } from 'buffer';
import process from 'process';

(globalThis as { Buffer?: typeof Buffer }).Buffer = Buffer;
(globalThis as { process?: typeof process }).process = process;
(globalThis as { global?: typeof globalThis }).global = globalThis;
