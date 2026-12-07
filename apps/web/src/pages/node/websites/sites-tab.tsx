import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileCode, FileText, MoreHorizontal, Play, Square, Trash2, TriangleAlert } from 'lucide-react';
import { formatDateTime, t, type OpWebsite } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { EmptyState, ErrorState, LoadingRows, Mono, Pagination, Panel, SearchInput, Status } from '@/components/ops/primitives';
import { NginxSheet } from './nginx-sheet';
import { LogSheet, type LogType } from './log-sheet';
import { expiryInfo, labelOr, useDebounced } from './shared';

const PAGE_SIZE = 20;

function siteTone(status: string) {
  return status === 'Running' ? 'ok' : 'idle';
}

function HttpsCell({ site }: { site: OpWebsite }) {
  const exp = expiryInfo(site.sslExpireDate);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-body">{site.protocol || '–'}</span>
      {exp.days === null ? (
        <span className="text-meta text-muted">{t('websites.noSsl')}</span>
      ) : exp.tone === 'ok' ? (
        <span className="tabular text-meta text-muted">{exp.text}</span>
      ) : (
        <Status tone={exp.tone} className="tabular">
          {exp.text}
        </Status>
      )}
    </div>
  );
}

export function SitesTab() {
  const nodeId = useNodeId();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const name = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [nginxSite, setNginxSite] = useState<OpWebsite | null>(null);
  const [logTarget, setLogTarget] = useState<{ site: OpWebsite; type: LogType } | null>(null);

  useEffect(() => setPage(1), [name]);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'websites', 'list', { page, name }),
    queryFn: () => nodeApi<{ items: OpWebsite[]; total: number }>(nodeId, 'websites/search', { page, pageSize: PAGE_SIZE, name }),
    placeholderData: (prev) => prev,
  });

  const operate = useAction(
    (v: { site: OpWebsite; operate: 'start' | 'stop' }) => nodeApi(nodeId, `websites/${v.site.id}/operate`, { operate: v.operate, name: v.site.primaryDomain }),
    {
      success: (v) => (v.operate === 'start' ? t('websites.started') : t('websites.stopped')),
      invalidate: [qk.node(nodeId, 'websites')],
    },
  );
  const remove = useAction((site: OpWebsite) => nodeApi(nodeId, `websites/${site.id}/delete`, { name: site.primaryDomain }), {
    success: t('websites.deleted'),
    invalidate: [qk.node(nodeId, 'websites')],
  });

  const onDelete = async (site: OpWebsite) => {
    const ok = await confirm({
      title: t('websites.deleteTitle'),
      body: t('websites.deleteConfirm', { name: site.primaryDomain }),
      confirmText: t('common.delete'),
      danger: true,
    });
    if (ok) remove.mutate(site);
  };

  const items = q.data?.items ?? [];

  return (
    <Panel actions={<SearchInput value={search} onChange={setSearch} placeholder={t('websites.searchPlaceholder')} />}>
      {q.error && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <LoadingRows />
      ) : items.length === 0 ? (
        name ? (
          <EmptyState title={t('websites.noMatch')} />
        ) : (
          <EmptyState title={t('websites.empty')} body={t('websites.emptyBody')} />
        )
      ) : (
        <>
          <Table>
            <THead>
              <Tr>
                <Th>{t('websites.domain')}</Th>
                <Th>{t('websites.type')}</Th>
                <Th>{t('common.status')}</Th>
                <Th>{t('websites.https')}</Th>
                <Th className="hidden md:table-cell">{t('websites.sitePath')}</Th>
                <Th className="hidden lg:table-cell">{t('common.createdAt')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((site) => {
                const running = site.status === 'Running';
                const sub = [site.alias, site.remark].filter(Boolean).join(' · ');
                const pending = operate.isPending && operate.variables?.site.id === site.id;
                return (
                  <Tr key={site.id} className="hover:bg-subtle/50">
                    <Td className="max-w-[18rem]">
                      <a
                        href={`${site.protocol === 'HTTPS' ? 'https' : 'http'}://${site.primaryDomain}`}
                        target="_blank"
                        rel="noreferrer"
                        className="block max-w-full truncate font-medium text-fg underline-offset-4 transition-ui hover:text-accent hover:underline"
                        title={site.primaryDomain}
                      >
                        {site.primaryDomain}
                      </a>
                      {sub && <div className="truncate text-meta text-muted">{sub}</div>}
                    </Td>
                    <Td className="whitespace-nowrap">{labelOr('websites.typeLabel', site.type)}</Td>
                    <Td>
                      <Status tone={siteTone(site.status)}>{labelOr('websites.status', site.status.toLowerCase())}</Status>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <HttpsCell site={site} />
                    </Td>
                    <Td className="hidden max-w-[16rem] md:table-cell">
                      <Mono className="block truncate" title={site.sitePath}>
                        {site.sitePath || '–'}
                      </Mono>
                    </Td>
                    <Td className="hidden whitespace-nowrap lg:table-cell">
                      <span className="tabular text-meta text-muted">{formatDateTime(site.createdAt)}</span>
                    </Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={running ? t('websites.stop') : t('websites.start')}>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={pending}
                            aria-label={running ? t('websites.stop') : t('websites.start')}
                            onClick={() => operate.mutate({ site, operate: running ? 'stop' : 'start' })}
                          >
                            {running ? <Square /> : <Play />}
                          </Button>
                        </Tooltip>
                        <Tooltip content={t('websites.nginxConfig')}>
                          <Button variant="ghost" size="icon" aria-label={t('websites.nginxConfig')} onClick={() => setNginxSite(site)}>
                            <FileCode />
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('common.more')}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem icon={<FileText />} onSelect={() => setLogTarget({ site, type: 'access.log' })}>
                              {t('websites.accessLog')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<TriangleAlert />} onSelect={() => setLogTarget({ site, type: 'error.log' })}>
                              {t('websites.errorLog')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem danger icon={<Trash2 />} onSelect={() => void onDelete(site)}>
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

      <NginxSheet nodeId={nodeId} site={nginxSite} onClose={() => setNginxSite(null)} />
      <LogSheet
        nodeId={nodeId}
        site={logTarget?.site ?? null}
        type={logTarget?.type ?? 'access.log'}
        onTypeChange={(type) => setLogTarget((cur) => (cur ? { ...cur, type } : cur))}
        onClose={() => setLogTarget(null)}
      />
    </Panel>
  );
}
