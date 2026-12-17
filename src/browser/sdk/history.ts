import type { PromptRequestEventArgs } from '@syncfusion/ej2-interactive-chat';

import type { RunInputMessage } from '@syncfusion/ai-core';

/** The run input: the whole conversation, current prompt last. The SDK keeps no history of its own. */
export function toRunInput(args: PromptRequestEventArgs): RunInputMessage[] {
  const messages = (args.messages ?? [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m): RunInputMessage => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  return messages.length ? messages : [{ role: 'user', content: args.prompt ?? '' }];
}
