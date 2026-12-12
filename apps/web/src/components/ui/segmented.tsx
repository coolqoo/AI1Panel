import type { ReactNode } from 'react';
import { ToggleGroup } from 'radix-ui';
import { cn } from '@/lib/utils';

export interface SegmentOption<V extends string> {
  value: V;
  label: ReactNode;
  /** optional trailing count, rendered muted */
  count?: number;
}

/**
 * Connected segmented control for mode / filter / tab choices. Use instead of
 * a row of separate buttons.
 */
export function Segmented<V extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  'aria-label': ariaLabel,
}: {
  value: V;
  onChange: (v: V) => void;
  options: SegmentOption<V>[];
  className?: string;
  size?: 'sm' | 'md';
  'aria-label'?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      aria-label={ariaLabel}
      onValueChange={(v) => v && onChange(v as V)}
      className={cn('inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-line bg-inset p-0.5', className)}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-medium text-muted transition-ui hover:text-fg data-[state=on]:bg-surface data-[state=on]:text-accent data-[state=on]:ring-1 data-[state=on]:ring-line-strong focus-visible:outline-offset-[-2px]',
            size === 'sm' ? 'h-7 text-meta' : 'h-8 text-body',
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="tabular text-meta text-muted">{o.count}</span>}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
