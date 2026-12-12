import { useCallback, useEffect, useRef, useState } from "react";

import { Anchor, CanvasBlock } from "@gravity-ui/graph";
import type { Graph } from "@gravity-ui/graph";
import { flushSync } from "react-dom";

import { claimCard, claimPan, interruptsCapture } from "./examples";
import type { Example, Report, Settings } from "./examples";

function describe(event: PointerEvent): string {
  return [
    event.pointerType,
    event.ctrlKey && "Ctrl",
    event.metaKey && "Meta",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    event.button === 1 && "Middle",
  ]
    .filter(Boolean)
    .join(" + ");
}

export function useInput(graph: Graph, example: Example, settings: Settings) {
  const [device, setDevice] = useState("Waiting for input");
  const [outcome, setOutcome] = useState("Ready");
  const [history, setHistory] = useState<string[]>([]);
  const [interruption, setInterruption] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [clicks, setClicks] = useState(0);
  const [holds, setHolds] = useState(0);
  const terminal = useRef(false);
  const report: Report = useCallback((message: string, final = false) => {
    setHistory((previous) => [...previous.slice(-6), message]);
    if (final) {
      terminal.current = true;
      setOutcome(message);
    }
  }, []);

  useEffect(() => {
    const root = graph.layers.$root;
    if (!root) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const observe = { signal, capture: true, passive: true };
    const contacts = new Set<number>();
    let pointer = 0;
    let moves = 0;
    let confirmed = false;
    const changeCapture = interruptsCapture(settings.change);
    const afterConfirmation = settings.timing === "During drag";
    let armed = changeCapture;
    let interrupt = false;
    let dragging = false;
    let pinching = false;
    let pan = false;

    root.addEventListener(
      "pointerdown",
      (event) => {
        contacts.add(event.pointerId);
        setDevice(describe(event));
        if (contacts.size === 1) {
          terminal.current = false;
          pointer = event.pointerId;
          moves = 0;
          confirmed = false;
          interrupt = false;
          pan = false;
          setHistory([]);
        }
      },
      observe
    );
    const lift = (event: PointerEvent) => {
      contacts.delete(event.pointerId);
    };
    root.ownerDocument.addEventListener("pointerup", lift, observe);
    root.ownerDocument.addEventListener("pointercancel", lift, observe);
    root.ownerDocument.defaultView?.addEventListener("blur", () => contacts.clear(), observe);
    root.addEventListener(
      "wheel",
      (event) => {
        setDevice(event.ctrlKey ? "Wheel · Ctrl / pinch" : "Wheel · scroll");
        setOutcome("Wheel input");
      },
      observe
    );
    root.addEventListener(
      "gotpointercapture",
      (event) => {
        if (event.pointerId === pointer && event.target === root) {
          confirmed = true;
          report("Root capture");
        }
      },
      observe
    );

    function changeCard(): void {
      if (example !== "drag") return;
      if (settings.change === "Remove source") {
        report("Source removed");
        graph.blocks.deleteBlocks(["A"]);
      } else if (settings.change !== "Keep HTML") {
        // Commit during the operation, before the next browser sample.
        flushSync(() => setRevision((value) => value + 1));
        report(settings.change);
      }
    }
    function started(owner: string): void {
      report(owner + " · start");
      if (changeCapture) {
        interrupt = armed && (example === "drag" || owner === "Link");
      } else if (settings.timing === "At start") {
        changeCard();
      }
    }

    // Only the selected demonstration changes capture. Act like an outside tool
    // on the crossing move, or wait for the real gotpointercapture notification.
    const host = root.parentElement;
    host?.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerId !== pointer || !root.hasPointerCapture(pointer)) return;
        if (changeCapture) {
          if (!interrupt || confirmed !== afterConfirmation) return;
          const transfer = settings.change === "Transfer capture";
          if (transfer) host.setPointerCapture(pointer);
          else root.releasePointerCapture(pointer);
          if (root.hasPointerCapture(pointer) || (transfer && !host.hasPointerCapture(pointer))) return;
          armed = false;
          interrupt = false;
          const message = (confirmed ? "Confirmed" : "Pending") + (transfer ? " · transferred" : " · released");
          setInterruption(message);
          report(message);
        } else if (example === "drag" && settings.timing === "During drag") {
          moves++;
          if (moves === 2) changeCard();
        }
      },
      { signal, passive: true }
    );

    graph.on(
      "press",
      (press) => {
        const { target, event } = press;
        let label = "Grid";
        if (target instanceof Anchor) label = "Anchor";
        else if (target instanceof CanvasBlock) label = "Block";
        report(label + " press");
        if (target instanceof Anchor && settings.tool === "Stop at anchor") {
          target.on(
            "dragstart",
            (drag) => {
              drag.stopPropagation();
              report("Stopped at anchor");
            },
            { signal: press.signal, once: true }
          );
        }
        let released = false;
        graph.on(
          "release",
          (up) => {
            if (up.event.pointerId !== event.pointerId) return;
            released = true;
            report("Release");
            if (!terminal.current && !dragging) {
              setOutcome(pan ? "Camera · release" : "Released · no action");
            }
          },
          { signal: press.signal, capture: true }
        );
        press.signal.addEventListener(
          "abort",
          () => {
            if (!released && !signal.aborted && !terminal.current) report("Press · abort", true);
          },
          { once: true }
        );
      },
      { signal, capture: true }
    );

    graph.on(
      "dragstart",
      (event) => {
        if (event.pressEvent.button !== 0) return;
        if ((example === "drag" && settings.owner === "Claim") || example === "activation") {
          claimCard(graph, event, () => started("Card tool"), report);
        }
        if (example !== "ports" || !(event.target instanceof Anchor || event.target instanceof CanvasBlock)) return;
        if (settings.tool === "Pan instead") {
          claimPan(graph, event, report);
          event.stopPropagation();
        } else if (
          settings.tool.startsWith("Compete") &&
          (event.target instanceof Anchor || event.pressEvent.shiftKey)
        ) {
          claimPan(graph, event, report);
        }
      },
      { signal, capture: true }
    );
    graph.on(
      "dragstart",
      (event) => {
        if (event.defaultPrevented) report("Default blocked");
        if (event.target === graph && settings.camera === "Enabled" && !event.defaultPrevented) pan = true;
      },
      { signal, afterDispatch: true }
    );
    const stop = graph.dragService.$state.subscribe((state) => {
      if (dragging && !state.isDragging) report(state.cancelled ? "Block · cancel" : "Block · end", true);
      dragging = state.isDragging;
    });
    graph.on("block-drag-start", () => started("Block"), { signal });
    graph.on("connection-create-start", () => started("Link"), { signal });
    graph.on("connection-create-drop", () => report("Link · drop", true), { signal });
    graph.on("connection-create-cancel", () => report("Link · cancel", true), { signal });
    graph.on("connection-created", () => report("Link created"), { signal });
    graph.on(
      "click",
      () => {
        setClicks((n) => n + 1);
        report("Click", true);
      },
      { signal }
    );
    graph.on("dblclick", () => report("Double click", true), { signal });
    graph.on(
      "longpress",
      () => {
        setHolds((n) => n + 1);
        report("Longpress", true);
      },
      { signal }
    );
    graph.on(
      "pinch",
      ({ phase }) => {
        if (phase === "update" && pinching) return;
        pinching = phase === "update";
        report("Pinch · " + phase, phase === "end" || phase === "cancel");
      },
      { signal }
    );
    return () => {
      controller.abort();
      stop();
    };
  }, [graph, example, settings, report]);

  return { device, outcome, history, interruption, revision, clicks, holds, report };
}
