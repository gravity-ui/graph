import { ReadonlySignal, computed, signal } from "@preact/signals-core";

import type { TTileRect } from "../../../lib/culling/TileIndex";
import { entityKey } from "../../../services/tags/TagStore";
import { ConnectionState, TConnection } from "../../../store/connection/ConnectionState";
import { getFontSize } from "../../../utils/functions/text";
import { TGraphLayerContext } from "../layers/graphLayer/GraphLayer";

import { BatchPath2DRenderer } from "./BatchPath2D";
import { BlockConnection, TConnectionProps } from "./BlockConnection";
import { ConnectionLabelRenderer } from "./Label";
import type { IConnectionBatch } from "./batch";
export type TGraphConnectionsContext = TGraphLayerContext & {
  batch: IConnectionBatch;
  requestBatch?: () => void;
  labels: ConnectionLabelRenderer;
  connectionLabelFontSize: ReadonlySignal<number>;
};
export class ConnectionViews {
  private previous: ConnectionState[] = [];
  private revision = -1;

  private settings?: object;
  private type?: typeof BlockConnection<TConnection>;
  private readonly font = signal(0);
  private readonly unsubscribe: () => void;
  private readonly batch: BatchPath2DRenderer;
  private readonly labels: ConnectionLabelRenderer;
  public context: TGraphConnectionsContext;
  private layer: TGraphLayerContext;
  public dirty = false;

  constructor(context: TGraphLayerContext) {
    this.layer = context;
    const { PATH2D_CHUNK_SIZE, PATH2D_CHUNK_TILES } = context.constants.connection;
    const cell = context.constants.system.VISIBILITY_TILE_SIZE * PATH2D_CHUNK_TILES;
    const invalidate = (): void => {
      this.dirty = true;
    };
    this.batch = new BatchPath2DRenderer(invalidate, PATH2D_CHUNK_SIZE || 200, cell);
    this.labels = new ConnectionLabelRenderer(invalidate, PATH2D_CHUNK_SIZE || 200, cell);
    this.context = this.withSurface(context);
    const { graph } = context;
    this.unsubscribe = computed(() => {
      const scale = graph.$camera.value.scale;
      return scale < graph.$graphConstants.value.connection.MIN_ZOOM_FOR_CONNECTION_ARROW_AND_LABEL
        ? 0
        : Math.max(14, getFontSize(9, scale));
    }).subscribe((size) => {
      this.font.value = size;
    });
  }
  private withSurface(layer: TGraphLayerContext): TGraphConnectionsContext {
    return {
      ...layer,
      batch: this.batch,
      labels: this.labels,
      connectionLabelFontSize: this.font,
      requestBatch: () => {
        this.dirty = true;
      },
    };
  }
  public sync(layer: TGraphLayerContext): boolean {
    const { connectionsList: store, settings } = layer.graph.rootStore;
    const runtime = layer.graph.scene.runtime;
    const options = settings.$connectionsSettings.peek();
    const type = settings.$connection.peek() || BlockConnection;
    const revision = store.$viewRevision.peek();
    const refresh = this.layer !== layer;
    const next = store.$connections.peek();
    if (!refresh && this.revision === revision && this.settings === options && this.type === type) return false;
    if (refresh) {
      this.layer = layer;
      this.context = this.withSurface(layer);
    }
    this.releaseObsolete(type);
    this.previous = next;
    {
      for (let index = 0; index < next.length; index++) {
        const model = next[index];
        const props: TConnectionProps = {
          id: model.id,
          useBezier: options.useBezierConnections,
          bezierDirection: options.bezierConnectionDirection,
          useTightBezierBounds: options.useTightBezierBounds,
          showConnectionLabels: options.showConnectionLabels,
          showConnectionArrows: options.showConnectionArrows,
        };
        const descriptor = type.create(props, { key: entityKey("connection", model.id) });
        const view = model.getViewComponent();
        if (view) {
          if (refresh) runtime.refresh(view, this.context);
          runtime.updateRoot(view, descriptor, index);
        } else runtime.bind(descriptor, this.context, index);
      }
    }
    this.type = type;
    this.revision = revision;
    this.settings = options;
    return true;
  }
  private releaseObsolete(type: typeof BlockConnection<TConnection>) {
    const { graph } = this.layer;
    const store = graph.rootStore.connectionsList;
    const runtime = graph.scene.runtime;
    for (const model of this.previous) {
      const view = model.getViewComponent();
      if (view && (view.constructor !== type || store.getConnectionState(model.id) !== model)) runtime.unmount(view);
    }
  }
  public paint(viewport: TTileRect | undefined, showLabels: boolean): void {
    this.dirty = false;
    this.batch.render(this.context.ctx, viewport);
    if (!showLabels) return;
    const { relativeX: x, relativeY: y, relativeWidth: w, relativeHeight: h } = this.context.camera.getCameraState();
    this.labels.render(this.context.ctx, viewport ?? { minX: -x, minY: -y, maxX: w - x, maxY: h - y });
  }
  public dispose(): void {
    this.unsubscribe();
    for (const model of this.previous) {
      const view = model.getViewComponent();
      if (view) this.context.graph.scene.runtime.unmount(view);
    }
    this.previous = [];
  }
}
