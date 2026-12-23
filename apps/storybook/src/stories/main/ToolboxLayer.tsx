import React, { ChangeEvent, useCallback } from "react";

import { Graph, Layer, LayerProps } from "@gravity-ui/graph";
import ReactDOM from "react-dom/client";

function Toolbox(props: { graph: Graph }) {
  const onChange = useCallback(
    (v: ChangeEvent<HTMLInputElement>) => {
      props.graph.zoom({ scale: Number(v.target.value) / 100 });
    },
    [props.graph]
  );
  return (
    <div onPointerDown={(e) => e.stopPropagation()}>
      <input type="range" onChange={onChange} min={1} max={100} />
    </div>
  );
}

export class ToolboxLayer extends Layer {
  protected reactRoot?: ReactDOM.Root;

  constructor(props: LayerProps) {
    super({
      html: {
        zIndex: 300,
        classNames: ["custom-control"],
      },
      ...props,
    });
  }

  protected override afterInit(): void {
    super.afterInit();
    const html = this.getHTML();
    if (!html) return;
    this.reactRoot = ReactDOM.createRoot(html);
    this.reactRoot.render(<Toolbox graph={this.props.graph} />);
  }

  public unmount(): void {
    this.reactRoot?.unmount();
    super.unmount();
  }
}
