// usage: npm run hash-password -- "your password"  → prints the ACCESS_PASSWORD_HASH line for .env
import { randomBytes, scryptSync } from 'node:crypto';
const pw = process.argv[2];
if (!pw) { console.error('usage: npm run hash-password -- "<password>"'); process.exit(1); }
const salt = randomBytes(16);
console.log(`ACCESS_PASSWORD_HASH=scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 32).toString('hex')}`);
