let internalApplyDepth = 0;

export function isInternalApply(): boolean {
  return internalApplyDepth > 0;
}

export async function withInternalApply<T>(
  fn: () => Promise<T>,
): Promise<T> {
  internalApplyDepth += 1;
  try {
    return await fn();
  } finally {
    internalApplyDepth -= 1;
  }
}
