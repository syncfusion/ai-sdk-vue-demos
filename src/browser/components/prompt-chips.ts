import type { ClickEventArgs } from '@syncfusion/ej2-buttons';
import { mountChips } from '../framework/controls';

import { createElement } from '../dom';

/** A prompt chip: a short label on screen, the full prompt sent when it is chosen. */
export interface PromptChip {
  id: string;
  label: string;
  prompt: string;
}

export interface PromptChips {
  element: HTMLElement;
  /** Chips cannot be chosen while a run is in progress. */
  setEnabled(enabled: boolean): void;
  /**
   * Marks one chip as the chosen prompt. The chosen chip is highlighted and keeps its label, every other chip is
   * disabled, and nothing can be chosen until `select(undefined)` clears it.
   */
  select(id: string | undefined): void;
  destroy(): void;
}

/**
 * One row of Syncfusion Chips. Choosing a chip calls `onSelect` with it at once; the sample has no free-form prompt
 * entry. The row never wraps: the chips share the width equally.
 */
export function createPromptChips(options: {
  label: string;
  chips: readonly PromptChip[];
  onSelect: (chip: PromptChip) => void;
  className?: string;
}): PromptChips {
  const element = createElement('div', {
    className: `prompt-chips${options.className ? ` ${options.className}` : ''}`,
    attrs: { role: 'group', 'aria-label': options.label }
  });
  const host = createElement('div');
  element.append(host);
  const mounted = mountChips(host, {
    chips: options.chips.map((c) => ({ text: c.label, value: c.id })),
    selection: 'None',
    click: (args: ClickEventArgs) => {
      if (!list.enabled || !enabled || selectedId !== undefined) return;
      const chip = options.chips[args.index ?? -1] ?? options.chips.find((c) => c.label === args.text);
      if (chip) options.onSelect(chip);
    }
  });
  const list = mounted.instance;
  let enabled = true;
  let selectedId: string | undefined;
  const paint = (): void => {
    const nodes = [...element.querySelectorAll<HTMLElement>('.e-chip')];
    nodes.forEach((node, i) => {
      const chip = options.chips[i];
      const chosen = selectedId !== undefined && chip?.id === selectedId;
      const blocked = !chosen && (!enabled || selectedId !== undefined);
      node.classList.toggle('is-selected', chosen);
      node.classList.toggle('is-muted', blocked);
      if (selectedId !== undefined) node.setAttribute('aria-pressed', String(chosen));
      else node.removeAttribute('aria-pressed');
      node.setAttribute('aria-disabled', String(blocked));
      node.setAttribute('tabindex', blocked ? '-1' : '0');
      const text = node.querySelector('.e-chip-text');
      if (text && chip) text.textContent = chip.label;
    });
    element.classList.toggle('is-disabled', !enabled);
    element.classList.toggle('has-selection', selectedId !== undefined);
  };
  return {
    element,
    setEnabled(next) {
      enabled = next;
      list.enabled = next || selectedId !== undefined;
      paint();
    },
    select(id) {
      selectedId = id;
      list.enabled = enabled || id !== undefined;
      paint();
    },
    destroy() {
      mounted.destroy();
      element.remove();
    }
  };
}
