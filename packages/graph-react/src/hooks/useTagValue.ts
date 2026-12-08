import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { Graph, TEntityId, TEntityType, TTag } from "@gravity-ui/graph";

/**
 * Reads one tag value and updates the component when that value changes.
 * @param graph - Graph that owns the tags.
 * @param entityType - Entity type, such as "block" or "connection".
 * @param entityId - Entity ID within its type.
 * @param tag - Tag that defines the value's type.
 * @returns The stored value, or undefined when the entity does not have this tag.
 */
export function useTagValue<V>(
  graph: Graph,
  entityType: TEntityType,
  entityId: TEntityId,
  tag: TTag<V>
): V | undefined {
  const source = useMemo(() => {
    const tags = graph.scene.tags;
    let watched: ReturnType<typeof tags.$of> | undefined;
    return {
      read: () => watched?.peek() ?? tags.peekOf(entityType, entityId),
      subscribe(notify: () => void) {
        // An abandoned render never reaches subscribe, so it leaves no signal in the store.
        watched = tags.$of(entityType, entityId);
        const stop = watched.subscribe(notify);
        return () => {
          watched = undefined;
          stop();
        };
      },
    };
  }, [graph, entityType, entityId]);

  const getSnapshot = useCallback(() => source.read().get(tag) as V | undefined, [source, tag]);
  return useSyncExternalStore(source.subscribe, getSnapshot, getSnapshot);
}
