// Phase 0 vault module — prototype for Phase 1's wdk-web-core Vault class.
//
// Master Agent (Session 01 Test 04 ack §3): the API shape (PhaseZeroVault)
// is load-bearing. wdk-web-core's runtime will expose this same shape.
// Changes here propagate to the Phase 1 spec.
//
// Security envelope:
//   - PBKDF2-SHA256, 600k iterations (OWASP 2023 recommendation for SHA-256)
//   - AES-GCM 256, 16-byte salt, 12-byte IV, 128-bit auth tag appended
//   - Authenticated encryption: wrong password OR tampered ciphertext both
//     reject loud with WebCrypto OperationError. Test 04 verifies both
//     negative paths — this is the actual security validation of the scheme.
//
// KDF + cipher parameters are exported as named constants so Phase 1 can
// migrate to higher iteration counts. The vault blob carries `kdf.iterations`
// per-record, so old blobs decrypt under their original params while new
// writes use the current params (re-derive on unlock pattern).
//
// Note on Uint8Array<ArrayBuffer> typing: TypeScript 5.7+ made the typed
// array generic. WebCrypto's BufferSource requires ArrayBufferView<ArrayBuffer>
// specifically (not ArrayBufferLike, which includes SharedArrayBuffer).
// Declaring fields as Uint8Array<ArrayBuffer> matches the runtime guarantee
// (we never store SharedArrayBuffer-backed views) and keeps decrypt/deriveKey
// call sites type-clean.

export const KDF_PARAMS = {
  iterations: 600_000,
  hash: 'SHA-256',
  saltBytes: 16,
} as const;

export const CIPHER_PARAMS = {
  algorithm: 'AES-GCM',
  keyBytes: 32, // 256-bit key
  ivBytes: 12,
} as const;

export interface VaultBlob {
  version: 1;
  kdf: {
    iterations: number;
    hash: 'SHA-256';
    salt: Uint8Array<ArrayBuffer>;
  };
  cipher: {
    algorithm: 'AES-GCM';
    iv: Uint8Array<ArrayBuffer>;
    ciphertext: Uint8Array<ArrayBuffer>; // includes 128-bit auth tag appended by AES-GCM
  };
}

export interface VaultStorage {
  put(blob: VaultBlob): Promise<void>;
  get(): Promise<VaultBlob | null>;
  delete(): Promise<void>;
}

export interface PhaseZeroVault {
  store(args: { password: string; plaintext: string }): Promise<void>;
  load(args: { password: string }): Promise<string>;
  clear(): Promise<void>;
}

export function createVault(storage: VaultStorage): PhaseZeroVault {
  return {
    async store({ password, plaintext }) {
      const salt = crypto.getRandomValues(new Uint8Array(KDF_PARAMS.saltBytes));
      const key = await deriveKey(password, salt, KDF_PARAMS.iterations);
      const iv = crypto.getRandomValues(new Uint8Array(CIPHER_PARAMS.ivBytes));
      const plaintextBytes = new TextEncoder().encode(plaintext);
      const ciphertextBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        plaintextBytes
      );
      await storage.put({
        version: 1,
        kdf: { iterations: KDF_PARAMS.iterations, hash: 'SHA-256', salt },
        cipher: { algorithm: 'AES-GCM', iv, ciphertext: new Uint8Array(ciphertextBuf) },
      });
    },

    async load({ password }) {
      const blob = await storage.get();
      if (!blob) {
        throw new Error('No vault blob in storage');
      }
      if (blob.version !== 1) {
        throw new Error(
          `Unsupported vault version: ${(blob as { version: number }).version}`
        );
      }
      const key = await deriveKey(password, blob.kdf.salt, blob.kdf.iterations);
      // crypto.subtle.decrypt throws OperationError on AES-GCM auth tag
      // failure — happens with wrong password OR tampered ciphertext.
      // The throw is the security guarantee. Never returns garbage on bad auth.
      const plaintextBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: blob.cipher.iv },
        key,
        blob.cipher.ciphertext
      );
      return new TextDecoder().decode(plaintextBuf);
    },

    async clear() {
      await storage.delete();
    },
  };
}

async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  const passwordBytes = new TextEncoder().encode(password);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    passwordBytes,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: KDF_PARAMS.hash,
      salt,
      iterations,
    },
    baseKey,
    {
      name: CIPHER_PARAMS.algorithm,
      length: CIPHER_PARAMS.keyBytes * 8,
    },
    false, // not extractable — same posture Phase 1 holds
    ['encrypt', 'decrypt']
  );
}
