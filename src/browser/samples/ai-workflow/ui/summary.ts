import type { AgentStepStatus } from '@syncfusion/ej2-interactive-chat';
import { AgentActivityPrimitive } from '@syncfusion/ej2-interactive-chat';

import { AGENT_LABEL } from '../ai/agents';
import type { AssistantEvent } from '../ai/orchestrator';
import { h } from './dom';

/**
 * The execution summary beside the conversation: status, duration, tool calls, tokens and the three steps of a
 * request (parsed and routed, tool approved by the customer, final response generated). It reads the assistant's
 * event stream; it never changes it. Everything is built with text content, so model and tool data stay text.
 */
interface StepModel {
  id: string;
  label: string;
  detail?: string;
  status: AgentStepStatus;
  durationMs?: number;
}
type ActivityStatus = 'Queued' | 'Running' | 'Waiting' | 'Failed' | 'Completed' | 'Cancelled';
export type SummaryStatus = 'idle' | 'running' | 'awaiting' | 'completed' | 'failed' | 'stopped';
type StepState = 'pending' | 'done' | 'declined' | 'skipped' | 'waiting';

const STATUS_TEXT: Record<SummaryStatus, string> = {
  idle: 'Ready',
  running: 'Running',
  awaiting: 'Awaiting approval',
  completed: 'Completed',
  failed: 'Failed',
  stopped: 'Stopped'
};
const REPLY_LABEL: Record<string, string> = {
  greeting: 'Greeting',
  thanks: 'Thanks',
  outOfScope: 'Out of scope',
  historyReadOnly: 'History is read-only',
  clarify: 'Needs clarification'
};

export interface Summary {
  element: HTMLElement;
  /** A new prompt: clears the previous run and starts the clock. */
  begin(): void;
  event(event: AssistantEvent): void;
  finish(status: 'completed' | 'failed' | 'stopped', answered: boolean): void;
  /** New chat: back to the empty state. */
  reset(): void;
  destroy(): void;
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} seconds`;

export function createSummary(opts: { stop?: () => void; review?: () => void } = {}): Summary {
  const root = h('section', 'wf-summary', null, { 'aria-label': 'Execution summary' });
  root.append(h('h2', 'wf-summary__title', 'Execution summary'));
  const chip = h('span', 'wf-chip');
  const duration = h('span', 'wf-summary__value');
  const tools = h('span', 'wf-summary__value');
  const tokens = h('span', 'wf-summary__value');
  const rows = h('dl', 'wf-summary__rows');
  const row = (label: string, value: HTMLElement): void => {
    rows.append(h('dt', '', label), h('dd', '', null));
    rows.lastElementChild!.append(value);
  };
  const statusValue = h('span', 'wf-summary__value');
  statusValue.append(chip);
  row('Status', statusValue);
  row('Duration', duration);
  row('Tool calls', tools);
  row('Tokens', tokens);
  // Announced politely so a screen reader hears the status change without hearing every duration tick.
  const live = h('p', 'wf-sr-only', null, { 'aria-live': 'polite' });
  // The three steps are the AgentActivity primitive's step list. Only the steps show: the rows above already carry status and time.
  const STEP_LABELS = ['Prompt parsed & routed', 'Tool approved by user', 'Final response generated'];
  const steps = h('div', 'wf-steps');
  const stepModels: StepModel[] = STEP_LABELS.map((label, i) => ({ id: `s${i}`, label, status: 'Pending' }));
  // AgentActivity carries everything the SDK run reports: status, wait reason, run id, current activity, progress, step times, errors and Stop.
  const activity = new AgentActivityPrimitive({
    agentName: 'Assistant',
    agentIconCss: 'e-icons e-ai-chat',
    status: 'Queued',
    activity: 'Waiting for a prompt',
    steps: stepModels,
    layout: 'Card',
    expanded: true,
    showSteps: true,
    showProgress: true,
    showStepDurations: true,
    allowPause: false,
    allowStop: true,
    allowRetry: false,
    stop: () => opts.stop?.(),
    review: () => opts.review?.()
  });
  activity.appendTo(steps);
  root.append(rows, steps, live);

  let status: SummaryStatus = 'idle';
  let startedAt = 0;
  let heldMs = 0;
  let reviewOpenAt = 0;
  let endedAt = 0;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let toolRuns = 0,
    approved = 0,
    declined = 0,
    expired = 0;
  let inputTokens = 0,
    outputTokens = 0,
    haveTokens = false;
  let sawReview = false;

  const STEP_STATUS: Record<StepState, AgentStepStatus> = {
    pending: 'Pending',
    done: 'Completed',
    declined: 'Failed',
    skipped: 'Skipped',
    waiting: 'Active'
  };
  const ACTIVITY_STATUS: Record<SummaryStatus, ActivityStatus> = {
    idle: 'Queued',
    running: 'Running',
    awaiting: 'Waiting',
    completed: 'Completed',
    failed: 'Failed',
    stopped: 'Cancelled'
  };
  let activityText = 'Waiting for a prompt';
  let currentRunId = '';
  let stepStart = 0;
  const setStep = (i: number, state: StepState, detail = ''): void => {
    // A step that ends (done, declined, skipped) records how long it took since the previous step ended.
    const ended = state === 'done' || state === 'declined';
    const durationMs =
      ended && startedAt ? Math.max(0, Math.round(performance.now() - (stepStart || startedAt))) : undefined;
    if (ended && startedAt) stepStart = performance.now();
    stepModels[i] = { ...stepModels[i], status: STEP_STATUS[state], detail, durationMs };
    activity.steps = [...stepModels];
    const done = stepModels.filter((m) => m.status === 'Completed' || m.status === 'Skipped').length;
    activity.progress = Math.round((done / stepModels.length) * 100);
    activity.progressText = `${done} of ${stepModels.length} steps`;
  };
  const elapsed = (): number => {
    const now = status === 'running' || status === 'awaiting' ? performance.now() : endedAt;
    const waiting = reviewOpenAt ? performance.now() - reviewOpenAt : 0;
    return Math.max(0, now - startedAt - heldMs - (status === 'awaiting' ? waiting : 0));
  };
  const paint = (): void => {
    chip.textContent = STATUS_TEXT[status];
    chip.dataset.status = status;
    duration.textContent = status === 'idle' ? '—' : seconds(elapsed());
    tools.textContent =
      status === 'idle'
        ? '—'
        : `${toolRuns} run · ${approved} approved · ${declined} declined${expired ? ` · ${expired} expired` : ''}`;
    tokens.textContent = haveTokens ? `${(inputTokens + outputTokens).toLocaleString('en-US')} total (${inputTokens.toLocaleString('en-US')} in · ${outputTokens.toLocaleString('en-US')} out)` : '—';
    activity.status = ACTIVITY_STATUS[status];
    activity.allowStop = status === 'running' || status === 'awaiting';
    activity.waitReason = 'Approval';
    activity.waitMessage = status === 'awaiting' ? 'The assistant needs your approval to continue.' : '';
    activity.activity = activityText;
    activity.runId = currentRunId;
    activity.errorText = status === 'failed' ? 'The run did not finish. See the answer for the reason.' : '';
    activity.startedAt = startedAt ? Date.now() - (performance.now() - startedAt) : 0;
    activity.durationMs =
      status === 'completed' || status === 'failed' || status === 'stopped' ? Math.round(elapsed()) : 0;
  };
  const setStatus = (next: SummaryStatus): void => {
    status = next;
    live.textContent = STATUS_TEXT[next];
    paint();
  };
  const addTokens = (input?: number, output?: number): void => {
    if (input === undefined && output === undefined) return;
    haveTokens = true;
    inputTokens += input ?? 0;
    outputTokens += output ?? 0;
  };
  const clear = (): void => {
    clearInterval(ticker);
    activityText = 'Waiting for a prompt';
    currentRunId = '';
    stepStart = 0;
    heldMs = 0;
    reviewOpenAt = 0;
    endedAt = 0;
    toolRuns = 0;
    approved = 0;
    declined = 0;
    expired = 0;
    inputTokens = 0;
    outputTokens = 0;
    haveTokens = false;
    sawReview = false;
    stepModels.forEach((_, i) => setStep(i, 'pending'));
  };
  clear();
  setStatus('idle');

  return {
    element: root,
    begin(): void {
      clear();
      startedAt = performance.now();
      activityText = 'Checking your request';
      setStatus('running');
      ticker = setInterval(paint, 200);
    },
    event(event): void {
      switch (event.kind) {
        case 'agentStarted':
          currentRunId = event.runId;
          activityText = `${AGENT_LABEL[event.agent]} is working`;
          paint();
          break;
        case 'routed': {
          const d = event.decision;
          activityText = 'Routing the request';
          const label = d.intents.length
            ? d.intents.map((a) => AGENT_LABEL[a]).join(' + ')
            : (REPLY_LABEL[d.reply] ?? 'Routed');
          setStep(0, 'done', label);
          addTokens(event.inputTokens, event.outputTokens);
          break;
        }
        case 'update':
          if (event.update.eventKind === 'tool.call') {
            activityText = `Calling ${String((event.update.payload as { toolName?: unknown }).toolName ?? 'a tool')}`;
            paint();
          }
          if (event.update.eventKind === 'tool.result') {
            toolRuns += 1;
            activityText = 'Reading the tool result';
            paint();
          }
          break;
        case 'insights':
          addTokens(event.insights.inputTokens, event.insights.outputTokens);
          break;
        case 'reviewOpened':
          sawReview = true;
          reviewOpenAt = performance.now();
          activityText = `Waiting for you to review ${event.review.toolName}`;
          setStep(1, 'waiting', 'Waiting for you');
          setStatus('awaiting');
          break;
        case 'reviewClosed':
          // Time on the card is the customer's, not the assistant's: it stays out of the duration.
          heldMs += reviewOpenAt ? performance.now() - reviewOpenAt : 0;
          reviewOpenAt = 0;
          if (event.outcome === 'approved') {
            approved += 1;
            setStep(1, 'done', 'Approved');
          } else {
            if (event.outcome === 'expired') expired += 1;
            else declined += 1;
            setStep(1, 'declined', event.outcome === 'expired' ? 'Expired' : 'Declined');
          }
          setStatus('running');
          break;
        default:
          break;
      }
    },
    finish(result, answered): void {
      clearInterval(ticker);
      activityText = result === 'completed' ? 'Done' : result === 'failed' ? 'Stopped by an error' : 'Stopped by you';
      if (reviewOpenAt) {
        heldMs += performance.now() - reviewOpenAt;
        reviewOpenAt = 0;
      }
      endedAt = performance.now();
      if (!sawReview) setStep(1, 'skipped', 'Not needed');
      else if (stepModels[1].status === 'Active') setStep(1, 'declined', 'Stopped');
      setStep(
        2,
        result === 'completed' && answered ? 'done' : result === 'failed' ? 'declined' : result === 'stopped' ? 'skipped' : 'pending',
        result === 'stopped' ? 'Stopped' : ''
      );
      setStatus(result);
    },
    reset(): void {
      clear();
      setStatus('idle');
    },
    destroy(): void {
      clearInterval(ticker);
      activity.destroy();
      root.remove();
    }
  };
}
