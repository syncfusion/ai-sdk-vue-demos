import { API_CATALOG } from '../../../api-catalog';
import type { Stage } from '../ai/how-it-works';
import { STAGES } from '../ai/how-it-works';
import { h } from './dom';

/** A short, collapsed explainer under the timeline: each stage, the SDK API behind it (linked to its docs) and the sample files that call it. */
export function createHowItWorks(stages: readonly Stage[] = STAGES): HTMLElement {
  const details = h('details', 'wf-how');
  details.append(h('summary', '', 'How it works'));
  const list = h('ol', 'wf-how__list');
  for (const stage of stages) {
    const li = h('li', 'wf-how__stage');
    li.append(h('strong', '', stage.title));
    const facts = h('dl', 'wf-how__facts');
    for (const [label, text] of [
      ['Why it is needed', stage.why],
      ['Purpose', stage.purpose],
      ['How to do it', stage.how]
    ])
      facts.append(h('dt', '', label), h('dd', '', text));
    li.append(facts);
    const tags = h('span', 'wf-how__tags');
    for (const name of stage.apis) {
      const entry = API_CATALOG.find((e) => e.name === name);
      const tag = h('a', 'wf-how__tag', name, {
        href: entry?.url ?? '#',
        target: '_blank',
        rel: 'noopener noreferrer'
      });
      tags.append(tag);
    }
    tags.append(h('code', 'wf-how__file', stage.files.join(', ')));
    li.append(tags);
    list.append(li);
  }
  details.append(list);
  return details;
}
