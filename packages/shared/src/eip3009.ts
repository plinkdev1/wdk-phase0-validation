import type { Address, Hex } from 'viem';
import { PLASMA_MAINNET, PLASMA_USDT0 } from './plasma';

/**
 * EIP-3009 TransferWithAuthorization typed-data builder for Plasma USDT0.
 *
 * Domain values are locked per Plasma docs:
 *   https://www.plasma.to/docs/plasma-chain/stablecoin-native-contracts/zero-fee-usdt-transfers
 *
 * Note (Test 05): We sign locally to validate signature shape and
 * ecrecover. We do NOT submit to the Plasma relayer in Phase 0 —
 * that requires a server-side API key and is out of scope per spec §6.
 */

export const PLASMA_EIP3009_DOMAIN = {
  name: 'USDT0',
  version: '1',
  chainId: PLASMA_MAINNET.chainId,
  verifyingContract: PLASMA_USDT0.address,
} as const;

export const PLASMA_EIP3009_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const;

export interface TransferWithAuthorizationMessage {
  from: Address;
  to: Address;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: Hex;
}

/**
 * Build a fully-formed EIP-712 payload for Plasma USDT0
 * TransferWithAuthorization, ready to pass to viem's
 * `account.signTypedData(...)`.
 *
 * @param args.from         signer address (must derive from the signing key)
 * @param args.to           recipient address
 * @param args.valueRaw     value in raw token units (USDT0 has 6 decimals)
 * @param args.validAfterSec  defaults to (now - 60s)
 * @param args.validBeforeSec defaults to (now + 3600s)
 * @param args.nonce        32-byte unique nonce, hex-encoded with 0x prefix
 */
export function buildTransferWithAuthorization(args: {
  from: Address;
  to: Address;
  valueRaw: bigint;
  validAfterSec?: bigint;
  validBeforeSec?: bigint;
  nonce: Hex;
}): {
  domain: typeof PLASMA_EIP3009_DOMAIN;
  types: typeof PLASMA_EIP3009_TYPES;
  primaryType: 'TransferWithAuthorization';
  message: TransferWithAuthorizationMessage;
} {
  const now = BigInt(Math.floor(Date.now() / 1000));
  return {
    domain: PLASMA_EIP3009_DOMAIN,
    types: PLASMA_EIP3009_TYPES,
    primaryType: 'TransferWithAuthorization',
    message: {
      from: args.from,
      to: args.to,
      value: args.valueRaw,
      validAfter: args.validAfterSec ?? now - 60n,
      validBefore: args.validBeforeSec ?? now + 3600n,
      nonce: args.nonce,
    },
  };
}
