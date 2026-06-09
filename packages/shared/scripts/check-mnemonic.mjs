// packages/shared/scripts/check-mnemonic.mjs
//
// Privacy-preserving diagnostic. Reads TEST_MNEMONIC from the workspace .env
// and reports per-word wordlist membership, plus a SHA-256 fingerprint of the
// full trimmed value so we can compare against what the browser bundle sees.
// Word values themselves are NEVER printed.

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { wordlists, validateMnemonic } from 'bip39';

const envPath = resolve(process.cwd(), '../../.env');
if (!existsSync(envPath)) {
  console.log('FAIL: No .env file at', envPath);
  process.exit(1);
}

const content = readFileSync(envPath, 'utf8');
const match = content.match(/^TEST_MNEMONIC=(.*)$/m);
if (!match) {
  console.log('FAIL: No TEST_MNEMONIC line in .env');
  process.exit(1);
}

const raw = match[1];
const trimmed = raw.trim();
const stripped = trimmed.replace(/^["']|["']$/g, '');
const words = stripped.split(/\s+/).filter(Boolean);

const sha = createHash('sha256').update(stripped, 'utf8').digest('hex').slice(0, 16);

console.log('---------- TEST_MNEMONIC diagnostic (Node) ----------');
console.log('Raw line length:    ', raw.length);
console.log('Trimmed length:     ', trimmed.length);
console.log('Stripped length:    ', stripped.length);
console.log('Word count:         ', words.length);
console.log('');
console.log('SHA-256 (first 16 hex):', sha);
console.log('');
console.log('Per-word check (lengths + wordlist membership):');
words.forEach((word, i) => {
  const inList = wordlists.english.includes(word);
  const flag = inList ? 'OK ' : 'BAD';
  console.log(`  [${String(i + 1).padStart(2)}]  len=${String(word.length).padStart(2)}  ${flag}`);
});
console.log('');
console.log('bip39.wordlists.english.length:', wordlists.english.length, '(expected 2048)');
console.log('first wordlist entry:          ', wordlists.english[0]);
console.log('last wordlist entry:           ', wordlists.english[2047]);
console.log('bip39.validateMnemonic(stripped):', validateMnemonic(stripped));
console.log('-----------------------------------------------------');
