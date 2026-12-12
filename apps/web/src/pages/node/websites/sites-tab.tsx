import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileCode, FileText, MoreHorizontal, Play, Square, Trash2, TriangleAlert } from 'lucide-react';
import { formatDateTime, t, type OpWebsite } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction, useNodeId } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { Mono, Status } from '@/components/ops/primitives';
import { PAGE_SIZE, ResourceList, useListSearch } from '@/components/ops/resource-list';
import { NginxSheet } from './nginx-sheet';
import { LogSheet, type LogType } from './log-sheet';
import { expiryInfo, labelOr } from './shared';

function siteTone(status: string) {
  return status === 'Running' ? 'ok' : status === 'Error' ? 'danger' : 'idle';
}

function HttpsCell({ site }: { site: OpWebsite }) {
  const exp = expiryInfo(site.sslExpireDate);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-meta font-medium">{site.protocol || '–'}</span>
      {exp.days === null ? (
        <span className="text-meta text-muted">{t(site.protocol === 'HTTPS' ? 'websites.ssl.unknownExpiry' : 'websites.noSsl')}</span>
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
  const search = useListSearch();
  const { page, term: name } = search;
  const [nginxSite, setNginxSite] = useState<OpWebsite | null>(null);
  const [logTarget, setLogTarget] = useState<{ site: OpWebsite; type: LogType } | null>(null);

  const q = useQuery({
    queryKey: qk.node(nodeId, 'websites', 'list', { page, name }),
    queryFn: () => nodeApi<{ items: OpWebsite[]; total: number }>(nodeId, 'websites/search', { page, pageSize: PAGE_SIZE, name }),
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

  const toggle = async (site: OpWebsite) => {
    const running = site.status === 'Running';
    if (running && !(await confirm({
      title: t('websites.stop'), body: t('websites.stopConfirm', { name: site.primaryDomain }), confirmText: t('websites.stop'),
    }))) return;
    operate.mutate({ site, operate: running ? 'stop' : 'start' });
  };

  const onDelete = async (site: OpWebsite) => {
    const ok = await confirm({
      title: t('websites.deleteTitle'),
      body: t('websites.deleteConfirm', { name: site.primaryDomain }),
      confirmText: t('common.delete'),
      danger: true,
    });
    if (ok) remove.mutate(site);
  };

  return (
    <>
      <ResourceList
        query={q}
        search={search}
        placeholder={t('websites.searchPlaceholder')}
        empty={t('websites.empty')}
        emptyBody={t('websites.emptyBody')}
      >
        {(items) => (
          <Table>
            <THead>
              <Tr>
                <Th>{t('websites.domain')}</Th>
                <Th className="hidden md:table-cell">{t('websites.type')}</Th>
                <Th className="hidden sm:table-cell">{t('common.status')}</Th>
                <Th className="max-sm:px-1">{t('websites.sslExpire')}</Th>
                <Th className="hidden md:table-cell">{t('websites.sitePath')}</Th>
                <Th className="hidden xl:table-cell">{t('common.createdAt')}</Th>
                <Th className="text-right">
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {items.map((site) => {
                const running = site.status === 'Running';
                const sub = [site.alias, site.remark].filter(Boolean).join(' · ');
                const pending = (operate.isPending && operate.variables?.site.id === site.id) || (remove.isPending && remove.variables?.id === site.id);
                const status = <Status tone={siteTone(site.status)}>{labelOr('websites.status', site.status.toLowerCase())}</Status>;
                return (
                  <Tr key={site.id} className="hover:bg-subtle/50">
                    <Td className="w-full max-w-0 py-2 sm:w-auto sm:max-w-52">
                      <a
                        href={`${site.protocol === 'HTTPS' ? 'https' : 'http'}://${site.primaryDomain}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex max-w-full items-center gap-1 break-all font-medium text-fg underline-offset-4 transition-ui hover:text-accent hover:underline"
                        title={site.primaryDomain}
                      >
                        <span>{site.primaryDomain}</span> <ExternalLink className="size-3 shrink-0 text-muted" />
                      </a>
                      <div className="sm:hidden">{status}</div>
                      <div className="break-all text-meta text-muted md:hidden">{labelOr('websites.typeLabel', site.type)}</div>
                      {sub && <div className="truncate text-meta text-muted" title={sub}>{sub}</div>}
                    </Td>
                    <Td className="hidden whitespace-nowrap md:table-cell">{labelOr('websites.typeLabel', site.type)}</Td>
                    <Td className="hidden sm:table-cell">{status}</Td>
                    <Td className="whitespace-nowrap max-sm:px-1">
                      <HttpsCell site={site} />
                    </Td>
                    <Td className="hidden max-w-44 md:table-cell xl:max-w-64">
                      <Mono className="block truncate" title={site.sitePath}>
                        {site.sitePath || '–'}
                      </Mono>
                    </Td>
                    <Td className="hidden whitespace-nowrap xl:table-cell">
                      <span className="tabular text-meta text-muted">{formatDateTime(site.createdAt)}</span>
                    </Td>
                    <Td className="text-right max-sm:pl-1">
                      <div className="flex items-center justify-end gap-0.5">
                        <Tooltip content={t('websites.accessLog')}>
                          <Button variant="ghost" size="icon" aria-label={t('websites.accessLog')} onClick={() => setLogTarget({ site, type: 'access.log' })}>
                            <FileText />
                          </Button>
                        </Tooltip>
                        <Tooltip content={t('websites.nginxConfig')}>
                          <Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label={t('websites.nginxConfig')} onClick={() => setNginxSite(site)}>
                            <FileCode />
                          </Button>
                        </Tooltip>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`${site.primaryDomain} · ${t('common.more')}`} disabled={pending}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem icon={<FileCode />} onSelect={() => setNginxSite(site)}>
                              {t('websites.nginxConfig')}
                            </DropdownMenuItem>
                            <DropdownMenuItem icon={<TriangleAlert />} onSelect={() => setLogTarget({ site, type: 'error.log' })}>
                              {t('websites.errorLog')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem icon={running ? <Square /> : <Play />} onSelect={() => void toggle(site)}>
                              {running ? t('websites.stop') : t('websites.start')}
                            </DropdownMenuItem>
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
        )}
      </ResourceList>
      <NginxSheet nodeId={nodeId} site={nginxSite} onClose={() => setNginxSite(null)} />
      <LogSheet
        nodeId={nodeId}
        site={logTarget?.site ?? null}
        type={logTarget?.type ?? 'access.log'}
        onTypeChange={(type) => setLogTarget((cur) => (cur ? { ...cur, type } : cur))}
        onClose={() => setLogTarget(null)}
      />
    </>
  );
}
