import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { serverInputSchema, t, daysUntil, maskSecret } from '@ai1panel/shared';
import { signHmacSha256, signMd5, buildAuthHeaders } from '../src/onepanel/signer';
import { SecretBox } from '../src/security/crypto';
import { hashPassword, verifyPassword } from '../src/security/password';
import { consumeRecoveryCode, currentTotp, generateRecoveryCodes, generateTotpSecret, hashRecoveryCodes, verifyTotp } from '../src/security/totp';
import { decodeLogFrame } from '../src/routes/nodes/containers';
import { redact } from '../src/services/audit';

describe('1Panel signer', () => {
  it('produces deterministic lowercase hex tokens', () => {
    expect(signMd5('abc123', '1700000000')).toMatch(/^[0-9a-f]{32}$/);
    expect(signMd5('abc123', '1700000000')).toBe(signMd5('abc123', '1700000000'));
    expect(signHmacSha256('abc123', '1700000000')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('matches known md5 / hmac-sha256 vectors', async () => {
    const { createHash, createHmac } = await import('node:crypto');
    const md5 = createHash('md5').update('1panelK3y1700000000').digest('hex');
    const hmac = createHmac('sha256', 'K3y').update('1panel:1700000000').digest('hex');
    expect(signMd5('K3y', '1700000000')).toBe(md5);
    expect(signHmacSha256('K3y', '1700000000')).toBe(hmac);
    expect(hmac).toHaveLength(64);
  });

  it('builds headers with second-precision timestamps', () => {
    const h = buildAuthHeaders('K3y', 'hmac-sha256', 1_700_000_000_999);
    expect(h['1Panel-Timestamp']).toBe('1700000000');
    expect(h['1Panel-Token']).toBe(signHmacSha256('K3y', '1700000000'));
  });
});

describe('SecretBox (AES-256-GCM)', () => {
  const box = new SecretBox(randomBytes(32));

  it('round-trips and randomises IVs', () => {
    const a = box.encrypt('super-secret-api-key');
    const b = box.encrypt('super-secret-api-key');
    expect(a).not.toBe(b);
    expect(a.startsWith('v1:')).toBe(true);
    expect(box.decrypt(a)).toBe('super-secret-api-key');
  });

  it('rejects tampered ciphertext and wrong keys', () => {
    const enc = box.encrypt('payload');
    const parts = enc.split(':');
    const data = Buffer.from(parts[3]!, 'base64url');
    data[0] = data[0]! ^ 0xff;
    parts[3] = data.toString('base64url');
    expect(() => box.decrypt(parts.join(':'))).toThrow();
    expect(() => new SecretBox(randomBytes(32)).decrypt(enc)).toThrow();
  });
});

describe('password hashing', () => {
  it('verifies correct and rejects wrong passwords', async () => {
    const hash = await hashPassword('correct horse 42');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse 42', hash)).toBe(true);
    expect(await verifyPassword('wrong horse 42', hash)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});

describe('TOTP + recovery codes', () => {
  it('accepts the current code only', () => {
    const secret = generateTotpSecret();
    expect(verifyTotp(secret, currentTotp(secret))).toBe(true);
    expect(verifyTotp(secret, '000000') && verifyTotp(secret, '000001')).toBe(false);
    expect(verifyTotp(secret, 'abc')).toBe(false);
  });

  it('consumes each recovery code once', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    let stored: string | null = hashRecoveryCodes(codes);
    stored = consumeRecoveryCode(stored, codes[0]!.toUpperCase());
    expect(stored).not.toBeNull();
    expect(consumeRecoveryCode(stored, codes[0]!)).toBeNull();
    expect(JSON.parse(stored!)).toHaveLength(7);
  });
});

describe('helpers', () => {
  it('decodes base64 log frames and keeps plain text', () => {
    expect(decodeLogFrame(Buffer.from('hello world\n').toString('base64'))).toBe('hello world\n');
    expect(decodeLogFrame('not base64 at all!')).toBe('not base64 at all!');
  });

  it('redacts secrets in audit text', () => {
    expect(redact('{"apiKey":"abcd","name":"x"}')).toBe('{"apiKey":"***","name":"x"}');
  });

  it('normalises server URLs and validates schemes', () => {
    expect(serverInputSchema.parse({ name: 'a', url: 'https://1.2.3.4:28080/', apiKey: 'k' }).url).toBe('https://1.2.3.4:28080');
    expect(serverInputSchema.safeParse({ name: 'a', url: 'ftp://x', apiKey: 'k' }).success).toBe(false);
  });

  it('formats and translates', () => {
    expect(maskSecret('abcdefghijkl')).toBe('abcd••••••••ijkl');
    expect(daysUntil('0001-01-01T00:00:00Z')).toBeNull();
    expect(daysUntil(new Date(Date.now() + 3.5 * 86_400_000).toISOString())).toBe(3);
    expect(t('fleet.summaryOnline', { online: 2, total: 3 })).toBe('2 / 3 在线');
    expect(t('no.such.key')).toBe('no.such.key');
  });
});
