import type { TConnection } from "@gravity-ui/graph";

import { createActionBlock } from "./generateLayout";
import type { TGravityActionBlockWithAnchors } from "./generateLayout";

const layouts = {
  "1000": { columns: 40, rows: 25, stepX: 222, stepY: 158, stagger: 60 },
  "10000": { columns: 100, rows: 100, stepX: 250, stepY: 176, stagger: 68 },
};

export type LayoutSize = keyof typeof layouts;

// Adjacent columns share a main route and a few branches to the next closest row.
export function denseLayout(size: LayoutSize) {
  const { columns, rows, stepX, stepY, stagger } = layouts[size];
  const blocks: TGravityActionBlockWithAnchors[] = [];
  const connections: TConnection[] = [];
  function connect(from: TGravityActionBlockWithAnchors, to: TGravityActionBlockWithAnchors) {
    connections.push({
      sourceBlockId: from.id,
      sourceAnchorId: from.anchors[1].id,
      targetBlockId: to.id,
      targetAnchorId: to.anchors[0].id,
    });
  }

  let previous: TGravityActionBlockWithAnchors[] = [];
  for (let column = 0; column < columns; column++) {
    const shift = column % 2 ? stagger : 0;
    const current: TGravityActionBlockWithAnchors[] = [];
    for (let row = 0; row < rows; row++) {
      const block = createActionBlock(column * stepX, row * stepY + shift, blocks.length + 1);
      const source = previous[row];
      const branch = previous[row + (shift ? 1 : -1)];
      if (source) connect(source, block);
      if (branch && (row + column) % 4 === 0) connect(branch, block);
      current.push(block);
      blocks.push(block);
    }
    previous = current;
  }
  // The graph's spatial index is not populated until its first update.
  const bounds = {
    x: 0,
    y: 0,
    width: (columns - 1) * stepX + blocks[0].width,
    height: (rows - 1) * stepY + stagger + blocks[0].height,
  };
  return { blocks, connections, bounds };
}
