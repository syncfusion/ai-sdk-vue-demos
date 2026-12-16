import { writeRoute } from '../../../router';
import type { Bank } from '../domain/bank';
import { last4 } from '../domain/models';
import { stripSeparators } from '../domain/rules';
import { h, initials } from './dom';
import type { PageId } from './pages';
import { createPages } from './pages';

/**
 * The App tab: the banking app the assistant works for. Its pages read the same bank as the assistant, so a transfer or a
 * contact change made in the chat shows up here at once. A page has its own route: `#/<sample>/app/<page>`.
 */
const NAV: { id: PageId; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'e-home' },
  { id: 'send', label: 'Send', icon: 'e-export' },
  { id: 'receive', label: 'Receive', icon: 'e-import' },
  { id: 'contacts', label: 'Contacts', icon: 'e-people' },
  { id: 'history', label: 'History', icon: 'e-clock' }
];
const isPage = (value: string): value is PageId => NAV.some((n) => n.id === value);

export interface BankingApp {
  element: HTMLElement;
  show(sub: string): void;
  destroy(): void;
}

export function createBankingApp(bank: Bank, sampleId: string): BankingApp {
  const element = h('div', 'bkapp');

  const nav = h('nav', 'bkapp__nav', null, { 'aria-label': 'Banking' });
  const holder = bank.account.holderName;
  const who = h('div', 'bkapp__who');
  who.append(h('strong', '', holder), h('small', '', `Account ${last4(stripSeparators(bank.account.accountNumber))}`));
  const user = h('div', 'bkapp__user');
  user.append(h('span', 'bk-avatar', initials(holder), { 'aria-hidden': 'true' }), who);
  nav.append(user);
  const links = NAV.map((n) => {
    const link = h('a', 'bkapp__link', null, { href: `#/${sampleId}/app/${n.id}` });
    link.append(h('span', `e-icons ${n.icon}`, null, { 'aria-hidden': 'true' }), h('span', '', n.label));
    nav.append(link);
    return link;
  });

  const main = h('main', 'bkapp__main');
  const pages = createPages(bank, (view) =>
    view === 'assistant' ? writeRoute(sampleId, 'demo') : writeRoute(sampleId, 'app', view)
  );
  main.append(...Object.values(pages).map((p) => p.element));
  element.append(nav, main);

  const show = (sub: string): void => {
    const view = isPage(sub) ? sub : 'home';
    for (const [id, p] of Object.entries(pages)) p.element.hidden = id !== view;
    links.forEach((l, i) => {
      if (NAV[i].id === view) l.setAttribute('aria-current', 'page');
      else l.removeAttribute('aria-current');
    });
    pages[view].refresh();
    main.scrollTop = 0;
  };
  show('home');

  return { element, show, destroy: () => element.remove() };
}
