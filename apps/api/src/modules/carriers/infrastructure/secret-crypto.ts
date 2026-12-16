import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { SecretCrypto } from '../application/tracking-secret-use-cases.js';

/** HMAC-SHA256 of `message`, hex. The key is the secret's text, as a carrier holds it. */
export function hmacHex(secret: string, message: string): string {
  return createHmac('sha256', secret).update(message).digest('hex');
}

/** AES-256-GCM at rest; `sealed` is `iv.tag.ciphertext` in base64. */
export function createSecretCrypto(keyHex: string): SecretCrypto {
  const key = Buffer.from(keyHex, 'hex');
  return {
    generate: () => randomBytes(32).toString('hex'),
    seal(secret) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.');
    },
    open(sealed) {
      const [iv, tag, data] = sealed.split('.').map((part) => Buffer.from(part, 'base64'));
      const decipher = createDecipheriv('aes-256-gcm', key, iv as Buffer);
      decipher.setAuthTag(tag as Buffer);
      return Buffer.concat([decipher.update(data as Buffer), decipher.final()]).toString('utf8');
    },
    matches(secret, message, signature) {
      const expected = Buffer.from(hmacHex(secret, message), 'hex');
      const given = Buffer.from(signature, 'hex');
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}
