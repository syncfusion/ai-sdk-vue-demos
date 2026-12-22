import type { ResponseDetails, ResponseWriter } from '@syncfusion/ej2-interactive-chat';

import type { RunRecord, RunSpan } from '@syncfusion/ai-contract';
import type { RunUpdate } from '@syncfusion/ai-core';

import { takeModelError } from './model-mode';

/** Real values only: tokens come from the run's model spans, timing from the stream. */
export function detailsFrom(
  record: RunRecord,
  startedMs: number,
  firstTextMs: number | null,
  suggestions?: string[]
): ResponseDetails {
  const models = record.spans.filter(
    (s) => s.kind === 'model' && s.attributes?.['sf.ai.purpose'] !== 'follow_up_suggestions'
  );
  const input = models.reduce((n, s) => n + (s.tokenCounts?.input ?? 0), 0);
  const output = models.reduce((n, s) => n + (s.tokenCounts?.output ?? 0), 0);
  const durationMs = Math.round(performance.now() - startedMs);
  const ttftMs = firstTextMs === null ? 0 : Math.round(firstTextMs - startedMs);
  return {
    usage: { inputTokens: input, cachedInputTokens: 0, outputTokens: output, reasoningTokens: 0 },
    timing: { durationMs, ttftMs, streamMs: Math.max(0, durationMs - ttftMs) },
    ...(suggestions
      ? suggestions.length
        ? { suggestions }
        : {}
      : record.suggestions?.length
        ? { suggestions: record.suggestions }
        : {}),
    status: 'complete'
  };
}

/** A readable message: the failure reason and the provider's error are classified, never shown as raw text. */
export function describeFailure(record: RunRecord): string {
  const reason: string = record.failureReason ?? 'error';
  const detail = takeModelError();
  if (reason === 'tool_round_limit')
    return '\u26a0 Maximum tool steps reached. The run was stopped before it could call another tool.';
  return `\u26a0 ${errorCategory(`${reason} ${detail}`)}`;
}

/**
 * One error vocabulary for every provider: the raw message is classified into a fixed, friendly sentence and is
 * never shown (no provider payloads, credentials or stack traces reach the conversation).
 */
export function errorCategory(raw: string): string {
  // The demo's own limit messages are meant to be read, so they pass through.
  const limit = raw.match(/You have reached your token limit\..*?IST\.|The demo has reached [^.]*capacity[^.]*\. Please try again [^.]*\./);
  if (limit) return limit[0];
  if (/timeout|timed out/i.test(raw)) return 'That took too long. Please try again.';
  if (/\b429\b|rate.?limit|too many requests|quota|throttl/i.test(raw))
    return 'Provider temporarily throttled the request.';
  if (/\b40[13]\b|unauthori[sz]ed|forbidden|api key|credential|authenticat/i.test(raw)) return 'Authentication failed.';
  if (/\b400\b|invalid|bad request|schema/i.test(raw))
    return 'The request was not accepted. Change the prompt and try again.';
  if (/network|fetch|ECONN|ENOTFOUND|\b50[0-9]\b|overloaded|unavailable/i.test(raw))
    return 'Provider currently unavailable.';
  return 'The request failed. Please try again.';
}

/** Normalizes a thrown value for `failResponse`. The raw message is only used to pick the category. */
export function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return `\u26a0 ${errorCategory(raw)}`;
}

/** An approval the runner is waiting for. */
export interface PendingApproval {
  runId: string;
  toolCallId: string;
  toolName: string;
  input: unknown;
  toolReversibility?: string;
}

export interface ApprovalOutcome {
  approved: boolean;
  denialReason?: string;
  editedInput?: unknown;
}

/** Continues a paused run: the SDK's `resumeStreaming`, bound by the caller to the approver identity. */
export type ResumeRun = (
  runId: string,
  toolCallId: string,
  approved: boolean,
  extra: { denialReason?: string; editedInput?: unknown }
) => AsyncIterable<RunUpdate>;

/** What a sample may add to the shared event mapping. */
export interface BridgeHooks {
  /** Tool server name shown on tool cards. */
  server?: string;
  /** Replaces the model's generic follow-ups with ones that fit the tool result. Return [] for none. */
  suggest?: (answer: string) => string[];
  /** Appends a `Tool calls executed: N` line to the answer when tools ran. */
  showToolSummary?: boolean;
  onEvent?: (update: RunUpdate, writer: ResponseWriter) => void;
  onSpan?: (span: RunSpan, writer: ResponseWriter) => void;
  onComplete?: (record: RunRecord, writer: ResponseWriter) => void;
  /** Runs while the response is still open, just before it completes or fails: the place for a summary card. */
  beforeFinish?: (record: RunRecord, writer: ResponseWriter, outcome: 'completed' | 'failed') => void;
  /** Called when the run fails. Return true when the host took over (the response stays open and no error is written). */
  onFailed?: (record: RunRecord, writer: ResponseWriter) => Promise<boolean>;
  /** Decides a paused approval. Without it the call is denied: nothing runs unattended. */
  decide?: (pending: PendingApproval, writer: ResponseWriter) => Promise<ApprovalOutcome>;
}

/** Maps the SDK event stream onto the AI Assist View response writer. */
export async function pipeRun(
  writer: ResponseWriter,
  updates: AsyncIterable<RunUpdate>,
  resume?: ResumeRun,
  hooks: BridgeHooks = {}
): Promise<RunRecord | undefined> {
  const started = performance.now();
  const server = hooks.server ?? 'tools';
  let firstText: number | null = null;
  let answer = '';
  let toolCalls = 0;
  let record: RunRecord | undefined;
  const pending: PendingApproval[] = [];
  const cards = new Set<string>();
  const callStart = new Map<string, number>();
  /** A tool's JSON text as readable data (not an escaped string); other text stays as it is. */
  const readable = (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  const ensureCard = (id: string, tool: string, args: unknown): void => {
    if (cards.has(id)) return;
    cards.add(id);
    toolCalls += 1;
    callStart.set(id, Date.now());
    void writer.addToolCall({ toolCallId: id, server, tool, args }, false);
  };

  const consume = async (stream: AsyncIterable<RunUpdate>): Promise<void> => {
    for await (const update of stream) {
      hooks.onEvent?.(update, writer);
      switch (update.eventKind) {
        case 'text.delta':
          if (typeof update.payload.text === 'string' && update.payload.text) {
            firstText ??= performance.now();
            answer += update.payload.text;
            writer.appendResponseText(update.payload.text);
          }
          break;
        case 'tool.call':
          ensureCard(String(update.payload.toolCallId), String(update.payload.toolName), update.payload.input);
          break;
        case 'tool.result': {
          const payload = update.payload;
          const id = String(payload.toolCallId);
          ensureCard(id, String(payload.toolName), undefined);
          const text = typeof payload.text === 'string' ? payload.text : '';
          const durationMs = Date.now() - (callStart.get(id) ?? Date.now());
          if (payload.failed) {
            const denied = /not authorized/i.test(text);
            const body = readable(text) as { error?: { message?: string } } | string;
            writer.updateToolCall(id, {
              status: denied ? 'denied' : 'error',
              error: (typeof body === 'object' && body?.error?.message) || text,
              durationMs
            });
          } else {
            writer.updateToolCall(id, { status: 'complete', result: readable(text), durationMs });
          }
          break;
        }
        case 'approval.requested': {
          const payload = update.payload;
          pending.push({
            runId: update.runId,
            toolCallId: String(payload.toolCallId),
            toolName: String(payload.toolName),
            input: payload.input,
            ...(typeof payload.toolReversibility === 'string' ? { toolReversibility: payload.toolReversibility } : {})
          });
          break;
        }
        case 'span.recorded':
          hooks.onSpan?.(update.payload.span as RunSpan, writer);
          break;
        case 'run.completed':
          record = update.payload.record as RunRecord;
          if (hooks.showToolSummary && toolCalls > 0)
            writer.appendResponseText(`\n\n*Tool calls executed: ${toolCalls}*`);
          hooks.beforeFinish?.(record, writer, 'completed');
          writer.completeResponse(detailsFrom(record, started, firstText, hooks.suggest?.(answer)));
          hooks.onComplete?.(record, writer);
          break;
        case 'run.failed':
          record = update.payload.record as RunRecord;
          if (!(await hooks.onFailed?.(record, writer))) {
            hooks.beforeFinish?.(record, writer, 'failed');
            writer.failResponse(describeFailure(record));
          }
          hooks.onComplete?.(record, writer);
          break;
        case 'run.cancelled':
          record = update.payload.record as RunRecord;
          break;
        default:
          break;
      }
    }
  };

  try {
    await consume(updates);
    // A paused run waits for a person. Each decision resumes the run; the last one yields the rest of the answer.
    while (pending.length && resume) {
      const next = pending.shift() as PendingApproval;
      ensureCard(next.toolCallId, next.toolName, next.input);
      const outcome = hooks.decide
        ? await hooks.decide(next, writer)
        : { approved: false, denialReason: 'No approver is available.' };
      if (!outcome.approved)
        writer.updateToolCall(next.toolCallId, { status: 'denied', error: 'Tool execution blocked.' });
      await consume(
        resume(next.runId, next.toolCallId, outcome.approved, {
          ...(outcome.denialReason ? { denialReason: outcome.denialReason } : {}),
          ...(outcome.editedInput !== undefined ? { editedInput: outcome.editedInput } : {})
        })
      );
    }
  } catch (error) {
    writer.failResponse(describeError(error));
  }
  return record;
}
