import type { ApiErrorCode } from '@ai1panel/shared';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

const STATUS: Record<ApiErrorCode, ContentfulStatusCode> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  NOT_INITIALIZED: 409,
  ALREADY_INITIALIZED: 409,
  OTP_REQUIRED: 401,
  OTP_INVALID: 401,
  PANEL_AUTH: 502,
  PANEL_UNREACHABLE: 502,
  PANEL_TLS: 502,
  PANEL_TIMEOUT: 504,
  PANEL_ERROR: 502,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly status: ContentfulStatusCode;

  constructor(code: ApiErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
    this.status = STATUS[code];
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
