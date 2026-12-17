import { Button } from '@syncfusion/ej2-buttons';

import type { RunRecord } from '@syncfusion/ai-contract';
import type { SfRunner } from '@syncfusion/ai-core';

import { icon } from '../../components/icons';
import { createPromptChips } from '../../components/prompt-chips';
import { createRunActions } from '../../components/run-actions';
import { createElement } from '../../dom';
import { describeError, describeFailure } from '../../sdk/bridge';
import { onConnectionChange } from '../../sdk/model-mode';
import { consumeRun } from '../../sdk/run-events';
import { renderAnswer } from './answer-render';
import type { GenerationSettings } from './generation';
import { STARTER_PROMPTS } from './generation';
import { estimateTokens, finalMetrics, finalText, metricsText, tokensPerSecond } from './stream-metrics';

export interface StreamPanelDeps {
  runner: () => SfRunner;
  settings: () => GenerationSettings;
  /** Opens the provider connection dialog; offered when a provider error looks like a connection problem. */
  openSettings: () => void;
}

export interface StreamPanel {
  element: HTMLElement;
  /** Starts a run for `prompt`. Resolves when the run has ended. */
  stream(prompt: string): Promise<void>;
  /** Stops the run in progress, if any. */
  stop(): void;
  /** Repaints the status strip after the Settings tab changed the response mode. */
  refresh(): void;
  destroy(): void;
}

type State = 'idle' | 'running' | 'completed' | 'stopped' | 'failed';

const BADGE: Record<State, { text: string; tone: 'neutral' | 'active' | 'success' | 'warning' | 'error' }> = {
  idle: { text: '', tone: 'neutral' },
  running: { text: '', tone: 'active' },
  completed: { text: 'Completed', tone: 'success' },
  stopped: { text: 'Stopped', tone: 'warning' },
  failed: { text: 'Failed', tone: 'error' }
};

/** Screen readers hear the stream status at most once a second, not once per chunk. */
const ANNOUNCE_MS = 1000;

/** A Syncfusion Button. The icon and label are built as DOM nodes first; `appendTo` keeps them. */
const syncButton = (b: HTMLButtonElement, cssClass = ''): HTMLButtonElement => {
  new Button({ cssClass }).appendTo(b);
  return b;
};
const button = (
  className: string,
  label: string,
  iconName: Parameters<typeof icon>[0],
  cssClass = ''
): HTMLButtonElement => {
  const b = createElement('button', { className, attrs: { type: 'button' } });
  b.append(icon(iconName, 18), createElement('span', { text: label }));
  return syncButton(b, cssClass);
};

/**
 * The Demo tab of Generation and streaming (no AI Assist View): a status strip, one prompt and one answer, and a row of
 * prompt chips. Choosing a chip streams its prompt at once; each run replaces the previous answer.
 */
export function createStreamPanel(deps: StreamPanelDeps): StreamPanel {
  const root = createElement('section', { className: 'gen', attrs: { 'aria-label': 'Streaming demo' } });

  /* ---- Status: result badge and live numbers, shown once a run has started ---- */
  const badge = createElement('span', { className: 'gen-badge' });
  const metrics = createElement('span', { className: 'gen-metrics', attrs: { 'aria-hidden': 'true' } });
  const live = createElement('span', { className: 'wf-sr-only', attrs: { role: 'status', 'aria-live': 'polite' } });
  const status = createElement('div', { className: 'gen-status-row' });
  status.append(badge, metrics, live);

  /* ---- Actions (same as the other samples): Stop while running, then Run again and Clear ---- */
  const {
    element: actions,
    stop: stopButton,
    again: againButton,
    clear,
    copy
  } = createRunActions('gen', { copy: true });

  /* ---- Thread: prompt echo, answer, error ---- */
  const thread = createElement('div', { className: 'gen-thread' });

  /* ---- Prompt chips: the only way to start a run ---- */
  const chips = createPromptChips({
    label: 'Example prompts',
    chips: STARTER_PROMPTS,
    className: 'gen-chips',
    onSelect: (chip) => void stream(chip.prompt)
  });
  const composer = createElement('div', { className: 'gen-composer' });
  const composerHead = createElement('div', { className: 'gen-composer__head' });
  composerHead.append(createElement('p', { className: 'gen-composer__label', text: 'Select a request' }), actions);
  composer.append(composerHead, chips.element, status);

  // The prompts come first: they are the one obvious action, so they sit above the conversation.
  root.append(composer, thread);

  /* ---- State ---- */
  let state: State = 'idle';
  let controller: AbortController | undefined;
  let lastPrompt = '';
  let runBuffered = false;
  let chunks = 0;
  let chars = 0;
  let started = 0;
  let answerText = '';
  let metricsLine = '';
  let announceAt = 0;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let destroyed = false;
  let userBubble: HTMLElement | undefined;
  let answerCard: HTMLElement | undefined;
  let answerLabel: HTMLElement | undefined;
  let answerBody: HTMLElement | undefined;

  const isRunning = (): boolean => state === 'running';
  /** The selected response mode; a run in progress keeps the mode it started with. */
  const isBuffered = (): boolean => (isRunning() ? runBuffered : deps.settings().mode === 'buffered');

  /* ---- Announcements ---- */
  const announceNow = (text: string): void => {
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = undefined;
    announceAt = Date.now();
    live.textContent = text;
  };
  const announce = (text: string): void => {
    const wait = announceAt + ANNOUNCE_MS - Date.now();
    if (wait <= 0) return announceNow(text);
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => announceNow(text), wait);
  };

  /* ---- Strip ---- */
  const modeText = (): string => `${isBuffered() ? 'Buffered' : 'Streaming'} mode active`;
  const statusText = (): string => {
    switch (state) {
      case 'idle':
        return modeText();
      case 'running':
        return isBuffered() ? 'Buffered: waiting for the full answer' : `Streaming active \u00b7 ${metricsLine}`;
      case 'stopped':
        return `Stopped${metricsLine ? ` ${metricsLine}` : ''}`;
      default:
        return `${BADGE[state].text}${metricsLine ? ` \u00b7 ${metricsLine}` : ''}`;
    }
  };

  const paintStrip = (): void => {
    const b = BADGE[state];
    badge.textContent = b.text;
    badge.hidden = state === 'idle' || state === 'running';
    badge.dataset.tone = b.tone;
    badge.dataset.state = state;
    metrics.textContent =
      state === 'idle' ? '' : state === 'running' && isBuffered() ? 'Waiting for the full answer' : metricsLine;
    status.hidden = state === 'idle';
    stopButton.hidden = !isRunning();
    againButton.hidden = state === 'idle' || isRunning();
    againButton.disabled = !lastPrompt;
    clear.hidden = state === 'idle' || isRunning();
    copy!.hidden = state === 'idle' || isRunning();
    copy!.disabled = !answerText;
    chips.setEnabled(!isRunning());
    root.dataset.state = state;
  };

  const setState = (next: State): void => {
    const hadFocus = document.activeElement === stopButton;
    state = next;
    paintStrip();
    if (hadFocus && !isRunning() && !againButton.disabled) againButton.focus();
    if (isRunning()) {
      ticker ??= setInterval(() => announce(statusText()), ANNOUNCE_MS);
    } else if (ticker) {
      clearInterval(ticker);
      ticker = undefined;
    }
    announceNow(statusText());
  };

  /* ---- Thread ---- */
  const resetThread = (): void => {
    thread.replaceChildren();
    userBubble = answerCard = answerLabel = answerBody = undefined;
  };

  const startThread = (prompt: string): void => {
    userBubble = createElement('div', { className: 'gen-user' });
    userBubble.append(createElement('p', { className: 'gen-user__text', text: prompt }));
    answerCard = createElement('div', { className: 'gen-assistant', attrs: { 'aria-busy': 'true' } });
    answerLabel = createElement('div', { className: 'gen-assistant__label' });
    answerBody = createElement('div', { className: 'gen-answer' });
    answerCard.append(answerLabel, answerBody);
    thread.replaceChildren(userBubble, answerCard);
    paintLabel();
    showThinking();
  };

  const paintLabel = (): void => {
    if (!answerLabel) return;
    // Only the chunk count, and it stays after the stream ends; a buffered answer has no chunks to count.
    const show = !isBuffered() && chunks > 0;
    answerLabel.hidden = !show;
    answerLabel.replaceChildren(...(show ? [createElement('span', { text: `Chunks: ${chunks}` })] : []));
  };

  /** Typing dots while a streamed run waits for its first piece; skeleton lines while a buffered run waits for the whole answer. */
  const showThinking = (): void => {
    if (!answerBody) return;
    if (isBuffered()) {
      const lines = createElement('div', { className: 'gen-skeleton', attrs: { 'aria-hidden': 'true' } });
      lines.append(
        ...[92, 100, 64].map((w) => {
          const l = createElement('span', { className: 'gen-skeleton__line' });
          l.style.width = `${w}%`;
          return l;
        })
      );
      answerBody.replaceChildren(lines);
    } else {
      const dots = createElement('span', { className: 'gen-typing', attrs: { 'aria-hidden': 'true' } });
      dots.append(createElement('span'), createElement('span'), createElement('span'));
      answerBody.replaceChildren(dots);
    }
  };

  const paintAnswer = (withCaret: boolean): void => {
    if (!answerBody) return;
    const stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48;
    renderAnswer(answerBody, answerText);
    if (withCaret) {
      const caret = createElement('span', { className: 'gen-caret', attrs: { 'aria-hidden': 'true' } });
      (answerBody.lastElementChild?.matches('p, li, pre') ? answerBody.lastElementChild : answerBody).append(caret);
    }
    if (stick) thread.scrollTop = thread.scrollHeight;
  };

  const showError = (message: string): void => {
    const card = createElement('div', { className: 'gen-error', attrs: { role: 'alert' } });
    const head = createElement('div', { className: 'gen-error__head' });
    head.append(icon('error', 18), createElement('span', { text: message.replace(/^\u26a0\s*/, '') }));
    const actions = createElement('div', { className: 'gen-error__actions' });
    const retry = button('gen-btn', 'Retry', 'refresh', 'e-primary');
    retry.addEventListener('click', () => void stream(lastPrompt));
    actions.append(retry);
    if (/Authentication failed|currently unavailable/i.test(message)) {
      const settings = syncButton(
        createElement('button', { className: 'gen-btn', text: 'Connect AI provider', attrs: { type: 'button' } })
      );
      settings.addEventListener('click', deps.openSettings);
      actions.append(settings);
    }
    card.append(head, actions);
    answerCard?.append(card);
    answerCard?.classList.add('is-error');
    if (!answerText && answerBody) answerBody.replaceChildren();
  };

  /* ---- Run ---- */
  async function stream(prompt: string): Promise<void> {
    const text = prompt.trim();
    if (isRunning() || !text) return;
    const run = new AbortController();
    controller = run;
    lastPrompt = text;
    runBuffered = deps.settings().mode === 'buffered';
    answerText = '';
    metricsLine = '';
    chunks = 0;
    chars = 0;
    started = performance.now();
    startThread(text);
    chips.select(STARTER_PROMPTS.find((c) => c.prompt === text)?.id);
    setState('running');
    if (!isBuffered()) {
      metricsLine = '0 tokens/sec \u00b7 \u22480 tokens';
      paintStrip();
    }

    let ended: State = 'completed';
    try {
      const runner = deps.runner();
      let record: RunRecord | undefined;
      if (!isBuffered()) {
        record = await consumeRun(runner.runStreaming(text, { abortSignal: run.signal }), undefined, {
          onText: (delta) => {
            if (run.signal.aborted || destroyed) return;
            chunks += 1;
            chars += delta.length;
            answerText += delta;
            const tokens = estimateTokens(chars);
            metricsLine = `${tokensPerSecond(tokens, performance.now() - started)} tokens/sec \u00b7 \u2248${tokens} tokens`;
            paintAnswer(true);
            paintLabel();
            metrics.textContent = metricsLine;
          }
        });
      } else {
        for await (const update of runner.run(text, { abortSignal: run.signal })) record = update;
      }
      if (destroyed) return;
      if (run.signal.aborted || record?.status === 'cancelled') {
        ended = 'stopped';
        metricsLine = isBuffered() ? '' : `after chunk ${chunks}`;
      } else if (record?.status === 'completed') {
        if (isBuffered()) answerText = finalText(record);
        metricsLine = metricsText(finalMetrics(record));
      } else {
        ended = 'failed';
        showError(record ? describeFailure(record) : describeError(new Error('failed')));
        metricsLine = '';
      }
    } catch (error) {
      if (destroyed) return;
      ended = run.signal.aborted ? 'stopped' : 'failed';
      if (ended === 'failed') showError(describeError(error));
      else metricsLine = isBuffered() ? '' : `after chunk ${chunks}`;
    } finally {
      if (controller === run) controller = undefined;
    }
    if (destroyed) return;
    answerCard?.removeAttribute('aria-busy');
    if (answerText) paintAnswer(false);
    else if (ended === 'stopped')
      answerBody?.replaceChildren(
        createElement('p', { className: 'gen-answer__empty', text: 'Stopped before any text arrived.' })
      );
    setState(ended);
    paintLabel();
  }

  /* ---- Events ---- */
  stopButton.addEventListener('click', () => stop());
  againButton.addEventListener('click', () => void stream(lastPrompt));
  clear.addEventListener('click', () => {
    if (isRunning()) return;
    answerText = '';
    metricsLine = '';
    chunks = 0;
    resetThread();
    chips.select(undefined);
    state = 'idle';
    paintStrip();
    announceNow('Conversation cleared.');
  });
  copy!.addEventListener('click', () => {
    if (!answerText) return;
    void navigator.clipboard?.writeText(answerText).then(() => announceNow('Response copied.'));
  });
  // Escape stops a run in progress.
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isRunning()) stop();
  });

  function stop(): void {
    controller?.abort();
  }

  // A new provider (or Disconnect) changes the model behind the runner: end the run; the next Stream uses the new one.
  const unsubscribe = onConnectionChange(() => {
    if (isRunning()) stop();
    paintStrip();
  });

  paintStrip();

  return {
    element: root,
    stream,
    stop,
    refresh: paintStrip,
    destroy: () => {
      destroyed = true;
      controller?.abort();
      unsubscribe();
      chips.destroy();
      if (ticker) clearInterval(ticker);
      if (announceTimer) clearTimeout(announceTimer);
      root.remove();
    }
  };
}
