import { eq, lt } from 'drizzle-orm';
import type { Db } from '../db';
import { adminUsers, sessions, type AdminRow } from '../db/schema';
import { AppError } from '../lib/errors';
import { randomToken, sha256Hex, type SecretBox } from '../security/crypto';
import { hashPassword, verifyPassword } from '../security/password';
import {
  consumeRecoveryCode,
  describeTotp,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCodes,
  verifyTotp,
} from '../security/totp';

const iso = () => new Date().toISOString();

export interface SessionInfo {
  user: AdminRow;
  sessionId: string;
  expiresAt: number;
}

/** Single-admin account, DB-backed opaque sessions and TOTP. */
export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly box: SecretBox,
    private readonly sessionTtlMs: number,
  ) {}

  async getAdmin(): Promise<AdminRow | undefined> {
    return this.db.select().from(adminUsers).limit(1).get();
  }

  async isInitialized(): Promise<boolean> {
    return !!(await this.getAdmin());
  }

  async setup(username: string, password: string): Promise<AdminRow> {
    if (await this.isInitialized()) throw new AppError('ALREADY_INITIALIZED');
    const ts = iso();
    return this.db
      .insert(adminUsers)
      .values({ username, passwordHash: await hashPassword(password), totpEnabled: false, createdAt: ts, updatedAt: ts })
      .returning()
      .get();
  }

  /**
   * Verifies credentials. Returns `needOtp` when the password matched but the
   * second factor is missing; throws OTP_INVALID on a wrong code.
   */
  async verifyLogin(username: string, password: string, otp?: string): Promise<{ user: AdminRow; needOtp: boolean }> {
    const admin = await this.getAdmin();
    // always run scrypt to keep timing similar for unknown usernames
    const ok = admin
      ? (await verifyPassword(password, admin.passwordHash)) && admin.username === username
      : (await verifyPassword(password, 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAA'), false);
    if (!admin || !ok) throw new AppError('UNAUTHORIZED', 'auth.invalidCredentials');
    if (!admin.totpEnabled) return { user: admin, needOtp: false };
    if (!otp) return { user: admin, needOtp: true };

    const secret = admin.totpSecretEnc ? this.box.decrypt(admin.totpSecretEnc) : null;
    if (secret && verifyTotp(secret, otp)) return { user: admin, needOtp: false };
    const remaining = consumeRecoveryCode(admin.recoveryCodesHash, otp);
    if (remaining !== null) {
      await this.db.update(adminUsers).set({ recoveryCodesHash: remaining, updatedAt: iso() }).where(eq(adminUsers.id, admin.id)).run();
      return { user: admin, needOtp: false };
    }
    throw new AppError('OTP_INVALID');
  }

  async createSession(userId: number, ip: string | null, userAgent: string | null): Promise<{ token: string; expiresAt: number }> {
    const token = randomToken(32);
    const expiresAt = Date.now() + this.sessionTtlMs;
    await this.db
      .insert(sessions)
      .values({ id: sha256Hex(token), userId, ip, userAgent: userAgent?.slice(0, 300) ?? null, expiresAt, createdAt: iso() })
      .run();
    return { token, expiresAt };
  }

  async resolveSession(token: string | undefined): Promise<SessionInfo | null> {
    if (!token) return null;
    const id = sha256Hex(token);
    const s = await this.db.select().from(sessions).where(eq(sessions.id, id)).get();
    if (!s) return null;
    if (s.expiresAt < Date.now()) {
      await this.db.delete(sessions).where(eq(sessions.id, id)).run();
      return null;
    }
    const user = await this.db.select().from(adminUsers).where(eq(adminUsers.id, s.userId)).get();
    if (!user) return null;
    // sliding refresh once less than half of the lifetime is left
    let expiresAt = s.expiresAt;
    if (expiresAt - Date.now() < this.sessionTtlMs / 2) {
      expiresAt = Date.now() + this.sessionTtlMs;
      await this.db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id)).run();
    }
    return { user, sessionId: id, expiresAt };
  }

  async destroySession(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.db.delete(sessions).where(eq(sessions.id, sha256Hex(token))).run();
  }

  async destroyOtherSessions(userId: number, keepSessionId: string): Promise<void> {
    const all = await this.db.select().from(sessions).where(eq(sessions.userId, userId));
    for (const s of all) if (s.id !== keepSessionId) await this.db.delete(sessions).where(eq(sessions.id, s.id)).run();
  }

  async pruneSessions(): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, Date.now())).run();
  }

  async changePassword(user: AdminRow, current: string, next: string): Promise<void> {
    if (!(await verifyPassword(current, user.passwordHash))) throw new AppError('UNAUTHORIZED', 'auth.invalidCredentials');
    await this.db
      .update(adminUsers)
      .set({ passwordHash: await hashPassword(next), updatedAt: iso() })
      .where(eq(adminUsers.id, user.id))
      .run();
  }

  async beginTotp(user: AdminRow) {
    const secret = generateTotpSecret();
    await this.db.update(adminUsers).set({ totpPendingEnc: this.box.encrypt(secret), updatedAt: iso() }).where(eq(adminUsers.id, user.id)).run();
    return describeTotp(secret, user.username);
  }

  async enableTotp(user: AdminRow, code: string): Promise<string[]> {
    const fresh = await this.db.select().from(adminUsers).where(eq(adminUsers.id, user.id)).get();
    if (!fresh?.totpPendingEnc) throw new AppError('VALIDATION', 'no pending TOTP setup');
    const secret = this.box.decrypt(fresh.totpPendingEnc);
    if (!verifyTotp(secret, code)) throw new AppError('OTP_INVALID');
    const codes = generateRecoveryCodes();
    await this.db
      .update(adminUsers)
      .set({
        totpSecretEnc: this.box.encrypt(secret),
        totpPendingEnc: null,
        totpEnabled: true,
        recoveryCodesHash: hashRecoveryCodes(codes),
        updatedAt: iso(),
      })
      .where(eq(adminUsers.id, user.id))
      .run();
    return codes;
  }

  async disableTotp(user: AdminRow, password: string, code: string): Promise<void> {
    if (!(await verifyPassword(password, user.passwordHash))) throw new AppError('UNAUTHORIZED', 'auth.invalidCredentials');
    const secret = user.totpSecretEnc ? this.box.decrypt(user.totpSecretEnc) : null;
    const validCode = (secret && verifyTotp(secret, code)) || consumeRecoveryCode(user.recoveryCodesHash, code) !== null;
    if (!validCode) throw new AppError('OTP_INVALID');
    await this.db
      .update(adminUsers)
      .set({ totpEnabled: false, totpSecretEnc: null, totpPendingEnc: null, recoveryCodesHash: null, updatedAt: iso() })
      .where(eq(adminUsers.id, user.id))
      .run();
  }
}
