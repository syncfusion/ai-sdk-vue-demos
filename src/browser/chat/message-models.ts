import type { PromptModel } from '@syncfusion/ej2-interactive-chat';

/** One seeded turn. Mirrors the native PromptModel so no field is lost. */
export type SeededTurn = Partial<PromptModel> & { prompt: string };

/** Maps seeded turns onto the component's prompt collection. */
export function toPromptModels(turns: readonly SeededTurn[]): PromptModel[] {
  return turns.map((turn) => ({ ...turn }));
}
