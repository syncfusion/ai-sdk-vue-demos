import type { SidebarSection } from '../chat/replies';
import { createElement } from '../dom';

/**
 * The page's collapsible right-hand panel: one section per entry a sample contributes (settings, scenario, run
 * details). The open state is remembered per browser; storage that throws only costs the memory, never the panel.
 */
const STORAGE_KEY = 'sample-sidebar.open';
const WIDE_QUERY = '(min-width: 1200px)';

export interface SampleSidebar {
  element: HTMLElement;
  toggleButton: HTMLButtonElement;
  destroy(): void;
}

const readOpen = (): boolean => {
  // Below the wide breakpoint the panel is an overlay on the chat, so it always starts closed.
  if (!window.matchMedia(WIDE_QUERY).matches) return false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    /* storage off: use the default */
  }
  return true;
};
const saveOpen = (open: boolean): void => {
  try {
    localStorage.setItem(STORAGE_KEY, open ? '1' : '0');
  } catch {
    /* storage off: in memory only */
  }
};

/** `layout` is the grid that holds the chat and this panel; it gets `is-sidebar-collapsed` while the panel is closed. */
export function createSampleSidebar(sections: readonly SidebarSection[], layout: HTMLElement): SampleSidebar {
  const element = createElement('aside', {
    className: 'sample-sidebar',
    id: `sample-sidebar-${sections.map((s) => s.id).join('-')}`,
    attrs: { 'aria-label': sections.find((s) => s.label)?.label ?? 'Settings and run details' }
  });
  const label = sections.find((s) => s.label)?.label ?? 'Settings and run details';
  const toggleButton = createElement('button', {
    className: 'sample-sidebar__toggle e-btn e-flat',
    attrs: {
      type: 'button',
      'aria-label': `Toggle ${label.toLowerCase()} sidebar`,
      title: label,
      'aria-controls': element.id
    }
  });

  toggleButton.append(
    createElement('span', {
      className: `e-icons ${sections.find((s) => s.icon)?.icon ?? 'e-settings'}`,
      attrs: { 'aria-hidden': 'true' }
    })
  );

  const setOpen = (open: boolean): void => {
    element.hidden = !open;
    layout.classList.toggle('is-sidebar-collapsed', !open);
    toggleButton.setAttribute('aria-expanded', String(open));
  };
  // On narrow screens the panel covers the chat, so Escape closes it and returns focus to the toggle.
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || window.matchMedia(WIDE_QUERY).matches) return;
    setOpen(false);
    toggleButton.focus();
  });
  const toggle = (): void => {
    const open = element.hidden;
    setOpen(open);
    saveOpen(open);
  };
  toggleButton.addEventListener('click', toggle);
  setOpen(readOpen());

  const teardowns = sections.map((section) => {
    const wrap = createElement('section', {
      className: 'sample-sidebar__section',
      attrs: { 'data-section': section.id }
    });
    if (section.title) wrap.append(createElement('h2', { className: 'sample-sidebar__title', text: section.title }));
    const body = createElement('div', { className: 'sample-sidebar__body' });
    wrap.append(body);
    element.append(wrap);
    return section.mount(body, { reveal: () => setOpen(true), isOpen: () => !element.hidden, toggle });
  });

  return { element, toggleButton, destroy: () => teardowns.forEach((t) => t()) };
}
