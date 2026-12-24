// Creates .env from .env.example with freshly generated secrets. Never overwrites an existing .env.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (existsSync('.env')) { console.log('.env already exists - leaving it untouched.'); process.exit(0); }
const text = readFileSync('.env.example', 'utf8')
  .replace(/^PASS_SECRET=.*$/m, `PASS_SECRET=${randomBytes(32).toString('hex')}`);
writeFileSync('.env', text);
console.log('Created .env with generated secrets.');
