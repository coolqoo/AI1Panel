import type { ReactNode } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import { t } from '@ai1panel/shared';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

function Overlay() {
  return <DialogPrimitive.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]" />;
}

/** Centered modal. */
export function DialogContent({
  title,
  description,
  children,
  footer,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        className={cn(
          'anim-pop fixed left-1/2 top-1/2 z-50 flex max-h-[min(90dvh,760px)] w-[calc(100vw-2rem)] max-w-lg overflow-hidden -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-line bg-surface shadow-2xl shadow-black/20',
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <DialogPrimitive.Title className="break-words text-title font-semibold">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-1 break-words text-body text-muted">{description}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close className="-mr-1 rounded-md p-1 text-muted transition-ui hover:bg-subtle hover:text-fg" aria-label={t('common.close')}>
            <X className="size-4" />
          </DialogPrimitive.Close>
        </div>
        {children && <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>}
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-inset px-5 py-3">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** Right-hand drawer for detail views, forms, logs and editors. */
export function SheetContent({
  title,
  description,
  children,
  footer,
  actions,
  width = 'md',
  className,
  bodyClassName,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** extra controls rendered next to the close button */
  actions?: ReactNode;
  width?: 'md' | 'lg' | 'xl';
  className?: string;
  bodyClassName?: string;
}) {
  const w = { md: 'sm:max-w-[480px]', lg: 'sm:max-w-[720px]', xl: 'sm:max-w-[min(1100px,92vw)]' }[width];
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        className={cn('anim-sheet fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-line bg-surface shadow-2xl shadow-black/20', w, className)}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <DialogPrimitive.Title className="truncate text-title font-semibold">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="truncate text-meta text-muted">{description}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
            )}
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-1">
            {actions}
            <DialogPrimitive.Close className="rounded-md p-1.5 text-muted transition-ui hover:bg-subtle hover:text-fg" aria-label={t('common.close')}>
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-inset px-5 py-3">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
