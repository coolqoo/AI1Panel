import { useEffect, useState, type ReactNode } from 'react';
import { RefreshCw, SearchX } from 'lucide-react';
import { t } from '@ai1panel/shared';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, LoadingRows, Pagination, Panel, SearchInput, Spinner } from './primitives';

export const PAGE_SIZE = 20;
export type Paged<T> = { items: T[]; total: number };

export function useListSearch() {
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (text.trim() === term) return;
    const id = setTimeout(() => {
      setTerm(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [text, term]);
  return { text, setText, term, page, setPage };
}

/** Keep actions tied to the current server result, never a previous search or page. */
export function ResourceList<T>({
  query, search, placeholder, controls, actions, resetFilters, empty, emptyBody, pageSize = PAGE_SIZE, children,
}: {
  query: { data?: Paged<T>; error: unknown; isFetching: boolean; refetch: () => unknown };
  search: ReturnType<typeof useListSearch>;
  placeholder: string;
  controls?: ReactNode;
  actions?: ReactNode;
  resetFilters?: () => void;
  empty: string;
  emptyBody?: string;
  pageSize?: number;
  children: (items: T[]) => ReactNode;
}) {
  const { text, setText, term, page, setPage } = search;
  const waiting = text.trim() !== term;
  const filtered = !!term || !!resetFilters;
  const { data, error, isFetching } = query;
  const reset = () => {
    setText('');
    setPage(1);
    resetFilters?.();
  };

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <SearchInput value={text} onChange={setText} placeholder={placeholder} className={controls || actions ? 'min-w-0' : 'min-w-0 max-sm:flex-1'} />
        {controls}
        <div className="ml-auto flex items-center gap-2">
          {data && !waiting && !error && <span className="tabular whitespace-nowrap text-meta text-muted">{t('common.resultCount', { total: data.total })}</span>}
          <Tooltip content={t('common.refresh')}>
            <Button variant="ghost" size="icon" aria-label={t('common.refresh')} disabled={waiting || isFetching} onClick={() => void query.refetch()}>
              {isFetching || waiting ? <Spinner /> : <RefreshCw />}
            </Button>
          </Tooltip>
          {actions}
        </div>
      </div>
      {waiting ? <LoadingRows /> : error ? (
        <ErrorState error={error} onRetry={() => void query.refetch()} />
      ) : !data ? <LoadingRows /> : !data.items.length ? (
        page > 1 ? (
          <EmptyState title={t('common.noResults')} action={<Button size="sm" onClick={() => setPage(1)}>{t('common.back')}</Button>} />
        ) : filtered ? (
          <EmptyState title={t('common.noResults')} icon={<SearchX />} action={<Button size="sm" onClick={reset}>{t('common.resetFilters')}</Button>} />
        ) : <EmptyState title={empty} body={emptyBody} />
      ) : (
        <>
          {children(data.items)}
          <Pagination page={page} pageSize={pageSize} total={data.total} onChange={setPage} />
        </>
      )}
    </Panel>
  );
}
