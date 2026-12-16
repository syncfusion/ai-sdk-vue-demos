import type { PromptRequestEventArgs, ModelInfo, AIAssistViewModel } from '@syncfusion/ej2-interactive-chat';
import type { AIAssistView } from '@syncfusion/ej2-interactive-chat';
import { mountAssistView } from '../framework/controls';

import { createElement } from '../dom';
import { describeError } from '../sdk/bridge';
import { onThemeChange, resolvedTheme } from '../theme';
import type { SeededTurn } from './message-models';
import { toPromptModels } from './message-models';

const schemeOf = (): string => (resolvedTheme() === 'dark' ? 'Dark' : 'Light');

/**
 * Everything a sample hands to the shared conversation surface.
 *
 * The sample supplies content only; the wrapper owns the AI Assist View instance so
 * the five samples share one integration instead of five copies.
 */
export interface ChatViewOptions {
  /** Seeded transcript shown when the sample opens. */
  turns: readonly SeededTurn[];
  placeholder: string;
  suggestions?: readonly (string | { label: string; prompt: string })[];
  suggestionsHeader?: string;
  /** Models for the picker. Without them the picker is hidden. */
  models?: readonly ModelInfo[];
  /** Decides the reply to a submitted prompt, through `args.responseWriter`. */
  respond: (args: PromptRequestEventArgs) => void | Promise<void>;
  /** Runs once the component is mounted, for host-side calls such as `setUsageLimit`. */
  onMount?: (view: AIAssistView) => void;
  /** Extra component options a sample needs at construction, such as `uiTemplates`. */
  componentOptions?: AIAssistViewModel;
  /** Stop pressed on the response `messageId`. */
  onStop?: (messageId: string | undefined) => void;
}

export interface ChatView {
  /** The mounted component, for diagnostics readouts. */
  assistView: AIAssistView;
  destroy(): void;
}

/**
 * Keeps the thumbs buttons in step with the reaction state. While the thumbs-down feedback form is open the
 * component has not stored the rating yet, so the button would look unselected; this marks it selected and
 * clears thumbs-up. Selected state is shown through `aria-pressed` and the `is-reaction-selected` class.
 */
export function syncReactionState(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.e-assist-message[data-role="assistant"]').forEach((message) => {
    const up = message.querySelector<HTMLElement>('[data-assist-action="feedback-positive"]');
    const down = message.querySelector<HTMLElement>('[data-assist-action="feedback-negative"]');
    if (!up || !down) return;
    const formOpen = !!message.querySelector('.e-assist-feedback');
    const downOn = formOpen || down.getAttribute('aria-pressed') === 'true';
    const upOn = !downOn && up.getAttribute('aria-pressed') === 'true';
    if (down.getAttribute('aria-pressed') !== String(downOn)) down.setAttribute('aria-pressed', String(downOn));
    if (up.getAttribute('aria-pressed') !== String(upOn)) up.setAttribute('aria-pressed', String(upOn));
    down.classList.toggle('is-reaction-selected', downOn);
    up.classList.toggle('is-reaction-selected', upOn);
  });
}

export const MAX_PROMPT_CHARS = 4000;

/** Guards shared by every sample: empty, oversized and overlapping prompts get a readable message instead of a broken run. */
export function checkPrompt(prompt: string | undefined, busy: boolean): string | undefined {
  if (!prompt || !prompt.trim()) return 'Enter a prompt first. An empty request was not sent.';
  if (prompt.length > MAX_PROMPT_CHARS)
    return `The prompt is ${prompt.length} characters; the limit is ${MAX_PROMPT_CHARS}. Shorten it and send again.`;
  if (busy) return 'A response is still being generated. Wait for it to finish or press Stop, then send again.';
  return undefined;
}

/** Mounts one native AIAssistView inside `host`; the sample's `respond` decides every reply. */
export function createChatView(host: HTMLElement, options: ChatViewOptions): ChatView {
  const frame = createElement('div', { className: 'sample-chat-frame' });
  host.append(frame);

  let inFlight = false;
  const control = mountAssistView(frame, {
    layout: 'Embedded',
    colorScheme: schemeOf(),
    showHeader: false,
    showConversationHistory: false,
    showClearButton: false,
    showDisclaimer: false,
    prompts: toPromptModels(options.turns),
    promptPlaceholder: options.placeholder,
    promptSuggestions: options.suggestions
      ? options.suggestions.map((s) => (typeof s === 'string' ? s : { label: s.label, prompt: s.prompt }))
      : [],
    promptSuggestionsHeader: options.suggestionsHeader ?? '',
    models: options.models ? options.models.map((model) => ({ ...model })) : [],
    ...options.componentOptions,
    attachmentSettings: { allowedFileTypes: '.csv,.txt,.md,.json' },
    stopRespondingClick: (args) => {
      options.onStop?.(args.messageId);
    },
    promptRequest: (args) => {
      const problem = checkPrompt(args.prompt, inFlight);
      if (problem) {
        args.responseWriter?.failResponse(problem);
        return;
      }
      inFlight = true;
      void Promise.resolve(options.respond(args))
        .catch((error: unknown) => {
          args.responseWriter?.failResponse(describeError(error));
        })
        .finally(() => {
          inFlight = false;
        });
    }
  });

  const assistView = control.instance;
  const container = assistView.element;
  const observer = new MutationObserver(() => syncReactionState(container));
  observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  // The component reads its colour scheme from this property, not from the page's theme class, so follow the theme.
  const offTheme = onThemeChange(() => {
    assistView.colorScheme = schemeOf();
  });
  options.onMount?.(assistView);

  let mounted = true;
  return {
    assistView,
    destroy: () => {
      if (mounted) {
        mounted = false;
        observer.disconnect();
        offTheme();
        control.destroy();
      }
      frame.remove();
    }
  };
}
