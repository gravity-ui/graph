import { useLayoutEffect } from "react";
import type { RefObject } from "react";

import type { Graph, TAnchor } from "@gravity-ui/graph";

import { useBlockAnchorView } from "./useBlockAnchorView";
import type { TBlockAnchorView } from "./useBlockAnchorView";
import { useComputedSignal } from "./useSignal";

/** Subscribe to the owner's canonical model data regardless of the visual level. */
export function useBlockAnchorData(graph: Graph, anchor: TAnchor): TAnchor | undefined {
  return useComputedSignal(
    () => graph.blocks.getBlockState(anchor.blockId)?.getAnchorData(anchor.id),
    [graph, anchor.blockId, anchor.id]
  );
}

/** Position a DOM anchor from its committed port, including before a canvas child is created. */
export function useBlockAnchorPosition(
  graph: Graph,
  anchor: TAnchor,
  ref: RefObject<HTMLElement>
): TBlockAnchorView | undefined {
  const view = useBlockAnchorView(graph, anchor, ref);
  // A stable ref can acquire a different DOM node, even without any graph updates.
  useLayoutEffect(() => {
    const style = ref.current?.style;
    if (!style) return;
    if (view) {
      style.setProperty("--graph-block-anchor-x", `${view.offset.x}px`);
      style.setProperty("--graph-block-anchor-y", `${view.offset.y}px`);
    } else {
      style.removeProperty("--graph-block-anchor-x");
      style.removeProperty("--graph-block-anchor-y");
    }
  });
  return view;
}
