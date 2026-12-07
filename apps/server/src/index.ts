import { serve } from '@hono/node-server';
import type { Server } from 'node:http';
import { createApp, createDeps } from './app';
import { loadConfig } from './config/env';
import { createTerminalUpgradeHandler } from './ws/terminal-proxy';

const config = loadConfig();
const { deps, handle } = createDeps(config);
const app = createApp(deps);

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`[ai1panel] listening on http://${info.address}:${info.port}`);
  console.log(`[ai1panel] data dir: ${config.dataDir}`);
  if (!config.webDistDir) console.log('[ai1panel] web build not found; API only (use the Vite dev server for the UI)');
}) as Server;

const onUpgrade = createTerminalUpgradeHandler(deps);
server.on('upgrade', (req, socket, head) => {
  void onUpgrade(req, socket, head).then((handled) => {
    if (!handled) socket.destroy();
  });
});

deps.poller.start();
const housekeeping = setInterval(() => {
  void deps.auth.pruneSessions();
  void deps.audit.prune();
}, 3_600_000);

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[ai1panel] ${signal} received, shutting down`);
  deps.poller.stop();
  clearInterval(housekeeping);
  server.close(() => {
    handle.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
