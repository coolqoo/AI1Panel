import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { t, type OpAppItem, type OpAppTag } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useNodeId } from '@/lib/hooks';
import { useFleet } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Status } from '@/components/ops/primitives';
import { panelEntranceUrl } from '@/components/layout/node-shell';
import { ResourceList, useListSearch } from '@/components/ops/resource-list';

const PAGE_SIZE = 24;
const GRID = 'grid grid-cols-1 gap-px bg-line sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4';

function monogram(name: string): string {
  const ch = Array.from(name.trim())[0] ?? '?';
  return ch.toUpperCase();
}

function StoreItem({ app, tagName }: { app: OpAppItem; tagName: (key: string) => string }) {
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
      <span className="mt-auto truncate font-mono text-meta text-muted" title={app.key}>{app.key}</span>
    </div>
  );
}

export function StoreTab() {
  const nodeId = useNodeId();
  const search = useListSearch();
  const { page, setPage, term: name } = search;
  const [tag, setTag] = useState('all');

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
    staleTime: 60_000,
  });

  return (
    <ResourceList
      query={q}
      search={search}
      pageSize={PAGE_SIZE}
      placeholder={t('apps.storeSearch')}
      empty={t('apps.storeEmpty')}
      resetFilters={tag !== 'all' ? () => setTag('all') : undefined}
      controls={
        <Select
          value={tag}
          onValueChange={(value) => { setTag(value); setPage(1); }}
          aria-label={t('apps.allTags')}
          className="h-8 w-32 [&>span:first-child]:truncate"
          options={[{ value: 'all', label: t('apps.allTags') }, ...(tagsQ.data ?? []).map((tg) => ({ value: tg.key, label: tg.name }))]}
        />
      }
      actions={
        panelUrl ? (
          <Button variant="secondary" size="sm" asChild>
            <a href={panelUrl} target="_blank" rel="noreferrer">{t('apps.installInPanel')} <ExternalLink /></a>
          </Button>
        ) : <span className="text-meta text-muted">{t('apps.panelUnavailable')}</span>
      }
    >
      {(items) => (
        <>
          <p className="border-b border-line bg-inset px-4 py-2 text-meta text-muted">{t('apps.installHint')}</p>
          <div className={GRID}>
            {items.map((app) => <StoreItem key={app.id} app={app} tagName={tagName} />)}
          </div>
        </>
      )}
    </ResourceList>
  );
}
