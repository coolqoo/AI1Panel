import { useSearchParams } from 'react-router';
import { t } from '@ai1panel/shared';
import { Segmented } from '@/components/ui/segmented';
import { PageHeader } from '@/components/ops/primitives';
import { InstalledTab } from './installed-tab';
import { StoreTab } from './store-tab';

type Tab = 'installed' | 'store';

export default function AppsPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'store' ? 'store' : 'installed';

  const setTab = (next: Tab) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'installed') p.delete('tab');
        else p.set('tab', next);
        return p;
      },
      { replace: true },
    );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('apps.title')}
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            aria-label={t('apps.title')}
            options={[
              { value: 'installed', label: t('apps.tabs.installed') },
              { value: 'store', label: t('apps.tabs.store') },
            ]}
          />
        }
      />
      {tab === 'installed' ? <InstalledTab /> : <StoreTab />}
    </div>
  );
}
