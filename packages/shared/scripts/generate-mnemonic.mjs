// packages/shared/scripts/generate-mnemonic.mjs
//
// One-off helper: generates a 128-bit test mnemonic and derives
// the address-0 (EVM default path m/44'/60'/0'/0/0) so the user
// can fund it via https://gas.zip/faucet/plasma before Test 07.
//
// Idempotent: if .env already contains TEST_MNEMONIC, this script
// re-derives the address without regenerating the seed.

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { generateMnemonic } from 'bip39';
import { mnemonicToAccount } from 'viem/accounts';

const envPath = resolve(process.cwd(), '../../.env');

function readExistingMnemonic() {
  if (!existsSync(envPath)) return null;
  const content = readFileSync(envPath, 'utf8');
  const match = content.match(/^TEST_MNEMONIC=(.+)$/m);
  return match && match[1].trim() ? match[1].trim() : null;
}

const existing = readExistingMnemonic();

if (existing) {
  const account = mnemonicToAccount(existing);
  console.log('================================================');
  console.log('  Existing TEST_MNEMONIC found in .env');
  console.log('================================================');
  console.log('');
  console.log('Derived address-0 from existing mnemonic:');
  console.log('  ' + account.address);
  console.log('');
  console.log('This is the address that needs testnet XPL.');
  console.log('  Faucet: https://gas.zip/faucet/plasma');
  console.log('');
  process.exit(0);
}

const mnemonic = generateMnemonic(128);
const account = mnemonicToAccount(mnemonic);

console.log('================================================');
console.log('  Phase 0 Test Mnemonic Generated');
console.log('================================================');
console.log('');
console.log('  TEST_MNEMONIC=' + mnemonic);
console.log('  TEST_FUNDED_ADDRESS=' + account.address);
console.log('');
console.log('Next steps:');
console.log('  1. Copy .env.example to .env if you have not already.');
console.log('  2. Paste the two values above into .env.');
console.log('  3. Visit the Plasma testnet faucet:');
console.log('       https://gas.zip/faucet/plasma');
console.log('     Request XPL for:  ' + account.address);
console.log('  4. Wait for the funding tx to confirm (~30-60 sec).');
console.log('  5. Tell the dev agent the address is funded.');
console.log('');
console.log('WARNING: this is a TEST mnemonic. Never fund it with real value.');
console.log('         Never reuse it for production.');
