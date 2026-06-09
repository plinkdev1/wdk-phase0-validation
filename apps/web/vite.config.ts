import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// Phase 0 polyfill notes (Test 08 audit, in-progress):
//   1. `sodium-javascript` is installed as an explicit dep — it's the optional
//      browser-side peer of `sodium-universal` that @tetherto/wdk-wallet-evm
//      pulls in via its memory-safe signing-key module.
//   2. `Buffer` global is polyfilled here because bip39's
//      mnemonicToEntropy calls `Buffer.from(...)` and the validateMnemonic
//      wrapper swallows the resulting ReferenceError into a misleading
//      "false" result. Without this, WDK's isValidSeed silently rejects
//      every valid mnemonic.
//   3. `process` / `global` globals + node:* protocol imports are enabled
//      with the same plugin since they cost little and several transitive
//      deps in the @tetherto tree are likely to want them.
//
// Goal is still the minimal set. If subsequent tests show specific imports
// failing (`node:stream`, `node:net`, etc.), narrow the plugin config rather
// than expanding it blindly.
export default defineConfig({
  plugins: [
    nodePolyfills({
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
      protocolImports: true,
    }),
  ],
  envDir: '../../',
  envPrefix: ['VITE_', 'TEST_', 'WDK_', 'PLASMA_'],
  server: { port: 5173, strictPort: true },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true },
});
