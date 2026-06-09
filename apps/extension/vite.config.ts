import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import manifest from './manifest.config';

// Same polyfill envelope validated in Tests 01-05 (apps/web).
// @crxjs handles MV3 manifest entry-point discovery from manifest.config.ts:
//   - background.service_worker ? emits as ES module bundle
//   - action.default_popup ? emits popup.html + popup.ts bundle
// envDir = workspace root so .env in repo root is read.
export default defineConfig({
  envDir: '../../',
  envPrefix: ['VITE_', 'TEST_', 'WDK_', 'PLASMA_'],
  plugins: [
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
      protocolImports: true,
    }),
    crx({ manifest }),
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
