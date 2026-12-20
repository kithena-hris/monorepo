import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM under `PAYROLL_ENCRYPTION_KEY`, for the one thing Payroll keeps
 * that a backup or a support query must not yield: a bank account. The
 * employee's id is bound in, so a sealed account copied to another row does
 * not open. Layout: 12-byte IV, ciphertext, 16-byte tag, as base64.
 * Recruiting's sealer, in Payroll's own copy.
 */
export interface Sealer {
  seal(plain: string, boundTo: string): string;
  /** Null when it does not open: another key, another row, or tampered with. */
  open(sealed: string, boundTo: string): string | null;
}

export function aesSealer(key: Uint8Array): Sealer {
  if (key.byteLength !== 32) throw new Error('PAYROLL_ENCRYPTION_KEY must be 32 bytes, base64');
  return {
    seal(plain, boundTo) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(boundTo));
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64');
    },
    open(sealed, boundTo) {
      try {
        const all = Buffer.from(sealed, 'base64');
        const decipher = createDecipheriv('aes-256-gcm', key, all.subarray(0, 12));
        decipher.setAAD(Buffer.from(boundTo));
        decipher.setAuthTag(all.subarray(all.length - 16));
        return Buffer.concat([
          decipher.update(all.subarray(12, all.length - 16)),
          decipher.final(),
        ]).toString('utf8');
      } catch {
        return null;
      }
    },
  };
}

export function sealerFrom(env: Readonly<Record<string, string | undefined>>): Sealer | null {
  const key = env['PAYROLL_ENCRYPTION_KEY'];
  return key ? aesSealer(Buffer.from(key, 'base64')) : null;
}
