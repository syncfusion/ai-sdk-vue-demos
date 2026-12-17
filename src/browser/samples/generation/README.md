# Generation and streaming sample

One prompt, one streamed answer. The Demo tab shows live stream numbers (chunk count, estimated tokens and tokens per
second), **Stop** and **Run again**. It does not use AI Assist View.

Files in this folder:

- `generation.ts`: the runner (`SfRunner`), the Settings tab fields and the three starter prompt chips (edit `STARTER_PROMPTS`)
- `generation-runtime.ts`: connects the panel and the options to the sample browser
- `stream-panel.ts`: the status strip, the prompt and answer, and the row of prompt chips
- `stream-metrics.ts`: token estimates and the numbers read from the finished run record
- `answer-render.ts`: Markdown for streamed text, built from DOM text nodes (model output is never parsed as HTML)

Also needed from `src/sdk/` (shared by all samples): `bridge.ts`, `model-mode.ts`, `run-events.ts`.

How it works:

- **Stream** calls `runner.runStreaming(prompt, { signal })` and reads `text.delta` events through `consumeRun`.
  Buffered mode (Settings tab) calls `runner.run(prompt, { signal })` and shows the final text at once.
- **Stop** aborts the `AbortController`. The run ends as `cancelled` and the model stream closes.
- When the run finishes, tokens, time to first token (TTFT) and duration come from the run's last `model` span
  (`isSpanTimingEnabled: true`). While it runs, tokens are estimates (4 characters per token) and are shown with `≈`.
- Temperature and max output tokens come from the Settings tab (default: the provider connection dialog's values) and are applied to every model request with `withOptions`; the runner does not pass them.
- The runner uses the connected provider through the `/api/ai` proxy. Connect one from the header first.

Settings tab: Temperature and Max output tokens (both start from the provider connection dialog), Response mode (Stream) and the
read-only instructions.

Copy this folder and those shared files into your project to run the sample.

Dependencies:

- `@syncfusion/ai-core`, `@syncfusion/ai-contract`
