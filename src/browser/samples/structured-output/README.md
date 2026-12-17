# Structured output sample

Files in this folder:

- `structured.ts`: the schemas, the examples, the run state and the controller that calls `runStructuredStreaming`.
- `structured-view.ts`: the Demo tab (example chips, the result card, the JSON payload, empty, loading and error states).
- `structured-a2ui.ts`: the contract mapper (validated value to a view model) and the A2UI messages of a surface.
- `structured-components.ts`: the A2UI components `InvoiceSummary`, `TicketSummary`, `BookingSummary` and `InvoiceLineItems`.
- `structured-runtime.ts`: connects the controller and the view to the sample page and the Settings tab.

Also needed from `src/sdk/` (shared by all samples): `model-mode.ts`.

The validated result is drawn as an A2UI surface with the generative UI renderer, from `src/a2ui/` (copy it too). The sample has no AI Assist View and no prompt box: choosing an example chip calls `generate(prompt)` on the controller. No card is drawn for an invalid or failed run.

Copy this folder, `src/sdk/model-mode.ts` and `src/components/icons.ts` and `src/a2ui/` into your project to run the sample.

Dependencies:

- `@syncfusion/ai-core`, `@syncfusion/ai-contract`
