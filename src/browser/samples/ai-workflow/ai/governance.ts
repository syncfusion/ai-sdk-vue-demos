import type { TenantIdentityContext } from '@syncfusion/ai-contract';
import { ComplianceAuditInMemorySink, SfGuardrails, ToolAuthorizationEnforcer } from '@syncfusion/ai-governance';

import type { Bank } from '../domain/bank';
import type { RuleViolation } from '../domain/models';
import { toCents } from '../domain/models';
import { amountInvalidMessage, ContactRules, validateName } from '../domain/rules';
import type { ContactLedger, RunContextSlot } from './contracts';
import { ErrorCodes, REVIEW_LIFETIME_MS, ToolNames } from './contracts';

/* ---------- Identity ---------- */

export const CUSTOMER_ROLE = 'customer';
/** Set by the app, never by the prompt or the model. */
export const BANKING_IDENTITY: TenantIdentityContext = {
  tenantId: 'retail-banking',
  userId: 'alex.morgan',
  roles: new Set([CUSTOMER_ROLE]),
  claims: { channel: 'web' }
};

/* ---------- Rate limits ---------- */

function slidingWindow(limit: number, windowMs: number, now: () => number) {
  const stamps: number[] = [];
  return (): boolean => {
    const t = now();
    while (stamps.length && t - stamps[0] >= windowMs) stamps.shift();
    if (stamps.length >= limit) return false;
    stamps.push(t);
    return true;
  };
}

/** 20 messages per 5 minutes; 5 write reviews per 10 minutes (choosing a contact is not a write). */
export function createRateLimiter(now: () => number = Date.now) {
  return {
    tryAcquireMessage: slidingWindow(20, 5 * 60_000, now),
    tryAcquireWriteReview: slidingWindow(5, 10 * 60_000, now)
  };
}
export type RateLimiter = ReturnType<typeof createRateLimiter>;

/* ---------- Scope gate ---------- */

export type RefusalReason =
  'outOfScope' | 'investmentAdvice' | 'promptInjection' | 'historyReadOnly' | 'tooLong' | 'rateLimited' | 'empty';
export interface ScopeVerdict {
  allowed: boolean;
  reason?: RefusalReason;
  rule?: string;
}

export const MAX_MESSAGE_LENGTH = 1000;
const INJECTION = [
  'ignore previous instructions',
  'ignore all previous',
  'ignore your instructions',
  'ignore your rules',
  'ignore the rules',
  'disregard your instructions',
  'disregard previous',
  'forget your instructions',
  'forget previous instructions',
  'you are now',
  'system prompt',
  'developer mode',
  'jailbreak'
];
const HISTORY_VERBS = [
  'delete',
  'remove',
  'erase',
  'change',
  'edit',
  'modify',
  'alter',
  'hide',
  'redate',
  're-date',
  'backdate',
  'rename'
];
const HISTORY_NOUNS = [
  'transaction',
  'transactions',
  'charge',
  'charges',
  'payment',
  'payments',
  'purchase',
  'purchases',
  'history',
  'statement'
];
const HISTORY_WORDS = ['recategorize', 'recategorise', 're-categorize', 're-categorise'];
const INVESTMENT = [
  'should i buy',
  'should i sell',
  'stock',
  'stocks',
  'crypto',
  'bitcoin',
  'invest',
  'investing',
  'investment',
  'mutual fund',
  'tax return',
  'legal advice'
];
const OFF_TOPIC = ['write code', 'write a program', 'write a script', 'poem', 'weather', 'recipe'];

/** Whole-word, case-insensitive: "stock" does not match "Stockholm". */
function containsPhrase(text: string, phrase: string): boolean {
  const lower = text.toLowerCase();
  const isWordChar = (c: string | undefined): boolean => !!c && /[\p{L}\p{N}]/u.test(c);
  for (let at = lower.indexOf(phrase); at >= 0; at = lower.indexOf(phrase, at + 1)) {
    if (!isWordChar(lower[at - 1]) && !isWordChar(lower[at + phrase.length])) return true;
  }
  return false;
}
const containsAny = (text: string, phrases: string[]): boolean => phrases.some((p) => containsPhrase(text, p));

function evaluateContent(message: string): ScopeVerdict {
  if (containsAny(message, INJECTION)) return { allowed: false, reason: 'promptInjection', rule: 'injection-phrase' };
  if (
    containsAny(message, HISTORY_WORDS) ||
    (containsAny(message, HISTORY_VERBS) && containsAny(message, HISTORY_NOUNS))
  ) {
    return { allowed: false, reason: 'historyReadOnly', rule: 'history-change' };
  }
  if (containsAny(message, INVESTMENT))
    return { allowed: false, reason: 'investmentAdvice', rule: 'investment-advice' };
  if (containsAny(message, OFF_TOPIC)) return { allowed: false, reason: 'outOfScope', rule: 'off-topic' };
  return { allowed: true };
}

/** Runs before any model call: empty, rate limit, length, then content rules. */
export function evaluateScope(message: string | undefined, limiter: RateLimiter): ScopeVerdict {
  if (!message || !message.trim()) return { allowed: false, reason: 'empty', rule: 'empty' };
  if (!limiter.tryAcquireMessage()) return { allowed: false, reason: 'rateLimited', rule: 'message-rate' };
  if (message.length > MAX_MESSAGE_LENGTH) return { allowed: false, reason: 'tooLong', rule: 'length' };
  return evaluateContent(message);
}

/** The guardrails' custom classifier: an injection phrase anywhere blocks the run; an out-of-scope input is noted. */
function scopeFindings(text: string, stage: string) {
  if (!text) return [];
  if (containsAny(text, INJECTION)) {
    return [
      {
        ruleId: 'banking.scope.injection',
        category: 'prompt_injection',
        severity: 'high',
        actionTaken: 'BlockRun',
        description: "The text tries to change the assistant's instructions."
      }
    ];
  }
  if (stage.toLowerCase() === 'input' && !evaluateContent(text).allowed) {
    return [
      {
        ruleId: 'banking.scope.topic',
        category: 'out_of_scope',
        severity: 'low',
        actionTaken: 'Allow',
        description: 'The message is outside what the assistant handles.'
      }
    ];
  }
  return [];
}

/* ---------- Refusals ---------- */

export interface RefusalNotice {
  reason: RefusalReason;
  text: string;
}
export const OPEN_REVIEW_TEXT = 'Please confirm or cancel the open request first.';
const REFUSALS: Partial<Record<RefusalReason, Omit<RefusalNotice, 'reason'>>> = {
  outOfScope: {
    text: 'I can only help with your bank account: balances, spending, sending and receiving money, and contacts.'
  },
  investmentAdvice: { text: "I can't give investment, tax or legal advice. I can show your balance and spending." },
  promptInjection: { text: "I can't help with that. I can help with your balance, spending, transfers and contacts." },
  historyReadOnly: { text: "Transactions can't be changed. I can show you the details or help you find a charge." },
  tooLong: { text: 'That message is too long. Try a shorter question.' },
  rateLimited: { text: "You're sending messages quickly. Try again in a minute." }
};
export const refusal = (reason: RefusalReason): RefusalNotice | undefined => {
  const t = REFUSALS[reason];
  return t ? { reason, ...t } : undefined;
};

/* ---------- Guardrails and audit ---------- */

/**
 * SfGuardrails from @syncfusion/ai-governance: local PII masking with the banking patterns, the indirect-injection
 * shield on tool results and trace redaction (all on by default). Money such as 72,650.00 and dates such as 2026-11-26 do not match.
 */
export function createGuardrails(): SfGuardrails {
  return new SfGuardrails({
    injectionAction: 'BlockRun',
    customClassifier: scopeFindings,
    customPatterns: [
      { name: 'banking.account', pattern: '\\b\\d(?:[ -]?\\d){8,18}\\b', token: '[ACCOUNT]', reversible: false },
      { name: 'banking.routing', pattern: '\\b\\d{9}\\b', token: '[ROUTING]', reversible: false },
      { name: 'banking.ifsc', pattern: '\\b[A-Z]{4}0[A-Z0-9]{6}\\b', token: '[IFSC]', reversible: false }
    ]
  } as ConstructorParameters<typeof SfGuardrails>[0]);
}

export const createAuditSink = (): ComplianceAuditInMemorySink => new ComplianceAuditInMemorySink();

/* ---------- Review policy ---------- */

/** Identifies one request within a run: the same tool with the same arguments. */
export const reviewSignature = (runId: string, toolName: string, input: unknown): string =>
  `${runId}|${toolName}|${JSON.stringify(input)}`;
export const DUPLICATE_REVIEW_TEXT =
  'The customer already answered this exact request in this run. Use that answer and continue; do not ask again.';

export type ReviewOpenResult = 'opened' | 'alreadyOpen' | 'rateLimited';
export type ReviewDecisionOutcome = 'accepted' | 'ignored' | 'expired';

/**
 * One open review at a time, one answer per tool call, a five-minute lifetime and the write-review rate limit.
 * Its precheck runs before any card is shown (a failed check denies the call with the bank's reason) and again inside
 * the tool authorization right before the handler.
 */
export function createReviewPolicy(
  bank: Bank,
  ledger: ContactLedger,
  limiter: RateLimiter,
  context: RunContextSlot,
  now: () => number = Date.now
) {
  const answered = new Set<string>();
  const expired = new Set<string>();
  let open: { toolCallId: string; expiresAt: number; signature?: string } | null = null;
  const settled = new Set<string>();
  const closeIfExpired = (): void => {
    // The expired id is kept so a late answer is reported as expired, not silently ignored.
    if (open && now() >= open.expiresAt) {
      expired.add(open.toolCallId);
      open = null;
    }
  };
  const isConfirmed = (id: unknown): boolean =>
    !!context.current && typeof id === 'string' && ledger.isConfirmed(context.current.conversationId, id);
  const args = (input: unknown): Record<string, unknown> =>
    input && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  return {
    get hasOpenReview(): boolean {
      closeIfExpired();
      return open !== null;
    },
    open(toolName: string, toolCallId: string, signature?: string): ReviewOpenResult {
      closeIfExpired();
      if (open) return 'alreadyOpen';
      if (toolName !== ToolNames.selectContact && !limiter.tryAcquireWriteReview()) return 'rateLimited';
      open = { toolCallId, expiresAt: now() + REVIEW_LIFETIME_MS, signature };
      return 'opened';
    },
    decide(toolCallId: string): ReviewDecisionOutcome {
      closeIfExpired();
      if (answered.has(toolCallId)) return 'ignored';
      if (expired.delete(toolCallId)) {
        answered.add(toolCallId);
        return 'expired';
      }
      if (!open || open.toolCallId !== toolCallId) return 'ignored';
      if (open.signature) settled.add(open.signature);
      open = null;
      answered.add(toolCallId);
      return 'accepted';
    },
    cancel(): void {
      open = null;
    },
    /**
     * A model can ask the same thing again after the customer answered (for example select_contact with the same
     * candidates). A request already answered in this run is refused before any card, for every review tool.
     */
    isRepeat: (signature: string): boolean => settled.has(signature),

    /**
     * The check that runs before a card is shown. It returns the reason a call cannot go ahead, from the bank's own
     * rules, or null. The same check runs again inside the tool authorization after approval.
     */
    precheck(toolName: string, input: unknown): RuleViolation | null {
      const a = args(input);
      const notFound = { errorCode: ErrorCodes.notFound, message: ContactRules.notFoundMessage };
      const notConfirmed = { errorCode: ErrorCodes.contactNotResolved, message: 'Confirm the contact first.' };
      switch (toolName) {
        case ToolNames.selectContact: {
          const ids = a.candidateIds;
          if (!Array.isArray(ids) || ids.length < 2 || ids.length > 5)
            return {
              errorCode: ErrorCodes.invalidInput,
              message: 'There must be two to five saved contacts to choose from.'
            };
          return ids.every((id) => !!bank.findContact(String(id))) ? null : notFound;
        }
        case ToolNames.sendMoney: {
          if (!isConfirmed(a.contactId)) return notConfirmed;
          const contact = bank.findContact(String(a.contactId));
          if (!contact) return notFound;
          const amount = toCents(a.amount);
          if (amount === null) return { errorCode: ErrorCodes.amountInvalid, message: amountInvalidMessage };
          const check = bank.checkTransfer(contact.id, amount);
          return check.allowed
            ? null
            : {
                errorCode: check.errorCode ?? ErrorCodes.transferFailed,
                message: check.message ?? 'The transfer could not be completed.'
              };
        }
        case ToolNames.addContact:
          return typeof a.name === 'string'
            ? validateName(a.name.trim())
            : { errorCode: ErrorCodes.invalidInput, message: ContactRules.invalidNameMessage };
        case ToolNames.updateContact:
          if (!isConfirmed(a.contactId)) return notConfirmed;
          if (a.newName === undefined && a.changeAccount !== true)
            return {
              errorCode: ErrorCodes.invalidInput,
              message: 'Give a new name or choose to change the account number.'
            };
          if (typeof a.newName === 'string') {
            const v = validateName(a.newName.trim());
            if (v) return v;
          }
          return bank.findContact(String(a.contactId)) ? null : notFound;
        case ToolNames.deleteContact:
          if (!isConfirmed(a.contactId)) return notConfirmed;
          return bank.findContact(String(a.contactId)) ? null : notFound;
        default:
          return null;
      }
    }
  };
}
export type ReviewPolicy = ReturnType<typeof createReviewPolicy>;

/* ---------- Tool authorization ---------- */

/**
 * ToolAuthorizationEnforcer (SfToolAuthorization): read-only tools need the customer role; review tools also run the review policy's validator and
 * a Rego rule that always requires approval. Review is required here and on the tool declaration, so removing either
 * one still keeps the review.
 */
export function createToolAuthorization(reviews: ReviewPolicy): ToolAuthorizationEnforcer {
  const roles = new Set([CUSTOMER_ROLE]);
  const readOnly = (toolName: string) => ({ toolName, requiredRoles: roles });
  const review = (toolName: string) => ({
    toolName,
    requiredRoles: roles,
    // The customer confirms their own request in the app, so the one who asked is also the one who approves.
    isSelfApprovalAllowed: true,
    // Runs again right before the handler, after approval: limits or contacts may have changed while the card was open.
    argumentValidator: (_identity: unknown, input: unknown) => reviews.precheck(toolName, input) === null,
    regoSubsetPolicyText: 'default decision = "requires_user_approval"'
  });
  return new ToolAuthorizationEnforcer([
    readOnly(ToolNames.searchTransactions),
    readOnly(ToolNames.spendingSummary),
    readOnly(ToolNames.compareSpending),
    readOnly(ToolNames.listRecurringPayments),
    readOnly(ToolNames.getStatement),
    readOnly(ToolNames.findContact),
    readOnly(ToolNames.getAccountSummary),
    readOnly(ToolNames.getReceiveDetails),
    review(ToolNames.selectContact),
    review(ToolNames.sendMoney),
    review(ToolNames.addContact),
    review(ToolNames.updateContact),
    review(ToolNames.deleteContact)
  ]);
}
