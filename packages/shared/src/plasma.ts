/**
 * Plasma chain constants — locked per Plasma docs.
 *   https://www.plasma.to/docs/plasma-chain/introduction/start-here
 *
 * Plasma is fully EVM-compatible (EIP-1559 fees, EIP-4337 / EIP-7702
 * AA supported). Per project decision (PRD 01 §5), we register Plasma
 * via the WDK EVM wallet module with these constants — no dedicated
 * Plasma wallet module is required.
 */

export const PLASMA_MAINNET = {
  chainId: 9745,
  name: 'Plasma',
  shortName: 'plasma',
  rpcUrl: 'https://rpc.plasma.to',
  nativeCurrency: { name: 'XPL', symbol: 'XPL', decimals: 18 },
  blockExplorerUrl: 'https://plasmascan.to',
} as const;

export const PLASMA_TESTNET = {
  chainId: 9746,
  name: 'Plasma Testnet',
  shortName: 'plasma-testnet',
  rpcUrl: 'https://testnet-rpc.plasma.to',
  nativeCurrency: { name: 'XPL', symbol: 'XPL', decimals: 18 },
  blockExplorerUrl: 'https://testnet.plasmascan.to',
} as const;

/**
 * USDT0 on Plasma — same hex address as Ethereum mainnet USDT
 * but a distinct contract per chain. 6 decimals.
 */
export const PLASMA_USDT0 = {
  address: '0xdAC17F958D2ee523a2206206994597C13D831ec7' as const,
  decimals: 6,
  symbol: 'USDT',
} as const;
