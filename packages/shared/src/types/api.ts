/** Error payload returned by every ai1Panel API endpoint on failure. */
export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'NOT_INITIALIZED'
  | 'ALREADY_INITIALIZED'
  | 'OTP_REQUIRED'
  | 'OTP_INVALID'
  | 'PANEL_AUTH'
  | 'PANEL_UNREACHABLE'
  | 'PANEL_TLS'
  | 'PANEL_TIMEOUT'
  | 'PANEL_ERROR'
  | 'INTERNAL';

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface PageQuery {
  page: number;
  pageSize: number;
}
