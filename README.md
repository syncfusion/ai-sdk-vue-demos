# Syncfusion AI SDK demos for Vue

Samples that show how to use the Syncfusion AI SDK in a Vue app. Each sample runs against a live AI provider that you connect with your own key.

> **Upcoming release:** the AI SDK packages (`@syncfusion/ai-contract`, `@syncfusion/ai-core`, `@syncfusion/ai-diagnostics`, `@syncfusion/ai-governance` and `@syncfusion/ai-providers`) come with the upcoming public release. Until they are published to npm, `npm install` fails with a 404 error for these packages.

## Samples

| Route | Sample |
| --- | --- |
| `#/ai-workflow` | All functionalities (a banking assistant that combines the SDK features) |
| `#/generation` | Generation and streaming |
| `#/tools-approval` | Tool calling, authorization, and approval |
| `#/models-fallback` | Providers, model switching, and fallback |
| `#/structured-output` | Structured output |
| `#/diagnostics` | Observability and evaluation |

Each sample has tabs, including a **Code** tab that shows its source.

## Prerequisites

- Node.js 22.18 or newer.
- An API key (or endpoint) for at least one AI provider: Azure OpenAI, OpenAI, Anthropic, Gemini, Amazon Bedrock, Mistral or Ollama.
- Optional: a [Syncfusion license key](https://help.syncfusion.com/) to remove the trial banner.

## Run the demos

```sh
npm install
npm run dev
```

Other commands:

```sh
npm run build      # production build into dist/
npm run preview    # serve the production build with the AI proxy
npm run typecheck  # type-check the project
```

## Configure keys

Copy `.env.example` to `.env.local` and fill in the values you need:

- `VITE_SYNCFUSION_LICENSE_KEY` is the optional Syncfusion license key. It is built into the app.
- Provider settings such as `OPENAI_API_KEY` stay on the server. The dev and preview servers read them and never send them to the browser.

You can also connect a provider from the **Connect AI provider** button in each sample. Those credentials are kept only for the current server session.

## License

`npm run dev` and `npm run build` run the Gulp `hide-license` task (copied from `ej-showcase-helper`) to hide the Syncfusion license banner.

The Syncfusion packages used here require a Syncfusion license. See the [Syncfusion documentation](https://help.syncfusion.com/) for how to get a license or a free trial.
