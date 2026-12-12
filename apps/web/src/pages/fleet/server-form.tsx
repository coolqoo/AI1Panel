import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, PlugZap, XCircle } from 'lucide-react';
import {
  serverInputSchema,
  t,
  type AuthMode,
  type ServerGroup,
  type ServerNode,
  type ServerTestResult,
} from '@ai1panel/shared';
import { api, errorMessage } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Spinner } from '@/components/ops/primitives';

interface FormState {
  name: string;
  url: string;
  apiKey: string;
  authMode: AuthMode;
  allowInsecureTls: boolean;
  groupId: string;
  tags: string;
  panelEntrance: string;
  remark: string;
}

const empty: FormState = { name: '', url: '', apiKey: '', authMode: 'auto', allowInsecureTls: false, groupId: 'none', tags: '', panelEntrance: '', remark: '' };

function fromNode(n: ServerNode): FormState {
  return {
    name: n.name,
    url: n.url,
    apiKey: '',
    authMode: n.authMode,
    allowInsecureTls: n.allowInsecureTls,
    groupId: n.groupId ? String(n.groupId) : 'none',
    tags: n.tags.join(', '),
    panelEntrance: n.panelEntrance,
    remark: n.remark,
  };
}

/** Add / edit a 1Panel node, with an inline connectivity test. */
export function ServerFormSheet({ open, onOpenChange, node }: { open: boolean; onOpenChange: (o: boolean) => void; node: ServerNode | null }) {
  const [form, setForm] = useState<FormState>(() => node ? fromNode(node) : empty);
  const [error, setError] = useState<string | null>(null);
  const groups = useQuery({ queryKey: qk.groups, queryFn: () => api<ServerGroup[]>('/api/groups'), enabled: open });

  const payload = () => ({
    name: form.name,
    url: form.url,
    apiKey: form.apiKey,
    authMode: form.authMode,
    allowInsecureTls: form.allowInsecureTls,
    groupId: form.groupId === 'none' ? null : Number(form.groupId),
    tags: form.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
    panelEntrance: form.panelEntrance,
    remark: form.remark,
  });

  const testAction = useAction(
    () =>
      api<ServerTestResult>('/api/servers/test', {
        body: { id: node?.id, url: form.url, apiKey: form.apiKey, authMode: form.authMode, allowInsecureTls: form.allowInsecureTls },
      }),
    { success: false },
  );

  const save = useAction(
    (body: ReturnType<typeof payload>) => (node ? api<ServerNode>(`/api/servers/${node.id}`, { method: 'PUT', body }) : api<ServerNode>('/api/servers', { body })),
    {
      success: node ? t('server.updated') : t('server.created'),
      invalidate: [qk.fleet, qk.servers],
      onSuccess: () => onOpenChange(false),
    },
  );

  const test = testAction.data;
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    // Detach even an in-flight test: its response belongs to the previous connection.
    if (['url', 'apiKey', 'authMode', 'allowInsecureTls'].includes(k)) testAction.reset();
    if (error) setError(null);
    if (save.isError) save.reset();
    setForm((f) => ({ ...f, [k]: v }));
  };

  const submit = () => {
    if (save.isPending || testAction.isPending) return;
    const body = payload();
    const parsed = serverInputSchema.safeParse(body);
    if (!parsed.success) return setError(t(parsed.error.issues[0]!.message));
    if (!node && !body.apiKey) return setError(t('server.validation.apiKeyRequired'));
    setError(null);
    save.mutate(body);
  };

  const modeLabel = (m: string | null) => (m === 'md5' ? 'MD5' : m === 'hmac-sha256' ? 'HMAC-SHA256' : '');

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <SheetContent
        title={node ? t('server.editTitle') : t('server.addTitle')}
        footer={
          <>
            {(error || save.error) && (
              <p className="w-full break-words text-danger" role="alert">{error ?? errorMessage(save.error)}</p>
            )}
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={save.isPending}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={submit} disabled={save.isPending || testAction.isPending}>
              {save.isPending && <Spinner className="text-white" />}
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <h3 className="font-semibold text-accent">{t('server.connection')}</h3>
          <Field label={t('server.name')} htmlFor="sv-name">
            <Input id="sv-name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder={t('server.namePlaceholder')} autoFocus />
          </Field>
          <Field label={t('server.url')} htmlFor="sv-url" hint={t('server.urlHint')}>
            <Input id="sv-url" value={form.url} onChange={(e) => set('url', e.target.value)} placeholder="https://203.0.113.10:28080" className="font-mono" spellCheck={false} />
          </Field>
          <Field
            label={t('server.apiKey')}
            htmlFor="sv-key"
            hint={node ? t('server.apiKeyKeep', { masked: node.apiKeyMasked }) : t('server.apiKeyHint')}
          >
            <Input id="sv-key" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => set('apiKey', e.target.value)} className="font-mono" />
          </Field>
          <Field label={t('server.authMode')} hint={t('server.authModeHint')}>
            <Segmented
              aria-label={t('server.authMode')}
              className="grid grid-cols-[auto_auto_auto] [&_button]:justify-center [&_button]:px-1 max-[375px]:text-meta"
              value={form.authMode}
              onChange={(v) => set('authMode', v)}
              options={[
                { value: 'auto', label: t('server.authModeAuto') },
                { value: 'hmac-sha256', label: t('server.authModeHmac') },
                { value: 'md5', label: t('server.authModeMd5') },
              ]}
            />
          </Field>
          <div className="flex items-start justify-between gap-4">
            <div>
              <label htmlFor="sv-tls" className="text-body font-medium">
                {t('server.insecureTls')}
              </label>
              <p className={form.allowInsecureTls ? 'text-meta text-warn' : 'text-meta text-muted'}>{t('server.insecureTlsHint')}</p>
            </div>
            <Switch id="sv-tls" checked={form.allowInsecureTls} onCheckedChange={(v) => set('allowInsecureTls', v)} />
          </div>

          <div className="rounded-md border border-line bg-inset p-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" onClick={() => testAction.mutate()} disabled={testAction.isPending || save.isPending || !form.url || (!form.apiKey && !node)}>
                {testAction.isPending ? <Spinner /> : <PlugZap />}
                {testAction.isPending ? t('server.testing') : t('server.test')}
              </Button>
              {testAction.error && <span role="alert" className="break-words text-meta text-danger">{errorMessage(testAction.error)}</span>}
              {test && (
                <span role="status" className={`flex min-w-0 items-center gap-1.5 text-meta ${test.ok ? 'text-ok' : 'text-danger'}`}>
                  {test.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <XCircle className="size-4 shrink-0" />}
                  <span className="break-words">
                    {test.ok
                      ? t('server.testOk', { os: test.os ?? '', latency: test.latencyMs ?? '–', mode: modeLabel(test.resolvedAuthMode) })
                      : t('server.testFailed', { error: test.error ?? '' })}
                  </span>
                </span>
              )}
            </div>
          </div>

          <h3 className="border-t border-line pt-4 font-semibold text-accent">{t('server.optional')}</h3>
          <Field label={t('server.group')} htmlFor="sv-group">
            <Select
              id="sv-group"
              disabled={groups.isLoading || !!groups.error}
              value={form.groupId}
              onValueChange={(v) => set('groupId', v)}
              options={[{ value: 'none', label: t('server.noGroup') }, ...(groups.data ?? []).map((g) => ({ value: String(g.id), label: g.name }))]}
            />
          </Field>
          {groups.error && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-danger">
              {errorMessage(groups.error)} <Button size="sm" onClick={() => void groups.refetch()}>{t('common.retry')}</Button>
            </div>
          )}
          <Field label={t('server.tags')} htmlFor="sv-tags">
            <Input id="sv-tags" value={form.tags} onChange={(e) => set('tags', e.target.value)} placeholder={t('server.tagsPlaceholder')} />
          </Field>
          <Field label={t('server.panelEntrance')} htmlFor="sv-entr" hint={t('server.panelEntranceHint')}>
            <Input id="sv-entr" value={form.panelEntrance} onChange={(e) => set('panelEntrance', e.target.value)} placeholder="/your-entrance" className="font-mono" />
          </Field>
          <Field label={t('server.remark')} htmlFor="sv-remark">
            <Textarea id="sv-remark" rows={3} value={form.remark} onChange={(e) => set('remark', e.target.value)} />
          </Field>
          <button type="submit" hidden />
        </form>
      </SheetContent>
    </Dialog>
  );
}
