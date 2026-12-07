/**
 * Starts mock 1Panel nodes for local development:
 *   18001  hk-prod-01  (accepts hmac-sha256 + md5)
 *   18002  sg-edge-02  (legacy md5-only, high load -> "degraded")
 *   18003  sh-lab-03
 * Port 18009 is intentionally left closed to demo an offline node.
 */
import { DEFAULT_PROFILES, startMockPanel } from './mock-1panel';

const base = Number(process.env.MOCK_BASE_PORT ?? 18001);
const handles = await Promise.all(DEFAULT_PROFILES.map((p, i) => startMockPanel(p, base + i)));
for (const [i, h] of handles.entries()) {
  const p = DEFAULT_PROFILES[i]!;
  console.log(`[mock] ${p.hostname.padEnd(12)} ${h.url}  apiKey=${p.apiKey}  signatures=${p.signatures}`);
}
console.log('[mock] offline demo node: http://127.0.0.1:18009 (nothing listens there)');

process.on('SIGINT', async () => {
  await Promise.all(handles.map((h) => h.close()));
  process.exit(0);
});
