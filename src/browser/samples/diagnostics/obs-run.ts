import type { PromptRequestEventArgs } from '@syncfusion/ej2-interactive-chat';

import type { RunRecord } from '@syncfusion/ai-contract';
import type { RunUpdate } from '@syncfusion/ai-core';
import { tool } from '@syncfusion/ai-contract';
import { SfRunner } from '@syncfusion/ai-core';

import { endRun, startRun, stopRun } from '../../sdk/abort';
import { pipeRun } from '../../sdk/bridge';
import { runCostUsd, tokenCounts } from '../../sdk/cost';
import { toRunInput } from '../../sdk/history';
import type { RequestOptions } from '../../sdk/model-mode';
import { getConnection, liveProviderId, sessionModel, withOptions } from '../../sdk/model-mode';
import type { DiagRun } from './diagnostics';
import { fromRecord } from './diagnostics';
import type { EvalCase } from './obs-cases';
import { STATUS_TOOL, caseFor } from './obs-cases';
import type { EvalReport } from './obs-eval';

export const MAX_RUNS = 20;

/** A step the sample itself saw in the AI Assist View, in milliseconds from the prompt. */
export interface AssistStage {
  name: string;
  api: string;
  startMs: number;
  durationMs: number;
  details: Record<string, string>;
}

export type ObsStatus = 'running' | 'completed' | 'failed' | 'stopped';

/** Everything the panels show for one run. Memory only. */
export interface ObsRun {
  reruns?: number;
  rerunNote?: string;
  id: string;
  traceId: string;
  prompt: string;
  answer: string;
  at: Date;
  status: ObsStatus;
  case: EvalCase;
  record?: RunRecord;
  diag?: DiagRun;
  durationMs?: number;
  ttftMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  costUsd: number | null;
  assistStages: AssistStage[];
  eval?: EvalReport;
}

/** The last `MAX_RUNS` runs, newest first. */
export function createRunStore(max = MAX_RUNS) {
  const runs: ObsRun[] = [];
  return {
    runs,
    add(run: ObsRun): void {
      runs.unshift(run);
      if (runs.length > max) runs.length = max;
    },
    get(id: string | undefined): ObsRun | undefined {
      return runs.find((r) => r.id === id);
    },
    clear(): void {
      runs.length = 0;
    }
  };
}

const INSTRUCTIONS =
  'You are a concise engineering assistant. Answer in Markdown. Use the get_service_status tool when asked about a service status.';

export interface ObsRunHooks {
  /** The run started (before the first token). */
  onStart?: (run: ObsRun) => void;
  /** Text streamed in. */
  onText?: (run: ObsRun) => void;
  /** The run ended. */
  onEnd?: (run: ObsRun) => void;
}

/** `requestOptions` supplies the temperature and token limit of each model call; they come from the sample's Settings tab. */
export function createObsRunner(requestOptions: () => RequestOptions = () => ({})) {
  const runners = new Map<string, SfRunner>();
  let counter = 0;
  const providerId = (): string => liveProviderId();
  const runnerFor = (id: string): SfRunner => {
    let r = runners.get(id);
    if (!r) {
      r = new SfRunner({
        provider: withOptions(sessionModel(), requestOptions),
        instructions: INSTRUCTIONS,
        isSpanTimingEnabled: true,
        tools: [
          tool({
            name: STATUS_TOOL,
            description: 'Report the status of a named service.',
            inputSchema: { type: 'object', properties: { service: { type: 'string' } }, required: ['service'] },
            execute: (args) => JSON.stringify({ service: String(args.service ?? 'unknown'), status: 'healthy' })
          })
        ]
      });
      runners.set(id, r);
    }
    return r;
  };
  let active: string | undefined;

  return {
    /** Sends the prompt through `SfRunner` and the shared bridge; resolves with the finished run (without evaluation). */
    async execute(args: PromptRequestEventArgs, hooks: ObsRunHooks = {}): Promise<ObsRun | undefined> {
      const writer = args.responseWriter;
      if (!writer) return undefined;
      const prompt = args.prompt ?? '';
      const t0 = performance.now();
      const run: ObsRun = {
        id: `run-${(counter += 1)}`,
        traceId: '',
        prompt,
        answer: '',
        at: new Date(),
        status: 'running',
        case: caseFor(prompt),
        costUsd: null,
        assistStages: [
          {
            name: 'Prompt submitted',
            api: 'AIAssistView',
            startMs: 0,
            durationMs: 0,
            details: { 'Prompt characters': String(prompt.length) }
          },
          {
            name: 'promptRequest event',
            api: 'promptRequest',
            startMs: 0,
            durationMs: 0,
            details: { Handler: 'sample respond()' }
          }
        ]
      };
      active = args.messageId;
      const signal = startRun(args.messageId);
      hooks.onStart?.(run);
      let first: number | null = null;
      let record: RunRecord | undefined;
      try {
        record = await pipeRun(
          writer,
          runnerFor(providerId()).runStreaming(toRunInput(args), { abortSignal: signal }),
          undefined,
          {
            onEvent: (u: RunUpdate) => {
              if (u.eventKind === 'text.delta' && typeof u.payload.text === 'string') {
                first ??= performance.now();
                run.answer += u.payload.text;
                hooks.onText?.(run);
              }
            }
          }
        );
      } finally {
        endRun(args.messageId);
        active = undefined;
      }
      const wall = Math.round(performance.now() - t0);
      if (first !== null) run.ttftMs = Math.round(first - t0);
      run.assistStages.push({
        name: 'Response rendered',
        api: 'ResponseWriter.completeResponse',
        startMs: wall,
        durationMs: 0,
        details: { 'Answer characters': String(run.answer.length) }
      });
      if (!record) {
        run.status = signal.aborted ? 'stopped' : 'failed';
        run.durationMs = wall;
        hooks.onEnd?.(run);
        return run;
      }
      run.record = record;
      run.traceId = record.id;
      run.diag = fromRecord(run.id, prompt, run.answer, record);
      run.durationMs = run.diag.durationMs ?? wall;
      run.status =
        record.status === 'cancelled' || signal.aborted
          ? 'stopped'
          : record.status === 'completed'
            ? 'completed'
            : 'failed';
      const counts = tokenCounts(record);
      run.inputTokens = counts.input;
      run.outputTokens = counts.output;
      const fallbackModel = getConnection().model ?? '';
      run.costUsd = runCostUsd(
        record.spans
          .filter((s) => s.kind === 'model')
          .map((s) => ({ inputTokens: s.tokenCounts?.input, outputTokens: s.tokenCounts?.output })),
        fallbackModel
      );
      hooks.onEnd?.(run);
      return run;
    },
    stop: (): void => stopRun(active),
    rebuild: (): void => {
      runners.clear();
    }
  };
}
