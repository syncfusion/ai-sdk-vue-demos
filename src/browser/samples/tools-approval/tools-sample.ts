import type { SampleRuntime } from '../../chat/replies';
import type { OptionField } from '../../components/options';
import { modelOptionFields } from '../../components/options';
import { getModelOptions, onConnectionChange, sessionModel, withOptions } from '../../sdk/model-mode';
import { createCheckPanel } from './check-panel';
import { createBillingStore, createOrderStore } from './orders';
import type { ToolsRuntime } from './tools';
import { createToolsRuntime } from './tools';

const optionFields = (): OptionField[] => [...modelOptionFields()];

/**
 * Tool calling, authorization, and approval. No AI Assist View: the Demo tab shows one prompt, the SDK's permission
 * decision and, when a tool needs it, an approval card that pauses the run (`check-panel.ts`).
 */
export function createToolsSampleRuntime(): SampleRuntime {
  const orders = createOrderStore();
  const billing = createBillingStore();
  let settings: { temperature: number; maxOutputTokens: number } = { ...getModelOptions() };
  let runtime: ToolsRuntime;

  // Both stores live for the whole visit, so a new identity or model never resets an order.
  const build = (): void => {
    const model = withOptions(sessionModel(), () => ({
      temperature: settings.temperature,
      maxOutputTokens: settings.maxOutputTokens
    }));
    runtime = createToolsRuntime(model, orders, billing);
  };
  build();

  return {
    turns: [],
    respond: async () => undefined,
    options: {
      fields: optionFields(),
      apply: (v) => {
        settings = {
          temperature: Number(v.temperature),
          maxOutputTokens: Number(v.maxOutputTokens)
        };
        build();
      }
    },
    mountDemo(host) {
      const panel = createCheckPanel(() => runtime);
      host.append(panel.element);
      // A new provider (or Disconnect) changes the model behind the runner: stop the current run, then rebuild it.
      const unsubscribe = onConnectionChange(() => {
        panel.stop();
        build();
      });
      return () => {
        unsubscribe();
        panel.destroy();
      };
    }
  };
}
