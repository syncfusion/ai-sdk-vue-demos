import { DropDownList } from '@syncfusion/ej2-dropdowns';

import type { ComplianceAuditInMemorySink } from '@syncfusion/ai-governance';

import type { AgentId } from '../ai/agents';
import { AGENT_LABEL } from '../ai/agents';
import type { RunInsights, SpanLog } from '../ai/diagnostics';
import { BANKING_IDENTITY } from '../ai/governance';
import type { AssistantEvent } from '../ai/orchestrator';
import { h } from './dom';

/**
 * Diagnostics panel: the last 20 runs with agent, tools, duration, tokens and guardrail findings, the router
 * spans, the audit trail and the average tokens per agent. Always available, collapsed under the execution summary.
 * Every value here is metadata: no message text, names, amounts or account digits reach it.
 */
const MAX_RUNS = 100;
const TENANT = String(BANKING_IDENTITY.tenantId);

/** One label/value pair of the summary row. */
const stat = (label: string, value: string): HTMLElement => {
  const e = h('div', 'bk-diag__stat');
  e.append(h('strong', '', value), h('span', '', label));
  return e;
};
/** A small pill for a fact about a run. `tone` marks the ones worth a second look. */
const chip = (text: string, tone = ''): HTMLElement => h('span', `bk-diag__chip ${tone}`.trim(), text);
/** A titled block of rows, or a muted line when there are none. */
function section(title: string, rows: HTMLElement[], empty: string, note?: string): HTMLElement {
  const box = h('section', 'bk-diag__section');
  box.append(h('h3', '', title));
  if (note) box.append(h('p', 'bk-diag__note', note));
  if (rows.length) {
    const list = h('ul', 'bk-diag__list');
    rows.forEach((r) => {
      const li = h('li', 'bk-diag__row');
      li.append(r);
      list.append(li);
    });
    box.append(list);
  } else box.append(h('p', 'bk-diag__note', empty));
  return box;
}
const line = (...parts: (HTMLElement | string)[]): HTMLElement => {
  const e = h('div', 'bk-diag__line');
  e.append(...parts.map((p) => (typeof p === 'string' ? h('span', '', p) : p)));
  return e;
};
const seconds = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} seconds`);

const time = (d: Date | string): string =>
  new Date(d).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const n = (v: number | undefined): string => (v === undefined ? '–' : String(v));
const usd = (v: number | null | undefined): string => (v === null || v === undefined ? 'n/a' : `$${v.toFixed(4)}`);

/** Who made a call. The SDK never calls a tool by itself: the model asks, the SDK runner runs it, the sample supplies the handler. */
const ORIGIN = {
  model: 'AI model asked, SDK runner ran it, sample tool handler did the work',
  approval: 'SDK governance paused it, AI Assist View card asked the customer',
  guardrails: 'Sample code called SDK guardrails (no model)',
  routerModel: 'Sample orchestrator called the router model',
  routerFast: 'Sample code answered (no model)'
} as const;

/** A governance or orchestration moment the app saw: a router decision, a review card, a refusal. */
interface Moment {
  at: Date;
  turn: number;
  layer: 'Orchestration' | 'Governance';
  title: string;
  detail: string;
  tag?: 'guard' | 'routerModel' | 'routerFast';
}

export function createDiagnosticsPanel(spans: SpanLog, audit: ComplianceAuditInMemorySink) {
  const runs: RunInsights[] = [];
  const moments: Moment[] = [];
  // One turn is one prompt. Moments and runs carry it, so a run's picture holds its own guardrail, router and card moments.
  let turn = 0;
  const turnOf = new Map<string, number>();
  const seqOf = new Map<string, number>();
  let seq = 0;
  let selected = 'latest';
  const open = new Set<string>();
  const panel = h('div', 'bk-diag__panel', null, { 'aria-label': 'Diagnostics' });
  // The run picker stays mounted while the sections below it are rebuilt.
  const pickerHost = h('div', 'bk-diag__picker');
  const pickerLabel = h('label', 'bk-diag__muted', 'Show diagnostics for', { for: 'bk-diag-run' });
  const pickerInput = h('input', '', null, { id: 'bk-diag-run' });
  pickerHost.append(pickerLabel, pickerInput);
  let syncing = false;
  const picker = new DropDownList({
    dataSource: [],
    fields: { text: 'text', value: 'value' },
    value: 'latest',
    popupHeight: '260px',
    cssClass: 'e-outline',
    change: (e: { value?: unknown }) => {
      if (syncing || e.value === undefined || e.value === null) return;
      selected = String(e.value);
      void render();
    }
  });
  picker.appendTo(pickerInput);
  async function render(): Promise<void> {
    const everyRun = runs;
    const view =
      selected === 'all' ? runs : selected === 'latest' ? runs.slice(-1) : runs.filter((r) => r.runId === selected);
    const all = selected === 'all';
    const viewTurns = new Set(view.map((r) => turnOf.get(r.runId)));
    const inView = (m: Moment): boolean => all || viewTurns.has(m.turn);
    const records = audit.getRecords(TENANT).filter((r) => all || view.some((v) => v.runId === r.runId));
    syncing = true;
    picker.dataSource = [
      { value: 'latest', text: 'Latest run' },
      { value: 'all', text: `All runs (${runs.length})` },
      ...runs
        .slice()
        .reverse()
        .map((r) => ({
          value: r.runId,
          text: `Run ${seqOf.get(r.runId)} · ${r.agent ? AGENT_LABEL[r.agent] : 'No specialist'} · ${time(r.at)}`
        }))
    ];
    picker.value = selected;
    picker.dataBind();
    syncing = false;
    const intact = await audit.verifyHashChainIntegrity(TENANT);
    const perAgent = new Map<AgentId, { runs: number; input: number; output: number }>();
    for (const r of view) {
      if (!r.agent || r.inputTokens === undefined) continue;
      const a = perAgent.get(r.agent) ?? { runs: 0, input: 0, output: 0 };
      a.runs++;
      a.input += r.inputTokens;
      a.output += r.outputTokens ?? 0;
      perAgent.set(r.agent, a);
    }
    const totalCost =
      view.reduce((sum, r) => sum + (r.costUsd ?? 0), 0) +
      (!all ? 0 : spans.spans.reduce((sum, s) => sum + Number(s.attributes['banking.router.cost_usd'] ?? 0), 0));
    const runRows = view
      .slice()
      .reverse()
      .map((r) => {
        const head = line(
          h('strong', '', r.agent ? AGENT_LABEL[r.agent] : 'No specialist'),
          h('span', 'bk-diag__muted', time(r.at)),
          h('span', 'bk-diag__end', seconds(r.durationMs))
        );
        const facts = h('div', 'bk-diag__chips');
        facts.append(
          chip(r.inputTokens === undefined ? 'no token counts' : `${r.inputTokens} in · ${r.outputTokens ?? 0} out`)
        );
        facts.append(chip(r.costUsd === null || r.costUsd === undefined ? 'no price' : usd(r.costUsd)));
        facts.append(chip(r.status, ['ok', 'completed', 'complete', 'success'].includes(r.status) ? '' : 'is-warn'));
        if (r.usedApproval) facts.append(chip('approval'));
        r.guardrailFindings.forEach((f) => facts.append(chip(f, 'is-warn')));
        const box = h('div');
        box.append(head);
        if (r.toolNames.length) box.append(h('div', 'bk-diag__muted', r.toolNames.join(', ')));
        box.append(facts);
        return box;
      });
    const averages = [...perAgent].map(([agent, a]) =>
      line(
        h('strong', '', AGENT_LABEL[agent]),
        h('span', 'bk-diag__muted', `${a.runs} run${a.runs === 1 ? '' : 's'}`),
        h('span', 'bk-diag__end', `${Math.round(a.input / a.runs)} in · ${Math.round(a.output / a.runs)} out`)
      )
    );
    const auditRows = records
      .slice(-20)
      .reverse()
      .map((r) =>
        line(
          h('span', 'bk-diag__muted', time(r.timestampUtc)),
          h('strong', '', r.eventType),
          h(
            'span',
            'bk-diag__end bk-diag__muted',
            [
              r.toolName,
              r.isApproved === undefined ? '' : r.isApproved ? 'approved' : 'denied',
              `run ${r.runId.slice(-8)}`
            ]
              .filter(Boolean)
              .join(' · ')
          )
        )
      );
    // Folded by default; the open state survives the rebuild that follows each run.
    const fold = (id: string, title: string, body: HTMLElement | HTMLElement[]): HTMLElement => {
      const d = h('details', 'bk-diag__fold', null, open.has(id) ? { open: '' } : {});
      d.addEventListener('toggle', () => {
        if (d.open) open.add(id);
        else open.delete(id);
      });
      d.append(h('summary', '', title), ...(Array.isArray(body) ? body : [body]));
      return d;
    };
    // Cost: every model call priced by its own model id; "n/a" when none of the models has a price.
    const priced =
      view.some((r) => r.costUsd !== null) ||
      (all && spans.spans.some((x) => x.attributes['banking.router.cost_usd'] !== undefined));
    const toolCalls = view.flatMap((r) => r.toolCalls.map((t) => ({ ...t, run: r })));
    const approvals = toolCalls.filter((t) => t.approval).length;
    const summary = h('div', 'bk-diag__stats');
    summary.append(
      stat('runs', String(everyRun.length)),
      stat('estimated cost', usd(priced ? totalCost : null)),
      stat('audit chain', intact ? 'intact' : 'BROKEN')
    );

    const originRows = [
      line(h('strong', '', `${toolCalls.length} model tool calls`), h('span', 'bk-diag__muted', ORIGIN.model)),
      line(h('strong', '', `${approvals} approval pauses`), h('span', 'bk-diag__muted', ORIGIN.approval)),
      line(
        h('strong', '', `${moments.filter((m) => inView(m) && m.tag === 'guard').length} guardrail checks`),
        h('span', 'bk-diag__muted', ORIGIN.guardrails)
      ),
      line(
        h('strong', '', `${moments.filter((m) => inView(m) && m.tag === 'routerModel').length} router model calls`),
        h('span', 'bk-diag__muted', ORIGIN.routerModel)
      ),
      line(
        h('strong', '', `${moments.filter((m) => inView(m) && m.tag === 'routerFast').length} fast-path replies`),
        h('span', 'bk-diag__muted', ORIGIN.routerFast)
      )
    ];
    const toolRows = toolCalls
      .slice(-20)
      .reverse()
      .map((t) => {
        const facts = h('div', 'bk-diag__chips');
        facts.append(
          chip(t.state, t.state === 'ok' || t.state === 'completed' ? '' : 'is-warn'),
          chip('model-requested')
        );
        if (t.approval) facts.append(chip(`SDK governance: ${t.approval}`, t.approval === 'denied' ? 'is-warn' : ''));
        const box = h('div');
        box.append(
          line(
            h('strong', '', t.name),
            h('span', 'bk-diag__muted', t.run.agent ? AGENT_LABEL[t.run.agent] : ''),
            h('span', 'bk-diag__end', seconds(t.durationMs ?? 0))
          ),
          facts
        );
        return box;
      });
    const momentRows = (layer: Moment['layer']): HTMLElement[] =>
      moments
        .filter((m) => m.layer === layer && inView(m))
        .slice(-15)
        .reverse()
        .map((m) =>
          line(
            h('span', 'bk-diag__muted', time(m.at)),
            h('strong', '', m.title),
            h('span', 'bk-diag__end bk-diag__muted', m.detail)
          )
        );
    const coreRows = view
      .slice()
      .reverse()
      .map((r) => {
        const calls = r.modelCalls
          .map((c) => `${c.modelId ?? 'model'} ${seconds(c.durationMs ?? 0)} ${n(c.inputTokens)}/${n(c.outputTokens)}`)
          .join(' · ');
        const box = h('div');
        box.append(
          line(
            h('strong', '', r.agent ? AGENT_LABEL[r.agent] : 'No specialist'),
            h('span', 'bk-diag__muted', `run ${r.runId.slice(-8)}`),
            h('span', 'bk-diag__end', seconds(r.durationMs))
          ),
          h('div', 'bk-diag__muted', calls || 'no model calls')
        );
        return box;
      });
    const contractRows = view
      .slice()
      .reverse()
      .map((r) => {
        const c = r.contract;
        const kinds = Object.entries(c.spanKinds)
          .map(([k, v]) => `${v} ${k}`)
          .join(', ');
        const facts = h('div', 'bk-diag__chips');
        [
          `schema v${c.schemaVersion}`,
          c.runnerKind && c.runnerKind !== c.runnerId ? c.runnerKind : '',
          c.scope ?? 'no scope',
          c.maskedCount ? `${c.maskedCount} masked` : '',
          c.failureReason ?? ''
        ]
          .filter(Boolean)
          .forEach((f) => facts.append(chip(f, f === c.failureReason ? 'is-warn' : '')));
        const box = h('div');
        box.append(line(h('strong', '', c.runnerId), h('span', 'bk-diag__muted', kinds)), facts);
        return box;
      });
    const allCalls = view.flatMap((r) => r.modelCalls);
    const costRows = [...new Set(allCalls.map((c) => c.modelId ?? 'unknown'))].map((id) => {
      const calls = allCalls.filter((c) => (c.modelId ?? 'unknown') === id);
      const inTok = calls.reduce((x, c) => x + (c.inputTokens ?? 0), 0);
      const outTok = calls.reduce((x, c) => x + (c.outputTokens ?? 0), 0);
      return line(
        h('strong', '', id),
        h(
          'span',
          'bk-diag__muted',
          `${calls.length} call${calls.length === 1 ? '' : 's'} · ${inTok} in · ${outTok} out`
        )
      );
    });
    panel.replaceChildren(
      pickerHost,
      summary,
      section(
        'Where each call comes from',
        originRows,
        '',
        'The model decides which tool to call. The SDK runner executes it. Sample code only wraps the run (guardrails, router) and supplies the tool handlers. AI Assist View renders the cards and answers.'
      ),
      fold('tools', `Tool calls · ${toolCalls.length}`, section('', toolRows, 'No tool calls yet.')),
      fold('governance', `Governance · ${records.length} audit records`, [
        section(
          'Decisions',
          momentRows('Governance'),
          'No review or refusal yet.',
          'ai-governance: guardrails, tool authorization, the audit chain.'
        ),
        section('Audit trail', auditRows, 'No audit records yet.')
      ]),
      fold('orchestration', 'Orchestration', [
        section(
          'Router and flow',
          momentRows('Orchestration'),
          'No routed requests yet.',
          'Sample orchestrator on top of ai-core runners: guardrails, router, then agents.'
        )
      ]),
      fold('core', 'Core · runs and model calls', [
        section(
          all ? 'Runs' : 'Run',
          coreRows,
          'No runs yet.',
          'ai-core runner: each model call with its time and tokens.'
        ),
        section('Average tokens per agent', averages, 'No token counts yet.')
      ]),
      fold(
        'contracts',
        'Contracts · RunRecord',
        section('', contractRows, 'No runs yet.', 'ai-contract RunRecord facts for each run. No message text.')
      ),
      fold('diagnostics', 'Diagnostics · cost and runs', [
        section(
          'Estimated cost by model',
          costRows,
          'No model calls yet.',
          priced
            ? 'ModelPricingTable prices each call with sample prices (USD per million tokens).'
            : 'n/a: none of the models used has a sample price. Add one to PRICES in ai/diagnostics.ts.'
        ),
        section(all ? 'Runs' : 'Run', runRows, 'No runs yet.')
      ])
    );
  }

  void render();

  return {
    element: panel,
    /** Router, guardrail and review moments from the assistant's event stream. Metadata only. */
    event(e: AssistantEvent): void {
      const add = (layer: Moment['layer'], title: string, detail = '', tag?: Moment['tag']): void => {
        moments.push({ at: new Date(), turn, layer, title, detail, tag });
        if (moments.length > 400) moments.shift();
      };
      switch (e.kind) {
        case 'routed':
          turn++;
          add(
            'Governance',
            'Input guardrails',
            `${e.guardMs} ms${e.findings.length ? ` · ${e.findings.join(', ')}` : ' · no findings'}`,
            'guard'
          );
          add(
            'Orchestration',
            e.decision.intents.length
              ? e.decision.intents.map((a) => AGENT_LABEL[a]).join(' + ')
              : `reply ${e.decision.reply}`,
            `${e.source === 'fast' ? 'fast path' : 'router model'} · ${e.ms} ms${e.inputTokens !== undefined ? ` · ${e.inputTokens} in · ${e.outputTokens ?? 0} out` : ''}`,
            e.source === 'fast' ? 'routerFast' : 'routerModel'
          );
          break;
        case 'refusal':
          turn++;
          add('Governance', 'Refused', String((e.notice as { reason?: string }).reason ?? ''));
          break;
        case 'reviewOpened':
          add('Governance', 'Approval card opened', e.review.toolName);
          break;
        case 'reviewClosed':
          add('Governance', `Card ${e.outcome}`);
          break;
        case 'precheckDenied':
          add('Governance', 'Bank rule blocked it', e.toolName);
          break;
        default:
          return;
      }
      void render();
    },
    add(insights: RunInsights): void {
      runs.push(insights);
      turnOf.set(insights.runId, turn);
      seqOf.set(insights.runId, ++seq);
      if (runs.length > MAX_RUNS) runs.shift();
      void render();
    },
    clear(): void {
      runs.length = 0;
      moments.length = 0;
      turn = 0;
      seq = 0;
      selected = 'latest';
      turnOf.clear();
      seqOf.clear();
      void render();
    },
    destroy(): void {
      picker.destroy();
      panel.remove();
    }
  };
}
