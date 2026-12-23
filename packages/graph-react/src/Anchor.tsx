import React, { useLayoutEffect, useMemo } from "react";

import { Anchor, Graph, TAnchor, anchorEntityId, hoveredTag, selectedTag } from "@gravity-ui/graph";

import { useBlockAnchorData, useBlockAnchorPosition } from "./hooks/useBlockAnchorPosition";
import type { TBlockAnchorView } from "./hooks/useBlockAnchorView";
import { useEntityStyle } from "./hooks/useEntityStyle";
import { useSignal } from "./hooks/useSignal";
import { cn } from "./utils/cn";

import "./Anchor.css";

type Props = {
  graph: Graph;
  anchor: TAnchor;
  position: "absolute" | "fixed";
  className?: string;
  children?: React.ReactNode | ((view: TBlockAnchorView) => React.ReactNode);
};

export function GraphBlockAnchor(props: Props) {
  const data = useBlockAnchorData(props.graph, props.anchor);
  return data ? <AnchorElement {...props} type={data.type} /> : null;
}

type AnchorElementProps = Props & { type: TAnchor["type"] };
function AnchorElement(props: AnchorElementProps) {
  const anchorContainerRef = React.useRef<HTMLDivElement>(null);
  const { graph, anchor } = props;
  const snapshot = useBlockAnchorPosition(graph, anchor, anchorContainerRef);
  if (!snapshot && graph.getBlockComponent(anchor.blockId)?.getAnchor(anchor.id)?.lod !== undefined) return null;
  return <AnchorVisual {...props} snapshot={snapshot} anchorContainerRef={anchorContainerRef} />;
}
function AnchorVisual({
  graph,
  anchor,
  type,
  position = "fixed",
  children,
  className,
  snapshot,
  anchorContainerRef,
}: AnchorElementProps & { snapshot?: TBlockAnchorView; anchorContainerRef: React.RefObject<HTMLDivElement> }) {
  const viewComponent = snapshot?.anchor;

  // Anchor ids are unique only within their block: tags address anchors by block-qualified ids.
  const entity = useMemo(
    () => ({ type: "anchor", id: anchorEntityId(anchor.blockId, anchor.id) }),
    [anchor.blockId, anchor.id]
  );
  const target = viewComponent ? (viewComponent.constructor as typeof Anchor) : Anchor;
  const entityStyle = useEntityStyle(graph, entity, target, "graph-block-anchor");

  const selected = entityStyle.tags.has(selectedTag);
  const raised = Boolean(viewComponent) && entityStyle.tags.has(hoveredTag);
  const classNames = useMemo(() => {
    return cn(
      "graph-block-anchor",
      `graph-block-anchor-${type.toLocaleLowerCase()}`,
      `graph-block-position-${position}`,
      {
        "graph-block-anchor-raised": raised,
        "graph-block-anchor-selected": selected,
      },
      entityStyle.className,
      className
    );
  }, [type, position, className, selected, raised, entityStyle.className]);

  // The hover factor can change at an LOD boundary without a new port position or style.
  useSignal(graph.scene.$level);
  const hoverScale = viewComponent?.getHoverFactor();
  useLayoutEffect(() => {
    const container = anchorContainerRef.current;
    if (hoverScale !== undefined) {
      container?.style.setProperty("--graph-block-anchor-hover-scale", hoverScale.toString());
    } else {
      container?.style.removeProperty("--graph-block-anchor-hover-scale");
    }
  }, [hoverScale]);

  const layout = typeof children === "function" ? snapshot && children(snapshot) : children;

  return (
    <div ref={anchorContainerRef} className={classNames} style={entityStyle.style}>
      {layout}
    </div>
  );
}
