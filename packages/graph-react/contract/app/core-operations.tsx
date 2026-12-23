import { Graph, type TBlock } from "@gravity-ui/graph";
import { GraphBlock, useBlockState, useBlockAnchorData } from "@gravity-ui/graph-react";

export function reactCoreConsumer({ graph, block }: { graph: Graph; block: TBlock }) {
  const state = useBlockState(graph, block.id);
  const anchor = useBlockAnchorData(graph, { id: "anchor", blockId: block.id, type: "IN" });
  const selected: boolean | undefined = state?.isSelected();
  const view = anchor && state?.getViewComponent()?.getAnchor(anchor.id);
  void [selected, view];
  return (
    <GraphBlock graph={graph} block={block}>
      Block
    </GraphBlock>
  );
}
