const running = new Map<string, AbortController>();

export function startRun(messageId: string | undefined): AbortSignal {
  const controller = new AbortController();
  if (messageId) running.set(messageId, controller);
  return controller.signal;
}

export function stopRun(messageId: string | undefined): void {
  if (messageId) {
    running.get(messageId)?.abort();
    running.delete(messageId);
  }
}

export const endRun = (messageId: string | undefined): void => {
  if (messageId) running.delete(messageId);
};
