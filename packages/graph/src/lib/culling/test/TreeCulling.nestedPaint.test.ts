import { Tree } from "../../Tree";

test("completes a prepared child reattached during a synchronous nested paint", (): void => {
  const events: string[] = [];
  const root = new Tree({ iterate: (): boolean => true });
  root.setCulling({ tileSize: 64, getViewport: (): undefined => undefined });
  const child = new Tree({
    prepareUpdate: (): boolean => {
      events.push("prepare");
      return true;
    },
    iterate: (): boolean => true,
  });
  root.append(child);
  root.traverseDown((node): boolean => node.data.iterate());
  events.length = 0;

  let reattached = false;
  root.traverseDown((outer): boolean => {
    if (outer !== root) return true;
    child.requestWalk();
    root.traverseDown((inner): boolean => {
      if (inner === root && !reattached) {
        reattached = true;
        root.remove(child);
        root.append(child);
      }
      if (inner === child) {
        const completing = inner.framePrepared && !inner.frameVisible;
        events.push(completing ? "complete" : "paint");
      }
      return true;
    });
    return true;
  });
  expect(events).toEqual(["prepare", "complete"]);

  events.length = 0;
  root.traverseDown((node): boolean => {
    if (node === child && node.frameVisible) events.push("paint");
    return true;
  });
  expect(events).toEqual(["prepare", "paint"]);
});

test("skips clean offscreen children and completes their updates without painting", (): void => {
  const root = new Tree({ iterate: (): boolean => true });
  const viewport = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  root.setCulling({ tileSize: 64, getViewport: (): typeof viewport => viewport });
  const child = new Tree({ iterate: (): boolean => true, prepareUpdate: (): boolean => true });
  child.setBounds(200, 200, 210, 210);
  root.append(child);
  root.traverseDown((node): boolean => node.data.iterate());

  const visits: { prepared: boolean; visible: boolean }[] = [];
  const visit = (node: Tree): boolean => {
    if (node === child) visits.push({ prepared: node.framePrepared, visible: node.frameVisible });
    return true;
  };
  root.traverseDown(visit);
  expect(visits).toEqual([]);
  child.requestWalk();
  root.traverseDown(visit);
  expect(visits).toEqual([{ prepared: true, visible: false }]);
});
