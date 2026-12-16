import type { RunRecord } from '@syncfusion/ai-contract';
import { ModelPricingTable } from '@syncfusion/ai-diagnostics';

/**
 * Cost: the SDK's ModelPricingTable holds the price of a model; token counts become USD from it. The prices are sample values in USD per
 * million tokens (input, output), keyed by the model name the picker shows; use your contract prices. A model not listed has no cost.
 */
const PRICES: [string, number, number][] = [
  ['GPT-4o', 2.5, 10],
  ['gpt-4o-mini', 0.15, 0.6],
  ['gpt-4.1', 2, 8],
  ['gpt-4.1-mini', 0.4, 1.6],
  ['gpt-5', 1.25, 10],
  ['gpt-5-mini', 0.25, 2],
  ['gpt-5-nano', 0.05, 0.4],
  ['Claude Sonnet 5.5', 3, 15],
  ['claude-sonnet-5-5', 3, 15],
  ['Claude Sonnet 4.6', 3, 15],
  ['claude-sonnet-4-6', 3, 15],
  ['claude-haiku-5-5', 1, 5],
  ['claude-opus-5-5', 5, 25],
  ['Gemini 3.8 Flash', 0.3, 2.5],
  ['gemini-3.8-flash', 0.3, 2.5]
];
const pricing = PRICES.map(([id, i, o]) => new ModelPricingTable(id, i, o));
const priceOf = (modelId: string, input: number, output: number): number | null => {
  const rate = pricing.find((p) => p.modelId === modelId);
  return rate
    ? (input * rate.inputCostPerMillionTokensUsd + output * rate.outputCostPerMillionTokensUsd) / 1_000_000
    : null;
};
/** Cost of one model call. A dated id such as `gpt-5-mini-2025-08-07` is priced as its base model. */
export const estimateCostUsd = (modelName: string, input?: number, output?: number): number | null => {
  if (input === undefined) return null;
  return (
    priceOf(modelName, input, output ?? 0) ?? priceOf(modelName.replace(/-\d{4}-\d{2}-\d{2}$/, ''), input, output ?? 0)
  );
};
/** True when the model id has a sample price. The runner's own span id can be a session id, so the connection's model name stands in for it. */
export const priced = (id?: string): boolean => estimateCostUsd(id ?? '', 1, 1) !== null;
/** Cost of a run: each model call priced by its own model id, the connection's model name when the call has none. Null when nothing is priced. */
export function runCostUsd(
  calls: { modelId?: string; inputTokens?: number; outputTokens?: number }[],
  fallbackModel: string
): number | null {
  let total: number | null = null;
  for (const c of calls) {
    const cost = estimateCostUsd(c.modelId || fallbackModel, c.inputTokens, c.outputTokens);
    if (cost !== null) total = (total ?? 0) + cost;
  }
  return total;
}

export function tokenCounts(record?: RunRecord): { input?: number; output?: number } {
  if (!record) return {};
  const models = record.spans.filter((s) => s.kind === 'model');
  if (!models.some((s) => s.tokenCounts)) return {};
  return {
    input: models.reduce((n, s) => n + (s.tokenCounts?.input ?? 0), 0),
    output: models.reduce((n, s) => n + (s.tokenCounts?.output ?? 0), 0)
  };
}
