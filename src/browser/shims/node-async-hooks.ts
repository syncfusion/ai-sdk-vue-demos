// Browser stand-in for node:async_hooks. The SDK uses AsyncLocalStorage only to tag tool calls with their run id.
// This version keeps the store for the synchronous part of `run` (browsers have no async context propagation);
// Generation calls no tools, so nothing reads it.
export class AsyncLocalStorage<T> {
  #store: T | undefined;

  run<R>(store: T, fn: () => R): R {
    const previous = this.#store;
    this.#store = store;
    try {
      return fn();
    } finally {
      this.#store = previous;
    }
  }

  getStore(): T | undefined {
    return this.#store;
  }
}
