import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Copy, KeyRound, ShieldCheck, ShieldOff } from 'lucide-react';
import { toast } from 'sonner';
import { changePasswordSchema, formatDateTime, t, totpCodeSchema, type AuditLogEntry, type Paged, type TotpEnableResult, type TotpSetupResult } from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { useAuthStatus } from '@/lib/queries';
import { AppHeader } from '@/components/layout/app-header';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, PasswordInput } from '@/components/ui/input';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Pagination, Panel, Status } from '@/components/ops/primitives';

function PasswordPanel() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setCurrent('');
    setNext('');
    setError(null);
    setOpen(false);
  };
  const action = useAction((body: { currentPassword: string; newPassword: string }) => api('/api/auth/password', { body }), {
    success: t('auth.passwordChanged'),
    onSuccess: close,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse({ currentPassword: current, newPassword: next });
    if (!parsed.success) return setError(t(parsed.error.issues[0]!.message));
    setError(null);
    action.mutate(parsed.data);
  };
  return (
    <Panel title={t('auth.password')}>
      <div className="flex flex-col items-start gap-4 p-4">
        <p className="text-muted">{t('auth.passwordDesc')}</p>
        <Button onClick={() => setOpen(true)}><KeyRound /> {t('auth.changePassword')}</Button>
      </div>
      <Dialog open={open} onOpenChange={(o) => !o && !action.isPending && close()}>
        <DialogContent title={t('auth.changePassword')} description={t('auth.passwordDesc')}
          footer={
            <>
              <Button variant="ghost" onClick={close} disabled={action.isPending}>{t('common.cancel')}</Button>
              <Button form="pw-change" type="submit" variant="primary" disabled={action.isPending || !current || !next}>
                {t('common.save')}
              </Button>
            </>
          }>
          <form id="pw-change" onSubmit={submit} className="flex flex-col gap-4">
            <Field label={t('auth.currentPassword')} htmlFor="cur">
              <PasswordInput id="cur" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
            <Field label={t('auth.newPassword')} htmlFor="new" hint={t('auth.passwordHint')} error={error}>
              <PasswordInput id="new" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            </Field>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function TotpPanel() {
  const { data: auth, error, refetch } = useAuthStatus();
  const enabled = auth?.user?.totpEnabled;
  const [setup, setSetup] = useState<TotpSetupResult | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [pw, setPw] = useState('');

  const begin = useAction(() => api<TotpSetupResult>('/api/auth/2fa/setup', { body: {} }), { success: false, onSuccess: setSetup });
  const enable = useAction(() => api<TotpEnableResult>('/api/auth/2fa/enable', { body: { code } }), {
    success: t('auth.totpEnabledToast'),
    invalidate: [qk.authStatus],
    onSuccess: (r) => {
      setSetup(null);
      setCode('');
      setRecovery(r.recoveryCodes);
    },
  });
  const closeDisable = () => {
    setDisableOpen(false);
    setPw('');
    setCode('');
  };
  const disable = useAction(() => api('/api/auth/2fa/disable', { body: { password: pw, code } }), {
    success: t('auth.totpDisabledToast'),
    invalidate: [qk.authStatus],
    onSuccess: closeDisable,
  });

  const copyRecovery = async () => {
    try {
      await navigator.clipboard.writeText((recovery ?? []).join('\n'));
      toast.success(t('common.copied'));
    } catch {
      toast.error(t('auth.copyFailed'));
    }
  };

  return (
    <Panel
      title={t('auth.totpTitle')}
      actions={error || enabled === undefined ? null : enabled ? <Status tone="ok">{t('common.enabled')}</Status> : <Status tone="idle">{t('common.disabled')}</Status>}
    >
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : enabled === undefined ? <LoadingRows rows={2} /> : (
        <div className="flex flex-col gap-4 p-4">
          <p className="max-w-[60ch] text-body text-muted">{enabled ? t('auth.totpEnabledDesc') : t('auth.totpDisabledDesc')}</p>
          {!enabled && !setup && (
            <div>
              <Button variant="primary" onClick={() => begin.mutate()} disabled={begin.isPending}>
                <ShieldCheck /> {t('auth.totpSetup')}
              </Button>
            </div>
          )}
          {setup && (
            <div className="flex flex-col gap-4 sm:flex-row lg:flex-col xl:flex-row">
              <img src={setup.qrDataUrl} alt="TOTP QR" className="size-44 rounded-md border border-line bg-white p-2" />
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <p className="text-body text-muted">{t('auth.totpScan')}</p>
                <code className="break-all rounded-md bg-subtle px-3 py-2 font-mono text-meta">{setup.secret}</code>
                <Field label={t('auth.totpVerify')} htmlFor="totp">
                  <Input id="totp" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} placeholder="000000" className="tabular w-40 font-mono tracking-[0.2em]" />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" disabled={!totpCodeSchema.safeParse({ code }).success || enable.isPending} onClick={() => enable.mutate()}>
                    {t('auth.totpEnable')}
                  </Button>
                  <Button variant="ghost" disabled={enable.isPending} onClick={() => { setSetup(null); setCode(''); }}>
                    {t('common.cancel')}
                  </Button>
                </div>
              </div>
            </div>
          )}
          {enabled && (
            <div>
              <Button variant="danger-ghost" onClick={() => setDisableOpen(true)}>
                <ShieldOff /> {t('auth.totpDisable')}
              </Button>
            </div>
          )}
        </div>
      )}

      <Dialog open={!!recovery} onOpenChange={(o) => !o && setRecovery(null)}>
        <DialogContent
          title={t('auth.recoveryTitle')}
          description={t('auth.recoveryDesc')}
          footer={
            <Button onClick={() => void copyRecovery()}>
              <Copy /> {t('common.copy')}
            </Button>
          }
        >
          <div className="grid gap-2 min-[375px]:grid-cols-2">
            {recovery?.map((c) => (
              <code key={c} className="break-all rounded-md bg-subtle px-2 py-2 text-center font-mono text-body">
                {c}
              </code>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={disableOpen} onOpenChange={(o) => !o && !disable.isPending && closeDisable()}>
        <DialogContent
          title={t('auth.totpDisable')}
          footer={
            <>
              <Button variant="ghost" disabled={disable.isPending} onClick={closeDisable}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" disabled={!pw || code.length < 6 || disable.isPending} onClick={() => disable.mutate()}>
                {t('auth.totpDisable')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label={t('auth.currentPassword')} htmlFor="dpw">
              <PasswordInput id="dpw" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
            <Field label={t('auth.loginCode')} htmlFor="dcode">
              <Input id="dcode" autoCapitalize="none" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} className="font-mono" />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function AuditPanel() {
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const q = useQuery({ queryKey: qk.audit(page), queryFn: () => api<Paged<AuditLogEntry>>(`/api/audit-logs?page=${page}&pageSize=${pageSize}`) });
  return (
    <Panel title={t('auth.auditTitle')}>
      <p className="px-4 pt-3 text-body text-muted">{t('auth.auditDesc')}</p>
      {q.isLoading ? (
        <LoadingRows />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data?.items.length ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <>
          <Table className="mt-3 [&_table]:table-fixed">
            <THead>
              <Tr>
                <Th>{t('auth.auditAction')} / {t('auth.auditTime')}</Th>
                <Th className="hidden sm:table-cell">{t('auth.auditNode')} / {t('auth.auditTarget')}</Th>
                <Th className="hidden md:table-cell">{t('auth.auditIp')}</Th>
                <Th className="w-24 text-right">{t('common.status')}</Th>
              </Tr>
            </THead>
            <TBody>
              {q.data.items.map((l) => (
                <Tr key={l.id}>
                  <Td className="break-all py-2">
                    <Mono className="block text-fg">{l.action}</Mono>
                    <span className="tabular text-meta text-muted">{formatDateTime(l.createdAt)}</span>
                    <div className="sm:hidden">{[l.serverName, l.target].filter(Boolean).join(' · ')}</div>
                    {l.ip && <Mono className="block md:hidden">{t('auth.auditIp')} · {l.ip}</Mono>}
                  </Td>
                  <Td className="hidden break-all py-2 sm:table-cell">
                    {l.serverName ?? '–'}
                    {l.target && <span className="block text-meta text-muted">{l.target}</span>}
                  </Td>
                  <Td className="hidden break-all md:table-cell"><Mono>{l.ip ?? '–'}</Mono></Td>
                  <Td className="text-right">
                    <Status tone={l.status === 'success' ? 'ok' : 'danger'}>{l.status === 'success' ? t('logs.status.Success') : t('logs.status.Failed')}</Status>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={q.data.total} onChange={setPage} />
        </>
      )}
    </Panel>
  );
}

export function SecurityPage() {
  const { data } = useAuthStatus();
  return (
    <div className="min-h-dvh">
      <AppHeader center={
        <Button asChild variant="ghost" size="sm"><Link to="/"><ArrowLeft />{t('module.backToFleet')}</Link></Button>
      } />
      <main className="mx-auto flex max-w-[1100px] flex-col gap-5 px-4 py-6 sm:px-6">
        <PageHeader title={t('auth.securityTitle')} description={data?.user?.username} />
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <PasswordPanel />
          <TotpPanel />
        </div>
        <AuditPanel />
      </main>
    </div>
  );
}
