/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly TEST_MNEMONIC?: string;
  readonly TEST_FUNDED_ADDRESS?: string;
  readonly WDK_INDEXER_API_KEY?: string;
  readonly WDK_INDEXER_BASE_URL?: string;
  readonly PLASMA_TESTNET_RPC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
