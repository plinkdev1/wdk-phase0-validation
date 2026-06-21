import * as Comlink from 'comlink';
import { recoverTypedDataAddress } from 'viem';
import {
  buildTransferWithAuthorization,
  PLASMA_TESTNET,
  PLASMA_EIP3009_DOMAIN,
  PLASMA_USDT0,
} from '@wdk-phase0/shared';
import type { TestResult } from '@wdk-phase0/shared';

/**
 * Test 06 — x402 ("402 Payment Required") payments, EIP-3009 "exact" scheme.
 *
 * Phase 1 capability check: x402's canonical EVM scheme is a signed EIP-3009
 * `transferWithAuthorization`, so a WDK wallet can pay an HTTP 402 challenge by
 * signing an authorization, and a facilitator can verify it off-chain. This
 * test exercises the full round-trip in a browser-class context:
 *
 *   1. server issues x402 PaymentRequirements (the 402 `accepts` entry)
 *   2. the worker (the wallet) signs the EIP-3009 authorization for them
 *   3. the payment is packed into the base64 `X-PAYMENT` header and decoded back
 *   4. a facilitator verifies it: recover the signer (viem) + check recipient,
 *      amount, and validity window
 *   5. negative control — a tampered amount must fail signer recovery
 *
 * Like Test 05, signing happens inside the Worker and recovery on the main
 * thread (cross-implementation: ethers sign → viem recover). No on-chain
 * settlement — that is a facilitator/relayer concern (Phase 1).
 */

const SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';

type WorkerApi = {
  init(args: { mnemonic: string; evmRpc: string; solanaRpc: string }): Promise<void>;
  call(method: string, params?: { chain?: string; index?: number }): Promise<unknown>;
  eip3009_sign(args: {
    payload: ReturnType<typeof buildTransferWithAuthorization>;
  }): Promise<{ signature: string; signerAddress: string }>;
  dispose(): Promise<void>;
};

export async function runTest06(): Promise<TestResult> {
  const t0 = performance.now();
  const meta = { id: '06' as const, name: 'x402 Payments (EIP-3009 exact scheme)' };

  const mnemonic = import.meta.env.TEST_MNEMONIC?.trim();
  if (!mnemonic) {
    return { ...meta, status: 'fail', evidence: 'TEST_MNEMONIC missing from .env', durationMs: performance.now() - t0 };
  }

  const worker = new Worker(new URL('../workers/comlink-worker.ts', import.meta.url), { type: 'module' });
  const api = Comlink.wrap<WorkerApi>(worker);

  const findings: string[] = [];
  const failures: string[] = [];

  try {
    await api.init({
      mnemonic,
      evmRpc: import.meta.env.PLASMA_TESTNET_RPC?.trim() || PLASMA_TESTNET.rpcUrl,
      solanaRpc: SOLANA_DEVNET_RPC,
    });

    const signer = (await api.call('account.getAddress', { chain: 'plasma-testnet', index: 0 })) as `0x${string}`;
    findings.push(`worker signer (payer): ${signer}`);

    // 1) Server-side x402 PaymentRequirements (the 402 `accepts` entry).
    const payTo = '0x0000000000000000000000000000000000000002' as `0x${string}`;
    const now = Math.floor(Date.now() / 1000);
    const requirements = {
      scheme: 'exact',
      network: `eip155:${PLASMA_EIP3009_DOMAIN.chainId}`,
      maxAmountRequired: '1000000', // 1 USDT0 (6 decimals)
      payTo,
      asset: PLASMA_USDT0.address,
      maxTimeoutSeconds: 120,
      extra: { name: PLASMA_EIP3009_DOMAIN.name, version: PLASMA_EIP3009_DOMAIN.version },
    };
    findings.push(`402 requirements: ${requirements.maxAmountRequired} ${PLASMA_USDT0.symbol} → ${payTo}`);

    // 2) Wallet signs the EIP-3009 authorization for those requirements.
    const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
    const nonceHex = ('0x' + Array.from(nonceBytes).map((b) => b.toString(16).padStart(2, '0')).join('')) as `0x${string}`;
    const payload = buildTransferWithAuthorization({ from: signer, to: payTo, valueRaw: 1_000_000n, nonce: nonceHex });
    const { signature } = await api.eip3009_sign({ payload });
    findings.push(`signed authorization in worker (sig length ${signature.length})`);

    // 3) Pack the x402 payment + X-PAYMENT header, then decode it back.
    const authorization = {
      from: payload.message.from,
      to: payload.message.to,
      value: String(payload.message.value),
      validAfter: String(payload.message.validAfter),
      validBefore: String(payload.message.validBefore),
      nonce: payload.message.nonce,
    };
    const payment = { x402Version: 1, scheme: 'exact', network: requirements.network, payload: { signature, authorization } };
    const header = btoa(JSON.stringify(payment));
    const decoded = JSON.parse(atob(header));
    if (JSON.stringify(decoded) !== JSON.stringify(payment)) failures.push('X-PAYMENT header did not round-trip');
    else findings.push(`X-PAYMENT header round-trips (base64, ${header.length} chars)`);

    // 4) Facilitator verification: recover the payer + check requirements.
    const recovered = await recoverTypedDataAddress({
      domain: payload.domain,
      types: payload.types,
      primaryType: payload.primaryType,
      message: payload.message,
      signature: signature as `0x${string}`,
    });
    if (recovered.toLowerCase() !== signer.toLowerCase()) failures.push(`payer mismatch: recovered ${recovered} != ${signer}`);
    else findings.push(`facilitator recovered payer: ${recovered}`);
    if (decoded.payload.authorization.to.toLowerCase() !== payTo.toLowerCase()) failures.push('recipient does not match requirements');
    if (BigInt(decoded.payload.authorization.value) < BigInt(requirements.maxAmountRequired)) failures.push('amount below required');
    if (Number(decoded.payload.authorization.validBefore) <= now) failures.push('authorization already expired');
    if (failures.length === 0) findings.push('x402 exact-scheme payment VERIFIED (payer + recipient + amount + validity)');

    // 5) Negative control: a tampered amount must not recover the signer.
    const tampered = { ...payload, message: { ...payload.message, value: 1n } };
    const tamperedRecovered = await recoverTypedDataAddress({
      domain: tampered.domain,
      types: tampered.types,
      primaryType: tampered.primaryType,
      message: tampered.message,
      signature: signature as `0x${string}`,
    });
    if (tamperedRecovered.toLowerCase() === signer.toLowerCase()) failures.push('tampered amount still recovered the signer (signature not bound to value)');
    else findings.push('tampered amount correctly fails signer recovery (replay/forgery resistant)');
  } catch (err) {
    failures.push(`exception: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await api.dispose().catch(() => {});
    worker.terminate();
  }

  return {
    ...meta,
    status: failures.length === 0 ? 'pass' : 'fail',
    evidence: [...findings.map((f) => `✓ ${f}`), ...failures.map((f) => `✗ ${f}`)].join('\n'),
    durationMs: performance.now() - t0,
  };
}
