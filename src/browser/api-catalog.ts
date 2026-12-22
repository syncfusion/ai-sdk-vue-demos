/**
 * AI SDK APIs a sample may use, with their user-guide pages.
 *
 * A sample's API tab lists the entries whose `match` is found in that sample's own source, so the list follows the
 * code instead of being kept by hand. Classes and functions have their own reference page; methods link to their
 * class page; types link to the package's type list (the reference has no per-type pages).
 */
// The published guide has no per-symbol reference pages for the TypeScript SDK yet, so every entry opens the user guide.
const GUIDE = 'https://help.syncfusion.com/ai-sdk/typescript/overview';
const page = (_pkg: string, _symbol: string): string => GUIDE;
const types = (_pkg: string): string => GUIDE;

export interface ApiEntry {
  name: string;
  type: string;
  description: string;
  url: string;
  match: RegExp;
}

export const API_CATALOG: readonly ApiEntry[] = [
  {
    name: 'SfRunner',
    type: 'Class',
    url: page('ai-core', 'SfRunner'),
    match: /new SfRunner\(/,
    description: 'Runs one agent turn: calls the model, runs tools, pauses for approval and records every step.'
  },
  {
    name: 'createDelegateProvider',
    type: 'Function',
    url: page('ai-core', 'createDelegateProvider'),
    match: /\bcreateDelegateProvider\(/,
    description: 'Wraps your own complete and stream functions as a provider, for a proxy, a mock or a model the SDK has no class for.'
  },
  {
    name: 'AIProvider',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bAIProvider\b/,
    description: 'What a runner calls: a name, a model id, complete and an optional streamTurn. Pass it as provider, or several as providers.'
  },
  {
    name: 'runStreaming',
    type: 'Method (SfRunner)',
    url: page('ai-core', 'SfRunner'),
    match: /\.runStreaming\(/,
    description: 'Starts a run and yields RunUpdate events (text.delta, tool.call, approval.requested, run.completed).'
  },
  {
    name: 'runStructuredStreaming',
    type: 'Method (SfRunner)',
    url: page('ai-core', 'SfRunner'),
    match: /\.runStructuredStreaming[<(]/,
    description:
      'Streams a typed answer: partial snapshots while the JSON arrives, then one validated complete or failed update.'
  },
  {
    name: 'StructuredUpdate',
    type: 'Type',
    url: types('ai-core'),
    match: /\bStructuredUpdate\b/,
    description: 'One update of a structured run: partial, element, complete (validated) or failed (violations).'
  },
  {
    name: 'run',
    type: 'Method (SfRunner)',
    url: page('ai-core', 'SfRunner'),
    match: /[rR]unner\.run\(/,
    description: 'Starts a run and yields the RunRecord, without streaming text.'
  },
  {
    name: 'resumeStreaming',
    type: 'Method (SfRunner)',
    url: page('ai-core', 'SfRunner'),
    match: /\.resumeStreaming\(/,
    description: 'Continues a paused run once a person approves or denies the waiting tool call.'
  },
  {
    name: 'tool',
    type: 'Function',
    url: page('ai-contract', 'tool'),
    match: /\btool\(\{/,
    description: 'Declares a tool: name, description, JSON input schema, approval and reversibility, plus its handler.'
  },
  {
    name: 'RouteInProcessEngine',
    type: 'Class',
    url: page('ai-core', 'RouteInProcessEngine'),
    match: /new RouteInProcessEngine\(/,
    description: 'Picks a provider for each call and fails over to the next one in the chain.'
  },
  {
    name: 'RunTelemetry',
    type: 'Class',
    url: page('ai-core', 'RunTelemetry'),
    match: /\bRunTelemetry\b/,
    description: 'OpenTelemetry-style spans and metrics for each run, with content recording off by default.'
  },
  {
    name: 'ModelPricingTable',
    type: 'Class',
    url: page('ai-diagnostics', 'ModelPricingTable'),
    match: /new ModelPricingTable\(/,
    description: 'USD price per million input and output tokens for one model.'
  },
  {
    name: 'RunScore',
    type: 'Interface',
    url: types('ai-diagnostics'),
    match: /\bRunScore\b/,
    description: 'What an evaluation scorer returns: scorerId, passed, score (0 to 1) and a reason.'
  },
  {
    name: 'RunStatusSpanScorer',
    type: 'Class',
    url: page('ai-diagnostics', 'RunStatusSpanScorer'),
    match: /new RunStatusSpanScorer\(/,
    description: 'Passes a run that completed with valid spans and no span in error.'
  },
  {
    name: 'GroundednessScorer',
    type: 'Class',
    url: page('ai-diagnostics', 'GroundednessScorer'),
    match: /new GroundednessScorer\(/,
    description: 'Checks that citation markers in the answer resolve to real citations.'
  },
  {
    name: 'PiiLeakAbsenceScorer',
    type: 'Class',
    url: page('ai-diagnostics', 'PiiLeakAbsenceScorer'),
    match: /new PiiLeakAbsenceScorer\(/,
    description: 'Fails a run whose messages hold an email, card, SSN, key or other private data.'
  },
  {
    name: 'ToolCallEquivalenceScorer',
    type: 'Class',
    url: page('ai-diagnostics', 'ToolCallEquivalenceScorer'),
    match: /new ToolCallEquivalenceScorer\(/,
    description: 'Compares the tool calls of a run with the calls of an expected run.'
  },
  {
    name: 'SfGuardrails',
    type: 'Class',
    url: page('ai-governance', 'SfGuardrails'),
    match: /new SfGuardrails\(/,
    description: 'Input and output guardrails: PII masking, injection shield and custom classifiers.'
  },
  {
    name: 'ToolAuthorizationEnforcer',
    type: 'Class',
    url: page('ai-governance', 'ToolAuthorizationEnforcer'),
    match: /new ToolAuthorizationEnforcer\(/,
    description: 'Per-tool policies: required roles, an argument validator and a Rego rule that can require approval.'
  },
  {
    name: 'ComplianceAuditInMemorySink',
    type: 'Class',
    url: page('ai-governance', 'ComplianceAuditInMemorySink'),
    match: /new ComplianceAuditInMemorySink\(/,
    description: 'Keeps the audit trail of tool decisions and approvals in memory.'
  },
  {
    name: 'AIError',
    type: 'Class',
    url: page('ai-contract', 'AIError'),
    match: /\bAIError\b/,
    description: 'SDK error with a stable code and a link to its documentation page.'
  },
  {
    name: 'outputSchema',
    type: 'Option (RunnerOptions)',
    url: types('ai-core'),
    match: /\boutputSchema\s*:/,
    description: 'JSON Schema the final answer must match; the runner validates it and asks the model to repair once.'
  },
  {
    name: 'telemetry',
    type: 'Option (RunnerOptions)',
    url: page('ai-core', 'RunTelemetry'),
    match: /\btelemetry\s*:\s*\{/,
    description: 'Tracer, meter and feature name for run spans; recordContent off keeps prompts and tool data out.'
  },
  {
    name: 'RunnerOptions',
    type: 'Interface',
    url: types('ai-core'),
    match: /\bRunnerOptions\b/,
    description:
      'Everything a runner is built from: model, tools, identity, authorization, guardrails, audit sink, limits.'
  },
  {
    name: 'RunUpdate',
    type: 'Interface',
    url: types('ai-core'),
    match: /\bRunUpdate\b/,
    description: 'One streamed event of a run: runId, sequence number, event kind and payload.'
  },
  {
    name: 'RunInputMessage',
    type: 'Interface',
    url: types('ai-core'),
    match: /\bRunInputMessage\b/,
    description: 'One conversation message passed to a run. The app keeps the history.'
  },
  {
    name: 'RunnerModel',
    type: 'Interface',
    url: types('ai-core'),
    match: /\bRunnerModel\b/,
    description: 'The model a runner calls: a provider model or any object with complete().'
  },
  {
    name: 'RunnerTool',
    type: 'Interface',
    url: types('ai-core'),
    match: /\bRunnerTool\b/,
    description: 'A tool declaration paired with its handler, as the runner receives it.'
  },
  {
    name: 'RouteProvider',
    type: 'Interface',
    url: types('ai-core'),
    match: /\bRouteProvider\b/,
    description: 'One entry of a routing chain: provider id, model id and priority.'
  },
  {
    name: 'RunRecord',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bRunRecord\b/,
    description: 'The full record of a run: messages, spans, tool calls, approvals, status and failure reason.'
  },
  {
    name: 'RunSpan',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bRunSpan\b/,
    description: 'One timed step of a run (model call, tool call, guardrail) with token counts.'
  },
  {
    name: 'ModelAdapter',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bModelAdapter\b/,
    description: 'Connects a runner to a model; here it forwards each call to the same-origin proxy.'
  },
  {
    name: 'ModelRequest',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bModelRequest\b/,
    description: 'What the runner sends to a model: messages, tool declarations and options.'
  },
  {
    name: 'ModelTurn',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bModelTurn\b/,
    description: 'What a model returns for one call: text, tool calls and token counts.'
  },
  {
    name: 'ModelStreamHandler',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bModelStreamHandler\b/,
    description: 'Callbacks a streaming model calls with text and reasoning deltas.'
  },
  // The interface entry only when the sample does not build the governance class itself.
  {
    name: 'ToolAuthorizationEnforcer',
    type: 'Interface',
    url: types('ai-contract'),
    match: /^(?![\s\S]*new ToolAuthorizationEnforcer\()[\s\S]*\bToolAuthorizationEnforcer\b/,
    description: 'App policy that allows, denies or requires approval for each tool call.'
  },
  {
    name: 'RunnerIdentity',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bRunnerIdentity\b/,
    description: 'The signed-in tenant and user a run acts for. Set by the app, never by the model.'
  },
  {
    name: 'TenantIdentityContext',
    type: 'Interface',
    url: types('ai-contract'),
    match: /\bTenantIdentityContext\b/,
    description: 'Tenant, user, roles and claims that guardrails and authorization read.'
  }
];

/** Catalog entries found in `source`, in catalog order. */
export function apisUsedIn(source: string): ApiEntry[] {
  return API_CATALOG.filter((entry) => entry.match.test(source));
}
