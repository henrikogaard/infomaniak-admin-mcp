import { AsyncLocalStorage } from "node:async_hooks";

const internalApplyContext = new AsyncLocalStorage<string>();

export function isInternalApply(token: string): boolean {
  return internalApplyContext.getStore() === token;
}

export async function withInternalApply<T>(
  token: string,
  fn: () => Promise<T>,
): Promise<T> {
  return internalApplyContext.run(token, fn);
}
