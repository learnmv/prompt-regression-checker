// Minimal in-repo concurrency limiter, no new dependencies. At most `limit`
// tasks run at once; results keep input order. The first rejection stops new
// dispatch, waits for in-flight tasks to settle, then rejects with that error.
export async function mapWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("mapWithLimit requires an integer limit of at least 1");
  }
  const results = new Array<R>(items.length);
  let next = 0;
  const failures: unknown[] = [];
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next;
      if (index >= items.length || failures.length > 0) return;
      next += 1;
      try {
        results[index] = await task(items[index], index);
      } catch (error) {
        failures.push(error);
        return;
      }
    }
  });
  await Promise.all(workers);
  if (failures.length > 0) throw failures[0];
  return results;
}
