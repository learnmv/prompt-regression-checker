import { describe, expect, it, vi } from "vitest";
import { mapWithLimit } from "./concurrency";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("mapWithLimit", () => {
  it("never runs more than the limit and resolves every task", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const results = await mapWithLimit(Array.from({ length: 20 }, (_, index) => index), 3, async (item) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await sleep(5);
      inFlight -= 1;
      return item * 2;
    });
    expect(maxInFlight).toBe(3);
    expect(results).toEqual(Array.from({ length: 20 }, (_, index) => index * 2));
  });

  it("returns results in input order when tasks finish out of order", async () => {
    const items = [7, 1, 5, 0, 9, 3];
    const results = await mapWithLimit(items, 2, async (item) => {
      await sleep(item * 8);
      return item * 10;
    });
    expect(results).toEqual(items.map((item) => item * 10));
  });

  it("starts every task at once when the limit covers all items", async () => {
    const release: Array<() => void> = [];
    const pending = mapWithLimit([1, 2, 3], 3, () => new Promise<number>((resolve) => {
      release.push(() => resolve(0));
    }));
    await vi.waitFor(() => expect(release).toHaveLength(3));
    release.splice(0).forEach((releaseOne) => releaseOne());
    await expect(pending).resolves.toEqual([0, 0, 0]);
  });

  it("stops dispatch after a rejection, settles in-flight tasks, then rejects with the first error", async () => {
    const events: string[] = [];
    const release: Array<() => void> = [];
    const pending = mapWithLimit([0, 1, 2, 3, 4], 2, (item) => new Promise<number>((resolve, reject) => {
      events.push(`start-${item}`);
      release.push(() => (item === 1 ? reject(new Error("boom")) : resolve(item)));
    }));
    await vi.waitFor(() => expect(events).toEqual(["start-0", "start-1"]));
    release[1]();
    await sleep(10);
    expect(events).toEqual(["start-0", "start-1"]);
    release[0]();
    await expect(pending).rejects.toThrowError("boom");
    expect(events).toEqual(["start-0", "start-1"]);
  });

  it("rejects for a limit below one", async () => {
    await expect((async () => { await mapWithLimit([1, 2], 0, async (item) => item); })()).rejects.toThrow();
    await expect((async () => { await mapWithLimit([1], -1, async (item) => item); })()).rejects.toThrow();
  });
});
