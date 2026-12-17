import type { Component } from '../../a2ui/surface';
import { defineComponent } from '../../a2ui/surface';
import { createElement } from '../../dom';

/**
 * The A2UI components of the Structured output sample. Every value is written as a text node (createElement uses
 * textContent), so model text is never parsed as markup.
 */
const el = createElement;
/* Catalog component names must be PascalCase (the renderer rejects kebab-case), so the card kinds are InvoiceSummary, TicketSummary, BookingSummary and InvoiceLineItems. */

const text = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
const STRING = { type: 'string' } as const;

function card(host: HTMLElement, title: string, ready = true): HTMLElement {
  const root = host.appendChild(el('section', { className: 'so-a2ui', attrs: { 'aria-label': title } }));
  root.append(el('h3', { className: 'so-a2ui__title', text: title }));
  if (ready) root.dataset.bkReady = '';
  return root;
}

function facts(root: HTMLElement, rows: [string, unknown][]): void {
  const list = root.appendChild(el('dl', { className: 'so-a2ui__facts' }));
  for (const [label, value] of rows) {
    const item = list.appendChild(el('div', { className: 'so-a2ui__fact' }));
    item.append(el('dt', { text: label }), el('dd', { text: text(value) }));
  }
}

/** A component that shows labelled facts from its props and redraws them on update. */
function factsComponent(title: string, fields: [string, string][], props: Component['props']): Component {
  return {
    props,
    mount: (host, context) => {
      const root = card(host, title);
      const draw = (p: Record<string, unknown>): void => {
        root.querySelector('dl')?.remove();
        facts(
          root,
          fields.map(([label, key]) => [label, p[key]])
        );
      };
      draw(context.props);
      return { update: (next) => draw(next.props), destroy: () => root.remove() };
    }
  };
}

const lineItems: Component = {
  props: {
    invoiceNumber: STRING,
    vendor: STRING,
    currency: STRING,
    total: STRING,
    rows: { type: 'array', required: true }
  },
  mount: (host, context) => {
    const root = card(host, 'Invoice line items');
    const draw = (p: Record<string, unknown>): void => {
      root.querySelectorAll('.so-a2ui__facts, .so-a2ui__table, .so-a2ui__total').forEach((n) => n.remove());
      facts(root, [
        ['Invoice number', p.invoiceNumber],
        ['Vendor', p.vendor]
      ]);
      const table = root.appendChild(el('table', { className: 'so-a2ui__table' }));
      const head = table.appendChild(el('thead')).appendChild(el('tr'));
      for (const h of ['Description', 'Quantity', 'Unit price', 'Line total'])
        head.append(el('th', { text: h, attrs: { scope: 'col' } }));
      const body = table.appendChild(el('tbody'));
      for (const row of (p.rows as Record<string, unknown>[]) ?? []) {
        const tr = body.appendChild(el('tr'));
        tr.append(
          el('td', { text: text(row.description) }),
          el('td', { text: text(row.quantity) }),
          el('td', { text: text(row.unitPrice) }),
          el('td', { text: text(row.lineTotal) })
        );
      }
      root.append(el('p', { className: 'so-a2ui__total', text: `Total ${text(p.total)}` }));
    };
    draw(context.props);
    return { update: (next) => draw(next.props), destroy: () => root.remove() };
  }
};

const structuredComponents: Record<string, Component> = {
  InvoiceSummary: factsComponent(
    'Invoice',
    [
      ['Invoice number', 'invoiceNumber'],
      ['Vendor', 'vendor'],
      ['Due date', 'dueDate'],
      ['Amount', 'amount']
    ],
    { invoiceNumber: STRING, vendor: STRING, dueDate: STRING, amount: STRING }
  ),
  TicketSummary: factsComponent(
    'Support ticket',
    [
      ['Customer', 'customerName'],
      ['Email', 'email'],
      ['Request type', 'requestType'],
      ['Priority', 'priority'],
      ['Summary', 'summary']
    ],
    { customerName: STRING, email: STRING, requestType: STRING, priority: STRING, summary: STRING }
  ),
  BookingSummary: factsComponent(
    'Booking',
    [
      ['Guest', 'guestName'],
      ['Destination', 'destination'],
      ['Check-in', 'checkIn'],
      ['Check-out', 'checkOut'],
      ['Travelers', 'travelers'],
      ['Hotel', 'hotel']
    ],
    {
      guestName: STRING,
      destination: STRING,
      checkIn: STRING,
      checkOut: STRING,
      travelers: { type: 'number' },
      hotel: STRING
    }
  ),
  InvoiceLineItems: lineItems
};

for (const [name, component] of Object.entries(structuredComponents)) defineComponent(name, component);
