import React, { useEffect, useMemo, useRef, useState } from "react";

import { Anchor, EAnchorType } from "@gravity-ui/graph";
import type { Graph, TAnchor, TBlock, TSceneRenderer } from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";
import type {
  IPortConnectionMeta,
  TConnectionAllowedContext,
  TConnectionStartContext,
} from "@gravity-ui/graph-connection-editing";
import { GraphCanvas, useGraph, useGraphEvent, useLayer, useSignal } from "@gravity-ui/graph-react";
import { Button, SegmentedRadioGroup, ThemeProvider } from "@gravity-ui/uikit";
import type { Meta, StoryObj } from "@storybook/react-webpack5";
import { useArgs } from "storybook/preview-api";

import { ActionBlock, actionBlockRules } from "./ActionBlock";
import { ActionBlockHtml } from "./ActionBlock/ActionBlockHtml";
import { GraphSettings } from "./Settings";
import { Toolbox } from "./Toolbox";
import { denseLayout } from "./denseLayout";
import type { LayoutSize } from "./denseLayout";
import { GravityActionBlockIS, createActionBlock } from "./generateLayout";
import { playgroundConfig } from "./playgroundConfig";

import "./Playground.css";
import "./dense.css";

const overviewScale = 0.48;
const snapRadius = 40;

class PlaygroundAnchor extends Anchor {
  public static compatible({ sourcePort, targetPort }: TConnectionAllowedContext) {
    const source = sourcePort.owner;
    const target = targetPort.owner;
    return (
      source instanceof PlaygroundAnchor &&
      target instanceof PlaygroundAnchor &&
      source.model.blockId !== target.model.blockId &&
      source.model.type !== target.model.type &&
      target.isHitOnLevel(target.context.graph.scene.$level.peek())
    );
  }

  private static readonly rule: IPortConnectionMeta = {
    snappable: true,
    // Limit the magnetic area on screen and keep it smaller than half the gap between columns.
    snapCondition: ({ targetPort, distance }) =>
      targetPort.owner instanceof PlaygroundAnchor &&
      distance <= snapRadius &&
      targetPort.owner.context.graph.cameraService.getAbsolute(distance) <= 20,
  };

  protected override onMount() {
    this.port.updatePort({ meta: { [ConnectionEditingLayer.PortMetaKey]: PlaygroundAnchor.rule } });
  }
}

class DenseBlock extends ActionBlock {
  protected override describeAnchor() {
    return PlaygroundAnchor.create({});
  }

  public override getAnchorPosition(anchor: TAnchor) {
    return { x: anchor.type === EAnchorType.OUT ? this.model.width : 0, y: this.model.height / 2 };
  }
}

class AllAnchorsBlock extends DenseBlock {
  protected override shouldCreateAnchors() {
    return true;
  }
}

class LodBlock extends DenseBlock {
  protected override describeAnchor() {
    return PlaygroundAnchor.create({}, { lod: ["schematic", "detailed"] });
  }
}

// Keep the same ports and edge geometry for the baseline, including at HTML zoom.
class PortsOnlyBlock extends DenseBlock {
  protected override shouldCreateAnchors() {
    return false;
  }

  public override renderHTML() {
    return <ActionBlockHtml graph={this.context.graph} block={{ ...this.model, anchors: [] }} />;
  }
}

const blockTypes = {
  none: PortsOnlyBlock,
  lazy: DenseBlock,
  lod: LodBlock,
  all: AllAnchorsBlock,
};

interface PlaygroundArgs {
  renderer: TSceneRenderer;
  anchorMode: keyof typeof blockTypes;
  size: LayoutSize;
}

function renderBlock(graph: Graph, model: TBlock) {
  const block = graph.getBlockComponent(model.id);
  return block instanceof DenseBlock ? block.renderHTML() : <></>;
}

interface ToolbarProps {
  graph: Graph;
  size: LayoutSize;
  setSize: (size: LayoutSize) => void;
}

function Toolbar({ graph, size, setSize }: ToolbarProps) {
  const blocks = useSignal(graph.blocks.$blocks);
  const links = useSignal(graph.connections.$connections);
  const active = useSignal(graph.scene.$renderer);
  const [target, setTarget] = useState<string>();
  useGraphEvent(graph, "connection-create-hover", ({ targetBlockId }) => {
    setTarget(targetBlockId === undefined ? undefined : graph.blocks.getBlock(targetBlockId)?.name);
  });
  useGraphEvent(graph, "connection-create-drop", () => setTarget(undefined));
  useGraphEvent(graph, "connection-create-cancel", () => setTarget(undefined));

  return (
    <header data-renderer={active}>
      <div className="dense-summary">
        <strong>Playground</strong>
        <SegmentedRadioGroup
          size="m"
          value={size}
          aria-label="Размер графа"
          options={[
            { value: "1000", content: "1 000" },
            { value: "10000", content: "10 000" },
          ]}
          onUpdate={setSize}
        />
        <span data-testid="blocks">{blocks.length.toLocaleString("ru-RU")} блоков</span>
        <span data-testid="links">{links.length.toLocaleString("ru-RU")} связей</span>
      </div>
      <div className="dense-actions">
        <Button size="m" onClick={() => graph.zoom({ scale: overviewScale })}>
          Схема
        </Button>
        <Button size="m" onClick={() => graph.zoom({ scale: 1 })}>
          Детали
        </Button>
      </div>
      {target && <output className="dense-snap">Притяжение · {target}</output>}
    </header>
  );
}

const editing = {
  searchRadius: snapRadius,
  canStart: ({ sourceComponent }: TConnectionStartContext) => sourceComponent instanceof PlaygroundAnchor,
  isConnectionAllowed: PlaygroundAnchor.compatible,
  lineDash: [6, 4],
};

function DensePlayground({ size, setSize, renderer, anchorMode }: PlaygroundArgs & Pick<ToolbarProps, "setSize">) {
  const settings = useMemo(
    () => ({
      ...playgroundConfig.settings,
      renderer,
      blockComponents: { [GravityActionBlockIS]: blockTypes[anchorMode] },
    }),
    [anchorMode, renderer]
  );
  const { graph, setEntities, start } = useGraph({ ...playgroundConfig, settings });
  const nextId = useRef(0);
  useLayer(graph, ConnectionEditingLayer, editing);

  useEffect(() => graph.scene.styles.add(actionBlockRules), [graph]);

  useEffect(() => {
    const { blocks, connections, bounds } = denseLayout(size);
    nextId.current = blocks.length;
    setEntities({ blocks, connections });
    start();
    const scale = overviewScale;
    const center = graph.cameraService.getXYRelativeCenterDimensions(bounds, scale);
    graph.cameraService.set({ ...center, scale });
  }, [graph, setEntities, start, size]);

  // Keep the Playground gesture for adding a neighbour when the drop is on unoccupied canvas.
  useGraphEvent(graph, "connection-create-drop", ({ sourcePort, targetPort, point }) => {
    const source = sourcePort.owner;
    if (targetPort || !(source instanceof PlaygroundAnchor) || graph.getElementOverPoint(point, [PlaygroundAnchor])) {
      return;
    }
    const reverse = source.model.type === EAnchorType.IN;
    const block = createActionBlock(point.x, point.y, nextId.current + 1);
    if (reverse) block.x -= block.width;
    block.y -= block.height / 2;
    if (graph.getElementsOverRect(block, [DenseBlock]).length) return;
    nextId.current++;
    graph.api.addBlock(block);
    const from = reverse ? block.anchors[1] : source.model;
    const to = reverse ? source.model : block.anchors[0];
    graph.api.addConnection({
      sourceBlockId: from.blockId,
      sourceAnchorId: from.id,
      targetBlockId: to.blockId,
      targetAnchorId: to.id,
    });
  });

  return (
    <ThemeProvider theme="dark">
      <section
        className="dense-playground"
        data-anchor-mode={anchorMode}
        aria-label="Граф операций"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Backspace" || event.key === "Delete") {
            event.preventDefault();
            graph.api.deleteSelected();
          }
        }}
      >
        <Toolbar graph={graph} size={size} setSize={setSize} />
        <div className="dense-stage">
          <div className="graph-tools">
            <Toolbox graph={graph} className="graph-tools-zoom button-group" />
            <GraphSettings className="graph-tools-settings" graph={graph} />
          </div>
          <GraphCanvas graph={graph} renderBlock={renderBlock} />
        </div>
      </section>
    </ThemeProvider>
  );
}

export default {
  title: "Playground",
  parameters: { layout: "fullscreen" },
  args: { renderer: "canvas", anchorMode: "lod" },
  argTypes: {
    renderer: {
      name: "Рендерер",
      options: ["canvas", "webgl"],
      control: { type: "inline-radio", labels: { canvas: "Canvas2D", webgl: "WebGL" } },
    },
    anchorMode: {
      name: "Создание якорей",
      options: Object.keys(blockTypes),
      control: {
        type: "inline-radio",
        labels: { none: "Только порты", lazy: "При показе", lod: "options.lod", all: "Все сразу" },
      },
    },
    size: {
      name: "Блоков",
      options: ["1000", "10000"],
      control: { type: "inline-radio", labels: { "1000": "1 000", "10000": "10 000" } },
    },
  },
  render: function PlaygroundStory(args) {
    const [, updateArgs] = useArgs<PlaygroundArgs>();
    // A new scene prevents a previously visited region from warming up another mode.
    return <DensePlayground key={args.anchorMode} {...args} setSize={(size) => updateArgs({ size })} />;
  },
} satisfies Meta<PlaygroundArgs>;

export const Dense: StoryObj<PlaygroundArgs> = { name: "1 000 блоков · плотная раскладка", args: { size: "1000" } };
export const Large: StoryObj<PlaygroundArgs> = { name: "10 000 блоков", args: { size: "10000" } };
