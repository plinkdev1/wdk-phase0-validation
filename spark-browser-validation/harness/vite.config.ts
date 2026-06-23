import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// Mirrors the Phase 0 apps/web recipe: polyfill Buffer/process/global +
// node: protocol imports so the @tetherto/* + Spark SDK transitive tree
// resolves in a browser / Web Worker context.
export default defineConfig({
  plugins: [
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
      protocolImports: true,
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false },
  server: { port: 4178, strictPort: true },
});
