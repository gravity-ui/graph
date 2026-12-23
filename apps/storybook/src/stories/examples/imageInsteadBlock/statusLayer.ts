import { CanvasBlock, Layer } from "@gravity-ui/graph";
import type { Graph, LayerProps, TBlock } from "@gravity-ui/graph";

import imageDone from "./done.png";
import imageFail from "./fail.png";
import imageRunning from "./running.png";
import imageWaiting from "./waiting.png";

export enum EBlockStatus {
  DONE = "done",
  FAIL = "fail",
  RUNNING = "running",
  WAITING = "waiting",
}

type TBlockMeta = { status: EBlockStatus };

export class SpecificBlockView extends CanvasBlock<TBlock<TBlockMeta>> {
  public static override readonly hitLevels = ["minimalistic", "schematic", "detailed"] as const;
  protected override layout(previous: { model: TBlock }) {
    // A status-only edit leaves the scene primitives and their revision unchanged.
    if (previous.model.meta !== this.model.meta) requestImagePaint(this.context.graph);
  }

  protected override schematic() {
    return [];
  }
}

/** PNGs are drawn on a camera-transformed canvas, independently of the scene renderer. */
export class StatusLayer extends Layer {
  private needsPaint = true;
  private readonly images = new Map<EBlockStatus, HTMLImageElement>();

  constructor(props: LayerProps) {
    super({ ...props, canvas: { zIndex: 3, classNames: ["no-pointer-events"], transformByCameraPosition: true } });
  }

  public requestPaint() {
    this.needsPaint = true;
  }

  protected override afterInit() {
    const scene = this.props.graph.scene;
    const markDirty = () => this.requestPaint();
    this.onSignal(scene.revisionOf("block"), markDirty);
    this.onSignal(scene.$level, markDirty);
    // Revisions change after the layer pass. Paint with the applied model of this same frame.
    const stop = scene.onFrameEnd(() => {
      if (!this.needsPaint) return;
      this.needsPaint = false;
      this.paintImages();
    });
    this.eventAbortController.signal.addEventListener("abort", stop, { once: true });
    for (const status of Object.values(EBlockStatus)) {
      const image = new Image();
      image.addEventListener("load", () => this.performRender(), {
        once: true,
        signal: this.eventAbortController.signal,
      });
      this.images.set(status, image);
      image.src = getImageByStatus(status);
    }
    super.afterInit();
  }

  protected override render() {
    this.requestPaint();
  }

  private paintImages() {
    super.render();
    const { graph, ctx } = this.context;
    if (!ctx || graph.scene.$level.peek() === "detailed") return;
    for (const state of graph.blocks.$blocks.peek()) {
      const block = state.getViewComponent();
      if (!(block instanceof SpecificBlockView) || !block.isRendered()) continue;
      const { x, y, width, height, meta } = block.model;
      const image = this.images.get(meta?.status ?? EBlockStatus.WAITING);
      if (!image?.naturalWidth || !image.naturalHeight) continue;
      const ratio = Math.min(width / image.naturalWidth, height / image.naturalHeight);
      const w = image.naturalWidth * ratio;
      const h = image.naturalHeight * ratio;
      ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
    }
  }
}

function requestImagePaint(graph: Graph) {
  for (const layer of graph.layers.getLayers()) {
    if (layer instanceof StatusLayer) layer.requestPaint();
  }
}

export const SpecificBlockIs = "some-specific-view";

function getImageByStatus(status: EBlockStatus | undefined): string {
  switch (status) {
    case EBlockStatus.DONE: {
      return imageDone;
    }
    case EBlockStatus.FAIL: {
      return imageFail;
    }
    case EBlockStatus.RUNNING: {
      return imageRunning;
    }
    case EBlockStatus.WAITING:
    default: {
      return imageWaiting;
    }
  }
}
