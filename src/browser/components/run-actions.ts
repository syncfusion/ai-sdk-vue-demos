import { Button } from '@syncfusion/ej2-buttons';

import type { IconName } from './icons';
import { icon } from './icons';

/**
 * The run controls every guided sample shows in its prompt card: Stop while a run is going, then Try again and a delete
 * icon that clears the conversation. One builder keeps their look, labels and order the same everywhere. `prefix` names
 * the sample's own classes (`<prefix>-run`, `<prefix>-again`, `<prefix>-clear`, `<prefix>-copy`).
 */
export interface RunActions {
  element: HTMLElement;
  stop: HTMLButtonElement;
  again: HTMLButtonElement;
  clear: HTMLButtonElement;
  /** Present only when the sample has a response to copy. */
  copy?: HTMLButtonElement;
}

const make = (
  className: string,
  cssClass: string,
  label: string,
  iconName: IconName,
  iconSize: number,
  iconOnly: boolean
): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.append(icon(iconName, iconSize));
  if (iconOnly) {
    b.setAttribute('aria-label', label);
    b.title = label;
  } else {
    const text = document.createElement('span');
    text.textContent = label;
    b.append(text);
  }
  new Button({ cssClass }).appendTo(b);
  return b;
};

export function createRunActions(prefix: string, options: { copy?: boolean } = {}): RunActions {
  const stop = make(`run-action run-action--icon ${prefix}-run`, 'e-danger', 'Stop', 'stop', 20, true);
  const again = make(`run-action run-action--icon ${prefix}-again`, 'e-primary', 'Try again', 'refresh', 20, true);
  const clear = make(`run-action run-action--icon ${prefix}-clear`, 'e-flat', 'Clear', 'delete', 22, true);
  const copy = options.copy
    ? make(`run-action run-action--icon ${prefix}-copy`, 'e-flat', 'Copy response', 'copy', 22, true)
    : undefined;
  stop.hidden = again.hidden = clear.hidden = true;
  if (copy) copy.hidden = true;
  const element = document.createElement('div');
  element.className = `run-actions ${prefix}-actions`;
  element.append(...(copy ? [copy] : []), clear, stop, again);
  return { element, stop, again, clear, copy };
}
