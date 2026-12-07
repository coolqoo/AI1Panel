import { z } from 'zod';

export const AUTH_MODES = ['auto', 'hmac-sha256', 'md5'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];
export type ResolvedAuthMode = Exclude<AuthMode, 'auto'>;

const panelUrl = z
  .string()
  .trim()
  .min(1, 'server.validation.urlRequired')
  .refine((value) => {
    try {
      const u = new URL(value);
      return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname && !u.username && !u.password;
    } catch {
      return false;
    }
  }, 'server.validation.urlInvalid')
  .transform((value) => {
    const u = new URL(value);
    // keep origin + optional sub-path, drop trailing slash
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  });

export const serverInputSchema = z.object({
  name: z.string().trim().min(1, 'server.validation.nameRequired').max(64),
  url: panelUrl,
  /** empty string on update means "keep existing key" */
  apiKey: z.string().trim().max(256).optional().default(''),
  authMode: z.enum(AUTH_MODES).default('auto'),
  allowInsecureTls: z.boolean().default(false),
  groupId: z.number().int().positive().nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(24)).max(12).default([]),
  panelEntrance: z.string().trim().max(128).default(''),
  remark: z.string().trim().max(500).default(''),
});
export type ServerInput = z.input<typeof serverInputSchema>;
export type ServerInputParsed = z.output<typeof serverInputSchema>;

export const serverTestSchema = z.object({
  /** when testing an existing node, the stored key is used if apiKey is blank */
  id: z.number().int().positive().optional(),
  url: panelUrl,
  apiKey: z.string().trim().max(256).optional().default(''),
  authMode: z.enum(AUTH_MODES).default('auto'),
  allowInsecureTls: z.boolean().default(false),
});
export type ServerTestInput = z.input<typeof serverTestSchema>;

export const groupInputSchema = z.object({
  name: z.string().trim().min(1).max(32),
  sortOrder: z.number().int().default(0),
});
export type GroupInput = z.input<typeof groupInputSchema>;

export interface ServerGroup {
  id: number;
  name: string;
  sortOrder: number;
}

export interface ServerNode {
  id: number;
  name: string;
  url: string;
  groupId: number | null;
  tags: string[];
  authMode: AuthMode;
  resolvedAuthMode: ResolvedAuthMode | null;
  allowInsecureTls: boolean;
  panelEntrance: string;
  remark: string;
  /** e.g. "ab12••••••••9f3c"; the plain key never leaves the server */
  apiKeyMasked: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServerTestResult {
  ok: boolean;
  latencyMs: number | null;
  resolvedAuthMode: ResolvedAuthMode | null;
  hostname: string | null;
  os: string | null;
  error: string | null;
}
