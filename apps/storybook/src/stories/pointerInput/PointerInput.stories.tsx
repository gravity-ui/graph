import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ECanDrag } from "@gravity-ui/graph";
import type { Graph, TBlock, TGraphSettingsPatch } from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";
import {
  GraphBlock,
  GraphBlockAnchor,
  GraphCanvas,
  useComputedSignal,
  useGraph,
  useLayer,
  useSignal,
} from "@gravity-ui/graph-react";
import { ArrowRotateLeft, Hand, Link, Target, Thunderbolt } from "@gravity-ui/icons";
import type { Meta } from "@storybook/react-webpack5";

import { Card, cards, defaults, examples, interruptsCapture } from "./examples";
import type { Example, Report, Settings } from "./examples";
import { useInput } from "./useInput";

import "./pointerInput.css";

const icons = { drag: Hand, ports: Link, navigation: Target, activation: Thunderbolt };

function NativeSurface({ graph, report }: { graph: Graph; report: Report }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const node = button.current;
    if (!node) return undefined;
    const controller = new AbortController();
    let drag: ReturnType<typeof graph.dragService.startDrag> | undefined;
    node.addEventListener(
      "pointerdown",
      (down) => {
        if (down.button !== 0) return;
        if (!graph.input.reserveSurfacePress(down, controller.signal, () => drag?.emit("cancel"))) return;
        drag = graph.dragService.startDrag(
          {
            onStart: () => report("Handle · start"),
            onUpdate: (event) => setOffset(Math.round(event.clientX - down.clientX)),
            onEnd: () => report("Handle · end", true),
            onCancel: () => report("Handle · cancel", true),
          },
          { initialEvent: down, autopanning: false, cursor: "ew-resize" }
        );
      },
      { signal: controller.signal }
    );
    return () => controller.abort();
  }, [graph, report]);
  return (
    <div className="pi-native">
      <button ref={button} type="button">
        ↔ Handle · {offset} px
      </button>
      <input aria-label="Native text" placeholder="Type here" onInput={() => report("Native input", true)} />
    </div>
  );
}

function CardView({
  graph,
  block,
  example,
  revision,
  report,
  reorder,
}: {
  graph: Graph;
  block: TBlock;
  example: Example;
  revision: number;
  report: Report;
  reorder: boolean;
}): React.JSX.Element {
  const Glyph = icons[example];
  const title = (
    <div key={reorder ? "title" : revision} className="pi-title">
      <span>{example === "drag" ? "Drag this title" : block.name}</span>
      <small>{example === "drag" ? `HTML revision ${revision}` : "Block " + block.id}</small>
    </div>
  );
  const badge = (
    <span className="pi-glyph" key="glyph">
      <Glyph width={22} height={22} />
    </span>
  );
  return (
    <GraphBlock graph={graph} block={block} className={`pi-card pi-card-${block.id}`}>
      {example === "navigation" ? (
        <NativeSurface graph={graph} report={report} />
      ) : (
        <div className="pi-content">{reorder && revision % 2 ? [badge, title] : [title, badge]}</div>
      )}
      {block.anchors?.map((anchor) => (
        <GraphBlockAnchor graph={graph} anchor={anchor} key={anchor.id} position="absolute" className="pi-port">
          {anchor.type}
        </GraphBlockAnchor>
      ))}
    </GraphBlock>
  );
}

function Readout({
  graph,
  example,
  trace,
}: {
  graph: Graph;
  example: Example;
  trace: ReturnType<typeof useInput>;
}): React.JSX.Element {
  const camera = useSignal(graph.$camera);
  const position = useComputedSignal(() => graph.blocks.getBlockState("A")?.$geometry.value, [graph]);
  const links = useComputedSignal(() => graph.connections.$connectionsMap.value.size, [graph]);
  const xy = (point: { x: number; y: number }) => `${Math.round(point.x)}, ${Math.round(point.y)}`;
  return (
    <div className="pi-readout">
      <dl>
        <div>
          <dt>Input</dt>
          <dd>{trace.device}</dd>
        </div>
        <div>
          <dt>Last outcome</dt>
          <dd aria-live="polite">{trace.outcome}</dd>
        </div>
        <div>
          <dt>Block A · x, y</dt>
          <dd>{position ? xy(position) : "Removed"}</dd>
        </div>
        <div>
          <dt>Camera · x, y / zoom</dt>
          <dd>
            {xy(camera)} / {camera.scale.toFixed(2)}×
          </dd>
        </div>
        {example === "ports" ? (
          <div>
            <dt>Links</dt>
            <dd>{links}</dd>
          </div>
        ) : (
          <div>
            <dt>Clicks / holds</dt>
            <dd>
              {trace.clicks} / {trace.holds}
            </dd>
          </div>
        )}
      </dl>
      <div className="pi-trace">
        {trace.history.length ? trace.history.join("  →  ") : "Gesture events appear here"}
      </div>
    </div>
  );
}

function Scene({ example, settings }: { example: Example; settings: Settings }): React.JSX.Element {
  const surface = useRef<HTMLDivElement>(null);
  const config = useMemo<TGraphSettingsPatch>(
    () => ({
      canDrag: ECanDrag.ALL,
      blockComponents: { Card },
      useBlocksAnchors: true,
      camera: { scaleMax: 2, navigation: settings.camera === "Enabled" },
      input: {
        touchPolicy: settings.policy === "Editor" ? "editor" : "page",
        clickPolicy: settings.clicks === "Immediate" ? "immediate" : "exclusive",
        resolveDragClaimConflict: (_, claims) => {
          if (settings.tool === "Compete · pan wins") return claims.find((claim) => claim.owner === "Pan");
          if (settings.tool === "Compete · link wins")
            return claims.find((claim) => claim.claimant instanceof ConnectionEditingLayer);
          return undefined;
        },
      },
    }),
    [settings]
  );
  const { graph } = useGraph({ settings: config });
  useLayer(example === "ports" ? graph : null, ConnectionEditingLayer, {
    captureAnchors: settings.protection !== "Off",
    enabled: settings.protection !== "Layer disabled",
    canStart: useCallback(() => settings.tool !== "Reject source", [settings]),
  });
  const trace = useInput(graph, example, settings);
  const { revision, report } = trace;
  const render = useCallback(
    (g: Graph, block: TBlock) => (
      <CardView
        graph={g}
        block={block}
        example={example}
        revision={revision}
        reorder={settings.change === "Reorder title"}
        report={report}
      />
    ),
    [example, settings, revision, report]
  );
  useEffect(() => {
    const node = surface.current;
    if (!node) return;
    graph.setConstants({ block: { SNAPPING_GRID_SIZE: 1 } });
    graph.setEntities({ blocks: cards(example, node.clientWidth, node.clientHeight), connections: [] });
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: 1 });
  }, [graph, example]);
  return (
    <>
      <div ref={surface} className="pi-scene">
        <GraphCanvas graph={graph} renderBlock={render} />
      </div>
      <Readout trace={trace} graph={graph} example={example} />
      {interruptsCapture(settings.change) && (
        <div className="pi-capture" role="status">
          <strong>{trace.interruption ?? "Armed"}</strong>
          {trace.interruption
            ? "Only the first drag should cancel. Repeat to finish normally. Reset to arm again."
            : `Drag ${example === "ports" ? "OUT to IN with Connect" : "the title"}. ` +
              (settings.timing === "At start"
                ? "Capture changes before confirmation. Try releasing immediately."
                : "Keep moving until the root confirms capture, then expect cancellation.")}
        </div>
      )}
    </>
  );
}

function Lab({ example }: { example: Example }): React.JSX.Element {
  const [settings, setSettings] = useState({
    ...defaults,
    change: example === "ports" ? "Keep capture" : defaults.change,
  });
  const [reset, setReset] = useState(0);
  const { title, number, steps } = examples[example];
  function select(key: keyof Settings, label: string, choices: string[]): React.JSX.Element {
    return (
      <label>
        {label}
        <select value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}>
          {choices.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <main className={`pi-lab pi-${example}`}>
      <header>
        <div>
          <span>Pointer input &nbsp; / &nbsp; {number}</span>
          <h1>{title}</h1>
        </div>
        <button type="button" onClick={() => setReset((value) => value + 1)}>
          <ArrowRotateLeft width={17} height={17} />
          Reset
        </button>
      </header>
      <section className="pi-settings" aria-label="Scene options">
        {example === "drag" && (
          <>
            {select("owner", "Drag owner", ["Block", "Claim"])}
            {select("change", "During the gesture", [
              "Replace title",
              "Reorder title",
              "Keep HTML",
              "Release capture",
              "Transfer capture",
              "Remove source",
            ])}
            {settings.change !== "Keep HTML" && select("timing", "Timing", ["During drag", "At start"])}
          </>
        )}
        {example === "ports" && (
          <>
            {select("tool", "Tool", [
              "Connect",
              "Reject source",
              "Stop at anchor",
              "Pan instead",
              "Compete · no winner",
              "Compete · pan wins",
              "Compete · link wins",
            ])}
            {select("protection", "Anchor protection", ["On", "Off", "Layer disabled"])}
            {select("change", "Link capture", ["Keep capture", "Release capture", "Transfer capture"])}
            {interruptsCapture(settings.change) && select("timing", "Timing", ["During drag", "At start"])}
          </>
        )}
        {example === "navigation" && (
          <>
            {select("policy", "Touch policy", ["Editor", "Page"])}
            {select("camera", "Navigation", ["Enabled", "Disabled"])}
          </>
        )}
        {example === "activation" && select("clicks", "Click policy", ["Immediate", "Exclusive"])}
      </section>
      <Scene key={JSON.stringify([reset, settings])} example={example} settings={settings} />
      <ol>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {settings.policy === "Page" && (
        <div className="pi-scroll">Page scrolling area · scroll back up to change the touch policy.</div>
      )}
    </main>
  );
}

export default { title: "Scene/Pointer input", parameters: { layout: "fullscreen" } } satisfies Meta;

export const CardDrag = (): React.JSX.Element => <Lab example="drag" />;
export const ConnectionTools = (): React.JSX.Element => <Lab example="ports" />;
export const TouchNavigation = (): React.JSX.Element => <Lab example="navigation" />;
export const PressAndCancel = (): React.JSX.Element => <Lab example="activation" />;
