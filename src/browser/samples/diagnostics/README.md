# Observability and evaluation sample

Files in this folder:

- `obs-view.ts`: the page (suggestion chips, response card, evaluation outcome, execution tracing, diagnostics).
- `obs-panels.ts`: the DOM of each panel and the Run timeline tab.
- `obs-run.ts`: runs the prompt through `SfRunner` and builds one `ObsRun` (record, tokens, cost, time to first token).
- `obs-trace.ts`: turns a run into trace stages and into spans for the waterfall (metadata only).
- `obs-eval.ts`: the evaluation suite (SDK scorers plus sample checks), weighting, threshold and verdict. No DOM.
- `obs-cases.ts`: the starter prompts with their expected values.
- `obs-how-it-works.ts`: the "How it works" stages.
- `diagnostics.ts`: `fromRecord`, which reads provider, model, duration, tokens, retries and fallback from a run record.

Also needed from `src/sdk/` (shared by all samples): `bridge.ts`, `model-mode.ts`, `abort.ts`, `history.ts`, `cost.ts`, `chips.ts`, `inspector.ts`. The page reuses `h()` and the How it works explainer of the Complete AI Workflow sample (`../ai-workflow/ui/`).

## Overview

Click a suggested prompt: it runs through `SfRunner` in AI Assist View (composer hidden, chips only), then evaluation tests evaluate the answer and the run record. Evaluation outcome, tracing, configuration and diagnostics sit in four accordions on the right; they start collapsed and open when a run finishes.

Flow: chip click, `view.executePrompt`, `promptRequest`, `runner.execute` (`SfRunner` + `pipeRun`), `ObsRun`, `runSuite` (SDK scorers plus sample checks), `renderAll`.

To add a prompt, add an `EvalCase` to `obs-cases.ts`. See `docs/diagnostics-guide.md` for the full workflow, architecture and developer guide.

Copy this folder and those shared files into your project to run the sample.

Dependencies:

- `@syncfusion/ai-core`, `@syncfusion/ai-contract`, `@syncfusion/ai-diagnostics`
- `@syncfusion/ej2-interactive-chat`
