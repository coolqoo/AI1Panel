import { useSearchParams } from 'react-router';
import { t } from '@ai1panel/shared';
import { Segmented } from '@/components/ui/segmented';
import { PageHeader } from '@/components/ops/primitives';
import { SitesTab } from './sites-tab';
import { SslTab } from './ssl-tab';

type Tab = 'sites' | 'ssl';

export default function WebsitesPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'ssl' ? 'ssl' : 'sites';

  const setTab = (next: Tab) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'sites') p.delete('tab');
        else p.set('tab', next);
        return p;
      },
      { replace: true },
    );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('websites.title')}
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            aria-label={t('websites.title')}
            options={[
              { value: 'sites', label: t('websites.tabs.sites') },
              { value: 'ssl', label: t('websites.tabs.ssl') },
            ]}
          />
        }
      />
      {tab === 'sites' ? <SitesTab /> : <SslTab />}
    </div>
  );
}
