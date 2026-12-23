import { useLayoutEffect, useMemo, useReducer, useSyncExternalStore } from "react";
import type { RefObject } from "react";

import { anchorEntityId, createAnchorPortId } from "@gravity-ui/graph";
import type { Anchor, BlockState, Graph, TAnchor, TPoint, TTagSet } from "@gravity-ui/graph";

import { useComputedSignal } from "./useSignal";

type Snapshot = {
  /** The scene child, absent while only its port exists. */
  readonly anchor: Anchor | undefined;
  readonly props: Readonly<Anchor["props"]> | undefined;
  readonly state: Readonly<Anchor["state"]> | undefined;
  readonly tags: TTagSet;
  /** Effective world position, including port delegation. */
  readonly position: Readonly<TPoint>;
  /** Relative to the block container at the same commit, including delegated endpoints. */
  readonly offset: Readonly<TPoint>;
};

export type TBlockAnchorView = Snapshot & {
  /** Calls the live child only while this control and the same model binding are current. */
  invoke(action: (anchor: Anchor) => void): void;
};

// GraphScene copies its listener map on subscription changes. Keep one entry for all mounted HTML anchors.
const observers = new WeakMap<Graph, { checks: Set<() => void>; stop: () => void }>();

function onFrame(graph: Graph, check: () => void): () => void {
  let group = observers.get(graph);
  if (!group) {
    const checks = new Set<() => void>();
    group = { checks, stop: graph.scene.onFrameEnd(() => checks.forEach((publish) => publish())) };
    observers.set(graph, group);
  }
  group.checks.add(check);
  return () => {
    if (group.checks.delete(check) && !group.checks.size) {
      group.stop();
      observers.delete(graph);
    }
  };
}

// null means the committed child has explicitly opted out of this level.
// Keep it distinct from undefined (the first owner frame has not arrived).
type Sample = Snapshot | null | undefined;
function sameGeometry(previous: Snapshot, position: Readonly<TPoint>, x: number, y: number): boolean {
  return (
    previous.position.x === position.x &&
    previous.position.y === position.y &&
    previous.offset.x === x &&
    previous.offset.y === y
  );
}

function read(graph: Graph, model: BlockState, id: TAnchor["id"], tags: TTagSet, previous?: Sample): Sample {
  const block = model.getViewComponent();
  if (!block?.isMounted() || !model.isAttached() || !model.getAnchorData(id)) return undefined;
  const anchor = block.getAnchor(id);
  if (anchor?.lod !== undefined && !anchor.isPresented) return null;
  // A read during a concurrent React render must not claim a port ahead of the owner's first layout.
  const position = anchor?.getPosition() ?? graph.connections.getPort(createAnchorPortId(model.id, id))?.getPoint();
  if (!position) return undefined;
  const x = position.x - (block.model.x | 0);
  const y = position.y - (block.model.y | 0);
  const props = anchor?.props;
  const state = anchor?.state;
  if (
    previous &&
    previous.anchor === anchor &&
    previous.props === props &&
    previous.state === state &&
    previous.tags === tags &&
    sameGeometry(previous, position, x, y)
  ) {
    return previous;
  }
  return { anchor, props, state, tags, position, offset: { x, y } };
}

// peekOf and the first subscription can supply separate maps for the same tags.
function sameTags(a: TTagSet, b: TTagSet): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [key, value] of a) {
    if (!b.has(key) || !Object.is(value, b.get(key))) return false;
  }
  return true;
}

const missing = { getSnapshot: () => undefined, subscribe: () => () => {} };

/** @internal The frame end follows both owner and child updates, including commits without a drawing change. */
function useAnchorSnapshot(graph: Graph, model: BlockState | undefined, id: TAnchor["id"]): Sample {
  const source = useMemo(() => {
    if (!model) return missing;
    const address = anchorEntityId(model.id, id);
    let tags = graph.scene.tags.peekOf("anchor", address);
    let snapshot = read(graph, model, id, tags);
    return {
      getSnapshot: () => snapshot,
      subscribe(notify: () => void) {
        // Subscribe only after React commits. Tag changes become visible with the other inputs of this frame.
        const stopTags = graph.scene.tags.$of("anchor", address).subscribe((next) => {
          if (!sameTags(tags, next)) tags = next;
        });
        const publish = () => {
          const next = read(graph, model, id, tags, snapshot);
          if (snapshot === next) return;
          snapshot = next;
          notify();
        };
        const stopFrame = onFrame(graph, publish);
        publish();
        return () => {
          stopFrame();
          stopTags();
        };
      },
    };
  }, [graph, model, id]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}

/**
 * Presents the graph's anchor in a separate HTML control, without duplicating its behavior or local state.
 * The port supplies a position before the scene creates its child. Use the current render's invoke for events.
 *
 * @example
 * const ref = useRef<HTMLButtonElement>(null);
 * const view = useBlockAnchorView(graph, anchor, ref);
 * return <button ref={ref} onClick={() => view?.invoke((a) => a.activate())}>Run</button>;
 */
export function useBlockAnchorView(
  graph: Graph,
  anchor: TAnchor,
  ref: RefObject<HTMLElement>
): TBlockAnchorView | undefined {
  // Follow membership, without replacing the subscription on edits or reorder.
  const model = useComputedSignal(() => {
    const owner = graph.blocks.getBlockState(anchor.blockId);
    return owner?.getAnchorData(anchor.id) ? owner : undefined;
  }, [graph, anchor.blockId, anchor.id]);
  const snapshot = useAnchorSnapshot(graph, model, anchor.id);
  const [generation, rebind] = useReducer((value: number) => value + 1, 0);
  // A card can re-render from the model before its owner's frame. Keep the published view stable until that
  // frame, except when React puts a different DOM node in the same ref. Never retarget the old callback.
  const binding = useMemo(() => {
    if (!snapshot || !model) return undefined;
    let node: HTMLElement | null | undefined;
    const view: TBlockAnchorView = {
      ...snapshot,
      invoke(action) {
        const current = snapshot.anchor;
        if (!current || !node?.isConnected || node !== ref.current || !model.isAttached()) return;
        if (
          (current.lod === undefined || (current.isPresented && current.isHitOnLevel(graph.scene.$level.peek()))) &&
          current.isEntityAvailable() &&
          model.getViewComponent()?.getAnchor(anchor.id) === current
        )
          action(current);
      },
    };
    return {
      view,
      attach() {
        if (node !== undefined && node !== ref.current) rebind();
        else node = ref.current;
      },
      detach() {
        node = undefined;
      },
    };
  }, [model, anchor.id, snapshot, ref, generation]);
  useLayoutEffect(() => {
    binding?.attach();
  });
  useLayoutEffect(() => binding?.detach, [binding]);
  return binding?.view;
}
