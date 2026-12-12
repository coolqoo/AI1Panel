import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, Loader2, RefreshCw, Search } from 'lucide-react';
import { LOAD_THRESHOLDS, t, type ServerNode } from '@ai1panel/shared';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export type Tone = 'ok' | 'warn' | 'danger' | 'idle' | 'accent';

const toneText: Record<Tone, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
  idle: 'text-idle',
  accent: 'text-accent',
};
const toneBg: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  idle: 'bg-idle',
  accent: 'bg-accent',
};

export function loadTone(percent: number | null | undefined): Tone {
  if (percent === null || percent === undefined) return 'idle';
  if (percent >= LOAD_THRESHOLDS.danger) return 'danger';
  if (percent >= LOAD_THRESHOLDS.warn) return 'warn';
  return 'accent';
}

export function NodeIdentity({ node, expanded }: { node: ServerNode; expanded?: boolean }) {
  return (
    <span className="min-w-0 flex-1 text-left" title={node.url}>
      <span className={cn('block font-medium', expanded ? 'whitespace-normal break-all' : 'truncate')}>{node.name}</span>
      <span className={cn('block font-mono text-meta font-normal text-muted', expanded ? 'whitespace-normal break-all' : 'truncate')}>{node.url.replace(/^https?:\/\//, '')}</span>
    </span>
  );
}

/** Real state indicator: dot + label. Only for genuine status, never decoration. */
export function Status({ tone, children, pulse, className }: { tone: Tone; children?: ReactNode; pulse?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-meta font-medium', toneText[tone], className)}>
      <span className="relative flex size-2">
        {pulse && <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-40', toneBg[tone])} />}
        <span className={cn('relative inline-flex size-2 rounded-full', toneBg[tone])} />
      </span>
      {children}
    </span>
  );
}

/** 3px precision bar with threshold colouring. */
export function MetricBar({ value, className, tone }: { value: number | null | undefined; className?: string; tone?: Tone }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  const resolved = tone ?? loadTone(value);
  return (
    <div className={cn('h-[3px] w-full overflow-hidden rounded-full bg-subtle', className)} role="meter" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-[width] duration-500 ease-out', toneBg[resolved])} style={{ width: `${v}%` }} />
    </div>
  );
}

/** Dependency-free SVG area sparkline. */
export function Sparkline({
  values,
  max,
  className,
  tone = 'accent',
  height = 28,
}: {
  values: number[];
  max?: number;
  className?: string;
  tone?: Tone;
  height?: number;
}) {
  const width = 100;
  if (values.length < 2) return <div className={cn('w-full', className)} style={{ height }} />;
  const top = max ?? Math.max(...values, 1);
  const step = width / (values.length - 1);
  const pts = values.map((v, i) => [i * step, height - 2 - (Math.min(v, top) / top) * (height - 4)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className={cn('w-full overflow-visible', toneText[tone], className)} style={{ height }} aria-hidden>
      <path d={area} fill="currentColor" opacity={0.1} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.25} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** Page title row: h1 + optional trailing controls. */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-display font-semibold tracking-tight">{title}</h1>
        {description && <div className="mt-1 break-words text-body text-muted">{description}</div>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Flat surface section with an optional heading row. */
export function Panel({
  title,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('min-w-0 rounded-xl border border-line bg-surface', className)}>
      {(title || actions) && (
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
          {title && <h2 className="text-body font-semibold">{title}</h2>}
          {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function EmptyState({ title, body, action, icon }: { title: ReactNode; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 text-muted [&_svg]:size-6">{icon ?? <Inbox />}</div>
      <p className="font-medium">{title}</p>
      {body && <p className="mt-1 max-w-full break-words text-body text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <EmptyState
      icon={<AlertTriangle className="text-danger" />}
      title={t('common.operationFailed')}
      body={errorMessage(error)}
      action={
        onRetry && (
          <Button size="sm" onClick={onRetry}>
            <RefreshCw /> {t('common.retry')}
          </Button>
        )
      }
    />
  );
}

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y divide-line" role="status" aria-label={t('common.loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-4 px-4">
          <div className="h-3 w-1/4 animate-pulse rounded bg-subtle" />
          <div className="h-3 w-1/6 animate-pulse rounded bg-subtle" />
          <div className="ml-auto h-3 w-16 animate-pulse rounded bg-subtle" />
        </div>
      ))}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-4 animate-spin text-muted', className)} />;
}

export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cn('relative w-full sm:w-64', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <Input aria-label={placeholder ?? t('common.search')} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? t('common.searchPlaceholder')} className="h-8 pl-8" />
    </div>
  );
}

export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
      <span className="tabular text-meta text-muted">{t('common.pageInfo', { page, pages, total })}</span>
      <div className="flex gap-1.5">
        <Button size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          {t('common.prev')}
        </Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          {t('common.next')}
        </Button>
      </div>
    </div>
  );
}

/** Small mono text for IDs, ports, paths. */
export function Mono({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cn('font-mono text-meta text-muted', className)} title={title}>
      {children}
    </span>
  );
}
