/**
 * Minimal DOM construction helper.
 *
 * Every node is built through `textContent`, never `innerHTML`, so no value can
 * be interpreted as markup. Sample metadata and model
 * output both go through these helpers.
 */
export interface ElementOptions {
  className?: string;
  id?: string;
  text?: string;
  attrs?: Record<string, string>;
}

export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {}
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);

  if (options.className !== undefined) {
    element.className = options.className;
  }
  if (options.id !== undefined) {
    element.id = options.id;
  }
  if (options.text !== undefined) {
    element.textContent = options.text;
  }
  if (options.attrs !== undefined) {
    for (const [name, value] of Object.entries(options.attrs)) {
      element.setAttribute(name, value);
    }
  }

  return element;
}
