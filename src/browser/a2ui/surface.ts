import type { GenerativeUICatalog } from '@syncfusion/ej2-interactive-chat';
import { GenerativeUIRendererPrimitive } from '@syncfusion/ej2-interactive-chat';

import type { A2uiMessage } from './messages';
import { CATALOG_ID } from './messages';

/**
 * The A2UI surface shared by the samples: a catalog the sample fills with `defineComponent`, a renderer
 * (GenerativeUIRendererPrimitive from the ej2-interactive-chat-components source) and the `<bk-a2ui-surface>` element a
 * card template returns.
 */
export type Component = GenerativeUICatalog['components'][string];
const components: Record<string, Component> = {};

/** Adds a component to the palette. Call it before the first surface that uses it. */
export function defineComponent(name: string, component: Component): void {
  components[name] = component;
}

const catalog: GenerativeUICatalog = { id: CATALOG_ID, versions: ['1.0', '0.9.1'], components };

/**
 * Draws a surface into `host`. Returns a teardown. A surface that fails to render leaves `host` empty and reports the
 * error through `onError`, so a card never breaks the chat.
 */
export function renderSurface(
  host: HTMLElement,
  messages: A2uiMessage[],
  onError?: (error: Error) => void
): () => void {
  const view = new GenerativeUIRendererPrimitive(
    {
      payload: messages,
      // A payload the catalog rejects ends in Invalid or Error; a component that throws raises nodeError.
      renderStateChange: (args) => {
        if (args.state === 'Invalid' || args.state === 'Error') onError?.(new Error(`A2UI surface ${args.state}`));
      },
      nodeError: (args) => onError?.(args.error)
    },
    host
  );
  view.registerCatalog(catalog);
  return () => view.destroy();
}

interface Parked {
  stop: () => void;
  nodes?: Node[];
  live: HTMLElement;
}
const parked = new Map<string, Parked>();

/**
 * Shows the surface for `key` in `live`. The component re-renders a card's template many times while a reply streams, and
 * each copy is a new element: drawing the surface into each one would build the chart (or the review card's timer and
 * inputs) again every time. So the surface is drawn once, off screen, and what it drew is moved into the newest copy.
 * A component marks itself finished with `data-bk-ready`.
 */
export function mountSurface(
  live: HTMLElement,
  key: string,
  messages: A2uiMessage[],
  onError?: (error: Error) => void
): void {
  const known = parked.get(key);
  if (known) {
    known.live = live;
    if (known.nodes) live.replaceChildren(...known.nodes);
    return;
  }
  const park = document.createElement('div');
  park.style.cssText = `position:fixed;left:-10000px;top:0;visibility:hidden;width:${live.clientWidth}px`;
  document.body.append(park);
  const entry: Parked = { stop: () => undefined, live };
  parked.set(key, entry);
  entry.stop = renderSurface(park, messages, (error) => {
    parked.delete(key);
    park.remove();
    (onError ?? ((e) => console.warn('A2UI surface failed:', e.message)))(error);
  });
  // The control may draw at once or a moment later, so look now and again on each change until it has.
  const place = (): boolean => {
    if (!park.querySelector('[data-bk-ready]')) return false;
    entry.nodes = [...park.childNodes];
    entry.live.replaceChildren(...entry.nodes);
    return true;
  };
  if (place()) return;
  const watch = new MutationObserver(() => {
    if (place()) watch.disconnect();
  });
  watch.observe(park, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-bk-ready'] });
}

/** What was drawn for `key`, as markup, for a card copy to show until its own surface is in place. */
export function surfaceStill(key: string): string | undefined {
  return parked
    .get(key)
    ?.nodes?.map((node) => (node as HTMLElement).outerHTML)
    .join('');
}

/** A `<bk-a2ui-surface>` for the template to return, showing the last drawn still until the live surface is moved in. */
export function surfaceElement(key: string, messages: A2uiMessage[]): HTMLElement {
  const surface = document.createElement(SURFACE_TAG);
  surface.setAttribute('key', key);
  surface.setAttribute('messages', JSON.stringify(messages));
  const still = surfaceStill(key);
  if (still) surface.innerHTML = still;
  return surface;
}

/** Releases every surface (when the chat is torn down). */
export function disposeSurfaces(): void {
  for (const entry of parked.values()) {
    entry.stop();
    entry.nodes?.forEach((node) => (node as ChildNode).remove());
  }
  parked.clear();
  document.querySelectorAll('body > div[style*="-10000px"]').forEach((node) => node.remove());
}

/**
 * `<bk-a2ui-surface key="..." messages="[...]">`: the card's A2UI surface as a custom element. The browser upgrades it
 * whenever the AI Assist View puts a copy of the card in the page (it re-parses the template's HTML on every re-render), so the
 * element mounts its own surface when it connects and no observer or per-card hydration step is needed.
 */
class A2uiSurfaceElement extends HTMLElement {
  connectedCallback(): void {
    const key = this.getAttribute('key');
    if (!key) return;
    try {
      mountSurface(this, key, JSON.parse(this.getAttribute('messages') ?? '[]') as A2uiMessage[]);
    } catch {
      this.replaceChildren();
    }
  }
}
export const SURFACE_TAG = 'bk-a2ui-surface';
if (!customElements.get(SURFACE_TAG)) customElements.define(SURFACE_TAG, A2uiSurfaceElement);
