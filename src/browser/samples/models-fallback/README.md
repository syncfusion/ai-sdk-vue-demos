# Providers, model switching, and fallback sample

Files in this folder:

- `fallback.ts`: model lists, simulated failures, the runner and router set-up, and the reading of a run record into attempt rows. No DOM.
- `fallback-demo.ts`: the page (two selects, the Start button, the Returned response card, the Attempt outcomes card) and its Settings.

Also needed from `src/sdk/` (shared by all samples): `model-mode.ts`, `run-events.ts`.

Copy this folder and those shared files into your project to run the sample.

Dependencies:

- `@syncfusion/ai-core`, `@syncfusion/ai-contract`

The sample does not use AI Assist View. The run goes through `SfRunner`, and the cards are drawn from its events and its record.
