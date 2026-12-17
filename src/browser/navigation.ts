import type { SampleDefinition } from './samples';
import { findSample } from './samples';
import { isTab, normalizeTab, replaceRoute } from './router';
import type { Route, SampleTab } from './router';

export const TITLE = 'Syncfusion AI SDK Sample Browser';
export const TAB_LABELS: Record<SampleTab, string> = {
  app: 'App', demo: 'Demo', code: 'Code', api: 'API', options: 'Settings', timeline: 'Run timeline'
};
export interface SampleRoute {
  sample: SampleDefinition;
  tab: SampleTab;
  sub: string;
}

export function resolveRoute(route: Route): SampleRoute | undefined {
  const sample = findSample(route.sampleId);
  if (!sample) {
    if (route.sampleId) history.replaceState(null, '', '#/');
    document.title = `AI SDK Samples | ${TITLE}`;
    return undefined;
  }

  const normalized = normalizeTab(route.tab);
  const tab = isTab(normalized) ? normalized : 'demo';
  const sub = tab === 'app' ? route.sub : '';
  if (tab !== route.tab || sub !== route.sub) replaceRoute(sample.id, tab, sub);
  const label = tab === 'demo' && sample.id === 'ai-workflow' ? 'Assistant' : TAB_LABELS[tab];
  document.title = `${sample.title} — ${label} | ${TITLE}`;
  return { sample, tab, sub };
}

export function tabsFor(sample: SampleDefinition): SampleTab[] {
  const common: SampleTab[] = ['demo', 'code', 'api', 'options'];
  return sample.id === 'ai-workflow' ? ['app', 'demo', 'timeline', ...common.slice(1)] : common;
}

export function labelFor(sample: SampleDefinition, tab: SampleTab): string {
  return tab === 'demo' && sample.id === 'ai-workflow' ? 'Assistant' : TAB_LABELS[tab];
}

export function panelId(sample: SampleDefinition, tab: SampleTab): string {
  const slug = { app: 'app', demo: 'content', code: 'source', api: 'api', options: 'options', timeline: 'timeline' }[tab];
  return `sample-${slug}-${sample.id}`;
}
