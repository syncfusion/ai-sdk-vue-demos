import type { RunRecord } from '@syncfusion/ai-contract';
import type { RunUpdate } from '@syncfusion/ai-core';

/** What `approval.requested` carries. */
export interface PendingApproval {
  runId: string;
  toolCallId: string;
  toolName: string;
  input?: unknown;
  toolReversibility?: string;
}

export interface RunHandlers {
  onText?(delta: string): void;
  onToolCall?(call: { toolCallId: string; toolName: string; input: unknown }): void;
  onToolResult?(result: { toolCallId: string; toolName: string; text: string; failed: boolean }): void;
  /** Return the person's decision; the helper resumes the run with it. */
  onApproval?(pending: PendingApproval): Promise<{ approved: boolean; denialReason?: string; editedInput?: unknown }>;
  onSpan?(span: unknown): void;
  onEvent?(update: RunUpdate): void;
}
export type Resume = (
  runId: string,
  toolCallId: string,
  approved: boolean,
  extra: { denialReason?: string; editedInput?: unknown }
) => AsyncIterable<RunUpdate>;

/**
 * Drains a run (and its resumes) and returns the final record, for samples that draw their own panels instead of
 * writing into AI Assist View. Throws only on SDK errors (bad schema, resume of a run that is not paused).
 */
export async function consumeRun(
  updates: AsyncIterable<RunUpdate>,
  resume: Resume | undefined,
  h: RunHandlers
): Promise<RunRecord | undefined> {
  let stream: AsyncIterable<RunUpdate> | null = updates;
  let record: RunRecord | undefined;
  while (stream) {
    let next: AsyncIterable<RunUpdate> | null = null;
    for await (const u of stream) {
      h.onEvent?.(u);
      switch (u.eventKind) {
        case 'text.delta':
          if (typeof u.payload.text === 'string' && u.payload.text) h.onText?.(u.payload.text);
          break;
        case 'tool.call':
          h.onToolCall?.({
            toolCallId: String(u.payload.toolCallId),
            toolName: String(u.payload.toolName),
            input: u.payload.input
          });
          break;
        case 'tool.result':
          h.onToolResult?.({
            toolCallId: String(u.payload.toolCallId),
            toolName: String(u.payload.toolName),
            text: String(u.payload.text ?? ''),
            failed: Boolean(u.payload.failed)
          });
          break;
        case 'span.recorded':
          h.onSpan?.(u.payload.span);
          break;
        case 'approval.requested':
          if (h.onApproval && resume) {
            const pending = { ...u.payload, runId: u.runId } as unknown as PendingApproval;
            const d = await h.onApproval(pending);
            next = resume(u.runId, pending.toolCallId, d.approved, {
              denialReason: d.denialReason,
              editedInput: d.editedInput
            });
          }
          break;
        case 'run.completed':
        case 'run.failed':
        case 'run.cancelled':
          record = u.payload.record as RunRecord;
          break;
        default:
          break;
      }
    }
    stream = next;
  }
  return record;
}
