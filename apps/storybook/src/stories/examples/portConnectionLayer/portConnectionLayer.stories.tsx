import React, { useEffect } from "react";

import { EAnchorType, Graph, TBlock, TPoint } from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";
import { GraphCanvas, useGraph, useLayer } from "@gravity-ui/graph-react";
import { ThemeProvider } from "@gravity-ui/uikit";
import type { Meta, StoryFn } from "@storybook/react-webpack5";

import { BlockStory } from "../../main/Block";

import { ConditionalPortBlock, PortBasedBlock } from "./portBlocks";

import "@gravity-ui/uikit/styles/styles.css";

const generatePortBlocks = (): TBlock[] => {
  return [
    {
      id: "port-block-1",
      name: "Port Block 1",
      x: 100,
      y: 100,
      width: 200,
      height: 400,
      is: "port-based-block",
      anchors: [
        { id: "port-block-1/input-1", blockId: "port-block-1", type: EAnchorType.IN },
        { id: "port-block-1/input-2", blockId: "port-block-1", type: EAnchorType.IN },
        { id: "port-block-1/output-1", blockId: "port-block-1", type: EAnchorType.OUT },
      ],
    },
    {
      id: "port-block-2",
      name: "Port Block 2",
      x: 400,
      y: 100,
      width: 200,
      height: 400,
      is: "port-based-block",
      anchors: [
        { id: "port-block-2/input-1", blockId: "port-block-2", type: EAnchorType.IN },
        { id: "port-block-2/output-1", blockId: "port-block-2", type: EAnchorType.OUT },
        { id: "port-block-2/output-2", blockId: "port-block-2", type: EAnchorType.OUT },
      ],
    },
    {
      id: "port-block-3",
      name: "Port Block 3",
      x: 700,
      y: 100,
      width: 200,
      height: 400,
      is: "port-based-block",
      anchors: [
        { id: "port-block-3/input-1", blockId: "port-block-3", type: EAnchorType.IN },
        { id: "port-block-3/input-2", blockId: "port-block-3", type: EAnchorType.IN },
        { id: "port-block-3/output-1", blockId: "port-block-3", type: EAnchorType.OUT },
      ],
    },
    {
      id: "conditional-block-1",
      name: "Conditional Block 1",
      x: 100,
      y: 600,
      width: 200,
      height: 400,
      is: "conditional-port-block",
      anchors: [
        { id: "conditional-block-1/input-1", blockId: "conditional-block-1", type: EAnchorType.IN },
        { id: "conditional-block-1/output-1", blockId: "conditional-block-1", type: EAnchorType.OUT },
      ],
    },
    {
      id: "conditional-block-2",
      name: "Conditional Block 2",
      x: 400,
      y: 600,
      width: 200,
      height: 400,
      is: "conditional-port-block",
      anchors: [
        { id: "conditional-block-2/input-1", blockId: "conditional-block-2", type: EAnchorType.IN },
        { id: "conditional-block-2/output-1", blockId: "conditional-block-2", type: EAnchorType.OUT },
      ],
    },
  ];
};

// Icon for creating connections
const createIcon = {
  path: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  fill: "#FFD700",
  width: 24,
  height: 24,
  viewWidth: 24,
  viewHeight: 24,
};

// Icon for connection point
const pointIcon = {
  path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8z",
  fill: "#4CAF50",
  stroke: "#FFFFFF",
  width: 24,
  height: 24,
  viewWidth: 24,
  viewHeight: 24,
};

// Function for drawing connection line
const drawLine = (start: TPoint, end: TPoint) => {
  const path = new Path2D();
  path.moveTo(start.x, start.y);
  path.lineTo(end.x, end.y);
  return {
    path,
    style: {
      color: "#4CAF50",
      dash: [],
    },
  };
};

const GraphApp = () => {
  const { graph, setEntities, start, zoomTo } = useGraph({
    settings: {
      useBlocksAnchors: true,
      blockComponents: {
        "port-based-block": PortBasedBlock,
        "conditional-port-block": ConditionalPortBlock,
      },
    },
  });

  useEffect(() => {
    setEntities({
      blocks: generatePortBlocks(),
    });
    start();
    zoomTo("center", { padding: 300 });
  }, [graph]);

  useLayer(graph, ConnectionEditingLayer, { createIcon, point: pointIcon, drawLine, searchRadius: 30 });

  const renderBlock = (graphInstance: Graph, block: TBlock) => {
    return <BlockStory graph={graphInstance} block={block} />;
  };

  return (
    <ThemeProvider theme="light">
      <GraphCanvas graph={graph} className="graph-canvas" renderBlock={renderBlock} />
    </ThemeProvider>
  );
};

const meta: Meta = {
  title: "Examples/ConnectionEditingLayer/Ports",
  component: GraphApp,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        story:
          "On touch, swipe an unselected block to pan. Tap it, then drag to move it. Drag a port to connect blocks.",
      },
    },
  },
};

export default meta;

export const Default: StoryFn = () => <GraphApp />;
