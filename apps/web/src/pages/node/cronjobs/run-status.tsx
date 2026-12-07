import { t } from '@ai1panel/shared';
import { Status } from '@/components/ops/primitives';

/** Result of a cronjob run (Success / Failed / Waiting). */
export function RunStatus({ status, title }: { status: string; title?: string }) {
  const tone = status === 'Success' ? 'ok' : status === 'Failed' ? 'danger' : status === 'Waiting' ? 'warn' : 'idle';
  const label = status === 'Success' || status === 'Failed' || status === 'Waiting' ? t(`cronjobs.status.${status}`) : status || '–';
  return (
    <span title={title || undefined} className="inline-flex">
      <Status tone={tone} pulse={status === 'Waiting'}>
        {label}
      </Status>
    </span>
  );
}
