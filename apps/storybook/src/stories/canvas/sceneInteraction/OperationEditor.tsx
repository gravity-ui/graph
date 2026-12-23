import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  Anchor,
  BlockConnection,
  CanvasBlock,
  Component,
  ECanDrag,
  bezierGeometry,
  hoveredTag,
  selectedTag,
} from "@gravity-ui/graph";
import type {
  ChildDescriptor,
  ChildInputs,
  ComponentProps,
  Graph,
  TAnchor,
  TAnchorProps,
  TBlock,
  TBlockProps,
  TPoint,
  TScenePrimitive,
  TSceneRenderer,
} from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";
import type {
  IPortConnectionMeta,
  TConnectionAllowedContext,
  TConnectionStartContext,
} from "@gravity-ui/graph-connection-editing";
import { GraphBlock, GraphCanvas, useBlockAnchorView, useGraph, useLayer, useSignal } from "@gravity-ui/graph-react";

import { CommentLayer, SceneCommentLayer } from "./CommentLayer";

export class OperationAnchor extends Anchor<{ size: number }, { count: number }> {
  // A metadata override can make the dot as wide as 22 world units.
  public static override LOOK_EXTENT = 13.5;
  public override state = { count: 0 };

  public static canStart({ sourceComponent }: TConnectionStartContext): boolean {
    return sourceComponent instanceof OperationAnchor;
  }

  public static compatible({ sourcePort, targetPort }: TConnectionAllowedContext): boolean {
    const source = sourcePort.owner;
    const target = targetPort.owner;
    return (
      source instanceof OperationAnchor &&
      target instanceof OperationAnchor &&
      source.model.blockId !== target.model.blockId &&
      source.model.type !== target.model.type &&
      source.model.id === target.model.id
    );
  }

  protected override onMount(): void {
    const rule: IPortConnectionMeta = { snappable: true, snapCondition: OperationAnchor.compatible };
    this.port.updatePort({ meta: { [ConnectionEditingLayer.PortMetaKey]: rule } });
  }

  public override activate(): void {
    this.setState(({ count }) => ({ count: count + 1 }));
    super.activate();
  }

  // The label reads count. Hover and selection are styled by tags.
  protected override shouldRebuildDrawing(
    prev: ChildInputs<{ count: number }, TAnchorProps, TAnchor>,
    next: ChildInputs<{ count: number }, TAnchorProps, TAnchor>
  ): boolean {
    return prev.props.size !== next.props.size || prev.props.lineWidth !== next.props.lineWidth;
  }

  protected override detailed(): readonly TScenePrimitive[] {
    const pin = this.schematic();
    if (!this.lod) return pin;
    // Keep the label inside the pin even in compact mode. HTML takes over this whole drawing.
    const { size } = this.props;
    const font = Math.round(size * 0.7);
    return [
      ...pin,
      {
        kind: "text",
        x: -size / 2,
        y: -size / 2,
        width: size,
        height: size,
        family: "sans-serif",
        text: this.model.id === "main" ? "А" : "Б",
        size: font,
        lineHeight: font,
        color: "#fff",
        align: "center",
        verticalAlign: "middle",
      },
    ];
  }
}

export class SquareAnchor extends OperationAnchor {
  protected override schematic(): readonly TScenePrimitive[] {
    const { size, lineWidth } = this.props;
    const box = { kind: "rect", x: -size / 2, y: -size / 2, width: size, height: size } as const;
    return [
      { ...box, part: "anchor" },
      { ...box, part: "border", border: { width: lineWidth + 3 } },
    ];
  }
}

export const button = { x: 16, y: 106, width: 86, height: 32 };

export class RunButton extends Component<ComponentProps, { runs: number }> {
  public override readonly cursor = "pointer";
  public override state = { runs: 0 };

  public run(): void {
    this.setState(({ runs }) => ({ runs: runs + 1 }));
  }

  protected override onClick(event: import("@gravity-ui/graph").Click): void {
    event.stopPropagation();
    event.preventDefault();
    this.run();
  }

  protected override minimalistic(): readonly TScenePrimitive[] {
    return [];
  }

  protected override schematic(): readonly TScenePrimitive[] {
    return [
      { kind: "rect", ...button, radius: 6, fill: "#1954bf" },
      {
        kind: "text",
        ...button,
        family: "sans-serif",
        text: `Пуск · ${this.state.runs}`,
        size: 14,
        lineHeight: 18,
        color: "#fff",
        align: "center",
        verticalAlign: "middle",
      },
    ];
  }
}

type Operation = TBlock<{ square?: boolean; extraOnScheme?: boolean; anchorsMeta?: Record<string, { size: number }> }>;
type Local = { compact: boolean };
export type Inputs = ChildInputs<Local, TBlockProps, Operation>;

export class OperationBlock extends CanvasBlock<Operation, Local> {
  public override state = { compact: false };

  public toggleCompact(): void {
    this.setState(({ compact }) => ({ compact: !compact }));
  }

  public override getAnchorPosition(anchor: TAnchor): TPoint {
    return {
      x: anchor.type === "OUT" ? this.model.width + 18 : -18,
      y: this.constants.block.HEAD_HEIGHT + 12 + (anchor.index ?? 0) * (this.state.compact ? 32 : 44),
    };
  }

  protected override describeAnchor(anchor: TAnchor) {
    const size = this.state.compact ? 14 : this.model.meta?.anchorsMeta?.[anchor.id]?.size ?? 18;
    return this.model.meta?.square ? SquareAnchor.create({ size }) : OperationAnchor.create({ size });
  }

  protected override shouldUpdateChildren(prev: Inputs, next: Inputs): boolean {
    return (
      prev.state.compact !== next.state.compact ||
      prev.model.anchors !== next.model.anchors ||
      prev.model.meta?.anchorsMeta !== next.model.meta?.anchorsMeta ||
      prev.model.meta?.square !== next.model.meta?.square
    );
  }

  protected override updateChildren(): ChildDescriptor[] {
    if (this.state.compact || this.props.id !== "read") return [];
    return [RunButton.create({}, { key: "run" })];
  }

  protected override detailed(): readonly TScenePrimitive[] {
    return this.schematic();
  }
}

export class OperationConnection extends BlockConnection {
  public static override geometry = bezierGeometry;
}

/** Place the label beside the real graph target. The dot itself stays available for taps and drags. */
function AnchorLabel({ graph, anchor }: { graph: Graph; anchor: TAnchor }): React.JSX.Element | null {
  const labelRef = useRef<HTMLButtonElement>(null);
  const view = useBlockAnchorView(graph, anchor, labelRef);
  if (!view) return null;
  const live = view.anchor;
  const out = anchor.type === "OUT";
  const name = anchor.id === "main" ? "А" : "Б";
  const count = live instanceof OperationAnchor ? live.state.count : 0;
  const selected = view.tags.has(selectedTag);
  const size = view.props?.size ?? 18;
  return (
    <div
      style={{
        position: "absolute",
        left: `calc(${view.position.x}px - var(--graph-block-geometry-x, 0px) - var(--graph-block-wrapper-border))`,
        top: `calc(${view.position.y}px - var(--graph-block-geometry-y, 0px) - var(--graph-block-wrapper-border))`,
      }}
    >
      <span
        aria-hidden
        data-port={`${anchor.blockId}-${anchor.id}`}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: size,
          height: size,
          background: "#1954bf",
          borderRadius: live instanceof SquareAnchor ? 0 : "50%",
          outline: selected ? "3px solid #ffb13b" : undefined,
          transform: `translate(-50%, -50%) scale(${view.tags.has(hoveredTag) ? 1.2 : 1})`,
        }}
      />
      <button
        type="button"
        ref={labelRef}
        aria-label={`${out ? "Выход" : "Вход"} ${name}`}
        aria-pressed={selected}
        disabled={!live}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => view.invoke((current) => current.activate())}
        style={{
          position: "absolute",
          [out ? "right" : "left"]: 30,
          top: -13,
          width: 64,
          height: 26,
          border: 0,
          borderRadius: 6,
          color: "#163e73",
          background: selected ? "#ffeeb5" : "#eaf2ff",
          cursor: "pointer",
        }}
      >
        {name} · {count}
      </button>
    </div>
  );
}

function RunControl({ graph }: { graph: Graph }): React.JSX.Element | null {
  const child = () => graph.blocks.getBlockState("read")?.getViewComponent()?.getChild("run");
  const subscribe = useCallback((notify: () => void) => graph.scene.onFrameEnd(notify), [graph]);
  const state = useSyncExternalStore(subscribe, () => {
    const control = child();
    return control instanceof RunButton && (!control.lod || control.isPresented) ? control.state : undefined;
  });
  const control = child();
  if (!state || !(control instanceof RunButton)) return null;
  return (
    <button
      type="button"
      aria-label="Запустить Чтение"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => {
        if (control === child() && (!control.lod || control.isPresented)) control.run();
      }}
      style={{
        position: "absolute",
        left: `calc(${button.x}px - var(--graph-block-wrapper-border))`,
        top: `calc(${button.y}px - var(--graph-block-wrapper-border))`,
        width: button.width,
        height: button.height,
        border: 0,
        borderRadius: 6,
        color: "#fff",
        background: "#1954bf",
        cursor: "pointer",
      }}
    >
      Пуск · {state.runs}
    </button>
  );
}

export function renderCard(graph: Graph, block: TBlock): React.JSX.Element {
  return (
    <GraphBlock graph={graph} block={block}>
      <div
        style={{ position: "relative", height: "100%", boxShadow: "inset 0 0 0 2px var(--graph-block-border-color)" }}
      >
        <strong style={{ display: "block", padding: 18 }}>{block.name}</strong>
        {block.id === "read" && <RunControl graph={graph} />}
        {block.anchors?.map((anchor) => <AnchorLabel key={anchor.id} graph={graph} anchor={anchor} />)}
      </div>
    </GraphBlock>
  );
}

export function operation(id: string, name: string, x: number, type: "IN" | "OUT"): TBlock {
  return {
    is: "Operation",
    id,
    name,
    x,
    y: 80,
    width: 224,
    height: 156,
    anchors: ["main", "extra"].map((key, index) => ({ id: key, blockId: id, type, index })),
  };
}

export function OperationEditor({ renderer, html }: { renderer: TSceneRenderer; html: boolean }): React.JSX.Element {
  const { graph, setEntities, start, zoomTo } = useGraph({});
  const [comments, setComments] = useState(true);
  const [shared, setShared] = useState(false);
  const connections = useSignal(graph.connections.$connections);
  const active = useSignal(graph.scene.$renderer);
  useLayer(graph, ConnectionEditingLayer, {
    canStart: OperationAnchor.canStart,
    isConnectionAllowed: OperationAnchor.compatible,
  });
  useLayer(comments && !shared ? graph : null, CommentLayer, {});
  useLayer(comments && shared ? graph : null, SceneCommentLayer, {});

  useEffect(() => {
    graph.updateSettings({ renderer });
  }, [graph, renderer]);

  useEffect(() => {
    setEntities({
      blocks: [operation("read", "Чтение", 80, "OUT"), operation("write", "Запись", 540, "IN")],
      connections: [
        {
          sourceBlockId: "read",
          sourceAnchorId: "main",
          targetBlockId: "write",
          targetAnchorId: "main",
        },
      ],
    });
    graph.updateSettings({
      blockComponents: { Operation: OperationBlock },
      connection: OperationConnection,
      canDrag: ECanDrag.ALL,
      useBlocksAnchors: true,
    });
    start();
    zoomTo("center", { padding: 64 });
  }, [graph, setEntities, start, zoomTo]);

  const edit = (action: (block: OperationBlock) => void): void => {
    const view = graph.blocks.getBlockState("read")?.getViewComponent();
    if (view instanceof OperationBlock) action(view);
  };

  return (
    <div
      style={{ display: "flex", flexDirection: "column", height: "100vh", font: "14px system-ui", color: "#172d4a" }}
    >
      <header style={{ padding: 16, background: "white" }}>
        <strong>Чтение → Запись</strong> · {active} · связей {connections.length}
        <p>
          Протяните связь между точками Б. Нажмите на точку или подпись, чтобы выбрать порт. Перетащите комментарий.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button type="button" onClick={() => graph.zoom({ scale: 0.5 })}>
            Схема
          </button>
          <button type="button" onClick={() => graph.zoom({ scale: 1 })}>
            Детали
          </button>
          <button type="button" onClick={() => zoomTo("center", { padding: 64 })}>
            Вписать
          </button>
          <button
            type="button"
            onClick={() =>
              edit(({ connectedState }) =>
                graph.api.updateBlock({ id: "read", width: connectedState.width === 224 ? 304 : 224 })
              )
            }
          >
            Изменить ширину
          </button>
          <button
            type="button"
            onClick={() =>
              edit(({ connectedState }) =>
                graph.api.updateBlock({
                  id: "read",
                  anchors: [...connectedState.$anchors.value].reverse().map((a, index) => ({ ...a, index })),
                })
              )
            }
          >
            Поменять выходы
          </button>
          <button type="button" onClick={() => edit((owner) => owner.toggleCompact())}>
            Компактно
          </button>
          <button
            type="button"
            onClick={() =>
              edit(({ model }) =>
                graph.api.updateBlock({ id: "read", meta: { ...model.meta, square: !model.meta?.square } })
              )
            }
          >
            Сменить форму
          </button>
          <button type="button" aria-pressed={comments} onClick={() => setComments(!comments)}>
            Комментарий
          </button>
          <button type="button" disabled={!comments} aria-pressed={shared} onClick={() => setShared(!shared)}>
            Общий холст
          </button>
        </div>
      </header>
      <GraphCanvas graph={graph} renderBlock={html ? renderCard : undefined} />
    </div>
  );
}
