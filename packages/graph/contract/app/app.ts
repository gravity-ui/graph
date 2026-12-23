import {
  CanvasBlock,
  BlockGroups,
  Component,
  Scene,
  type BlockGroupsProps,
  type LayerProps,
  type GraphClassConstructor,
  type ChildDescriptor,
  type ComponentDescriptor,
  type Interface,
  ECanDrag,
  EWheelIntent,
  Graph,
  Layer,
  layerConfig,
  type TBlock,
  type TBlockProps,
  type TConnection,
  type TGraphColors,
  type TGraphConstants,
  type TGraphSettingsConfig,
  type TGraphSettingsPatch,
} from "@gravity-ui/graph";
import "@gravity-ui/graph/styles.css";

import "../../../../scripts/package-contract/shared/base.css";

const blocks = [
  {
    id: "source",
    is: "Block",
    x: 80,
    y: 100,
    width: 180,
    height: 100,
    name: "Source",
    anchors: [],
  },
  {
    id: "target",
    is: "Block",
    x: 500,
    y: 280,
    width: 180,
    height: 100,
    name: "Target",
    anchors: [],
  },
] satisfies TBlock[];

const connections = [
  {
    id: "source-to-target",
    sourceBlockId: "source",
    targetBlockId: "target",
  },
] satisfies TConnection[];

const root = document.querySelector<HTMLDivElement>("#graph");
if (!root) {
  throw new Error("Graph root was not found.");
}

const graph = new Graph(
  {
    blocks,
    connections,
    settings: {
      canDrag: { default: ECanDrag.ALL, touch: ECanDrag.ONLY_SELECTED },
      useBezierConnections: false,
    },
  },
  root
);

graph.start();
graph.zoomTo("center");

// Compile-only configuration checks; never called. Required-value reads must typecheck, and invalid patches must fail.
function checkResolvedConfigurationTypes() {
  // Strict consumers accept partial input and read complete values without assertions.
  const configuredGraph = new Graph(
    {
      settings: { input: { dragThreshold: 0 }, camera: { wheel: { zoomSpeed: 2 }, autoPan: { threshold: 32 } } },
    },
    undefined,
    { block: { border: "#123456" } },
    { system: { GRID_SIZE: 32 } }
  );
  const resolvedColors: TGraphColors = configuredGraph.api.getGraphColors();
  const resolvedConstants: TGraphConstants = configuredGraph.api.getGraphConstants();
  const resolvedSettings: TGraphSettingsConfig = configuredGraph.rootStore.settings.asConfig;
  const border: string = resolvedColors.block.border;
  const gridSize: number = resolvedConstants.system.GRID_SIZE;
  const panSpeed: number = resolvedSettings.camera.wheel.panSpeed;
  const dragThreshold: number = resolvedSettings.input.dragThreshold;
  const navigation: boolean = configuredGraph.rootStore.settings.getConfigFlag("camera").navigation;
  configuredGraph.updateSettings({ camera: { navigation: false, wheel: { zoomStep: 0.02 } } });
  configuredGraph.updateSettings({
    camera: {
      navigation: true,
      wheel: {
        resolveIntent: (event) => (event.ctrlKey || event.metaKey ? EWheelIntent.Zoom : EWheelIntent.PassThrough),
      },
    },
  });
  configuredGraph.api.setSetting("camera", { scaleMin: 0.5, scaleMax: 2, autoPan: { speed: 3 } });
  configuredGraph.resetSettings(["camera"]);
  // @ts-expect-error v2 has one camera navigation setting.
  configuredGraph.updateSettings({ canDragCamera: true });
  // @ts-expect-error wheel intent belongs to camera.wheel.
  configuredGraph.updateSettings({ resolveWheelIntent: () => "zoom" });
  // @ts-expect-error camera behavior is configured through settings.
  configuredGraph.setConstants({ camera: { SPEED: 2 } });
  // @ts-expect-error scale limits are settings, not transform state.
  configuredGraph.cameraService.set({ scaleMax: 2 });
  configuredGraph.updateSettings({ input: { clickPolicy: "exclusive" } });
  // @ts-expect-error clickPolicy accepts only the graph's two activation policies.
  configuredGraph.updateSettings({ input: { clickPolicy: "singleOnly" } });
  // @ts-expect-error dragThreshold is configured under input.
  configuredGraph.updateSettings({ dragThreshold: 8 });
  configuredGraph.updateSettings({ input: { dragThreshold: undefined } });
  configuredGraph.api.setSetting("input", { dragThreshold: 1 });
  configuredGraph.api.setSetting("canDrag", ECanDrag.NONE);
  // @ts-expect-error canDrag is a graph-level setting.
  configuredGraph.updateSettings({ input: { canDrag: ECanDrag.NONE } });
  configuredGraph.resetSettings(["input", "canDrag", "background"]);
  // @ts-expect-error resetSettings must reject unknown keys such as unknownSetting.
  configuredGraph.resetSettings(["unknownSetting"]);
  configuredGraph.resetSettings();
  // Verify color events expose complete normalized values: nested fields can be read without undefined guards.
  configuredGraph.on("colors-changed", ({ colors }) => {
    const color: string = colors.anchor.background;
    void color;
  });
  const { background, ...missingBackground } = resolvedSettings;
  // @ts-expect-error resolved state requires background, even when its value is undefined
  const incompleteSettings: TGraphSettingsConfig = missingBackground;
  void [background, incompleteSettings];
  // @ts-expect-error dragThreshold requires a number; setSetting must reject a string.
  configuredGraph.api.setSetting("input", { dragThreshold: "large" });
  // @ts-expect-error SCALES requires its complete tuple; a one-element replacement must be rejected.
  configuredGraph.setConstants({ block: { SCALES: [0.1] } });
  // @ts-expect-error legacy drag settings are removed in v2
  configuredGraph.updateSettings({ canChangeBlockGeometry: "all" });
  void [border, gridSize, panSpeed, dragThreshold, navigation];
}
void checkResolvedConfigurationTypes;

// Compile-only lookup checks; never called. Unguarded reads must fail so declarations cannot hide missing entities.
function checkNullableLookups(graph: Graph) {
  const block = graph.api.getBlockById("missing");
  const state = graph.rootStore.blocksList.getBlockState("missing");
  const connection = graph.rootStore.connectionsList.getConnectionState("missing");
  const anchor = state?.getAnchorData("missing");
  if (state) {
    // @ts-expect-error no anchor may be selected
    state.getSelectedAnchor().id;
  }
  if (connection) {
    // @ts-expect-error connection canvas views are absent until bound
    connection.getViewComponent().isMounted();
  }
  if (anchor && state) {
    // @ts-expect-error anchor canvas views are absent until bound
    state.getViewComponent()?.getAnchor(anchor.id).isMounted();
  }
  // @ts-expect-error block data may be absent
  block.id;
  // @ts-expect-error a block state may be absent
  state.id;
  // @ts-expect-error a connection state may be absent
  connection.id;
  // @ts-expect-error an anchor may be absent
  anchor.id;
  // @ts-expect-error An ID lookup must reject custom Meta type arguments because the ID does not establish that shape.
  graph.rootStore.blocksList.getBlockState<TBlock<{ custom: string }>>("missing");
  const connections = graph.rootStore.connectionsList.getConnectionStates(["missing"]);
  connections.forEach((connection) => { const id = connection.id; void id; });
}
void checkNullableLookups;

type CustomBlockData = TBlock<{ description: string }>;
type CustomBlockProps = TBlockProps & { accent: string };
// Compile-only custom block: verify declared Meta and props survive CanvasBlock generics. Never registered at runtime.
// The registry accepts this class, but the built-in renderer never supplies `accent`.
// Custom block data belongs in TBlock meta; see packages/graph/docs/system/graph-settings.md.
class CustomBlockTypeContract extends CanvasBlock<CustomBlockData, {}, CustomBlockProps> {
  getDescription(): string | undefined {
    return this.model.meta?.description;
  }
  getAccent(): string {
    return this.props.accent;
  }
  checkMetadataKeys() {
    // @ts-expect-error declared custom Meta does not contain arbitrary fields
    return this.connectedState.$state.value.meta?.unknownField;
  }
}
void CustomBlockTypeContract;
const customBlockRegistry: TGraphSettingsPatch = { blockComponents: { Custom: CustomBlockTypeContract } };
void customBlockRegistry;

type ComplexMeta = {
  payload: { status: "ready" | "busy"; rows: ReadonlyArray<{ key: string; values: readonly number[] }> };
  format: (value: number) => string;
};
class GenericCustomBlock<M extends ComplexMeta = ComplexMeta> extends CanvasBlock<
  TBlock<M>, {}, TBlockProps & { tone?: "light" | "dark" }
> {
  getRows(): ReadonlyArray<{ key: string; values: readonly number[] }> | undefined {
    return this.model.meta?.payload.rows;
  }
}
// Compile-only registrations; never called. Concrete, generic and specialized block classes must all be accepted.
function checkCustomBlockRegistration() {
  const config: TGraphSettingsPatch<TBlock<ComplexMeta>> = {
    blockComponents: { generic: GenericCustomBlock },
  };
  const graph = new Graph({ settings: { blockComponents: {
    custom: CustomBlockTypeContract,
    generic: GenericCustomBlock,
    specialized: GenericCustomBlock<ComplexMeta>,
  } } });
  graph.updateSettings(config);
  graph.updateSettings({ blockComponents: { custom: CustomBlockTypeContract } });
  // @ts-expect-error blockComponents must reject a constructor that does not produce a CanvasBlock.
  graph.updateSettings({ blockComponents: { invalid: class {} } });
}
void checkCustomBlockRegistration;

// Compile-only resource checks; never called. Unguarded optional resource reads must fail; guarded reads must compile.
function layerResourceContracts(layer: Layer) {
  // @ts-expect-error A base layer can be HTML-only.
  layer.getCanvas().width;
  // @ts-expect-error A base layer can be canvas-only.
  layer.getHTML().classList;
  // @ts-expect-error A base layer may have no drawing context.
  layer.context.ctx.clearRect(0, 0, 1, 1);
  // @ts-expect-error A base layer may have no canvas in its context.
  layer.context.graphCanvas.width;
  const canvas = layer.getCanvas();
  if (canvas) canvas.width = 100;
  const html = layer.getHTML();
  if (html) html.classList.add("custom-layer");
  if (layer.context.ctx) layer.context.ctx.clearRect(0, 0, 1, 1);
}
void layerResourceContracts;

// Type-only checks; this function is never called. Compile against source APIs and packed declarations.
// Deliberately invalid payloads/listeners must be rejected; unused expect-error directives detect
// regressions where an event name loses its payload type or inference becomes any.
function eventTypeContracts(graph: Graph, block: CanvasBlock) {
  graph.on("state-change", (event) => {
    const state: import("@gravity-ui/graph").GraphState = event.state;
    void state;
    // colors belongs to colors-changed; this access must fail for the inferred state-change payload.
    // @ts-expect-error state-change exposes { state: GraphState }, so event.colors is invalid.
    event.colors;
    // @ts-expect-error Graph event fields are available directly on the event.
    event.detail;
  });
  // Positive counterpart: object listeners must infer the complete colors-changed payload without annotating event.
  graph.on("colors-changed", { handleEvent: (event) => {
    const colors: TGraphColors = event.colors;
    void colors;
  } });
  graph.on("pointerover", (event) => { const source: PointerEvent | undefined = event.sourceEvent; void source; });
  graph.on("click", (gesture) => { const source: PointerEvent = gesture.event; void source; });
  graph.on("dragstart", (gesture) => gesture.claim({ owner: "contract" }));
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mousedown", () => {});
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mouseup", () => {});
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mousemove", () => {});
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mouseenter", () => {});
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mouseleave", () => {});
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mouseover", () => {});
  // @ts-expect-error Graph has no compatibility mouse events.
  graph.on("mouseout", () => {});
  const colorsEvent = graph.emit("colors-changed", { colors: graph.graphColors });
  const emittedColors: TGraphColors = colorsEvent.colors;
  void emittedColors;
  // @ts-expect-error colors-changed requires { colors: TGraphColors }; a state-change payload is invalid.
  graph.emit("colors-changed", { state: 0 });
  // @ts-expect-error Native mouse callbacks cannot handle scene gestures.
  graph.on("click", (event: MouseEvent) => { void event; });
  // @ts-expect-error state-change must reject an object listener expecting colors-changed.
  graph.on("state-change", { handleEvent: (event: { colors: TGraphColors }) => { void event; } });
  // @ts-expect-error off for state-change rejects native MouseEvent listeners.
  graph.off("state-change", (event: MouseEvent) => { void event; });
  block.listenEvents(["pointerenter", "pointerleave"], { handleEvent: (event) => { const pressed: boolean = event.pointerPressed; void pressed; } });
  // @ts-expect-error A keyboard listener cannot handle these hover events.
  block.listenEvents(["pointerenter", "pointerleave"], (event: KeyboardEvent) => { void event; });
  block.on("click", (gesture) => { const x: number = gesture.point.world.x; void x; });
  block.addEventListener("pointerenter", { handleEvent: (event) => { const native: PointerEvent | undefined = event.sourceEvent; void native; } });
  // @ts-expect-error Component gesture listeners receive a scene gesture.
  block.on("click", (event: KeyboardEvent) => { void event; });
  graph.layers.on("update-size", (size) => { const dpr: number = size.dpr; void dpr; });
  // @ts-expect-error Typed emitters reject unknown events.
  graph.layers.on("unknown", () => {});
  // @ts-expect-error update-size passes LayersRootSize to its listener, not a string.
  graph.layers.on("update-size", (size: string) => { void size; });
  // @ts-expect-error update-size requires a LayersRootSize argument, not a string.
  graph.layers.emit("update-size", "invalid");
  graph.hitTest.on("update", (hitTest) => { const box = hitTest.$usableRect.value; void box; });
}
void eventTypeContracts;

// Compile-only layer; never instantiated. Check event inference and native function this through protected wrappers.
class EventContractLayer extends Layer {
  protected afterInit() {
    this.onGraphEvent("state-change", { handleEvent: (event) => { const state: number = event.state; void state; } });
    this.onCanvasEvent("pointerdown", function(event) { const x: number = event.clientX; this.width = x; });
    this.onRootEvent("keydown", { handleEvent: (event) => { const key: string = event.key; void key; } });
    // @ts-expect-error keydown requires a KeyboardEvent object listener, not a MouseEvent listener.
    this.onRootEvent("keydown", { handleEvent: (event: MouseEvent) => { void event; } });
    // @ts-expect-error A keyboard listener cannot handle native pointerdown.
    this.onCanvasEvent("pointerdown", (event: KeyboardEvent) => { void event; });
    // @ts-expect-error Graph state-change rejects native MouseEvent listeners.
    this.onGraphEvent("state-change", { handleEvent: (event: MouseEvent) => { void event; } });
    super.afterInit();
  }
}
void EventContractLayer;

class RequiredPropsComponent extends Component<{ label: string }> {
  getLabel(): string {
    return this.props.label;
  }
}
function componentConstructionContracts(graph: Graph) {
  RequiredPropsComponent.create(
    { label: "child" },
    {
      ref: (instance) => {
        const label: string = instance.getLabel();
        void label;
        // @ts-expect-error A ref must infer this concrete component, which has no missingMethod.
        instance.missingMethod();
      },
    }
  );
  // @ts-expect-error A required label cannot be omitted from create.
  RequiredPropsComponent.create();
  // @ts-expect-error An empty props object cannot replace a required label.
  RequiredPropsComponent.create({});
  const descriptor: ComponentDescriptor<typeof RequiredPropsComponent> = RequiredPropsComponent.create({
    label: "checked",
  });
  const children: ChildDescriptor[] = [descriptor];
  // @ts-expect-error Raw children cannot bypass the concrete factory validation.
  const unchecked: ChildDescriptor = { klass: RequiredPropsComponent, props: {}, options: {} };
  void children;
  void unchecked;
  const mounted = new Scene().mount(RequiredPropsComponent.create({ label: "root" }));
  const label: string = mounted.getLabel();
  void label;
  // @ts-expect-error mount must require label props for this constructor.
  new Scene().mount(RequiredPropsComponent.create({}));
  graph.setConstants({
    selectionLayer: { SELECTABLE_ENTITY_TYPES: [CanvasBlock, CustomBlockTypeContract, GenericCustomBlock] },
  });
  // Structural geometry inputs must preserve the concrete custom/generic filter result.
  graph.getElementsOverPoint({ x: 0, y: 0 }, [CustomBlockTypeContract]).forEach((block) => block.getDescription());
  const cameraPoint = graph.cameraService.createCameraPoint({ x: 0, y: 0 });
  const genericBlock = graph.getElementOverPoint(cameraPoint, [GenericCustomBlock]);
  genericBlock?.getRows();
  // @ts-expect-error A filtered result is a typed generic block, not an untyped instance.
  genericBlock?.missingMethod();
  const found = graph.getElementsInViewport([CustomBlockTypeContract]);
  found.forEach((block) => {
    const description: string | undefined = block.getDescription();
    void description;
  });
}
void componentConstructionContracts;

// Compile-only contracts: layer injection and group mixins retain custom props and inherited methods.
class RequiredLayer extends Layer<LayerProps & { label: string }> {
  public getLabel() {
    return this.props.label;
  }
}
class CustomGroups extends BlockGroups<BlockGroupsProps & { label: string }> {
  public getLabel() {
    return this.props.label;
  }
}
function layerAndGroupConstructionContracts(graph: Graph) {
  const layer = graph.addLayer(RequiredLayer, { label: "custom" });
  const label: string = layer.getLabel();
  // @ts-expect-error Graph injects camera/graph/root, but the custom label remains required.
  graph.addLayer(RequiredLayer, {});
  const Groups = CustomGroups.withPredefinedGroups();
  const groups = graph.addLayer(Groups, { label });
  groups.getLabel();
  groups.defineGroups([]);
  // @ts-expect-error A mixin must not erase required props from its custom base.
  graph.addLayer(Groups, {});
  const Grouped = CustomGroups.withBlockGrouping({
    groupingFn: () => ({}),
    mapToGroups: (id, { rect }) => ({ id, rect }),
  });
  graph.addLayer(Grouped, { label }).getLabel();
  // Utility types are named imports and do not require global declaration injection.
  const ctor: GraphClassConstructor<RequiredLayer> = RequiredLayer;
  const publicLayer: Interface<RequiredLayer> = layer;
  void ctor;
  void publicLayer;
}
void layerAndGroupConstructionContracts;

class NoPropsComponent extends Component { constructor() { super({}); } }
class OptionalPropsComponent extends Component<{ label: string }> {
  constructor(props = { label: "default" }) { super(props); }
}
// Constructors with zero or optional arguments must remain callable through the factories.
function optionalComponentConstructionContracts() {
  NoPropsComponent.create(); new Scene().mount(NoPropsComponent.create());
  OptionalPropsComponent.create(); new Scene().mount(OptionalPropsComponent.create());
  // @ts-expect-error Supplied optional props still need their required label field.
  OptionalPropsComponent.create({});
}
void optionalComponentConstructionContracts;

type TFixtureLabelLayerProps = LayerProps & { label: string };
class FixtureLabelLayer extends Layer<TFixtureLabelLayerProps> {}

function checkLayerConfiguration() {
  const graph = new Graph({ layers: [layerConfig(FixtureLabelLayer, { label: "ok" })] });
  // @ts-expect-error a required custom layer prop must be supplied
  layerConfig(FixtureLabelLayer, {});
  // @ts-expect-error unknown layer props are rejected
  layerConfig(FixtureLabelLayer, { label: "ok", unknown: 1 });
  // @ts-expect-error raw tuples bypass the constructor check and are not accepted
  new Graph({ layers: [[FixtureLabelLayer, { label: "ok" }]] });
  // @ts-expect-error structural copies bypass the constructor check and are not accepted
  new Graph({ layers: [{ layer: FixtureLabelLayer, props: { label: "ok" } }] });
  return graph;
}
void checkLayerConfiguration;

// Compile-only: nullable and optional constructor input must still require custom props.
declare class FixtureNullableLayer extends Layer<TFixtureLabelLayerProps> {
  constructor(props: TFixtureLabelLayerProps | null);
}
declare class FixtureOptionalLayer extends Layer<TFixtureLabelLayerProps> {
  constructor(props?: TFixtureLabelLayerProps);
}
function checkNullableLayerInput() {
  layerConfig(FixtureNullableLayer, { label: "ok" });
  layerConfig(FixtureOptionalLayer, { label: "ok" });
  // @ts-expect-error null in the constructor input does not relax required props
  layerConfig(FixtureNullableLayer, {});
  // @ts-expect-error an optional constructor parameter does not relax required props
  layerConfig(FixtureOptionalLayer, {});
}
void checkNullableLayerInput;
