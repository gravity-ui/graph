import type { Graph } from "../../../../graph";
import { Layer, LayerContext, LayerProps } from "../../../../services/Layer";
import { Camera } from "../../../../services/camera/Camera";
import type { ICamera } from "../../../../services/camera/CameraService";
import { BlockViews } from "../../blocks/Blocks";
import { ConnectionViews } from "../../connections/BlockConnections";

export type TGraphLayerProps = LayerProps & {
  camera: ICamera;
  root?: HTMLElement;
};

export type TGraphLayerContext = LayerContext & {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  root?: HTMLElement;
  ownerDocument: Document;
  graph: Graph;
};

export class GraphLayer extends Layer<TGraphLayerProps, TGraphLayerContext> {
  public camera?: Camera;

  constructor(props: TGraphLayerProps) {
    super({
      canvas: {
        zIndex: 2,
        classNames: ["no-user-select", "no-pointer-events"],
        transformByCameraPosition: true,
      },
      // HTML element creation is now separated into framework-specific layers
      ...props,
    });

    this.requireCanvas();

    this.performRender = this.performRender.bind(this);
  }

  public override getCanvas(): HTMLCanvasElement {
    return this.requireCanvas();
  }

  private blockViews?: BlockViews;
  private connectionViews?: ConnectionViews;
  private painted = false;

  /** Models keep the roots. The camera target serves wheel, background presses and pan only. */
  public prepareModels(): void {
    if (!this.attached) return;
    const { runtime } = this.context.graph.scene;
    this.camera ??= runtime.mount(Camera.create({ root: this.root }));
    const blocks = (this.blockViews ??= new BlockViews(this.context));
    const connections = (this.connectionViews ??= new ConnectionViews(this.context));
    blocks.sync(this.context);
    connections.sync(this.context);
  }

  protected override render(): void {
    super.render();
    this.painted = true;
  }

  public paintConnections(): void {
    const surface = this.connectionViews;
    if (!this.attached) return;
    if (surface && (this.painted || surface.dirty)) {
      if (!this.painted) this.resetTransform();
      surface.paint(this.getCullingViewport(), this.shouldRenderChildren);
    }
    this.painted = false;
  }

  // Model views and their HTML delegates outlive a temporary detach. Layer resources do not.
  protected override unmount(): void {
    this.connectionViews?.dispose();
    this.blockViews?.dispose();
    this.blockViews = this.connectionViews = undefined;
    super.unmount();
  }

  protected override unmountLayer(): void {
    if (this.camera) {
      this.context.graph.scene.runtime.unmount(this.camera);
      delete this.camera;
    }
    super.unmountLayer();
  }
}
