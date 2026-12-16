import type {
  AIAssistView,
  AIAssistViewModel,
  ModelInfo,
  PromptRequestEventArgs
} from '@syncfusion/ej2-interactive-chat';

import type { SampleOptions } from '../components/options';
import { createObservabilityRuntime } from '../samples/diagnostics/obs-view';
import { createGenerationRuntime } from '../samples/generation/generation-runtime';
import { createStructuredSampleRuntime } from '../samples/structured-output/structured-runtime';
import type { SeededTurn } from './message-models';

/**
 * Content for the five samples. Each one runs the real SDK runner against the live provider; the page decides
 * how the surrounding controls (scenario select, inspector) attach.
 */
export type Respond = (args: PromptRequestEventArgs, view: AIAssistView) => Promise<void>;

export interface SidebarContext {
  /** Opens the sidebar if it is collapsed. */
  reveal(): void;
  /** Whether the sidebar is open. */
  isOpen(): boolean;
  /** Opens the sidebar when closed, closes it when open. */
  toggle(): void;
}

export interface SidebarSection {
  id: string;
  /** Heading above the section; empty when the content brings its own (the inspector). */
  title: string;
  /** Builds the section inside `host`; returns its teardown. */
  /** Name and icon of the page's toggle button; the first section that sets them wins. */
  label?: string;
  icon?: string;
  mount(host: HTMLElement, ctx: SidebarContext): () => void;
}

export interface SampleRuntime {
  /** Fields for the Settings tab. Without them the tab says there is nothing to set yet. */
  options?: SampleOptions;
  turns: readonly SeededTurn[];
  respond: Respond;
  models?: readonly ModelInfo[];
  onMount?: (view: AIAssistView) => void;
  /** Component options set at construction (templates, toolbars). */
  componentOptions?: AIAssistViewModel;
  /** Called when the user presses Stop on the response `messageId`. */
  onStop?: (messageId: string | undefined) => void;
  /** Called when the sample page is torn down. */
  onDestroy?: () => void;
  /** Sections of the page's collapsible sidebar (settings, scenario, run details). Read after `mountDemo`. */
  sidebar?: SidebarSection[];
  /** Samples that are a whole app (AI Workflow) draw their own demo instead of the shared chat; returns its teardown. */
  mountDemo?: (host: HTMLElement) => () => void;
  /** An extra view tab beside Options (AI Workflow's run timeline). Set by `mountDemo`; the page adds the tab after it runs. */
  extraTab?: { label: string; element: HTMLElement };
  /** Demo-tab route below the sample (`#/<sample>/demo/<sub>`), for samples with pages of their own. */
  onRoute?: (sub: string) => void;
  /** A first view tab before the demo (All functionalities: the banking app). Set by `mountDemo`; the page adds the tab after it runs. */
  appTab?: { label: string; element: HTMLElement };
  /** App-tab route below the sample (`#/<sample>/app/<sub>`): the page of the app to show. */
  onAppRoute?: (sub: string) => void;
  /** The demo tab's name, when it is not "Demo". Set by `mountDemo`. */
  demoLabel?: string;
  /** Read-only information cards shown above the conversation. */
  infoCards?: HTMLElement[];
}

export const createGenerationSample = (): SampleRuntime => createGenerationRuntime();

export { createStructuredSampleRuntime };

export const createDiagnosticsSampleRuntime = createObservabilityRuntime;
