import type { VaultBlob, VaultStorage } from '@wdk-phase0/shared';

// IndexedDB-backed VaultStorage adapter for Test 04.
//
// IMPORTANT — for Test 09 / Phase 1 MV3 service worker:
// IndexedDB IS available in MV3 service workers, BUT the SW can be terminated
// at any moment after ~30 seconds of inactivity, potentially mid-transaction.
// For Phase 1 production code, vault transactions must be short and any
// long-running write batches need to be split or made resumable. Phase 0
// Test 04 ignores this because the test runs in a dedicated Worker which
// is not subject to MV3 SW lifecycle constraints. Test 09 will exercise
// the MV3 case explicitly.
//
// Tamper hook (tamperCiphertext) is a test-only backdoor used by Test 04
// to flip one byte in the stored ciphertext, verifying AES-GCM auth tag
// rejects modified blobs. It is NOT part of the Phase 1 VaultStorage
// interface — it lives only on this concrete adapter behind a separate
// method name. The PhaseZeroVault interface remains clean.

const DB_NAME = 'phase0-vault-test';
const STORE_NAME = 'vault';
const KEY = 'singleton';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const indexedDbVaultStorage: VaultStorage & {
  tamperCiphertext(): Promise<void>;
} = {
  async put(blob) {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(blob, KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('tx aborted'));
      });
    } finally {
      db.close();
    }
  },

  async get() {
    const db = await openDb();
    try {
      return await new Promise<VaultBlob | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY);
        req.onsuccess = () => resolve((req.result as VaultBlob | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  },

  async delete() {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  },

  async tamperCiphertext() {
    const blob = await this.get();
    if (!blob) throw new Error('No vault blob to tamper — call store() first');
    // Flip the first byte of the ciphertext. AES-GCM auth tag must reject this.
    const corrupted = new Uint8Array(blob.cipher.ciphertext);
    corrupted[0] = corrupted[0] ^ 0xff;
    await this.put({
      ...blob,
      cipher: { ...blob.cipher, ciphertext: corrupted },
    });
  },
};
