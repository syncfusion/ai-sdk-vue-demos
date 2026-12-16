/** Builds an element with text content only: bank and model data are never parsed as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string | null,
  attrs: Record<string, string> = {}
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export function button(
  label: string,
  className: string,
  onClick?: () => void,
  attrs: Record<string, string> = {}
): HTMLButtonElement {
  const b = h('button', className, label, { type: 'button', ...attrs });
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/** A button the AI Assist View answers: it settles the `showUi` promise with this action id. */
export function uiAction(id: string, label: string, primary = false): HTMLButtonElement {
  return button(label, primary ? 'e-btn e-primary' : 'e-btn e-outline', undefined, {
    'data-assist-action': 'ui-action',
    'data-action': id
  });
}

/** Label / value rows. */
export function facts(rows: [string, string][]): HTMLElement {
  const list = h('dl', 'bk-facts');
  for (const [label, value] of rows) list.append(h('dt', '', label), h('dd', '', value));
  return list;
}

/** "Alex Morgan" -> "AM". */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

export const plainDate = (d: Date | string): string =>
  (typeof d === 'string' ? new Date(`${d}T00:00:00`) : d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
