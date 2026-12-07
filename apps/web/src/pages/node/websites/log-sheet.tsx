import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { t, type OpWebsite, type OpWebsiteLog } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/segmented';
import { Tooltip } from '@/components/ui/tooltip';
import { LogViewer } from '@/components/ops/log-viewer';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ops/primitives';
import { useSticky } from './nginx-sheet';

export type LogType = 'access.log' | 'error.log';

export function LogSheet({
  nodeId,
  site,
  type,
  onTypeChange,
  onClose,
}: {
  nodeId: number;
  site: OpWebsite | null;
  type: LogType;
  onTypeChange: (type: LogType) => void;
  onClose: () => void;
}) {
  const shown = useSticky(site);
  const open = site !== null;

  const q = useQuery({
    queryKey: qk.node(nodeId, 'websites', 'log', shown?.id, type),
    queryFn: () => nodeApi<OpWebsiteLog>(nodeId, `websites/${shown!.id}/log`, { logType: type, page: 1, pageSize: 500 }),
    enabled: open && !!shown,
    staleTime: 0,
  });

  const lines = useMemo(() => {
    const text = q.data?.content ?? '';
    if (!text) return [];
    const out = text.split('\n');
    if (out[out.length - 1] === '') out.pop();
    return out;
  }, [q.data?.content]);

  const typeLabel = type === 'access.log' ? t('websites.accessLog') : t('websites.errorLog');

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        width="xl"
        title={shown ? t('websites.logTitle', { name: shown.primaryDomain, type: typeLabel }) : typeLabel}
        description={q.data?.path || undefined}
        bodyClassName="flex flex-col"
        actions={
          <>
            <Segmented
              size="sm"
              value={type}
              onChange={onTypeChange}
              options={[
                { value: 'access.log', label: t('websites.accessLog') },
                { value: 'error.log', label: t('websites.errorLog') },
              ]}
            />
            <Tooltip content={t('websites.refreshLog')}>
              <Button variant="ghost" size="icon" aria-label={t('websites.refreshLog')} disabled={q.isFetching} onClick={() => void q.refetch()}>
                <RefreshCw className={cn(q.isFetching && 'animate-spin')} />
              </Button>
            </Tooltip>
          </>
        }
      >
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isLoading || !q.data ? (
          <LoadingRows rows={10} />
        ) : !q.data.enable ? (
          <EmptyState title={t('websites.logDisabled')} />
        ) : (
          <LogViewer lines={lines} className="min-h-[320px] flex-1" />
        )}
      </SheetContent>
    </Dialog>
  );
}
