import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ExternalLink } from 'lucide-react';
import { ENABLED_MODULES, MODULE_REGISTRY, t } from '@ai1panel/shared';
import { useFleet } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { ModuleIcon } from '../ops/module-icon';
import { NodeIdentity, Status, type Tone } from '../ops/primitives';
import { AppHeader } from './app-header';

export function statusTone(s: string): Tone {
  return s === 'online' ? 'ok' : s === 'degraded' ? 'warn' : s === 'offline' ? 'danger' : 'idle';
}

export function panelEntranceUrl(url: string, entrance: string): string {
  const e = entrance.replace(/^\/+|\/+$/g, '');
  return e ? `${new URL(url).origin}/${e}` : url;
}

/** Breadcrumb + node switcher that keeps the current module when switching. */
function NodeSwitcher() {
  const { nodeId } = useParams();
  const { data } = useFleet();
  const navigate = useNavigate();
  const location = useLocation();
  const module = location.pathname.split('/')[3] ?? 'overview';
  const current = data?.nodes.find((n) => String(n.node.id) === nodeId);

  return (
    <div className="flex min-w-0 items-center gap-1 text-body">
      <span className="mx-2 hidden h-4 w-px bg-line sm:block" />
      <Link to="/" className="hidden items-center gap-1 rounded-md px-2 py-1 text-muted transition-ui hover:bg-subtle hover:text-fg sm:flex">
        <ChevronLeft className="size-4" />
        {t('module.backToFleet')}
      </Link>
      <span className="hidden text-line-strong sm:inline">/</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 font-medium transition-ui hover:bg-subtle">
            {current && <Status tone={statusTone(current.heartbeat.status)} />}
            {current ? <NodeIdentity node={current.node} /> : '…'}
            <ChevronDown className="size-4 shrink-0 text-muted" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[60vh] w-[min(22rem,95vw)] overflow-y-auto [&_[role=menuitem]]:h-14">
          {data?.nodes.map(({ node, heartbeat }) => (
            <DropdownMenuItem key={node.id} onSelect={() => navigate(`/nodes/${node.id}/${module}`)}>
              <Status tone={statusTone(heartbeat.status)} />
              <NodeIdentity node={node} />
              {String(node.id) === nodeId && <Check className="text-accent" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Left module rail (desktop) / horizontal module strip (mobile) + outlet. */
export function NodeWorkspaceShell() {
  const { nodeId } = useParams();
  const { data } = useFleet();
  const location = useLocation();
  const stripRef = useRef<HTMLElement>(null);
  useEffect(() => {
    stripRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [location.pathname]);
  const entry = data?.nodes.find((n) => String(n.node.id) === nodeId);
  const offline = entry?.heartbeat.status === 'offline';

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader center={<NodeSwitcher />} />
      <div className="flex min-h-0 flex-1">
        <nav className="sticky top-[52px] hidden h-[calc(100dvh-52px)] w-[216px] shrink-0 flex-col border-r border-line px-3 py-4 lg:flex" aria-label="modules">
          <ul className="flex flex-col gap-0.5">
            {ENABLED_MODULES.map((m) => (
              <li key={m.id}>
                <NavLink
                  to={`/nodes/${nodeId}/${m.id}`}
                  className={({ isActive }) =>
                    cn(
                      'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body font-medium transition-ui',
                      isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-subtle hover:text-fg',
                    )
                  }
                >
                  <ModuleIcon name={m.icon} className="size-4" />
                  {t(m.labelKey)}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex flex-col gap-0.5 border-t border-line pt-3">
            {MODULE_REGISTRY.filter((m) => !m.enabled)
              .slice(0, 4)
              .map((m) => (
                <div key={m.id} className="flex h-8 items-center gap-2.5 px-2.5 text-meta text-muted/70" title={t('module.comingSoon')}>
                  <ModuleIcon name={m.icon} className="size-4" />
                  {t(m.labelKey)}
                </div>
              ))}
            {entry && (
              <a
                href={panelEntranceUrl(entry.node.url, entry.node.panelEntrance)}
                target="_blank"
                rel="noreferrer"
                className="mt-2 flex h-8 items-center gap-2.5 rounded-md px-2.5 text-meta text-muted transition-ui hover:bg-subtle hover:text-fg"
              >
                <ExternalLink className="size-4" />
                {t('fleet.openPanel')}
              </a>
            )}
          </div>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="sticky top-[52px] z-20 border-b border-line bg-canvas lg:hidden">
          <nav ref={stripRef} className="flex gap-1 overflow-x-auto px-3 py-2 pr-10" aria-label="modules">
            {ENABLED_MODULES.map((m) => (
              <NavLink
                key={m.id}
                to={`/nodes/${nodeId}/${m.id}`}
                className={({ isActive }) =>
                  cn('flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-body font-medium', isActive ? 'bg-accent-soft text-accent' : 'text-muted')
                }
              >
                <ModuleIcon name={m.icon} className="size-4" />
                {t(m.labelKey)}
              </NavLink>
            ))}
          </nav>
          <span className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-canvas to-transparent" aria-hidden />
          </div>
          {offline && (
            <div className="flex items-start gap-3 border-b border-line bg-danger/5 px-4 py-3 sm:px-6">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
              <div className="min-w-0 text-body">
                <p className="font-medium text-danger">{t('module.nodeOffline')}</p>
                <p className="break-words text-muted">{t('module.nodeOfflineBody', { error: entry?.heartbeat.error ?? '' })}</p>
              </div>
            </div>
          )}
          <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
