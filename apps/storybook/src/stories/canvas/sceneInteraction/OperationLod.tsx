import React, { useEffect, useRef, useState } from "react";

import { ECanDrag } from "@gravity-ui/graph";
import type { Graph, TAnchor, TPoint, TSceneLevel, TSceneRenderer } from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";
import { GraphCanvas, useGraph, useLayer, useSignal } from "@gravity-ui/graph-react";

import { CommentLayer, SceneCommentLayer } from "./CommentLayer";
import {
  OperationAnchor,
  OperationBlock,
  OperationConnection,
  RunButton,
  SquareAnchor,
  button,
  operation,
  renderCard,
} from "./OperationEditor";

import "./operationLod.css";

// The block owns the port layout and the two types of children. The scene decides when to present them.
export class OperationLodBlock extends OperationBlock {
  protected override describeAnchor(anchor: TAnchor) {
    const size = this.state.compact ? 14 : 18;
    const extra = anchor.id === "extra";
    const lod =
      extra && !this.model.meta?.extraOnScheme ? (["detailed"] as const) : (["schematic", "detailed"] as const);
    if (extra && this.model.meta?.square) return SquareAnchor.create({ size }, { lod });
    return OperationAnchor.create({ size }, { lod });
  }

  protected override updateChildren() {
    if (this.state.compact || this.model.id !== "read") return [];
    return [RunButton.create({}, { key: "run", lod: ["schematic", "detailed"] })];
  }
}

function initialEntities() {
  return {
    blocks: [operation("read", "Чтение", 80, "OUT"), operation("write", "Запись", 540, "IN")],
    connections: [{ sourceBlockId: "read", sourceAnchorId: "main", targetBlockId: "write", targetAnchorId: "main" }],
  };
}

const levels: Record<TSceneLevel, string> = {
  minimalistic: "Общий план",
  schematic: "Схема",
  detailed: "Детали",
};

function owner(graph: Graph, id: string) {
  const block = graph.getBlockComponent(id);
  return block instanceof OperationLodBlock ? block : undefined;
}

// Choose room for both cards and the comment, including on narrow screens.
// The requested level is derived by Graph from the camera scale.
function focus(graph: Graph, level: TSceneLevel, viewport: HTMLElement) {
  const { clientWidth: width, clientHeight: height } = viewport;
  if (!width || !height) return;
  const read = owner(graph, "read")?.model ?? { x: 80, y: 80, width: 224 };
  const write = owner(graph, "write")?.model ?? { x: 540, y: 80, width: 224 };
  const left = Math.min(read.x, write.x, 320);
  const right = Math.max(read.x + read.width, write.x + write.width, 568);
  const top = Math.min(read.y, write.y, 320);
  const bottom = Math.max(read.y + 156, write.y + 156, 376);
  const fit = Math.min(1.6, width / (right - left + 72), height / (bottom - top + 64));
  const scale = fit * { minimalistic: 0.58, schematic: 0.8, detailed: 1 }[level];
  if (graph.graphConstants.block.SCALES[2] !== fit * 0.9) {
    graph.setConstants({ block: { SCALES: [0.05, fit * 0.68, fit * 0.9] } });
  }
  graph.cameraService.set({ x: (width - (left + right) * scale) / 2, y: (height - (top + bottom) * scale) / 2, scale });
}

type ViewOptions = { renderer: TSceneRenderer; html: boolean };
type EditorProps = ViewOptions & {
  onOptions: (patch: Partial<ViewOptions>) => void;
};

const refs = new WeakMap<object, number>();
let nextId = 0;
function identity(object: object): number {
  const known = refs.get(object);
  if (known) return known;
  const id = ++nextId;
  refs.set(object, id);
  return id;
}

function inspect(graph: Graph, blockId: string, key: string) {
  const block = owner(graph, blockId);
  const child = key === "run" ? block?.getChild(key) : block?.getAnchor(key);
  if (!block || !(child instanceof RunButton || child instanceof OperationAnchor)) return undefined;
  const pin = child instanceof OperationAnchor;
  const position: TPoint = pin
    ? child.getPosition()
    : {
        x: block.model.x + button.x + button.width / 2,
        y: block.model.y + button.y + button.height / 2,
      };
  const point = graph.cameraService.createCameraPoint(position);
  return {
    id: identity(child),
    active: graph.getElementOverPoint(point) === child,
    presented: child.isPresented,
    record: Boolean(child.getSceneElementView()),
    owned: pin ? child.port.owner === child : child.getParent() === block,
    port: pin ? identity(child.port) : undefined,
    count: pin ? child.state.count : child.state.runs,
    size: pin ? child.props.size : undefined,
    x: point.canvas.x,
    y: point.canvas.y,
  };
}

function snapshot(graph: Graph) {
  const read = owner(graph, "read");
  return {
    compact: read?.state.compact,
    square: Boolean(read?.model.meta?.square),
    wide: read?.model.width === 304,
    allowed: Boolean(read?.model.meta?.extraOnScheme),
    reversed: read?.model.anchors?.[0]?.id === "extra",
    slots: {
      "read-main": inspect(graph, "read", "main"),
      "read-extra": inspect(graph, "read", "extra"),
      "read-run": inspect(graph, "read", "run"),
      "write-main": inspect(graph, "write", "main"),
      "write-extra": inspect(graph, "write", "extra"),
    },
  };
}

function presentation(value: ReturnType<typeof inspect>) {
  if (!value) return "—";
  if (value.active) return "Ввод";
  return value.record ? "Скрыт" : "Отложен";
}

function hint(state: ReturnType<typeof snapshot>, level: TSceneLevel) {
  if (!state.slots["read-main"]) return "Верните блоки, чтобы создать новые экземпляры.";
  if (!state.slots["read-extra"]) return "Верните Б, чтобы соединить выход и вход.";
  if (level === "minimalistic") return "Вызовите скрытый Б и откройте детали.";
  if (level === "schematic" && !state.allowed) return "Выход А доступен. Разрешите Б на схеме.";
  return "Протяните связь от Б к Б. Порты А и Б несовместимы.";
}

function rendererName(active: string) {
  if (active === "webgl") return "WebGL";
  if (active === "canvas") return "Canvas2D";
  return active;
}

function Slot({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value: ReturnType<typeof inspect>;
}): React.JSX.Element {
  return (
    <div
      className="lod-slot"
      data-slot={name}
      data-instance={value?.id ?? ""}
      data-count={value?.count ?? ""}
      data-x={value?.x}
      data-y={value?.y}
      data-size={value?.size}
      data-port-id={value?.port}
      data-owner={Boolean(value?.owned)}
      data-active={Boolean(value?.active)}
      data-presented={Boolean(value?.presented)}
      data-record={Boolean(value?.record)}
    >
      <strong>{label}</strong>
      <span title="Экземпляр">{value ? "#" + value.id : "Удалён"}</span>
      <span>
        Счётчик <b>{value?.count ?? "—"}</b>
      </span>
      <span className="lod-target">{presentation(value)}</span>
    </div>
  );
}

export function OperationLodEditor({ renderer, html, onOptions }: EditorProps): React.JSX.Element {
  const { graph, setEntities, start } = useGraph({});
  const viewport = useRef<HTMLDivElement>(null);
  const [comments, setComments] = useState(true);
  const [shared, setShared] = useState(false);
  const [state, setState] = useState(() => snapshot(graph));
  const connections = useSignal(graph.connections.$connections);
  const active = useSignal(graph.scene.$renderer);
  const level = useSignal(graph.scene.$level);

  // Each port installs its own snapCondition in OperationAnchor.onMount.
  useLayer(graph, ConnectionEditingLayer, { canStart: OperationAnchor.canStart });
  useLayer(comments && !shared ? graph : null, CommentLayer, {});
  useLayer(comments && shared ? graph : null, SceneCommentLayer, {});

  useEffect(() => {
    graph.updateSettings({ renderer });
  }, [graph, renderer]);

  useEffect(() => {
    const node = viewport.current;
    if (!node) return undefined;
    graph.updateSettings({
      blockComponents: { Operation: OperationLodBlock },
      connection: OperationConnection,
      canDrag: ECanDrag.ALL,
      useBlocksAnchors: true,
    });
    focus(graph, "minimalistic", node);
    setEntities(initialEntities());
    // Sample just the five addresses shown here, after the scene has committed its hits.
    let previous = "";
    const stop = graph.scene.onFrameEnd(() => {
      const current = snapshot(graph);
      const signature = JSON.stringify(current);
      if (signature !== previous) {
        previous = signature;
        setState(current);
      }
    });
    start();
    const observer = new ResizeObserver(() => focus(graph, graph.scene.$level.peek(), node));
    observer.observe(node);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [graph, setEntities, start]);

  const edit = (action: (block: OperationLodBlock) => void) => {
    const block = owner(graph, "read");
    if (block) action(block);
  };
  const mask = () => {
    for (const id of ["read", "write"]) {
      const block = owner(graph, id);
      if (block) graph.api.updateBlock({ id, meta: { ...block.model.meta, extraOnScheme: !state.allowed } });
    }
  };
  const remove = () =>
    edit(({ model }) => {
      if (state.slots["read-extra"]) {
        graph.connections.deleteConnections(
          connections.filter((c) => c.sourceAnchorId === "extra" || c.targetAnchorId === "extra")
        );
        graph.api.updateBlock({
          id: "read",
          anchors: model.anchors?.filter((a) => a.id !== "extra").map((a, index) => ({ ...a, index })),
        });
      } else {
        graph.api.updateBlock({ id: "read", anchors: operation("read", "Чтение", 80, "OUT").anchors });
      }
    });
  const extra = state.slots["read-extra"];
  const empty = !state.slots["read-main"];
  const toggleBlocks = () => {
    if (empty && viewport.current) focus(graph, "minimalistic", viewport.current);
    setEntities(empty ? initialEntities() : { blocks: [], connections: [] });
  };
  return (
    <div
      className="operation-lod"
      data-testid="operation-lod"
      data-level={level}
      data-renderer={active}
      data-html={html}
      data-links={connections.length}
      data-routes={connections
        .map((c) => [c.sourceBlockId, c.sourceAnchorId, c.targetBlockId, c.targetAnchorId].join("/"))
        .join(",")}
    >
      <header>
        <div className="lod-toolbar">
          <h1>Чтение → Запись</h1>
          <div className="lod-switch">
            {(["minimalistic", "schematic", "detailed"] as const).map((key) => (
              <button
                type="button"
                key={key}
                data-action={key}
                aria-pressed={key === level}
                onClick={() => {
                  if (viewport.current) focus(graph, key, viewport.current);
                }}
              >
                {levels[key]}
              </button>
            ))}
          </div>
          <div className="lod-switch">
            <button
              type="button"
              data-action="canvas"
              aria-pressed={renderer === "canvas"}
              onClick={() => onOptions({ renderer: "canvas" })}
            >
              Canvas2D
            </button>
            <button
              type="button"
              data-action="webgl"
              aria-pressed={renderer === "webgl"}
              onClick={() => onOptions({ renderer: "webgl" })}
            >
              WebGL
            </button>
            <button type="button" data-action="html" aria-pressed={html} onClick={() => onOptions({ html: !html })}>
              HTML
            </button>
          </div>
        </div>
        <div className="lod-toolbar lod-tools">
          <button
            type="button"
            data-action="call"
            disabled={!extra}
            onClick={() => edit((block) => block.getAnchor("extra")?.activate())}
          >
            Вызвать Б · {extra?.count ?? "—"}
          </button>
          <button type="button" data-action="mask" disabled={empty} aria-pressed={state.allowed} onClick={mask}>
            Б на схеме
          </button>
          <button
            type="button"
            data-action="width"
            disabled={empty}
            aria-pressed={state.wide}
            onClick={() => graph.api.updateBlock({ id: "read", width: state.wide ? 224 : 304 })}
          >
            Шире
          </button>
          <button
            type="button"
            data-action="compact"
            disabled={empty}
            aria-pressed={state.compact}
            onClick={() => edit((block) => block.toggleCompact())}
          >
            Компактно
          </button>
          <button
            type="button"
            data-action="order"
            disabled={!extra}
            aria-pressed={state.reversed}
            onClick={() =>
              edit(({ model }) =>
                graph.api.updateBlock({
                  id: "read",
                  anchors: [...(model.anchors ?? [])].reverse().map((a, index) => ({ ...a, index })),
                })
              )
            }
          >
            Порядок
          </button>
          <button
            type="button"
            data-action="class"
            disabled={!extra}
            aria-pressed={state.square}
            onClick={() =>
              edit(({ model }) => graph.api.updateBlock({ id: "read", meta: { ...model.meta, square: !state.square } }))
            }
          >
            Класс Б
          </button>
          <button type="button" data-action="remove" disabled={empty} onClick={remove}>
            {extra ? "Удалить Б" : "Вернуть Б"}
          </button>
          <button type="button" data-action="clear" onClick={toggleBlocks}>
            {empty ? "Вернуть блоки" : "Убрать блоки"}
          </button>
          <button type="button" data-action="comments" aria-pressed={comments} onClick={() => setComments(!comments)}>
            Комментарий
          </button>
          <button
            type="button"
            data-action="shared"
            disabled={!comments}
            aria-pressed={shared}
            onClick={() => setShared(!shared)}
          >
            Общий холст
          </button>
        </div>
      </header>
      <div className="lod-stage" data-testid="lod-canvas" ref={viewport}>
        <GraphCanvas graph={graph} renderBlock={html ? renderCard : undefined} />
      </div>
      <footer>
        <div className="lod-status">
          <strong>
            {levels[level]} · {rendererName(active)} · связей {connections.length}
          </strong>
          <span>{hint(state, level)}</span>
        </div>
        <div className="lod-slots">
          <Slot name="read-main" label="Выход А" value={state.slots["read-main"]} />
          <Slot name="read-extra" label="Выход Б" value={extra} />
          <Slot name="read-run" label="Пуск" value={state.slots["read-run"]} />
          <Slot name="write-main" label="Вход А" value={state.slots["write-main"]} />
          <Slot name="write-extra" label="Вход Б" value={state.slots["write-extra"]} />
        </div>
      </footer>
    </div>
  );
}
