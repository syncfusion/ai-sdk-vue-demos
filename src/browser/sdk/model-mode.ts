import type { AIProvider, ModelRequest, ModelTurn, ModelStreamHandler } from '@syncfusion/ai-contract';
import { createDelegateProvider } from '@syncfusion/ai-core';
import { aiApiBase, onlineDemo } from '@sample-browser/license';

/**
 * Client Proxy Mode: the browser never holds a provider key. Each call goes to the same-origin `/api/ai` route, which
 * reads the credentials from the server environment and answers with a `ModelTurn` (or an NDJSON stream of it).
 */
/**
 * Online demo build (`ONLINE_DEMO=true`): a hosted AI service answers `/api/ai` with its own provider key, so
 * the app calls it cross-origin, names the fixed server provider and identifies the visitor for the daily token budget.
 */
export const ONLINE_DEMO = onlineDemo;
const PROXY_URL = `${ONLINE_DEMO ? aiApiBase : ''}/api/ai`;
const ONLINE_PROVIDER = 'openai';
/**
 * The visitor id the EJ2 AI AssistView demos send (a SHA-256 of a fixed canvas drawing), so one visitor has one daily
 * token allowance across the online demos. A random id is the fallback when canvas is unavailable.
 */
async function canvasFingerprint(): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context not available');
  const size = 24;
  const gap = 4;
  const startX = 30;
  const startY = 30;
  const blue = '#1A3276';
  const orange = '#F28C00';
  const map = [
    ['blue', 'blue', 'diamond'],
    ['blue', 'orange', 'blue'],
    ['blue', 'blue', 'blue']
  ];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const x = startX + col * (size + gap);
      const y = startY + row * (size + gap);
      if (map[row][col] === 'diamond') {
        const cx = x + size / 2;
        const cy = y + size / 2;
        ctx.fillStyle = orange;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 14);
        ctx.lineTo(cx + 14, cy);
        ctx.lineTo(cx, cy + 14);
        ctx.lineTo(cx - 14, cy);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = map[row][col] === 'blue' ? blue : orange;
        ctx.fillRect(x, y, size, size);
      }
    }
  }
  ctx.font = '20px Arial';
  ctx.fillStyle = blue;
  ctx.textBaseline = 'middle';
  ctx.fillText('Syncfusion', startX + 3 * (size + gap) + 20, startY + size + gap);
  ctx.globalCompositeOperation = 'multiply';
  for (const [color, cx, cy] of [['rgb(255,0,255)', 50, 200], ['rgb(0,255,255)', 100, 200], ['rgb(255,255,0)', 75, 250]] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 50, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgb(255,0,255)';
  ctx.beginPath();
  ctx.arc(200, 200, 75, 0, Math.PI * 2, true);
  ctx.arc(200, 200, 25, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canvas.toDataURL()));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
let visitor: Promise<string> | undefined;
const visitorId = (): Promise<string> => (visitor ??= canvasFingerprint().catch(() => crypto.randomUUID()));

interface ProxyFailure extends Error {
  status?: number;
}

let lastError = '';
/** The runner reduces a model error to a failure reason; this keeps the readable text for the UI. */
export function takeModelError(): string {
  const message = lastError;
  lastError = '';
  return message;
}

const failure = (message: string, status?: number): ProxyFailure =>
  Object.assign(new Error(message), status ? { status } : {});

async function readError(res: Response): Promise<ProxyFailure> {
  let message = `The model service returned HTTP ${res.status}. Check the provider connection and try again.`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    /* keep the default message */
  }
  lastError = message;
  return failure(message, res.status);
}

/** A model that streams through the proxy, so the runner can emit live `text.delta` events. */
export function liveModel(providerId: string, isLocalOrOnPrem = false): AIProvider {
  const send = async (request: ModelRequest, stream: boolean): Promise<Response> => {
    const { abortSignal: signal, onChunk: _onChunk, onActivity: _onActivity, ...wire } = request;
    return fetch(PROXY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(
        ONLINE_DEMO
          ? { provider: ONLINE_PROVIDER, visitorId: await visitorId(), stream, request: wire }
          : { provider: providerId, stream, request: wire }
      ),
      signal
    });
  };
  return createDelegateProvider({
    name: providerId,
    modelId: providerId,
    isLocalOrOnPrem,
    async complete(request: ModelRequest): Promise<ModelTurn> {
      const res = await send(request, false);
      if (!res.ok) throw await readError(res);
      return (await res.json()) as ModelTurn;
    },
    async stream(request: ModelRequest, handlers: ModelStreamHandler): Promise<ModelTurn> {
      const res = await send(request, true);
      if (!res.ok || !res.body) throw await readError(res);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let turn: ModelTurn | undefined;
      const handle = (line: string): void => {
        if (!line.trim()) return;
        const msg = JSON.parse(line) as {
          text?: string;
          reasoning?: string;
          turn?: ModelTurn;
          error?: string;
          status?: number;
        };
        if (msg.error) {
          lastError = msg.error;
          throw failure(msg.error, msg.status);
        }
        if (msg.text) handlers.onText(msg.text);
        if (msg.reasoning) handlers.onReasoning?.(msg.reasoning);
        if (msg.turn) turn = msg.turn;
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        lines.forEach(handle);
      }
      handle(buffer);
      if (!turn) throw failure('The model stream ended without a result.');
      return turn;
    }
  });
}

export interface ProviderCatalogEntry {
  id: string;
  label: string;
  configured: boolean;
}

/** The providers the server can be configured with, each with a configured flag. The flag says whether the server holds credentials; never the credentials. */
export async function fetchProviderCatalog(): Promise<ProviderCatalogEntry[]> {
  const res = await fetch(`${PROXY_URL}/providers`);
  if (!res.ok) throw await readError(res);
  return (await res.json()) as ProviderCatalogEntry[];
}

/* ---------- Provider connection ---------- */

/** What the server says about the session connection. The key itself never reaches the browser. */
export interface ConnectionState {
  connected: boolean;
  /** The provider's name as the dialog shows it, for example `Azure OpenAI`. */
  provider?: string;
  /** The dialog entry the provider belongs to; absent for a provider the server was configured with beyond those five. */
  kind?: ProviderKind;
  model?: string;
  keyHint?: string;
}

let connection: ConnectionState = { connected: false };
/** False when `/api/ai` does not answer (static hosting): no provider can be connected, so no sample can run. */
let proxyReachable = true;
/** False until the first `GET /api/ai/connection` has answered, so the page does not flash a "not connected" notice. */
let connectionChecked = false;
const listeners = new Set<() => void>();
const notify = (): void => listeners.forEach((l) => l());

export const getConnection = (): ConnectionState => connection;
export const isProxyReachable = (): boolean => proxyReachable;
export const isConnectionChecked = (): boolean => connectionChecked;
/** Calls `listener` whenever the connection or proxy reachability changes. Returns the unsubscribe. */
export function onConnectionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function setConnection(next: ConnectionState): void {
  connection = next;
  notify();
}

/** Reads `GET /api/ai/connection`. A failed request means there is no proxy (static hosting). */
export async function refreshConnection(): Promise<void> {
  try {
    const res = await fetch(`${PROXY_URL}/connection`);
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as ConnectionState;
    proxyReachable = true;
    connection = body;
  } catch {
    proxyReachable = false;
    connection = { connected: false };
  }
  connectionChecked = true;
  notify();
}

/** The provider id the proxy resolves for the current session (`session`, or a server-configured id). */
export const liveProviderId = (): string => 'session';

/** The five providers the connection dialog offers, in the order it lists them. */
export type ProviderKind = 'azure' | 'openai' | 'anthropic' | 'gemini' | 'bedrock';
export const PROVIDER_KINDS: readonly { kind: ProviderKind; label: string }[] = [
  { kind: 'azure', label: 'Azure OpenAI' },
  { kind: 'openai', label: 'OpenAI' },
  { kind: 'anthropic', label: 'Anthropic' },
  { kind: 'gemini', label: 'Google Gemini' },
  { kind: 'bedrock', label: 'AWS Bedrock' }
];

/* ---------- Generation options shared by the whole app ---------- */

/** What every model call uses unless a sample's own Settings tab says otherwise. Set in the connection dialog. */
export interface ModelOptions {
  temperature: number;
  maxOutputTokens: number;
}
export const DEFAULT_MODEL_OPTIONS: Readonly<ModelOptions> = { temperature: 0.2, maxOutputTokens: 2048 };
export const MODEL_OPTION_LIMITS = {
  temperature: { min: 0, max: 2, step: 0.1 },
  maxOutputTokens: { min: 64, max: 16384, step: 64 }
} as const;

const OPTIONS_KEY = 'sb-model-options';
const optionListeners = new Set<() => void>();

function loadModelOptions(): ModelOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as Partial<ModelOptions>;
    const { temperature, maxOutputTokens } = MODEL_OPTION_LIMITS;
    return {
      temperature:
        typeof saved.temperature === 'number' &&
        saved.temperature >= temperature.min &&
        saved.temperature <= temperature.max
          ? saved.temperature
          : DEFAULT_MODEL_OPTIONS.temperature,
      maxOutputTokens:
        typeof saved.maxOutputTokens === 'number' &&
        saved.maxOutputTokens >= maxOutputTokens.min &&
        saved.maxOutputTokens <= maxOutputTokens.max
          ? saved.maxOutputTokens
          : DEFAULT_MODEL_OPTIONS.maxOutputTokens
    };
  } catch {
    return { ...DEFAULT_MODEL_OPTIONS };
  }
}
let modelOptions = loadModelOptions();

export const getModelOptions = (): ModelOptions => modelOptions;
/** Calls `listener` whenever the shared options change. Returns the unsubscribe. */
export function onModelOptionsChange(listener: () => void): () => void {
  optionListeners.add(listener);
  return () => optionListeners.delete(listener);
}
export function setModelOptions(next: ModelOptions): void {
  if (next.temperature === modelOptions.temperature && next.maxOutputTokens === modelOptions.maxOutputTokens) return;
  modelOptions = { ...next };
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(modelOptions));
  } catch {
    /* storage is unavailable: the values still apply for this visit */
  }
  optionListeners.forEach((l) => l());
}

/** The model every sample runs: the connected provider, reached through the proxy, with the shared options as defaults. */
export function sessionModel(): AIProvider {
  const model = liveModel(liveProviderId());
  const apply = (r: ModelRequest): ModelRequest => ({ ...getModelOptions(), ...r });
  return {
    ...model,
    complete: (r) => model.complete(apply(r)),
    streamTurn: (r: ModelRequest, h: ModelStreamHandler) => model.streamTurn!(apply(r), h)
  };
}

/** Request settings a sample's Settings tab sets; they take precedence over the shared options. */
export interface RequestOptions {
  temperature?: number;
  maxOutputTokens?: number;
}

/** Applies the options to every request a model gets. The runner does not pass them; providers read them from the request. */
export function withOptions(model: AIProvider, options: () => RequestOptions): AIProvider {
  const apply = (r: ModelRequest): ModelRequest => ({ ...r, ...options() });
  return {
    ...model,
    complete: (r) => model.complete(apply(r)),
    ...(model.streamTurn
      ? { streamTurn: (r: ModelRequest, h: ModelStreamHandler) => model.streamTurn!(apply(r), h) }
      : {})
  };
}

/* ---------- Session connect / disconnect ---------- */

export interface ConnectRequest {
  kind?: ProviderKind;
  endpoint?: string;
  apiVersion?: string;
  apiKey?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  region?: string;
  model?: string;
  serverProviderId?: string;
}
export type ConnectField =
  'endpoint' | 'apiVersion' | 'apiKey' | 'accessKeyId' | 'secretAccessKey' | 'region' | 'model' | 'banner';
export interface ConnectFieldError {
  field: ConnectField;
  message: string;
}
export type ConnectResult = { ok: true; state: ConnectionState } | { ok: false; errors: ConnectFieldError[] };

export async function connectProvider(body: ConnectRequest): Promise<ConnectResult> {
  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/connect`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    return {
      ok: false,
      errors: [
        {
          field: 'banner',
          message: 'Could not reach this app’s server. Run the sample locally with npm run dev to connect a provider.'
        }
      ]
    };
  }
  const json = (await res.json().catch(() => ({}))) as ConnectionState & {
    errors?: ConnectFieldError[];
    error?: string;
  };
  if (!res.ok)
    return {
      ok: false,
      errors: json.errors?.length
        ? json.errors
        : [
            {
              field: 'banner',
              message:
                json.error ?? `The server returned HTTP ${res.status}. Check the provider connection and try again.`
            }
          ]
    };
  setConnection({
    connected: true,
    provider: json.provider,
    kind: json.kind,
    model: json.model,
    keyHint: json.keyHint
  });
  return { ok: true, state: connection };
}

export async function disconnectProvider(): Promise<void> {
  try {
    await fetch(`${PROXY_URL}/disconnect`, { method: 'POST' });
  } catch {
    /* the server was already gone */
  }
  setConnection({ connected: false });
}
