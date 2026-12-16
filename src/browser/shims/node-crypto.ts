// Browser stand-in for node:crypto. Only the calls the AI SDK makes on the browser path are supported.
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

interface Hasher {
  update(data: string): Hasher;
  digest(encoding?: string): string;
}

export function createHash(algorithm: string): Hasher {
  if (algorithm !== 'sha256')
    throw new Error(`node:crypto createHash('${algorithm}') is not available in the browser build.`);
  const hash = sha256.create();
  const api: Hasher = {
    update(data: string): Hasher {
      hash.update(utf8ToBytes(data));
      return api;
    },
    digest(encoding?: string): string {
      if (encoding !== 'hex')
        throw new Error('node:crypto digest() without "hex" is not available in the browser build.');
      return bytesToHex(hash.digest());
    }
  };
  return api;
}

export function createHmac(): never {
  throw new Error('node:crypto createHmac is not available in the browser build.');
}

/** Random bytes with a Node-style `toString('hex')`, for the guardrails' injection-shield nonce. */
export function randomBytes(size: number): { toString(encoding?: string): string } {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(size));
  return { toString: () => bytesToHex(bytes) };
}
