import { describe, expect, it, vi } from "vitest";
import { mapWithLimit } from "./concurrency";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe("mapWithLimit", () => {
  it("never runs more tasks than the limit and keeps results in input order", async () => {
    let inFlight = 0;
    let peak = 0;
    const gates = Array.from({ length: 20 }, () => deferred<void>());
    const pending = mapWithLimit(Array.from({ length: 20 }, (_, index) => index), 5, async (item) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await gates[item].promise;
      inFlight -= 1;
      return item * 2;
    });
    await vi.waitFor(() => expect(inFlight).toBe(5));
    expect(peak).toBe(5);
    gates.forEach(({ resolve }) => resolve());
    expect(await pending).toEqual(Array.from({ length: 20 }, (_, index) => index * 2));
    expect(peak).toBe(5);
  });

  it("keeps input order when tasks resolve out of order", async () => {
    const gates = Array.from({ length: 4 }, () => deferred<number>());
    const pending = mapWithLimit([0, 1, 2, 3], 4, (item) => gates[item].promise);
    gates[3].resolve(30);
    gates[1].resolve(11);
    gates[2].resolve(22);
    gates[0].resolve(0);
    expect(await pending).toEqual([0, 11, 22, 30]);
  });

  it("behaves like Promise.all when the limit covers every item", async () => {
    expect(await mapWithLimit([1, 2, 3], 3, async (item) => item + 1)).toEqual([2, 3, 4]);
  });

  it("stops dispatching after a rejection and rejects once in-flight tasks settle", async () => {
    const started: number[] = [];
    const gates = Array.from({ length: 2 }, () => deferred<void>());
    const pending = mapWithLimit([0, 1, 2, 3, 4], 3, async (item) => {
      started.push(item);
      if (item === 0) throw new Error("first");
      await gates[item - 1].promise;
      return item;
    });
    await vi.waitFor(() => expect(started).toEqual([0, 1, 2]));
    gates.forEach(({ resolve }) => resolve());
    await expect(pending).rejects.toThrow("first");
    expect(started).toEqual([0, 1, 2]);
  });

  it.each([0, -1, 1.5])("rejects an invalid limit (%s)", async (limit) => {
    await expect(mapWithLimit([1, 2], limit, async (item) => item))
      .rejects.toThrow("mapWithLimit requires an integer limit of at least 1");
  });
});
