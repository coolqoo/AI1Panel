import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ShieldCheck, ShieldOff } from 'lucide-react';
import { toast } from 'sonner';
import { changePasswordSchema, formatDateTime, t, type AuditLogEntry, type Paged, type TotpEnableResult, type TotpSetupResult } from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { useAuthStatus } from '@/lib/queries';
import { AppHeader } from '@/components/layout/app-header';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Pagination, Panel, Status } from '@/components/ops/primitives';

function PasswordPanel() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const action = useAction((body: { currentPassword: string; newPassword: string }) => api('/api/auth/password', { body }), {
    success: t('auth.passwordChanged'),
    onSuccess: () => {
      setCurrent('');
      setNext('');
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse({ currentPassword: current, newPassword: next });
    if (!parsed.success) return setError(t(parsed.error.issues[0]!.message));
    setError(null);
    action.mutate(parsed.data);
  };
  return (
    <Panel title={t('auth.changePassword')}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-4">
        <Field label={t('auth.currentPassword')} htmlFor="cur">
          <Input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label={t('auth.newPassword')} htmlFor="new" hint={t('auth.passwordHint')} error={error}>
          <Input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <div>
          <Button type="submit" variant="primary" disabled={action.isPending || !current || !next}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function TotpPanel() {
  const { data: auth } = useAuthStatus();
  const qc = useQueryClient();
  const enabled = !!auth?.user?.totpEnabled;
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
  const disable = useAction(() => api('/api/auth/2fa/disable', { body: { password: pw, code } }), {
    success: t('auth.totpDisabledToast'),
    invalidate: [qk.authStatus],
    onSuccess: () => {
      setDisableOpen(false);
      setPw('');
      setCode('');
      void qc.invalidateQueries({ queryKey: qk.authStatus });
    },
  });

  return (
    <Panel
      title={t('auth.totpTitle')}
      actions={enabled ? <Status tone="ok">{t('common.enabled')}</Status> : <Status tone="idle">{t('common.disabled')}</Status>}
    >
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
          <div className="flex flex-col gap-4 sm:flex-row">
            <img src={setup.qrDataUrl} alt="TOTP QR" className="size-44 rounded-md border border-line bg-white p-2" />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <p className="text-body text-muted">{t('auth.totpScan')}</p>
              <code className="break-all rounded-md bg-subtle px-3 py-2 font-mono text-meta">{setup.secret}</code>
              <Field label={t('auth.totpVerify')} htmlFor="totp">
                <Input id="totp" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.trim())} placeholder="000000" className="tabular w-40 font-mono tracking-[0.2em]" />
              </Field>
              <div className="flex gap-2">
                <Button variant="primary" disabled={code.length !== 6 || enable.isPending} onClick={() => enable.mutate()}>
                  {t('auth.totpEnable')}
                </Button>
                <Button variant="ghost" onClick={() => setSetup(null)}>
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

      <Dialog open={!!recovery} onOpenChange={(o) => !o && setRecovery(null)}>
        <DialogContent
          title={t('auth.recoveryTitle')}
          description={t('auth.recoveryDesc')}
          footer={
            <Button
              onClick={() => void navigator.clipboard.writeText((recovery ?? []).join('\n')).then(() => toast.success(t('common.copied')))}
            >
              <Copy /> {t('common.copy')}
            </Button>
          }
        >
          <div className="grid grid-cols-2 gap-2">
            {recovery?.map((c) => (
              <code key={c} className="rounded-md bg-subtle px-3 py-2 text-center font-mono text-body">
                {c}
              </code>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={disableOpen} onOpenChange={setDisableOpen}>
        <DialogContent
          title={t('auth.totpDisable')}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDisableOpen(false)}>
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
              <Input id="dpw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
            <Field label={t('auth.otp')} htmlFor="dcode">
              <Input id="dcode" value={code} onChange={(e) => setCode(e.target.value.trim())} className="font-mono" />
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
          <Table className="mt-2">
            <THead>
              <Tr>
                <Th>{t('auth.auditTime')}</Th>
                <Th>{t('auth.auditAction')}</Th>
                <Th>{t('auth.auditNode')}</Th>
                <Th>{t('auth.auditTarget')}</Th>
                <Th>{t('common.status')}</Th>
                <Th>{t('auth.auditIp')}</Th>
              </Tr>
            </THead>
            <TBody>
              {q.data.items.map((l) => (
                <Tr key={l.id}>
                  <Td className="tabular whitespace-nowrap text-meta text-muted">{formatDateTime(l.createdAt)}</Td>
                  <Td>
                    <Mono className="text-fg">{l.action}</Mono>
                  </Td>
                  <Td className="whitespace-nowrap">{l.serverName ?? '–'}</Td>
                  <Td className="max-w-[320px] truncate text-muted" title={l.target ?? ''}>
                    {l.target ?? '–'}
                  </Td>
                  <Td>
                    <Status tone={l.status === 'success' ? 'ok' : 'danger'}>{l.status === 'success' ? t('logs.status.Success') : t('logs.status.Failed')}</Status>
                  </Td>
                  <Td>
                    <Mono>{l.ip ?? '–'}</Mono>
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
  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto flex max-w-[1100px] flex-col gap-5 px-4 py-6 sm:px-6">
        <PageHeader title={t('auth.securityTitle')} />
        <div className="grid gap-5 lg:grid-cols-2">
          <PasswordPanel />
          <TotpPanel />
        </div>
        <AuditPanel />
      </main>
    </div>
  );
}
