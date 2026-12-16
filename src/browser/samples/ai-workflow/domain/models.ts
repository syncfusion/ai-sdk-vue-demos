/**
 * Banking domain types. Money is held in integer cents everywhere, so totals and the
 * "at most two decimals" rule never meet floating-point rounding.
 */
export type Cents = number;

export type RecipientStatus = 'ready' | 'blocked' | 'bankUnavailable' | 'accountClosed' | 'verificationRequired';
export type TransactionKind = 'purchase' | 'transfer' | 'credit' | 'refund';
export type TransactionStatus = 'Settled' | 'Pending';

export interface Account {
  holderName: string;
  accountNumber: string;
  bankName: string;
  routingNumber: string;
  ifsc: string;
  accountType: string;
  balance: Cents;
}

export interface Contact {
  id: string;
  name: string;
  accountNumber: string;
  /** Set by the bank, never editable by the customer or the assistant. */
  status: RecipientStatus;
  addedAt: Date;
  accountChangedAt?: Date;
}

export interface Transaction {
  id: string;
  kind: TransactionKind;
  idempotencyKey?: string;
  contactId?: string;
  merchant: string;
  category: string;
  timestamp: Date;
  /** Signed: debits are negative. */
  amount: Cents;
  status: TransactionStatus;
}

export interface DailyLimitStatus {
  limit: Cents;
  usedToday: Cents;
  remaining: Cents;
  resetsAt: Date;
}

export interface RuleViolation {
  errorCode: string;
  message: string;
}

export const STATUS_TEXT: Record<RecipientStatus, string> = {
  ready: 'Ready',
  blocked: 'Blocked',
  bankUnavailable: 'Bank unavailable',
  accountClosed: 'Account closed',
  verificationRequired: 'Verification required'
};

/** `**** 7740`: only the last four characters are ever shown. */
export const last4 = (accountNumber: string): string => `**** ${accountNumber.slice(-4)}`;
export const lastFourDigits = (accountNumber: string): string => accountNumber.replace(/\D/g, '').slice(-4);

const USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

/** `$1,234.50`, `-$5.00`, or `+$5.00` when `signed`. */
export function formatMoney(cents: Cents, signed = false): string {
  const text = USD.format(Math.abs(cents) / 100);
  if (cents < 0) return `-${text}`;
  return signed ? `+${text}` : text;
}

/** Dollars from a model or a form to cents. Null when the value has more than two decimals or is not a number. */
export function toCents(dollars: unknown): Cents | null {
  const n = typeof dollars === 'string' ? Number(dollars) : dollars;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return Math.abs(cents - n * 100) < 1e-6 ? cents : null;
}

/** Cents to a JSON number with two decimals of precision, for tool results. */
export const toDollars = (cents: Cents): number => Math.round(cents) / 100;

/** `yyyy-MM-dd` in local time. */
export function isoDate(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, days: number): Date =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes());
