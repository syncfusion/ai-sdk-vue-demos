import type { AgentId } from './agents';

type RunInputMessage = { role: 'user' | 'assistant'; content: string };

/** Masked user text and final answers only. The last six turns are sent; the window always starts with the customer. */
export function createConversationMemory(maxTurns = 6) {
  let messages: RunInputMessage[] = [];
  let currentAgent: AgentId | undefined;
  let lastAssistantText: string | undefined;
  return {
    get currentAgent() {
      return currentAgent;
    },
    get lastAssistantText() {
      return lastAssistantText;
    },
    addUser(text: string): void {
      messages.push({ role: 'user', content: text });
    },
    addAssistant(text: string, agent?: AgentId): void {
      messages.push({ role: 'assistant', content: text });
      lastAssistantText = text;
      if (agent) currentAgent = agent;
    },
    history(): RunInputMessage[] {
      let start = Math.max(0, messages.length - maxTurns * 2);
      if (start < messages.length && messages[start].role !== 'user') start++;
      return messages.slice(start);
    },
    clear(): void {
      messages = [];
      currentAgent = undefined;
      lastAssistantText = undefined;
    }
  };
}
export type ConversationMemory = ReturnType<typeof createConversationMemory>;

/** One memory per chat thread: `use(id)` points the memory at that thread, so switching chats switches what the model remembers. */
export function createThreadMemory(maxTurns = 6) {
  const threads = new Map<string, ConversationMemory>();
  let current = createConversationMemory(maxTurns);
  return {
    get currentAgent() {
      return current.currentAgent;
    },
    get lastAssistantText() {
      return current.lastAssistantText;
    },
    addUser: (text: string): void => current.addUser(text),
    addAssistant: (text: string, agent?: AgentId): void => current.addAssistant(text, agent),
    history: () => current.history(),
    clear: (): void => current.clear(),
    use(id: string): void {
      let next = threads.get(id);
      if (!next) {
        next = createConversationMemory(maxTurns);
        threads.set(id, next);
      }
      current = next;
    },
    drop(id: string): void {
      threads.delete(id);
    }
  };
}
export type ThreadMemory = ReturnType<typeof createThreadMemory>;
