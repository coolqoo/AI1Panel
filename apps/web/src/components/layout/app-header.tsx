import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Monitor, Moon, Search, ShieldCheck, Sun } from 'lucide-react';
import { t } from '@ai1panel/shared';
import { api } from '@/lib/api';
import { qk } from '@/lib/hooks';
import { useAuthStatus } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { CommandPalette, useCommandPaletteHotkey } from '../ops/command-palette';

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn('flex items-center gap-2 text-fg', className)} aria-label="ai1Panel">
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
        <rect width="32" height="32" rx="7" className="fill-fg" />
        <rect x="7" y="8" width="18" height="4" rx="1.5" className="fill-accent" />
        <rect x="7" y="14" width="18" height="4" rx="1.5" className="fill-canvas" />
        <rect x="7" y="20" width="11" height="4" rx="1.5" className="fill-canvas" opacity=".55" />
      </svg>
      <span className="text-[1.0625rem] font-semibold tracking-[-0.03em]">ai1Panel</span>
    </Link>
  );
}

/** Single-line 52px top bar shared by every authenticated page. */
export function AppHeader({ center }: { center?: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  useCommandPaletteHotkey(setPaletteOpen);
  const { pref, setPref, resolved } = useTheme();
  const { data: auth } = useAuthStatus();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

  const logout = async () => {
    await api('/api/auth/logout', { body: {} }).catch(() => undefined);
    qc.clear();
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur supports-[backdrop-filter]:bg-canvas/75">
      <div className="flex h-[52px] items-center gap-3 px-4 sm:px-6">
        <Wordmark className={center ? 'max-sm:[&>span]:hidden' : undefined} />
        <div className="flex min-w-0 flex-1 items-center gap-2">{center}</div>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden h-8 w-64 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-body text-muted transition-ui hover:border-line-strong md:flex"
        >
          <Search className="size-4" />
          <span className="truncate">{t('common.commandPalette')}</span>
          <kbd className="ml-auto rounded border border-line bg-subtle px-1.5 font-mono text-meta">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
        <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setPaletteOpen(true)} aria-label={t('common.commandPalette')}>
          <Search />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('common.toggleTheme')}>
              {resolved === 'dark' ? <Moon /> : <Sun />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {(['light', 'dark', 'system'] as const).map((p) => (
              <DropdownMenuItem key={p} onSelect={() => setPref(p)} icon={p === 'light' ? <Sun /> : p === 'dark' ? <Moon /> : <Monitor />}>
                <span className={cn(pref === p && 'font-semibold text-accent')}>
                  {t(p === 'light' ? 'common.themeLight' : p === 'dark' ? 'common.themeDark' : 'common.themeSystem')}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex size-8 items-center justify-center rounded-full bg-subtle text-body font-semibold uppercase text-fg transition-ui hover:bg-line"
              aria-label={auth?.user?.username ?? 'account'}
            >
              {(auth?.user?.username ?? '?').slice(0, 1)}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>{auth?.user?.username}</DropdownMenuLabel>
            <DropdownMenuItem icon={<ShieldCheck />} onSelect={() => navigate('/security')}>
              {t('common.security')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={<LogOut />} onSelect={() => void logout()}>
              {t('common.logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </header>
  );
}

export function useInvalidateAuth() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: qk.authStatus });
}
