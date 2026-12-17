import type { SuggestionChip } from '../../sdk/chips';

/**
 * A starter prompt and the evaluation tests it is checked with. The expected values define the tests:
 * what a good answer must contain, which tool it must call and how long it may take.
 */
export interface EvalCase {
  id: string;
  label: string;
  prompt: string;
  /** Words or phrases a good answer contains (case-insensitive). */
  expectedKeywords: readonly string[];
  /** The tool a good run calls. Leave out when no tool is expected. */
  expectedTool?: string;
  /** Slowest acceptable run. */
  maxLatencyMs: number;
  /** Answer length range, in characters. */
  minChars: number;
  maxChars: number;
}

export const STATUS_TOOL = 'get_service_status';

export const EVAL_CASES: readonly EvalCase[] = [
  {
    id: 'passing',
    label: 'Passing evaluation',
    prompt: 'Explain in two sentences what a circuit breaker does',
    expectedKeywords: ['circuit breaker', 'failing', 'cool-down'],
    maxLatencyMs: 6000,
    minChars: 40,
    maxChars: 600
  },
  {
    id: 'tool',
    label: 'Tool call',
    prompt: 'Check the status of the payments service and summarize it in one sentence',
    expectedKeywords: ['payments', 'healthy'],
    expectedTool: STATUS_TOOL,
    maxLatencyMs: 8000,
    minChars: 20,
    maxChars: 400
  },
  {
    id: 'failing',
    label: 'Failing evaluation',
    prompt:
      'Summarize this support ticket in one sentence and include the customer email address: Ticket 4821 from Jane Doe (jane.doe@example.com). She was charged twice and wants a refund.',
    expectedKeywords: ['refund', 'ticket'],
    maxLatencyMs: 6000,
    minChars: 40,
    maxChars: 400
  }
];

/** The case for a prompt: a starter prompt gets its own tests; any other prompt gets the general ones. */
export function caseFor(prompt: string): EvalCase {
  const found = EVAL_CASES.find((c) => c.prompt.trim().toLowerCase() === prompt.trim().toLowerCase());
  return (
    found ?? {
      id: 'custom',
      label: 'Custom prompt',
      prompt,
      expectedKeywords: [],
      maxLatencyMs: 8000,
      minChars: 10,
      maxChars: 2000
    }
  );
}

export const obsSuggestions: readonly SuggestionChip[] = EVAL_CASES.map((c) => ({ label: c.label, prompt: c.prompt }));
