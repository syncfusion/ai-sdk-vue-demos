import { getConnection, isProxyReachable, ONLINE_DEMO } from '../sdk/model-mode';
import { themeChoice } from '../theme';
import type { ItemModel, MenuEventArgs } from '@syncfusion/ej2-splitbuttons';
import { icon } from './icons';

export const themeItems: ItemModel[] = [
  { id: 'light', text: 'Light' }, { id: 'dark', text: 'Dark' }, { id: 'system', text: 'System' }
];

export function markTheme(args: MenuEventArgs): void {
  const selected = args.item.id === themeChoice();
  args.element.classList.toggle('is-selected', selected);
  args.element.setAttribute('aria-checked', String(selected));
  args.element.setAttribute('role', 'menuitemradio');
}

export const themeContent = (): string => icon('contrast', 18).outerHTML + '<span class="app-header__label">Theme</span>';

export function providerState() {
  const connection = getConnection();
  const reachable = isProxyReachable();
  const label = connection.connected ? `${connection.provider} connected` : ONLINE_DEMO ? (reachable ? 'Connecting…' : 'AI service unavailable') : 'Connect AI provider';
  const text = document.createElement('span');
  text.textContent = label;
  const start = icon(connection.connected ? 'check' : 'plug', connection.connected ? 16 : 18).outerHTML;
  const end = connection.connected && !ONLINE_DEMO ? icon('expand_more', 16).outerHTML : '';
  return {
    label, connected: connection.connected, disabled: !reachable, online: ONLINE_DEMO,
    title: reachable ? label : 'Run the sample locally with npm start to connect a provider.',
    content: start + text.outerHTML + end
  };
}

export const logoRects = [[16, 58], [101, 58], [16, 143], [101, 143], [16, 228], [101, 228], [186, 228]];
