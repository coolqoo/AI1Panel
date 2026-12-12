import { useState } from 'react';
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
import { Status } from '@/components/ops/primitives';
import { PAGE_SIZE, ResourceList, useListSearch } from '@/components/ops/resource-list';
import { expiryInfo, labelOr } from './shared';
import { UploadSslSheet } from './upload-ssl-sheet';

/** Providers whose certificates 1Panel cannot re-issue on its own. */
const NON_RENEWABLE = new Set(['manual']);

function extraDomains(ssl: OpSsl): string {
  return (ssl.domains ?? '')
    .split(/[,\s]+/)
    .map((d) => d.trim())
    .filter((d) => d && d !== ssl.primaryDomain)
    .join(', ');
}

export function SslTab() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const search = useListSearch();
  const { page, term: domain } = search;
  const [uploadOpen, setUploadOpen] = useState(false);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'websites', 'ssl', { page, domain }),
    queryFn: () => nodeApi<{ items: OpSsl[]; total: number }>(nodeId, 'websites/ssl/search', { page, pageSize: PAGE_SIZE, domain }),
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

  return (
    <>
      <ResourceList
        query={q}
        search={search}
        placeholder={t('websites.ssl.searchPlaceholder')}
        empty={t('websites.ssl.empty')}
        emptyBody={t('websites.ssl.emptyBody')}
        actions={
          <Button variant="primary" size="sm" onClick={() => setUploadOpen(true)}>
            <Upload /> {t('websites.ssl.upload')}
          </Button>
        }
      >
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('websites.ssl.domains')}</Th>
                <Th className="hidden md:table-cell">{t('websites.ssl.issuer')}</Th>
                <Th className="max-sm:px-1">{t('websites.ssl.expire')}</Th>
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
                const busy = (renew.isPending && renew.variables?.id === ssl.id) || (remove.isPending && remove.variables?.id === ssl.id);
                const renewal = !renewable ? t('websites.ssl.manual') : ssl.autoRenew ? t('websites.ssl.autoRenew') : t('websites.ssl.autoOff');
                return (
                  <Tr key={ssl.id} className="hover:bg-subtle/50">
                    <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-64">
                      <div className="break-all font-medium" title={ssl.primaryDomain}>
                        {ssl.primaryDomain}
                      </div>
                      <div className="text-meta text-muted sm:hidden">{renewal}</div>
                      {ssl.status && ssl.status !== 'ready' && <div className="break-all text-meta text-warn">{labelOr('websites.status', ssl.status)} {ssl.message}</div>}
                      {(extra || ssl.description) && (
                        <div className="truncate text-meta text-muted" title={extra || ssl.description}>
                          {extra || ssl.description}
                        </div>
                      )}
                    </Td>
                    <Td className="hidden max-w-48 break-all md:table-cell">
                      <div>{ssl.organization || '–'}</div>
                      <div className="text-meta text-muted">{labelOr('websites.ssl.provider_', ssl.provider)}</div>
                    </Td>
                    <Td className="whitespace-nowrap max-sm:px-1">
                      <Status tone={exp.tone} className="tabular">
                        {exp.days === null ? t('websites.ssl.unknownExpiry') : exp.text}
                      </Status>
                      <div className="tabular text-meta text-muted">
                        <span className="sm:hidden">{formatDateTime(ssl.expireDate).slice(0, 10)}</span>
                        <span className="hidden sm:inline">{formatDateTime(ssl.expireDate)}</span>
                      </div>
                    </Td>
                    <Td className="hidden sm:table-cell">
                      <span className="text-meta text-muted">{renewal}</span>
                    </Td>
                    <Td className="text-right max-sm:pl-1">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={renewable ? t('websites.ssl.renew') : t('websites.ssl.renewUnsupported')}>
                          {/* span keeps the tooltip working while the button is disabled */}
                          <span className="inline-flex">
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={!renewable || busy}
                              aria-label={t('websites.ssl.renew')}
                              onClick={() => void onRenew(ssl)}
                            >
                              <RefreshCw />
                            </Button>
                          </span>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`${ssl.primaryDomain} · ${t('common.more')}`} disabled={busy}>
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
        )}
      </ResourceList>
      <UploadSslSheet nodeId={nodeId} open={uploadOpen} onOpenChange={setUploadOpen} />
    </>
  );
}
