import { ErrorCodes as BankErrors } from '../domain/rules';

export const ToolNames = {
  searchTransactions: 'search_transactions',
  spendingSummary: 'spending_summary',
  compareSpending: 'compare_spending',
  listRecurringPayments: 'list_recurring_payments',
  getStatement: 'get_statement',
  findContact: 'find_contact',
  selectContact: 'select_contact',
  sendMoney: 'send_money',
  addContact: 'add_contact',
  updateContact: 'update_contact',
  deleteContact: 'delete_contact',
  getAccountSummary: 'get_account_summary',
  getReceiveDetails: 'get_receive_details'
} as const;

export const ErrorCodes = {
  ...BankErrors,
  ambiguousMatch: 'ambiguous_match',
  contactNotResolved: 'contact_not_resolved',
  secureInputMissing: 'secure_input_missing',
  deniedByCustomer: 'denied_by_customer',
  reviewExpired: 'review_expired',
  historyReadOnly: 'history_read_only',
  transferFailed: 'transfer_failed'
} as const;

/** Every tool returns `{ok, data}` or `{ok:false, error:{code, message}}` and never throws. */
export interface ToolEnvelope<T = unknown> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

const MAX_MESSAGE = 200;
export const success = <T>(data: T): string => JSON.stringify({ ok: true, data });
export const failure = (code: string, message: string): { text: string; failed: true } => ({
  text: JSON.stringify({ ok: false, error: { code, message: message.slice(0, MAX_MESSAGE) } }),
  failed: true
});

export function parseEnvelope<T = Record<string, unknown>>(text: unknown): ToolEnvelope<T> | undefined {
  if (typeof text !== 'string') return undefined;
  // The guardrails' injection shield wraps tool results as <untrusted_data_… source="tool:…">…</untrusted_data_…>.
  const inner = /^\s*<untrusted_data_[^>]*>([\s\S]*)<\/untrusted_data_[^>]*>\s*$/.exec(text)?.[1] ?? text;
  try {
    return JSON.parse(inner) as ToolEnvelope<T>;
  } catch {
    return undefined;
  }
}

/* ---------- Reviews ---------- */

export type ReviewKind = 'contactChoice' | 'transfer' | 'contactAdd' | 'contactEdit' | 'contactDelete';
export const REVIEW_LIFETIME_MS = 5 * 60 * 1000;
export const ACCOUNT_REF_PREFIX = 'sec_';

export const REVIEW_KIND_BY_TOOL: Partial<Record<string, ReviewKind>> = {
  [ToolNames.selectContact]: 'contactChoice',
  [ToolNames.sendMoney]: 'transfer',
  [ToolNames.addContact]: 'contactAdd',
  [ToolNames.updateContact]: 'contactEdit',
  [ToolNames.deleteContact]: 'contactDelete'
};

export interface ReviewRequest {
  runId: string;
  toolCallId: string;
  toolName: string;
  kind: ReviewKind;
  toolArguments: Record<string, unknown>;
  expiresAt: number;
}

export interface ApprovalDecision {
  result: 'approved' | 'denied';
  editedArguments?: Record<string, unknown>;
}

/* ---------- Run context ---------- */

/**
 * What a tool handler needs that the model must not supply: the conversation, the run and, after a review, the
 * approved tool call. MAUI kept it in AsyncLocal; here the orchestrator owns one mutable slot, which is safe because a
 * conversation runs one agent at a time.
 */
/** `signal` is the run's Stop signal: the SDK does not hand one to tool handlers, so a slow tool reads it from here. */
export interface RunContext {
  conversationId: string;
  runId: string;
  approvedToolCallId?: string;
  signal?: AbortSignal;
}
export interface RunContextSlot {
  current?: RunContext;
}

/* ---------- Contact resolution ledger ---------- */

/** Contacts the customer has pinned down in this conversation (unique match, card choice or a new contact). */
export function createContactLedger() {
  const confirmed = new Map<string, Set<string>>();
  const add = (conversationId: string, contactId: string): void => {
    let set = confirmed.get(conversationId);
    if (!set) confirmed.set(conversationId, (set = new Set()));
    set.add(contactId);
  };
  return {
    confirmUnique: add,
    confirmSelected: add,
    isConfirmed: (conversationId: string, contactId: string): boolean =>
      confirmed.get(conversationId)?.has(contactId) ?? false,
    remove(conversationId: string, contactId: string): void {
      const set = confirmed.get(conversationId);
      if (set?.delete(contactId) && set.size === 0) confirmed.delete(conversationId);
    },
    clear: (conversationId: string): void => {
      confirmed.delete(conversationId);
    }
  };
}
export type ContactLedger = ReturnType<typeof createContactLedger>;

/* ---------- Secure input vault ---------- */

/**
 * Account numbers typed on a review card. The model and the transcript only ever see the `sec_…` reference; the number
 * is read once by the tool and then dropped.
 */
export function createSecureInputVault(now: () => number = Date.now) {
  const entries = new Map<string, { value: string; expiresAt: number }>();
  const sweep = (): void => {
    const t = now();
    for (const [ref, entry] of entries) if (t >= entry.expiresAt) entries.delete(ref);
  };
  return {
    put(accountNumber: string, lifetimeMs = REVIEW_LIFETIME_MS): string {
      sweep();
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const ref = ACCOUNT_REF_PREFIX + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      entries.set(ref, { value: accountNumber, expiresAt: now() + lifetimeMs });
      return ref;
    },
    take(ref: string): string | null {
      sweep();
      const entry = entries.get(ref);
      entries.delete(ref);
      return entry?.value ?? null;
    }
  };
}
export type SecureInputVault = ReturnType<typeof createSecureInputVault>;
