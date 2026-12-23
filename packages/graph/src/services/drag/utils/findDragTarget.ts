import { Component } from "../../../lib/scene/Component";

/**
 * A press on a child can drag its nearest draggable ancestor. Selected-only mode also requires
 * membership in the selection at press, even if a delayed click selects the target during this gesture.
 * The caller checks entity availability and handles camera pan when no component qualifies.
 */
export function findDragTarget(
  target: Component | undefined,
  pointerType?: string,
  selectedAtPress?: readonly Component[]
): Component | undefined {
  for (let node: Component | undefined = target; node; node = node.getParent()) {
    if (node.isDraggable(pointerType) && (!selectedAtPress || selectedAtPress.includes(node))) {
      return node;
    }
  }
  return undefined;
}
