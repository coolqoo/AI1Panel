import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ChevronDown, Container, Maximize2, Minimize2, RotateCw, Server, SquareTerminal, X } from 'lucide-react';
import { t, type OpTerminalHost } from '@ai1panel/shared';
import { errorMessage, nodeApi } from '@/lib/api';
import { qk, useNodeId } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, Mono, PageHeader, Panel, Status, type Tone } from '@/components/ops/primitives';
import { TerminalView, type TerminalState, type TerminalTarget } from '@/components/ops/terminal-view';

interface Session {
  id: number;
  title: string;
  target: TerminalTarget;
  state: TerminalState;
  reconnectKey: number;
}

const stateTone: Record<TerminalState, Tone> = {
  connecting: 'idle',
  connected: 'ok',
  closed: 'idle',
  error: 'danger',
};

const kindIcon = {
  local: SquareTerminal,
  ssh: Server,
  container: Container,
} as const;

function hostAddress(h: OpTerminalHost) {
  return `${h.user}@${h.addr}:${h.port}`;
}

export default function TerminalPage() {
  const nodeId = useNodeId();
  const [params, setParams] = useSearchParams();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const seq = useRef(0);

  const hosts = useQuery({
    queryKey: qk.node(nodeId, 'terminal', 'hosts'),
    queryFn: () => nodeApi<OpTerminalHost[]>(nodeId, 'terminal/hosts'),
    staleTime: 60_000,
  });

  const open = (target: TerminalTarget, title: string) => {
    const id = ++seq.current;
    setSessions((prev) => {
      const same = prev.filter((s) => s.title === title || s.title.startsWith(`${title} `)).length;
      return [...prev, { id, title: same ? `${title} ${same + 1}` : title, target, state: 'connecting', reconnectKey: 0 }];
    });
    setActiveId(id);
  };

  const openLocal = () => open({ kind: 'local' }, t('terminal.newLocal'));
  const openSsh = (h: OpTerminalHost) => open({ kind: 'ssh', hostId: h.id }, h.name || h.addr);

  const close = (id: number) => {
    const idx = sessions.findIndex((s) => s.id === id);
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    if (id === activeId) setActiveId(next[Math.min(idx, next.length - 1)]?.id ?? null);
  };

  const patch = (id: number, p: Partial<Session> | ((s: Session) => Partial<Session>)) =>
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, ...(typeof p === 'function' ? p(s) : p) } : s)));

  const reconnect = (id: number) => patch(id, (s) => ({ reconnectKey: s.reconnectKey + 1, state: 'connecting' }));

  // `?container=<id>&name=<name>` from the containers page: open once, then drop the params.
  const handled = useRef<string | null>(null);
  const containerParam = params.get('container');
  useEffect(() => {
    if (!containerParam || handled.current === containerParam) return;
    handled.current = containerParam;
    const name = params.get('name') || containerParam.slice(0, 12);
    open({ kind: 'container', containerId: containerParam, command: '/bin/sh' }, name);
    const next = new URLSearchParams(params);
    next.delete('container');
    next.delete('name');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerParam]);

  // leave fullscreen when the last session goes away
  useEffect(() => {
    if (sessions.length === 0) setFullscreen(false);
  }, [sessions.length]);

  const active = sessions.find((s) => s.id === activeId) ?? null;
  const hostList = hosts.data ?? [];

  const sshMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button>
          <Server /> {t('terminal.newSsh')} <ChevronDown className="text-muted" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-w-[min(360px,calc(100vw-2rem))]">
        <DropdownMenuLabel>{t('terminal.sshHosts')}</DropdownMenuLabel>
        {hosts.isLoading ? (
          <DropdownMenuItem disabled>{t('common.loading')}</DropdownMenuItem>
        ) : hosts.error ? (
          <DropdownMenuItem disabled>{errorMessage(hosts.error)}</DropdownMenuItem>
        ) : hostList.length === 0 ? (
          <div className="px-2 py-2 text-body text-muted">{t('terminal.noSshHosts')}</div>
        ) : (
          hostList.map((h) => (
            <DropdownMenuItem key={h.id} icon={<Server />} onSelect={() => openSsh(h)}>
              <span className="flex min-w-0 flex-1 items-center justify-between gap-4">
                <span className="truncate">{h.name || h.addr}</span>
                <Mono className="truncate">{hostAddress(h)}</Mono>
              </span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('terminal.title')}
        actions={
          <>
            <Button onClick={openLocal}>
              <SquareTerminal /> {t('terminal.newLocal')}
            </Button>
            {sshMenu}
          </>
        }
      />

      {sessions.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<SquareTerminal />}
            title={t('terminal.noSessions')}
            body={t('terminal.noSessionsBody')}
            action={
              <Button variant="primary" onClick={openLocal}>
                <SquareTerminal /> {t('terminal.newLocal')}
              </Button>
            }
          />
        </Panel>
      ) : (
        <section
          aria-label={t('terminal.sessions')}
          className={cn(
            'flex flex-col overflow-hidden border border-line bg-terminal',
            fullscreen ? 'fixed inset-0 z-40 rounded-none border-0' : 'h-[calc(100dvh-220px)] min-h-[360px] rounded-lg',
          )}
        >
          <div className="flex shrink-0 items-stretch border-b border-line bg-subtle">
            <div role="tablist" aria-label={t('terminal.sessions')} className="flex min-w-0 flex-1 overflow-x-auto">
              {sessions.map((s) => {
                const Icon = kindIcon[s.target.kind];
                const isActive = s.id === activeId;
                return (
                  <div
                    key={s.id}
                    className={cn(
                      'group flex h-10 shrink-0 items-center border-b-2 border-r border-r-line transition-ui',
                      isActive ? 'border-b-accent bg-surface text-fg' : 'border-b-transparent text-muted hover:text-fg',
                    )}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveId(s.id)}
                      onAuxClick={(e) => e.button === 1 && close(s.id)}
                      className="flex h-full max-w-[220px] items-center gap-2 pl-3 pr-1.5 text-body outline-none"
                      title={`${s.title} · ${t(`terminal.state.${s.state}`)}`}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className={cn('truncate', isActive && 'font-medium')}>{s.title}</span>
                      <Status tone={stateTone[s.state]} pulse={s.state === 'connecting'} />
                      <span className="sr-only">{t(`terminal.state.${s.state}`)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => close(s.id)}
                      aria-label={t('terminal.closeTab')}
                      title={t('terminal.closeTab')}
                      className="mr-1.5 rounded-sm p-1 text-muted transition-ui hover:bg-subtle hover:text-fg"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex shrink-0 items-center gap-1 border-l border-line px-1.5">
              {active && (active.state === 'closed' || active.state === 'error') && (
                <Button size="sm" variant="ghost" onClick={() => reconnect(active.id)}>
                  <RotateCw /> <span className="hidden sm:inline">{t('terminal.reconnect')}</span>
                </Button>
              )}
              <Tooltip content={fullscreen ? t('common.exitFullscreen') : t('common.fullscreen')}>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setFullscreen((f) => !f)}
                  aria-label={fullscreen ? t('common.exitFullscreen') : t('common.fullscreen')}
                >
                  {fullscreen ? <Minimize2 /> : <Maximize2 />}
                </Button>
              </Tooltip>
            </div>
          </div>

          <div className="relative min-h-0 flex-1">
            {sessions.map((s) => (
              <div key={s.id} role="tabpanel" className={cn('absolute inset-0 pl-2 pt-1.5', s.id !== activeId && 'hidden')}>
                <TerminalView
                  nodeId={nodeId}
                  target={s.target}
                  active={s.id === activeId}
                  reconnectKey={s.reconnectKey}
                  onState={(state) => patch(s.id, { state })}
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
