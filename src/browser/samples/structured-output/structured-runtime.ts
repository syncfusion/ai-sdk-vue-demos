import type { SampleRuntime } from '../../chat/replies';
import type { OptionField } from '../../components/options';
import { modelOptionFields } from '../../components/options';
import { onConnectionChange } from '../../sdk/model-mode';
import { createStructured } from './structured';
import { mountStructured } from './structured-view';

/** Settings tab: every field is applied to the next request. */
const optionFields = (): OptionField[] => [...modelOptionFields()];

/** Structured output draws its own panels (no AI Assist View): the prompt area, rendered fields and JSON payload. */
export function createStructuredSampleRuntime(): SampleRuntime {
  const listeners = new Set<() => void>();
  const controller = createStructured(() => listeners.forEach((l) => l()));
  return {
    turns: [],
    respond: async () => undefined,
    options: {
      fields: optionFields(),
      apply: (v) =>
        controller.apply({
          temperature: Number(v.temperature),
          maxOutputTokens: Number(v.maxOutputTokens)
        })
    },
    mountDemo(host) {
      const subscribe = (listener: () => void): (() => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      };
      const teardown = mountStructured(host, controller, subscribe);
      // A new provider (or Disconnect) changes the model behind the runner: stop the current run.
      const stopModeWatch = onConnectionChange(() => controller.stop());
      return () => {
        stopModeWatch();
        controller.destroy();
        teardown();
      };
    }
  };
}
