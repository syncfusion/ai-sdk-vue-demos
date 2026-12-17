import { Button } from '@syncfusion/ej2-buttons';
import { DropDownList } from '@syncfusion/ej2-dropdowns';
import { NumericTextBox, TextBox } from '@syncfusion/ej2-inputs';
import { Dialog } from '@syncfusion/ej2-popups';

import { createElement } from '../dom';
import type {
  ConnectField,
  ConnectFieldError,
  ConnectRequest,
  ProviderCatalogEntry,
  ProviderKind
} from '../sdk/model-mode';
import {
  MODEL_OPTION_LIMITS,
  PROVIDER_KINDS,
  connectProvider,
  disconnectProvider,
  fetchProviderCatalog,
  getConnection,
  getModelOptions,
  isProxyReachable,
  ONLINE_DEMO,
  setModelOptions
} from '../sdk/model-mode';

/**
 * The global provider connection dialog. It talks to the dev server's `/api/ai/connect`: the keys go to the
 * server once, are checked there with a test call and are never stored in the browser. The dialog also sets the
 * temperature and max output tokens every sample uses unless its own Settings tab changes them. The Syncfusion
 * Dialog gives the focus trap, the scrim and Escape; the fields are Syncfusion DropDownList, TextBox,
 * NumericTextBox and Button.
 */
const SERVER = 'server:';
const DEFAULT_PROVIDER: ProviderKind = 'azure';

interface ProviderForm {
  endpoint: boolean;
  apiVersion: boolean;
  apiKey: boolean;
  awsKeys: boolean;
  modelLabel: string;
  modelPlaceholder: string;
}
const FORMS: Record<ProviderKind, ProviderForm> = {
  azure: {
    endpoint: true,
    apiVersion: true,
    apiKey: true,
    awsKeys: false,
    modelLabel: 'Deployment name',
    modelPlaceholder: 'e.g. my-gpt-4o-deployment'
  },
  openai: {
    endpoint: false,
    apiVersion: false,
    apiKey: true,
    awsKeys: false,
    modelLabel: 'Model',
    modelPlaceholder: 'e.g. gpt-4o'
  },
  anthropic: {
    endpoint: false,
    apiVersion: false,
    apiKey: true,
    awsKeys: false,
    modelLabel: 'Model',
    modelPlaceholder: 'e.g. claude-sonnet-5-5'
  },
  gemini: {
    endpoint: false,
    apiVersion: false,
    apiKey: true,
    awsKeys: false,
    modelLabel: 'Model',
    modelPlaceholder: 'e.g. gemini-2.5-flash'
  },
  bedrock: {
    endpoint: false,
    apiVersion: false,
    apiKey: false,
    awsKeys: true,
    modelLabel: 'Model ID',
    modelPlaceholder: 'e.g. us.anthropic.claude-sonnet-4-6'
  }
};

const CHARGES =
  'Requests go through this app’s local server to your provider and may incur provider charges. Your keys stay on the server and are not saved in the browser.';
const SHARED = ' This server is open to other devices, so everyone using it shares this connection.';

let dialog: Dialog | undefined;
let refreshView: (() => Promise<void>) | undefined;

/** Opens the dialog, building it on first use. */
export async function openAiSettings(): Promise<void> {
  if (!isProxyReachable() || ONLINE_DEMO) return; // online, the server's provider is fixed
  dialog ??= build();
  await refreshView?.();
  if (!dialog.visible) dialog.show();
}

interface TextField {
  box: TextBox;
  el: HTMLInputElement;
  holder: HTMLElement;
  /** The show/hide icon of a secret field. */
  reveal?: HTMLElement;
}

function build(): Dialog {
  const form = createElement('form', { className: 'ai-form', attrs: { novalidate: '' } });
  const host = createElement('div');
  document.body.append(host);
  const root = new Dialog({
    header: 'Provider connection',
    isModal: true,
    visible: false,
    width: '520px',
    target: document.body,
    position: { X: 'center', Y: 'center' },
    showCloseIcon: true,
    closeOnEscape: true,
    cssClass: 'ai-dialog',
    content: form,
    // Focus moves into the dialog on open, so Escape and the focus trap work from the keyboard.
    open: () => {
      setTimeout(() => {
        if (getConnection().connected) submit.focus();
        else provider.focusIn();
      });
    },
    close: clearSecrets
  });
  root.appendTo(host);
  // A focused DropDownList swallows Escape; close the dialog unless its list is open (then Escape closes the list first).
  root.element.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !document.querySelector('.e-ddl.e-popup-open')) {
        event.stopPropagation();
        root.hide();
      }
    },
    true
  );

  const banner = createElement('p', { className: 'ai-banner', attrs: { role: 'status' } });

  const row = (
    id: string,
    label: string,
    control: HTMLElement
  ): { wrap: HTMLElement; error: HTMLElement; label: HTMLElement } => {
    const wrap = createElement('div', { className: 'ai-field' });
    const labelEl = createElement('label', { className: 'ai-field__label', text: label, attrs: { for: id } });
    wrap.append(labelEl, control);
    const error = createElement('p', { className: 'ai-field__error', attrs: { id: `${id}-error`, role: 'alert' } });
    control.setAttribute('aria-describedby', `${id}-error`);
    wrap.append(error);
    return { wrap, error, label: labelEl };
  };

  // Syncfusion fields. Each wraps its own <input>; the wrappers only add the label and the error text.
  const providerHolder = createElement('div');
  const providerEl = createElement('input', { id: 'ai-provider' });
  providerHolder.append(providerEl);
  const provider = new DropDownList({
    dataSource: [],
    fields: { text: 'text', value: 'value' },
    popupHeight: '280px',
    cssClass: 'e-outline',
    change: () => {
      clearErrors();
      paint();
    }
  });
  provider.appendTo(providerEl);

  const textField = (id: string, placeholder: string, secret = false): TextField => {
    const holder = createElement('div');
    const el = createElement('input', { id, attrs: { autocomplete: 'off', spellcheck: 'false' } });
    holder.append(el);
    const box = new TextBox({
      placeholder,
      type: secret ? 'Password' : 'Text',
      floatLabelType: 'Never',
      cssClass: 'e-outline'
    });
    box.appendTo(el);
    const field: TextField = { box, el, holder };
    if (secret) {
      // The reveal toggle is the TextBox's own trailing icon, so it sits inside the field and takes the theme's icon styling.
      box.addIcon('append', 'e-icons e-eye');
      const reveal = el.parentElement!.querySelector<HTMLElement>('.e-input-group-icon')!;
      reveal.setAttribute('role', 'button');
      reveal.setAttribute('tabindex', '0');
      reveal.setAttribute('aria-label', 'Show');
      reveal.setAttribute('aria-pressed', 'false');
      const toggle = (): void => {
        if (busy) return;
        const show = el.type === 'password';
        el.type = show ? 'text' : 'password';
        reveal.setAttribute('aria-pressed', String(show));
        reveal.setAttribute('aria-label', show ? 'Hide' : 'Show');
        reveal.classList.toggle('e-eye', !show);
        reveal.classList.toggle('e-eye-slash', show);
      };
      reveal.addEventListener('click', toggle);
      reveal.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggle();
        }
      });
      field.reveal = reveal;
    }
    return field;
  };
  const endpointF = textField('ai-endpoint', 'https://your-resource.openai.azure.com');
  const apiVersionF = textField('ai-api-version', '');
  const keyF = textField('ai-key', 'Paste your API key', true);
  const accessKeyF = textField('ai-access-key', 'AKIA…');
  const secretKeyF = textField('ai-secret-key', 'Paste your secret access key', true);
  const regionF = textField('ai-region', 'us-east-1');
  const modelF = textField('ai-model', '');
  const textFields = [endpointF, apiVersionF, keyF, accessKeyF, secretKeyF, regionF, modelF];
  const secretFields = [keyF, secretKeyF];

  const numberHolders = new Map<string, HTMLElement>();
  const numberField = (
    id: string,
    value: number,
    limits: { min: number; max: number; step: number }
  ): NumericTextBox => {
    const input = createElement('input', { id });
    const box = new NumericTextBox({
      value,
      min: limits.min,
      max: limits.max,
      step: limits.step,
      strictMode: false,
      format: limits.step < 1 ? 'n1' : 'n0',
      decimals: limits.step < 1 ? 1 : 0,
      showSpinButton: true,
      cssClass: 'e-outline'
    });
    numberHolders.set(id, createElement('div'));
    numberHolders.get(id)!.append(input);
    box.appendTo(input);
    return box;
  };
  const options = getModelOptions();
  const temperature = numberField('ai-temperature', options.temperature, MODEL_OPTION_LIMITS.temperature);
  const maxTokens = numberField('ai-max-tokens', options.maxOutputTokens, MODEL_OPTION_LIMITS.maxOutputTokens);

  const fProvider = row('ai-provider', 'Provider', providerHolder);
  const fEndpoint = row('ai-endpoint', 'Endpoint', endpointF.holder);
  const fApiVersion = row('ai-api-version', 'API version', apiVersionF.holder);
  const fKey = row('ai-key', 'API key', keyF.holder);
  const fAccessKey = row('ai-access-key', 'Access key ID', accessKeyF.holder);
  const fSecretKey = row('ai-secret-key', 'Secret access key', secretKeyF.holder);
  const fRegion = row('ai-region', 'Region', regionF.holder);
  const fModel = row('ai-model', 'Model', modelF.holder);
  const fTemperature = row('ai-temperature', 'Temperature', numberHolders.get('ai-temperature')!);
  const fMaxTokens = row('ai-max-tokens', 'Max output tokens', numberHolders.get('ai-max-tokens')!);
  const errors: Record<ConnectField | 'temperature' | 'maxOutputTokens', HTMLElement> = {
    endpoint: fEndpoint.error,
    apiVersion: fApiVersion.error,
    apiKey: fKey.error,
    accessKeyId: fAccessKey.error,
    secretAccessKey: fSecretKey.error,
    region: fRegion.error,
    model: fModel.error,
    temperature: fTemperature.error,
    maxOutputTokens: fMaxTokens.error,
    banner
  };
  // A field with an error gets Syncfusion's own `e-error` state, so the theme draws the error outline.
  const wrapperOf = (box: { element: HTMLElement }): HTMLElement | null => box.element.parentElement;
  const fieldBoxes: Partial<Record<keyof typeof errors, HTMLElement | null>> = {
    endpoint: wrapperOf(endpointF.box),
    apiVersion: wrapperOf(apiVersionF.box),
    apiKey: wrapperOf(keyF.box),
    accessKeyId: wrapperOf(accessKeyF.box),
    secretAccessKey: wrapperOf(secretKeyF.box),
    region: wrapperOf(regionF.box),
    model: wrapperOf(modelF.box),
    temperature: wrapperOf(temperature),
    maxOutputTokens: wrapperOf(maxTokens)
  };

  const generation = createElement('div', { className: 'ai-generation' });
  generation.append(
    createElement('p', {
      className: 'ai-field__help',
      text: 'Used by every sample. A sample’s Settings tab can change them for that sample.'
    }),
    fTemperature.wrap,
    fMaxTokens.wrap
  );

  const note = createElement('p', { className: 'ai-note' });
  const charges = createElement('p', { className: 'ai-note ai-note--charges' });
  const button = (text: string, type: 'button' | 'submit', cssClass = ''): HTMLButtonElement => {
    const el = createElement('button', { attrs: { type } });
    new Button({ content: text, cssClass }).appendTo(el);
    return el;
  };
  const clear = button('Clear', 'button', 'e-flat');
  const disconnect = button('Disconnect', 'button', 'e-flat ai-disconnect');
  const cancel = button('Cancel', 'button');
  const submit = button('Connect', 'submit', 'e-primary');
  const actions = createElement('div', { className: 'ai-form__actions' });
  actions.append(clear, disconnect, cancel, submit);
  // The fields scroll on their own; the notes and buttons stay fixed at the bottom, and the header at the top.
  const body = createElement('div', { className: 'ai-form__body' });
  const footer = createElement('div', { className: 'ai-form__footer' });
  footer.append(note, charges, actions);
  body.append(
    banner,
    fProvider.wrap,
    fEndpoint.wrap,
    fApiVersion.wrap,
    fKey.wrap,
    fAccessKey.wrap,
    fSecretKey.wrap,
    fRegion.wrap,
    fModel.wrap,
    generation
  );
  form.append(body, footer);

  let servers: ProviderCatalogEntry[] = [];
  let busy = false;
  const chosen = (): string => String(provider.value ?? DEFAULT_PROVIDER);
  const isServer = (): boolean => chosen().startsWith(SERVER);
  const layout = (): ProviderForm => FORMS[chosen() as ProviderKind] ?? FORMS[DEFAULT_PROVIDER];

  function clearSecrets(): void {
    for (const f of secretFields) {
      f.box.value = '';
      f.el.type = 'password';
      f.reveal?.setAttribute('aria-pressed', 'false');
      f.reveal?.classList.replace('e-eye-slash', 'e-eye');
    }
  }
  const clearErrors = (): void => {
    Object.values(errors).forEach((e) => {
      e.textContent = '';
    });
    Object.values(fieldBoxes).forEach((b) => b?.classList.remove('e-error'));
    banner.className = 'ai-banner';
  };
  const showError = (list: ConnectFieldError[]): void => {
    clearErrors();
    for (const e of list) {
      errors[e.field].textContent = e.message;
      fieldBoxes[e.field]?.classList.add('e-error');
    }
    if (!errors.banner.textContent) errors.banner.textContent = 'Could not verify credentials. Check the values above.';
    banner.className = 'ai-banner is-error';
  };

  /** One pass that sets every field and button for the current state: disconnected, connecting, connected. */
  const paint = (): void => {
    const c = getConnection();
    const connected = c.connected && !busy;
    const server = isServer();
    const f = layout();
    const typed = !server && !connected;
    fProvider.wrap.hidden = connected;
    fEndpoint.wrap.hidden = !(typed && f.endpoint);
    fApiVersion.wrap.hidden = !(typed && f.apiVersion);
    fKey.wrap.hidden = !(typed && f.apiKey);
    fAccessKey.wrap.hidden = !(typed && f.awsKeys);
    fSecretKey.wrap.hidden = !(typed && f.awsKeys);
    fRegion.wrap.hidden = !(typed && f.awsKeys);
    fModel.wrap.hidden = !typed;
    fModel.label.textContent = f.modelLabel;
    modelF.box.placeholder = f.modelPlaceholder;
    for (const c of [provider, ...textFields.map((t) => t.box), temperature, maxTokens]) c.enabled = !busy;
    for (const el of [clear, cancel, submit, disconnect]) el.disabled = busy;
    for (const s of secretFields) s.reveal?.setAttribute('aria-disabled', String(busy));
    clear.hidden = connected;
    disconnect.hidden = !connected;
    submit.classList.toggle('is-busy', busy);
    submit.textContent = busy ? 'Connecting…' : connected ? 'Save & return' : 'Connect';
    if (connected) {
      banner.textContent = `✓ Connected to ${c.provider} (${c.model})${c.keyHint ? ` · key ${c.keyHint}` : ''}`;
      banner.className = 'ai-banner is-ok';
      note.textContent = 'Verified for tool calling and structured output.';
    } else if (!banner.classList.contains('is-error')) {
      banner.textContent = busy ? 'Checking the provider…' : '';
      banner.className = busy ? 'ai-banner is-busy' : 'ai-banner';
      note.textContent = 'Supports tool calling and structured JSON output.';
    }
    charges.textContent = CHARGES + (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ? '' : SHARED);
  };

  const fillProviders = (): void => {
    const keep = chosen();
    const data = [
      ...PROVIDER_KINDS.map((k) => ({ text: k.label, value: k.kind })),
      // No group header in the list, so the server-side entries say where they come from in their own label.
      ...servers
        .filter((s) => s.configured)
        .map((s) => ({ text: `${s.label} (this server)`, value: `${SERVER}${s.id}` }))
    ];
    provider.dataSource = data;
    provider.dataBind();
    provider.value = data.some((d) => d.value === keep) ? keep : DEFAULT_PROVIDER;
  };

  const showSavedOptions = (): void => {
    const saved = getModelOptions();
    temperature.value = saved.temperature;
    maxTokens.value = saved.maxOutputTokens;
  };

  refreshView = async (): Promise<void> => {
    try {
      servers = await fetchProviderCatalog();
    } catch {
      servers = [];
    }
    fillProviders();
    clearErrors();
    clearSecrets();
    showSavedOptions();
    paint();
  };

  /** Checks the two shared options. Returns them when both are in range; otherwise shows what is wrong. */
  const readOptions = (): { temperature: number; maxOutputTokens: number } | undefined => {
    const problems: { field: 'temperature' | 'maxOutputTokens'; message: string }[] = [];
    const t = Number(temperature.value);
    const m = Number(maxTokens.value);
    const { temperature: tl, maxOutputTokens: ml } = MODEL_OPTION_LIMITS;
    if (temperature.value === null || !Number.isFinite(t) || t < tl.min || t > tl.max)
      problems.push({ field: 'temperature', message: `Enter a number from ${tl.min} to ${tl.max}.` });
    if (maxTokens.value === null || !Number.isFinite(m) || m < ml.min || m > ml.max)
      problems.push({ field: 'maxOutputTokens', message: `Enter a number from ${ml.min} to ${ml.max}.` });
    if (problems.length) {
      clearErrors();
      for (const p of problems) {
        errors[p.field].textContent = p.message;
        fieldBoxes[p.field]?.classList.add('e-error');
      }
      return undefined;
    }
    return { temperature: t, maxOutputTokens: m };
  };

  clear.addEventListener('click', () => {
    for (const t of textFields) t.box.value = '';
    clearErrors();
    paint();
  });
  cancel.addEventListener('click', () => root.hide());
  disconnect.addEventListener('click', () => {
    void disconnectProvider().then(() => refreshView?.());
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const shared = readOptions();
    if (!shared) return;
    if (getConnection().connected) {
      setModelOptions(shared);
      root.hide();
      return;
    }
    busy = true;
    clearErrors();
    paint();
    const body: ConnectRequest = isServer()
      ? { serverProviderId: chosen().slice(SERVER.length) }
      : {
          kind: chosen() as ProviderKind,
          endpoint: endpointF.box.value.trim(),
          apiVersion: apiVersionF.box.value.trim(),
          apiKey: keyF.box.value,
          accessKeyId: accessKeyF.box.value.trim(),
          secretAccessKey: secretKeyF.box.value,
          region: regionF.box.value.trim(),
          model: modelF.box.value.trim()
        };
    void connectProvider(body).then((result) => {
      busy = false;
      if (result.ok) {
        setModelOptions(shared);
        clearSecrets();
        paint();
        root.hide();
        return;
      }
      showError(result.errors);
      paint();
    });
  });
  return root;
}
