import { defineManifest } from '@crxjs/vite-plugin';

// MV3 manifest for Phase 0 Test 09.
//
// content_security_policy.extension_pages includes 'wasm-unsafe-eval'
// because WDK's default-export browser path transitively compiles a
// WebAssembly module during initialization (F-MV3-02). MV3's default CSP
// blocks WASM with "script-src 'self'" — 'wasm-unsafe-eval' is Chrome's
// sanctioned source for legitimate WebAssembly use in extension contexts.
// Without this, SW registration fails after polyfills with:
//   "CompileError: WebAssembly.Module() violates script-src 'self'"
//
// Doc-gold note: Phase 1 browser extension manifest must include this
// CSP override. Proactive disclosure to Tether's WDK team is warranted —
// the WASM-in-SW path is a non-obvious MV3 incompatibility.
export default defineManifest({
  manifest_version: 3,
  name: 'WDK Phase 0 Extension',
  description: 'MV3 service worker validation harness for WDK (Phase 0 Test 09)',
  version: '0.0.1',
  action: {
    default_popup: 'src/popup.html',
  },
  background: {
    service_worker: 'src/background.ts',
    type: 'module',
  },
  permissions: ['storage', 'alarms'],
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
});
