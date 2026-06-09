/// <reference types="chrome" />

// IMPORTANT: polyfill-globals.ts MUST be the first import. ES module
// evaluation order means its body runs before any subsequent import is
// evaluated, including the WDK module tree which depends on Buffer being
// available on globalThis at module-load time. Reordering this import
// breaks SW registration with "Status code: 15". See F-MV3-01.
import './polyfill-globals';

import WDK from '@tetherto/wdk';
import WalletManagerEvm from '@tetherto/wdk-wallet-evm';
import { PLASMA_TESTNET } from '@wdk-phase0/shared';

// MV3 Service Worker entry — Phase 0 Test 09.
//
// Validates WDK + Plasma testnet initialization in the MV3 SW context, with
// the polyfill recipe from Test 08 PLUS the F-MV3-01 polyfill-globals.ts
// workaround for @crxjs not propagating vite-plugin-node-polyfills into
// the SW chunk.
//
// Lifecycle behaviors under test:
//   1. Cold start — first message from popup spawns SW, WDK initializes,
//      derives EVM address, returns it.
//   2. Warm path — second message from popup arrives at live SW, returns
//      address from in-memory state.
//   3. SW restart survival — user force-terminates SW via Chrome devtools,
//      third message spawns SW fresh, re-initializes WDK from
//      chrome.storage.local cache, returns the SAME address.
//
// State persistence: test mnemonic in chrome.storage.local PLAINTEXT.
// This is the Phase 0 test mnemonic — no real funds. Phase 1 will store
// encrypted via the vault module from Test 04.

const TEST_MNEMONIC = import.meta.env.TEST_MNEMONIC?.trim() ?? '';
const PLASMA_RPC =
  import.meta.env.PLASMA_TESTNET_RPC?.trim() || PLASMA_TESTNET.rpcUrl;

let wdk: WDK | null = null;
let signerAddress: string | null = null;
let initialized: Promise<void> | null = null;
let initStartedAt: number | null = null;
let initFinishedAt: number | null = null;

async function initializeWdk(): Promise<void> {
  initStartedAt = Date.now();

  let mnemonic: string;
  const stored = await chrome.storage.local.get('phase0_test_mnemonic');
  if (typeof stored.phase0_test_mnemonic === 'string') {
    mnemonic = stored.phase0_test_mnemonic;
    console.log('[bg] mnemonic restored from chrome.storage.local');
  } else {
    if (!TEST_MNEMONIC) {
      throw new Error(
        'TEST_MNEMONIC not provided to extension build — check repo-root .env'
      );
    }
    mnemonic = TEST_MNEMONIC;
    await chrome.storage.local.set({ phase0_test_mnemonic: mnemonic });
    console.log('[bg] mnemonic persisted to chrome.storage.local (first run)');
  }

  wdk = new WDK(mnemonic);
  wdk.registerWallet('plasma-testnet', WalletManagerEvm, {
    provider: PLASMA_RPC,
    chainId: PLASMA_TESTNET.chainId,
  });

  const account = await wdk.getAccount('plasma-testnet', 0);
  signerAddress = await account.getAddress();

  initFinishedAt = Date.now();
  console.log(
    `[bg] WDK initialized in ${initFinishedAt - initStartedAt}ms; signer: ${signerAddress}`
  );
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (!initialized) {
        initialized = initializeWdk();
      }
      await initialized;

      switch (message?.type) {
        case 'GET_ADDRESS': {
          sendResponse({
            ok: true,
            address: signerAddress,
            initMs:
              initStartedAt && initFinishedAt
                ? initFinishedAt - initStartedAt
                : null,
            swSpawnedAt: initStartedAt,
          });
          break;
        }
        case 'GET_STATE': {
          sendResponse({
            ok: true,
            wdkInitialized: wdk !== null,
            address: signerAddress,
            swSpawnedAt: initStartedAt,
          });
          break;
        }
        default:
          sendResponse({
            ok: false,
            error: `Unknown message type: ${String(message?.type)}`,
          });
      }
    } catch (err) {
      console.error('[bg] error handling message:', err);
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  return true;
});

self.addEventListener('install', () => {
  console.log('[bg] SW install event');
});
self.addEventListener('activate', () => {
  console.log('[bg] SW activate event');
});
