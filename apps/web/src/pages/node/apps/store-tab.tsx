import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { t, type OpAppItem, type OpAppTag } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useNodeId } from '@/lib/hooks';
import { useFleet } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, Pagination, SearchInput, Status } from '@/components/ops/primitives';
import { panelEntranceUrl } from '@/components/layout/node-shell';
import { useDebounced } from './shared';

const PAGE_SIZE = 24;
const GRID = 'grid grid-cols-1 gap-px bg-line sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4';

function monogram(name: string): string {
  const ch = Array.from(name.trim())[0] ?? '?';
  return ch.toUpperCase();
}

function StoreItem({ app, tagName, panelUrl }: { app: OpAppItem; tagName: (key: string) => string; panelUrl: string | null }) {
  const tags = (app.tags ?? []).map(tagName).filter(Boolean).join(' · ');
  return (
    <div className="flex min-w-0 flex-col gap-3 bg-surface p-4">
      <div className="flex min-w-0 items-start gap-3">
        <div aria-hidden className="grid size-10 shrink-0 place-items-center rounded-md bg-accent-soft text-title font-semibold text-accent">
          {monogram(app.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium" title={app.name}>
              {app.name}
            </span>
            {app.installed && <Status tone="ok">{t('apps.installed')}</Status>}
          </div>
          {tags && <div className="truncate text-meta text-muted">{tags}</div>}
        </div>
      </div>
      <p className="line-clamp-2 min-h-[2lh] text-body text-muted" title={app.description}>
        {app.description || '–'}
      </p>
      <div className="mt-auto">
        {panelUrl ? (
          <Tooltip content={t('apps.installHint')}>
            <Button variant="link" size="sm" asChild>
              <a href={panelUrl} target="_blank" rel="noreferrer">
                {t('apps.installInPanel')} <ExternalLink />
              </a>
            </Button>
          </Tooltip>
        ) : (
          <Tooltip content={t('apps.panelUnavailable')}>
            <span className="inline-flex">
              <Button variant="link" size="sm" disabled>
                {t('apps.installInPanel')} <ExternalLink />
              </Button>
            </span>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className={GRID}>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-[150px] flex-col gap-3 bg-surface p-4">
          <div className="flex items-center gap-3">
            <div className="size-10 animate-pulse rounded-md bg-subtle" />
            <div className="h-3 w-1/3 animate-pulse rounded bg-subtle" />
          </div>
          <div className="h-3 w-full animate-pulse rounded bg-subtle" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-subtle" />
        </div>
      ))}
    </div>
  );
}

export function StoreTab() {
  const nodeId = useNodeId();
  const [search, setSearch] = useState('');
  const name = useDebounced(search.trim());
  const [tag, setTag] = useState('all');
  const [page, setPage] = useState(1);

  useEffect(() => setPage(1), [name, tag]);

  const fleet = useFleet();
  const panelUrl = useMemo(() => {
    const entry = fleet.data?.nodes.find((n) => n.node.id === nodeId);
    if (!entry) return null;
    try {
      return panelEntranceUrl(entry.node.url, entry.node.panelEntrance);
    } catch {
      return null;
    }
  }, [fleet.data, nodeId]);

  const tagsQ = useQuery({
    queryKey: qk.node(nodeId, 'apps', 'tags'),
    queryFn: () => nodeApi<OpAppTag[]>(nodeId, 'apps/tags'),
    staleTime: 10 * 60_000,
  });
  const tagMap = useMemo(() => new Map((tagsQ.data ?? []).map((tg) => [tg.key, tg.name])), [tagsQ.data]);
  const tagName = (key: string) => tagMap.get(key) ?? key;

  const q = useQuery({
    queryKey: qk.node(nodeId, 'apps', 'store', { page, name, tag }),
    queryFn: () =>
      nodeApi<{ items: OpAppItem[]; total: number }>(nodeId, 'apps/store', {
        page,
        pageSize: PAGE_SIZE,
        name,
        tags: tag === 'all' ? [] : [tag],
      }),
    placeholderData: (prev) => prev,
    staleTime: 60_000,
  });

  const items = q.data?.items ?? [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} placeholder={t('apps.storeSearch')} />
        <Select
          value={tag}
          onValueChange={setTag}
          aria-label={t('apps.allTags')}
          className="h-8 w-full sm:w-44"
          options={[{ value: 'all', label: t('apps.allTags') }, ...(tagsQ.data ?? []).map((tg) => ({ value: tg.key, label: tg.name }))]}
        />
      </div>
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        {q.error && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isLoading ? (
          <SkeletonGrid />
        ) : items.length === 0 ? (
          <EmptyState title={t('apps.storeEmpty')} />
        ) : (
          <>
            <div className={GRID}>
              {items.map((app) => (
                <StoreItem key={app.id} app={app} tagName={tagName} panelUrl={panelUrl} />
              ))}
            </div>
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} onChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
