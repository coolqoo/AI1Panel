import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ExternalLink, Server } from 'lucide-react';
import { ENABLED_MODULES, t, type FleetNodeEntry } from '@ai1panel/shared';
import { useFleet } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { ConfirmProvider } from '../ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { ModuleIcon } from '../ops/module-icon';
import { EmptyState, ErrorState, LoadingRows, NodeIdentity, Status, type Tone } from '../ops/primitives';
import { AppHeader } from './app-header';

export function statusTone(s: string): Tone {
  return s === 'online' ? 'ok' : s === 'degraded' ? 'warn' : s === 'offline' ? 'danger' : 'idle';
}

export function panelEntranceUrl(url: string, entrance: string): string {
  const e = entrance.replace(/^\/+|\/+$/g, '');
  return e ? `${new URL(url).origin}/${e}` : url;
}

function NodeSwitcher({ current, nodes }: { current?: FleetNodeEntry; nodes: FleetNodeEntry[] }) {
  const navigate = useNavigate();
  const { module = 'overview' } = useParams();
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Link to="/" className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1 py-2 text-muted transition-ui hover:bg-subtle hover:text-fg sm:px-2" aria-label={t('module.backToFleet')}>
        <ChevronLeft className="size-4" />
        <span className="hidden sm:inline">{t('module.backToFleet')}</span>
      </Link>
      <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" disabled={!nodes.length} className="flex min-w-0 max-w-80 items-center gap-2 rounded-lg px-1 py-1 transition-ui hover:bg-subtle sm:px-2">
            {current && <Status tone={statusTone(current.heartbeat.status)} />}
            {current ? <NodeIdentity node={current.node} /> : t('module.switchNode')}
            <ChevronDown className="size-4 shrink-0 text-muted" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[60vh] w-[min(22rem,95vw)] overflow-y-auto [&_[role=menuitem]]:h-auto [&_[role=menuitem]]:min-h-14">
          {nodes.map(({ node, heartbeat }) => (
            <DropdownMenuItem key={node.id} onSelect={() => navigate(`/nodes/${node.id}/${module}`)}>
              <Status tone={statusTone(heartbeat.status)} />
              <NodeIdentity node={node} expanded />
              {node.id === current?.node.id && <Check className="text-accent" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const sections = [
  { label: 'module.workspace', ids: ['overview'] },
  { label: 'module.services', ids: ['containers', 'websites', 'apps'] },
  { label: 'module.operations', ids: ['files', 'logs', 'terminal', 'cronjobs'] },
];

function ModuleNavigation({ entry }: { entry: FleetNodeEntry }) {
  const { node, heartbeat } = entry;
  return (
    <nav className="sticky top-14 z-20 shrink-0 border-b border-line bg-surface lg:flex lg:h-[calc(100dvh-3.5rem)] lg:w-52 lg:flex-col lg:gap-5 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:p-3" aria-label={t('module.navigation')}>
      <div className="grid grid-cols-4 gap-1 p-2 sm:grid-cols-8 lg:contents">
        {sections.map(({ label, ids }) => (
          <div key={label} className="contents lg:block">
            <div className="mb-1 hidden px-3 text-meta font-medium text-muted lg:block">{t(label)}</div>
            {ENABLED_MODULES.filter((m) => ids.includes(m.id)).map((m) => (
              <NavLink
                key={m.id}
                to={`/nodes/${node.id}/${m.id}`}
                className={({ isActive }) => cn(
                  'flex min-h-9 items-center justify-center gap-1 rounded-lg font-medium transition-ui max-lg:text-meta lg:mt-1 lg:min-h-10 lg:justify-start lg:gap-3 lg:px-3',
                  isActive ? 'bg-console font-semibold text-white dark:bg-accent-solid' : 'text-muted hover:bg-subtle hover:text-fg',
                )}
              >
                <ModuleIcon name={m.icon} className="size-4 shrink-0 max-[375px]:hidden" />
                {t(m.labelKey)}
              </NavLink>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-auto hidden border-t border-line pt-3 lg:block">
        <div className="mb-2 flex items-center justify-between px-2">
          <Status tone={statusTone(heartbeat.status)}>{t(`fleet.status.${heartbeat.status}`)}</Status>
          {heartbeat.latencyMs !== null && <span className="tabular text-meta text-muted">{heartbeat.latencyMs} ms</span>}
        </div>
        <a href={panelEntranceUrl(node.url, node.panelEntrance)} target="_blank" rel="noreferrer"
          className="flex items-center gap-2 rounded-md px-2 py-2 text-meta text-muted transition-ui hover:bg-subtle hover:text-fg">
          <ExternalLink className="size-4" />{t('fleet.openPanel')}
        </a>
      </div>
    </nav>
  );
}

export function NodeWorkspaceShell() {
  const { nodeId } = useParams();
  const { data, error, refetch, isLoading } = useFleet();
  const entry = data?.nodes.find((n) => String(n.node.id) === nodeId);
  const offline = entry?.heartbeat.status === 'offline';

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader center={<NodeSwitcher current={entry} nodes={data?.nodes ?? []} />} />
      {!entry ? (
        <main className="p-6">
          {isLoading ? <LoadingRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
            <EmptyState icon={<Server />} title={t('module.missing')} body={t('module.missingHint')}
              action={<Button asChild><Link to="/">{t('module.backToFleet')}</Link></Button>} />
          )}
        </main>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <ModuleNavigation entry={entry} />
          <main className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 px-4 py-5 sm:px-6">
            {(offline || error) && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-danger">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1 break-words">
                  {error ? t('module.stale') : t('module.nodeOffline')}
                  {offline && <p className="text-meta text-muted">{t('module.nodeOfflineBody', { error: entry.heartbeat.error ?? '' })}</p>}
                </div>
                {error && <Button size="sm" onClick={() => void refetch()}>{t('common.retry')}</Button>}
              </div>
            )}
            <ConfirmProvider key={nodeId} target={
              <span className="block break-all">
                {t('module.target')} · <strong className="text-fg">{entry.node.name}</strong>
                <span className="block font-mono text-meta">{entry.node.url}</span>
              </span>
            }>
              <Outlet />
            </ConfirmProvider>
          </main>
        </div>
      )}
    </div>
  );
}
