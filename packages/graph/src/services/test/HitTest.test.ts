import { Graph } from "../../graph";
import { HitBox, HitTest } from "../HitTest";

function makeHitTest(hasBlocks = false): HitTest {
  const mockGraph = {
    rootStore: {
      blocksList: { $blocks: { value: hasBlocks ? [{}] : [] } },
      connectionsList: { $connections: { value: [] } },
    },
  } as unknown as Graph;
  return new HitTest(mockGraph);
}

const STUB_BBOX = { minX: 0, minY: 0, maxX: 100, maxY: 100, x: 0, y: 0 };

/** Build a fake HitBox stub with sane defaults (a no-op updateRect and a 0..100 bbox). */
function makeHitBox(overrides: Partial<HitBox> = {}): HitBox {
  return {
    affectsUsableRect: true,
    destroyed: false,
    ...STUB_BBOX,
    updateRect(_bbox: unknown): void {
      // no-op stub
    },
    ...overrides,
  } as unknown as HitBox;
}

function seedUsableRect(ht: HitTest): void {
  (ht as unknown as { usableRectTracker: { add(h: HitBox): void } }).usableRectTracker.add(makeHitBox());
  (ht as unknown as { updateUsableRect(): void }).updateUsableRect();
}

/**
 * Trigger processQueue by queueing a fake hitbox update and flushing.
 * This mirrors real production code: hitbox updates always precede processQueue.
 */
function triggerProcessQueue(ht: HitTest): void {
  ht.update(makeHitBox(), { ...STUB_BBOX });
  (ht as unknown as { processQueue: { flush(): void } }).processQueue.flush();
}

/**
 * Trigger a re-entrant, two-batch processQueue run: processing the first hitbox queues a second
 * hitbox update, which schedules another processQueue batch. This mirrors real rendering where
 * a component's hitbox registration triggers further hitbox updates. The dead spot appears here:
 * the first batch clears `$pendingEntitiesUpdate` while a second batch is still scheduled, so the
 * graph is still unstable purely because of the queue; the second batch then drains and stabilizes
 * the graph WITHOUT changing `$usableRect` or `$pendingEntitiesUpdate` (both already final).
 */
function triggerReentrantProcessQueue(ht: HitTest): void {
  let reentered = false;
  const second = makeHitBox();
  const first = makeHitBox({
    updateRect(_bbox: unknown): void {
      if (!reentered) {
        reentered = true;
        // Re-entrant update while processQueue is running → schedules a second batch.
        ht.update(second, { ...STUB_BBOX });
      }
    },
  });

  ht.update(first, { ...STUB_BBOX });
  const pq = (ht as unknown as { processQueue: { flush(): void; isScheduled(): boolean } }).processQueue;
  pq.flush(); // batch #1: re-enters, schedules batch #2, clears pending while still scheduled
  pq.flush(); // batch #2: drains the queue and stabilizes via the "update" event, not a signal
}

describe("HitTest.markPendingUpdate", () => {
  it("makes isUnstable true immediately after call", () => {
    const ht = makeHitTest(true);
    // Seed non-zero usableRect so zero-rect heuristic doesn't interfere
    seedUsableRect(ht);
    expect(ht.isUnstable).toBe(false);
    ht.markPendingUpdate();
    expect(ht.isUnstable).toBe(true);
  });

  it("isUnstable becomes false after processQueue flushes with a hitbox update", () => {
    const ht = makeHitTest(true);
    seedUsableRect(ht);
    ht.markPendingUpdate();
    expect(ht.isUnstable).toBe(true);
    // processQueue fires naturally when hitbox updates arrive; simulate that here
    triggerProcessQueue(ht);
    expect(ht.isUnstable).toBe(false);
  });

  it("waitUsableRectUpdate resolves when flag clears, even if usableRect did not change", () => {
    const ht = makeHitTest(true);
    seedUsableRect(ht);

    ht.markPendingUpdate();
    expect(ht.isUnstable).toBe(true);

    let called = false;
    ht.waitUsableRectUpdate(() => {
      called = true;
    });
    expect(called).toBe(false); // still waiting

    // processQueue fires when hitbox updates arrive (simulated here)
    triggerProcessQueue(ht);
    expect(called).toBe(true); // resolved after flag cleared
  });

  // Regression: with a re-entrant second processQueue batch, the graph becomes stable only once
  // the queue drains — an event NOT reflected by the $usableRect / $pendingEntitiesUpdate signals.
  // Subscribing the stability check to those two signals alone leaves the callback hanging forever
  // (the "graph flies off-screen on open" bug). The fix also re-checks on the "update" event.
  it("waitUsableRectUpdate resolves when the graph stabilizes via a re-entrant queue drain", () => {
    const ht = makeHitTest(true);
    seedUsableRect(ht);

    ht.markPendingUpdate();
    expect(ht.isUnstable).toBe(true);

    let called = false;
    ht.waitUsableRectUpdate(() => {
      called = true;
    });
    expect(called).toBe(false); // deferred: still unstable

    triggerReentrantProcessQueue(ht);

    expect(ht.isUnstable).toBe(false); // graph did stabilize
    expect(called).toBe(true); // ...and the callback must have fired
  });
});

describe("HitBox.update", () => {
  it("applies the rect set last, also one that goes back to the applied rect before the queue runs", () => {
    const ht = makeHitTest(true);
    const box = new HitBox({ zIndex: 0 } as unknown as ConstructorParameters<typeof HitBox>[0], ht);
    const flush = (): void => (ht as unknown as { processQueue: { flush(): void } }).processQueue.flush();
    box.update(0, 0, 100, 100);
    flush();
    // A collapse and an expand (or a re-add) in one frame: another rect, then the applied one again, before the
    // queue runs. The last one must win.
    box.update(0, 0, 50, 50);
    box.update(0, 0, 100, 100);
    flush();
    expect(box.getRect()).toEqual([0, 0, 100, 100]);
    expect([box.minX, box.minY, box.maxX, box.maxY]).toEqual([0, 0, 100, 100]);
  });
});

describe("HitTest.destroy", () => {
  it("drops pending readiness waiters without calling them", () => {
    const ht = makeHitTest(true);
    const ready = jest.fn();
    ht.waitUsableRectUpdate(ready);

    ht.destroy();
    // Without disposal this change would make the graph stable and call the waiter.
    ht.$usableRect.value = { x: 0, y: 0, width: 10, height: 10 };

    expect(ready).not.toHaveBeenCalled();
  });

  it("never reports readiness and ignores hit box changes afterwards", () => {
    const ht = makeHitTest(false);
    ht.destroy();
    const ready = jest.fn();

    ht.waitUsableRectUpdate(ready);
    ht.add(makeHitBox());
    ht.update(makeHitBox(), { ...STUB_BBOX });
    ht.remove(makeHitBox());

    expect(ready).not.toHaveBeenCalled();
    // processQueue is protected; the cast only reads its state from the test.
    expect((ht as unknown as { processQueue: { isScheduled(): boolean } }).processQueue.isScheduled()).toBe(false);
  });
});

describe("HitTest index membership", () => {
  class TestHitTest extends HitTest {
    public flush() {
      this.processQueue.flush();
    }
  }

  const item = { zIndex: 0 } as unknown as ConstructorParameters<typeof HitBox>[0];
  const a = { minX: 1, minY: 2, maxX: 5, maxY: 6 };
  const b = { minX: 11, minY: 12, maxX: 15, maxY: 16 };

  it("keeps the previous index until flush and applies only the final position, including after a bulk load", () => {
    const hit = new TestHitTest({} as Graph);
    const box = new HitBox(item, hit);
    box.updateRect({ ...a, x: 0, y: 0 });
    hit.load([box]);
    box.update(11, 12, 15, 16);
    expect(box.getRect()).toEqual([11, 12, 4, 4]);
    expect(hit.testBox(a)).toEqual([item]);
    expect(hit.testBox(b)).toEqual([]);
    box.update(1, 2, 5, 6);
    hit.flush();
    expect(hit.testBox(a)).toEqual([item]);
    expect(hit.testBox(b)).toEqual([]);
    expect(hit.getUsableRect()).toEqual({ x: 1, y: 2, width: 4, height: 4 });
    box.update(11, 12, 15, 16);
    hit.flush();
    expect(hit.testBox(a)).toEqual([]);
    expect(hit.testBox(b)).toEqual([item]);
    expect(hit.getUsableRect()).toEqual({ x: 11, y: 12, width: 4, height: 4 });
    hit.destroy();
  });

  it("does not resurrect a removed box on a Fit flag change, and indexes a restored box exactly once", () => {
    const hit = new TestHitTest({} as Graph);
    const box = new HitBox(item, hit);
    const restore = () => box.update(1, 2, 5, 6, true);
    restore();
    hit.flush();
    box.remove();
    box.setAffectsUsableRect(false);
    hit.flush();
    expect(hit.testBox(a)).toEqual([]);
    box.setAffectsUsableRect(true);
    hit.flush();
    expect(hit.testBox(a)).toEqual([]);
    restore();
    hit.flush();
    box.remove();
    restore();
    box.setAffectsUsableRect(false);
    hit.flush();
    expect(hit.testBox(a)).toEqual([item]);
    expect(hit.getUsableRect().width).toBe(0);
    box.setAffectsUsableRect(true);
    hit.flush();
    expect(hit.testBox(a)).toEqual([item]);
    expect(hit.getUsableRect().width).toBe(4);
    hit.clear();
    box.setAffectsUsableRect(false);
    hit.flush();
    expect(hit.testBox(a)).toEqual([]);
    restore();
    hit.flush();
    expect(hit.testBox(a)).toEqual([item]);
    box.destroy();
    box.setAffectsUsableRect(true);
    hit.flush();
    expect(hit.testBox(a)).toEqual([]);
    hit.destroy();
  });
});
