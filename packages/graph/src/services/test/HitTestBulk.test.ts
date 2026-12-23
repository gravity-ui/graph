import RBush from "rbush";

import { Box, boxSource, frames } from "../../components/canvas/scene/test/utils/sceneTestKit";
import { Graph } from "../../graph";
import { HitBox, HitTest } from "../HitTest";

class FlushableHitTest extends HitTest {
  public flush(): void {
    this.processQueue.flush();
  }
}

describe("bulk hit box updates", () => {
  let graph: Graph;
  const mount = (id: string, x = 0, affectsUsableRect = true) =>
    graph.scene.runtime.mount(Box.create({ id, source: boxSource(id, x), affectsUsableRect }));

  beforeEach(() => {
    graph = new Graph({}, document.createElement("div"));
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: 1 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    graph.unmount();
  });

  it("replaces a complete index in queue order while preserving scene priority and Fit exclusions", () => {
    const boxes = Array.from({ length: 32 }, (_, i) => mount(String(i)));
    const outside = mount("outside", -200, false);
    frames();
    graph.scene.store.raise(boxes[1].getSceneElementId());

    const at = (x: number) => graph.getElementsOverPoint({ x, y: 25 }).map((box) => box.getEntityId());
    const previous = at(25);
    expect(previous).toHaveLength(boxes.length);
    expect(previous[0]).toBe("1");
    const remove = jest.spyOn(RBush.prototype, "remove");
    for (const box of boxes.slice().reverse()) {
      box.getSource().x.value = 150;
      box.getSource().x.value = 300;
    }
    outside.getSource().x.value = -400;
    expect(at(25)).toEqual(previous);
    expect(at(325)).toEqual([]);
    frames(1);

    expect(remove).not.toHaveBeenCalled();
    expect(at(25)).toEqual([]);
    expect(at(175)).toEqual([]);
    expect(at(325)).toEqual(previous);
    expect(at(-375)).toEqual(["outside"]);
    expect(graph.hitTest.getUsableRect()).toEqual({ x: 300, y: 0, width: 100, height: 50 });
    expect(graph.hitTest.hasPendingUpdates()).toBe(false);
  });

  it("keeps an untouched box when the queue has the same size as the tree but includes new or stale boxes", () => {
    const hit = new FlushableHitTest(graph);
    const [left, middle, right, incoming] = ["left", "middle", "right", "incoming"].map((id, i) => {
      const box = new HitBox(mount(id), hit);
      box.updateRect({ minX: 20 * i, minY: 0, maxX: 20 * i + 10, maxY: 10, x: 0, y: 0 });
      return box;
    });
    const ids = () =>
      hit
        .testBox({ minX: -100, minY: 0, maxX: 100, maxY: 10 })
        .map((box) => box.getEntityId())
        .sort();
    hit.load([left, middle, right]);
    left.update(-10, 0, 0, 10);
    middle.remove();
    hit.add(incoming);
    hit.flush();
    expect(ids()).toEqual(["incoming", "left", "right"]);
    expect(hit.getUsableRect()).toEqual({ x: -10, y: 0, width: 80, height: 10 });

    left.update(-15, 0, -5, 10);
    middle.remove();
    incoming.setAffectsUsableRect(false);
    hit.flush();
    expect(ids()).toEqual(["incoming", "left", "right"]);
    expect(hit.getUsableRect()).toEqual({ x: -15, y: 0, width: 65, height: 10 });

    left.remove();
    right.remove();
    incoming.remove();
    hit.flush();
    expect(ids()).toEqual([]);
    expect(hit.getUsableRect()).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    hit.destroy();
  });

  it("lets a listener query the new index and queue the next change without losing other entries", () => {
    const a = mount("a");
    const b = mount("b", 200);
    frames();
    const seen: number[] = [];
    graph.hitTest.once("update", (hit) => {
      seen.push(hit.getUsableRect().x);
      expect(graph.getElementOverPoint({ x: 430, y: 25 })).toBe(a);
      a.getSource().x.value = 800;
    });
    a.getSource().x.value = 400;
    b.getSource().x.value = 600;
    frames(1);
    expect(seen).toEqual([400]);
    expect(graph.hitTest.hasPendingUpdates()).toBe(true);
    frames(1);
    expect(graph.getElementOverPoint({ x: 430, y: 25 })).toBeUndefined();
    expect(graph.getElementOverPoint({ x: 630, y: 25 })).toBe(b);
    expect(graph.getElementOverPoint({ x: 830, y: 25 })).toBe(a);
    expect(graph.hitTest.getUsableRect()).toEqual({ x: 600, y: 0, width: 300, height: 50 });
    expect(graph.hitTest.hasPendingUpdates()).toBe(false);
  });
});
