import { createElement } from '../../dom';
import { icon } from '../../components/icons';
import { createPromptChips } from '../../components/prompt-chips';
import { createRunActions } from '../../components/run-actions';
import { renderSurface } from '../../a2ui/surface';
import { SUGGESTIONS, findExample, statusChip } from './structured';
import type { Chip, Example, RunState, StructuredController } from './structured';
import { structuredSurface, toViewModel } from './structured-a2ui';
import './structured-components';

/**
 * The Demo tab of Structured output: a row of prompt chips, then the validated result drawn as an A2UI card by the AI Assist View generative UI renderer, next to the JSON payload. Everything is built
 * with `textContent`: model output is never parsed as markup. A run's `partial` values are only drawn here, never copied.
 */

const HINT_TROUBLE = 'Check that an AI provider is connected (Connect AI provider in the header), then try again.';

const el = createElement;

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

/** Colours keys, strings and numbers of a JSON text. Text nodes and spans only. */
function highlightJson(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(JSON_TOKEN)) {
    const at = m.index ?? 0;
    out.append(text.slice(last, at));
    const [token, str, colon, num] = m;
    if (str) {
      out.append(el('span', { className: colon ? 'so-json__key' : 'so-json__string', text: str }));
      if (colon) out.append(colon);
    } else out.append(el('span', { className: num ? 'so-json__number' : 'so-json__literal', text: token }));
    last = at + token.length;
  }
  out.append(text.slice(last));
  return out;
}

export function mountStructured(
  host: HTMLElement,
  ctl: StructuredController,
  subscribe: (listener: () => void) => () => void
): () => void {
  const root = el('div', { className: 'so' });

  /* ----- Prompt chips: the only way to start a run, plus Stop while one is running ----- */
  const prompt = el('section', { className: 'so-card so-prompt', attrs: { 'aria-labelledby': 'so-prompt-label' } });
  const head = el('div', { className: 'so-prompt__head' });
  const label = el('h2', { className: 'so-prompt__label', id: 'so-prompt-label', text: 'Select a request' });
  const { element: actions, stop: run, again, clear } = createRunActions('so');
  head.append(label, actions);
  let chosen: string | undefined;
  let lastExample: Example | undefined;
  /** One path for every run: the chip picks the schema and starts the structured run with its prompt. */
  const start = (example: Example): void => {
    if (ctl.running) return;
    chosen = example.id;
    lastExample = example;
    ctl.apply({ schemaId: example.schemaId });
    void ctl.generate(example.prompt);
  };
  const chips = createPromptChips({
    label: 'Example prompts',
    chips: SUGGESTIONS.map((s) => ({
      id: s.exampleId,
      label: s.title,
      prompt: (findExample(s.exampleId) as Example).prompt
    })),
    className: 'so-chips',
    onSelect: (chip) => {
      const example = findExample(chip.id);
      if (!example || ctl.running) return;
      start(example);
    }
  });
  prompt.append(head, chips.element);

  /* ----- Error banner ----- */
  const banner = el('div', { className: 'so-banner', attrs: { role: 'alert' } });
  banner.hidden = true;

  /* ----- Results: rendered fields | JSON payload ----- */
  const results = el('div', { className: 'so-results' });
  const chatCard = el('section', { className: 'so-card so-chat-card', attrs: { 'aria-label': 'Result' } });
  // No visible card header: the schema status is still announced to screen readers.
  const chipHost = el('span', { className: 'so-chip-host wf-sr-only', attrs: { role: 'status' } });
  const resultHost = el('div', { className: 'so-result' });
  const violations = el('div', { className: 'so-violations' });
  chatCard.append(chipHost, resultHost, violations);

  const jsonCard = el('section', { className: 'so-card', attrs: { 'aria-labelledby': 'so-json-title' } });
  const jsonHead = el('div', { className: 'so-card__head' });
  const mime = el('span', { className: 'so-mime', text: 'application/json' });
  const copy = el('button', {
    className: 'so-copy',
    attrs: { type: 'button', 'aria-label': 'Copy JSON', title: 'Copy JSON' }
  });
  copy.append(icon('copy', 18));
  const copied = el('span', { className: 'wf-sr-only', attrs: { role: 'status' } });
  const jsonTools = el('span', { className: 'so-card__tools' });
  jsonTools.append(mime, copy, copied);
  jsonHead.append(el('h2', { className: 'so-card__title', id: 'so-json-title', text: 'JSON payload' }), jsonTools);
  const code = el('code', { className: 'language-json' });
  const pre = el('pre', { className: 'so-json', attrs: { tabindex: '0', 'aria-label': 'JSON payload' } });
  pre.append(code);
  jsonCard.append(jsonHead, pre);
  results.append(chatCard, jsonCard);

  const metrics = el('p', { className: 'so-metrics' });
  root.append(prompt, banner, results, metrics);
  host.append(root);

  /* ----- Painting ----- */
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const paintChip = (chip: Chip | undefined): void => {
    chipHost.replaceChildren();
    if (!chip) return;
    const node = el('span', { className: `so-chip is-${chip.tone}` });
    if (chip.tone === 'success') node.append(icon('check', 14));
    node.append(chip.text);
    chipHost.append(node);
  };
  const paintViolations = (state: RunState): void => {
    violations.replaceChildren();
    violations.hidden = state.phase !== 'failed';
    if (state.phase !== 'failed') return;
    const list = el('ul', { className: 'so-violations__list' });
    for (const v of state.violations) list.append(el('li', { text: v }));
    violations.append(
      el('h3', {
        className: 'so-violations__title',
        text: `The answer did not match the schema${state.attempt >= 2 ? ' after 1 retry' : ''}`
      }),
      list,
      el('p', {
        className: 'so-hint',
        text: 'No result card is shown for an answer that did not match. Choose an example to generate again.'
      })
    );
  };
  const paintJson = (state: RunState): void => {
    pre.classList.toggle('is-partial', state.phase !== 'complete');
    pre.setAttribute('aria-busy', String(state.phase === 'running'));
    if (state.phase === 'complete' && state.value) {
      code.replaceChildren(highlightJson(JSON.stringify(state.value, null, 2)));
      return;
    }
    const hasPartial = Object.keys(state.partial).length > 0;
    code.textContent = hasPartial
      ? JSON.stringify(state.partial, null, 2)
      : state.phase === 'running'
        ? '{\n  \u2026\n}'
        : '{}';
  };
  /** Draws the validated value as an A2UI card with the generative UI renderer; any other phase shows a short note instead. */
  let stopSurface: (() => void) | undefined;
  let shownValue: object | undefined;
  let surfaceCount = 0;
  const paintResult = (state: RunState): void => {
    const value = state.phase === 'complete' ? state.value : undefined;
    if (value && value === shownValue) return;
    stopSurface?.();
    stopSurface = undefined;
    shownValue = value;
    resultHost.replaceChildren();
    if (value) {
      const model = toViewModel(ctl.schema.id, value);
      if (model) {
        const card = el('div', { className: 'so-a2ui-host' });
        resultHost.append(card);
        stopSurface = renderSurface(card, structuredSurface(`so-surface-${(surfaceCount += 1)}`, model), (error) => {
          card.replaceChildren(
            el('p', { className: 'so-hint', text: `The result card could not be shown: ${error.message}` })
          );
        });
      } else resultHost.append(el('p', { className: 'so-hint', text: 'No result card exists for this schema.' }));
      return;
    }
    const note =
      state.phase === 'running'
        ? 'Generating\u2026'
        : state.phase === 'stopped'
          ? 'Stopped. Choose an example to generate again.'
          : 'The result card appears here once the answer matches the schema.';
    resultHost.append(el('p', { className: 'so-hint so-result__note', text: note }));
  };
  const paintBanner = (state: RunState): void => {
    banner.replaceChildren();
    banner.hidden = state.phase !== 'error';
    if (state.phase !== 'error') return;
    const retry = el('button', { className: 'e-btn so-banner__retry', text: 'Retry', attrs: { type: 'button' } });
    retry.addEventListener('click', () => again.click());
    const text = el('div', { className: 'so-banner__text' });
    text.append(
      el('strong', { text: 'The structured result could not be generated' }),
      el('span', { text: state.message ?? 'The run failed.' }),
      el('span', { className: 'so-banner__hint', text: HINT_TROUBLE })
    );
    banner.append(icon('alert', 20), text, retry);
  };

  const paint = (): void => {
    const state = ctl.state;
    const running = state.phase === 'running';
    const idle = state.phase === 'idle';
    results.hidden = idle;
    metrics.hidden = state.durationMs === undefined || running;
    chips.select(idle ? undefined : chosen);
    chips.setEnabled(!running);
    run.hidden = !running;
    again.hidden = idle || running;
    clear.hidden = idle || running;
    results.setAttribute('aria-busy', String(running));
    paintChip(statusChip(state));
    paintViolations(state);
    paintBanner(state);
    paintJson(state);
    paintResult(state);
    copy.disabled = state.phase !== 'complete';
    if (state.durationMs !== undefined)
      metrics.textContent = `Execution time: ${state.durationMs} ms${state.attempt >= 2 ? ` \u00b7 2 attempts (1 retry)` : ''}`;
  };

  /* ----- Events ----- */
  run.addEventListener('click', () => ctl.stop());
  again.addEventListener('click', () => {
    if (lastExample) start(lastExample);
  });
  clear.addEventListener('click', () => {
    ctl.reset();
  });
  copy.addEventListener('click', () => {
    // Only the validated value is ever copied.
    const value = ctl.state.phase === 'complete' ? ctl.state.value : undefined;
    if (!value) return;
    void navigator.clipboard?.writeText(JSON.stringify(value, null, 2)).then(() => {
      copied.textContent = 'JSON copied to the clipboard';
      copy.replaceChildren(icon('check', 18));
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copied.textContent = '';
        copy.replaceChildren(icon('copy', 18));
      }, 1500);
    });
  });

  const unsubscribe = subscribe(paint);
  paint();

  return () => {
    unsubscribe();
    clearTimeout(copyTimer);
    chips.destroy();
    stopSurface?.();
    root.remove();
  };
}
