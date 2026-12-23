import { estimateCostUsd } from '../../sdk/cost';
import { h } from '../ai-workflow/ui/dom';
import type { EvalOptions } from './obs-eval';
import { buildTests, metricTiles } from './obs-eval';
import type { ObsRun } from './obs-run';
import type { Category, TraceStage, Zoom } from './obs-trace';
import { CATEGORIES, LAYERS, buildStages, countByCategory, filterStages, opensEverything } from './obs-trace';

/** Text for a value the SDK may not report. Never a made-up number. */
export const usd = (v: number | null | undefined): string =>
  v === null || v === undefined ? 'n/a' : `$${v.toFixed(4)}`;
export const secs = (ms: number | undefined): string =>
  ms === undefined ? 'Not reported' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} seconds`;
const time = (d: Date): string =>
  d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const tokensOf = (r: ObsRun): number | undefined =>
  r.inputTokens === undefined && r.outputTokens === undefined
    ? undefined
    : (r.inputTokens ?? 0) + (r.outputTokens ?? 0);
const STATUS_ICON: Record<TraceStage['status'], string> = {
  Passed: '\u2713',
  Warning: '\u26a0',
  Failed: '\u2715',
  Skipped: '\u2013'
};

/** A titled card. */
export function card(
  title: string,
  className = '',
  hint?: string
): { root: HTMLElement; head: HTMLElement; body: HTMLElement } {
  const root = h('section', `obs-card ${className}`.trim(), null, { 'aria-label': title });
  const head = h('div', 'obs-card__head');
  head.append(h('h2', 'obs-card__title', title));
  if (hint) head.append(h('p', 'obs-card__hint', hint));
  const body = h('div', 'obs-card__body');
  root.append(head, body);
  return { root, head, body };
}

let accordionCount = 0;

/** A collapsed-by-default section: a button with `aria-expanded` that shows or hides its panel. Content stays in the DOM. */
export function accordion(title: string, content: HTMLElement, open = false): HTMLElement {
  const id = `obs-acc-${++accordionCount}`;
  const root = h('section', 'obs-acc');
  const heading = h('h2', 'obs-acc__heading');
  const btn = h('button', 'obs-acc__btn', title, {
    type: 'button',
    'aria-expanded': String(open),
    'aria-controls': id
  });
  const panel = h('div', 'obs-acc__panel', null, { id, role: 'region', 'aria-label': title });
  panel.hidden = !open;
  panel.append(content);
  btn.addEventListener('click', () => {
    const next = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(next));
    panel.hidden = !next;
  });
  heading.append(btn);
  root.append(heading, panel);
  return root;
}

/** Opens or closes an accordion made by `accordion()`, keeping `aria-expanded` and the panel in step. */
export function setAccordionOpen(root: HTMLElement, open: boolean): void {
  const btn = root.querySelector<HTMLButtonElement>('.obs-acc__btn');
  const panel = root.querySelector<HTMLElement>('.obs-acc__panel');
  if (!btn || !panel) return;
  btn.setAttribute('aria-expanded', String(open));
  panel.hidden = !open;
}

const tile = (label: string, value: string, tone = 'neutral', sub = ''): HTMLElement => {
  const t = h('div', `obs-tile is-${tone}`);
  t.append(h('span', 'obs-tile__label', label), h('strong', 'obs-tile__value', value));
  if (sub) t.append(h('span', 'obs-tile__sub', sub));
  return t;
};

/** Token, cost and timing tiles under the response, plus the ids. */
export function renderRunMetrics(run: ObsRun | undefined): HTMLElement {
  const root = h('div', 'obs-metrics');
  if (!run?.record) {
    root.append(
      h(
        'p',
        'obs-empty',
        run ? 'No run record: the run did not finish.' : 'Run a request to see its tokens, cost and timing.'
      )
    );
    return root;
  }
  const total = tokensOf(run);
  const grid = h('div', 'obs-tiles');
  grid.append(
    tile('Prompt tokens', run.inputTokens === undefined ? 'Not reported' : String(run.inputTokens), 'neutral'),
    tile('Completion tokens', run.outputTokens === undefined ? 'Not reported' : String(run.outputTokens), 'neutral'),
    tile('Total tokens', total === undefined ? 'Not reported' : String(total), 'neutral'),
    tile('Estimated cost', usd(run.costUsd), 'neutral', run.costUsd === null ? 'No sample price' : undefined),
    tile('Elapsed', secs(run.durationMs)),
    tile('First token', run.ttftMs === undefined ? 'Not reported' : secs(run.ttftMs))
  );
  const ids = h('dl', 'obs-ids');
  const model = run.diag;
  for (const [k, v] of [
    ['Trace id', run.traceId],
    ['Run id', run.record.id],
    ['Provider', model?.provider ?? 'Not reported'],
    ['Model', model?.modelId ?? 'Not reported']
  ])
    ids.append(h('dt', '', k), h('dd', '', v));
  root.append(grid, ids);
  return root;
}

/** The Evaluation outcome card body: status, metric tiles, summary, test table. */
export function renderEvaluation(
  run: ObsRun | undefined,
  options: EvalOptions,
  phase: 'idle' | 'evaluating',
  actions: { rerun(): void }
): HTMLElement {
  const root = h('div', 'obs-eval');
  if (!run) {
    root.append(
      h(
        'p',
        'obs-empty',
        'Run a request to evaluate it. Evaluation tests then run against the answer and the run record.'
      )
    );
    return root;
  }
  if (phase === 'evaluating' || run.status === 'running') {
    root.append(h('p', 'obs-empty', 'Evaluating\u2026'));
    return root;
  }
  if (!run.eval) {
    root.append(
      h(
        'p',
        'obs-empty',
        run.status === 'completed'
          ? 'Evaluation has not run.'
          : `Not run: the run ${run.status === 'stopped' ? 'was stopped' : 'failed'}.`
      )
    );
    return root;
  }
  const report = run.eval;
  const head = h('div', 'obs-eval__head');
  head.append(
    h('span', `obs-status is-${report.status}`, `${report.status === 'passed' ? '\u2713 Passed' : '\u2715 Failed'}`),
    h('span', 'obs-eval__score', `Score ${report.overall.toFixed(2)} \u00b7 pass at ${report.threshold.toFixed(2)}`)
  );
  const rerun = h('button', 'e-btn e-outline e-small obs-eval__rerun', 'Re-run evaluation', { type: 'button' });
  rerun.addEventListener('click', actions.rerun);
  head.append(rerun);
  if (run.rerunNote) head.append(h('span', 'obs-eval__score', run.rerunNote, { role: 'note' }));
  const tiles = h('div', 'obs-tiles');
  for (const t of metricTiles(report, { tokens: tokensOf(run), costUsd: run.costUsd }, buildTests(run.case, options)))
    tiles.append(tile(t.label, t.value, t.tone));
  const table = h('table', 'obs-table');
  table.append(h('caption', 'obs-sr', 'Evaluation tests: expected and actual value, result and score'));
  const thead = h('thead');
  const hr = h('tr');
  for (const c of ['Test', 'Source', 'Expected', 'Actual', 'Result', 'Score'])
    hr.append(h('th', '', c, { scope: 'col' }));
  thead.append(hr);
  const tbody = h('tbody');
  for (const r of report.results) {
    const tr = h('tr', r.passed ? '' : 'is-failed');
    const test = h('th', '', r.label + (r.critical ? ' (critical)' : ''), { scope: 'row' });
    const result = h('td', `obs-result is-${r.passed ? 'pass' : 'fail'}`, r.passed ? '\u2713 Pass' : '\u2715 Fail');
    const actual = h('td', '', r.actual);
    if (r.reason) actual.append(h('div', 'obs-reason', r.reason));
    tr.append(
      test,
      h('td', '', r.source === 'sdk' ? `SDK: ${r.scorerId}` : 'Sample check'),
      h('td', '', r.expected),
      actual,
      result,
      h('td', '', r.score.toFixed(2))
    );
    tbody.append(tr);
  }
  table.append(thead, tbody);
  const wrap = h('div', 'obs-table-wrap');
  wrap.append(table);
  root.append(head, tiles, h('p', 'obs-eval__summary', report.summary), wrap);
  return root;
}

export interface TraceState {
  zoom: Zoom;
  category: Category | 'all';
  query: string;
  open: Set<number>;
}
export const newTraceState = (): TraceState => ({ zoom: 'detailed', category: 'all', query: '', open: new Set() });

/** The Execution tracing panel. The toolbar is built once so typing in the search box keeps its focus; only the list is rebuilt. */
export function createTracePanel(state: TraceState = newTraceState()) {
  const { root, body } = card(
    'Execution tracing',
    'obs-trace',
    'Every stage of the request, from AI Assist View through the AI SDK to the provider.'
  );
  const headline = h('div', 'obs-trace__summary');
  const legend = h('ul', 'obs-legend', null, { 'aria-label': 'Layers' });
  for (const [id, label] of Object.entries(LAYERS)) {
    const li = h('li', `obs-legend__item is-${id}`);
    li.append(h('span', 'obs-dot', null, { 'aria-hidden': 'true' }), h('span', '', label));
    legend.append(li);
  }
  const bar = h('div', 'obs-trace__bar');
  const search = h('input', 'obs-search', null, {
    type: 'search',
    placeholder: 'Search stages, APIs, models',
    'aria-label': 'Search trace stages'
  });
  const zoomGroup = h('div', 'obs-seg', null, { role: 'group', 'aria-label': 'Zoom' });
  const zoomButtons = (['simple', 'detailed', 'full'] as Zoom[]).map((z) => {
    const b = h('button', 'obs-seg__btn', z === 'simple' ? 'Simple' : z === 'detailed' ? 'Detailed' : 'Full debug', {
      type: 'button'
    });
    b.addEventListener('click', () => {
      state.zoom = z;
      if (opensEverything(z)) all.forEach((s) => state.open.add(s.id));
      paint();
    });
    zoomGroup.append(b);
    return [z, b] as const;
  });
  bar.append(search, zoomGroup);
  const filters = h('div', 'obs-filters', null, { role: 'group', 'aria-label': 'Filter by category' });
  const list = h('ol', 'obs-stages');
  const empty = h('p', 'obs-empty', 'No trace spans match.');
  body.append(headline, legend, bar, filters, list, empty);

  let run: ObsRun | undefined;
  let all: TraceStage[] = [];
  let latest: TraceStage[] = [];

  function paint(): void {
    for (const [z, b] of zoomButtons) b.setAttribute('aria-pressed', String(state.zoom === z));
    const counts = countByCategory(all, state.zoom);
    filters.replaceChildren(
      ...CATEGORIES.map((c) => {
        const b = h('button', `obs-filter is-${c.id}`, `${c.label} ${counts[c.id]}`, {
          type: 'button',
          'aria-pressed': String(state.category === c.id)
        });
        b.addEventListener('click', () => {
          state.category = c.id;
          paint();
        });
        return b;
      })
    );
    latest = filterStages(all, state, state.zoom);
    list.replaceChildren(
      ...latest.map((s) =>
        stageRow(s, state.open.has(s.id), () => {
          if (state.open.has(s.id)) state.open.delete(s.id);
          else state.open.add(s.id);
          paint();
        })
      )
    );
    empty.hidden = latest.length > 0;
    list.hidden = latest.length === 0;
    empty.textContent = all.length ? 'No trace spans match.' : 'Run a request to see its stages.';
    if (!all.length) empty.hidden = false;
  }
  search.addEventListener('input', () => {
    state.query = search.value;
    paint();
  });

  return {
    element: root,
    state,
    /** Shows a run (or the empty state). */
    show(next: ObsRun | undefined): void {
      if (run?.id !== next?.id) state.open.clear();
      run = next;
      all = next ? buildStages(next, next.eval) : [];
      headline.replaceChildren();
      if (next) {
        const route = `AI Assist View \u2192 AI SDK \u2192 ${next.diag?.provider ?? 'provider'}${next.diag?.modelId ? ` \u00b7 ${next.diag.modelId}` : ''}`;
        const stats = h('dl', 'obs-ids');
        for (const [k, v] of [
          ['Trace id', next.traceId || 'Pending'],
          ['Root span', next.record ? `run-${next.record.id}` : 'Pending'],
          ['Stages', String(all.length)],
          ['Status', next.status[0].toUpperCase() + next.status.slice(1)],
          ['Duration', secs(next.durationMs)]
        ])
          stats.append(h('dt', '', k), h('dd', '', v));
        headline.append(h('p', 'obs-trace__route', route), stats);
      }
      if (opensEverything(state.zoom)) all.forEach((s) => state.open.add(s.id));
      paint();
    }
  };
}

function stageRow(s: TraceStage, open: boolean, toggle: () => void): HTMLElement {
  const li = h('li', `obs-stage is-${s.layer} is-${s.status.toLowerCase()}`);
  const row = h('button', 'obs-stage__row', null, { type: 'button', 'aria-expanded': String(open) });
  row.append(
    h('span', 'obs-stage__n', String(s.id)),
    h('span', `obs-stage__layer is-${s.layer}`, LAYERS[s.layer]),
    h('span', 'obs-stage__name', s.name),
    h('code', 'obs-stage__api', s.api),
    h('span', `obs-stage__status is-${s.status.toLowerCase()}`, `${STATUS_ICON[s.status]} ${s.status}`),
    h('span', 'obs-stage__ms', s.durationMs === undefined ? '' : secs(s.durationMs))
  );
  row.addEventListener('click', toggle);
  li.append(row);
  if (open) {
    const dl = h('dl', 'obs-stage__details');
    const extra: [string, string][] = [];
    if (s.tokens !== undefined) extra.push(['Tokens', String(s.tokens)]);
    if (s.costUsd !== undefined) extra.push(['Estimated cost', usd(s.costUsd)]);
    for (const [k, v] of [...Object.entries(s.details), ...extra]) dl.append(h('dt', '', k), h('dd', '', v));
    li.append(dl);
  }
  return li;
}

interface ModelRow {
  model: string;
  calls: number;
  input: number;
  output: number;
  usd: number | null;
}

/** Calls, tokens and USD per model across the runs, from each run's model spans. */
export function costByModel(runs: readonly ObsRun[]): ModelRow[] {
  const rows = new Map<string, ModelRow>();
  for (const r of runs) {
    for (const s of r.record?.spans.filter(
      (x) => x.kind === 'model' && x.attributes?.['sf.ai.purpose'] !== 'follow_up_suggestions'
    ) ?? []) {
      const name = s.modelId ?? r.diag?.modelId ?? 'unknown';
      const row = rows.get(name) ?? { model: name, calls: 0, input: 0, output: 0, usd: null };
      row.calls += 1;
      row.input += s.tokenCounts?.input ?? 0;
      row.output += s.tokenCounts?.output ?? 0;
      const cost = estimateCostUsd(name, s.tokenCounts?.input, s.tokenCounts?.output);
      if (cost !== null) row.usd = (row.usd ?? 0) + cost;
      rows.set(name, row);
    }
  }
  return [...rows.values()];
}

const chip = (text: string, tone = ''): HTMLElement => h('span', `bk-diag__chip ${tone}`.trim(), text);
const stat = (label: string, value: string): HTMLElement => {
  const e = h('div', 'bk-diag__stat');
  e.append(h('strong', '', value), h('span', '', label));
  return e;
};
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

/** What ran in one run, as audit-like rows: item, layer, result. */
export function auditRows(run: ObsRun): { what: string; layer: string; result: string }[] {
  const rows: { what: string; layer: string; result: string }[] = [];
  for (const t of run.diag?.spans.filter((s) => s.kind === 'tool') ?? [])
    rows.push({
      what: `Tool ${t.toolName ?? 'unknown'}`,
      layer: 'AI SDK runner (sample handler)',
      result: t.state === 'ok' ? 'Completed' : t.state
    });
  for (const f of run.record?.guardrailFindings ?? [])
    rows.push({ what: `Guardrail ${f.ruleId}`, layer: 'AI SDK governance', result: f.actionTaken });
  if (run.diag?.fallbackReason)
    rows.push({ what: 'Fallback', layer: 'AI SDK router', result: run.diag.fallbackReason });
  if (run.eval)
    rows.push({
      what: 'Evaluation suite',
      layer: 'AI SDK scorers and sample checks',
      result: `${run.eval.status} (${run.eval.overall.toFixed(2)})`
    });
  return rows;
}

/** Diagnostics: summary stats, estimated cost by model, the run list (selecting one drives the other panels) and an audit summary. */
export function createDiagnosticsSection(onSelect: (id: string) => void) {
  const { root, body } = card('Diagnostics', 'obs-diag');
  const panel = h('div', 'bk-diag__panel');
  body.append(panel);
  return {
    element: root,
    render(runs: readonly ObsRun[], selectedId: string | undefined): void {
      panel.replaceChildren();
      if (!runs.length) {
        panel.append(h('p', 'obs-empty', 'Diagnostics appear after the first run.'));
        return;
      }
      const done = runs.filter((r) => r.record);
      const evaluated = runs.filter((r) => r.eval);
      const cost = done.reduce((n, r) => n + (r.costUsd ?? 0), 0);
      const tokens = done.reduce((n, r) => n + (tokensOf(r) ?? 0), 0);
      const durations = done.map((r) => r.durationMs).filter((d): d is number => d !== undefined);
      const stats = h('div', 'bk-diag__stats');
      stats.append(
        stat('Runs', String(runs.length)),
        stat('Estimated cost', usd(done.some((r) => r.costUsd !== null) ? cost : null)),
        stat('Total tokens', String(tokens)),
        stat(
          'Average duration',
          durations.length ? secs(durations.reduce((a, b) => a + b, 0) / durations.length) : 'Not reported'
        ),
        stat(
          'Evaluation pass rate',
          evaluated.length
            ? `${Math.round((evaluated.filter((r) => r.eval?.status === 'passed').length / evaluated.length) * 100)}%`
            : 'n/a'
        ),
        stat('Last trace id', runs[0].traceId || 'Pending')
      );
      const models = costByModel(runs).map((m) =>
        line(
          h('strong', '', m.model),
          h('span', 'bk-diag__muted', `${m.calls} call${m.calls === 1 ? '' : 's'}`),
          h('span', 'bk-diag__end', `${m.input} in \u00b7 ${m.output} out \u00b7 ${usd(m.usd)}`)
        )
      );
      const runRows = runs.map((r) => {
        const pick = h('button', `obs-run${r.id === selectedId ? ' is-selected' : ''}`, null, {
          type: 'button',
          'aria-pressed': String(r.id === selectedId)
        });
        pick.append(
          line(
            h('strong', '', r.id),
            h('span', 'bk-diag__muted', time(r.at)),
            h('span', 'bk-diag__end', secs(r.durationMs))
          )
        );
        const chips = h('div', 'bk-diag__chips');
        const total = tokensOf(r);
        chips.append(
          chip(total === undefined ? 'no token counts' : `${r.inputTokens} in \u00b7 ${r.outputTokens} out`),
          chip(r.costUsd === null ? 'no price' : usd(r.costUsd)),
          chip(r.status, r.status === 'completed' ? '' : 'is-warn')
        );
        if (r.diag?.toolCalls) chips.append(chip('tool'));
        if (r.diag?.fallbackReason) chips.append(chip('fallback', 'is-warn'));
        if (r.eval) chips.append(chip(`evaluation ${r.eval.status}`, r.eval.status === 'passed' ? '' : 'is-warn'));
        pick.append(chips);
        pick.addEventListener('click', () => onSelect(r.id));
        return pick;
      });
      const sel = runs.find((r) => r.id === selectedId) ?? runs[0];
      const audit = auditRows(sel).map((a) =>
        line(h('strong', '', a.what), h('span', 'bk-diag__muted', a.layer), h('span', 'bk-diag__end', a.result))
      );
      panel.append(
        stats,
        section(
          'Estimated cost by model',
          models,
          'No model calls yet.',
          'Prices are sample prices (USD per million tokens), not your contract.'
        ),
        section(
          'Cost and runs',
          runRows,
          'No runs yet.',
          `Last ${runs.length} run${runs.length === 1 ? '' : 's'}, kept in memory only. Select one to see its trace and evaluation.`
        ),
        section(
          `Audit summary \u00b7 ${sel.id}`,
          audit,
          'This run had no tool call, guardrail finding or fallback.',
          'The model asked, the SDK runner ran it, the sample handler did the work.'
        )
      );
    }
  };
}
