// Creates .env from .env.example and fills every empty secret with a random value.
// Secrets are written to the file only; nothing is printed.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const SECRET_KEYS = ['PGPASSWORD', 'SESSION_SECRET', 'SEED_ADMIN_PASSWORD'];

if (existsSync('.env')) {
  console.log('.env already exists, left unchanged');
  process.exit(0);
}

let content = readFileSync('.env.example', 'utf8');
for (const key of SECRET_KEYS) {
  content = content.replace(
    new RegExp(`^${key}=$`, 'm'),
    `${key}=${randomBytes(32).toString('base64url')}`,
  );
}
writeFileSync('.env', content);
chmodSync('.env', 0o600);
console.log('.env created with generated secrets');
