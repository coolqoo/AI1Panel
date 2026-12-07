import { createHash, createHmac } from 'node:crypto';
import type { ResolvedAuthMode } from '@ai1panel/shared';

/**
 * 1Panel V2 API-key signatures (upstream core/app/auth/api_auth.go):
 *  - md5:          md5("1panel" + apiKey + timestamp)
 *  - hmac-sha256:  hmac_sha256(key=apiKey, msg="1panel:" + timestamp)
 * Newer panels accept both; early V2 releases only accept md5.
 */
export function signMd5(apiKey: string, timestamp: string): string {
  return createHash('md5').update(`1panel${apiKey}${timestamp}`).digest('hex');
}

export function signHmacSha256(apiKey: string, timestamp: string): string {
  return createHmac('sha256', apiKey).update(`1panel:${timestamp}`).digest('hex');
}

export function buildAuthHeaders(apiKey: string, mode: ResolvedAuthMode, now = Date.now()): Record<string, string> {
  const timestamp = String(Math.floor(now / 1000));
  const token = mode === 'md5' ? signMd5(apiKey, timestamp) : signHmacSha256(apiKey, timestamp);
  return {
    '1Panel-Token': token,
    '1Panel-Timestamp': timestamp,
  };
}
