import { FramePlan } from "../FramePlan";

// Instanced draws observed on v2 (41880d069) in the P0 reference frame, at four scales per scene.
it.each([
  ["nirvana", 0.01, 443389, 55664, 4, 499053],
  ["nirvana", 0.02, 443389, 55664, 4, 499053],
  ["nirvana", 0.05, 375168, 55664, 4, 430832],
  ["nirvana", 0.1, 155392, 55664, 4, 211056],
  ["playground", 0.01, 0, 6545, 2, 6545],
  ["playground", 0.02, 0, 6545, 2, 6545],
  ["playground", 0.05, 0, 3968, 2, 3968],
  ["playground", 0.1, 0, 2176, 2, 2176],
] as const)("accounts for every pass on %s at %s", (_scene, _scale, lower, opaque, calls, instances) => {
  const plan = new FramePlan();
  plan.begin(Boolean(lower));
  if (lower) plan.instances("connections", 0, lower);
  plan.beginOpaque();
  plan.instances("rects", 0, opaque);
  plan.beginTranslucent(true);
  plan.end();
  expect(plan.drawCalls).toBe(calls);
  expect(plan.instanceCount).toBe(instances);
  expect(plan.translucentDrawCalls).toBe(lower ? 1 : 0);
});

it("reuses command slots and exposes only the active prefix when the next frame shrinks", () => {
  const plan = new FramePlan();
  plan.begin(false);
  plan.beginOpaque();
  plan.instances("old", 2, 5);
  plan.beginTranslucent(true);
  plan.instances("overlap", 4, 8);
  plan.end();
  const first = plan.commands[0];
  const before = plan.snapshot();
  plan.begin(false);
  plan.beginOpaque();
  plan.beginTranslucent(false);
  plan.end();
  expect(plan.commands[0]).toBe(first);
  expect(plan.commands.length).toBeGreaterThan(plan.count);
  expect(plan.snapshot().commands).toHaveLength(plan.count);
  expect(plan.drawCalls).toBe(0);
  expect(before.commands.some((command) => command.source === "old")).toBe(true);
});
