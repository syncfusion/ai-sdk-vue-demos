// Browser stand-in for the Node modules @syncfusion/ai-governance imports at load time (node:fs, node:dns, node:net,
// node:path, node:http, node:https). The browser path uses only SfGuardrails, SfToolAuthorization and the in-memory
// audit sink, which never call them. The file audit sink, SSRF-pinned fetch and DNS checks need a server and throw here.
const serverOnly = (name: string) => (): never => {
  throw new Error(`${name} is not available in the browser build of the AI SDK sample.`);
};

export const appendFileSync = serverOnly('node:fs appendFileSync');
export const existsSync = (): boolean => false;
export const mkdirSync = serverOnly('node:fs mkdirSync');
export const readFileSync = serverOnly('node:fs readFileSync');
export const promises = { lookup: serverOnly('node:dns lookup') };
export const join = (...parts: string[]): string => parts.join('/');
export const request = serverOnly('node:http request');

/** 4 for an IPv4 literal, 6 for an IPv6 literal, else 0 (same contract as node:net). */
export function isIP(value: string): number {
  if (/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(value)) return 4;
  return value.includes(':') && /^[0-9a-fA-F:.]+$/.test(value) ? 6 : 0;
}
