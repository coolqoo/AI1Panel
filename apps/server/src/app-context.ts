import type { AppConfig } from './config/env';
import type { Db } from './db';
import type { ServerRow } from './db/schema';
import type { OnePanelClient } from './onepanel/client';
import type { SecretBox } from './security/crypto';
import type { AuditService } from './services/audit';
import type { AuthService, SessionInfo } from './services/auth';
import type { FleetPoller } from './services/fleet-poller';
import type { ServerRegistry } from './services/servers';

export interface Deps {
  config: AppConfig;
  db: Db;
  box: SecretBox;
  auth: AuthService;
  registry: ServerRegistry;
  audit: AuditService;
  poller: FleetPoller;
}

export type AppEnv = {
  Variables: {
    deps: Deps;
    session: SessionInfo;
    node: ServerRow;
    panel: OnePanelClient;
  };
};
