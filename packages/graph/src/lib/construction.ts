import type { ComponentRuntime } from "../services/scene/ComponentRuntime";

import type { Component } from "./Component";
import type { ChildDescriptor } from "./descriptors";
import { disposed } from "./scene/lifecycle";

type Construction = {
  parent?: Component;
  runtime?: ComponentRuntime;
  child?: Component;
  context?: Record<string, unknown>;
};
let active: Construction | undefined;

export function constructing(child: Component, parent?: Component): Construction | undefined {
  if (!active || active.child || active.parent !== parent) return undefined;
  active.child = child;
  return active;
}

export function construct(
  descriptor: ChildDescriptor,
  parent?: Component,
  runtime?: ComponentRuntime,
  context?: Record<string, unknown>
): Component {
  const outer = active;
  const frame: Construction = { parent, runtime, context };
  active = frame;
  try {
    return Reflect.construct(descriptor.klass, [descriptor.props, parent]) as Component;
  } catch (error) {
    if (frame.child) {
      try {
        frame.child[disposed]();
      } catch (cleanup) {
        console.error(`${descriptor.klass.name}: unmount() after its constructor threw failed`, cleanup);
      }
    }
    throw error;
  } finally {
    active = outer;
  }
}
