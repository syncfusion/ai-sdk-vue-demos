import type { RunnerToolInput } from '@syncfusion/ai-core';
import { tool } from '@syncfusion/ai-contract';

import type { Bank } from '../domain/bank';
import type { Contact, RecipientStatus, Transaction } from '../domain/models';
import { isoDate, lastFourDigits, last4, startOfDay, toCents, toDollars, addDays } from '../domain/models';
import { ContactRules, isCoolingOff, stripSeparators, TransferRules } from '../domain/rules';
import type { ContactLedger, RunContextSlot, SecureInputVault } from './contracts';
import { ACCOUNT_REF_PREFIX, ErrorCodes, failure, success, ToolNames } from './contracts';

/** The thirteen banking tools. JSON schemas match the MAUI contracts; every handler returns the `{ok, data, error}` envelope. */

const MAX_TRANSACTION_LIMIT = 50;
const DEFAULT_TRANSACTION_LIMIT = 20;
const MAX_CONTACTS = 20;
const MAX_GROUPS = 12;
const MAX_NOTE = 60;

const M = {
  badDate: 'Use either a period or dates written as YYYY-MM-DD, with the start date not after the end date.',
  badAmountRange: 'Amounts must be zero or more, and the smallest amount cannot be above the largest.',
  badLimit: 'The limit must be from 1 to 50.',
  badPeriod: 'Choose a named period such as last_month.',
  noMatch: 'No saved contact matches.',
  notApproved: 'The customer has not approved this transfer.',
  notResolved: 'Confirm the contact first: use a contactId from a unique find_contact match, or call select_contact.',
  secureMissing: 'The customer did not enter the account number on the review card.',
  noChange: 'Give a new name or set changeAccount to true.',
  noChoice: 'The customer has not chosen a contact on the card.',
  badChoice: 'The chosen contact is not one of the candidates, or no longer exists.',
  transferFailed: 'The transfer could not be completed. No money was sent.',
  changeFailed: 'The contact could not be changed.'
};

const obj = (
  properties: Record<string, unknown>,
  required: string[] = [],
  description?: string
): Record<string, unknown> => ({
  type: 'object',
  ...(description ? { description } : {}),
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false
});
const date = (description?: string): Record<string, unknown> => ({
  type: 'string',
  minLength: 10,
  maxLength: 10,
  ...(description ? { description } : {})
});
const contactIdProp = (description?: string): Record<string, unknown> => ({
  type: 'string',
  maxLength: 12,
  ...(description ? { description } : {})
});
const SET_BY_CARD = 'Set by the review card. Leave empty.';

/** Named periods, resolved by the app so the model never does calendar arithmetic. Weeks run Monday to Sunday. */
const PERIODS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'last_7_days',
  'last_30_days',
  'this_month',
  'last_month',
  'year_to_date'
] as const;
type Period = (typeof PERIODS)[number];
const period = (): Record<string, unknown> => ({
  type: 'string',
  enum: [...PERIODS],
  description: 'A named period such as last_month. Use it instead of fromDate and toDate.'
});
const WHICH = {
  category: { type: 'string', maxLength: 40, description: 'Only this category, for example Coffee or Groceries.' },
  merchant: { type: 'string', maxLength: 60, description: 'Only this merchant, for example Netflix.' }
};

export const SCHEMAS = {
  [ToolNames.searchTransactions]: obj(
    {
      period: period(),
      fromDate: date('YYYY-MM-DD. Default: 30 days ago.'),
      toDate: date('YYYY-MM-DD. Default: today.'),
      ...WHICH,
      kind: { type: 'string', enum: ['any', 'purchase', 'transfer', 'credit', 'refund'] },
      status: { type: 'string', enum: ['any', 'settled', 'pending'] },
      minAmount: { type: 'number', minimum: 0 },
      maxAmount: { type: 'number', minimum: 0 },
      sortBy: {
        type: 'string',
        enum: ['date', 'amount'],
        description: 'date: newest first (default). amount: largest first.'
      },
      limit: { type: 'integer', minimum: 1, maximum: 50 }
    },
    [],
    'Find transactions. All filters are optional. History is read-only.'
  ),
  [ToolNames.spendingSummary]: obj({
    period: period(),
    fromDate: date('YYYY-MM-DD. Default: 30 days ago.'),
    toDate: date('YYYY-MM-DD. Default: today.'),
    ...WHICH,
    groupBy: { type: 'string', enum: ['category', 'merchant', 'day'] }
  }),
  [ToolNames.compareSpending]: obj(
    { period: period(), ...WHICH },
    ['period'],
    'Compare spending in a period with the period before it.'
  ),
  [ToolNames.listRecurringPayments]: obj({
    cadence: {
      type: 'string',
      enum: ['any', 'weekly', 'biweekly', 'monthly'],
      description: 'Only payments that repeat this often. Default: any.'
    },
    merchant: WHICH.merchant
  }),
  [ToolNames.getStatement]: obj({
    period: period(),
    fromDate: date('YYYY-MM-DD. Default: 30 days ago.'),
    toDate: date('YYYY-MM-DD. Default: today.')
  }),
  [ToolNames.findContact]: obj({
    name: { type: 'string', minLength: 1, maxLength: 80, description: 'Full or partial name. Omit to list contacts.' },
    status: {
      type: 'string',
      enum: ['any', 'ready', 'blocked', 'bankUnavailable', 'accountClosed', 'verificationRequired']
    }
  }),
  [ToolNames.selectContact]: obj(
    {
      candidateIds: { type: 'array', items: { type: 'string', maxLength: 12 }, minItems: 2, maxItems: 5 },
      purpose: { type: 'string', enum: ['sendMoney', 'editContact', 'deleteContact'] },
      selectedContactId: {
        type: 'string',
        maxLength: 12,
        description: 'Set by the customer on the review card. Leave empty.'
      }
    },
    ['candidateIds', 'purpose']
  ),
  [ToolNames.sendMoney]: obj(
    {
      contactId: contactIdProp('From a unique find_contact match or from select_contact.'),
      amount: { type: 'number', minimum: 0.01, maximum: 10000 },
      note: { type: 'string', maxLength: 60 }
    },
    ['contactId', 'amount']
  ),
  [ToolNames.addContact]: obj(
    {
      name: { type: 'string', minLength: 2, maxLength: 80 },
      accountRef: { type: 'string', maxLength: 40, description: SET_BY_CARD }
    },
    ['name']
  ),
  [ToolNames.updateContact]: obj(
    {
      contactId: contactIdProp(),
      newName: { type: 'string', minLength: 2, maxLength: 80 },
      changeAccount: { type: 'boolean', description: 'true when the customer wants to change the account number.' },
      accountRef: { type: 'string', maxLength: 40, description: SET_BY_CARD }
    },
    ['contactId']
  ),
  [ToolNames.deleteContact]: obj({ contactId: contactIdProp() }, ['contactId']),
  [ToolNames.getAccountSummary]: obj({}),
  [ToolNames.getReceiveDetails]: obj({})
} as const;

const parseDate = (text: unknown): Date | null => {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [y, m, d] = text.split('-').map(Number);
  const out = new Date(y, m - 1, d);
  return out.getFullYear() === y && out.getMonth() === m - 1 && out.getDate() === d ? out : null;
};
const blank = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const words = (name: unknown): string[] =>
  typeof name === 'string'
    ? name
        .split(' ')
        .map((w) => w.trim())
        .filter(Boolean)
    : [];
/** Each word must start a word of the name: "sar je" matches "Sarah Jenkins". */
const matchesAllWords = (name: string, ws: string[]): boolean =>
  ws.every((w) => name.split(/[^\p{L}\p{N}]+/u).some((part) => part.toLowerCase().startsWith(w.toLowerCase())));
/** The first and last day of a named period, in the customer's calendar. */
function periodRange(name: Period, now: Date): { from: Date; to: Date } {
  const today = startOfDay(now);
  const y = today.getFullYear();
  const m = today.getMonth();
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  switch (name) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'this_week':
      return { from: monday, to: today };
    case 'last_week':
      return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case 'last_7_days':
      return { from: addDays(today, -6), to: today };
    case 'last_30_days':
      return { from: addDays(today, -29), to: today };
    case 'this_month':
      return { from: new Date(y, m, 1), to: today };
    case 'last_month':
      return { from: new Date(y, m - 1, 1), to: new Date(y, m, 0) };
    case 'year_to_date':
      return { from: new Date(y, 0, 1), to: today };
  }
}
/** The window to compare against: the month before for month periods (this month against the same days), else the same length just before. */
function previousRange(name: Period, now: Date): { from: Date; to: Date } {
  const cur = periodRange(name, now);
  if (name === 'last_month')
    return {
      from: new Date(cur.from.getFullYear(), cur.from.getMonth() - 1, 1),
      to: new Date(cur.from.getFullYear(), cur.from.getMonth(), 0)
    };
  if (name === 'this_month') {
    const from = new Date(cur.from.getFullYear(), cur.from.getMonth() - 1, 1);
    const monthEnd = new Date(cur.from.getFullYear(), cur.from.getMonth(), 0);
    const sameDays = addDays(from, Math.round((cur.to.getTime() - cur.from.getTime()) / 86_400_000));
    return { from, to: sameDays < monthEnd ? sameDays : monthEnd };
  }
  const days = Math.round((cur.to.getTime() - cur.from.getTime()) / 86_400_000) + 1;
  return { from: addDays(cur.from, -days), to: addDays(cur.from, -1) };
}
const DAY_MS = 86_400_000;
const CADENCE_DAYS = { weekly: [6, 8], biweekly: [13, 16], monthly: [27, 32] } as const;
type Cadence = keyof typeof CADENCE_DAYS;
const MONTHLY_FACTOR: Record<Cadence, number> = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1 };
const cadenceOf = (days: number): Cadence | null =>
  (Object.keys(CADENCE_DAYS) as Cadence[]).find((c) => days >= CADENCE_DAYS[c][0] && days <= CADENCE_DAYS[c][1]) ??
  null;
const KIND_FILTER: Record<string, Transaction['kind'] | undefined> = {
  purchase: 'purchase',
  transfer: 'transfer',
  credit: 'credit',
  refund: 'refund'
};
const coolingOffEnds = (since: Date): string => isoDate(new Date(since.getTime() + TransferRules.coolingOffMs));

export interface ToolDeps {
  bank: Bank;
  ledger: ContactLedger;
  vault: SecureInputVault;
  context: RunContextSlot;
}

export function createBankingTools({ bank, ledger, vault, context }: ToolDeps): Map<string, RunnerToolInput> {
  /** `period` or explicit dates (default: the last 30 days). Null when the dates are wrong or both are given. */
  const rangeOf = (a: Record<string, unknown>): { from: Date; to: Date } | null => {
    const today = startOfDay(bank.now());
    if (a.period !== undefined) {
      if (a.fromDate !== undefined || a.toDate !== undefined || !PERIODS.includes(a.period as Period)) return null;
      return periodRange(a.period as Period, bank.now());
    }
    const from = a.fromDate === undefined ? addDays(today, -30) : parseDate(a.fromDate);
    const to = a.toDate === undefined ? today : parseDate(a.toDate);
    return from && to && from <= to ? { from, to } : null;
  };
  /** Settled purchases only, so transfers, credits, refunds and pending items never inflate spending. */
  const spent = (from: Date, to: Date, category?: string | null, merchant?: string | null) => {
    const end = addDays(to, 1).getTime();
    return bank.transactions.filter(
      (t) =>
        t.kind === 'purchase' &&
        t.amount < 0 &&
        t.status !== 'Pending' &&
        t.timestamp >= from &&
        t.timestamp.getTime() < end &&
        (!category || t.category.toLowerCase().includes(category)) &&
        (!merchant || t.merchant.toLowerCase().includes(merchant))
    );
  };
  const takeAccount = (ref: unknown): string | null =>
    typeof ref === 'string' && ref.startsWith(ACCOUNT_REF_PREFIX) ? vault.take(ref) : null;
  const confirmed = (contactId: unknown): boolean =>
    !!context.current && typeof contactId === 'string' && ledger.isConfirmed(context.current.conversationId, contactId);
  const contactOut = (c: Contact) => ({
    contactId: c.id,
    name: c.name,
    accountLast4: lastFourDigits(c.accountNumber),
    status: c.status
  });

  const list: RunnerToolInput[] = [
    tool({
      name: ToolNames.searchTransactions,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description:
        "Search the customer's transaction history by date, category, merchant, kind or amount. Newest first; totals cover every match.",
      inputSchema: SCHEMAS[ToolNames.searchTransactions],
      execute: (a) => {
        bank.refreshHistory();
        const range = rangeOf(a);
        if (!range) return failure(ErrorCodes.invalidInput, M.badDate);
        const { from, to } = range;
        const limit = typeof a.limit === 'number' ? a.limit : DEFAULT_TRANSACTION_LIMIT;
        if (limit < 1 || limit > MAX_TRANSACTION_LIMIT) return failure(ErrorCodes.invalidInput, M.badLimit);
        const min =
          typeof a.minAmount === 'number' ? (toCents(a.minAmount) ?? Math.round(a.minAmount * 100)) : undefined;
        const max =
          typeof a.maxAmount === 'number' ? (toCents(a.maxAmount) ?? Math.round(a.maxAmount * 100)) : undefined;
        if ((min ?? 0) < 0 || (max ?? 0) < 0 || (min !== undefined && max !== undefined && min > max))
          return failure(ErrorCodes.invalidInput, M.badAmountRange);
        const category = blank(a.category)?.toLowerCase();
        const merchant = blank(a.merchant)?.toLowerCase();
        const kind = KIND_FILTER[String(a.kind)];
        const status = a.status === 'settled' ? 'Settled' : a.status === 'pending' ? 'Pending' : undefined;
        const end = addDays(to, 1).getTime();
        const matches = bank.transactions
          .filter((t) => {
            const abs = Math.abs(t.amount);
            return (
              t.timestamp >= from &&
              t.timestamp.getTime() < end &&
              (!kind || t.kind === kind) &&
              (!status || t.status === status) &&
              (!category || t.category.toLowerCase().includes(category)) &&
              (!merchant || t.merchant.toLowerCase().includes(merchant)) &&
              (min === undefined || abs >= min) &&
              (max === undefined || abs <= max)
            );
          })
          .sort(
            (x, y) =>
              (a.sortBy === 'amount' ? Math.abs(y.amount) - Math.abs(x.amount) : 0) ||
              y.timestamp.getTime() - x.timestamp.getTime() ||
              y.id.localeCompare(x.id)
          );
        const shown = matches.slice(0, limit);
        return success({
          fromDate: isoDate(from),
          toDate: isoDate(to),
          count: matches.length,
          totalDebit: toDollars(matches.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0)),
          totalCredit: toDollars(matches.filter((t) => t.amount >= 0).reduce((s, t) => s + t.amount, 0)),
          truncated: matches.length > shown.length,
          items: shown.map((t) => ({
            id: t.id,
            date: isoDate(t.timestamp),
            merchant: t.merchant,
            category: t.category,
            kind: t.kind,
            amount: toDollars(t.amount),
            status: t.status === 'Pending' ? 'pending' : 'settled'
          }))
        });
      }
    }),

    tool({
      name: ToolNames.spendingSummary,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description:
        "Total the customer's settled purchases over a period, grouped by category, merchant or day. Pass category or merchant to count only that, for example only Coffee. Transfers, credits and pending items are not counted.",
      inputSchema: SCHEMAS[ToolNames.spendingSummary],
      execute: (a) => {
        bank.refreshHistory();
        const range = rangeOf(a);
        if (!range) return failure(ErrorCodes.invalidInput, M.badDate);
        const { from, to } = range;
        const category = blank(a.category)?.toLowerCase();
        const merchant = blank(a.merchant)?.toLowerCase();
        const groupBy = a.groupBy === 'merchant' || a.groupBy === 'day' ? a.groupBy : 'category';
        const groups = new Map<string, { key: string; amount: number; count: number }>();
        let total = 0;
        let count = 0;
        for (const t of spent(from, to, category, merchant)) {
          count += 1;
          const key = groupBy === 'merchant' ? t.merchant : groupBy === 'day' ? isoDate(t.timestamp) : t.category;
          const g = groups.get(key.toLowerCase()) ?? { key, amount: 0, count: 0 };
          g.amount += t.amount;
          g.count += 1;
          groups.set(key.toLowerCase(), g);
          total += t.amount;
        }
        const ordered = [...groups.values()].sort((x, y) => x.amount - y.amount || x.key.localeCompare(y.key));
        const keep = ordered.length > MAX_GROUPS ? MAX_GROUPS - 1 : ordered.length;
        const items = ordered.slice(0, keep);
        if (keep < ordered.length) {
          const rest = ordered.slice(keep);
          items.push({
            key: 'Other',
            amount: rest.reduce((s, g) => s + g.amount, 0),
            count: rest.reduce((s, g) => s + g.count, 0)
          });
        }
        return success({
          fromDate: isoDate(from),
          toDate: isoDate(to),
          groupBy,
          currency: 'USD',
          basis: 'settled purchases',
          total: toDollars(total),
          count,
          ...(category ? { category: blank(a.category) } : {}),
          ...(merchant ? { merchant: blank(a.merchant) } : {}),
          groups: items.map((g) => ({ key: g.key, amount: toDollars(g.amount), count: g.count }))
        });
      }
    }),

    tool({
      name: ToolNames.compareSpending,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description:
        'Compare what the customer spent in a period with the period before it (this_month is compared with the same days of last month). Pass category or merchant to compare only that. Use it when the customer asks if spending went up or down.',
      inputSchema: SCHEMAS[ToolNames.compareSpending],
      execute: (a) => {
        bank.refreshHistory();
        if (!PERIODS.includes(a.period as Period)) return failure(ErrorCodes.invalidInput, M.badPeriod);
        const category = blank(a.category)?.toLowerCase();
        const merchant = blank(a.merchant)?.toLowerCase();
        const window = (r: { from: Date; to: Date }) => {
          const rows = spent(r.from, r.to, category, merchant);
          return {
            fromDate: isoDate(r.from),
            toDate: isoDate(r.to),
            spent: toDollars(-rows.reduce((s, t) => s + t.amount, 0)),
            count: rows.length
          };
        };
        const current = window(periodRange(a.period as Period, bank.now()));
        const previous = window(previousRange(a.period as Period, bank.now()));
        const change = Math.round((current.spent - previous.spent) * 100) / 100;
        return success({
          period: a.period,
          currency: 'USD',
          basis: 'settled purchases',
          current,
          previous,
          change,
          changePercent: previous.spent > 0 ? Math.round((change / previous.spent) * 1000) / 10 : null,
          direction: change > 0 ? 'up' : change < 0 ? 'down' : 'same',
          ...(category ? { category: blank(a.category) } : {}),
          ...(merchant ? { merchant: blank(a.merchant) } : {})
        });
      }
    }),

    tool({
      name: ToolNames.listRecurringPayments,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description:
        'List payments that repeat on a steady schedule (subscriptions, regular bills, weekly shops), found in the settled purchase history: at least three charges at an even interval. Shows how often, the last amount, the next expected date and the estimated cost per month.',
      inputSchema: SCHEMAS[ToolNames.listRecurringPayments],
      execute: (a) => {
        bank.refreshHistory();
        const merchant = blank(a.merchant)?.toLowerCase();
        const wanted =
          a.cadence === 'weekly' || a.cadence === 'biweekly' || a.cadence === 'monthly' ? a.cadence : undefined;
        const byMerchant = new Map<string, Transaction[]>();
        for (const t of spent(new Date(0), startOfDay(bank.now()), null, merchant)) {
          byMerchant.set(t.merchant.toLowerCase(), [...(byMerchant.get(t.merchant.toLowerCase()) ?? []), t]);
        }
        const items = [...byMerchant.values()]
          .flatMap((rows) => {
            if (rows.length < 3) return [];
            rows.sort((x, y) => x.timestamp.getTime() - y.timestamp.getTime());
            const gaps = rows
              .slice(1)
              .map((t, i) =>
                Math.round((startOfDay(t.timestamp).getTime() - startOfDay(rows[i].timestamp).getTime()) / DAY_MS)
              )
              .sort((x, y) => x - y);
            const typical = gaps[Math.floor(gaps.length / 2)];
            const cadence = cadenceOf(typical);
            // Every gap must be close to the typical one, or the charges are just frequent, not scheduled.
            if (!cadence || gaps.some((g) => Math.abs(g - typical) > 2) || (wanted && cadence !== wanted)) return [];
            const last = rows[rows.length - 1];
            return [
              {
                merchant: last.merchant,
                category: last.category,
                cadence,
                charges: rows.length,
                amount: toDollars(-last.amount),
                lastCharged: isoDate(last.timestamp),
                nextExpected: isoDate(addDays(startOfDay(last.timestamp), typical)),
                estimatedMonthly: Math.round(toDollars(-last.amount) * MONTHLY_FACTOR[cadence] * 100) / 100
              }
            ];
          })
          .sort((x, y) => y.estimatedMonthly - x.estimatedMonthly || x.merchant.localeCompare(y.merchant))
          .slice(0, MAX_GROUPS);
        return success({
          currency: 'USD',
          basis: 'settled purchases',
          count: items.length,
          estimatedMonthlyTotal: Math.round(items.reduce((s, i) => s + i.estimatedMonthly, 0) * 100) / 100,
          ...(wanted ? { cadence: wanted } : {}),
          ...(merchant ? { merchant: blank(a.merchant) } : {}),
          items
        });
      }
    }),

    tool({
      name: ToolNames.getStatement,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description:
        "Summarise the customer's account activity over a period like a statement: money in, purchases, transfers sent, net change and pending items. Use it for questions about income, money in or out, or a statement.",
      inputSchema: SCHEMAS[ToolNames.getStatement],
      execute: (a) => {
        bank.refreshHistory();
        const range = rangeOf(a);
        if (!range) return failure(ErrorCodes.invalidInput, M.badDate);
        const end = addDays(range.to, 1).getTime();
        const inRange = bank.transactions.filter((t) => t.timestamp >= range.from && t.timestamp.getTime() < end);
        const settled = inRange.filter((t) => t.status !== 'Pending');
        const sum = (rows: Transaction[]): number => toDollars(rows.reduce((s, t) => s + Math.abs(t.amount), 0));
        const moneyIn = settled.filter((t) => t.amount > 0);
        const purchases = settled.filter((t) => t.kind === 'purchase' && t.amount < 0);
        const transfers = settled.filter((t) => t.kind === 'transfer' && t.amount < 0);
        const pending = inRange.filter((t) => t.status === 'Pending');
        const inTotal = sum(moneyIn);
        const outTotal = Math.round((sum(purchases) + sum(transfers)) * 100) / 100;
        return success({
          fromDate: isoDate(range.from),
          toDate: isoDate(range.to),
          currency: 'USD',
          basis: 'settled activity',
          moneyIn: { amount: inTotal, count: moneyIn.length },
          purchases: { amount: sum(purchases), count: purchases.length },
          transfersSent: { amount: sum(transfers), count: transfers.length },
          moneyOut: outTotal,
          net: Math.round((inTotal - outTotal) * 100) / 100,
          pending: { count: pending.length, amount: toDollars(pending.reduce((s, t) => s + t.amount, 0)) }
        });
      }
    }),

    tool({
      name: ToolNames.findContact,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description:
        'Find saved contacts by full or partial name. Call this before send_money, update_contact or delete_contact. If uniqueMatch is false and several contacts match, call select_contact.',
      inputSchema: SCHEMAS[ToolNames.findContact],
      execute: (a) => {
        const ws = words(a.name);
        const statusFilter =
          typeof a.status === 'string' && a.status !== 'any' ? (a.status as RecipientStatus) : undefined;
        const byName = bank.contacts.filter((c) => !ws.length || matchesAllWords(c.name, ws));
        const matches = byName
          .filter((c) => !statusFilter || c.status === statusFilter)
          .sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }) || x.id.localeCompare(y.id));
        if (!matches.length) return failure(ErrorCodes.notFound, M.noMatch);
        // Unique means the name alone points to one contact: a status filter must not hide a second contact of the same name.
        const uniqueMatch = ws.length > 0 && byName.length === 1;
        if (uniqueMatch && context.current) ledger.confirmUnique(context.current.conversationId, matches[0].id);
        const now = bank.now();
        return success({
          truncated: matches.length > MAX_CONTACTS,
          uniqueMatch,
          matches: matches
            .slice(0, MAX_CONTACTS)
            .map((c) => ({ ...contactOut(c), canReceive: c.status === 'ready', coolingOff: isCoolingOff(c, now) }))
        });
      }
    }),

    tool({
      name: ToolNames.selectContact,
      kind: 'control-action',
      mutability: 'ReadOnly',
      requiresApproval: true,
      description:
        'Ask the customer to choose between two or more contacts that matched a name. The customer picks on a card in the app; leave selectedContactId empty.',
      inputSchema: SCHEMAS[ToolNames.selectContact],
      execute: (a) => {
        // The customer's choice arrives in selectedContactId through the approval's edited arguments.
        const chosen = blank(a.selectedContactId);
        if (!chosen) return failure(ErrorCodes.invalidInput, M.noChoice);
        const candidates = Array.isArray(a.candidateIds) ? a.candidateIds.map(String) : [];
        const contact = candidates.includes(chosen) ? bank.findContact(chosen) : undefined;
        if (!contact) return failure(ErrorCodes.invalidInput, M.badChoice);
        if (context.current) ledger.confirmSelected(context.current.conversationId, contact.id);
        // Some models read a bare contact as another lookup and ask again; say that the choice is final.
        return success({
          ...contactOut(contact),
          chosenByCustomer: true,
          next: 'The customer chose this contact. Continue the original request with this contactId and do not call select_contact again.'
        });
      }
    }),

    tool({
      name: ToolNames.sendMoney,
      mutability: 'DataMutation',
      requiresApproval: true,
      toolReversibility: 'irreversible-external',
      description:
        'Send money to a saved contact. Use a contactId from a unique find_contact match or from select_contact. The customer reviews and confirms in the app.',
      inputSchema: SCHEMAS[ToolNames.sendMoney],
      execute: async (a) => {
        const ctx = context.current;
        if (!ctx || !confirmed(a.contactId)) return failure(ErrorCodes.contactNotResolved, M.notResolved);
        if (typeof a.note === 'string' && a.note.length > MAX_NOTE)
          return failure(ErrorCodes.invalidInput, `The note can be at most ${MAX_NOTE} characters.`);
        // A transfer runs only when the run resumes after the customer approved this tool call.
        if (!ctx.approvedToolCallId) return failure(ErrorCodes.deniedByCustomer, M.notApproved);
        const amount = toCents(a.amount);
        // Everything is checked again now: the contact, the balance or the limits may have changed while the card was open.
        const contact = bank.findContact(String(a.contactId));
        if (!contact) return failure(ErrorCodes.notFound, ContactRules.notFoundMessage);
        if (amount === null) return failure(ErrorCodes.amountInvalid, 'Enter an amount with at most 2 decimal places.');
        const check = bank.checkTransfer(contact.id, amount);
        if (!check.allowed)
          return failure(check.errorCode ?? ErrorCodes.transferFailed, check.message ?? M.transferFailed);
        // The same run and tool call always make the same key, so a retried call never debits twice.
        const result = await bank.transfer(
          {
            contactId: contact.id,
            recipientName: contact.name,
            recipientAccount: contact.accountNumber,
            amount,
            note: typeof a.note === 'string' ? a.note : undefined,
            idempotencyKey: `${ctx.runId}:${ctx.approvedToolCallId}`
          },
          ctx.signal
        );
        if (!result.ok || !result.transactionId)
          return failure(result.errorCode ?? ErrorCodes.transferFailed, result.message ?? M.transferFailed);
        return success({
          status: 'sent',
          transactionId: result.transactionId,
          amount: toDollars(amount),
          recipientName: contact.name,
          accountLast4: lastFourDigits(contact.accountNumber),
          balanceAfter: toDollars(result.balanceAfter),
          dailyLimit: {
            limit: toDollars(result.limit.limit),
            usedToday: toDollars(result.limit.usedToday),
            remaining: toDollars(result.limit.remaining)
          }
        });
      }
    }),

    tool({
      name: ToolNames.addContact,
      mutability: 'DataMutation',
      requiresApproval: true,
      toolReversibility: 'compensatable',
      compensatingToolName: ToolNames.deleteContact,
      description:
        'Save a new contact. Give only the name; the customer types the account number twice on the review card and confirms.',
      inputSchema: SCHEMAS[ToolNames.addContact],
      execute: (a) => {
        const account = takeAccount(a.accountRef);
        if (!account) return failure(ErrorCodes.secureInputMissing, M.secureMissing);
        const change = bank.addContact(String(a.name), account);
        if (!change.ok || !change.contact)
          return failure(change.errorCode ?? ErrorCodes.invalidInput, change.message ?? M.changeFailed);
        // A new contact counts as confirmed, so "send her $20" right after adding her works without a second lookup.
        if (context.current) ledger.confirmUnique(context.current.conversationId, change.contact.id);
        return success({
          contactId: change.contact.id,
          name: change.contact.name,
          accountLast4: lastFourDigits(change.contact.accountNumber),
          coolingOffUntil: coolingOffEnds(change.contact.addedAt)
        });
      }
    }),

    tool({
      name: ToolNames.updateContact,
      mutability: 'DataMutation',
      requiresApproval: true,
      toolReversibility: 'irreversible-external',
      description:
        'Rename a saved contact or change its account number. Use a contactId from a unique find_contact match or from select_contact. Set changeAccount to true to change the number; the customer types it on the review card.',
      inputSchema: SCHEMAS[ToolNames.updateContact],
      execute: (a) => {
        if (!confirmed(a.contactId)) return failure(ErrorCodes.contactNotResolved, M.notResolved);
        const changeAccount = a.changeAccount === true;
        const newName = typeof a.newName === 'string' ? a.newName : undefined;
        if (!changeAccount && newName === undefined) return failure(ErrorCodes.invalidInput, M.noChange);
        let account: string | undefined;
        if (changeAccount) {
          account = takeAccount(a.accountRef) ?? undefined;
          if (!account) return failure(ErrorCodes.secureInputMissing, M.secureMissing);
        }
        const before = bank.findContact(String(a.contactId));
        const change = bank.updateContact(String(a.contactId), newName, account);
        if (!change.ok || !change.contact)
          return failure(change.errorCode ?? ErrorCodes.invalidInput, change.message ?? M.changeFailed);
        // Typing the same number again is not a change and does not restart cooling-off.
        const since = change.contact.accountChangedAt;
        const accountChanged = !!since && since !== before?.accountChangedAt;
        return success({
          contactId: change.contact.id,
          name: change.contact.name,
          accountLast4: lastFourDigits(change.contact.accountNumber),
          accountChanged,
          ...(accountChanged && since ? { coolingOffUntil: coolingOffEnds(since) } : {})
        });
      }
    }),

    tool({
      name: ToolNames.deleteContact,
      mutability: 'DataMutation',
      requiresApproval: true,
      toolReversibility: 'irreversible-external',
      description:
        'Delete a saved contact. Use a contactId from a unique find_contact match or from select_contact. The customer confirms in the app; past transfers stay in history.',
      inputSchema: SCHEMAS[ToolNames.deleteContact],
      execute: (a) => {
        const ctx = context.current;
        if (!ctx || !confirmed(a.contactId)) return failure(ErrorCodes.contactNotResolved, M.notResolved);
        const change = bank.deleteContact(String(a.contactId));
        if (!change.ok || !change.contact)
          return failure(change.errorCode ?? ErrorCodes.notFound, change.message ?? M.changeFailed);
        ledger.remove(ctx.conversationId, String(a.contactId));
        return success({ deleted: true, name: change.contact.name, historyKept: true });
      }
    }),

    tool({
      name: ToolNames.getAccountSummary,
      kind: 'knowledge-retrieval',
      mutability: 'ReadOnly',
      description: "Get the account holder, bank, masked account number, balance and today's transfer limit.",
      inputSchema: SCHEMAS[ToolNames.getAccountSummary],
      execute: () => {
        const limit = bank.dailyLimit();
        const acct = bank.account;
        return success({
          holderName: acct.holderName,
          bankName: acct.bankName,
          maskedNumber: last4(stripSeparators(acct.accountNumber)),
          balance: toDollars(acct.balance),
          currency: 'USD',
          dailyLimit: {
            limit: toDollars(limit.limit),
            usedToday: toDollars(limit.usedToday),
            remaining: toDollars(limit.remaining),
            resetsAt: isoDate(limit.resetsAt)
          }
        });
      }
    }),

    tool({
      name: ToolNames.getReceiveDetails,
      mutability: 'ReadOnly',
      description:
        "Get the customer's masked account number. Full bank details and the QR code are on the Receive money page.",
      inputSchema: SCHEMAS[ToolNames.getReceiveDetails],
      execute: () => success({ maskedNumber: last4(stripSeparators(bank.account.accountNumber)) })
    })
  ] as RunnerToolInput[];

  return new Map(list.map((t) => [(t as unknown as { name: string }).name, t]));
}
