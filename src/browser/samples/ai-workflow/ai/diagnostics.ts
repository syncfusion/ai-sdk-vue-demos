import type { RunRecord } from '@syncfusion/ai-contract';

import { estimateCostUsd, priced, tokenCounts, runCostUsd } from '../../../sdk/cost';
import type { AgentId, RouterDecision } from './agents';

/**
 * What each run did, without private data. Spans keep only allowed attributes (ids, agent, tool names,
 * durations, tokens, finish reason, guardrail rule ids, refusal reason); message text, arguments, results, balances
 * and names never reach them.
 */

export { estimateCostUsd, runCostUsd, tokenCounts } from '../../../sdk/cost';

export interface SpanRecord {
  name: string;
  attributes: Record<string, string | number | boolean>;
  startedAt: number;
  durationMs?: number;
  status?: string;
}

const ALLOWED =
  /^(gen_ai\.(operation\.name|system|request\.model|response\.model|response\.finish_reasons|usage\.(input|output)_tokens|tool\.name)|sf\.ai\.(run\.id|runner\.(id|kind)|feature|tool\.name|purpose|attempt.*|cost.*|guardrail\..*rule.*|finish.*|status|duration.*|tokens.*)|banking\.(router\.(intents|in_scope|confidence|reply|latency_ms|input_tokens|output_tokens|cost_usd)|agent|refusal\.reason)|error\.type)$/;

/** Keeps the last `max` spans, with only allowed attributes. Wired as the runners' OpenTelemetry-shaped tracer. */
export function createSpanLog(max = 200) {
  const spans: SpanRecord[] = [];
  const keep = (span: SpanRecord): void => {
    spans.push(span);
    if (spans.length > max) spans.shift();
  };
  const filter = (attrs: Record<string, string | number | boolean> = {}): Record<string, string | number | boolean> =>
    Object.fromEntries(Object.entries(attrs).filter(([k]) => ALLOWED.test(k)));
  return {
    spans,
    tracer: {
      startSpan(name: string, options?: { attributes?: Record<string, string | number | boolean> }) {
        const record: SpanRecord = { name, attributes: filter(options?.attributes), startedAt: performance.now() };
        keep(record);
        return {
          setAttribute(key: string, value: string | number | boolean): void {
            if (ALLOWED.test(key)) record.attributes[key] = value;
          },
          setStatus(status: { code: number }): void {
            record.status = status.code === 2 ? 'error' : 'ok';
          },
          end(): void {
            record.durationMs = Math.round(performance.now() - record.startedAt);
          }
        };
      }
    },
    /** The router's own span, recorded by the app with decision metadata only. */
    recordRouter(decision: RouterDecision | null, latencyMs: number, record?: RunRecord, modelName = ''): void {
      const tokens = tokenCounts(record);
      const cost = estimateCostUsd(modelName, tokens.input, tokens.output);
      keep({
        name: 'banking.router',
        startedAt: performance.now() - latencyMs,
        durationMs: Math.round(latencyMs),
        status: decision ? 'ok' : 'error',
        attributes: {
          'banking.router.intents': decision?.intents.join(',') ?? '',
          'banking.router.in_scope': decision?.inScope ?? false,
          'banking.router.confidence': decision?.confidence ?? 0,
          'banking.router.reply': decision?.reply ?? 'failed',
          'banking.router.latency_ms': Math.round(latencyMs),
          ...(tokens.input !== undefined
            ? { 'banking.router.input_tokens': tokens.input, 'banking.router.output_tokens': tokens.output ?? 0 }
            : {}),
          ...(cost !== null ? { 'banking.router.cost_usd': cost } : {})
        }
      });
    },
    clear(): void {
      spans.length = 0;
    }
  };
}
export type SpanLog = ReturnType<typeof createSpanLog>;

export interface RunInsights {
  runId: string;
  agent?: AgentId;
  toolNames: string[];
  dateRange?: string;
  durationMs: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Estimated USD for this run's model calls; null when the model has no price. */
  costUsd: number | null;
  modelDescription: string;
  usedApproval: boolean;
  status: string;
  guardrailFindings: string[];
  prompt?: string;
  at: Date;
  /** One entry per model call in the run, in order: provider, model id, time and tokens. No message text. */
  modelCalls: ModelCall[];
  toolCalls: ToolCallInfo[];
  contract: ContractFacts;
}

/** One tool call of a run. The model asked for it, the SDK runner ran it; `approval` says the SDK paused it for the customer first. */
export interface ToolCallInfo {
  name: string;
  state: string;
  durationMs?: number;
  approval?: 'approved' | 'denied';
}
/** Facts from the SDK's RunRecord contract (ai-contract): identity, scope and what the runner recorded. No message text. */
export interface ContractFacts {
  schemaVersion: number;
  runnerId: string;
  runnerKind?: string;
  scope?: string;
  tenantId?: string;
  threadId?: string;
  spanKinds: Record<string, number>;
  failureReason?: string;
  contextTokens?: number;
  trimmedTokens?: number;
  maskedCount?: number;
}

export interface ModelCall {
  provider?: string;
  modelId?: string;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
}

const plainDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Built from the run record plus router data. Holds tool names and a date range, never data. */
export function buildInsights(
  record: RunRecord,
  agent: AgentId | undefined,
  durationMs: number,
  modelDescription: string,
  toolInputs: unknown[] = [],
  modelName = '',
  spanLog: SpanRecord[] = []
): RunInsights {
  const tools = record.spans.filter((s) => s.kind === 'tool' && s.toolName).map((s) => String(s.toolName));
  // Only the date range is kept from the tool inputs, read from the tool.call events (the record leaves inputs out).
  let dateRange: string | undefined;
  for (const input of toolInputs as { fromDate?: unknown; toDate?: unknown }[]) {
    if (typeof input?.fromDate === 'string' && typeof input.toDate === 'string')
      dateRange = `${plainDate(input.fromDate)} to ${plainDate(input.toDate)}`;
  }
  const fromRecord: ModelCall[] = record.spans
    .filter((s) => s.kind === 'model')
    .map((s) => ({
      provider: s.provider,
      modelId: priced(s.modelId) ? s.modelId : modelName || s.modelId,
      durationMs: s.durationMs,
      inputTokens: s.tokenCounts?.input,
      outputTokens: s.tokenCounts?.output
    }));
  // A run that paused for an approval records only the part after the pause. The tracer saw every model call of the run, so it fills the gap.
  const traced: ModelCall[] = spanLog
    .filter((s) => s.name.startsWith('chat') && s.attributes['sf.ai.run.id'] === record.id)
    .map((s) => ({
      modelId: String(s.attributes['gen_ai.response.model'] ?? s.attributes['gen_ai.request.model'] ?? modelName),
      durationMs: s.durationMs,
      inputTokens: s.attributes['gen_ai.usage.input_tokens'] as number | undefined,
      outputTokens: s.attributes['gen_ai.usage.output_tokens'] as number | undefined
    }));
  const modelCalls =
    traced.length > fromRecord.length
      ? traced.map((c) => ({ ...c, modelId: priced(c.modelId) ? c.modelId : modelName || c.modelId }))
      : fromRecord;
  const sum = (key: 'inputTokens' | 'outputTokens'): number | undefined =>
    modelCalls.some((c) => c[key] !== undefined) ? modelCalls.reduce((n, c) => n + (c[key] ?? 0), 0) : undefined;
  const tokens = { input: sum('inputTokens'), output: sum('outputTokens') };
  const toolCalls: ToolCallInfo[] = record.spans
    .filter((s) => s.kind === 'tool' && s.toolName)
    .map((s) => ({
      name: String(s.toolName),
      state: String(s.state),
      durationMs: s.durationMs,
      approval: (record.approvals ?? []).find((a) => a.toolName === s.toolName)?.result
    }));
  // A tool the customer declined never ran, so it has no tool span; the approval record still shows the call.
  for (const a of record.approvals ?? []) {
    if (!toolCalls.some((t) => t.name === a.toolName))
      toolCalls.push({ name: a.toolName, state: a.result === 'denied' ? 'not run' : 'approved', approval: a.result });
  }
  const spanKinds: Record<string, number> = {};
  for (const s of record.spans) spanKinds[s.kind] = (spanKinds[s.kind] ?? 0) + 1;
  const ctx = record.contextReport as
    { includedTokens?: number; trimmedTokens?: number; maskedCount?: number } | undefined;
  const contract: ContractFacts = {
    schemaVersion: record.schemaVersion,
    runnerId: record.runner.id,
    runnerKind: record.runner.kind,
    scope: record.scope,
    tenantId: record.tenantId,
    threadId: record.threadId,
    spanKinds,
    failureReason: record.failureReason,
    contextTokens: ctx?.includedTokens,
    trimmedTokens: ctx?.trimmedTokens,
    maskedCount: ctx?.maskedCount
  };
  return {
    runId: record.id,
    agent,
    toolNames: [...new Set(tools)],
    dateRange,
    durationMs,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    costUsd: runCostUsd(modelCalls, modelName),
    modelDescription,
    usedApproval: (record.approvals?.length ?? 0) > 0,
    status: record.status,
    guardrailFindings: record.spans.flatMap((s) =>
      Object.entries(s.attributes ?? {})
        .filter(([k]) => k.includes('guardrail') && k.includes('rule'))
        .map(([, v]) => String(v))
    ),
    at: new Date(),
    modelCalls,
    toolCalls,
    contract
  };
}
