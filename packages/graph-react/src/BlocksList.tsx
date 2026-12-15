import React, { memo, startTransition, useEffect, useLayoutEffect, useRef, useState } from "react";

import { BlockState, CanvasBlock, Graph, GraphState, TBlock, entityKey } from "@gravity-ui/graph";

import { useSignal } from "./hooks";
import { useSceneChange } from "./hooks/useSceneChange";
import { useCompareState } from "./utils/hooks/useCompareState";
import { useFn } from "./utils/hooks/useFn";

export type TRenderBlockFn = <T extends TBlock>(graphObject: Graph, block: T) => React.JSX.Element;

export type TBlockListProps = {
  graphObject: Graph;
  renderBlock: TRenderBlockFn;
  /**
   * Keep the relative DOM order of retained keys when the list changes. Defaults to false.
   * Use with independently stacked cards (GraphBlock). Tab order may depend on the pan path.
   */
  preserveBlockDomOrder?: boolean;
};

export type TBlockProps = {
  blockState: BlockState<TBlock>;
  graphObject: Graph;
  renderBlock: <T extends TBlock>(graphObject: Graph, block: T, blockState: BlockState<T>) => React.JSX.Element;
};

export const Block: React.FC<TBlockProps> = memo((props: TBlockProps) => {
  const block = useSignal(props.blockState.$state);

  if (!block) return null;

  return props.renderBlock(props.graphObject, block, props.blockState);
});

/** Preparation of the views that take over at the detailed level. */
type TRenderHandover = {
  /** Whether a list was requested for this handover and is awaiting commit. */
  waitsForList: boolean;
  readonly finish: () => void;
};

const hasBlockListChanged = (newStates: BlockState<TBlock>[], oldStates: BlockState<TBlock>[]): boolean => {
  if (newStates === oldStates) return false;
  if (newStates.length !== oldStates.length) return true;

  // A deleted block can return under the same id with a different state and subscriptions.
  const previous = new Set(oldStates);
  return newStates.some((state) => !previous.has(state));
};

/**
 * A viewport query reports membership in spatial index traversal order. Keep the mounted keys in DOM order,
 * but take their current states (a delete and add can reuse the key). Keep entering keys at their query indices.
 * GraphBlock uses the scene rank for stacking, independently of sibling order.
 */
function preserveMountedOrder(mounted: readonly BlockState[], next: BlockState[]): BlockState[] {
  if (!mounted.length || !next.length) return next;
  const incoming = new Map<BlockState["id"], BlockState>();
  for (const state of next) incoming.set(state.id, state);
  if (incoming.size !== next.length) return next;
  const retained: BlockState[] = [];
  for (const { id } of mounted) {
    const current = incoming.get(id);
    if (current) {
      retained.push(current);
      incoming.delete(id);
    }
  }
  // Only entering keys remain in incoming. Fill the other slots with the current states in mounted order.
  let index = 0;
  return next.map((state) => (incoming.has(state.id) ? state : retained[index++]));
}

export const BlocksList = memo(function BlocksList({
  renderBlock,
  graphObject,
  preserveBlockDomOrder,
}: TBlockListProps) {
  const [blockStates, setBlockStates] = useState<BlockState<TBlock>[]>([]);
  const [graphState, setGraphState] = useCompareState(graphObject.state);
  /** The list last asked for: the scene change compares the blocks in view with it. */
  const requestedStates = useRef(blockStates);
  const committedStates = useRef(blockStates);
  const renderHandover = useRef<TRenderHandover | undefined>(undefined);

  const finishHandover = useFn((): void => {
    const handover = renderHandover.current;
    renderHandover.current = undefined;
    handover?.finish();
  });

  useLayoutEffect(() => {
    const unsubscribe = graphObject.scene.onLevelRenderHandover((level, begin) => {
      finishHandover();
      if (level !== "detailed") return;
      const handover: TRenderHandover = {
        waitsForList: false,
        finish: begin(() => {
          if (renderHandover.current === handover) renderHandover.current = undefined;
        }),
      };
      renderHandover.current = handover;
    });
    return () => {
      unsubscribe();
      finishHandover();
    };
  }, [graphObject, finishHandover]);

  useSceneChange(graphObject, () => {
    // The blocks in view, whether or not the level hits them: a class's `hitLevels` decide targeting, not HTML.
    const next: BlockState<TBlock>[] = [];
    if (graphObject.scene.$level.value === "detailed") {
      const states = graphObject.rootStore.blocksList.$blocksMap.peek();
      for (const component of graphObject.getComponentsInViewport([CanvasBlock])) {
        const state = states.get(component.connectedState.id);
        if (state) next.push(state);
      }
    }
    const handover = renderHandover.current;
    if (!hasBlockListChanged(next, requestedStates.current)) {
      // A second entry can ask for the same list while the previous entry's render is still pending.
      if (handover && !handover.waitsForList) {
        handover.waitsForList = hasBlockListChanged(requestedStates.current, committedStates.current);
        if (!handover.waitsForList) finishHandover();
      }
      return;
    }
    // The handover waits for the first requested list. A newer list cancels that preparation.
    if (handover?.waitsForList) finishHandover();
    else if (handover) handover.waitsForList = true;
    requestedStates.current = next;
    // The scene still draws these blocks until their HTML commits. React can yield to camera and input
    // while preparing the first detailed list. Removing an old list stays urgent.
    if (handover && next.length) startTransition(() => setBlockStates(next));
    else setBlockStates(next);
  });

  // After a commit: the views' effects ran before this one (children first), so their holds are taken.
  useEffect(() => {
    committedStates.current = blockStates;
    if (renderHandover.current && !hasBlockListChanged(requestedStates.current, blockStates)) finishHandover();
  }, [blockStates, finishHandover]);

  useEffect(() => {
    setGraphState(graphObject.state);

    return graphObject.on("state-change", (event) => {
      if (event.state !== GraphState.READY) finishHandover();
      setGraphState(event.state);
    });
  }, [graphObject, finishHandover, setGraphState]);

  // A pan and a detailed transition can be requested together but commit separately. Derive the
  // order in React so each render sees the last committed list and skips superseded requests.
  const [order, setOrder] = useState<{ query: BlockState[]; states: BlockState[] }>();
  if (preserveBlockDomOrder && order?.query !== blockStates) {
    setOrder({ query: blockStates, states: preserveMountedOrder(order?.states ?? [], blockStates) });
    return null;
  }
  // When the option is turned off, switch back to query order on the next list change.
  if (!preserveBlockDomOrder && order && order.query !== blockStates) {
    setOrder(undefined);
    return null;
  }
  const states = order?.states ?? blockStates;

  return (
    <div>
      {graphState === GraphState.READY &&
        states.map((blockState) => {
          return (
            <Block
              key={entityKey("block", blockState.id)}
              renderBlock={renderBlock}
              graphObject={graphObject}
              blockState={blockState}
            />
          );
        })}
    </div>
  );
});
