import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MoreHorizontal, RefreshCw, Trash2, Upload } from 'lucide-react';
import { formatDateTime, t, type OpSsl } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, LoadingRows, Pagination, Panel, SearchInput, Status } from '@/components/ops/primitives';
import { expiryInfo, labelOr, useDebounced } from './shared';
import { UploadSslSheet } from './upload-ssl-sheet';

const PAGE_SIZE = 20;

/** Providers whose certificates 1Panel cannot re-issue on its own. */
const NON_RENEWABLE = new Set(['manual']);

function extraDomains(ssl: OpSsl): string {
  return ssl.domains
    .split(/[,\s]+/)
    .map((d) => d.trim())
    .filter((d) => d && d !== ssl.primaryDomain)
    .join(', ');
}

export function SslTab() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const domain = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [uploadOpen, setUploadOpen] = useState(false);

  useEffect(() => setPage(1), [domain]);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'websites', 'ssl', { page, domain }),
    queryFn: () => nodeApi<{ items: OpSsl[]; total: number }>(nodeId, 'websites/ssl/search', { page, pageSize: PAGE_SIZE, domain }),
    placeholderData: (prev) => prev,
  });

  const renew = useAction((ssl: OpSsl) => nodeApi(nodeId, `websites/ssl/${ssl.id}/renew`, { name: ssl.primaryDomain }), {
    success: t('websites.ssl.renewStarted'),
    invalidate: [qk.node(nodeId, 'websites')],
  });
  const remove = useAction((ssl: OpSsl) => nodeApi(nodeId, 'websites/ssl/delete', { ids: [ssl.id], name: ssl.primaryDomain }), {
    success: t('websites.ssl.deleted'),
    invalidate: [qk.node(nodeId, 'websites')],
  });

  const onRenew = async (ssl: OpSsl) => {
    const ok = await confirm({
      title: t('websites.ssl.renewTitle'),
      body: t('websites.ssl.renewConfirm', { name: ssl.primaryDomain }),
      confirmText: t('websites.ssl.renew'),
    });
    if (ok) renew.mutate(ssl);
  };
  const onDelete = async (ssl: OpSsl) => {
    const ok = await confirm({
      title: t('websites.ssl.deleteTitle'),
      body: t('websites.ssl.deleteConfirm', { name: ssl.primaryDomain }),
      confirmText: t('common.delete'),
      danger: true,
    });
    if (ok) remove.mutate(ssl);
  };

  const items = q.data?.items ?? [];

  return (
    <Panel
      actions={
        <>
          <SearchInput value={search} onChange={setSearch} placeholder={t('websites.ssl.searchPlaceholder')} />
          <Button variant="primary" size="sm" onClick={() => setUploadOpen(true)}>
            <Upload /> {t('websites.ssl.upload')}
          </Button>
        </>
      }
    >
      {q.error && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <LoadingRows />
      ) : items.length === 0 ? (
        domain ? (
          <EmptyState title={t('websites.ssl.noMatch')} />
        ) : (
          <EmptyState title={t('websites.ssl.empty')} body={t('websites.ssl.emptyBody')} />
        )
      ) : (
        <>
          <Table>
            <THead>
              <Tr>
                <Th>{t('websites.ssl.domains')}</Th>
                <Th className="hidden md:table-cell">{t('websites.ssl.issuer')}</Th>
                <Th>{t('websites.ssl.expire')}</Th>
                <Th className="hidden sm:table-cell">{t('websites.ssl.autoRenew')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((ssl) => {
                const exp = expiryInfo(ssl.expireDate);
                const extra = extraDomains(ssl);
                const renewable = !NON_RENEWABLE.has(ssl.provider);
                const renewing = renew.isPending && renew.variables?.id === ssl.id;
                return (
                  <Tr key={ssl.id} className="hover:bg-subtle/50">
                    <Td className="max-w-[20rem]">
                      <div className="truncate font-medium" title={ssl.primaryDomain}>
                        {ssl.primaryDomain}
                      </div>
                      {(extra || ssl.description) && (
                        <div className="truncate text-meta text-muted" title={extra || ssl.description}>
                          {extra || ssl.description}
                        </div>
                      )}
                    </Td>
                    <Td className="hidden whitespace-nowrap md:table-cell">
                      <div>{ssl.organization || '–'}</div>
                      <div className="text-meta text-muted">{labelOr('websites.ssl.provider_', ssl.provider)}</div>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <div className="tabular">{formatDateTime(ssl.expireDate)}</div>
                      <Status tone={exp.tone} className="tabular">
                        {exp.text}
                      </Status>
                    </Td>
                    <Td className="hidden sm:table-cell">
                      <Status tone={ssl.autoRenew ? 'ok' : 'idle'}>{ssl.autoRenew ? t('common.enabled') : t('common.disabled')}</Status>
                    </Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={renewable ? t('websites.ssl.renew') : t('websites.ssl.renewUnsupported')}>
                          {/* span keeps the tooltip working while the button is disabled */}
                          <span className="inline-flex">
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={!renewable || renewing}
                              aria-label={t('websites.ssl.renew')}
                              onClick={() => void onRenew(ssl)}
                            >
                              <RefreshCw />
                            </Button>
                          </span>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('common.more')}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem danger icon={<Trash2 />} onSelect={() => void onDelete(ssl)}>
                              {t('common.delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} onChange={setPage} />
        </>
      )}
      <UploadSslSheet nodeId={nodeId} open={uploadOpen} onOpenChange={setUploadOpen} />
    </Panel>
  );
}
