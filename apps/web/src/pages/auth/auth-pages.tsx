import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, KeyRound } from 'lucide-react';
import { setupSchema, t, type LoginResult } from '@ai1panel/shared';
import { api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Spinner } from '@/components/ops/primitives';

function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      {/* quiet rack-line backdrop */}
      <svg className="pointer-events-none absolute inset-0 size-full text-line" aria-hidden>
        <defs>
          <pattern id="rack" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M0 27.5H28" stroke="currentColor" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#rack)" opacity="0.35" />
      </svg>
      <div className="relative w-full max-w-[380px]">
        <div className="mb-8 flex items-center gap-2.5">
          <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
            <rect width="32" height="32" rx="7" className="fill-fg" />
            <rect x="7" y="8" width="18" height="4" rx="1.5" className="fill-accent" />
            <rect x="7" y="14" width="18" height="4" rx="1.5" className="fill-canvas" />
            <rect x="7" y="20" width="11" height="4" rx="1.5" className="fill-canvas" opacity=".55" />
          </svg>
          <span className="text-[1.375rem] font-semibold tracking-[-0.035em]">ai1Panel</span>
        </div>
        <h1 className="text-display font-semibold">{title}</h1>
        <p className="mt-1.5 text-body text-muted">{subtitle}</p>
        <div className="mt-7 rounded-lg border border-line bg-surface p-5">{children}</div>
      </div>
    </div>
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
          <Input id="p" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('auth.passwordConfirm')} htmlFor="c">
          <Input id="c" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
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
              <Input id="p" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </>
        ) : (
          <Field label={t('auth.otp')} htmlFor="otp">
            <Input
              id="otp"
              inputMode="numeric"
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
            onClick={() => {
              setNeedOtp(false);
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
