import { TextBox } from '@syncfusion/ej2-inputs';

import { defineComponent, surfaceElement } from '../../../a2ui/surface';
import { icon } from '../../../components/icons';
import type { ApprovalDecision, ReviewKind, ReviewRequest, SecureInputVault } from '../ai/contracts';
import type { Bank } from '../domain/bank';
import type { Contact } from '../domain/models';
import { STATUS_TEXT, formatMoney, last4, toCents } from '../domain/models';
import { ContactRules, TransferRules, isCoolingOff, stripSeparators } from '../domain/rules';
import { reviewSurface } from './a2ui-messages';
import { facts, h, uiAction } from './dom';

/**
 * The five in-chat review cards. Each one shows data from the bank, counts down to its expiry, holds its
 * primary button for 600 ms, takes one answer and then shows the outcome. Typed account numbers stay in this module
 * (never in the DOM's attributes or the message list) until the card is answered, then go to the vault; only the
 * `sec_` reference leaves.
 */
export const PRIMARY_DELAY_MS = 600;

interface Draft {
  shownAt: number;
  name?: string;
  account?: string;
  confirm?: string;
}
interface CardContext {
  data: { review: ReviewRequest };
  part?: { status?: string; actionId?: string };
}
type Field = 'name' | 'account' | 'confirm';

const TITLES: Record<ReviewKind, string> = {
  contactChoice: 'Choose a contact',
  transfer: 'Review transfer',
  contactAdd: 'Add contact',
  contactEdit: 'Edit contact',
  contactDelete: 'Delete contact'
};
const PRIMARY: Record<ReviewKind, string> = {
  contactChoice: '',
  transfer: 'Confirm transfer',
  contactAdd: 'Save contact',
  contactEdit: 'Save changes',
  contactDelete: 'Delete contact'
};
const accountOk = (digits: string): boolean =>
  new RegExp(`^\\d{${ContactRules.minAccount},${ContactRules.maxAccount}}$`).test(digits);
const countdown = (ms: number): string =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const EXPIRED_TEXT = 'This request expired. Nothing was changed.';

/** The tool call as a monospace line: `send_money({ contactId: "c-001", amount: 50 })`. Account references show as `sec_…`, never digits. */
function callLine(r: ReviewRequest): string {
  const args = Object.entries(r.toolArguments)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(
      ([k, v]) =>
        `${k}: ${/account/i.test(k) && typeof v === 'string' && v.startsWith('sec_') ? '"sec_\u2026"' : JSON.stringify(v)}`
    );
  return `${r.toolName}({ ${args.join(', ')} })`;
}

export function createReviewCards(bank: Bank, vault: SecureInputVault) {
  const drafts = new Map<string, Draft>();
  /** The requests whose cards are on screen, by tool call id: the ReviewCard component reads its request from here. */
  const reviews = new Map<string, ReviewRequest>();
  const draftFor = (id: string): Draft => {
    let d = drafts.get(id);
    if (!d) drafts.set(id, (d = { shownAt: Date.now() }));
    return d;
  };
  const contactOf = (r: ReviewRequest): Contact | undefined =>
    bank.findContact(String(r.toolArguments.contactId ?? ''));
  const needsAccount = (r: ReviewRequest): boolean =>
    r.kind === 'contactAdd' || (r.kind === 'contactEdit' && r.toolArguments.changeAccount === true);
  const named = (c: Contact | undefined): string =>
    c ? `${c.name} ${last4(stripSeparators(c.accountNumber))}` : 'Unknown contact';

  const accountHint = (d: Draft): string => {
    const a = d.account ?? '';
    if (!a) return `${ContactRules.minAccount} to ${ContactRules.maxAccount} digits.`;
    if (!accountOk(a)) return `Enter ${ContactRules.minAccount} to ${ContactRules.maxAccount} digits.`;
    return a === d.confirm ? `Account ending in ${a.slice(-4)}.` : 'The two entries must match.';
  };
  const ready = (r: ReviewRequest, d: Draft): boolean =>
    (!needsAccount(r) || (accountOk(d.account ?? '') && d.account === d.confirm)) &&
    (r.kind !== 'contactAdd' || (d.name ?? '').trim().length >= ContactRules.minName);

  const input = (field: Field, label: string, type: string, extra: Record<string, string> = {}): HTMLInputElement =>
    h('input', 'e-input bk-input', null, {
      type,
      'data-field': field,
      'aria-label': label,
      placeholder: label,
      autocomplete: 'off',
      ...extra
    });

  /** Typed twice, 6–19 digits, masked; the hint shows only the last four once both entries match. */
  function secureEntry(): HTMLElement {
    const box = h('fieldset', 'bk-secure');
    box.append(
      h('legend', '', 'Account number'),
      input('account', 'Account number', 'password', { inputmode: 'numeric', maxlength: '23' }),
      input('confirm', 'Type it again', 'password', { inputmode: 'numeric', maxlength: '23' }),
      h('p', 'bk-hint', `${ContactRules.minAccount} to ${ContactRules.maxAccount} digits.`, {
        'data-hint': '',
        'aria-live': 'polite'
      })
    );
    return box;
  }

  function body(r: ReviewRequest, active: boolean): HTMLElement[] {
    const contact = contactOf(r);
    const coolingNote = (who: string): HTMLElement =>
      h(
        'p',
        'bk-note',
        `${who} can receive up to ${formatMoney(TransferRules.coolingOffDailyLimit)} a day for 24 hours.`
      );
    switch (r.kind) {
      case 'transfer': {
        const amount = toCents(r.toolArguments.amount) ?? 0;
        const limit = bank.dailyLimit();
        const note = typeof r.toolArguments.note === 'string' ? r.toolArguments.note : '';
        return [
          h('div', 'bk-card__total', formatMoney(amount)),
          // The balance and limit are read live: once the transfer has run they already include it, so an answered card shows neither.
          facts([
            ['To', named(contact)],
            ...(note ? [['Note', note] as [string, string]] : []),
            ...(active ? [['Balance after', formatMoney(bank.account.balance - amount)] as [string, string]] : [])
          ]),
          ...(active
            ? [
                h(
                  'p',
                  'bk-note',
                  `Daily limit ${formatMoney(limit.limit)} · ${formatMoney(Math.max(0, limit.remaining - amount))} left after this`
                )
              ]
            : []),
          ...(contact && isCoolingOff(contact, bank.now()) ? [coolingNote('New contacts')] : [])
        ];
      }
      case 'contactAdd': {
        const label = h('label', 'bk-field');
        const name = input('name', 'Name', 'text', {
          maxlength: String(ContactRules.maxName),
          value: String(r.toolArguments.name ?? '')
        });
        if (!active) name.setAttribute('disabled', '');
        label.append(h('span', '', 'Name'), name);
        return [label, ...(active ? [secureEntry()] : []), coolingNote('New contacts')];
      }
      case 'contactEdit': {
        const newName = typeof r.toolArguments.newName === 'string' ? r.toolArguments.newName : '';
        return [
          facts([
            ['Contact', named(contact)],
            ...(newName ? [['New name', `${contact?.name ?? ''} → ${newName}`] as [string, string]] : [])
          ]),
          ...(needsAccount(r) ? [...(active ? [secureEntry()] : []), coolingNote('A new account number')] : [])
        ];
      }
      case 'contactDelete':
        return [facts([['Contact', named(contact)]]), h('p', 'bk-note', 'Past transfers stay in your history.')];
      case 'contactChoice':
        return [h('p', '', 'Which contact did you mean?')];
    }
  }

  function outcome(actionId: string | undefined, kind: ReviewKind): string {
    if (!actionId || actionId === 'cancel') return 'Cancelled. Nothing was changed.';
    if (actionId.startsWith('pick:')) return `You chose ${bank.findContact(actionId.slice(5))?.name ?? 'a contact'}.`;
    return kind === 'transfer' ? 'Confirmed.' : kind === 'contactDelete' ? 'Delete confirmed.' : 'Saved.';
  }

  /** Live behaviour, run on the card copy that is on screen: inputs, the 600 ms hold and the countdown. */
  function bringToLife(r: ReviewRequest, live: HTMLElement): void {
    const draft = draftFor(r.toolCallId);
    const primary = live.querySelector<HTMLButtonElement>('[data-action="confirm"]');
    const hint = live.querySelector<HTMLElement>('[data-hint]');
    const timer = live.querySelector<HTMLElement>('.bk-review__timer');
    const actions = live.querySelector<HTMLElement>('.bk-review__actions');
    const validate = (): void => {
      if (hint) hint.textContent = accountHint(draft);
      if (primary)
        primary.disabled =
          Date.now() - draft.shownAt < PRIMARY_DELAY_MS || !ready(r, draft) || Date.now() >= r.expiresAt;
    };
    live.querySelectorAll<HTMLInputElement>('[data-field]').forEach((field) => {
      // The card is built as plain markup and copied onto the page; the Syncfusion TextBox is attached to the copy that stays.
      new TextBox({
        type: field.type === 'password' ? 'Password' : 'Text',
        placeholder: field.placeholder,
        value: field.value,
        enabled: !field.disabled,
        floatLabelType: 'Never',
        cssClass: 'e-outline'
      }).appendTo(field);
      const key = field.dataset.field as Field;
      if (draft[key] !== undefined) field.value = draft[key] ?? '';
      else if (key === 'name') draft.name = field.value;
      field.addEventListener('input', () => {
        draft[key] = key === 'name' ? field.value : stripSeparators(field.value);
        validate();
      });
    });
    validate();
    const left = draft.shownAt + PRIMARY_DELAY_MS - Date.now();
    if (left > 0) setTimeout(validate, left);
    // At zero the card says so; the assistant then denies the call.
    const tick = (): void => {
      if (!live.isConnected || !timer) return;
      const ms = r.expiresAt - Date.now();
      if (ms <= 0) {
        timer.textContent = '';
        actions?.replaceChildren(h('p', 'bk-review__outcome', EXPIRED_TEXT));
        return;
      }
      timer.textContent = `Expires in ${countdown(ms)}`;
      setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    // The renderer attaches what mount builds just after mount returns, so the first tick waits for that.
    setTimeout(tick, 0);
  }

  /** The card for a request: `active` cards carry the buttons and inputs, the others the outcome. */
  function build(r: ReviewRequest, active: boolean, status: string, actionId: string | undefined): HTMLElement {
    const draft = draftFor(r.toolCallId);
    const root = h('section', `bk-card bk-review is-${r.kind}`, null, { role: 'group', 'aria-label': TITLES[r.kind] });
    const head = h('div', 'bk-review__head');
    const title = h('div', 'bk-review__title');
    title.append(icon('verified_user', 18), h('span', '', TITLES[r.kind]));
    // The state chip says where the request stands: waiting for the customer, or how it ended.
    const state = active
      ? 'awaiting'
      : status === 'active'
        ? 'expired'
        : !actionId || actionId === 'cancel'
          ? 'declined'
          : 'approved';
    head.append(
      title,
      h(
        'span',
        `bk-review__chip is-${state}`,
        { awaiting: 'Awaiting approval', expired: 'Expired', declined: 'Declined', approved: 'Approved' }[state]
      ),
      h('span', 'bk-review__timer', active ? `Expires in ${countdown(r.expiresAt - Date.now())}` : '')
    );
    root.append(head, h('p', 'bk-review__call', callLine(r)), ...body(r, active));

    if (!active) {
      root.append(h('p', 'bk-review__outcome', status === 'active' ? EXPIRED_TEXT : outcome(actionId, r.kind)));
      return root;
    }
    const actions = h('div', 'bk-review__actions');
    if (r.kind === 'contactChoice') {
      const ids = Array.isArray(r.toolArguments.candidateIds) ? r.toolArguments.candidateIds.map(String) : [];
      for (const c of ids.map((id) => bank.findContact(id)).filter((c): c is Contact => Boolean(c))) {
        const pick = uiAction(
          `pick:${c.id}`,
          `${named(c)}${c.status === 'ready' ? '' : ` · ${STATUS_TEXT[c.status]}`}`
        );
        if (c.status !== 'ready') pick.setAttribute('disabled', '');
        actions.append(pick);
      }
      actions.append(uiAction('cancel', 'Cancel'));
    } else {
      const primary = uiAction('confirm', PRIMARY[r.kind], true);
      // Disabled in the markup; the live copy enables it after the hold.
      if (Date.now() - draft.shownAt < PRIMARY_DELAY_MS || !ready(r, draft)) primary.setAttribute('disabled', '');
      actions.append(uiAction('cancel', 'Cancel'), primary);
    }
    root.append(actions);
    return root;
  }

  // The live card is an A2UI surface of one ReviewCard component. Its inputs, 600 ms hold and countdown run on the one element
  // the renderer drew, which is moved into whichever copy of the template is on screen (see mountSurface).
  defineComponent('ReviewCard', {
    props: { reviewId: { type: 'string', required: true } },
    mount: (host, context) => {
      const review = reviews.get(String(context.props.reviewId));
      if (!review) throw new Error('Unknown review');
      const root = build(review, true, 'active', undefined);
      host.append(root);
      bringToLife(review, root);
      root.dataset.bkReady = '';
      return { update: () => undefined, destroy: () => root.remove() };
    }
  });

  function render(ctx: CardContext): HTMLElement[] {
    const r = ctx.data.review;
    const status = ctx.part?.status ?? 'active';
    const active = status === 'active' && Date.now() < r.expiresAt;
    if (!active) return [build(r, false, status, ctx.part?.actionId)];
    reviews.set(r.toolCallId, r);
    const key = `review:${r.toolCallId}`;
    return [surfaceElement(key, reviewSurface(key.replace(/[^\w-]/g, '-'), r.toolCallId))];
  }

  return {
    render,
    /** The ids the card's buttons send. AI Assist View matches a pressed `data-action` against this list. */
    actionsFor(r: ReviewRequest): { id: string; label: string }[] {
      const ids =
        r.kind === 'contactChoice' && Array.isArray(r.toolArguments.candidateIds)
          ? r.toolArguments.candidateIds.map(String)
          : [];
      return [
        ...ids.map((id) => ({ id: `pick:${id}`, label: bank.findContact(id)?.name ?? 'Contact' })),
        ...(PRIMARY[r.kind] ? [{ id: 'confirm', label: PRIMARY[r.kind] }] : []),
        { id: 'cancel', label: 'Cancel' }
      ];
    },
    /**
     * Turns the card's answer into a decision. Account digits go to the vault here and are dropped from the draft.
     */
    async decide(review: ReviewRequest, actionId: string | undefined): Promise<ApprovalDecision> {
      const draft = drafts.get(review.toolCallId);
      drafts.delete(review.toolCallId);
      if (!actionId || actionId === 'cancel') return { result: 'denied' };
      if (review.kind === 'contactChoice') {
        return actionId.startsWith('pick:')
          ? { result: 'approved', editedArguments: { selectedContactId: actionId.slice(5) } }
          : { result: 'denied' };
      }
      const edits: Record<string, unknown> = {};
      if (review.kind === 'contactAdd' && draft?.name?.trim()) edits.name = draft.name.trim();
      if (needsAccount(review)) {
        if (!draft?.account || draft.account !== draft.confirm || !accountOk(draft.account))
          return { result: 'denied' };
        edits.accountRef = vault.put(draft.account, Math.max(1000, review.expiresAt - Date.now()));
      }
      return { result: 'approved', ...(Object.keys(edits).length ? { editedArguments: edits } : {}) };
    },
    clear(): void {
      drafts.clear();
      reviews.clear();
    }
  };
}
