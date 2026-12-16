import type {
  Account,
  Cents,
  Contact,
  DailyLimitStatus,
  RecipientStatus,
  RuleViolation,
  Transaction,
  TransactionStatus
} from './models';
import { addDays, startOfDay } from './models';
import {
  ContactRules,
  ErrorCodes,
  TransferRules,
  accountsMatch,
  evaluateTransfer,
  stripSeparators,
  validateAccount,
  validateName
} from './rules';

/** In-memory bank for one sample visit. Nothing leaves the page and no real funds move. */

export interface ContactChange {
  ok: boolean;
  errorCode?: string;
  message?: string;
  contact?: Contact;
}
export interface TransferCheck {
  allowed: boolean;
  errorCode?: string;
  message?: string;
  limit: DailyLimitStatus;
}
export interface TransferRequest {
  contactId?: string;
  recipientName: string;
  recipientAccount: string;
  amount: Cents;
  note?: string;
  idempotencyKey: string;
}
export interface TransferResult {
  ok: boolean;
  errorCode?: string;
  message?: string;
  transactionId?: string;
  balanceAfter: Cents;
  limit: DailyLimitStatus;
}

const HISTORY_DAYS = 90;
const PROCESSING_MS = 600;

const HISTORY_EXAMPLES: { merchant: string; category: string; amount: Cents; status: TransactionStatus }[] = [
  { merchant: 'Whole Foods Market', category: 'Groceries', amount: -8420, status: 'Settled' },
  { merchant: 'Uber Technologies', category: 'Ride share', amount: -2450, status: 'Pending' },
  { merchant: 'ACME Corp', category: 'Payroll Direct Deposit', amount: 345000, status: 'Settled' },
  { merchant: 'Coffee Roasters', category: 'Coffee', amount: -675, status: 'Settled' },
  { merchant: 'Michael S.', category: 'Transfer from Michael S.', amount: 12000, status: 'Settled' },
  { merchant: 'Netflix Digital', category: 'Netflix Subscription', amount: -1999, status: 'Settled' },
  { merchant: 'Shell Gasoline', category: 'Fuel', amount: -4500, status: 'Settled' }
];

const contactId = (n: number): string => `c-${String(n).padStart(3, '0')}`;
const transactionId = (n: number): string => `t-${String(n).padStart(4, '0')}`;

function seedContacts(now: Date): Contact[] {
  const longAgo = new Date(now.getTime() - 90 * 86_400_000);
  const c = (
    n: number,
    name: string,
    accountNumber: string,
    addedAt = longAgo,
    status: RecipientStatus = 'ready'
  ): Contact => ({ id: contactId(n), name, accountNumber, status, addedAt });
  return [
    c(1, 'Sarah Jenkins', '5521009087'),
    c(16, 'Sarah Lee', '5521006632'),
    c(2, 'David Chen', '5521003312', longAgo, 'blocked'),
    c(3, 'Emma Walker', '5521005541', longAgo, 'bankUnavailable'),
    c(4, 'Michael Stevens', '5521002046', new Date(now.getTime() - 2 * 3_600_000)),
    c(5, 'Olivia Bennett', '5521001180', longAgo, 'accountClosed'),
    c(6, 'Liam Kowalski', '5521007721', longAgo, 'verificationRequired'),
    c(7, 'Sophia Rivera', '5521004093'),
    c(8, 'Noah Patel', '5521005527', longAgo, 'blocked'),
    c(9, 'Ava Thompson', '5521008812', longAgo, 'bankUnavailable'),
    c(10, 'Ethan Hughes', '5521003305'),
    c(11, 'Mia Lopez', '5521009940'),
    c(12, 'Lucas M.', '5098 3371 6642 2718'),
    c(13, 'Isabella D.', '3829 7714 0095 6603'),
    c(14, 'James F.', '2210 9946 5583 7074'),
    c(15, 'Charlotte G.', '8167 4402 3319 1259')
  ];
}

function seedTransactions(now: Date): Transaction[] {
  const today = startOfDay(now);
  const out: Transaction[] = [];
  for (let daysAgo = 0; daysAgo < HISTORY_DAYS; daysAgo++) {
    const ex = HISTORY_EXAMPLES[daysAgo % HISTORY_EXAMPLES.length];
    // A subscription charges monthly, not every week.
    if (ex.category === 'Netflix Subscription' && Math.floor(daysAgo / 7) % 4 !== 0) continue;
    let ts = addDays(today, -daysAgo);
    if (daysAgo > 0)
      ts = new Date(ts.getFullYear(), ts.getMonth(), ts.getDate(), 9 + (daysAgo % 8), (daysAgo * 13) % 60);
    out.push({
      id: transactionId(daysAgo + 1),
      kind: ex.amount < 0 ? 'purchase' : 'credit',
      merchant: ex.merchant,
      category: ex.category,
      timestamp: ts,
      amount: ex.amount,
      status: ex.status
    });
  }
  // An earlier transfer today, so the daily limit shows used and remaining amounts on first launch.
  const earlier = new Date(now.getTime() - 3_600_000);
  out.push({
    id: 't-0031',
    kind: 'transfer',
    contactId: 'c-010',
    merchant: 'Ethan Hughes',
    category: 'Transfer',
    timestamp: earlier < today ? today : earlier,
    amount: -250_000,
    status: 'Settled'
  });
  return out;
}

export type Bank = ReturnType<typeof createBank>;

export function createBank(clock: () => Date = () => new Date()) {
  const listeners = new Set<() => void>();
  const changed = (): void => listeners.forEach((fn) => fn());
  const transfers = new Map<string, Promise<TransferResult>>();
  let nextTransaction = 100;

  const account: Account = {
    holderName: 'Alex Morgan',
    accountNumber: '4582991038217740',
    bankName: 'Syncfusion Bank',
    routingNumber: '021000089',
    ifsc: 'ANC0098241',
    accountType: 'Personal Checking',
    balance: 7_265_000
  };
  const contacts: Contact[] = seedContacts(clock());
  let nextContact = contacts.length + 1;
  let seedDay = '';
  let seeded: Transaction[] = [];
  /** Newest first. */
  const transactions: Transaction[] = [];

  /** Rebuilds the seeded history when the day changes; recorded transfers stay. */
  function refreshHistory(): void {
    const now = clock();
    const day = startOfDay(now).toDateString();
    if (day === seedDay) return;
    seedDay = day;
    for (const t of seeded) transactions.splice(transactions.indexOf(t), 1);
    seeded = seedTransactions(now);
    transactions.push(...seeded);
    transactions.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }
  refreshHistory();

  const findContact = (id: string): Contact | undefined => contacts.find((c) => c.id === id);
  const findByAccount = (account: string, exceptId?: string): Contact | undefined =>
    contacts.find((c) => c.id !== exceptId && accountsMatch(c.accountNumber, account));

  const usedToday = (forContact?: string): Cents => {
    const start = startOfDay(clock()).getTime();
    return transactions
      .filter(
        (t) => t.kind === 'transfer' && t.timestamp.getTime() >= start && (!forContact || t.contactId === forContact)
      )
      .reduce((sum, t) => sum - t.amount, 0);
  };

  const dailyLimit = (): DailyLimitStatus => {
    const used = usedToday();
    return {
      limit: TransferRules.dailyLimit,
      usedToday: used,
      remaining: Math.max(0, TransferRules.dailyLimit - used),
      resetsAt: addDays(startOfDay(clock()), 1)
    };
  };

  const evaluate = (amount: Cents, contact: Contact | null): RuleViolation | null =>
    evaluateTransfer(amount, account.balance, usedToday(), contact, contact ? usedToday(contact.id) : 0, clock());

  const refuse = (v: RuleViolation): ContactChange => ({ ok: false, errorCode: v.errorCode, message: v.message });

  async function executeTransfer(req: TransferRequest, signal?: AbortSignal): Promise<TransferResult> {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, PROCESSING_MS);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true }
      );
    }).catch((error: unknown) => {
      // Nothing was debited, so a retry with the same key must be allowed to run.
      transfers.delete(req.idempotencyKey);
      throw error;
    });
    // Everything below is synchronous, so the rules and the debit see the same data.
    const contact = req.contactId
      ? (findContact(req.contactId) ?? null)
      : (findByAccount(req.recipientAccount) ?? null);
    if (req.contactId && !contact)
      return {
        ok: false,
        errorCode: ErrorCodes.notFound,
        message: ContactRules.notFoundMessage,
        balanceAfter: account.balance,
        limit: dailyLimit()
      };
    const violation = evaluate(req.amount, contact);
    if (violation) return { ok: false, ...violation, balanceAfter: account.balance, limit: dailyLimit() };
    const id = transactionId(nextTransaction++);
    account.balance -= req.amount;
    transactions.unshift({
      id,
      kind: 'transfer',
      idempotencyKey: req.idempotencyKey,
      contactId: contact?.id,
      merchant: req.recipientName.trim(),
      category: req.note?.trim() || 'Transfer',
      timestamp: clock(),
      amount: -req.amount,
      status: 'Settled'
    });
    changed();
    return { ok: true, transactionId: id, balanceAfter: account.balance, limit: dailyLimit() };
  }

  return {
    account,
    contacts,
    transactions,
    now: clock,
    refreshHistory,
    findContact,
    dailyLimit,
    usedToday,
    onChange(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    addContact(name: string, accountNumber: string): ContactChange {
      const trimmed = name.trim();
      const digits = stripSeparators(accountNumber.trim());
      const v = validateName(trimmed) ?? validateAccount(digits);
      if (v) return refuse(v);
      if (findByAccount(digits))
        return refuse({ errorCode: ErrorCodes.duplicateAccount, message: ContactRules.duplicateAccountMessage });
      const contact: Contact = {
        id: contactId(nextContact++),
        name: trimmed,
        accountNumber: digits,
        status: 'ready',
        addedAt: clock()
      };
      contacts.unshift(contact);
      changed();
      return { ok: true, contact };
    },

    updateContact(id: string, newName?: string, newAccount?: string): ContactChange {
      const index = contacts.findIndex((c) => c.id === id);
      const existing = contacts[index];
      if (!existing) return refuse({ errorCode: ErrorCodes.notFound, message: ContactRules.notFoundMessage });
      if (newName === undefined && newAccount === undefined)
        return refuse({ errorCode: ErrorCodes.invalidInput, message: 'Enter a new name or a new account number.' });
      let name = existing.name;
      if (newName !== undefined) {
        name = newName.trim();
        const v = validateName(name);
        if (v) return refuse(v);
      }
      let accountNumber = existing.accountNumber;
      let accountChanged = false;
      if (newAccount !== undefined) {
        const digits = stripSeparators(newAccount.trim());
        const v = validateAccount(digits);
        if (v) return refuse(v);
        if (findByAccount(digits, existing.id))
          return refuse({ errorCode: ErrorCodes.duplicateAccount, message: ContactRules.duplicateAccountMessage });
        accountChanged = !accountsMatch(existing.accountNumber, digits);
        if (accountChanged) accountNumber = digits;
      }
      if (!accountChanged && name === existing.name) return { ok: true, contact: existing };
      // Status and addedAt carry over: the bank owns the status, and only an account change restarts cooling-off.
      const updated: Contact = {
        ...existing,
        name,
        accountNumber,
        accountChangedAt: accountChanged ? clock() : existing.accountChangedAt
      };
      contacts[index] = updated;
      changed();
      return { ok: true, contact: updated };
    },

    deleteContact(id: string): ContactChange {
      const index = contacts.findIndex((c) => c.id === id);
      if (index < 0) return refuse({ errorCode: ErrorCodes.notFound, message: ContactRules.notFoundMessage });
      const [removed] = contacts.splice(index, 1);
      changed();
      // History keeps the transfers and their contactId.
      return { ok: true, contact: removed };
    },

    checkTransfer(id: string, amount: Cents): TransferCheck {
      const limit = dailyLimit();
      const contact = findContact(id);
      if (!contact)
        return { allowed: false, errorCode: ErrorCodes.notFound, message: ContactRules.notFoundMessage, limit };
      const v = evaluate(amount, contact);
      return v ? { allowed: false, ...v, limit } : { allowed: true, limit };
    },

    /** The same key shares one promise, so a second tap during processing cannot debit twice. */
    transfer(req: TransferRequest, signal?: AbortSignal): Promise<TransferResult> {
      const first = transfers.get(req.idempotencyKey);
      if (first) return first;
      const task = executeTransfer(req, signal);
      transfers.set(req.idempotencyKey, task);
      return task;
    }
  };
}
