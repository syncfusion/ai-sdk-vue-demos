import type { AgentTraceSpanModel } from '@syncfusion/ej2-interactive-chat';

import { AGENT_LABEL } from './agents';
import type { AssistantEvent } from './orchestrator';

/**
 * Turns one prompt's `AssistantEvent` stream into spans for the SDK's AgentTrace primitive: prompt guard, router
 * hand-off, then per specialist an agent span holding its model calls, tool calls and approval waits.
 * Metadata only: names, times, counts and tokens. It never keeps message text, tool arguments or tool results.
 */
export interface RunTrace {
  /** A new prompt: clears the previous trace and starts the clock. */
  begin(): void;
  add(event: AssistantEvent): void;
  /** The run ended (possibly without an `insights` event, for example on Stop): close every span still open. */
  finish(status: 'completed' | 'failed' | 'stopped'): void;
  spans(): AgentTraceSpanModel[];
  reset(): void;
}

const REPLY_LABEL: Record<string, string> = {
  greeting: 'Greeting',
  thanks: 'Thanks',
  outOfScope: 'Out of scope',
  historyReadOnly: 'History is read-only',
  clarify: 'Needs clarification'
};

export function createRunTrace(now: () => number = () => performance.now()): RunTrace {
  let list: AgentTraceSpanModel[] = [];
  let t0 = 0;
  let seq = 0;
  let agentSpan: AgentTraceSpanModel | undefined;
  let model: AgentTraceSpanModel | undefined;
  const at = (): number => now() - t0;
  const find = (id: string): AgentTraceSpanModel | undefined => list.find((s) => s.id === id);
  const push = (span: AgentTraceSpanModel): AgentTraceSpanModel => {
    list.push(span);
    return span;
  };
  const id = (prefix: string): string => `${prefix}-${++seq}`;

  const closeModel = (): void => {
    if (model) {
      model.endTime = at();
      model.status = 'Completed';
      model = undefined;
    }
  };
  const openModel = (): void => {
    closeModel();
    if (!agentSpan) return;
    model = push({
      id: id('model'),
      parentId: agentSpan.id,
      name: 'Model call',
      kind: 'Model',
      status: 'Running',
      startTime: at(),
      agentName: agentSpan.agentName,
      attributes: { api: 'SfRunner.runStreaming' }
    });
  };
  const stage = (name: string, status: 'Completed' | 'Failed', note: string): void => {
    const t = at();
    push({ id: id('stage'), name, kind: 'Custom', status, startTime: t, endTime: t, attributes: { note } });
  };

  return {
    begin(): void {
      list = [];
      seq = 0;
      agentSpan = undefined;
      model = undefined;
      t0 = now();
    },
    reset(): void {
      list = [];
      seq = 0;
      agentSpan = undefined;
      model = undefined;
    },
    finish(status): void {
      closeModel();
      const t = at();
      for (const s of list) {
        if (s.endTime !== undefined) continue;
        s.endTime = t;
        s.status = status === 'completed' ? 'Completed' : status === 'failed' ? 'Failed' : 'Cancelled';
        if (s.approval === 'Pending') s.approval = 'Rejected';
      }
    },
    spans: () => list.map((s) => ({ ...s })),
    add(event): void {
      switch (event.kind) {
        case 'setupRequired':
          stage('Setup required', 'Failed', 'No model connection yet');
          break;
        case 'refusal':
          stage('Prompt refused', 'Completed', 'Prompt guard stopped the request before any model ran');
          break;
        case 'fixedReply':
          stage('Fixed reply', 'Completed', 'Answered without a model call');
          break;
        case 'routerFailed':
          stage('Router failed', 'Failed', event.failure.code);
          break;
        case 'routed': {
          const start = Math.max(0, at() - event.ms - event.guardMs);
          const target = event.decision.intents.length
            ? event.decision.intents.map((a) => AGENT_LABEL[a]).join(' + ')
            : (REPLY_LABEL[event.decision.reply] ?? 'Reply');
          push({
            id: id('guard'),
            name: 'Prompt guard',
            kind: 'Custom',
            status: 'Completed',
            startTime: start,
            endTime: start + event.guardMs,
            attributes: {
              api: 'SfGuardrails.inspectInput',
              findings: event.findings.length ? event.findings.join(', ') : 'none'
            }
          });
          push({
            id: id('router'),
            name: 'Router',
            kind: 'Handoff',
            status: 'Completed',
            startTime: start + event.guardMs,
            endTime: start + event.guardMs + event.ms,
            agentName: 'Router',
            targetAgentName: target,
            inputTokens: event.inputTokens,
            outputTokens: event.outputTokens,
            attributes: {
              api: 'SfRunner.run',
              decidedBy: event.source === 'fast' ? 'fast path (no model)' : 'model',
              confidence: event.decision.confidence
            }
          });
          break;
        }
        case 'agentStarted': {
          // Resuming after an approval keeps the same run id: continue its span, do not start another.
          const existing = find(`agent-${event.runId}`);
          if (existing) {
            agentSpan = existing;
            existing.status = 'Running';
            existing.endTime = undefined;
          } else
            agentSpan = push({
              id: `agent-${event.runId}`,
              name: AGENT_LABEL[event.agent],
              kind: 'Agent',
              status: 'Running',
              startTime: at(),
              agentName: AGENT_LABEL[event.agent],
              attributes: { api: 'SfRunner.runStreaming' }
            });
          openModel();
          break;
        }
        case 'update': {
          const u = event.update;
          const p = u.payload as Record<string, unknown>;
          if (!agentSpan) break;
          if (u.eventKind === 'tool.call') {
            closeModel();
            push({
              id: `tool-${String(p.toolCallId)}`,
              parentId: agentSpan.id,
              name: String(p.toolName),
              kind: 'Tool',
              status: 'Running',
              startTime: at(),
              agentName: agentSpan.agentName,
              attributes: { api: 'tool() handler' }
            });
          } else if (u.eventKind === 'tool.result') {
            // After an approval the tool continues as a second segment, so the customer's wait is not counted as tool time.
            const tool = find(`tool-${String(p.toolCallId)}-after`) ?? find(`tool-${String(p.toolCallId)}`);
            if (tool) {
              tool.endTime = at();
              tool.status = p.failed ? 'Failed' : 'Completed';
            }
            openModel();
          } else if (u.eventKind === 'approval.requested') {
            closeModel();
            const callId = String(p.toolCallId);
            const tool = find(`tool-${callId}`);
            if (tool) {
              tool.endTime = at();
              tool.status = 'Completed';
            }
            push({
              id: `approval-${callId}`,
              parentId: agentSpan.id,
              name: `Approval: ${String(p.toolName)}`,
              kind: 'Approval',
              status: 'Waiting',
              approval: 'Pending',
              startTime: at(),
              attributes: { api: 'SfRunner.resumeStreaming' }
            });
          } else if (
            u.eventKind === 'run.completed' ||
            u.eventKind === 'run.failed' ||
            u.eventKind === 'run.cancelled'
          ) {
            closeModel();
          }
          break;
        }
        case 'reviewClosed': {
          const a = find(`approval-${event.toolCallId}`);
          if (a) {
            a.endTime = at();
            a.approval = event.outcome === 'approved' ? 'Approved' : 'Rejected';
            a.status = event.outcome === 'approved' ? 'Completed' : 'Cancelled';
            a.approvedBy = event.outcome === 'approved' ? 'Customer' : undefined;
            a.attributes = { api: 'SfRunner.resumeStreaming', outcome: event.outcome };
            // Time on the card is the customer's: the agent span records it so its length can be read against the summary's duration.
            const parent = a.parentId ? find(a.parentId) : undefined;
            if (parent)
              parent.attributes = {
                ...parent.attributes,
                waitingForCustomerMs:
                  Number((parent.attributes as Record<string, number> | undefined)?.waitingForCustomerMs ?? 0) +
                  (a.endTime! - a.startTime!)
              };
            const tool = find(`tool-${event.toolCallId}`);
            if (tool && event.outcome === 'approved') {
              push({
                id: `tool-${event.toolCallId}-after`,
                parentId: a.parentId,
                name: `${tool.name} (after approval)`,
                kind: 'Tool',
                status: 'Running',
                startTime: at(),
                agentName: tool.agentName,
                attributes: { api: 'tool() handler' }
              });
            } else if (tool) tool.status = 'Cancelled';
          }
          break;
        }
        case 'precheckDenied': {
          const a = [...list].reverse().find((s) => s.kind === 'Approval' && s.approval === 'Pending');
          if (a) {
            a.endTime = at();
            a.approval = 'Rejected';
            a.status = 'Cancelled';
            a.attributes = { outcome: "denied by the bank's own check before any card opened" };
          } else stage('Tool denied by pre-check', 'Completed', event.toolName);
          break;
        }
        case 'runFailed':
          closeModel();
          if (agentSpan) {
            agentSpan.status = 'Failed';
            agentSpan.endTime = at();
            agentSpan.errorText = event.failure.code;
          }
          break;
        case 'insights': {
          closeModel();
          const i = event.insights;
          const agent = find(`agent-${i.runId}`);
          if (agent) {
            agent.endTime = at();
            agent.status =
              i.status === 'completed'
                ? 'Completed'
                : agent.status === 'Failed' || i.status === 'failed'
                  ? 'Failed'
                  : i.status === 'cancelled'
                    ? 'Cancelled'
                    : 'Completed';
            agent.inputTokens = i.inputTokens;
            agent.outputTokens = i.outputTokens;
            if (i.costUsd !== null) agent.cost = i.costUsd;
            agent.model = i.modelDescription;
            // Model calls come back from the run record in order; they carry the provider, model id and token counts.
            const models = list.filter((s) => s.kind === 'Model' && s.parentId === agent.id);
            i.modelCalls.forEach((c, n) => {
              const span = models[n];
              if (!span) return;
              span.provider = c.provider;
              span.model = c.modelId;
              span.inputTokens = c.inputTokens;
              span.outputTokens = c.outputTokens;
            });
          }
          break;
        }
        default:
          break;
      }
    }
  };
}
