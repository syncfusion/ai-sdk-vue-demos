const SENSITIVE_KEY = /(api[-_]?key|secret|token|password|authorization|credential)/i;
const SECRET_VALUE = /\b(sk-[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{12,}|AIza[0-9A-Za-z_-]{20,})\b/g;

/** Raw payloads stay collapsed and are redacted: credential-like keys and key-shaped values never reach the screen. */
export function redactedJson(value: unknown): string {
  return (
    JSON.stringify(
      value,
      (key, v: unknown) => {
        if (SENSITIVE_KEY.test(key)) return '[redacted]';
        return typeof v === 'string' ? v.replace(SECRET_VALUE, '[redacted]') : v;
      },
      2
    ) ?? ''
  );
}

export const NOT_REPORTED = 'Not reported';

export const fmtMs = (ms: number | undefined): string =>
  ms === undefined ? NOT_REPORTED : ms >= 1000 ? `${(ms / 1000).toFixed(2)} seconds` : `${Math.round(ms)}ms`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export { el };
