import { z } from 'zod';

const username = z
  .string()
  .trim()
  .min(3, 'auth.validation.usernameMin')
  .max(32, 'auth.validation.usernameMax')
  .regex(/^[a-zA-Z0-9_.-]+$/, 'auth.validation.usernameChars');

const strongPassword = z
  .string()
  .min(10, 'auth.validation.passwordMin')
  .max(128, 'auth.validation.passwordMax')
  .refine((v) => /[a-zA-Z]/.test(v) && /[0-9]/.test(v), 'auth.validation.passwordMix');

export const setupSchema = z.object({
  username,
  password: strongPassword,
});
export type SetupInput = z.infer<typeof setupSchema>;

export const loginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
  /** 6-digit TOTP or a recovery code, only required when 2FA is enabled */
  otp: z.string().trim().optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: strongPassword,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const totpCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'auth.validation.otpFormat'),
});
export type TotpCodeInput = z.infer<typeof totpCodeSchema>;

export const disableTotpSchema = z.object({
  password: z.string().min(1),
  code: z.string().trim().min(6),
});
export type DisableTotpInput = z.infer<typeof disableTotpSchema>;

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  user: { username: string; totpEnabled: boolean } | null;
}

export interface LoginResult {
  /** true when password was correct but a TOTP code is still needed */
  needOtp: boolean;
  user?: { username: string; totpEnabled: boolean };
}

export interface TotpSetupResult {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}

export interface TotpEnableResult {
  recoveryCodes: string[];
}

export interface AuditLogEntry {
  id: number;
  action: string;
  serverId: number | null;
  serverName: string | null;
  target: string | null;
  status: 'success' | 'failed';
  detail: string | null;
  ip: string | null;
  createdAt: string;
}
