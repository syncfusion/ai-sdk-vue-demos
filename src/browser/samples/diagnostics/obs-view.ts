import type { AIAssistView, AIAssistViewModel, PromptRequestEventArgs } from '@syncfusion/ej2-interactive-chat';

import type { ChatView } from '../../chat/chat-view';
import { createChatView } from '../../chat/chat-view';
import type { SampleRuntime } from '../../chat/replies';
import type { OptionField } from '../../components/options';
import { modelOptionFields } from '../../components/options';
import { createPromptChips } from '../../components/prompt-chips';
import { createRunActions } from '../../components/run-actions';
import type { RequestOptions } from '../../sdk/model-mode';
import { getConnection, getModelOptions, onConnectionChange } from '../../sdk/model-mode';
import { h } from '../ai-workflow/ui/dom';
import { EVAL_CASES, caseFor } from './obs-cases';
import type { EvalOptions } from './obs-eval';
import { DEFAULT_THRESHOLD, buildTests, runSuite } from './obs-eval';
import {
  accordion,
  card,
  createDiagnosticsSection,
  createTracePanel,
  renderEvaluation,
  renderRunMetrics,
  setAccordionOpen
} from './obs-panels';
import type { ObsRun } from './obs-run';
import { createObsRunner, createRunStore } from './obs-run';

/**
 * Observability and evaluation. One run produces one `ObsRun`; every panel (response metrics, evaluation outcome, execution
 * tracing, diagnostics) draws the selected run, so selecting a run in the list updates them all.
 */
const EVAL_PAUSE_MS = 250;

const optionFields = (): OptionField[] => [
  ...modelOptionFields()
];

export function createObservabilityRuntime(): SampleRuntime {
  const requestOptions: RequestOptions = { ...getModelOptions() };
  const runner = createObsRunner(() => requestOptions);
  const store = createRunStore();
  const evalOptions: EvalOptions = { threshold: DEFAULT_THRESHOLD };
  const runtime: SampleRuntime = {
    turns: [],
    respond: async () => undefined,
    options: {
      fields: optionFields(),
      apply: (v) => {
        requestOptions.temperature = Number(v.temperature);
        requestOptions.maxOutputTokens = Number(v.maxOutputTokens);
      }
    },
    mountDemo(host) {
      let current: ObsRun | undefined;
      let selectedId: string | undefined;
      let phase: 'idle' | 'evaluating' = 'idle';
      let busy = false;
      let selectedPrompt = EVAL_CASES[0].prompt;
      let chat: ChatView | undefined;
      let view: AIAssistView | undefined;

      const layout = h('div', 'obs');
      const left = h('div', 'obs-col');
      const right = h('div', 'obs-col');

      // Prompt card: predefined chips only. A chip starts the run; there is no free-text prompt.
      const prompt = card('Select a request', 'obs-prompt');
      const chips = createPromptChips({
        label: 'Example prompts',
        chips: EVAL_CASES.map((c) => ({ id: c.id, label: c.label, prompt: c.prompt })),
        className: 'obs-chips',
        onSelect: (chip) => start(chip.prompt)
      });
      const config = h('dl', 'obs-ids obs-config');
      const { element: actions, stop: stopBtn, again: againBtn, clear: clearBtn } = createRunActions('obs-act');
      prompt.head.append(actions);
      prompt.body.append(chips.element);

      // The response sits in the same card as the prompt, under a divider.
      const response = h('section', 'obs-response', null, { 'aria-label': 'AI response' });
      const live = h('p', 'obs-live', '', { role: 'status', 'aria-live': 'polite' });
      const stream = h('p', 'obs-stream');
      const chatHost = h('div', 'obs-chat');
      const metrics = h('div', 'obs-metrics-host');
      response.append(stream, chatHost, live);
      prompt.body.append(response);

      const evaluation = card(
        'Evaluation outcome',
        'obs-evaluation',
        'Evaluation tests run against the answer and the run record.'
      );
      const metricsSection = accordion('Response metrics', metrics, true);
      const evaluationSection = accordion('Evaluation outcome', evaluation.root, true);
      const configSection = accordion('Configuration', config, true);
      const trace = createTracePanel();
      const diagnostics = createDiagnosticsSection((id) => {
        selectedId = id;
        renderAll();
      });

      const traceSection = accordion('Execution tracing', trace.element, true);
      const diagSection = accordion('Diagnostics and cost', diagnostics.element, true);
      const sections = [metricsSection, evaluationSection, traceSection, configSection, diagSection];
      left.append(prompt.root);
      right.append(...sections);
      layout.append(h('div', 'obs-grid'));
      layout.querySelector('.obs-grid')!.append(left, right);
      host.append(layout);

      const announce = (text: string): void => {
        live.textContent = text;
      };
      const shown = (): ObsRun | undefined =>
        (current && current.id === selectedId ? current : store.get(selectedId)) ?? current ?? store.runs[0];

      function renderConfig(): void {
        const conn = getConnection();
        const tests = buildTests(caseFor(selectedPrompt), evalOptions);
        config.replaceChildren();
        for (const [k, v] of [
          [
            'Provider and model',
            conn.connected ? `${conn.provider ?? 'Provider'} \u00b7 ${conn.model ?? 'model'}` : 'Not connected'
          ],
          ['Fallback', 'Not configured in this sample'],
          ['Guardrails', 'None in this sample'],
          ['Tools', 'get_service_status'],
          ['Evaluators', `${tests.length} tests, pass at ${evalOptions.threshold.toFixed(2)}`],
          ['Streaming', 'On']
        ])
          config.append(h('dt', '', k), h('dd', '', v));
      }

      function sync(): void {
        chips.select(busy ? EVAL_CASES.find((c) => c.prompt === selectedPrompt)?.id : undefined);
        stopBtn.hidden = !busy;
        againBtn.hidden = busy || !current;
        clearBtn.hidden = busy || !current;
        renderConfig();
      }

      function renderAll(): void {
        const run = shown();
        metrics.replaceChildren(renderRunMetrics(run));
        evaluation.body.replaceChildren(renderEvaluation(run, evalOptions, phase, { rerun: rerun }));
        trace.show(run);
        diagnostics.render(store.runs, run?.id);
        stream.textContent = run
          ? run.status === 'running'
            ? 'Streaming\u2026'
            : run.status === 'completed'
              ? 'Stream complete'
              : run.status === 'stopped'
                ? 'Stopped'
                : 'Failed'
          : '';
        stream.hidden = !run;
      }

      function evaluate(run: ObsRun): void {
        if (!run.record) return;
        run.eval = runSuite(
          run.case,
          {
            record: run.record,
            answer: run.answer,
            durationMs: run.durationMs ?? 0,
            tokens: run.inputTokens === undefined ? undefined : (run.inputTokens ?? 0) + (run.outputTokens ?? 0),
            costUsd: run.costUsd
          },
          evalOptions
        );
      }

      function rerun(): void {
        const run = shown();
        if (!run?.record) return;
        evaluate(run);
        // The same answer scores the same, so each re-run is numbered and timed to show that it ran.
        run.reruns = (run.reruns ?? 0) + 1;
        run.rerunNote = `Re-run #${run.reruns} at ${new Date().toLocaleTimeString()}.`;
        renderAll();
        announce(`${run.rerunNote} Evaluation ${run.eval!.status}, score ${run.eval!.overall.toFixed(2)}. ${run.eval!.summary}`);
      }

      async function respond(args: PromptRequestEventArgs): Promise<void> {
        busy = true;
        phase = 'idle';
        sync();
        announce('Streaming\u2026');
        const run = await runner.execute(args, {
          onStart: (r) => {
            current = r;
            selectedId = r.id;
            renderAll();
          },
          onText: () => undefined
        });
        if (run) {
          current = run;
          selectedId = run.id;
          if (run.status === 'completed') {
            phase = 'evaluating';
            renderAll();
            announce('Stream complete. Evaluating\u2026');
            await new Promise((r) => setTimeout(r, EVAL_PAUSE_MS));
            evaluate(run);
            phase = 'idle';
          }
          store.add(run);
          announce(
            run.eval
              ? `Stream complete. Evaluation ${run.eval.status}, score ${run.eval.overall.toFixed(2)}. ${run.eval.summary}`
              : run.status === 'stopped'
                ? 'Run stopped. Evaluation not run.'
                : 'The run failed. Evaluation not run.'
          );
        }
        busy = false;
        sync();
        renderAll();
        if (run) for (const section of sections) setAccordionOpen(section, true);
      }

      const componentOptions = {
        bannerTemplate: '<span class="obs-no-banner"></span>',
        showResponseMetrics: false,
        showDisclaimer: false,
        enableAttachments: false,
        speechToTextSettings: { enable: false },
        conversationStorage: 'Memory',
        allowConversationBranching: false
      } as unknown as AIAssistViewModel;
      chat = createChatView(chatHost, {
        turns: [],
        placeholder: '',
        componentOptions,
        respond,
        onStop: () => runner.stop(),
        onMount: (m) => {
          view = m;
        }
      });

      function start(text: string): void {
        if (busy || !view || view.isDestroyed) return;
        selectedPrompt = text;
        // One response per run: start a clean conversation so the model only sees this prompt.
        if (view.prompts?.length) view.createConversation();
        view.executePrompt(text);
      }
      stopBtn.addEventListener('click', () => runner.stop());
      againBtn.addEventListener('click', () => start(selectedPrompt));
      clearBtn.addEventListener('click', () => {
        if (busy) return;
        store.clear();
        current = undefined;
        selectedId = undefined;
        if (view && !view.isDestroyed && view.prompts?.length) view.createConversation();
        sync();
        renderAll();
        announce('Runs cleared.');
      });

      // A new provider (or Disconnect) changes the model behind the runner: stop the run, then rebuild it.
      const unsubscribe = onConnectionChange(() => {
        runner.stop();
        runner.rebuild();
        sync();
      });
      sync();
      renderAll();

      return () => {
        unsubscribe();
        chips.destroy();
        runner.stop();
        chat?.destroy();
        layout.remove();
      };
    }
  };
  return runtime;
}
