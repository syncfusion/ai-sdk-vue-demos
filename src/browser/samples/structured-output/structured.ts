import type { StructuredUpdate } from '@syncfusion/ai-core';
import { SfRunner } from '@syncfusion/ai-core';

import { getModelOptions, sessionModel, takeModelError, withOptions } from '../../sdk/model-mode';

type Props = Record<string, unknown>;
export interface ObjectSchema {
  type: 'object';
  additionalProperties?: false;
  required: readonly string[];
  properties: Props;
}
export interface SchemaDef {
  id: string;
  title: string;
  schema: ObjectSchema;
  instructions: string;
}

/** The default schema: the one the first example uses. It goes to the model, to the SDK validator and to the fields panel. */
export const INVOICE_EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['vendor', 'invoiceNumber', 'dueDate', 'currency', 'totalAmount'],
  properties: {
    vendor: { type: 'string', minLength: 1, title: 'Vendor' },
    invoiceNumber: { type: 'string', pattern: '^INV-\\d{4}-\\d{3,}$', title: 'Invoice number' },
    dueDate: { type: 'string', format: 'date', title: 'Due date' },
    currency: { type: 'string', pattern: '^[A-Z]{3}$', title: 'Currency' },
    totalAmount: { type: 'number', minimum: 0, title: 'Total amount' }
  }
} as const;

export const REQUEST_TYPES = ['billing', 'bug', 'feature', 'access', 'other'] as const;
export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export const TICKET_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['customerName', 'email', 'requestType', 'priority', 'summary'],
  properties: {
    customerName: { type: 'string', minLength: 1 },
    email: { type: 'string', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
    requestType: { type: 'string', enum: [...REQUEST_TYPES] },
    priority: { type: 'string', enum: [...PRIORITIES] },
    summary: { type: 'string', minLength: 1 }
  }
} as const;

export const BOOKING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['guestName', 'destination', 'checkIn', 'checkOut', 'travelers'],
  properties: {
    guestName: { type: 'string', minLength: 1 },
    destination: { type: 'string', minLength: 1 },
    checkIn: { type: 'string', format: 'date' },
    checkOut: { type: 'string', format: 'date' },
    travelers: { type: 'number', minimum: 1 },
    hotel: { type: 'string' }
  }
} as const;

export const INVOICE_LINES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['invoiceNumber', 'vendor', 'currency', 'lineItems', 'total'],
  properties: {
    invoiceNumber: { type: 'string', minLength: 1 },
    vendor: { type: 'string', minLength: 1 },
    currency: { type: 'string', pattern: '^[A-Z]{3}$' },
    lineItems: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['description', 'quantity', 'unitPrice'],
        properties: {
          description: { type: 'string', minLength: 1 },
          quantity: { type: 'number', minimum: 1 },
          unitPrice: { type: 'number', minimum: 0 }
        }
      }
    },
    total: { type: 'number', minimum: 0 }
  }
} as const;

const JSON_ONLY =
  'Reply with one JSON object and nothing else: no prose, no code fence. Use only facts in the text; never invent values or leave a key out with a guess. ';

/** The invoice-extraction schema comes first and is the default. The others are reached through the prompt chips. */
export const SCHEMAS: readonly SchemaDef[] = [
  {
    id: 'invoice-extraction',
    title: 'InvoiceExtractionSchema',
    schema: INVOICE_EXTRACTION_SCHEMA as never,
    instructions:
      JSON_ONLY +
      'Keys: vendor, invoiceNumber (INV-YYYY-NNN), dueDate (ISO date, YYYY-MM-DD), currency (three-letter ISO 4217 code such as USD), totalAmount (a number with no currency symbol or thousands separator).'
  },
  {
    id: 'ticket',
    title: 'SupportTicket',
    schema: TICKET_SCHEMA as never,
    instructions:
      JSON_ONLY +
      `Keys: customerName, email, requestType (one of ${REQUEST_TYPES.join(', ')}), priority (one of ${PRIORITIES.join(', ')}), summary.`
  },
  {
    id: 'booking',
    title: 'Booking',
    schema: BOOKING_SCHEMA as never,
    instructions:
      JSON_ONLY +
      'Keys: guestName, destination, checkIn (YYYY-MM-DD), checkOut (YYYY-MM-DD), travelers (number), hotel (optional).'
  },
  {
    id: 'invoice-lines',
    title: 'InvoiceLines',
    schema: INVOICE_LINES_SCHEMA as never,
    instructions:
      JSON_ONLY +
      'Keys: invoiceNumber, vendor, currency (three-letter code), lineItems (array of {description, quantity, unitPrice}), total (number: sum of quantity x unitPrice).'
  }
];

export const DEFAULT_SCHEMA_ID = SCHEMAS[0].id;
export const findSchema = (id: string): SchemaDef => SCHEMAS.find((s) => s.id === id) ?? SCHEMAS[0];

export interface Example {
  id: string;
  label: string;
  schemaId: string;
  prompt: string;
}

export const DESIGN_PROMPT =
  'Extract vendor, invoice number, due date, and line-item total from: Northwind Traders INV-2026-409 due Dec 18, $1,420.00.';

export const EXAMPLES: readonly Example[] = [
  { id: 'invoice', label: 'Invoice extraction', schemaId: 'invoice-extraction', prompt: DESIGN_PROMPT },
  {
    id: 'ticket',
    label: 'Support ticket from an outage',
    schemaId: 'ticket',
    prompt:
      'Create a support ticket for Priya at priya@example.com. Checkout is failing for all customers since this morning. This is urgent.'
  },
  {
    id: 'booking',
    label: 'Booking from an itinerary',
    schemaId: 'booking',
    prompt:
      'Extract the booking details from this itinerary: Maria Lopez and one colleague (2 travelers) arrive in Lisbon on 2026-03-14 and leave on 2026-03-18. They are staying at Hotel Avenida Palace.'
  },
  {
    id: 'invoice-lines',
    label: 'Invoice line items',
    schemaId: 'invoice-lines',
    prompt:
      'Parse this invoice: Invoice INV-2041 from Northwind Supplies, currency USD. 3 x USB-C cable at 12.50 each, 1 x Docking station at 149.00, 2 x Laptop stand at 35.00 each. Total 256.50.'
  }
];

/** The prompt chips of the Demo tab, in order. Each one points at an example; choosing it runs that example. */
export const SUGGESTIONS: readonly { title: string; exampleId: string }[] = [
  { title: 'Extract vendor, number, due date and total from an invoice', exampleId: 'invoice' },
  { title: 'List the line items of an invoice', exampleId: 'invoice-lines' },
  { title: 'Pull booking details from an itinerary', exampleId: 'booking' }
];

export const findExample = (id: string): Example | undefined => EXAMPLES.find((e) => e.id === id);
export const firstExampleFor = (schemaId: string): Example =>
  EXAMPLES.find((e) => e.schemaId === schemaId) ?? EXAMPLES[0];

/* ---------- Run state ---------- */

export type Phase = 'idle' | 'running' | 'complete' | 'failed' | 'stopped' | 'error';

/** What the panels show. `partial` is untrusted and only ever drawn; `value` is set by the validated `complete` update alone. */
export interface RunState {
  phase: Phase;
  partial: Record<string, unknown>;
  completePaths: readonly string[];
  attempt: number;
  value?: Record<string, unknown>;
  violations: readonly string[];
  message?: string;
  durationMs?: number;
}

export const initialState = (): RunState => ({
  phase: 'idle',
  partial: {},
  completePaths: [],
  attempt: 1,
  violations: []
});

const REASONS: Record<string, string> = {
  schema_invalid: 'The answer did not match the schema.',
  timeout: 'The model took too long to answer.'
};

export function applyUpdate(state: RunState, update: StructuredUpdate<Record<string, unknown>>): RunState {
  switch (update.kind) {
    case 'partial':
      // The snapshots of a repair turn restart from empty, so each one replaces the last.
      return {
        ...state,
        phase: 'running',
        partial: update.value as Record<string, unknown>,
        completePaths: update.completePaths,
        attempt: Math.max(state.attempt, update.attempt)
      };
    case 'element':
      return { ...state, attempt: Math.max(state.attempt, update.attempt) };
    case 'complete':
      return { ...state, phase: 'complete', value: update.value, partial: update.value, violations: [] };
    case 'failed':
      if (update.failureReason === 'cancelled') return { ...state, phase: 'stopped' };
      if (update.violations.length) return { ...state, phase: 'failed', violations: update.violations };
      return {
        ...state,
        phase: 'error',
        message:
          (update.failureReason && REASONS[update.failureReason]) ||
          (update.failureReason ? `The run failed (${update.failureReason}).` : 'The run failed.')
      };
  }
}

/* ---------- Fields panel ---------- */

export type RowStatus = 'filled' | 'pending' | 'missing' | 'invalid';
export interface FieldRow {
  key: string;
  label: string;
  status: RowStatus;
  text: string;
  strong?: boolean;
}

interface PropDef {
  type?: string;
  title?: string;
}

const labelOf = (key: string, def: PropDef | undefined): string =>
  def?.title ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

/** The property a violation points at: `/dueDate must be date` -> `dueDate`. A violation about the whole value has none. */
export function violationKey(violation: string): string | undefined {
  const match = /^\/([^/\s]+)/.exec(violation);
  return match?.[1].replaceAll('~1', '/').replaceAll('~0', '~');
}

/** `$1,420.00 USD`. An unknown currency code falls back to the plain number and the code. */
export function formatMoney(amount: number, currency: string): string {
  try {
    return `${new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)} ${currency}`;
  } catch {
    return `${amount} ${currency}`;
  }
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        const i = item as Record<string, unknown>;
        return item && typeof item === 'object' && 'description' in i && 'quantity' in i
          ? `${i.quantity} \u00d7 ${i.description} @ ${i.unitPrice}`
          : JSON.stringify(item);
      })
      .join('\n');
  }
  return JSON.stringify(value);
}

const MONEY_KEYS = ['totalAmount', 'total'];

/**
 * One row per schema property, in schema order. While partial updates arrive only the paths the SDK reports as complete
 * are shown; the rest are pending. The amount and its currency share one row.
 */
export function fieldRows(def: SchemaDef, state: RunState): FieldRow[] {
  const props = def.schema.properties as Record<string, PropDef>;
  const merged = 'currency' in props ? MONEY_KEYS.find((k) => k in props) : undefined;
  const invalid = new Set(state.violations.map(violationKey));
  const source = state.phase === 'complete' && state.value ? state.value : state.partial;
  const done = (key: string): boolean => state.phase === 'complete' || state.completePaths.includes(`/${key}`);
  const rows: FieldRow[] = [];
  for (const [key, prop] of Object.entries(props)) {
    if (merged && key === 'currency') continue;
    const keys = key === merged ? [key, 'currency'] : [key];
    const label = labelOf(key, prop);
    let status: RowStatus;
    if (keys.some((k) => invalid.has(k))) status = 'invalid';
    else if (keys.every((k) => done(k) && source[k] !== undefined)) status = 'filled';
    else status = state.phase === 'running' ? 'pending' : 'missing';
    if (status !== 'filled') {
      rows.push({ key, label, status, text: status === 'pending' ? '' : '\u2014' });
      continue;
    }
    const text =
      key === merged && typeof source[key] === 'number' && typeof source.currency === 'string'
        ? formatMoney(source[key] as number, source.currency)
        : formatValue(source[key]);
    rows.push({ key, label, status, text, strong: key === merged || key === 'vendor' });
  }
  return rows;
}

export interface Chip {
  tone: 'success' | 'error' | 'info' | 'neutral';
  text: string;
}

/** The status chip above the fields: driven by the `complete` and `failed` updates, with the retry note when attempt 2 ran. */
export function statusChip(state: RunState): Chip | undefined {
  const retry = state.attempt >= 2 ? ' after 1 retry' : '';
  switch (state.phase) {
    case 'running':
      return { tone: 'info', text: state.attempt >= 2 ? 'Retrying\u2026' : 'Generating\u2026' };
    case 'complete':
      return { tone: 'success', text: `Matches schema${retry}` };
    case 'failed':
      return {
        tone: 'error',
        text: `Doesn\u2019t match schema (${state.violations.length} ${state.violations.length === 1 ? 'issue' : 'issues'})${retry}`
      };
    case 'stopped':
      return { tone: 'neutral', text: 'Stopped' };
    case 'error':
      return { tone: 'error', text: 'Error' };
    case 'idle':
      return undefined;
  }
}

/* ---------- Controller ---------- */

export interface StructuredSettings {
  schemaId: string;
  temperature: number;
  maxOutputTokens: number;
}

/**
 * Temperature and the token limit start from the provider connection dialog. Reasoning models (Claude, Gemini 3) spend
 * output tokens on thinking before the JSON; a small limit cuts the answer off, which reads as "/ is not valid JSON".
 */
export const defaultSettings = (): StructuredSettings => ({
  schemaId: DEFAULT_SCHEMA_ID,
  ...getModelOptions()
});

export function createStructured(onChange: () => void) {
  let state = initialState();
  let settings: StructuredSettings = defaultSettings();
  let abort: AbortController | undefined;
  let lastRun: { prompt: string } | undefined;

  const set = (next: RunState): void => {
    state = next;
    onChange();
  };
  // Read through a function: `state` changes inside `set`, which the compiler does not see across the awaits.
  const now = (): RunState => state;

  /** A fresh runner per run, so no history is carried between runs. No runner-level `outputSchema`: it would turn streaming off. */
  const runnerFor = (def: SchemaDef): SfRunner => {
    const model = withOptions(sessionModel(), () => ({
      temperature: settings.temperature,
      maxOutputTokens: settings.maxOutputTokens
    }));
    return new SfRunner({ provider: model, instructions: def.instructions, isSpanTimingEnabled: true });
  };

  async function generate(prompt: string): Promise<void> {
    if (state.phase === 'running' || !prompt.trim()) return;
    lastRun = { prompt };
    const controller = new AbortController();
    abort = controller;
    const started = performance.now();
    const def = findSchema(settings.schemaId);
    set({ ...initialState(), phase: 'running' });
    try {
      const updates = runnerFor(def).runStructuredStreaming<Record<string, unknown>>(prompt, {
        outputSchema: def.schema as never,
        abortSignal: controller.signal
      });
      for await (const update of updates) set(applyUpdate(state, update));
      if (now().phase === 'running') set({ ...state, phase: 'error', message: 'The run ended without a result.' });
      // The runner reduces a provider error to a failure reason; the proxy keeps the readable text.
      if (now().phase === 'error') {
        const detail = takeModelError();
        if (detail) set({ ...state, message: detail });
      }
    } catch (error) {
      const text = takeModelError() || (error instanceof Error ? error.message : String(error));
      set(
        controller.signal.aborted
          ? { ...state, phase: 'stopped' }
          : {
              ...state,
              phase: 'error',
              message: /capab|support/i.test(text) ? `This model does not support structured output: ${text}` : text
            }
      );
    } finally {
      abort = undefined;
      set({ ...state, durationMs: Math.round(performance.now() - started) });
    }
  }

  return {
    get state(): RunState {
      return state;
    },
    get settings(): StructuredSettings {
      return settings;
    },
    get schema(): SchemaDef {
      return findSchema(settings.schemaId);
    },
    get running(): boolean {
      return state.phase === 'running';
    },
    generate,
    retry(): Promise<void> {
      return lastRun ? generate(lastRun.prompt) : Promise.resolve();
    },
    /** Aborts the signal; the SDK ends with a `failed` update whose reason is `cancelled`. */
    stop(): void {
      abort?.abort();
    },
    apply(next: Partial<StructuredSettings>): void {
      settings = { ...settings, ...next };
      onChange();
    },
    reset(): void {
      abort?.abort();
      state = initialState();
      onChange();
    },
    destroy(): void {
      abort?.abort();
    }
  };
}

export type StructuredController = ReturnType<typeof createStructured>;
