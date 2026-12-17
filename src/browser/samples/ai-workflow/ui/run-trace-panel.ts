import { AgentTracePrimitive } from '@syncfusion/ej2-interactive-chat';

import type { AssistantEvent } from '../ai/orchestrator';
import { createRunTrace } from '../ai/run-trace';
import { h } from './dom';
import { createHowItWorks } from './how-it-works';

/**
 * The run timeline: one prompt's path as a waterfall, from the prompt guard and the router to each specialist's model
 * calls, tool calls and approval waits. It is the SDK's AgentTrace primitive fed by `createRunTrace`, so a developer
 * can copy the same spans-to-trace mapping. Metadata only: names, times and token counts, never message text.
 */
export interface RunTracePanel {
  element: HTMLElement;
  begin(): void;
  event(event: AssistantEvent): void;
  finish(status: 'completed' | 'failed' | 'stopped'): void;
  reset(): void;
  destroy(): void;
}

export function createRunTracePanel(): RunTracePanel {
  const trace = createRunTrace();
  const root = h('section', 'wf-trace', null, { 'aria-label': 'Run timeline' });
  const head = h('div', 'wf-trace__head');
  head.append(
    h('h2', 'wf-trace__title', 'Run timeline'),
    h('p', 'wf-trace__hint', 'Each step the SDK took for your latest prompt, in order. Click a row for its details.')
  );
  const empty = h('p', 'wf-trace__empty', 'Send a prompt to see its timeline.');
  const host = h('div', 'wf-trace__body');
  const primitive = new AgentTracePrimitive({
    showHeader: false,
    showToolbar: false,
    showTimeline: true,
    showTokens: true,
    showCost: true,
    expanded: true,
    spans: []
  });
  primitive.appendTo(host);
  root.append(head, empty, host, createHowItWorks());
  host.hidden = true;

  let frame = 0;
  const paint = (): void => {
    frame = 0;
    const spans = trace.spans();
    host.hidden = spans.length === 0;
    empty.hidden = spans.length > 0;
    primitive.spans = spans;
  };
  // Events arrive in bursts (text deltas); one repaint per frame is enough.
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  return {
    element: root,
    begin: () => {
      trace.begin();
      schedule();
    },
    event: (e) => {
      trace.add(e);
      schedule();
    },
    finish: (status) => {
      trace.finish(status);
      schedule();
    },
    reset: () => {
      trace.reset();
      schedule();
    },
    destroy: () => {
      cancelAnimationFrame(frame);
      primitive.destroy();
      root.remove();
    }
  };
}
