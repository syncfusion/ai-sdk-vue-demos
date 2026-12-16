/**
 * A2UI messages: the JSON an agent (or here, the bank) sends to describe a surface. The component source's renderer
 * (GenerativeUIRendererPrimitive) validates them against the host's catalog and mounts the components; nothing in the JSON
 * is markup or code.
 */
import type { A2uiMessage } from '../../../a2ui/messages';
import { VERSION, CATALOG_ID, singleSurface } from '../../../a2ui/messages';

export interface SpendingGroup {
  key: string;
  amount: number;
}

/** The spending bar chart as an A2UI surface: a Chart component whose data is bound to `/spending` in the data model. */
export function spendingSurface(surfaceId: string, groups: SpendingGroup[]): A2uiMessage[] {
  return [
    { version: VERSION, createSurface: { surfaceId, catalogId: CATALOG_ID } },
    {
      version: VERSION,
      updateComponents: {
        surfaceId,
        components: [
          {
            id: 'root',
            component: 'Chart',
            height: Math.max(160, groups.length * 34),
            data: { '@path': '/spending' },
            xName: 'x',
            yName: 'y',
            format: '${value}'
          }
        ]
      }
    },
    // Spending comes back as signed debits; the chart shows sizes.
    {
      version: VERSION,
      updateDataModel: { surfaceId, path: '/spending', value: groups.map((g) => ({ x: g.key, y: Math.abs(g.amount) })) }
    }
  ];
}

/** The receive card's QR code: one QRCode component. */
export const qrSurface = (surfaceId: string, value: string): A2uiMessage[] =>
  singleSurface(surfaceId, { component: 'QRCode', value });

/** An in-chat review card: one ReviewCard component. `reviewId` is the tool call id; the card's data stays in the host. */
export const reviewSurface = (surfaceId: string, reviewId: string): A2uiMessage[] =>
  singleSurface(surfaceId, { component: 'ReviewCard', reviewId });
