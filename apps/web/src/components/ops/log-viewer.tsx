import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Copy, Eraser, Pause, Play } from 'lucide-react';
import { toast } from 'sonner';
import { t } from '@ai1panel/shared';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Tooltip } from '../ui/tooltip';
import { Status } from './primitives';

const MAX_LINES = 5000;

export type StreamState = 'connecting' | 'open' | 'ended' | 'error';

/**
 * Subscribes to an ai1Panel SSE endpoint (`log`, `end`, `missing`,
 * `panel-error` events) and keeps a bounded line buffer.
 */
export function useLogStream(url: string | null) {
  const [lines, setLines] = useState<string[]>([]);
  const [state, setState] = useState<StreamState>('connecting');
  const [error, setError] = useState<string | null>(null);
  const partial = useRef('');

  useEffect(() => {
    if (!url) return;
    setLines([]);
    setState('connecting');
    setError(null);
    partial.current = '';
    const es = new EventSource(url, { withCredentials: true });
    let pending: string[] = [];
    let raf = 0;
    const flush = () => {
      raf = 0;
      const batch = pending;
      pending = [];
      setLines((prev) => {
        const next = prev.concat(batch);
        return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
      });
    };
    es.addEventListener('open', () => setState('open'));
    es.addEventListener('log', (e) => {
      setState('open');
      const text = partial.current + (JSON.parse((e as MessageEvent).data) as string);
      const parts = text.split(/\r?\n/);
      partial.current = parts.pop() ?? '';
      pending.push(...parts);
      if (!raf) raf = requestAnimationFrame(flush);
    });
    const finish = (s: StreamState, msg?: string) => {
      if (partial.current) {
        pending.push(partial.current);
        partial.current = '';
        flush();
      }
      setState(s);
      if (msg) setError(msg);
      es.close();
    };
    es.addEventListener('end', () => finish('ended'));
    es.addEventListener('missing', () => finish('error', t('containers.logsMissing')));
    es.addEventListener('panel-error', (e) => finish('error', JSON.parse((e as MessageEvent).data) as string));
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) finish('error', t('errors.PANEL_UNREACHABLE'));
    };
    return () => {
      if (raf) cancelAnimationFrame(raf);
      es.close();
    };
  }, [url]);

  return { lines, state, error, clear: () => setLines([]) };
}

/** Monospace log console with pause, filter, follow-tail and copy. */
export function LogViewer({
  lines,
  state,
  error,
  onClear,
  className,
  toolbarExtra,
}: {
  lines: string[];
  state?: StreamState;
  error?: string | null;
  onClear?: () => void;
  className?: string;
  toolbarExtra?: React.ReactNode;
}) {
  const [filter, setFilter] = useState('');
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const frozen = useRef<string[] | null>(null);
  const box = useRef<HTMLDivElement>(null);

  if (paused && !frozen.current) frozen.current = lines;
  if (!paused) frozen.current = null;
  const source = paused && frozen.current ? frozen.current : lines;
  const shown = useMemo(() => {
    if (!filter) return source;
    const f = filter.toLowerCase();
    return source.filter((l) => l.toLowerCase().includes(f));
  }, [source, filter]);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, follow]);

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    if (atBottom !== follow) setFollow(atBottom);
  };

  const stateLabel =
    state === 'connecting' ? (
      <Status tone="idle" pulse>
        {t('containers.logsConnecting')}
      </Status>
    ) : state === 'open' ? (
      <Status tone="ok" pulse>
        {t('terminal.connected')}
      </Status>
    ) : state === 'ended' ? (
      <Status tone="idle">{t('containers.logsEnded')}</Status>
    ) : state === 'error' ? (
      <Status tone="danger" className="whitespace-normal break-all">{error ?? t('common.operationFailed')}</Status>
    ) : null;

  return (
    <div className={cn('flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-terminal', className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-black/20 px-3 py-2">
        <div className="mr-auto flex min-w-0 items-center gap-3">{stateLabel}</div>
        {toolbarExtra}
        <Input
          value={filter}
          aria-label={t('common.filterPlaceholder')}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('common.filterPlaceholder')}
          className="h-7 w-40 border-white/10 bg-white/5 text-meta text-[var(--terminal-fg)] placeholder:text-white/40"
        />
        <span className="tabular text-meta text-white/70">{filter ? `${shown.length} / ${source.length}` : source.length}</span>
        {onClear && <Tooltip content={paused ? t('common.resume') : t('common.pause')}>
          <Button size="icon-sm" variant="ghost" className="text-white/70 hover:bg-white/10 hover:text-white" onClick={() => setPaused((p) => !p)} aria-label={paused ? t('common.resume') : t('common.pause')}>
            {paused ? <Play /> : <Pause />}
          </Button>
        </Tooltip>}
        <Tooltip content={t('common.autoScroll')}>
          <Button
            size="icon-sm"
            variant="ghost"
            className={cn('hover:bg-white/10 hover:text-white', follow ? 'text-[var(--accent)]' : 'text-white/70')}
            onClick={() => setFollow(true)}
            aria-label={t('common.autoScroll')}
          >
            <ArrowDownToLine />
          </Button>
        </Tooltip>
        <Tooltip content={t('common.copy')}>
          <Button
            size="icon-sm"
            variant="ghost"
            className="text-white/70 hover:bg-white/10 hover:text-white"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(shown.join('\n'));
                toast.success(t('common.copied'));
              } catch {
                toast.error(t('common.operationFailed'));
              }
            }}
            aria-label={t('common.copy')}
          >
            <Copy />
          </Button>
        </Tooltip>
        {onClear && (
          <Tooltip content={t('common.clear')}>
            <Button size="icon-sm" variant="ghost" className="text-white/70 hover:bg-white/10 hover:text-white" onClick={onClear} aria-label={t('common.clear')}>
              <Eraser />
            </Button>
          </Tooltip>
        )}
      </div>
      <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-meta leading-relaxed text-[var(--terminal-fg)]">
        {shown.length === 0 ? (
          <div className="py-6 text-center text-white/40">{filter ? t('common.noResults') : t('common.empty')}</div>
        ) : (
          shown.map((line, i) => (
            <div key={i} className={cn('whitespace-pre-wrap break-all', /\b(error|fatal|panic)\b/i.test(line) ? 'text-red-300' : /\bwarn(ing)?\b/i.test(line) ? 'text-amber-200' : '')}>
              {line || '\u00a0'}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
