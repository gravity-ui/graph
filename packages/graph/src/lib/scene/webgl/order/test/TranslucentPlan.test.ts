import type { TSceneFrame } from "../../../renderer/backendTypes";
import { InstanceRanges } from "../../instances/InstanceRanges";
import type { TSourceVisibility } from "../../visibility/translucentVisibility";
import { TranslucentPlan } from "../TranslucentPlan";
import type { TTranslucentPart } from "../translucentOrder";

import { box, seeded } from "./utils/boxes";

type Owner = { x: number; y: number; bounds: ReturnType<typeof box>; band: number; order: number };
const bounds = box(0, 0, 12, 12);

function schedule(parts: readonly TTranslucentPart[]): number[] {
  const commands: number[] = [];
  for (const { runs, first, end } of parts) {
    for (let i = first; i < end; i++) {
      const run = runs[i];
      commands.push(run.source, run.first, run.count);
    }
  }
  return commands;
}

function checkHistory(seed: number): void {
  const random = seeded(seed);
  const pick = (n: number): number => Math.floor(random() * n);
  const owners = new Map<string, Owner>();
  const plan = new TranslucentPlan<{ ranges: InstanceRanges }>();
  const { levels } = plan;
  const sources = [{ ranges: new InstanceRanges(1) }, { ranges: new InstanceRanges(1) }];
  sources.forEach(({ ranges }) => ranges.retainLayout());
  const ownerOf = (id: string): Owner => {
    const owner = owners.get(id);
    if (!owner) throw new Error(`No live owner for ${id}`);
    return owner;
  };
  const keyOf = (id: string): number => {
    const owner = ownerOf(id);
    return owner.band * 1000 + owner.order;
  };
  const bandOf = (id: string): number => ownerOf(id).band;
  const elementOf = (id: string): Owner | undefined => owners.get(id);
  let bits = 5;
  function read(current: typeof plan): number[] {
    if (current.levels.pending) current.levels.update(keyOf, elementOf, bandOf);
    current.update(sources, bits, keyOf);
    return schedule(current.parts);
  }

  for (let step = 0; step < 50; step++) {
    const index = pick(10);
    const id = String(index);
    const owner = owners.get(id);
    const op = pick(7);
    if (!owner) {
      owners.set(id, { x: pick(28), y: pick(20), bounds, band: pick(3), order: step });
      levels.set(id, bounds, true);
      sources[index % 2].ranges.set(id, [index + 1]);
    } else if (op === 0) {
      owners.delete(id);
      levels.delete(id);
      for (const { ranges } of sources) ranges.delete(id);
    } else if (op === 1) {
      owner.x = pick(28);
      owner.y = pick(20);
      levels.moved(id);
    } else if (op === 2) {
      owner.band = pick(3);
      owner.order = step;
      levels.reordered(id);
    } else if (op === 3) {
      sources[pick(2)].ranges.setSteps(id, [
        { step: 0, instances: [index + 1] },
        { step: 1 + pick(4), instances: [index + 1, index + 1] },
      ]);
    } else if (op === 4) {
      bits = bits === 5 ? 6 : 5;
    } else if (op === 5) {
      owner.bounds = box(0, 0, pick(24), pick(24));
      levels.set(id, owner.bounds, true);
    } // The remaining case repeats the frame without changing the scene.

    // Both paths read the same physical GPU slots, including holes. Replay knows only the live scene.
    const replay = new TranslucentPlan<{ ranges: InstanceRanges }>();
    for (const [liveId, live] of owners) replay.levels.set(liveId, live.bounds, true);
    const actual = read(plan);
    const expected = read(replay);
    if (actual.length !== expected.length || actual.some((value, i) => value !== expected[i])) {
      throw new Error(`Seed ${seed}, step ${step}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
    }
  }
}

it("matches a cold painter schedule after every edit in 200 seeded 50-step histories", () => {
  for (let seed = 1; seed <= 200; seed++) checkHistory(seed);
});

const frame: TSceneFrame = { x: 0, y: 0, width: 100, height: 100, scale: 1, dpr: 1, time: 0, dimColor: "" };

it("keeps unchanged commands and invalidates refinement on visibility and geometry changes", () => {
  const ranges = new InstanceRanges(1);
  ranges.set("tile", [1]);
  const batches = [{ ranges }];
  const plan = new TranslucentPlan<(typeof batches)[number]>();
  const visibility: TSourceVisibility = {
    visibilityRevision: 0,
    coverage: "all",
    any: () => true,
    changesSince: () => undefined,
  };
  let active = visibility;
  let revision = 0;
  const select = (view = frame): ReturnType<typeof plan.select> =>
    plan.select(
      view,
      1,
      revision,
      () => active,
      () => bounds
    );
  const keyOf = (): number => 0;

  expect(plan.update(batches, 5, keyOf)).toBe(true);
  expect(select()).toBe("raw");
  ranges.retainLayout();
  expect(select()).toBe("groups");
  const groups = plan.groups;
  const parts = plan.parts;
  ranges.set("tile", [2]);
  expect(plan.update(batches, 5, keyOf)).toBe(false);
  expect(select()).toBe("groups");
  expect(plan.groups).toBe(groups);
  expect(plan.parts).toBe(parts);

  plan.refinement.record(frame, 512, 1);
  expect(select()).toBe("coalesced");
  const coalesced = plan.coalesced;
  expect(coalesced).toEqual([{ source: 0, first: 0, count: 1 }]);
  expect(select({ ...frame, x: 1 })).toBe("coalesced");
  expect(plan.coalesced).toBe(coalesced);
  expect(select({ ...frame, x: 1000 })).toBe("groups");

  revision++;
  expect(select()).toBe("groups");
  active = { ...visibility, coverage: "none", visibilityRevision: 1, any: () => false };
  expect(select()).toBe("groups");
  expect(plan.groups.flat()).toEqual([]);
  expect(select({ ...frame, scale: NaN })).toBe("raw");
  plan.clearCommands();
  expect(plan.hasGroups).toBe(false);
  expect(plan.batches).toEqual([]);
  expect(plan.update(batches, 5, keyOf)).toBe(true);
});

it("keeps published batch identities when the scratch list changes programs", () => {
  const first = { ranges: new InstanceRanges(1) };
  first.ranges.set("a", [1]);
  const second = { ranges: new InstanceRanges(1) };
  second.ranges.set("b", [2]);
  const batches = [first];
  const plan = new TranslucentPlan<typeof first>();
  plan.update(batches, 5, () => 0);
  const previous = plan.batches;
  batches[0] = second;
  expect(plan.update(batches, 5, () => 0)).toBe(true);
  expect(previous[0]).toBe(first);
  expect(plan.batches[0]).toBe(second);
});
