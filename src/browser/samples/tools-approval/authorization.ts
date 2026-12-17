import type { BillingOrder, Order } from './orders';
import type { RunnerAuthorization, ToolsIdentity } from './tools';

/** Tools that always pause for a person's approval. */
export const GATED = new Set(['process_order_refund', 'update_shipping_address']);

/** The scope a signed-in user needs before a tool may run at all (the policy checks it before the approval pause). */
export const TOOL_SCOPES: Record<string, string | undefined> = {
  process_order_refund: 'billing.refund',
  update_shipping_address: 'orders.write'
};

/** The permission line on the approval card: the rule, and the scope it applies to when the tool has one. */
export const policyOf = (toolName: string): { label: string; scope?: string } => ({
  label: 'Requires explicit user approval',
  scope: TOOL_SCOPES[toolName]
});

/**
 * Trusted application policy. The tenant and the scopes come from the signed-in identity, never from the prompt or the
 * model: a call without the scope, or for another tenant's order, is denied before the handler or any approval runs.
 * `reasons` keeps the readable reason by tool call id, because the SDK records only a generic "not authorized" text.
 */
export function createAuthorization(
  orders: Map<string, Order>,
  billing: Map<string, BillingOrder>,
  reasons: Map<string, string>
): RunnerAuthorization {
  const tenantOf = (input: unknown): string | undefined => {
    const id = (input as { orderId?: unknown } | null)?.orderId;
    if (typeof id !== 'string') return undefined;
    return (orders.get(id) ?? billing.get(id))?.tenant;
  };
  return {
    filterVisibleTools: (declared) => declared,
    evaluatePolicy: (call, identity) => {
      const need = TOOL_SCOPES[call.name];
      if (need && !(identity as ToolsIdentity).scopes?.has(need)) {
        reasons.set(call.id, `Missing ${need} scope.`);
        return 'denied';
      }
      const tenant = tenantOf(call.input);
      if (tenant && tenant !== identity.tenantId) {
        reasons.set(call.id, 'The order belongs to another tenant.');
        return 'denied';
      }
      return GATED.has(call.name) ? 'requires_user_approval' : 'approved';
    },
    authorizeApproval: (_tool, initiator, approver) => approver.tenantId === initiator.tenantId
  };
}
