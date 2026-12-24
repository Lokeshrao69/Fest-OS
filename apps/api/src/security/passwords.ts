import { hash, verify } from '@node-rs/argon2';
// Argon2id, OWASP minimum profile: 19 MiB, 2 iterations, 1 lane.
const opts = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };
export const hashPassword = (p: string) => hash(p, opts);
let decoy: Promise<string> | undefined;
/** Verifies against a decoy when the account is unknown, so response time does not reveal which emails exist. */
export async function checkPassword(stored: string | null | undefined, given: string) {
  const ok = await verify(stored ?? (await (decoy ??= hashPassword('decoy-password-0'))), given).catch(() => false);
  return ok && !!stored;
}
