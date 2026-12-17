/**
 * A2UI messages: the JSON an agent (or here, a sample) sends to describe a surface. The component source's renderer
 * (GenerativeUIRendererPrimitive) validates them against the host's catalog and mounts the components; nothing in the JSON
 * is markup or code.
 */
export type A2uiMessage = Record<string, unknown>;

export const VERSION = '1.0';
/** The id of the catalog the samples register (see surface.ts). */
export const CATALOG_ID = 'https://syncfusion.com/ai-sdk-samples/catalog.json';

/** A surface of one root component. */
export const singleSurface = (surfaceId: string, root: Record<string, unknown>): A2uiMessage[] => [
  { version: VERSION, createSurface: { surfaceId, catalogId: CATALOG_ID } },
  { version: VERSION, updateComponents: { surfaceId, components: [{ id: 'root', ...root }] } }
];
