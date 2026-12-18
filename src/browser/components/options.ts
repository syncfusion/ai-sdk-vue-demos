import { Button } from '@syncfusion/ej2-buttons';

import { createElement } from '../dom';
import { mountDropdown, mountNumeric } from '../framework/controls';
import { MODEL_OPTION_LIMITS, getModelOptions, onModelOptionsChange } from '../sdk/model-mode';

/**
 * The Settings tab: labelled fields with "(Default: …)", help text, Reset to defaults and Apply. Values live in memory
 * per sample page (not persisted). A sample lists only knobs it really applies.
 */
interface FieldBase {
  id: string;
  label: string;
  help?: string;
}
export interface NumberField extends FieldBase {
  type: 'number';
  default: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  /** The field follows a value set in the provider connection dialog: its default is that value, and a new one replaces it. */
  shared?: keyof typeof MODEL_OPTION_LIMITS;
}
export interface SelectField extends FieldBase {
  type: 'select';
  default: string;
  choices: { value: string; label: string }[];
  disabled?: boolean;
  note?: string;
}
export type OptionField = NumberField | SelectField;
export type OptionValues = Record<string, number | string>;

export interface SampleOptions {
  fields: OptionField[];
  /** Called with every field's value when Apply is pressed and all of them are valid. */
  apply(values: OptionValues): void;
}

/**
 * Temperature and Max output tokens, for the top of every sample's Settings tab. Their default is what the provider
 * connection dialog holds, so a sample starts with the app-wide values and its own tab can change them.
 */
export function modelOptionFields(): NumberField[] {
  const shared = getModelOptions();
  return [
    {
      id: 'temperature',
      type: 'number',
      label: 'Temperature',
      default: shared.temperature,
      ...MODEL_OPTION_LIMITS.temperature,
      shared: 'temperature',
      help: 'Lower values give more deterministic answers.'
    },
    {
      id: 'maxOutputTokens',
      type: 'number',
      label: 'Max output tokens',
      default: shared.maxOutputTokens,
      ...MODEL_OPTION_LIMITS.maxOutputTokens,
      shared: 'maxOutputTokens',
      help: 'The most tokens one model call may write.'
    }
  ];
}

const fmtDefault = (f: OptionField): string =>
  f.type === 'number'
    ? `${f.default}${f.unit ? ` ${f.unit}` : ''}`
    : (f.choices.find((c) => c.value === f.default)?.label ?? f.default);

export function renderOptions(options: SampleOptions): { element: HTMLElement; destroy(): void } {
  const fields = options.fields.map((f) => ({ ...f }));
  const form = createElement('form', { className: 'opt-form', attrs: { novalidate: '' } });
  // Syncfusion NumericTextBox and DropDownList. `get`/`set` hide which component a field uses.
  interface Control {
    get(): string;
    set(value: string): void;
    /** What the user sees now (the typed text for a number), so a change shows before the field is committed. */
    text(): string;
    destroy(): void;
  }
  const inputs = new Map<string, Control>();
  const errors = new Map<string, HTMLElement>();
  const status = createElement('p', { className: 'opt-status', attrs: { role: 'status' } });
  // Fields scroll on their own; the footer (status and buttons) stays put at the bottom of the form.
  const fieldsHost = createElement('div', { className: 'opt-fields' });
  form.append(fieldsHost);

  const helps = new Map<string, { element: HTMLElement; base: string | undefined }>();
  // Apply is enabled only while a field differs from the last applied (or initial) values.
  let refresh = (): void => {};
  for (const f of fields) {
    const wrap = createElement('div', { className: 'opt-field' });
    const id = `opt-${f.id}`;
    wrap.append(createElement('label', { className: 'opt-label', text: f.label, attrs: { for: id } }));
    const input = createElement('input', { id });
    wrap.append(input); // Syncfusion components need the <input> in the DOM when they render
    let control: Control;
    if (f.type === 'number') {
      // strictMode off: an out-of-range value stays visible and the form explains it, instead of being silently clamped.
      const mounted = mountNumeric(input, {
        value: f.default,
        min: f.min,
        max: f.max,
        step: f.step,
        strictMode: false,
        format: f.step < 1 ? 'n1' : 'n0',
        decimals: f.step < 1 ? 1 : 0,
        showSpinButton: true,
        cssClass: 'e-outline',
        change: () => refresh()
      });
      const box = mounted.instance;
      control = {
        get: () => (box.value === null || box.value === undefined ? '' : String(box.value)),
        text: () => box.element.value,
        set: (v) => {
          box.value = Number(v);
        },
        destroy: mounted.destroy
      };
    } else {
      const mounted = mountDropdown(input, {
        dataSource: f.choices.map((c) => ({ text: c.label, value: c.value })),
        fields: { text: 'text', value: 'value' },
        value: f.default,
        enabled: !f.disabled,
        cssClass: 'e-outline',
        change: () => refresh()
      });
      const list = mounted.instance;
      control = {
        get: () => String(list.value ?? ''),
        text: () => String(list.value ?? ''),
        set: (v) => {
          list.value = v;
        },
        destroy: mounted.destroy
      };
    }
    wrap.addEventListener('input', () => refresh());
    inputs.set(f.id, control);
    const base = f.type === 'select' && f.note ? f.note : f.help;
    const help = createElement('p', {
      className: 'opt-help',
      text: [base, `Default: ${fmtDefault(f)}.`].filter(Boolean).join(' '),
      attrs: { id: `${id}-help` }
    });
    helps.set(f.id, { element: help, base });
    const error = createElement('p', { className: 'opt-error', attrs: { id: `${id}-error`, role: 'alert' } });
    input.setAttribute('aria-describedby', `${id}-help ${id}-error`);
    errors.set(f.id, error);
    wrap.append(help, error);
    fieldsHost.append(wrap);
  }

  const button = (text: string, type: 'button' | 'submit', cssClass = ''): HTMLButtonElement => {
    const el = createElement('button', { attrs: { type } });
    new Button({ content: text, cssClass }).appendTo(el);
    return el;
  };
  const reset = button('Reset to defaults', 'button');
  const apply = button('Apply', 'submit', 'e-primary');
  const actions = createElement('div', { className: 'opt-actions' });
  actions.append(reset, apply);
  const footer = createElement('div', { className: 'opt-footer' });
  footer.append(status, actions);
  form.append(footer);
  const snapshot = (): string => fields.map((f) => inputs.get(f.id)!.text()).join('\u0001');
  let applied = snapshot();
  refresh = () => {
    apply.disabled = snapshot() === applied;
  };
  refresh();

  reset.addEventListener('click', () => {
    for (const f of fields) inputs.get(f.id)!.set(String(f.default));
    errors.forEach((e) => {
      e.textContent = '';
    });
    status.textContent = 'Defaults restored. Press Apply to use them.';
    refresh();
  });
  /** The value of every field, or undefined when one is out of range (its error is then shown). */
  const collect = (): OptionValues | undefined => {
    const values: OptionValues = {};
    let valid = true;
    for (const f of fields) {
      const raw = inputs.get(f.id)!.get();
      const err = errors.get(f.id)!;
      err.textContent = '';
      if (f.type === 'number') {
        const n = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(n) || n < f.min || n > f.max) {
          err.textContent = `Enter a number from ${f.min} to ${f.max}.`;
          valid = false;
        }
        values[f.id] = n;
      } else values[f.id] = raw;
    }
    return valid ? values : undefined;
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (apply.disabled) return;
    const values = collect();
    if (!values) {
      status.textContent = '';
      return;
    }
    options.apply(values);
    applied = snapshot();
    refresh();
    status.textContent = 'Applied. The next request uses these settings; the conversation is unchanged.';
    // The Settings overlay (desktop) closes on this; on narrow screens Settings is a tab and stays.
    form.dispatchEvent(new CustomEvent('sample-options-applied', { bubbles: true }));
  });
  // A new value in the provider connection dialog replaces the one in the fields that follow it, and applies at once.
  const stopFollowing = onModelOptionsChange(() => {
    const shared = getModelOptions();
    for (const f of fields) {
      if (f.type !== 'number' || !f.shared) continue;
      f.default = shared[f.shared];
      inputs.get(f.id)!.set(String(f.default));
      const help = helps.get(f.id)!;
      help.element.textContent = [help.base, `Default: ${fmtDefault(f)}.`].filter(Boolean).join(' ');
    }
    const values = collect();
    if (values) {
      options.apply(values);
      applied = snapshot();
      status.textContent = 'Updated from the provider connection settings.';
    }
    refresh();
  });
  return {
    element: form,
    destroy: () => {
      stopFollowing();
      inputs.forEach((c) => c.destroy());
      form.remove();
    }
  };
}
