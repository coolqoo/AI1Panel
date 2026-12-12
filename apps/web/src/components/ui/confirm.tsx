import { createContext, useCallback, useContext, useRef, useState, useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { AlertDialog } from 'radix-ui';
import { t } from '@ai1panel/shared';
import { Button } from './button';

interface ConfirmOptions {
  title: ReactNode;
  body?: ReactNode;
  confirmText?: string;
  danger?: boolean;
  target?: ReactNode;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;
const Ctx = createContext<ConfirmFn | null>(null);

/** Promise-based confirmation dialog: `if (await confirm({...})) doIt()`. */
export function ConfirmProvider({ children, target }: { children: ReactNode; target?: ReactNode }) {
  const { key } = useLocation();
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<(v: boolean) => void>(() => undefined);

  // Cancel on navigation; bind the visible target to this request, not a later heartbeat.
  useEffect(() => {
    setOpts(null);
    return () => resolver.current(false);
  }, [key]);
  const confirm = useCallback<ConfirmFn>((o) => {
    resolver.current(false);
    setOpts({ target, ...o });
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, [target]);

  const close = (v: boolean) => {
    resolver.current(v);
    setOpts(null);
  };

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <AlertDialog.Root open={!!opts} onOpenChange={(open) => !open && close(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="anim-fade fixed inset-0 z-50 bg-black/40" />
          <AlertDialog.Content className="anim-pop fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto break-words -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface p-5 shadow-2xl shadow-black/20">
            <AlertDialog.Title className="text-title font-semibold">{opts?.title}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-3 text-body text-muted">
                {opts?.target && <div className="mb-3 rounded-md border border-line bg-inset px-3 py-2">{opts.target}</div>}
                {opts?.body}
              </div>
            </AlertDialog.Description>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button variant={opts?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
                  {opts?.confirmText ?? t('common.confirm')}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Ctx.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const fn = useContext(Ctx);
  if (!fn) throw new Error('useConfirm outside ConfirmProvider');
  return fn;
}
