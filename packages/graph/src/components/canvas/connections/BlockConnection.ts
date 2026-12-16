import intersects from "intersects";

import type { TComponentMode } from "../../../lib/CoreComponent";
import type { TPathGap, TPathInteraction, TScenePrimitive, TSceneStroke, TSceneStyle } from "../../../lib/scene/types";
import { resolveSceneSize } from "../../../lib/scene/utils/size";
import { largestSize } from "../../../lib/scene/webgl/order/levelBounds";
import { HitBoxData } from "../../../services/HitTest";
import type { GraphClickEvent } from "../../../services/input/press";
import { ESelectionStrategy } from "../../../services/selection/types";
import type { TStyleParts } from "../../../services/styles/types";
import { connectionSelectionColorTag } from "../../../services/tags/builtinTags";
import { TConnection } from "../../../store/connection/ConnectionState";
import { HAS_NODE_ENV } from "../../../utils/development";
import { isMetaKeyEvent } from "../../../utils/functions";
import { cachedMeasureText } from "../../../utils/renderers/text";
import { TPoint, TRect } from "../../../utils/types/shapes";

import { BaseConnection, TBaseConnectionProps, TBaseConnectionState } from "./BaseConnection";
import { Path2DRenderInstance, TPathBounds } from "./BatchPath2D";
import { BlockConnections, TGraphConnectionsContext } from "./BlockConnections";
import { ConnectionLabel } from "./Label";
import type { IConnectionLabelOwner } from "./Label";
import { blockGeometry } from "./geometry";
import type { TConnectionGeometry, TConnectionGeometryFn } from "./geometry";
import { distanceToArrow, distanceToSegments } from "./geometry/distance";
import { measurePath } from "./geometry/pathMetrics";
import { stockBezierSegments } from "./geometry/segments";
import { turnedPolylineStrokes } from "./geometry/utils/polylineStroke";
import { getLabelCoords } from "./labelHelper";
import { SceneLine } from "./lines";
import type { ConnectionLine, TConnectionLineClass, TLineStroke } from "./lines";
import { getSelectionColor } from "./lines/ConnectionLine";
import { arrowSegments } from "./lines/SceneLine";
import type { TMultipointConnection } from "./types";
import { hasChangedValue } from "./utils/hasChangedValue";
import { warnRemovedConnectionMethods } from "./utils/removedMethods";
import { hitRouteLabel, layoutRouteLabels } from "./utils/routeLabels";
import type { TRouteLabelLayout } from "./utils/routeLabels";

export type TConnectionProps = TBaseConnectionProps & {
  useBezier: boolean;
  bezierDirection: "vertical" | "horizontal";
  useTightBezierBounds?: boolean;
  showConnectionArrows: boolean;
  showConnectionLabels: boolean;
};

export type TBlockConnection = {
  id: string;
  addInRenderOrder(cmp: Path2DRenderInstance, setting: object): void;
  removeFromRenderOrder(cmp: Path2DRenderInstance): void;
};

/** The geometry input of connections without `points`. */
const NO_POINTS: readonly TPoint[] = Object.freeze([]);

function sceneStroke(stroke: TLineStroke): TSceneStroke {
  return { color: stroke.color, width: stroke.width, dash: stroke.dash?.pattern.slice() };
}

/** Connection geometries may reuse their buffers. The scene owns the shaft until its next published update. */
function snapshotShaft(primitives: TScenePrimitive[]): TScenePrimitive[] {
  const shaft = primitives[0];
  if (shaft?.kind === "path" && shaft.part === "line") {
    const segments = shaft.segments.slice();
    if (stockBezierSegments.has(shaft.segments)) stockBezierSegments.add(segments);
    if (turnedPolylineStrokes.has(shaft.segments)) turnedPolylineStrokes.add(segments);
    primitives[0] = { ...shaft, segments };
  }
  return primitives;
}

function sameNumbers(a: ArrayLike<number> | undefined, b: ArrayLike<number> | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

function sameGaps(a: readonly TPathGap[] | undefined, b: readonly TPathGap[] | undefined): boolean {
  return a === b || Boolean(a && b && a.length === b.length && a.every((gap, i) => sameNumbers(gap, b[i])));
}

function sameStroke(a: TSceneStroke | undefined, b: TSceneStroke | undefined): boolean {
  return (
    a === b ||
    Boolean(
      a && b && a.color === b.color && a.align === b.align && Object.is(a.width, b.width) && sameNumbers(a.dash, b.dash)
    )
  );
}

/** Both lists came from this component's standard shaft, arrow and label writer. External primitives always republish. */
function samePrimitive(a: TScenePrimitive, b: TScenePrimitive): boolean {
  if (a === b) return true;
  if (
    a.kind !== b.kind ||
    a.part !== b.part ||
    a.minScale !== b.minScale ||
    a.maxScale !== b.maxScale ||
    a.levelMask !== b.levelMask
  )
    return false;
  if (a.kind === "path" && b.kind === "path") {
    return (
      sameStroke(a.stroke, b.stroke) &&
      sameStroke(a.canvasStroke, b.canvasStroke) &&
      a.closed === b.closed &&
      sameGaps(a.gaps, b.gaps) &&
      a.arrowPosition === b.arrowPosition &&
      a.effect?.effect === b.effect?.effect &&
      Object.is(a.effect?.minScale, b.effect?.minScale) &&
      Object.is(a.effect?.maxScale, b.effect?.maxScale) &&
      sameNumbers(a.effect?.params, b.effect?.params) &&
      a.effectShowsSelection === b.effectShowsSelection &&
      a.interaction?.hovered === b.interaction?.hovered &&
      a.interaction?.selected === b.interaction?.selected &&
      a.interaction?.selectionColor === b.interaction?.selectionColor &&
      stockBezierSegments.has(a.segments) === stockBezierSegments.has(b.segments) &&
      turnedPolylineStrokes.has(a.segments) === turnedPolylineStrokes.has(b.segments) &&
      sameNumbers(a.segments, b.segments)
    );
  }
  if (a.kind === "polygon" && b.kind === "polygon")
    return a.fill === b.fill && sameStroke(a.stroke, b.stroke) && sameNumbers(a.points, b.points);
  return !hasChangedValue(a, b) && !hasChangedValue(b, a);
}

export class BlockConnection<T extends TConnection = TConnection>
  extends BaseConnection<TConnectionProps, TBaseConnectionState, TGraphConnectionsContext, T>
  implements IConnectionLabelOwner
{
  /**
   * Retained connections submit their line, arrow and labels together. A subclass that draws in `render()` or
   * relies on other per-frame hooks declares
   * `static override readonly mode = "immediate";`.
   */
  public static override readonly mode: TComponentMode = "retained";

  /** The line's appearance and optional Canvas drawing hooks. The graph scene picks its renderer. */
  public static line: TConnectionLineClass = SceneLine;

  /** Pure shape: cubic segments and the arrow, with optional label positions along the route. */
  public static geometry: TConnectionGeometryFn = blockGeometry;

  public declare readonly __styleParts?: TStyleParts<"line" | "arrow" | "labelBackground" | "label">;

  public readonly cursor = "pointer";

  /** Created in the constructor: `new (this.constructor.line)(this)`. Owns the look and the line and arrow items. */
  protected readonly line: ConnectionLine;

  private readonly lineUsesCanvasHooks: boolean;

  protected labelGeometry: { x: number; y: number; width: number; height: number } | undefined = undefined;

  private labelPaintGeometry?: TRect;

  private routeDistances?: Float64Array;

  private routeLabels?: TRouteLabelLayout;

  private labelFont = "";

  private pathBounds: TPathBounds | undefined;

  /** Context the current geometry was computed with; constants and label sizes live there. */
  private geometryContext?: TGraphConnectionsContext;

  /** The result of `static geometry` from the last recomputation. */
  private shape: TConnectionGeometry | undefined;

  private unsubscribeLabelFontSize?: () => void;

  /** The standard label as an item of the layer's label pass. */
  protected labelShape = new ConnectionLabel(this);

  /** World rectangle of `labelGeometry` from the last bounds update. */
  private labelWorldBounds: TPathBounds | undefined;

  private pendingSceneUpdate?: "appearance" | "placement";

  private submittedPrimitives?: readonly TScenePrimitive[];

  private sceneHitStyle?: TSceneStyle;

  private sceneHitHalfWidth = 0;

  private sceneInteraction?: TPathInteraction;

  private sceneSelectionColor?: string;

  /**
   * Creates a new BlockConnection instance.
   *
   * @param props - The connection properties including showConnectionArrows setting
   * @param parent - The parent BlockConnections component
   */
  constructor(props: TConnectionProps, parent: BlockConnections) {
    super(props, parent);
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production")
      warnRemovedConnectionMethods(this.constructor, BlockConnection);

    const LineClass = (this.constructor as typeof BlockConnection).line;
    // The line class checks the connection type on its side (see TConnectionLineClass); the connection is this one.
    this.line = new LineClass(this as never);
    this.lineUsesCanvasHooks = this.line.usesCanvasDrawing();
    this.updateLine(this.state, props);
  }

  /**
   * Moves the line and arrow items to the group and z-level of the state and keeps the label pass in step.
   *
   * Takes the props explicitly: during `propsChanged()` `this.props` still holds the previous values.
   */
  private updateLine(state: TBaseConnectionState = this.state, props: TConnectionProps = this.props): void {
    if (this.usesSceneDrawing() && this.geometryContext) {
      // Visibility can change before a queued data update. Refresh widths and bounds together.
      if (!this.geometryDirty) this.invalidateLine();
      return;
    }
    this.line.readStrokes(state, props);
    this.updateDrawing(state, props);
  }

  protected hasCanvasDecorations(defaultAfterRender?: BlockConnection["afterRender"]): boolean {
    return (
      this.afterRender !== defaultAfterRender ||
      this.renderLabel !== BlockConnection.prototype.renderLabel ||
      this.renderLabelText !== BlockConnection.prototype.renderLabelText
    );
  }

  private usesSceneDrawing(): boolean {
    const mode = (this.constructor as typeof BlockConnection).mode;
    return mode === "retained" && !this.lineUsesCanvasHooks && !this.hasCanvasDecorations();
  }

  /** @internal Only the built-in connection delegates its selection appearance to the scene. */
  public override get usesSceneSelection(): boolean {
    return this.constructor === BlockConnection && this.line.constructor === SceneLine && this.usesSceneDrawing();
  }

  private updateDrawing(state: TBaseConnectionState = this.state, props: TConnectionProps = this.props): void {
    if (this.usesSceneDrawing()) {
      this.syncScene(state, props);
    } else {
      this.line.updateItems(state, props);
      this.syncLabel(this.getBatchZIndex(state));
    }
  }

  private syncSelectionColor(color?: string): void {
    if (this.sceneSelectionColor === color) return;
    this.sceneSelectionColor = color;
    const tags = this.context.graph.scene.tags;
    if (color) tags.add(connectionSelectionColorTag, { connection: new Map([[this.props.id, color]]) });
    else tags.delete(connectionSelectionColorTag, { connection: [this.props.id] });
  }

  private syncScene(state: TBaseConnectionState, props: TConnectionProps): void {
    if (this.usesSceneSelection) this.syncSelectionColor(state.styles?.selectedBackground || undefined);
    const geometry = this.shape;
    const pathBounds = this.pathBounds;
    const visible = this.isRenderAllowed();
    if (!visible || !geometry || !pathBounds) {
      this.updateScenePlacement(true);
      return;
    }
    const primitives = this.scenePrimitives(geometry, state, props);
    const label = this.labelWorldBounds ?? pathBounds;
    const bounds = {
      minX: Math.min(pathBounds[0], label[0]),
      minY: Math.min(pathBounds[1], label[1]),
      maxX: Math.max(pathBounds[2], label[2]),
      maxY: Math.max(pathBounds[3], label[3]),
    };
    const standardLabels = this.appendSceneLabels === BlockConnection.prototype.appendSceneLabels;
    const current = this.getSceneElementView()?.primitives;
    const reuse =
      standardLabels &&
      current !== undefined &&
      current === this.submittedPrimitives &&
      current.length === primitives.length &&
      primitives.every((primitive, i) => samePrimitive(primitive, current[i]));
    const next = reuse ? current : snapshotShaft(primitives);
    this.writeSceneElement({ x: 0, y: 0, zIndex: this.zIndex, bounds, primitives: next, hidden: false, childOrder: 0 });
    this.submittedPrimitives = standardLabels ? next : undefined;
  }

  protected override onSceneStyleChange(style: TSceneStyle): void {
    const labelsWereVisible = this.routeLabels && this.isScenePartVisible("label");
    const previous = this.sceneHitStyle;
    this.sceneHitStyle = style;
    // A user rule can attach a shader even to the built-in shaft. Only such effects need per-path interaction.
    const refreshInteraction =
      this.usesSceneSelection && this.hasLineEffect() && this.sceneInteraction?.selected !== this.isSelected();
    if (refreshInteraction || (this.routeLabels && labelsWereVisible !== this.isScenePartVisible("label"))) {
      this.pendingSceneUpdate = "appearance";
      this.performRender();
    }
    this.syncStrokeBounds(style, previous);
  }

  private syncStrokeBounds(style: TSceneStyle, previous: TSceneStyle | undefined): void {
    const line = style.parts?.line?.width;
    const arrow = style.parts?.arrow?.width;
    if (line === previous?.parts?.line?.width && arrow === previous?.parts?.arrow?.width) return;
    this.sceneHitHalfWidth = Math.max(largestSize(line ?? 0), largestSize(arrow ?? 0)) / 2;
    // The style can change while delegated. Keep the index and tree current without rebuilding the path.
    if (this.isEntityAvailable() && this.hasGeometry()) {
      this.updateHitBox();
      this.updateCullingBounds();
    }
  }

  private hasLineEffect(): boolean {
    const style = this.sceneHitStyle;
    const effect = style?.parts?.line?.effect;
    return Boolean(effect === undefined ? style?.base?.line?.effect : effect);
  }

  private getSceneInteraction(state: TBaseConnectionState, supplied?: TPathInteraction): TPathInteraction | undefined {
    if (supplied) return { ...supplied };
    if (this.usesSceneSelection && !this.hasLineEffect()) {
      this.sceneInteraction = undefined;
      return undefined;
    }
    const hovered = Boolean(state.hovered);
    const selected = this.isSelected();
    const selectionColor = getSelectionColor(this, state);
    const current = this.sceneInteraction;
    if (current?.hovered === hovered && current.selected === selected && current.selectionColor === selectionColor) {
      return { ...current };
    }
    this.sceneInteraction = { hovered, selected, selectionColor };
    return { ...this.sceneInteraction };
  }

  private scenePrimitives(
    geometry: TConnectionGeometry,
    state: TBaseConnectionState,
    props: TConnectionProps
  ): TScenePrimitive[] {
    const appearance = this.line.getSceneStrokeEffect();
    const strokes = this.line.getSceneStrokes();
    const effect = appearance?.effect;
    const shaft: Extract<TScenePrimitive, { kind: "path" }> = {
      kind: "path",
      part: "line",
      segments: geometry.segments,
      gaps: this.routeLabels && this.isScenePartVisible("label") ? this.routeLabels.gaps : undefined,
      stroke: sceneStroke(appearance?.stroke ?? strokes.shaft),
      canvasStroke: effect ? sceneStroke(strokes.shaft) : undefined,
      effect: effect && { ...effect, params: effect.params?.slice() ?? [] },
      interaction: this.getSceneInteraction(state, appearance?.interaction),
      effectShowsSelection: appearance?.effectShowsSelection,
    };
    const primitives: TScenePrimitive[] = [shaft];
    const arrow = this.getSceneArrow(geometry, props);
    if (arrow && strokes.arrow && arrow.points.length >= 4) {
      const { points, closed } = arrow;
      const stroke = sceneStroke(strokes.arrow);
      if (arrow.position !== undefined && points.length === 6) {
        primitives.push({
          kind: "path",
          part: "arrow",
          segments: arrowSegments(arrow),
          closed,
          arrowPosition: arrow.position,
          stroke,
        });
      } else {
        if (closed) {
          for (let i = 2; i + 3 < points.length; i += 2) {
            const triangle =
              points.length === 6
                ? points.slice()
                : new Float32Array([points[0], points[1], points[i], points[i + 1], points[i + 2], points[i + 3]]);
            primitives.push({ kind: "polygon", part: "arrow", points: triangle, fill: stroke.color });
          }
        }
        primitives.push({ kind: "path", part: "arrow", segments: arrowSegments(arrow), stroke });
      }
    }
    this.appendSceneLabels(primitives, state);
    return primitives;
  }

  private getSceneArrow(geometry: TConnectionGeometry, props: TConnectionProps): TConnectionGeometry["arrow"] {
    const arrow = props.showConnectionArrows ? geometry.arrow : undefined;
    const labels = this.routeLabels?.labels;
    if (!arrow || !labels || !this.isScenePartVisible("label")) return arrow;
    const { points } = arrow;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < points.length; i += 2) {
      minX = Math.min(minX, points[i]);
      minY = Math.min(minY, points[i + 1]);
      maxX = Math.max(maxX, points[i]);
      maxY = Math.max(maxY, points[i + 1]);
    }
    if (
      labels.some(({ bounds }) =>
        intersects.boxBox(minX, minY, maxX - minX, maxY - minY, bounds.x, bounds.y, bounds.width, bounds.height)
      )
    )
      return undefined;
    return arrow;
  }

  protected appendSceneLabels(primitives: TScenePrimitive[], state: TBaseConnectionState): void {
    if (!this.routeLabels && (!state.label || !this.labelPaintGeometry)) return;
    const rect = this.labelPaintGeometry;
    const [top, right, , left] = this.context.constants.connection.LABEL.INNER_PADDINGS;
    const size = this.context.connectionLabelFontSize.peek();
    const { background, text } = this.getLabelColors(state);
    const label = {
      kind: "text",
      part: "label",
      color: text,
      family: "sans-serif",
      size,
      lineHeight: size,
      wrap: false,
    } as const;
    if (this.routeLabels) {
      for (const { text, x, y, width, height, rotation } of this.routeLabels.labels) {
        primitives.push({
          ...label,
          text,
          x,
          y,
          width,
          height,
          rotation,
          align: "center",
          verticalAlign: "middle",
        });
      }
    } else if (rect && state.label) {
      primitives.push(
        { kind: "rect", part: "labelBackground", ...rect, fill: background },
        { ...label, text: state.label, x: rect.x + left, y: rect.y + top, width: rect.width - left - right + 1 }
      );
    }
  }

  protected getLabelColors({ hovered }: TBaseConnectionState): { background: string; text: string } {
    const selected = !this.usesSceneSelection && this.isSelected();
    const colors = this.context.colors.connectionLabel;
    return {
      background: (selected && colors.selectedBackground) || (hovered && colors.hoverBackground) || colors.background,
      text: (selected && colors.selectedText) || (hovered && colors.hoverText) || colors.text,
    };
  }

  /** Batch z-level: selected and hovered connections are drawn above the others. */
  public getBatchZIndex(state: TBaseConnectionState = this.state): number {
    return this.isSelected() || state.hovered ? this.zIndex + 10 : this.zIndex;
  }

  /**
   * Re-reads the line's look: for looks that depend on data outside the connection's store. It also re-evaluates
   * an `isRenderAllowed()` override that reads such data, for the line, its arrow and the label.
   */
  public invalidateLine(): void {
    // An unmounted connection has left the batch and the label pass.
    if (!this.isEntityAvailable()) return;
    this.pendingSceneUpdate = undefined;
    const lineHalfWidth = this.line.getLineHalfWidth();
    const arrowHalfWidth = this.line.getArrowHalfWidth();
    this.line.readStrokes();
    if (lineHalfWidth !== this.line.getLineHalfWidth() || arrowHalfWidth !== this.line.getArrowHalfWidth()) {
      // Bounds and the hit box pad by half the stroke widths.
      this.updateBounds();
      this.updateCullingBounds();
    }
    this.updateDrawing();
  }

  /** Keeps the label pass in step with the label's bounds, visibility and z-level. */
  private syncLabel(zIndex: number = this.getBatchZIndex()): void {
    if (this.usesSceneDrawing()) return;
    if (this.labelWorldBounds) this.context.labels.update(this.labelShape, zIndex);
    else this.context.labels.delete(this.labelShape);
  }

  /** World rectangle of the label, including decorations prepared in `updateLabelGeometry()`. */
  public getLabelBounds(): TPathBounds | undefined {
    return this.labelWorldBounds;
  }

  /** Called by the label pass for a label in the viewport. */
  public renderLabel(ctx: CanvasRenderingContext2D): void {
    this.renderLabelText(ctx);
  }

  protected override willMount(): void {
    super.willMount();
    // The first value needs no update: mounting has just registered the line (BaseConnection.willMount).
    let mounting = true;
    this.subscribeSignal(this.connectedState.$hidden, () => {
      if (!mounting) this.updateLine();
    });
    mounting = false;
    this.syncLabelSubscription();
  }

  private routeLabelSpecs() {
    return this.shape?.labels && this.usesSceneDrawing() ? this.shape.labels : undefined;
  }

  private syncLabelSubscription(props: TConnectionProps = this.props): void {
    const specs = this.routeLabelSpecs();
    if (!props.showConnectionLabels || (specs ? specs.length === 0 : !this.state.label)) {
      this.unsubscribeLabelFontSize?.();
      this.unsubscribeLabelFontSize = undefined;
    } else if (!this.unsubscribeLabelFontSize) {
      const fontSize = this.context.connectionLabelFontSize;
      let previous = fontSize.peek();
      this.unsubscribeLabelFontSize = fontSize.subscribe((next) => {
        if (previous === next) return;
        previous = next;
        // Offscreen labels can grow into the viewport; keep their bounds current without recomputing the geometry.
        this.updateBounds();
        this.updateCullingBounds();
        this.updateDrawing();
      });
    }
  }

  /** Hidden or shown (by `setVisibility` or by delegation): the line follows `isRenderAllowed()`. */
  protected override hiddenChanged(hidden: boolean): void {
    super.hiddenChanged(hidden);
    this.updateLine();
  }

  /**
   * The batch draws the line and arrow when the connection may render, so one `isRenderAllowed()`
   * override hides both. State and props changes re-evaluate it; other changes call `invalidateLine()`.
   */
  public isPathVisible(): boolean {
    return this.isRenderAllowed();
  }

  /**
   * The geometry of the last recomputation; undefined without endpoints or when the geometry function returns none.
   */
  public getGeometry(): TConnectionGeometry | undefined {
    return this.shape;
  }

  /** Draws after the connection's chunk in the Path2D batch; WebGL never calls it. */
  public afterRender?(ctx: CanvasRenderingContext2D): void;

  /** World bounds of what `afterRender()` draws, joined into the batch bounds. Default: none. */
  protected getAfterRenderBounds(): TPathBounds | undefined {
    return undefined;
  }

  /** Bounds of the line and its arrow; tree culling and the hit box also cover the label. */
  public getPathBounds(): TPathBounds | undefined {
    return this.pathBounds;
  }

  protected override shouldReceiveParentProps(props: Readonly<TConnectionProps> | undefined): boolean {
    // Extensions keep their full reconciliation lifecycle; only the built-in view skips unchanged parent props.
    return (
      this.constructor !== BlockConnection ||
      hasChangedValue(props, this.__data.nextProps ?? this.props) ||
      this.hasDispatchObserver("graph-component-change")
    );
  }

  protected override propsChanged(nextProps: TConnectionProps) {
    super.propsChanged(nextProps);
    if (!this.usesSceneDrawing() && hasChangedValue(nextProps, this.props)) this.updateLine(this.state, nextProps);
  }

  protected override stateChanged(nextState: TBaseConnectionState) {
    super.stateChanged(nextState);
    if (!this.usesSceneDrawing()) this.updateLine(nextState);
  }

  /** An explicit connection update can refresh a custom stroke supplied outside the component data. */
  protected override shouldUpdateScene(
    _nextProps: TConnectionProps,
    _nextState: TBaseConnectionState,
    _nextContext: TGraphConnectionsContext
  ): boolean {
    return true;
  }

  protected override willApplyData(
    nextProps: TConnectionProps,
    nextState: TBaseConnectionState,
    nextContext: TGraphConnectionsContext,
    derivedAfterProps = false
  ): void {
    if (!this.geometryContext) return; // The initial port subscription builds from the applied data.
    const scene = this.usesSceneDrawing();
    if (scene && !derivedAfterProps && !this.shouldUpdateScene(nextProps, nextState, nextContext)) {
      // Vetoing an appearance rebuild still applies standard route edits, visibility and painter order.
      if (
        (nextState as Partial<TMultipointConnection>).points ===
          (this.state as Partial<TMultipointConnection>).points &&
        !hasChangedValue(nextProps, this.props)
      ) {
        this.pendingSceneUpdate ??= "placement";
        return;
      }
    }
    if (
      derivedAfterProps ||
      nextContext !== this.geometryContext ||
      hasChangedValue(nextProps, this.props) ||
      hasChangedValue(nextState, this.state)
    ) {
      this.geometryDirty = true;
    } else if (scene && this.__data.nextState) {
      // Re-read custom strokes on an explicit update even when the stored fields are equal.
      this.pendingSceneUpdate = "appearance";
    }
  }

  protected override checkData(): boolean {
    const changed = super.checkData();
    const pending = this.pendingSceneUpdate;
    if (pending) {
      this.pendingSceneUpdate = undefined;
      const visible = this.isRenderAllowed();
      if (pending === "appearance" || (visible && this.getSceneElementView()?.hidden !== false)) this.updateLine();
      else this.updateScenePlacement(!visible, this.zIndex);
    }
    if (changed) this.syncLabelSubscription();
    return changed;
  }

  public get zIndex() {
    return this.context.constants.connection.DEFAULT_Z_INDEX;
  }

  /** A connection is drawn and hit only with endpoints and a shape from its geometry function. */
  protected override hasGeometry(): boolean {
    return super.hasGeometry() && this.shape !== undefined;
  }

  /**
   * The corners of the line's bounds (`line.getBounds()`) and of `getAfterRenderBounds()`. Updates the label first:
   * `getBBox()` joins it for the hit box and tree culling.
   */
  protected override collectBoundsPoints(props: TConnectionProps = this.props): TPoint[] {
    this.updateLabelGeometry(props);
    const points: TPoint[] = [];
    const addCorners = (bounds: TPathBounds | undefined): void => {
      if (bounds) points.push({ x: bounds[0], y: bounds[1] }, { x: bounds[2], y: bounds[3] });
    };
    if (this.shape) addCorners(this.line.getBounds(this.shape));
    addCorners(this.getAfterRenderBounds());
    return points;
  }

  /**
   * The hit test reaches half the stroke width past the line and the arrow (the wider of them while arrows are shown),
   * plus `THRESHOLD_LINE_HIT`: the hit box pads by as much, so the broad phase never cuts the hit test off.
   */
  protected override getHitBoxPadding(): number {
    return (
      super.getHitBoxPadding() +
      Math.max(this.line.getLineHalfWidth(), this.line.getArrowHalfWidth() ?? 0, this.sceneHitHalfWidth)
    );
  }

  /** The bounds and the label, joined with the arrow's points while arrows are shown: the hit test covers the arrow. */
  protected override getHitBoxRect(): TRect {
    const rect = super.getHitBoxRect();
    const arrow = this.line.getArrowHalfWidth() === undefined ? undefined : this.shape?.arrow?.points;
    if (!arrow || arrow.length < 2) return rect;
    let minX = rect.x;
    let minY = rect.y;
    let maxX = rect.x + rect.width;
    let maxY = rect.y + rect.height;
    for (let i = 0; i + 1 < arrow.length; i += 2) {
      minX = Math.min(minX, arrow[i]);
      minY = Math.min(minY, arrow[i + 1]);
      maxX = Math.max(maxX, arrow[i]);
      maxY = Math.max(maxY, arrow[i + 1]);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  /** The line's bounds joined with the standard label's: the hit box and tree culling cover the label. */
  protected override getBBox(): Readonly<[minX: number, minY: number, maxX: number, maxY: number]> {
    const bBox = super.getBBox();
    const label = this.labelGeometry;
    if (!label || !this.hasGeometry()) return bBox;
    return [
      Math.min(bBox[0], label.x),
      Math.min(bBox[1], label.y),
      Math.max(bBox[2], label.x + label.width),
      Math.max(bBox[3], label.y + label.height),
    ];
  }

  /**
   * Reads the endpoints, runs the class's geometry, then updates bounds, culling bounds and the batch items. The strokes
   * are read before the bounds, which pad by half their widths, and the batch is told after.
   */
  protected override updatePoints(additionalPoints?: TPoint[], props: TConnectionProps = this.props): void {
    this.pendingSceneUpdate = undefined;
    this.geometryContext = this.context;
    this.readConnectionPoints();
    const previousLabels = this.shape?.labels;
    this.shape = this.computeGeometry(props);
    this.routeDistances = undefined;
    this.line.readStrokes(this.state, props);
    this.updateBounds(additionalPoints, props);
    this.updateCullingBounds(props);
    this.updateDrawing(this.state, props);
    if (previousLabels !== this.shape?.labels) this.syncLabelSubscription(props);
  }

  /**
   * Mounting a lazy anchor transfers its port from the block and emits $geometry again. Only the built-in
   * route and line depend solely on coordinates here. Visibility, property and data changes have their own updates.
   */
  protected override canReuseRoute(current: [TPoint, TPoint], next: [TPoint, TPoint]): boolean {
    return (
      this.constructor === BlockConnection &&
      BlockConnection.geometry === blockGeometry &&
      this.line.constructor === SceneLine &&
      Object.is(current[0].x, next[0].x) &&
      Object.is(current[0].y, next[0].y) &&
      Object.is(current[1].x, next[1].x) &&
      Object.is(current[1].y, next[1].y)
    );
  }

  /** Runs `static geometry` on the endpoints, props and data of the connection; undefined without endpoints. */
  private computeGeometry(props: TConnectionProps): TConnectionGeometry | undefined {
    if (!this.connectionPoints) return undefined;
    const connection = this.connectedState.$state.value;
    return (this.constructor as typeof BlockConnection).geometry({
      source: this.connectionPoints[0],
      target: this.connectionPoints[1],
      points: (connection as Partial<TMultipointConnection>).points ?? NO_POINTS,
      useBezier: props.useBezier,
      bezierDirection: props.bezierDirection,
      connection,
      sourceDelegated: this.connectedState.$sourcePortState.value.isDelegated,
      targetDelegated: this.connectedState.$targetPortState.value.isDelegated,
    });
  }

  private updateCullingBounds(props: TConnectionProps = this.props): void {
    const shape = this.shape;
    if (shape && this.hasGeometry()) {
      // Strokes reach half their width past the geometry: 1 for the default width, 2 hovered or selected.
      const parts = this.sceneHitStyle?.parts;
      const padding = Math.max(this.line.getLineHalfWidth(), largestSize(parts?.line?.width ?? 0) / 2);
      // A sharp arrow join can extend past its vertices by the canvas miter limit.
      const arrowPoints = props.showConnectionArrows ? shape.arrow?.points : undefined;
      const arrowPadding =
        Math.max(this.line.getArrowHalfWidth() ?? padding, largestSize(parts?.arrow?.width ?? 0) / 2) *
        this.context.ctx.miterLimit;
      const extend = ([left, top, right, bottom]: Readonly<[number, number, number, number]>): TPathBounds => {
        let minX = left - padding;
        let minY = top - padding;
        let maxX = right + padding;
        let maxY = bottom + padding;
        if (arrowPoints) {
          for (let i = 0; i + 1 < arrowPoints.length; i += 2) {
            minX = Math.min(minX, arrowPoints[i] - arrowPadding);
            minY = Math.min(minY, arrowPoints[i + 1] - arrowPadding);
            maxX = Math.max(maxX, arrowPoints[i] + arrowPadding);
            maxY = Math.max(maxY, arrowPoints[i + 1] + arrowPadding);
          }
        }
        return [minX, minY, maxX, maxY];
      };
      // The batch draws the line and arrow; the tree also covers the label, which the label pass draws.
      this.pathBounds = extend(this.bBox);
      const [minX, minY, maxX, maxY] = extend(this.getBBox());
      this.setCullingBounds(minX, minY, maxX, maxY);
      const label = this.labelGeometry;
      this.labelWorldBounds = label ? [label.x, label.y, label.x + label.width, label.y + label.height] : undefined;
    } else {
      this.pathBounds = undefined;
      this.labelWorldBounds = undefined;
    }
    if (!this.usesSceneDrawing()) {
      // Chunks cache the union of their items' bounds.
      this.context.batch.markBoundsDirty(this.line);
      this.context.batch.markBoundsDirty(this.line.arrow);
      this.syncLabel();
    }
  }

  public override applyClickDefault(event: GraphClickEvent): boolean {
    const isMeta = isMetaKeyEvent(event.event);
    this.context.graph.api.selectConnections(
      [this.props.id],
      isMeta ? !this.isSelected() : true,
      isMeta ? ESelectionStrategy.APPEND : ESelectionStrategy.REPLACE
    );
    return true;
  }

  /** The line's hit test at the world center of the hit box (`THRESHOLD_LINE_HIT` in world units), then the label. */
  public onHitBox(shape: HitBoxData): boolean {
    const x = (shape.minX + shape.maxX) / 2;
    const y = (shape.minY + shape.maxY) / 2;
    const threshold = this.context.constants.connection.THRESHOLD_LINE_HIT;
    if (!this.isRenderAllowed() || !this.isHitOnLevel(this.context.graph.scene.$level.peek())) return false;
    if (!this.usesSceneDrawing()) return this.line.hitTest(x, y, threshold) || this.hitTestLabel(shape);
    const paintedLabel = this.isScenePartVisible("label") || this.isScenePartVisible("labelBackground");
    return this.hitSceneStroke(x, y, threshold) || (paintedLabel && this.hitTestLabel(shape));
  }

  private hitSceneStroke(x: number, y: number, threshold: number): boolean {
    if (this.line.hitTest !== SceneLine.prototype.hitTest) {
      const shaftVisible = Boolean(this.shape?.segments.length) && this.isScenePartVisible("line");
      const arrowVisible = this.props.showConnectionArrows && this.shape?.arrow && this.isScenePartVisible("arrow");
      return Boolean(shaftVisible || arrowVisible) && this.line.hitTest(x, y, threshold);
    }
    return this.hitSceneGeometry(x, y, threshold);
  }

  /** @internal Default scene picking, including resolved part visibility and camera-dependent stroke widths. */
  public hitSceneGeometry(x: number, y: number, threshold: number): boolean {
    const geometry = this.shape;
    if (!geometry) return false;
    const scale = this.context.camera.getCameraScale();
    const style = this.sceneHitStyle;
    const lineSize = style?.parts?.line?.width;
    const width =
      (lineSize === undefined ? this.line.getLineHalfWidth() : resolveSceneSize(lineSize, scale) / 2) + threshold;
    if (
      this.isScenePartVisible("line") &&
      geometry.segments.length &&
      distanceToSegments(geometry.segments, x, y, 0.5 / scale, width) <= width
    )
      return true;
    const arrow = this.getSceneArrow(geometry, this.props);
    const arrowWidth = this.line.getArrowHalfWidth();
    const arrowSize = style?.parts?.arrow?.width;
    return (
      arrow !== undefined &&
      arrowWidth !== undefined &&
      this.isScenePartVisible("arrow") &&
      distanceToArrow(arrow, x, y) <=
        (arrowSize === undefined ? arrowWidth : resolveSceneSize(arrowSize, scale) / 2) + threshold
    );
  }

  private isScenePartVisible(part: string): boolean {
    const style = this.sceneHitStyle;
    return (style?.parts?.[part]?.visible ?? style?.base?.[part]?.visible) !== false;
  }

  /** Finds the local id of a visible route label at a point in world coordinates. */
  public hitTestRouteLabel(point: TPoint): string | undefined {
    if (!this.routeLabels || !this.isScenePartVisible("label") || !this.isRenderAllowed()) return undefined;
    const threshold = this.context.constants.connection.THRESHOLD_LINE_HIT / this.context.camera.getCameraScale();
    return this.routeLabels.labels.find((label) => hitRouteLabel(label, point.x, point.y, threshold))?.id;
  }

  /** Whether the point hits the label: a square of `THRESHOLD_LINE_HIT` screen pixels around it meets the label. */
  protected hitTestLabel(shape: HitBoxData): boolean {
    const label = this.labelGeometry;
    if (!label) return false;
    const x = (shape.minX + shape.maxX) / 2;
    const y = (shape.minY + shape.maxY) / 2;
    if (this.routeLabels) return this.hitTestRouteLabel({ x, y }) !== undefined;
    const relativeThreshold =
      this.context.constants.connection.THRESHOLD_LINE_HIT / this.context.camera.getCameraScale();
    return intersects.boxBox(
      x - relativeThreshold / 2,
      y - relativeThreshold / 2,
      relativeThreshold,
      relativeThreshold,
      label.x,
      label.y,
      label.width,
      label.height
    );
  }

  protected renderLabelText(ctx: CanvasRenderingContext2D) {
    if (!this.state.label || !this.labelPaintGeometry) {
      return;
    }

    const [labelInnerTopPadding, , , labelInnerLeftPadding] = this.context.constants.connection.LABEL.INNER_PADDINGS;
    const { x: rectX, y: rectY, width: rectWidth, height: rectHeight } = this.labelPaintGeometry;

    if (this.context.colors.connectionLabel?.background) {
      ctx.fillStyle = this.context.colors.connectionLabel.background;
    }

    if (this.state.hovered && this.context.colors.connectionLabel?.hoverBackground) {
      ctx.fillStyle = this.context.colors.connectionLabel.hoverBackground;
    }

    if (this.isSelected() && this.context.colors.connectionLabel?.selectedBackground) {
      ctx.fillStyle = this.context.colors.connectionLabel.selectedBackground;
    }

    ctx.fillRect(rectX, rectY, rectWidth, rectHeight);

    if (this.context.colors.connectionLabel?.text) {
      ctx.fillStyle = this.context.colors.connectionLabel.text;
    }

    if (this.state.hovered && this.context.colors.connectionLabel?.hoverText) {
      ctx.fillStyle = this.context.colors.connectionLabel.hoverText;
    }

    if (this.isSelected() && this.context.colors.connectionLabel?.selectedText) {
      ctx.fillStyle = this.context.colors.connectionLabel.selectedText;
    }

    ctx.textBaseline = "top";
    ctx.font = this.labelFont;
    ctx.textAlign = "left";
    ctx.fillText(this.state.label, rectX + labelInnerLeftPadding, rectY + labelInnerTopPadding);
  }

  protected updateLabelGeometry(props: TConnectionProps): void {
    this.labelGeometry = undefined;
    this.labelPaintGeometry = undefined;
    this.routeLabels = undefined;
    const fontSize = this.context.connectionLabelFontSize.peek();
    if (!props.showConnectionLabels || !this.connectionPoints || !fontSize) return;
    const specs = this.routeLabelSpecs();
    if (!specs && !this.state.label) return;
    const padding = this.context.constants.connection.LABEL.INNER_PADDINGS;
    if (specs && this.shape) {
      if (specs.length) {
        const { segments, arrow } = this.shape;
        this.routeDistances ??= measurePath(segments);
        this.routeLabels = layoutRouteLabels(
          specs,
          segments,
          this.routeDistances,
          fontSize,
          padding,
          props.showConnectionArrows ? arrow : undefined
        );
        this.labelGeometry = this.routeLabels?.bounds;
      }
      return;
    }
    if (!this.state.label) return;
    const [top, right, bottom, left] = padding;
    this.labelFont = `${fontSize}px sans-serif`;
    const measure = cachedMeasureText(this.state.label, { font: this.labelFont });
    const width = measure.width + left + right;
    const height = measure.height + top + bottom;
    const [source, target] = this.connectionPoints;
    const { x, y } = getLabelCoords(
      source.x,
      source.y,
      target.x,
      target.y,
      width,
      height,
      this.context.constants.system.GRID_SIZE
    );
    this.labelPaintGeometry = { x, y, width, height };
    // Subclasses may extend labelGeometry for their own decoration without resizing the standard label.
    this.labelGeometry = { x, y, width, height };
  }

  protected unmount(): void {
    this.unsubscribeLabelFontSize?.();
    this.unsubscribeLabelFontSize = undefined;
    this.submittedPrimitives = undefined;
    super.unmount();
    this.syncSelectionColor();
    this.line.dispose();
    this.context.labels.delete(this.labelShape);
  }
}
