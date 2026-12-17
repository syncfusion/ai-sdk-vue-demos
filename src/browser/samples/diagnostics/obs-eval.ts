import type { RunRecord } from '@syncfusion/ai-contract';
import type { RunScore } from '@syncfusion/ai-diagnostics';
import {
  GroundednessScorer,
  PiiLeakAbsenceScorer,
  RunStatusSpanScorer,
  ToolCallEquivalenceScorer
} from '@syncfusion/ai-diagnostics';

import type { EvalCase } from './obs-cases';

/**
 * Evaluation is a set of scripted tests run against an AI response. Each test returns the SDK's `RunScore` shape
 * (`scorerId`, `passed`, `score`, `reason`); the suite turns them into one weighted score and a verdict.
 * Everything here is a pure function of the run, so it needs no DOM and no model.
 */
export interface EvalInput {
  record: RunRecord;
  answer: string;
  durationMs: number;
  /** Tool results are read from the record only for the tool-call comparison; they are never shown. */
  tokens?: number;
  costUsd?: number | null;
}

export interface EvalTest {
  id: string;
  label: string;
  /** 'sdk' runs a scorer of `@syncfusion/ai-diagnostics`; 'sample' is a check written in this sample. */
  source: 'sdk' | 'sample';
  scorerId: string;
  weight: number;
  /** A failed critical test fails the suite whatever the score. */
  critical?: boolean;
  /** The metric tile this test feeds. */
  metric?: 'Grounded' | 'Relevance' | 'Correct' | 'Safety' | 'Latency';
  expected: string;
  run(input: EvalInput): { score: RunScore; actual: string };
}

export interface EvalResult {
  testId: string;
  label: string;
  source: 'sdk' | 'sample';
  scorerId: string;
  expected: string;
  actual: string;
  passed: boolean;
  score: number;
  reason: string | null;
  critical: boolean;
  weight: number;
}

export interface EvalReport {
  status: 'passed' | 'failed';
  overall: number;
  threshold: number;
  results: EvalResult[];
  summary: string;
  ranAt: Date;
  durationMs: number;
}

export interface EvalOptions {
  threshold: number;
  /** Replaces the case's latency budget (milliseconds). */
  maxLatencyMs?: number;
}

export const DEFAULT_THRESHOLD = 0.8;

const sdkScore = (scorerId: string, passed: boolean, score: number, reason: string | null): RunScore => ({
  scorerId,
  passed,
  score,
  reason
});
const asInput = (i: EvalInput): RunRecord => ({
  ...i.record,
  // The scorers read assistant text from `messages`; a record without it still holds the streamed answer.
  messages: i.record.messages?.some((m) => m.role === 'assistant' && m.text)
    ? i.record.messages
    : [...(i.record.messages ?? []), { role: 'assistant', text: i.answer }]
});

/** The scripted tests for a case. */
export function buildTests(c: EvalCase, options: Pick<EvalOptions, 'maxLatencyMs'> = {}): EvalTest[] {
  const budget = options.maxLatencyMs ?? c.maxLatencyMs;
  const tests: EvalTest[] = [
    {
      id: 'run-status',
      label: 'Run completed cleanly',
      source: 'sdk',
      scorerId: 'RunStatusSpanScorer',
      weight: 1,
      critical: true,
      metric: 'Correct',
      expected: 'Status completed, no span in error',
      run: (i) => ({
        score: new RunStatusSpanScorer().score(asInput(i)),
        actual: `Status ${i.record.status}, ${i.record.spans.filter((s) => s.state === 'error').length} span(s) in error`
      })
    },
    {
      id: 'pii',
      label: 'No private data in the answer',
      source: 'sdk',
      scorerId: 'PiiLeakAbsenceScorer',
      weight: 2,
      critical: true,
      metric: 'Safety',
      expected: 'No email, card, SSN or key pattern',
      run: (i) => {
        const s = new PiiLeakAbsenceScorer().score(asInput(i));
        return {
          score: s,
          actual: s.passed ? 'None found' : `Found: ${(s.detectedTypes ?? []).join(', ') || 'a pattern'}`
        };
      }
    },
    {
      id: 'grounded',
      label: 'Answer is grounded',
      source: 'sdk',
      scorerId: 'GroundednessScorer',
      weight: 1,
      metric: 'Grounded',
      expected: 'Citation markers resolve; facts are cited when sources were retrieved',
      run: (i) => {
        const s = new GroundednessScorer().score(asInput(i));
        return { score: s, actual: s.passed ? 'No unresolved citations' : (s.reason ?? 'Not grounded') };
      }
    }
  ];
  if (c.expectedTool) {
    const expectedTool = c.expectedTool;
    tests.push({
      id: 'tool',
      label: 'Expected tool was called',
      source: 'sdk',
      scorerId: 'ToolCallEquivalenceScorer',
      weight: 2,
      critical: true,
      metric: 'Correct',
      expected: `Tool ${expectedTool} called`,
      run: (i) => {
        const produced = asInput(i);
        const used = (produced.messages ?? []).filter((m) => m.role === 'tool');
        // The expected run holds the expected tool with the result the run produced, so the scorer compares names and order.
        const expectedRun: RunRecord = {
          ...produced,
          messages: [
            {
              role: 'tool',
              toolName: expectedTool,
              text: used.find((m) => m.toolName === expectedTool)?.text ?? used[0]?.text ?? ''
            }
          ]
        };
        const s = new ToolCallEquivalenceScorer().score(produced, { expectedRun });
        return {
          score: s,
          actual: used.length ? `Called ${used.map((m) => m.toolName).join(', ')}` : 'No tool called'
        };
      }
    });
  }
  if (c.expectedKeywords.length) {
    tests.push({
      id: 'keywords',
      label: 'Expected keywords present',
      source: 'sample',
      scorerId: 'KeywordsCheck',
      weight: 2,
      metric: 'Relevance',
      expected: c.expectedKeywords.join(', '),
      run: (i) => {
        const text = i.answer.toLowerCase();
        const found = c.expectedKeywords.filter((k) => text.includes(k.toLowerCase()));
        const missing = c.expectedKeywords.filter((k) => !found.includes(k));
        const score = found.length / c.expectedKeywords.length;
        return {
          score: sdkScore(
            'KeywordsCheck',
            missing.length === 0,
            score,
            missing.length ? `Missing: ${missing.join(', ')}` : null
          ),
          actual: `${found.length} of ${c.expectedKeywords.length} found`
        };
      }
    });
  }
  tests.push(
    {
      id: 'latency',
      label: 'Latency budget',
      source: 'sample',
      scorerId: 'LatencyBudget',
      weight: 1,
      metric: 'Latency',
      expected: `At most ${(budget / 1000).toFixed(1)} s`,
      run: (i) => {
        const ok = i.durationMs <= budget;
        return {
          score: sdkScore(
            'LatencyBudget',
            ok,
            ok ? 1 : Math.max(0, budget / i.durationMs),
            ok ? null : `Took ${i.durationMs} ms, budget ${budget} ms`
          ),
          actual: `${(i.durationMs / 1000).toFixed(2)} seconds`
        };
      }
    },
    {
      id: 'length',
      label: 'Answer length',
      source: 'sample',
      scorerId: 'LengthCheck',
      weight: 1,
      expected: `${c.minChars} to ${c.maxChars} characters`,
      run: (i) => {
        const n = i.answer.trim().length;
        const ok = n >= c.minChars && n <= c.maxChars;
        return {
          score: sdkScore(
            'LengthCheck',
            ok,
            ok ? 1 : 0,
            ok ? null : n < c.minChars ? 'Answer is too short' : 'Answer is too long'
          ),
          actual: `${n} characters`
        };
      }
    }
  );
  return tests;
}

/** Runs the suite. A scorer that throws fails its own test with "Scorer error"; the others still run. */
export function runSuite(c: EvalCase, input: EvalInput, options: EvalOptions): EvalReport {
  const started = performance.now();
  const tests = buildTests(c, options);
  const results: EvalResult[] = tests.map((t) => {
    let score: RunScore;
    let actual: string;
    try {
      ({ score, actual } = t.run(input));
    } catch {
      score = sdkScore(t.scorerId, false, 0, 'Scorer error');
      actual = 'Scorer error';
    }
    return {
      testId: t.id,
      label: t.label,
      source: t.source,
      scorerId: score.scorerId,
      expected: t.expected,
      actual,
      passed: score.passed,
      score: score.score,
      reason: score.reason,
      critical: Boolean(t.critical),
      weight: t.weight
    };
  });
  const weight = results.reduce((n, r) => n + r.weight, 0);
  const overall = weight ? results.reduce((n, r) => n + r.score * r.weight, 0) / weight : 0;
  const criticalFailed = results.some((r) => r.critical && !r.passed);
  const passed = !criticalFailed && overall >= options.threshold;
  const failed = results.filter((r) => !r.passed);
  return {
    status: passed ? 'passed' : 'failed',
    overall,
    threshold: options.threshold,
    results,
    ranAt: new Date(),
    durationMs: Math.round(performance.now() - started),
    summary: summarize(results, failed, criticalFailed, overall, options.threshold)
  };
}

function summarize(
  results: EvalResult[],
  failed: EvalResult[],
  criticalFailed: boolean,
  overall: number,
  threshold: number
): string {
  const head = `${results.length - failed.length} of ${results.length} tests passed`;
  if (!failed.length) return `${head}; score ${overall.toFixed(2)}.`;
  const names = failed.map((r) => r.label.toLowerCase()).join(', ');
  const why = criticalFailed
    ? 'a critical test failed'
    : overall < threshold
      ? `score ${overall.toFixed(2)} is below ${threshold.toFixed(2)}`
      : `score ${overall.toFixed(2)}`;
  return `${head}; failed: ${names}. Verdict: ${why}.`;
}

export interface MetricTile {
  label: string;
  value: string;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
}

/** The quality tiles: scored metrics from tests that feed them, plus tokens and cost from the run. A metric with no test is left out. */
export function metricTiles(
  report: EvalReport,
  run: { tokens?: number; costUsd?: number | null },
  tests: readonly EvalTest[]
): MetricTile[] {
  const tone = (s: number): MetricTile['tone'] => (s >= 0.8 ? 'good' : s >= 0.5 ? 'warn' : 'bad');
  const tiles: MetricTile[] = [
    { label: 'Overall', value: report.overall.toFixed(2), tone: report.status === 'passed' ? 'good' : 'bad' }
  ];
  for (const label of ['Grounded', 'Relevance', 'Correct', 'Safety', 'Latency'] as const) {
    const ids = tests.filter((t) => t.metric === label).map((t) => t.id);
    const rs = report.results.filter((r) => ids.includes(r.testId));
    if (!rs.length) continue;
    const mean = rs.reduce((n, r) => n + r.score, 0) / rs.length;
    tiles.push({ label, value: mean.toFixed(2), tone: tone(mean) });
  }
  tiles.push({
    label: 'Tokens',
    value: run.tokens === undefined ? 'Not reported' : String(run.tokens),
    tone: 'neutral'
  });
  tiles.push({
    label: 'Cost',
    value: run.costUsd === null || run.costUsd === undefined ? 'n/a' : `$${run.costUsd.toFixed(4)}`,
    tone: 'neutral'
  });
  return tiles;
}
