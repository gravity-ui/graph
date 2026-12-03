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

/**
 * Optimized comparison using Set instead of map.sort + lodash.isEqual
 * For proof that Set is faster than map.sort + lodash.isEqual run `node benchmarks/blocklist-comparison.bench.js`
 *
 * Note: lodash.isEqual is more memory-efficient for large lists, but we expect no more than 100 blocks
 * in detailed view, where Set-based comparison significantly outperforms map.sort + lodash.isEqual
 */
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

export const BlocksList = memo(function BlocksList({ renderBlock, graphObject }: TBlockListProps) {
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

  return (
    <div>
      {graphState === GraphState.READY &&
        blockStates.map((blockState) => {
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
