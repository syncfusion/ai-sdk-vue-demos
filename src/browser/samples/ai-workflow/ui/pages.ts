import { QRCodeGenerator } from '@syncfusion/ej2-barcode-generator';

import { icon } from '../../../components/icons';
import type { Bank } from '../domain/bank';
import type { Transaction } from '../domain/models';
import { STATUS_TEXT, formatMoney, last4, toCents } from '../domain/models';
import { stripSeparators } from '../domain/rules';
import { button, facts, h, initials, plainDate } from './dom';

/**
 * The five banking pages. They read the bank directly and redraw on its change event, so a transfer or contact
 * change made by the assistant shows up here at once. Every rule (limits, statuses) comes from the bank.
 */
export type PageId = 'home' | 'send' | 'receive' | 'contacts' | 'history';
export interface Page {
  element: HTMLElement;
  refresh(): void;
}

const masked = (account: string): string => last4(stripSeparators(account));

function txRow(t: Transaction): HTMLElement {
  const row = h('li', 'bk-row');
  row.append(
    h('span', t.amount < 0 ? 'bk-tx-icon' : 'bk-tx-icon is-credit', t.merchant.charAt(0).toUpperCase(), {
      'aria-hidden': 'true'
    })
  );
  const main = h('div', 'bk-row__main');
  main.append(
    h('span', 'bk-row__name', t.merchant),
    h('span', 'bk-row__sub', `${plainDate(t.timestamp)} · ${t.category}${t.status === 'Pending' ? ' · Pending' : ''}`)
  );
  row.append(
    main,
    h('span', t.amount < 0 ? 'bk-row__amount' : 'bk-row__amount is-credit', formatMoney(t.amount, true))
  );
  return row;
}

function page(title: string, render: (body: HTMLElement) => void, className = ''): Page {
  const element = h('section', `bk-page ${className}`.trim(), null, { 'aria-label': title });
  const heading = h('h2', 'bk-sr-only', title);
  const body = h('div', 'bk-page__body');
  element.append(heading, body);
  const refresh = (): void => {
    body.replaceChildren();
    render(body);
  };
  refresh();
  return { element, refresh };
}

export function createPages(bank: Bank, go: (page: PageId | 'assistant') => void): Record<PageId, Page> {
  let balanceHidden = false;
  const home = page('Home', (body) => {
    const limit = bank.dailyLimit();
    const balance = h('section', 'bk-card bk-balance', null, { 'aria-label': 'Account balance' });
    const amount = h('strong', '', balanceHidden ? '$ ••••••' : formatMoney(bank.account.balance), {
      'aria-live': 'polite'
    });
    // Updated in place: a refresh would rebuild the button and drop keyboard focus.
    const paintToggle = (): void => {
      amount.textContent = balanceHidden ? '$ ••••••' : formatMoney(bank.account.balance);
      toggle.textContent = balanceHidden ? 'Show' : 'Hide';
      toggle.setAttribute('aria-pressed', String(balanceHidden));
      toggle.setAttribute('aria-label', balanceHidden ? 'Show balance' : 'Hide balance');
    };
    const toggle = button('', 'bk-balance__toggle', () => {
      balanceHidden = !balanceHidden;
      paintToggle();
    });
    paintToggle();
    const top = h('div', 'bk-balance__top');
    top.append(h('span', '', 'Available balance'));
    const row = h('div', 'bk-balance__amount');
    row.append(amount, toggle);
    const bottom = h('div', 'bk-balance__bottom');
    const active = h('span', 'bk-active');
    active.append(h('i', '', null, { 'aria-hidden': 'true' }), document.createTextNode('Active'));
    bottom.append(h('span', '', `Account ${masked(bank.account.accountNumber)}`), active);
    balance.append(
      top,
      row,
      bottom,
      h('p', 'bk-note', `Daily transfer limit ${formatMoney(limit.limit)} · ${formatMoney(limit.remaining)} left today`)
    );

    const actions = h('div', 'bk-actions');
    for (const [label, icon, target] of [
      ['Send', 'e-export', 'send'],
      ['Receive', 'e-import', 'receive'],
      ['History', 'e-clock', 'history'],
      ['Ask the assistant', 'e-comment-show', 'assistant']
    ] as const) {
      const tile = h('button', 'bk-action', null, { type: 'button' });
      tile.append(h('span', `e-icons ${icon}`, null, { 'aria-hidden': 'true' }), h('span', '', label));
      tile.addEventListener('click', () => go(target));
      actions.append(tile);
    }

    const recent = h('section', 'bk-card', null, { 'aria-label': 'Recent transactions' });
    const head = h('div', 'bk-card__head');
    head.append(
      h('div', 'bk-card__title', 'Recent transactions'),
      button('See all', 'e-btn e-flat bk-link', () => go('history'))
    );
    const list = h('ul', 'bk-rows');
    bank.transactions.slice(0, 5).forEach((t) => list.append(txRow(t)));
    recent.append(head, list);
    body.append(balance, actions, recent);
  });

  // Manual transfer: the same bank checks the assistant uses. The form keeps what was typed when the page redraws.
  let sendMessage = '';
  let sending = false;
  /** The chosen recipient's contact id; '' is a new contact whose account and name are typed. */
  let selectedContact = '';
  const draft = { account: '', name: '', amount: '', note: '' };
  const sendTo = (id: string): void => {
    selectedContact = id;
    go('send');
  };
  const grouped = (digits: string): string => digits.replace(/\D/g, '').replace(/(.{4})(?=.)/g, '$1 ');
  const input = (name: string, placeholder: string, extra: Record<string, string> = {}): HTMLInputElement =>
    h('input', 'e-input bk-input', null, {
      type: 'text',
      name,
      placeholder,
      'aria-label': placeholder,
      autocomplete: 'off',
      'data-1p-ignore': '',
      'data-lpignore': 'true',
      ...extra
    });
  const send = page('Send money', (body) => {
    const layout = h('div', 'bk-send');

    const tiles = h('div', 'bk-recipients', null, { role: 'radiogroup', 'aria-label': 'Recent recipients' });
    const paintTiles = (): void =>
      tiles
        .querySelectorAll('button')
        .forEach((b, i, all) => {
        const on = b.dataset.id === selectedContact;
        b.setAttribute('aria-checked', String(on));
        // Roving tabindex: the chosen tile (or the first, when none is chosen) is the one Tab stops on.
        const stop = on || (i === 0 && ![...all].some((t) => t.dataset.id === selectedContact));
        b.tabIndex = stop ? 0 : -1;
      });
    const fresh = h('button', 'bk-recipient', null, { type: 'button', role: 'radio', 'data-id': '' });
    fresh.append(
      h('span', 'bk-recipient__add', '+', { 'aria-hidden': 'true' }),
      h('span', 'bk-recipient__name', 'New Contact'),
      h('span', 'bk-recipient__sub', 'Add details')
    );
    tiles.append(fresh);
    for (const c of bank.contacts) {
      const tile = h('button', 'bk-recipient', null, { type: 'button', role: 'radio', 'data-id': c.id });
      tile.append(
        h('span', 'bk-avatar', initials(c.name), { 'aria-hidden': 'true' }),
        h('span', 'bk-recipient__name', c.name),
        h('span', 'bk-recipient__sub', masked(c.accountNumber)),
        h('span', `bk-recipient__status is-${c.status}`, STATUS_TEXT[c.status])
      );
      tiles.append(tile);
    }
    if (selectedContact && !bank.findContact(selectedContact)) selectedContact = '';

    const form = h('form', 'bk-card bk-form');
    const account = input('send-account', 'Recipient account or mobile number', { inputmode: 'numeric' });
    const name = input('send-name', 'Recipient full name');
    const amount = input('send-amount', 'Transfer amount', { inputmode: 'decimal' });
    const amountError = h('p', 'bk-error', null, { role: 'alert' });
    const amountBox = h('div', 'bk-amount');
    amountBox.append(amount, amountError);
    const note = input('send-note', 'Note / description (optional)', { maxlength: '60' });
    const status = h('p', 'bk-hint', sendMessage, { role: 'status' });
    const paintRecipient = (typed: boolean): void => {
      const c = bank.findContact(selectedContact);
      // A saved contact's number and name can be read, not changed.
      account.disabled = name.disabled = !!c;
      account.value = c ? masked(c.accountNumber) : typed ? draft.account : '';
      name.value = c ? c.name : typed ? draft.name : '';
    };
    paintRecipient(true);
    amount.value = draft.amount;
    note.value = draft.note;
    paintTiles();
    // Arrow keys move the choice along the row (radio-group pattern); Tab leaves the group for the form fields.
    tiles.addEventListener('keydown', (e: KeyboardEvent) => {
      const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
      const all = [...tiles.querySelectorAll<HTMLButtonElement>('button[data-id]')];
      const at = all.findIndex((t) => t === document.activeElement);
      if (at < 0 || !(e.key in keys || e.key === 'Home' || e.key === 'End')) return;
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : Math.min(all.length - 1, Math.max(0, at + keys[e.key]));
      selectedContact = all[next].dataset.id ?? '';
      status.textContent = '';
      paintRecipient(false);
      paintTiles();
      all[next].focus();
    });
    tiles.addEventListener('click', (e) => {
      const tile = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-id]');
      if (!tile) return;
      selectedContact = tile.dataset.id ?? '';
      status.textContent = '';
      paintRecipient(false);
      paintTiles();
    });
    account.addEventListener('input', () => {
      draft.account = account.value;
    });
    name.addEventListener('input', () => {
      draft.name = name.value;
    });
    amount.addEventListener('input', () => {
      draft.amount = amount.value;
      paintAmount();
    });
    note.addEventListener('input', () => {
      draft.note = note.value;
    });

    const balanceRow = h('div', 'bk-balance-row');
    const quick = h('div', 'bk-quick');
    // The most one transfer can be: the balance, or what is left of today's limit, whichever is less.
    const maxCents = (): number => Math.max(0, Math.min(bank.account.balance, bank.dailyLimit().remaining));
    const setAmount = (cents: number): void => {
      amount.value = String(cents / 100);
      draft.amount = amount.value;
      paintAmount();
    };
    const plus = button('+$100', 'e-btn e-outline bk-btn--small', () =>
      setAmount((toCents(amount.value) ?? 0) + 10_000)
    );
    const max = button('MAX', 'e-btn e-outline bk-btn--small', () => setAmount(maxCents()));
    quick.append(plus, max);
    balanceRow.append(
      h(
        'span',
        'bk-muted',
        `Available balance: ${formatMoney(bank.account.balance)} · ${formatMoney(bank.dailyLimit().remaining)} left today`
      ),
      quick
    );
    const secure = h('p', 'bk-lock-note');
    secure.append(
      h('span', 'e-icons e-lock', null, { 'aria-hidden': 'true' }),
      document.createTextNode('Transfers are recorded in this app. No funds move between banks.')
    );
    const submit = button(sending ? 'Sending…' : 'Continue', 'e-btn e-primary bk-btn--wide', undefined, {
      type: 'submit'
    });
    submit.disabled = sending;
    /** The editor says what is wrong at once; +$100 only shows while the new amount would still be allowed. */
    function paintAmount(): void {
      const raw = amount.value.trim();
      const cents = raw === '' ? null : toCents(raw);
      let error = '';
      if (raw !== '') {
        if (cents === null) error = 'Enter an amount with at most two decimals.';
        else if (cents <= 0) error = 'Enter an amount above zero.';
        else if (cents > maxCents()) error = `The most you can send today is ${formatMoney(maxCents())}.`;
      }
      amountError.textContent = error;
      amount.setAttribute('aria-invalid', String(!!error));
      amount.classList.toggle('is-invalid', !!error);
      plus.hidden = !!error || (cents ?? 0) + 10_000 > maxCents();
      max.hidden = maxCents() <= 0;
      submit.disabled = sending || !!error;
    }
    form.append(account, name, amountBox, balanceRow, note, secure, submit, status);
    paintAmount();

    const dialog = h('dialog', 'bk-dialog', null, { 'aria-labelledby': 'bk-confirm-title' });
    const dialogBody = h('div', 'bk-dialog__body');
    const confirmBtn = button('Confirm transfer', 'e-btn e-primary', undefined, { type: 'button' });
    const cancel = button('Cancel', 'e-btn', () => dialog.close(), { type: 'button' });
    const foot = h('div', 'bk-dialog__foot');
    foot.append(cancel, confirmBtn);
    dialog.append(dialogBody, foot);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const cents = toCents(amount.value);
      if (cents === null || amountError.textContent) {
        status.textContent = amountError.textContent || 'Enter an amount with at most two decimals.';
        return;
      }
      const c = bank.findContact(selectedContact);
      if (!c) {
        // A new recipient is saved first, then the same checks as any contact apply. The page redraws with the contact chosen.
        const added = bank.addContact(name.value, account.value);
        if (!added.ok || !added.contact) {
          status.textContent = added.message ?? 'The contact was not added.';
          return;
        }
        selectedContact = added.contact.id;
        draft.account = draft.name = '';
        sendMessage = `${added.contact.name} was saved as a new contact. Check the details and continue.`;
        send.refresh();
        return;
      }
      const check = bank.checkTransfer(c.id, cents);
      if (!check.allowed) {
        status.textContent = check.message ?? 'This transfer is not allowed.';
        return;
      }
      status.textContent = '';
      dialogBody.replaceChildren(
        h('h3', '', 'Confirm transfer', { id: 'bk-confirm-title' }),
        facts([
          ['To', c.name],
          ['Account', masked(c.accountNumber)],
          ['Amount', formatMoney(cents)],
          ['Note', note.value || '—']
        ])
      );
      confirmBtn.onclick = () => {
        dialog.close();
        sending = true;
        sendMessage = '';
        send.refresh();
        void bank
          .transfer({
            contactId: c.id,
            recipientName: c.name,
            recipientAccount: c.accountNumber,
            amount: cents,
            note: note.value,
            idempotencyKey: crypto.randomUUID()
          })
          .then((r) => {
            sendMessage = r.ok ? `Sent ${formatMoney(cents)} to ${c.name}.` : (r.message ?? 'The transfer failed.');
            if (r.ok) {
              draft.amount = '';
              draft.note = '';
            }
          })
          .finally(() => {
            sending = false;
            send.refresh();
          });
      };
      dialog.showModal();
    });
    layout.append(h('h3', 'bk-section-title', 'Recent Recipients'), tiles, form);
    body.append(layout, dialog);
  });

  const receive = page('Receive money', (body) => {
    const a = bank.account;
    /** Clipboard API first; a hidden text box and the copy command when the browser refuses it (no permission, insecure page). */
    const copyText = (text: string, done: () => void): void => {
      const legacy = (): void => {
        const box = h('textarea', 'bk-sr-only', text, { 'aria-hidden': 'true', tabindex: '-1' });
        document.body.append(box);
        box.select();
        try {
          if (document.execCommand('copy')) done();
        } finally {
          box.remove();
        }
      };
      if (!navigator.clipboard) {
        legacy();
        return;
      }
      navigator.clipboard.writeText(text).then(done, legacy);
    };
    const fields: [string, string][] = [
      ['Account Holder', a.holderName],
      ['Account Number', grouped(a.accountNumber)],
      ['Bank Name', a.bankName],
      ['Routing Number', a.routingNumber],
      ['IFSC', a.ifsc],
      ['Account Type', a.accountType]
    ];
    const card = h('section', 'bk-card bk-account', null, { 'aria-label': 'Bank account information' });
    const details = h('div', 'bk-account__details');
    const rows = h('ul', 'bk-rows');
    for (const [label, value] of fields) {
      const row = h('li', 'bk-row');
      const main = h('div', 'bk-row__main');
      main.append(h('span', 'bk-row__sub', label), h('span', 'bk-row__name', value));
      const icon = h('span', 'e-icons e-copy', null, { 'aria-hidden': 'true' });
      const copy = h('button', 'bk-copy', null, {
        type: 'button',
        'aria-label': `Copy ${label}`,
        title: `Copy ${label}`
      });
      copy.append(icon);
      copy.addEventListener('click', () =>
        copyText(value, () => {
          icon.className = 'e-icons e-check';
          setTimeout(() => {
            icon.className = 'e-icons e-copy';
          }, 1500);
        })
      );
      row.append(main, copy);
      rows.append(row);
    }
    const all = h('button', 'e-btn e-outline bk-copyall', null, { type: 'button' });
    const allIcon = h('span', 'e-icons e-copy', null, { 'aria-hidden': 'true' });
    const allText = h('span', '', 'Copy Account Details');
    all.append(allIcon, allText);
    all.addEventListener('click', () =>
      copyText(fields.map(([l, v]) => `${l}: ${v}`).join('\n'), () => {
        allIcon.className = 'e-icons e-check';
        allText.textContent = 'Copied';
        setTimeout(() => {
          allIcon.className = 'e-icons e-copy';
          allText.textContent = 'Copy Account Details';
        }, 1500);
      })
    );
    details.append(rows, all);
    const qrBox = h('div', 'bk-account__qr');
    const qr = h('div', 'bk-qr', null, { role: 'img', 'aria-label': 'QR code with your account details' });
    qrBox.append(qr, h('p', 'bk-qr__caption', `Scan for ${a.holderName}'s bank details`));
    const grid = h('div', 'bk-account__grid');
    grid.append(details, qrBox);
    card.append(h('div', 'bk-card__title bk-card__title--lg', 'Bank Account Information'), grid);
    body.append(card);
    // Drawn once the host has a size (the generator measures it); a hidden page waits until it is shown.
    const sized = new ResizeObserver(() => {
      if (!qr.offsetWidth || qr.childElementCount) return;
      sized.disconnect();
      new QRCodeGenerator({
        value: `bank:${a.bankName};name:${a.holderName};account:${a.accountNumber};routing:${a.routingNumber}`,
        width: '200px',
        height: '200px',
        displayText: { visibility: false }
      }).appendTo(qr);
    });
    sized.observe(qr);
  });

  const field = (text: string, el: HTMLElement): HTMLElement => {
    const l = h('label', 'bk-field');
    l.append(h('span', '', text), el);
    return l;
  };
  let contactMessage = '';
  const contacts = page('Contacts', (body) => {
    const bar = h('div', 'bk-bar');
    const dialog = h('dialog', 'bk-dialog', null, { 'aria-labelledby': 'bk-add-title' });
    bar.append(
      h('span', 'bk-muted', `${bank.contacts.length} contact${bank.contacts.length === 1 ? '' : 's'}`),
      button('New contact', 'e-btn e-primary', () => dialog.showModal())
    );

    const form = h('form', 'bk-dialog__body');
    const name = h('input', 'e-input bk-input', null, {
      type: 'text',
      name: 'contact-name',
      autocomplete: 'off',
      'data-1p-ignore': '',
      'data-lpignore': 'true',
      placeholder: 'Full name',
      required: ''
    });
    const account = h('input', 'e-input bk-input', null, {
      type: 'password',
      inputmode: 'numeric',
      name: 'contact-account',
      autocomplete: 'new-password',
      'data-1p-ignore': '',
      'data-lpignore': 'true',
      placeholder: 'Account number',
      required: ''
    });
    const foot = h('div', 'bk-dialog__foot');
    foot.append(
      button('Cancel', 'e-btn', () => dialog.close(), { type: 'button' }),
      button('Add contact', 'e-btn e-primary', undefined, { type: 'submit' })
    );
    form.append(
      h('h3', '', 'New contact', { id: 'bk-add-title' }),
      field('Name', name),
      field('Account number', account),
      foot
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = bank.addContact(name.value, account.value);
      contactMessage = r.ok
        ? `${r.contact?.name} was added. New contacts can receive up to $1,000.00 a day for 24 hours.`
        : (r.message ?? 'The contact was not added.');
      account.value = '';
      dialog.close();
      contacts.refresh();
    });
    dialog.append(form);

    const list = h('ul', 'bk-rows bk-card');
    for (const c of bank.contacts) {
      const row = h('li', 'bk-row');
      row.append(h('span', 'bk-avatar', initials(c.name), { 'aria-hidden': 'true' }));
      const main = h('div', 'bk-row__main');
      main.append(h('span', 'bk-row__name', c.name), h('span', 'bk-row__sub', masked(c.accountNumber)));
      const actions = h('div', 'bk-row__actions');
      const sendBtn = button('Send', 'e-btn e-outline bk-btn--small', () => sendTo(c.id), {
        'aria-label': `Send money to ${c.name}`
      });
      sendBtn.disabled = c.status !== 'ready';
      const del = button(
        '',
        'e-btn e-flat bk-btn--small bk-icon-btn',
        () => {
          if (!confirm(`Delete ${c.name}? Past transfers stay in your history.`)) return;
          const r = bank.deleteContact(c.id);
          contactMessage = r.ok ? `${c.name} was deleted.` : (r.message ?? '');
          contacts.refresh();
        },
        { 'aria-label': `Delete ${c.name}`, title: `Delete ${c.name}` }
      );
      del.append(icon('delete', 20));
      actions.append(sendBtn, del);
      row.append(main, h('span', `bk-status is-${c.status}`, STATUS_TEXT[c.status]), actions);
      list.append(row);
    }
    body.append(bar, h('p', 'bk-hint', contactMessage, { role: 'status' }), list, dialog);
  });

  let filter = '';
  let kind: 'all' | 'credit' | 'debit' = 'all';
  const history = page(
    'History',
    (body) => {
      bank.refreshHistory();
      const sum = (f: (t: Transaction) => boolean): number =>
        bank.transactions.filter(f).reduce((n, t) => n + Math.abs(t.amount), 0);
      const search = h('input', 'e-input bk-input', null, {
        type: 'search',
        'aria-label': 'Search transactions',
        placeholder: 'Search merchant or category'
      });
      search.value = filter;
      const totals = h('div', 'bk-totals');
      for (const [label, value, cls] of [
        ['Total inflow', sum((t) => t.amount > 0), ' is-credit'],
        ['Total outflow', sum((t) => t.amount < 0), '']
      ] as const) {
        const card = h('div', 'bk-card bk-total');
        card.append(h('span', 'bk-muted', label), h('strong', `bk-total__value${cls}`, formatMoney(value)));
        totals.append(card);
      }
      const chips = h('div', 'bk-chips', null, { role: 'group', 'aria-label': 'Filter by type' });
      const list = h('div', 'bk-days');
      const paint = (): void => {
        const q = filter.trim().toLowerCase();
        chips
          .querySelectorAll('button')
          .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
        const shown = bank.transactions.filter(
          (t) =>
            (kind === 'all' || (kind === 'credit') === t.amount > 0) &&
            (!q || t.merchant.toLowerCase().includes(q) || t.category.toLowerCase().includes(q))
        );
        const groups = new Map<string, Transaction[]>();
        for (const t of shown) {
          const day = plainDate(t.timestamp);
          groups.set(day, [...(groups.get(day) ?? []), t]);
        }
        list.replaceChildren();
        for (const [day, items] of groups) {
          const group = h('section', 'bk-day');
          const rows = h('ul', 'bk-rows bk-card');
          items.forEach((t) => rows.append(txRow(t)));
          group.append(h('h3', 'bk-day__title', day), rows);
          list.append(group);
        }
        if (!shown.length) list.append(h('p', 'bk-muted', 'No transactions match.'));
        list.append(h('p', 'bk-muted', 'History is read-only.'));
      };
      for (const [id, label] of [
        ['all', 'All'],
        ['credit', 'Credit'],
        ['debit', 'Debit']
      ] as const) {
        chips.append(
          button(
            label,
            'bk-chip',
            () => {
              kind = id;
              paint();
            },
            { 'data-kind': id }
          )
        );
      }
      search.addEventListener('input', () => {
        filter = search.value;
        paint();
      });
      paint();
      body.append(search, totals, chips, list);
    },
    'bk-page--history'
  );

  const pages = { home, send, receive, contacts, history };
  bank.onChange(() => Object.values(pages).forEach((p) => p.refresh()));
  return pages;
}
