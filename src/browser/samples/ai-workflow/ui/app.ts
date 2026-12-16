import type { SampleRuntime } from '../../../chat/replies';
import { openAiSettings } from '../../../components/ai-settings';
import type { OptionField } from '../../../components/options';
import { modelOptionFields } from '../../../components/options';
import { onConnectionChange } from '../../../sdk/model-mode';
import { createBank } from '../domain/bank';
import { createAssistantStack, mountAssistant } from './assistant';
import { createBankingApp } from './banking-app';
import { createDiagnosticsPanel } from './diagnostics-panel';
import { h } from './dom';
import { createRunTracePanel } from './run-trace-panel';
import type { Summary } from './summary';
import { createSummary } from './summary';

/**
 * All functionalities. The App tab is the banking app (home, send, receive, contacts, history); the Assistant tab is the
 * AI assistant for it (the example prompts are its suggestions) with the execution summary. Both work on the same bank.
 */
const optionFields = (): OptionField[] => [
  ...modelOptionFields()
];

export function createAiWorkflowRuntime(): SampleRuntime {
  const bank = createBank();
  const stack = createAssistantStack(bank);

  const runtime: SampleRuntime = {
    turns: [],
    respond: async () => undefined,
    options: {
      fields: optionFields(),
      apply: (v) =>
        stack.apply({
          temperature: Number(v.temperature),
          maxOutputTokens: Number(v.maxOutputTokens)
        })
    },
    mountDemo(host) {
      let stopRun = (): void => undefined;
      const base = createSummary({
        stop: () => stopRun(),
        review: () => chatHost.querySelector<HTMLElement>('.bk-review input, .bk-review__actions button')?.focus()
      });
      const diagnostics = createDiagnosticsPanel(stack.spans, stack.auditSink);
      const timeline = createRunTracePanel();
      // One hook for the assistant: the summary and the run timeline both read the same event stream.
      const summary: Summary = {
        ...base,
        begin: () => {
          base.begin();
          timeline.begin();
        },
        event: (e) => {
          base.event(e);
          timeline.event(e);
          diagnostics.event(e);
        },
        finish: (status, answered) => {
          base.finish(status, answered);
          timeline.finish(status);
        },
        reset: () => {
          base.reset();
          timeline.reset();
          diagnostics.clear();
        },
        destroy: () => {
          base.destroy();
          timeline.destroy();
        }
      };

      const app = createBankingApp(bank, 'ai-workflow');
      runtime.appTab = { label: 'App', element: app.element };
      runtime.demoLabel = 'Assistant';
      runtime.onAppRoute = (sub) => app.show(sub);

      const layout = h('div', 'wf');
      const main = h('div', 'wf-main');
      const aside = h('aside', 'wf-aside');

      // The conversation starts with the example prompts as suggestions; New starts a clean conversation.
      const strip = h('div', 'wf-example');
      const fresh = h('button', 'e-btn e-flat wf-example__new', null, { type: 'button' });
      fresh.append(h('span', 'e-icons e-refresh', null, { 'aria-hidden': 'true' }), h('span', '', 'New'));
      strip.append(fresh);

      const chatHost = h('section', 'wf-chat', null, { 'aria-label': 'AI assistant' });
      main.append(strip, chatHost);
      aside.append(summary.element);
      const details = h('section', 'wf-diag', null, { 'aria-label': 'Diagnostics' });
      details.append(h('h2', 'wf-summary__title', 'Diagnostics'), diagnostics.element);
      aside.append(details);
      layout.append(main, aside);
      host.append(layout);
      runtime.extraTab = { label: 'Run timeline', element: timeline.element };

      const assistant = mountAssistant(chatHost, stack, {
        summary,
        onInsights: (i) => diagnostics.add(i),
        openSettings: () => void openAiSettings()
      });

      stopRun = () => assistant.stop();
      fresh.addEventListener('click', () => assistant.reset());
      // A new provider (or Disconnect) changes the model behind the runners: stop the current run, then rebuild them.
      const unsubscribe = onConnectionChange(() => {
        assistant.stop();
        stack.rebuild();
      });

      return () => {
        unsubscribe();
        assistant.destroy();
        summary.destroy();
        app.destroy();
        diagnostics.destroy();
        layout.remove();
        timeline.element.remove();
      };
    }
  };
  return runtime;
}
