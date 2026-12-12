import { useSearchParams } from 'react-router';
import { t } from '@ai1panel/shared';
import { useNodeId } from '@/lib/hooks';
import { Segmented } from '@/components/ui/segmented';
import { PageHeader } from '@/components/ops/primitives';
import { ContainersTab } from './containers-tab';
import { ComposeTab } from './compose-tab';
import { ImagesTab, NetworksTab, VolumesTab } from './resources-tab';

const TABS = ['containers', 'compose', 'images', 'networks', 'volumes'] as const;
type Tab = (typeof TABS)[number];

export default function ContainersPage() {
  const nodeId = useNodeId();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'containers';

  const setTab = (next: Tab) => {
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'containers') p.delete('tab');
        else p.set('tab', next);
        return p;
      },
      { replace: true },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('containers.title')}
        actions={
          <Segmented
            className="max-sm:[&_button]:px-2"
            value={tab}
            onChange={setTab}
            aria-label={t('containers.title')}
            options={TABS.map((v) => ({ value: v, label: t(`containers.tabs.${v}`) }))}
          />
        }
      />
      {tab === 'containers' && <ContainersTab key={nodeId} nodeId={nodeId} />}
      {tab === 'compose' && <ComposeTab key={nodeId} nodeId={nodeId} />}
      {tab === 'images' && <ImagesTab key={nodeId} nodeId={nodeId} />}
      {tab === 'networks' && <NetworksTab key={nodeId} nodeId={nodeId} />}
      {tab === 'volumes' && <VolumesTab key={nodeId} nodeId={nodeId} />}
    </div>
  );
}
