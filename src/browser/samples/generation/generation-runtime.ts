import type { SampleRuntime } from '../../chat/replies';
import { openAiSettings } from '../../components/ai-settings';
import type { GenerationSettings } from './generation';
import { createStreamRunner, defaultSettings, optionFields, settingsFrom } from './generation';
import { createStreamPanel } from './stream-panel';

/**
 * Generation and streaming: no AI Assist View. The Demo tab is one prompt, one streamed answer, live stream numbers,
 * Stop and Run again. The Settings tab sets the response mode, temperature, output cap and timeout.
 */
export function createGenerationRuntime(): SampleRuntime {
  let settings: GenerationSettings = defaultSettings();
  const runner = createStreamRunner(() => settings);
  let panel: ReturnType<typeof createStreamPanel> | undefined;

  return {
    turns: [],
    respond: async () => undefined,
    options: {
      fields: optionFields(),
      apply: (values) => {
        settings = settingsFrom(values);
        panel?.refresh();
      }
    },
    mountDemo(host) {
      panel = createStreamPanel({
        runner: runner.get,
        settings: () => settings,
        openSettings: () => void openAiSettings()
      });
      const mounted = panel;
      host.append(mounted.element);
      return () => {
        mounted.destroy();
        panel = undefined;
      };
    }
  };
}
