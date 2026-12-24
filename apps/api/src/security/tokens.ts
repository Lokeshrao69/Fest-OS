import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.ts';

export const sha256 = (s: string) => createHash('sha256').update(s).digest();
/** 256 bits of randomness. Only sha256(token) is ever stored. */
export const randomToken = () => randomBytes(32).toString('base64url');
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const shortCode = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Pass QR: FEST1.<pass id>.<version>.<HMAC>. Contains no personal data and cannot be produced without PASS_SECRET. */
const sign = (body: string) => createHmac('sha256', env.PASS_SECRET).update(`pass:${body}`).digest('base64url').slice(0, 32);
export function passCredential(passId: string, version: number) {
  const body = `${passId.replaceAll('-', '')}.${version}`;
  return `FEST1.${body}.${sign(body)}`;
}
export function readPassCredential(raw: string): { passId: string; version: number } | null {
  const m = /^FEST1\.([0-9a-f]{32})\.(\d{1,9})\.([\w-]{32})$/.exec(raw.trim());
  if (!m) return null;
  if (!timingSafeEqual(Buffer.from(sign(`${m[1]}.${m[2]}`)), Buffer.from(m[3]))) return null;
  return { passId: m[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), version: Number(m[2]) };
}
