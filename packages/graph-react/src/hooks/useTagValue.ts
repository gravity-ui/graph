import { useMemo } from "react";

import type { Graph, TEntityId, TEntityType, TTag } from "@gravity-ui/graph";

import { useSignal } from "./useSignal";

/** Read an entity's tag value and re-render when its tags change. */
export function useTagValue<V>(graph: Graph, type: TEntityType, id: TEntityId, tag: TTag<V>): V | undefined {
  const $tags = useMemo(() => graph.scene.tags.$of(type, id), [graph, type, id]);
  const tags = useSignal($tags);
  // The tag carries the value type of its entry in the entity's heterogeneous tag map.
  return tags.get(tag) as V | undefined;
}
