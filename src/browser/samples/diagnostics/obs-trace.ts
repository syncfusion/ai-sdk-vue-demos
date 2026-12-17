import type { AgentTraceSpanModel } from '@syncfusion/ej2-interactive-chat';

import type { RunSpan } from '@syncfusion/ai-contract';

import { estimateCostUsd } from '../../sdk/cost';
import type { ObsRun } from './obs-run';

/**
 * Turns one run into the stage list of the Execution tracing panel, and into spans for the AgentTrace waterfall.
 * Metadata only: names, times, counts, ids and tokens. Message text, tool arguments and tool results are never copied
 * into a stage.
 */
export type Layer = 'assist' | 'sdk' | 'provider';
export type Category = 'assist' | 'sdk' | 'tool' | 'llm' | 'warning' | 'error';
export type StageStatus = 'Passed' | 'Warning' | 'Failed' | 'Skipped';
export type Zoom = 'simple' | 'detailed' | 'full';

export interface TraceStage {
  id: number;
  name: string;
  api: string;
  layer: Layer;
  category: Category;
  status: StageStatus;
  durationMs?: number;
  tokens?: number;
  provider?: string;
  model?: string;
  costUsd?: number | null;
  /** Shown at the Simple zoom level. */
  simple: boolean;
  details: Record<string, string>;
}

export const LAYERS: Record<Layer, string> = { assist: 'AI Assist View', sdk: 'AI SDK', provider: 'Provider / LLM' };
export const CATEGORIES: { id: Category | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'assist', label: 'AI Assist View' },
  { id: 'sdk', label: 'SDK' },
  { id: 'tool', label: 'Tools' },
  { id: 'llm', label: 'LLM' },
  { id: 'warning', label: 'Warnings' },
  { id: 'error', label: 'Errors' }
];

/** What the evaluation stages need from a report. */
export interface EvalStageInput {
  status: 'passed' | 'failed';
  overall: number;
  threshold: number;
  durationMs: number;
  results: { label: string; passed: boolean; score: number; source: string; scorerId: string }[];
}

const ms = (n: number | undefined): string => (n === undefined ? 'Not reported' : `${Math.round(n)} ms`);

export function buildStages(
  run: Pick<ObsRun, 'assistStages' | 'record' | 'status' | 'eval' | 'durationMs'>,
  evaluation?: EvalStageInput
): TraceStage[] {
  const stages: TraceStage[] = [];
  let n = 0;
  const add = (s: Omit<TraceStage, 'id'>): void => {
    stages.push({ ...s, id: (n += 1) });
  };
  const record = run.record;
  const assist = (name: string): ObsRun['assistStages'][number] | undefined =>
    run.assistStages.find((a) => a.name === name);

  for (const name of ['Prompt submitted', 'promptRequest event']) {
    const a = assist(name);
    if (a)
      add({
        name,
        api: a.api,
        layer: 'assist',
        category: 'assist',
        status: 'Passed',
        durationMs: a.durationMs,
        simple: name === 'Prompt submitted',
        details: a.details
      });
  }

  const guards = record?.spans.filter((s) => s.kind === 'guardrail') ?? [];
  const findings = record?.guardrailFindings ?? [];
  if (guards.length || findings.length) {
    add({
      name: 'Guardrails',
      api: 'SfGuardrails',
      layer: 'sdk',
      category: findings.length ? 'warning' : 'sdk',
      status: findings.length ? 'Warning' : 'Passed',
      durationMs: guards[0]?.durationMs,
      simple: false,
      details: {
        Checks: String(guards.length),
        Findings: String(findings.length),
        ...(findings.length ? { Rules: findings.map((f) => `${f.ruleId} (${f.actionTaken})`).join(', ') } : {})
      }
    });
  } else {
    add({
      name: 'Guardrails',
      api: 'SfGuardrails',
      layer: 'sdk',
      category: 'sdk',
      status: 'Skipped',
      simple: false,
      details: { Reason: 'No guardrails are configured in this sample' }
    });
  }

  const router = record?.spans.find((s) => s.kind === 'router');
  const hops = Number(router?.attributes?.['sf.ai.router.fallback_hops'] ?? 0);
  if (hops > 0) {
    add({
      name: 'Fallback decision',
      api: 'RouteInProcessEngine',
      layer: 'sdk',
      category: 'warning',
      status: 'Warning',
      durationMs: router?.durationMs,
      simple: true,
      details: { Hops: String(hops), Reason: String(router?.attributes?.['sf.ai.router.hop.0.error'] ?? 'error') }
    });
  } else {
    add({
      name: 'Fallback decision',
      api: 'RouteInProcessEngine',
      layer: 'sdk',
      category: 'sdk',
      status: 'Skipped',
      simple: false,
      details: { Reason: 'The first model answered, so no fallback was needed' }
    });
  }

  const models =
    record?.spans.filter((s) => s.kind === 'model' && s.attributes?.['sf.ai.purpose'] !== 'follow_up_suggestions') ??
    [];
  const toolsAfter = (span: RunSpan): boolean =>
    (record?.spans ?? []).some((s) => s.kind === 'tool' && s.startOffset < span.startOffset);
  models.forEach((s, i) => {
    const tokens = s.tokenCounts ? (s.tokenCounts.input ?? 0) + (s.tokenCounts.output ?? 0) : undefined;
    const failed = s.state === 'error';
    add({
      name: models.length > 1 ? `Model call ${i + 1}${toolsAfter(s) ? ' (after tool)' : ''}` : 'Model call',
      api: 'SfRunner.runStreaming',
      layer: 'provider',
      category: failed ? 'error' : 'llm',
      status: failed ? 'Failed' : 'Passed',
      durationMs: s.durationMs,
      tokens,
      provider: s.provider,
      model: s.modelId,
      costUsd: estimateCostUsd(s.modelId ?? '', s.tokenCounts?.input, s.tokenCounts?.output),
      simple: true,
      details: {
        Provider: s.provider ?? 'Not reported',
        Model: s.modelId ?? 'Not reported',
        'Input tokens': String(s.tokenCounts?.input ?? 'Not reported'),
        'Output tokens': String(s.tokenCounts?.output ?? 'Not reported'),
        Duration: ms(s.durationMs)
      }
    });
  });
  if (!models.length && record)
    add({
      name: 'Model call',
      api: 'SfRunner.runStreaming',
      layer: 'provider',
      category: 'error',
      status: 'Failed',
      simple: true,
      details: { Reason: record.failureReason ?? 'No model span was recorded' }
    });

  const tools = record?.spans.filter((s) => s.kind === 'tool') ?? [];
  if (tools.length) {
    for (const s of tools) {
      const failed = s.state === 'error';
      add({
        name: `Tool: ${s.toolName ?? 'unknown'}`,
        api: 'tool() handler',
        layer: 'sdk',
        category: failed ? 'error' : 'tool',
        status: failed ? 'Failed' : 'Passed',
        durationMs: s.durationMs,
        simple: true,
        details: {
          Tool: s.toolName ?? 'unknown',
          State: s.state,
          Duration: ms(s.durationMs),
          Origin: 'The model asked, the SDK runner ran it, the sample handler did the work'
        }
      });
    }
  } else {
    add({
      name: 'Tool execution',
      api: 'tool() handler',
      layer: 'sdk',
      category: 'tool',
      status: 'Skipped',
      simple: false,
      details: { Reason: 'The model did not ask for a tool' }
    });
  }

  if (record && record.status !== 'completed') {
    add({
      name: run.status === 'stopped' ? 'Run stopped' : 'Run failed',
      api: 'RunRecord.status',
      layer: 'sdk',
      category: 'error',
      status: 'Failed',
      simple: true,
      details: { Status: record.status, ...(record.failureReason ? { 'Failure reason': record.failureReason } : {}) }
    });
  } else if (!record && (run.status === 'stopped' || run.status === 'failed')) {
    add({
      name: run.status === 'stopped' ? 'Run stopped' : 'Run failed',
      api: 'RunRecord.status',
      layer: 'sdk',
      category: 'error',
      status: 'Failed',
      simple: true,
      details: { Status: run.status }
    });
  }

  const rendered = assist('Response rendered');
  if (rendered)
    add({
      name: 'Response rendered',
      api: rendered.api,
      layer: 'assist',
      category: 'assist',
      status: 'Passed',
      simple: true,
      details: rendered.details
    });

  if (evaluation) {
    add({
      name: 'Evaluation suite',
      api: 'RunScore',
      layer: 'sdk',
      category: evaluation.status === 'passed' ? 'sdk' : 'warning',
      status: evaluation.status === 'passed' ? 'Passed' : 'Warning',
      durationMs: evaluation.durationMs,
      simple: true,
      details: {
        Tests: String(evaluation.results.length),
        Score: evaluation.overall.toFixed(2),
        Threshold: evaluation.threshold.toFixed(2),
        Verdict: evaluation.status
      }
    });
    for (const r of evaluation.results) {
      add({
        name: `Test: ${r.label}`,
        api: r.source === 'sdk' ? r.scorerId : 'sample check',
        layer: 'sdk',
        category: r.passed ? 'sdk' : 'warning',
        status: r.passed ? 'Passed' : 'Warning',
        simple: false,
        details: { Source: r.source === 'sdk' ? 'SDK scorer' : 'Sample check', Score: r.score.toFixed(2) }
      });
    }
  } else if (record?.status === 'completed') {
    add({
      name: 'Evaluation suite',
      api: 'RunScore',
      layer: 'sdk',
      category: 'sdk',
      status: 'Skipped',
      simple: false,
      details: { Reason: 'The evaluation has not run yet' }
    });
  } else {
    add({
      name: 'Evaluation suite',
      api: 'RunScore',
      layer: 'sdk',
      category: 'sdk',
      status: 'Skipped',
      simple: false,
      details: { Reason: 'Not run: the run did not complete' }
    });
  }
  return stages;
}

export interface StageFilter {
  category: Category | 'all';
  query: string;
}

export function filterStages(stages: readonly TraceStage[], filter: StageFilter, zoom: Zoom): TraceStage[] {
  const q = filter.query.trim().toLowerCase();
  return stages.filter((s) => {
    if (zoom === 'simple' && !s.simple) return false;
    if (filter.category !== 'all' && s.category !== filter.category) return false;
    if (!q) return true;
    return [s.name, s.api, s.status, s.provider ?? '', s.model ?? '', ...Object.values(s.details)].some((v) =>
      v.toLowerCase().includes(q)
    );
  });
}

/** Counts per category for the filter chips, over the stages the zoom level shows. */
export function countByCategory(stages: readonly TraceStage[], zoom: Zoom): Record<Category | 'all', number> {
  const shown = zoom === 'simple' ? stages.filter((s) => s.simple) : stages;
  const counts: Record<Category | 'all', number> = {
    all: shown.length,
    assist: 0,
    sdk: 0,
    tool: 0,
    llm: 0,
    warning: 0,
    error: 0
  };
  for (const s of shown) counts[s.category] += 1;
  return counts;
}

/** The Full debug level opens every stage. */
export const opensEverything = (zoom: Zoom): boolean => zoom === 'full';

/** Spans for the AgentTrace waterfall, from the run record's own spans plus the evaluation. Metadata only. */
export function toAgentTraceSpans(run: Pick<ObsRun, 'record' | 'durationMs' | 'eval' | 'id'>): AgentTraceSpanModel[] {
  const record = run.record;
  if (!record) return [];
  const spans: AgentTraceSpanModel[] = [];
  const root = `run-${record.id}`;
  const total = run.durationMs ?? Math.max(0, ...record.spans.map((s) => s.startOffset + (s.durationMs ?? 0)));
  const status = record.status === 'completed' ? 'Completed' : record.status === 'cancelled' ? 'Cancelled' : 'Failed';
  spans.push({
    id: root,
    name: 'Run',
    kind: 'Agent',
    status,
    startTime: 0,
    endTime: total,
    attributes: { api: 'SfRunner.runStreaming' },
    ...(record.failureReason ? { errorText: record.failureReason } : {})
  });
  record.spans.forEach((s, i) => {
    const kind =
      s.kind === 'model'
        ? 'Model'
        : s.kind === 'tool'
          ? 'Tool'
          : s.kind === 'approval'
            ? 'Approval'
            : s.kind === 'router'
              ? 'Handoff'
              : 'Custom';
    const name =
      s.kind === 'tool'
        ? (s.toolName ?? 'Tool')
        : s.kind === 'model'
          ? 'Model call'
          : s.kind === 'router'
            ? 'Router'
            : s.kind;
    const cost =
      s.kind === 'model' ? estimateCostUsd(s.modelId ?? '', s.tokenCounts?.input, s.tokenCounts?.output) : null;
    spans.push({
      id: `${root}-${i}`,
      parentId: root,
      name,
      kind,
      status: s.state === 'error' ? 'Failed' : s.state === 'cancelled' ? 'Cancelled' : 'Completed',
      startTime: s.startOffset,
      endTime: s.startOffset + (s.durationMs ?? 0),
      attributes: { api: s.kind === 'tool' ? 'tool() handler' : 'SfRunner.runStreaming' },
      ...(s.provider ? { provider: s.provider } : {}),
      ...(s.modelId ? { model: s.modelId } : {}),
      ...(s.tokenCounts?.input !== undefined ? { inputTokens: s.tokenCounts.input } : {}),
      ...(s.tokenCounts?.output !== undefined ? { outputTokens: s.tokenCounts.output } : {}),
      ...(cost !== null ? { cost } : {})
    });
  });
  if (run.eval) {
    spans.push({
      id: `${root}-eval`,
      parentId: root,
      name: 'Evaluation',
      kind: 'Custom',
      status: run.eval.status === 'passed' ? 'Completed' : 'Failed',
      startTime: total,
      endTime: total + Math.max(1, run.eval.durationMs),
      attributes: { api: 'RunScore', tests: run.eval.results.length, score: run.eval.overall.toFixed(2) }
    });
  }
  return spans;
}
