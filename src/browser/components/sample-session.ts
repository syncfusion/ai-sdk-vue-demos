import type { AIAssistView } from '@syncfusion/ej2-interactive-chat';
import { createChatView } from '../chat/chat-view';
import { createElement } from '../dom';
import { captureScroll } from '../samples/generation/generation';
import type { SampleTab } from '../router';
import type { SampleDefinition } from '../samples';
import { renderOptions } from './options';
import { createSampleSidebar } from './sample-sidebar';
import { loadSampleSource, renderApiPanel, renderSourcePanel } from './sample-tabs';

export interface SampleSession {
  /** The sample's Settings form; the page places it in the overlay (desktop) or the Settings panel (narrow). */
  optionsElement: HTMLElement;
  show(tab: SampleTab, sub: string): void;
  destroy(): void;
}

/** Connects the SDK sample runtime and its rendered evidence to the framework's panel hosts. */
export function mountSample(sample: SampleDefinition, panels: Record<SampleTab, HTMLElement>, sidebarSlot: HTMLElement): SampleSession {
  const scripted = sample.chat.create();
  const chatHost = createElement('div', { className: 'sample-page__chat' });
  chatHost.append(...(scripted.infoCards ?? []));
  panels.demo.append(chatHost);

  let view: AIAssistView | undefined;
  const restoreScroll = captureScroll();
  const teardownDemo = scripted.mountDemo?.(chatHost);
  const chat = teardownDemo ? undefined : createChatView(chatHost, {
    turns: scripted.turns,
    models: scripted.models,
    placeholder: sample.chat.placeholder,
    suggestions: sample.chat.suggestions,
    suggestionsHeader: sample.chat.suggestionsHeader,
    componentOptions: scripted.componentOptions,
    onStop: scripted.onStop,
    respond: (args) => view ? scripted.respond(args, view) : undefined,
    onMount: (mounted) => {
      view = mounted;
      scripted.onMount?.(mounted);
    }
  });
  if (scripted.appTab) panels.app.append(scripted.appTab.element);
  if (scripted.extraTab) panels.timeline.append(scripted.extraTab.element);
  const options = scripted.options ? renderOptions(scripted.options) : undefined;
  const optionsElement = options?.element ?? createElement('p', { className: 'pg-empty', text: 'This sample has no settings yet.' });

  restoreScroll();
  const scrollFrame = requestAnimationFrame(() => {
    restoreScroll();
    if (!document.querySelector('.app-main')?.scrollTop && window.scrollY) window.scrollTo(0, 0);
  });

  const sidebar = scripted.sidebar?.length ? createSampleSidebar(scripted.sidebar, panels.demo) : undefined;
  if (sidebar) {
    panels.demo.classList.add('has-sidebar');
    panels.demo.append(sidebar.element);
    sidebarSlot.append(sidebar.toggleButton);
  }
  let source: ReturnType<typeof loadSampleSource> | undefined;
  let destroyed = false;

  return {
    optionsElement,
    show(tab, sub) {
      if (sidebar) sidebar.toggleButton.hidden = tab !== 'demo';
      if (tab === 'app') scripted.onAppRoute?.(sub);
      if (tab === 'demo') scripted.onRoute?.(sub);
      if ((tab === 'code' || tab === 'api') && !panels[tab].childElementCount) {
        const panel = panels[tab];
        panel.append(createElement('p', { className: 'pg-empty', text: 'Loading…' }));
        source ??= loadSampleSource(sample.folder ?? sample.id);
        void source.then((files) => {
          if (!destroyed) panel.replaceChildren(tab === 'code' ? renderSourcePanel(files) : renderApiPanel(files));
        }).catch(() => {
          source = undefined;
          if (!destroyed) panel.replaceChildren(createElement('p', { className: 'pg-empty', text: 'Could not load the sample files.' }));
        });
      }
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(scrollFrame);
      options?.destroy();
      sidebar?.destroy();
      scripted.onDestroy?.();
      teardownDemo?.();
      chat?.destroy();
    }
  };
}
