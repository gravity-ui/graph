import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";

import type { TMouseWheelBehavior } from "@gravity-ui/graph";
import {
  ECanDrag,
  EWheelIntent,
  Graph,
  GraphState,
  TBlock,
  createWheelIntentResolver,
  defaultResolveWheelIntent,
} from "@gravity-ui/graph";
import { GraphBlock, GraphCanvas, HookGraphParams, useGraph, useGraphEvent } from "@gravity-ui/graph-react";
import { Flex, Text, ThemeProvider } from "@gravity-ui/uikit";
import type { Meta, StoryObj } from "@storybook/react-webpack5";

import { useFn } from "../../../useFn";

import "@gravity-ui/uikit/styles/styles.css";

const GRAPH_SETTINGS: NonNullable<HookGraphParams["settings"]> = {
  canDrag: ECanDrag.ALL,
  showConnectionArrows: false,
  scaleFontSize: 1,
  useBezierConnections: true,
  useBlocksAnchors: true,
  showConnectionLabels: false,
};

const INTENT_LABEL: Record<EWheelIntent, string> = {
  [EWheelIntent.Pan]: "Pan",
  [EWheelIntent.Zoom]: "Zoom",
  [EWheelIntent.PassThrough]: "Pass through to page",
};

type MouseWheelBehaviorStoryProps = {
  wheelPolicy: "default" | TMouseWheelBehavior;
};

function GraphWithMouseWheelBehaviorScroll({ wheelPolicy }: MouseWheelBehaviorStoryProps) {
  const [resolvedWheelIntent, setResolvedWheelIntent] = useState<EWheelIntent | null>(null);
  const graphParams = useMemo<HookGraphParams>(() => {
    const resolve =
      wheelPolicy === "default"
        ? defaultResolveWheelIntent
        : createWheelIntentResolver({ mouseWheelBehavior: wheelPolicy });

    return {
      settings: {
        ...GRAPH_SETTINGS,
        camera: {
          wheel: {
            resolveIntent: (event) => {
              const intent = resolve(event);
              setResolvedWheelIntent(intent);
              return intent;
            },
          },
        },
      },
    };
  }, [wheelPolicy]);
  const { graph, setEntities, start } = useGraph(graphParams);

  useEffect(() => {
    setResolvedWheelIntent(null);
  }, [wheelPolicy]);

  useGraphEvent(graph, "state-change", ({ state }) => {
    if (state === GraphState.ATTACHED) {
      start();
      graph.zoomTo("center", { padding: 300 });
    }
  });

  useLayoutEffect(() => {
    setEntities({
      blocks: [
        {
          x: 265,
          y: 334,
          width: 200,
          height: 160,
          id: "Left",
          is: "Block",
          name: "Left block",
          anchors: [],
        },
        {
          x: 565,
          y: 234,
          width: 200,
          height: 160,
          id: "Right",
          is: "Block",
          name: "Right block",
          anchors: [],
        },
      ],
      connections: [
        {
          sourceBlockId: "Left",
          targetBlockId: "Right",
        },
      ],
    });
  }, [setEntities]);

  const renderBlockFn = useFn((g: Graph, block: TBlock) => {
    return (
      <GraphBlock graph={g} block={block}>
        {block.id.toLocaleString()}
      </GraphBlock>
    );
  });

  return (
    <ThemeProvider theme={"light"}>
      <Flex direction={"column"} style={{ height: "100vh" }}>
        <Flex
          direction={"column"}
          gap={2}
          style={{
            flexShrink: 0,
            padding: "12px 16px",
            borderBottom: "1px solid var(--g-color-line-generic)",
            background: "var(--g-color-base-background)",
          }}
        >
          <Text variant={"body-2"}>
            {wheelPolicy === "default"
              ? "Scroll to pan. Hold Ctrl or Cmd while scrolling to zoom."
              : `Heuristic resolver · mouse wheel: ${wheelPolicy}`}
          </Text>
          <Text variant={"body-2"} color={"secondary"}>
            <strong>Resolved wheel intent</strong>{" "}
            {resolvedWheelIntent === null ? (
              "scroll over the canvas with a mouse or trackpad"
            ) : (
              <strong>{INTENT_LABEL[resolvedWheelIntent]}</strong>
            )}
          </Text>
        </Flex>
        <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
          <GraphCanvas graph={graph} renderBlock={renderBlockFn} />
        </div>
      </Flex>
    </ThemeProvider>
  );
}

const meta: Meta<typeof GraphWithMouseWheelBehaviorScroll> = {
  title: "Examples/MouseWheelBehaviorScroll",
  component: GraphWithMouseWheelBehaviorScroll,
  parameters: {
    layout: "fullscreen",
  },
  argTypes: {
    wheelPolicy: {
      control: "select",
      options: ["default", "zoom", "scroll"],
      description: "Choose the graph default or the heuristic resolver's mouse wheel behavior.",
    },
  },
  args: {
    wheelPolicy: "default",
  },
};

export default meta;

type Story = StoryObj<typeof GraphWithMouseWheelBehaviorScroll>;

export const Default: Story = {};
