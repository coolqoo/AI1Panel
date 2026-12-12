import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, KeyRound } from 'lucide-react';
import { setupSchema, t, type LoginResult } from '@ai1panel/shared';
import { api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Field, Input, PasswordInput } from '@/components/ui/input';
import { Wordmark } from '@/components/layout/app-header';
import { Spinner } from '@/components/ops/primitives';

function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-8">
      <div className="grid w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface md:max-w-3xl md:grid-cols-[4fr_5fr]">
        <div className="flex min-w-0 flex-col justify-between gap-4 bg-console p-5 text-white md:gap-8 md:p-8">
          <Wordmark className="w-fit text-white" />
          <svg className="hidden w-full text-console-accent md:block" viewBox="0 0 288 186" fill="none" aria-hidden>
            {[48, 24, 0].map((y) => (
              <g key={y} transform={`translate(0 ${y})`} stroke="currentColor" strokeLinejoin="round">
                <path d="M30 60 144 8l114 52-114 52z" className="fill-console" />
                <path d="M30 60v14l114 52 114-52V60l-114 52z" className="fill-console" />
                <path d="M144 112v14m-19-16-11-5" />
                <path d="M30 60 144 8l114 52-114 52z" fill="currentColor" opacity={y ? 0.05 : 0.2} />
              </g>
            ))}
          </svg>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 md:flex-col">
            <span className="text-meta text-console-accent">{t('auth.instance')}</span>
            <span className="max-w-full break-all font-mono">{window.location.host}</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col justify-center p-6 md:p-10">
          <h1 className="text-display font-semibold">{title}</h1>
          <p className="mb-6 mt-1 text-body text-muted">{subtitle}</p>
          {children}
        </div>
      </div>
    </main>
  );
}

export function SetupPage() {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = setupSchema.safeParse({ username, password });
    if (!parsed.success) return setError(t(parsed.error.issues[0]!.message));
    if (password !== confirm) return setError(t('auth.passwordMismatch'));
    setBusy(true);
    try {
      await api('/api/auth/setup', { body: parsed.data });
      await qc.invalidateQueries({ queryKey: qk.authStatus });
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title={t('auth.setupTitle')} subtitle={t('auth.setupSubtitle')}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label={t('auth.username')} htmlFor="u">
          <Input id="u" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
        </Field>
        <Field label={t('auth.password')} htmlFor="p" hint={t('auth.passwordHint')}>
          <PasswordInput id="p" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('auth.passwordConfirm')} htmlFor="c">
          <PasswordInput id="c" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <p className="text-body text-danger" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="mt-1 w-full" disabled={busy}>
          {busy ? <Spinner className="text-white" /> : <ArrowRight />}
          {t('auth.setupSubmit')}
        </Button>
      </form>
    </AuthFrame>
  );
}

export function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [needOtp, setNeedOtp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api<LoginResult>('/api/auth/login', { body: { username, password, otp: needOtp ? otp : undefined } });
      if (res.needOtp) {
        setNeedOtp(true);
        return;
      }
      await qc.invalidateQueries({ queryKey: qk.authStatus });
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title={needOtp ? t('auth.otpTitle') : t('auth.loginTitle')} subtitle={needOtp ? t('auth.otpSubtitle') : t('auth.loginSubtitle')}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {!needOtp ? (
          <>
            <Field label={t('auth.username')} htmlFor="u">
              <Input id="u" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
            </Field>
            <Field label={t('auth.password')} htmlFor="p">
              <PasswordInput id="p" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </>
        ) : (
          <Field label={t('auth.loginCode')} htmlFor="otp">
            <Input
              id="otp"
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="one-time-code"
              value={otp}
              onChange={(e) => setOtp(e.target.value.trim())}
              className="tabular h-11 text-center font-mono text-title tracking-[0.3em]"
              placeholder="000000"
              autoFocus
            />
          </Field>
        )}
        {error && <p className="text-body text-danger" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="mt-1 w-full" disabled={busy || !username || !password || (needOtp && otp.length < 6)}>
          {busy ? <Spinner className="text-white" /> : needOtp ? <KeyRound /> : <ArrowRight />}
          {needOtp ? t('auth.otpSubmit') : t('auth.loginSubmit')}
        </Button>
        {needOtp && (
          <Button
            variant="link"
            className="self-center text-muted"
            disabled={busy}
            onClick={() => {
              setNeedOtp(false);
              setPassword('');
              setOtp('');
              setError(null);
            }}
          >
            <ArrowLeft className="size-3.5" /> {t('auth.otpBack')}
          </Button>
        )}
      </form>
    </AuthFrame>
  );
}
