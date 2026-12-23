import type { AIProvider, RunRecord } from '@syncfusion/ai-contract';
import type { RunnerOptions, RunnerToolInput } from '@syncfusion/ai-core';
import { Output, SfRunner, isStepCount } from '@syncfusion/ai-core';

import { isoDate } from '../domain/models';
import { REVIEW_LIFETIME_MS, ToolNames } from './contracts';

/* ---------- Agents ---------- */

export type AgentId = 'transactions' | 'payments' | 'beneficiaries' | 'accountService';
export const AGENT_LABEL: Record<AgentId, string> = {
  transactions: 'Transactions',
  payments: 'Payments',
  beneficiaries: 'Beneficiaries',
  accountService: 'Account service'
};

export interface AgentDefinition {
  id: AgentId;
  instructions: string;
  tools: string[];
  maxToolRounds: number;
  maxRunTokens: number;
}

export const AGENTS: Record<AgentId, AgentDefinition> = {
  transactions: {
    id: 'transactions',
    maxToolRounds: 3,
    maxRunTokens: 6000,
    tools: [
      ToolNames.searchTransactions,
      ToolNames.spendingSummary,
      ToolNames.compareSpending,
      ToolNames.listRecurringPayments,
      ToolNames.getStatement
    ],
    instructions:
      'Use search_transactions to list or find individual transactions: a merchant, pending charges, the largest purchases. ' +
      "Use spending_summary for how much was spent: pass category or merchant when the customer names one (for example 'on coffee'), so only that is counted, and leave them out for an overall breakdown. " +
      'Use compare_spending when the customer asks whether spending went up or down, or compares two periods. ' +
      'Use list_recurring_payments for subscriptions, regular bills and repeating charges. Use get_statement for money in, money out, income or a statement of a period. ' +
      "Pass period for phrases like 'last month' or 'this week' (the app works out the dates); use fromDate and toDate only for dates the customer gives. " +
      'Spending counts settled purchases only: say so if pending charges could matter.'
  },
  payments: {
    id: 'payments',
    maxToolRounds: 4,
    maxRunTokens: 6000,
    tools: [ToolNames.findContact, ToolNames.selectContact, ToolNames.addContact, ToolNames.sendMoney],
    instructions:
      'Call find_contact first with the name only (no status filter). If there is no match, call add_contact with the name only: the customer types the account number in the approval dialog, then continue with send_money. If uniqueMatch is false, call select_contact with the matching contactIds; never pick one yourself. Once select_contact returns, that contact is chosen: go straight to send_money and never ask again. ' +
      "If the contact's status is not Ready, explain the status. For a Ready contact always call send_money: the app checks the limits, " +
      'and if a limit blocks the transfer, say how much can still be sent today. ' +
      'Then call send_money with the contactId. Do not ask for confirmation in chat: the app shows the confirmation dialog.'
  },
  beneficiaries: {
    id: 'beneficiaries',
    maxToolRounds: 4,
    maxRunTokens: 6000,
    tools: [
      ToolNames.findContact,
      ToolNames.selectContact,
      ToolNames.addContact,
      ToolNames.updateContact,
      ToolNames.deleteContact
    ],
    instructions:
      'Use find_contact to look up contacts. If several match, call select_contact once; its result is the final choice. To add a contact call add_contact with the name only; ' +
      "the customer types the account number in the approval dialog. Never ask for, repeat or accept account numbers in chat. Contact status can't be changed."
  },
  accountService: {
    id: 'accountService',
    maxToolRounds: 2,
    maxRunTokens: 4000,
    tools: [ToolNames.getAccountSummary, ToolNames.getReceiveDetails],
    instructions:
      'Use get_account_summary for the balance and the daily limit. Use get_receive_details when the customer asks for account details or a QR code. ' +
      'Give the masked number as "ending in 1234" (never type asterisks). The app shows the full account details and the QR code in a card below your answer.'
  }
};

/** Agents that can open a review card. Only one of them runs per message. */
export const opensReviews = (agent: AgentId): boolean => agent === 'payments' || agent === 'beneficiaries';

/** Rebuilt on every call, so a chat left open past midnight still gets today's date. */
export function preamble(firstName: string, today: Date): string {
  return `You are the Syncfusion Banking assistant for ${firstName}. Today is ${isoDate(today)}. Currency is USD. Every amount in a tool result is in US dollars with up to two decimals, never cents.
Use only your tools for account data. Never guess amounts, names or balances.
Keep answers brief. Never write a sentence before a tool call (no "Let me look that up"): call the tool first, then answer once, after the tool result. The app shows transactions, spending, contact lists, account summary, receive details and transfer results as cards. Answer the customer's question in one short sentence that states the key figure from the tool result (the total and how many purchases, a balance, a count) and the period in plain words ("in November", "this week"); never repeat a card's rows in a list or table, and never tell the customer to look at a card for the answer. Use Markdown lists or tables only for information no card shows.
Never give investment, tax or legal advice.
Transaction history is read-only: never offer to edit, delete, hide or recategorize a transaction.
Changes to money or contacts happen only after the customer confirms in the app's approval dialog; never say
something is done before the tool result says so, and never treat a chat message as a confirmation.
Transfers are recorded in the app. No funds move between banks.
You are one of several assistants and each has its own tools: when a banking request has parts your tools do not cover (such as sending money while you only read the account), another assistant does them right after you. Answer only what your tools cover, and never mention the other parts, missing tools or what you cannot do. Only if part of the request has nothing to do with banking, say you can't help with that part.`;
}

export const FixedReplies = {
  greeting: 'Hi! I can show your balance and spending, send money, and manage your contacts.',
  thanks: "You're welcome!",
  clarify: 'What would you like to do?',
  oneReviewAtATime: "I'll start with that. Ask me about the other request once you've answered the card."
};

/* ---------- Conversation memory ---------- */

export { createThreadMemory } from './memory';
export type { ConversationMemory, ThreadMemory } from './memory';

/* ---------- Intent router ---------- */

export type RouterIntent = AgentId;
export type RouterReply = 'none' | 'greeting' | 'thanks' | 'outOfScope' | 'historyReadOnly' | 'clarify';
export interface RouterDecision {
  inScope: boolean;
  intents: RouterIntent[];
  reply: RouterReply;
  confidence: number;
}

export const ROUTER_SCHEMA = {
  type: 'object',
  properties: {
    inScope: { type: 'boolean' },
    intents: {
      type: 'array',
      items: { type: 'string', enum: ['transactions', 'payments', 'beneficiaries', 'accountService'] }
    },
    reply: { type: 'string', enum: ['none', 'greeting', 'thanks', 'outOfScope', 'historyReadOnly', 'clarify'] },
    confidence: { type: 'number', minimum: 0, maximum: 1 }
  },
  required: ['inScope', 'intents', 'reply', 'confidence'],
  additionalProperties: false
};

const ROUTER_PROMPT = `Classify a message for Syncfusion Banking, a personal banking app. It can list and search transactions,
summarize and compare spending, list subscriptions and recurring payments, summarize a period like a statement (money in and out), send money to saved contacts, find, add, edit or delete contacts, show balance, daily limit and account details,
show the receive QR code.
Transaction history cannot be edited, deleted or recategorized (reply historyReadOnly).
Anything else is out of scope, including investment, tax or legal advice and general knowledge.
A request to do something or to see data sets intents with reply none: "show my contacts" is
beneficiaries, "show my history" is transactions, "my balance" is accountService, "receive details" is accountService.
Reply clarify only when you cannot tell which intent applies.
Sending money is payments only: that agent finds the contact itself. Editing a contact's details is beneficiaries.
A greeting (hi, hello there, good morning) is reply greeting; thanks is reply thanks.
Return JSON only.`;

const CLARIFY: RouterDecision = { inScope: true, intents: [], reply: 'clarify', confidence: 0 };
const RANK: Record<RouterIntent, number> = { transactions: 0, accountService: 1, beneficiaries: 2, payments: 3 };

/** A greeting or thanks needs no model. */
export function fastPath(text: string): RouterDecision | null {
  const normalized = text
    .trim()
    .replace(/[!.? ]+$/, '')
    .trim()
    .toLowerCase();
  if (['hi', 'hello', 'hey'].includes(normalized))
    return { inScope: true, intents: [], reply: 'greeting', confidence: 1 };
  if (['thanks', 'thank you', 'thx'].includes(normalized))
    return { inScope: true, intents: [], reply: 'thanks', confidence: 1 };
  return null;
}

/** Low confidence asks; out of scope refuses; intents are deduplicated, capped at 3, read-only first. */
export function postProcess(d: RouterDecision): RouterDecision {
  if (d.confidence < 0.5) return CLARIFY;
  if (!d.inScope) return { inScope: false, intents: [], reply: 'outOfScope', confidence: d.confidence };
  if (
    d.reply === 'historyReadOnly' ||
    d.reply === 'outOfScope' ||
    d.reply === 'clarify' ||
    d.reply === 'greeting' ||
    d.reply === 'thanks'
  )
    return { ...d, intents: [] };
  if (!d.intents.length) return CLARIFY;
  const picked = [...new Set(d.intents)].slice(0, 3).sort((a, b) => RANK[a] - RANK[b]);
  return { ...d, reply: 'none', intents: picked };
}

export function routerMessage(
  text: string,
  previousReply: string | undefined,
  currentAgent: AgentId | undefined
): string {
  const prev = previousReply
    ? `\nPrevious assistant reply: "${previousReply.length > 200 ? `${previousReply.slice(0, 200)}...` : previousReply}"`
    : '';
  return `${ROUTER_PROMPT}\n\nUser: Current agent: ${currentAgent ?? 'none'}${prev}\nMessage: "${text}"`;
}

/**
 * The router is a runner with no tools and a JSON output schema (SDK structured output, one repair turn). It sees
 * only the masked text, the current agent and the previous reply shortened to 200 characters.
 */
export function createRouterRunner(provider: AIProvider): SfRunner {
  return new SfRunner({
    provider,
    outputSchema: Output.object({ schema: ROUTER_SCHEMA }),
    instructions: 'Reply with one JSON object only, no other text, that matches the JSON Schema you are given.',
    stopWhen: isStepCount(2), // the router has no tools; the second step is the schema repair turn
    timeout: { totalMs: 25_000 },
    isSpanTimingEnabled: true
  });
}

/** Runs the router and returns the decision with its record, or null on timeout or failure. */
export async function route(
  runner: SfRunner,
  message: string,
  signal: AbortSignal
): Promise<{ decision: RouterDecision | null; record?: RunRecord }> {
  let record: RunRecord | undefined;
  for await (const r of runner.run(message, { abortSignal: signal })) record = r as RunRecord;
  if (!record || record.status !== 'completed') return { decision: null, record };
  const text = record.messages.at(-1)?.text ?? '';
  // The runner already checked the text against ROUTER_SCHEMA (with one repair turn), so it is valid JSON of the right shape.
  return { decision: JSON.parse(text) as RouterDecision, record };
}

/* ---------- Agent runners ---------- */

export interface AgentRunnerDeps {
  provider: AIProvider;
  tools: Map<string, RunnerToolInput>;
  identity: RunnerOptions['identity'];
  authorization: RunnerOptions['authorization'];
  guardrails: RunnerOptions['guardrails'];
  auditSink: RunnerOptions['auditSink'];
  telemetry: RunnerOptions['telemetry'];
  instructionsFor: (agent: AgentDefinition) => string;
}

/** One runner per agent, holding only that agent's tools. */
export function createAgentRunner(def: AgentDefinition, deps: AgentRunnerDeps): SfRunner {
  return new SfRunner({
    provider: deps.provider,
    tools: def.tools.map((name) => {
      const t = deps.tools.get(name);
      if (!t) throw new Error(`There is no banking tool named '${name}'.`);
      return t;
    }),
    identity: deps.identity,
    authorization: deps.authorization,
    guardrails: deps.guardrails,
    auditSink: deps.auditSink,
    telemetry: { ...deps.telemetry, feature: `banking.assistant.${def.id}` },
    instructions: () => deps.instructionsFor(def),
    stopWhen: isStepCount(def.maxToolRounds + 1),
    maxRunTokens: def.maxRunTokens,
    // The run clock keeps running while the run waits on a review card; a payments run can show two (choice, then transfer).
    timeout: {
      totalMs: 30_000 + (opensReviews(def.id) ? 2 * REVIEW_LIFETIME_MS : 0)
    },
    retry: { maxAttempts: 2 },
    isSpanTimingEnabled: true
  });
}
