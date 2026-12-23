import {
  CanvasBlock,
  GraphComponent,
  Graph,
  Layer,
  MultipleSelectionBucket,
  type TBlock,
  type TBlockProps,
  type LayerProps,
  type ConnectionState,
  type TConnection,
  type TAnchor,
  type BlockState,
  type Anchor,
  type TConnectionId,
  type TPoint,
  type TPort,
} from "@gravity-ui/graph";

// Compile in strict and non-strict consumers, against source and packed declarations.
export function coreOperations(graph: Graph, connection: ConnectionState, block: BlockState, anchor: TAnchor) {
  const selectedAnchor: TAnchor | undefined = block.getSelectedAnchor();
  void selectedAnchor;
  const id: TConnectionId = connection.id;
  const snapshotId: TConnectionId = connection.toJSON().id;
  const endpoints: [TPoint, TPoint] | undefined = connection.$geometry.value;
  const view: GraphComponent | undefined = connection.getViewComponent();
  const anchorView: Anchor | undefined = block.getViewComponent()?.getAnchor(anchor.id);
  const tile = { id: "custom", x: 0, y: 0, zIndex: 1, primitives: [] };
  graph.scene.entities.add({ ...tile, entityType: CanvasBlock });
  graph.scene.entities.update({ id: tile.id, x: 1 });
  graph.scene.entities.delete({ id: tile.id });
  // @ts-expect-error The style class declares the string address used in tags and queries.
  graph.scene.entities.add({ ...tile, entityType: "block" });
  // @ts-expect-error Data writes do not expose scene store style rows.
  graph.scene.entities.update({ id: tile.id, styleId: 1 });
  graph.api.updateBlock({ id: "gone", x: 0 });
  graph.api.updateConnection("gone", { sourceBlockId: 0 });
  graph.api.setAnchorSelection("gone", "gone", true);
  graph.cameraService.resize({ width: 100 });
  graph.dragService.startDrag({});
  const bucket = new MultipleSelectionBucket("custom", undefined, undefined, (ids: string[]) =>
    ids.map((id) => ({ id, width: 100 }))
  );
  const width: number = bucket.$selectedEntities.value[0].width;
  // @ts-expect-error The resolver returns entities without a height.
  void bucket.$selectedEntities.value[0].height;
  const manager = graph.selectionService;
  manager.registerBucket(bucket);
  const port: TPort<string> = { id: 0, x: 0, y: 0, meta: "metadata" };
  // @ts-expect-error connection creation events are declared by @gravity-ui/graph-connection-editing
  graph.on("connection-created", () => undefined);
  void [id, snapshotId, endpoints, view, anchorView, port, width];
}

type Meta = { label: string; count: number };
class TypedBlock<T extends Meta = Meta> extends CanvasBlock<TBlock<T>, {}, TBlockProps> {
  metadata(): T | undefined {
    return this.connectedState.asTBlock().meta;
  }
}
class TypedLayer<T extends { name: string }> extends Layer<LayerProps & { data: T }> {
  metadata(): T {
    return this.props.data;
  }
}
export function genericAuthoring(graph: Graph) {
  const block = TypedBlock.create({ id: 0 });
  const layer = graph.addLayer(TypedLayer<{ name: string; extra: number }>, { data: { name: "custom", extra: 1 } });
  const extra: number = layer.metadata().extra;
  const data: TConnection = { sourcePortId: 0, targetPortId: Symbol("endpoint") };
  void [block, extra, data];
}
export function extractedLayerEvents(graph: Graph) {
  // @ts-expect-error Block duplication events are declared only by @gravity-ui/graph-duplicate-block.
  graph.on("blocks-duplicate", () => undefined);
}
