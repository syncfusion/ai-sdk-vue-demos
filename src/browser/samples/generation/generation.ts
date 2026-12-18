import { SfRunner } from '@syncfusion/ai-core';

import type { OptionField, OptionValues } from '../../components/options';
import { modelOptionFields } from '../../components/options';
import { getModelOptions, sessionModel, withOptions } from '../../sdk/model-mode';

export type GenerationMode = 'stream' | 'buffered';

/** System instructions: they change how every answer is shaped. Sent with every request. */
export const ACTIVE_INSTRUCTIONS = 'You are a concise assistant. Always answer in Markdown, using short bullet points.';

/**
 * Starter prompts: one chip each. Choosing a chip sends its prompt at once; there is no free-form input. Each prompt
 * asks for a different answer format. Edit the list to change the chips.
 */
export const STARTER_PROMPTS: readonly { id: string; label: string; prompt: string }[] = [
  {
    id: 'summary-code',
    label: 'Summarize a failed deployment, with a rollback command',
    prompt:
      'Write a concise incident summary for a failed checkout-service deployment on Kubernetes, and include the kubectl command to roll it back.'
  },
  {
    id: 'flow-diagram',
    label: 'Show an order from checkout to delivery, as a diagram',
    prompt: 'Generate a process summary of how an online order moves from checkout to delivery, including a payment failure and a refund, and represent it as a Mermaid flow diagram.'
  },
  {
    id: 'table-summary',
    label: 'Compare shipping options in a table',
    prompt: 'Generate a content summary comparing standard, express and same-day shipping for an online store, represented in table format with price, delivery time and best use.'
  }
];

/** What the Settings tab controls. Values live in memory per mounted sample. */
export interface GenerationSettings {
  mode: GenerationMode;
  temperature: number;
  maxOutputTokens: number;
}

/** The shared temperature and token limit from the provider connection dialog, with this sample's mode. */
export const defaultSettings = (): GenerationSettings => ({
  mode: 'stream',
  ...getModelOptions()
});

export const optionFields = (): OptionField[] => [
  ...modelOptionFields(),
  {
    id: 'mode',
    type: 'select',
    label: 'Response mode',
    default: 'stream',
    choices: [
      { value: 'stream', label: 'Stream (runStreaming)' },
      { value: 'buffered', label: 'Buffered (run)' }
    ]
  }
];

export function settingsFrom(values: OptionValues): GenerationSettings {
  return {
    mode: values.mode === 'buffered' ? 'buffered' : 'stream',
    temperature: Number(values.temperature),
    maxOutputTokens: Number(values.maxOutputTokens)
  };
}

/**
 * The runner behind the panel. The model is the connected provider; the temperature and the output cap are applied
 * to every request.
 */
export function createStreamRunner(getSettings: () => GenerationSettings) {
  let runner: SfRunner | undefined;
  return {
    get(): SfRunner {
      if (!runner) {
        runner = new SfRunner({
          provider: withOptions(sessionModel(), () => ({
            temperature: getSettings().temperature,
            maxOutputTokens: getSettings().maxOutputTokens
          })),
          instructions: ACTIVE_INSTRUCTIONS,
          isSpanTimingEnabled: true
        });
      }
      return runner;
    }
  };
}

/** Remembers the scroll offset of the window and every scrolled ancestor, and returns a function that puts them back. */
export function captureScroll(): () => void {
  const saved: Array<[Element, number]> = [];
  for (let el: Element | null = document.querySelector('.app-main'); el; el = el.parentElement) {
    if (el.scrollTop) saved.push([el, el.scrollTop]);
  }
  const { scrollX, scrollY } = window;
  return () => {
    for (const [el, top] of saved) el.scrollTop = top;
    if (window.scrollX !== scrollX || window.scrollY !== scrollY) window.scrollTo(scrollX, scrollY);
  };
}
