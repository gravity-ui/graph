# Block component

`Block` (also exported as `CanvasBlock`) extends `GraphComponent`. Graph binds one component to each
block model using `settings.blockComponents`. The block owns the port layout, anchor instances and any
additional children. See the [migration guide](../migration-guides/scene-components.md) for a typed example.

## Data and props

```typescript
type TBlock<T extends Record<string, unknown> = {}> = {
  id: TBlockId;              // Unique identifier
  is: string;                // Block type: the key of its component in `blockComponents`
  x: number;
  y: number;
  group?: string;
  width: number;
  height: number;
  name: string;              // The title
  anchors?: TAnchor[];       // Connection points
  settings?: TBlockSettings;
  meta?: T;                  // Custom data
};

type TBlockProps = ComponentProps & {
  id: TBlockId;
  font?: string;
};
```

Read the current selection with `this.isSelected()` in a block or `blockState.isSelected()` in application code.
Both read the block selection bucket immediately, even before the next frame. Selection alone leaves
`this.model` and local state unchanged. Use `static override geometryTags = [selectedTag]` if selection
changes the shape, child descriptions or layout.

Use `graph.selectionService.$selection` to observe committed changes. The subscription receives the current value
immediately. A `blocks-selection-change` listener can inspect the proposed IDs in `event.list` and cancel the change
with `event.preventDefault()` before it takes effect.

```ts
const stop = graph.selectionService.$selection.subscribe((selection) => {
  const selected = selection.get("block")?.has(blockId) ?? false;
  updateToolbar(selected);
});
// When the consumer unmounts
stop();
```

## Scene components

Pass the data, local state and props types as `Block<Data, LocalState, Props>`. The registry supplies
the block ID. Use `this.model` for the data applied to this update, `this.connectedState` to access
the live binding and `this.state` for local values such as an expanded section. Update graph data
through `graph.api.updateBlock` and local values through `setState`.

## Updating the look

Graph applies pending inputs together. A move translates the block's local drawing and updates ports
and hits. A width change also changes the outline. If a custom look depends on world coordinates,
override `shouldRebuildDrawing(previous, next)` to include those coordinates alongside the default
check. Use `shouldUpdateChildren` for additional child dependencies or omit it to keep the default.

## Level methods

`minimalistic()`, `schematic()` and `detailed()` return the block's look on each [scene
level](../system/scene.md#level) as `readonly TScenePrimitive[]` (rects, circles, text, icons, paths, polygons), in
world units relative to the block's origin (its `x`, `y`). Do not transform coordinates: the scene applies the
origin and the camera.

- Level methods run in the queued update when the component needs new primitives. Multiple pending changes are
  applied together. Export can apply updates synchronously.
- A level without its own method takes the schematic list, else the minimalistic one, else the detailed one.
- All levels are encoded into one element, and each primitive is drawn only on the levels that returned it, so a level
  change needs no re-encode of its own (a level-scoped style rule that changes the result still re-encodes). A
  primitive returned by several levels (the same object, or an equal one) is usually encoded once; the merge keeps each
  level's primitive order and reuses a match only at or after its cursor, so levels that return the same primitives
  in a different order encode some of them twice.
- Output equal to the last one (by value, three levels deep) keeps the written array, so nothing is re-encoded.
- Leave paints unset to take the theme's colours (a `body` rect without `fill` takes `colors.block.background`); a
  paint that no primitive and no rule sets draws nothing.
- Camera-aware sizes and `minScale` / `maxScale` adapt a look to zoom. A stroke width `{ px, minWorld, maxWorld }`
  keeps its screen width; a text with `cameraAware` (`true` or `{ minWorld, maxWorld }`) keeps its `size` in screen
  pixels and re-fits its box as the camera zooms, as v1's `9 / scale` fonts did (see
  [Text primitives](../system/scene.md#text-primitives)). Both renderers clip a text to its box, so a text with a
  `height` keeps the element's bounds at its box. A `px` stroke width without `maxWorld`, or a heightless camera-aware
  text without `maxWorld`, makes the bounds take its size at the minimum camera scale (development warning).
- A part style's `cameraAware` changes the mode of the part's texts, and the `cameraAwareText` setting turns every
  text off: hand the mode to a block type with a rule (`{ target: MyBlock, style: { parts: { title: { cameraAware: true
  } } } }`), not with a second look.

### The default look

`Block` defines two level methods:

- `schematic()`: the halo, the body, the border, the title and the badge;
- `detailed()`: the same without the title. A React graph shows its HTML blocks at that level, and the scene stops
  drawing a block once its HTML has mounted (see [The handover to HTML](#the-handover-to-html)).

`Block` defines no `minimalistic`: that level takes the schematic list, as `renderMinimalisticBlock` drew
`renderSchematicView` before. A subclass that overrides only `schematic` therefore changes both levels with one list.
To include the stock shape, call `super.schematic()`.

| Part | Primitive |
| --- | --- |
| `halo` | rect 12 world units outside the block, radius 12; hidden by the theme |
| `body` | the block's rect |
| `border` | the block's rect with an inside border of `{ px: BORDER_WIDTH, minWorld: BORDER_WIDTH, maxWorld: 10 }` |
| `title` | `name`, bold sans-serif at `text.BASE_FONT_SIZE × scaleFontSize` (world units), line pitch the font size, wrapped and kept in the block inset by `text.PADDING`, centred horizontally at the top, from `block.SCALES[0]` on |
| `badge` | circle of radius 8, 16 world units from the top-right corner; hidden by the theme |

The five primitives are shared between the two levels, so each is encoded once. Style them with rules (see
[Default block and anchor parts](../system/tags-and-styles.md#default-block-and-anchor-parts)).

### Levels and `block.SCALES`

With the default scale-level strategy, `block.SCALES` `[0.125, 0.225, 0.7]` sets the levels:

- below 0.225: minimalistic; the title shows from 0.125;
- from 0.225: schematic, where anchors are drawn;
- from 0.7: detailed.

```typescript
graph.setConstants({ block: { SCALES: [0.125, 0.225, 0.5] } }); // detailed from 0.5
```

### Purity, `invalidate()` and `measureText`

- Keep level methods free of side effects. They describe a local shape in world coordinates. For zoom-dependent details use camera-aware sizes,
  `minScale` and `maxScale`. Development builds warn if a level method reads the camera.
- For ordinary component state, call `setState()` and read the applied value in a level method. To rebuild after a
  change outside the component lifecycle, call `invalidate()`.
- `this.measureText(text, font)` measures a text in a CSS font for layout in level methods. The component is
  registered with the scene: when late web fonts load (`document.fonts` `loadingdone`), the measures are cleared and
  its level methods run again. A subclass that caches its level output drops the cache in an
  `invalidateTextMeasures()` override that calls `super.invalidateTextMeasures()`.

## Parts and styles

A class declares its part names with the `__styleParts` brand, which `graph.scene.styles.add` checks:

```typescript
import { CanvasBlock } from "@gravity-ui/graph";
import type { TStyleParts } from "@gravity-ui/graph";

class StageBlock extends CanvasBlock {
  public declare readonly __styleParts?: TStyleParts<"body" | "border" | "title" | "halo" | "badge" | "progress">;
}
```

The theme colours the body, border and title, hides the halo and the badge, and gives a selected block the
`selectedBorder` colour. A new look that needs structure (a status icon) is a part the class draws, hidden by a base
rule and shown by a state rule. WebGL supports up to 15 distinct names per resolved style, including inherited rules.

## Order, selection and drag

- A block's element is in bucket `block.DEFAULT_Z_INDEX` (200). The theme raises it by 1 while it is selected or
  dragged (bucket 201), and its anchors rise with it.
- Blocks that become selected get new, highest orders in their bucket, in their current scene order, so a group keeps
  its relative order. Deselection keeps the order: the last selected block stays on top of its bucket.
- `handleDragStart` raises the block (`raiseOnDragStart()`) in the default action of `block-drag-start`, so a prevented
  `block-drag-start` does not raise it. The drag service batches the raises of a multi-block drag.
- Hit-testing follows the same order ([`compareOrder`](../system/scene.md#compareorder)): the block drawn on top is hit
  first, and the anchors of a lower block are covered by an upper block.
- `$viewState` is a read-only signal for React containers: `{ zIndex: 0, order: rank }`, where `rank` is the dense
  rank, in scene order, among the blocks that React containers show. A container's CSS z-index is `zIndex + order`.
  The rank of a container that has just mounted arrives with the next graph frame.

## Hidden blocks

- A block an HTML view holds (`delegateRender`, used by graph-react's `GraphBlock`) hides its element, its anchors'
  and its children's elements while the scene is at the detailed level and a holding view asks for
  `canvasVisible: false`. It keeps its hit box, component state and tags. `setRenderDelegated(true)` is the low-level switch
  without the level rule: it hides them on every level. `isRenderDelegated()` is true in both cases; the `hidden` field
  no longer tells.
- A block hidden by a collapsed group (`setHiddenBlock(true)`) hides them too, and removes its hit box. Its anchors and
  children take no hits either, on any level, whatever shows the block (as `display: none` in the DOM).
- `isRendered()` is true while the scene draws the block: its element is written, not hidden, and its hit box is in
  the viewport. Its look (the halo, its anchors) can be drawn beyond the hit box, so a block can be partly on screen
  while `isRendered()` is false.

### The handover to HTML

An HTML view calls `delegateRender({ canvasVisible })` once its HTML has mounted. It calls the returned function when
it unmounts or its request changes. A hold counts at the detailed level only: `isHeldByHtml()` is true while a view
holds the block and the scene is at the detailed level. There:

- The block and its children are hit, drawn in the scene or not. A declared `static hitLevels` still decides for each
  component, the block included: a class that declares levels without the detailed one is not hit there, HTML or not
  (see [Hit levels](../system/event-model.md#hit-levels)). A stock anchor has no detailed look, yet it is hit.
  Events on the HTML bubble to the graph's root, and PointerInput targets the component under the pointer. So a click on
  an anchor's HTML is the graph's `click` on that anchor.
- While a holding view asks for `canvasVisible: false` (any view that does), the scene draws nothing of the block: its
  body, parts, anchors and children. Its connections stay drawn.

On the other levels a hold changes nothing. Zooming out of the detailed level draws the block in the frame that hides
the HTML. `isShownOutsideScene()` is true while the block is held at the detailed level or delegated with
`setRenderDelegated(true)`: then the block and its children are hit, as above.

In React, `GraphBlock` does this. `autoHideCanvas` (the default) hands the block over once its HTML has mounted.
`autoHideCanvas={false} canvasVisible={!ready}` keeps the scene drawing until the view is ready.
`autoHideCanvas={false}` without `canvasVisible` holds the block with the scene drawing it. See
[React usage](../react/usage.md#the-handover-to-html).

A custom renderer that prepares views when the scene level changes can subscribe with
`graph.scene.onLevelRenderHandover((level, begin) => { … })`. Call `begin()` during the notification for the level
the renderer handles. Keep the returned function and call it after committing the views and registering them with
`delegateRender()`, or when abandoning the preparation. Unsubscribe when the renderer detaches. A subsequent level
change or unsubscribe ends the wait. Graph can defer hover retargeting for up to three graph frames. The optional
`begin(onTimeout)` callback reports when the wait reaches that limit. A later commit can still register its views
through `delegateRender()`.

## Lifecycle notes

`onMount` may return a cleanup function. Use `didUpdate(previous)` for work after a commit and
`onUnmount` for cleanup. The runtime manages the scene element and hit registration independently
of these hooks. See [Component lifecycle](../system/component-lifecycle.md).

## Anchors

Declare each [anchor](anchors.md) in `describeAnchor(anchor)` by returning a descriptor from
`MyAnchor.create(props, options)`. The block supplies the anchor's ID, position and port binding.
Use `getAnchorPosition(anchor)` to calculate its local position. Keep the methods pure. For a class-only
choice the default descriptor also supports `getAnchorClass(anchor)`.

## Child components

Return local children from `updateChildren()`. Keep a stable key and constructor to retain state.
Use `[]` to remove local children. The block handles its anchors separately. Local children precede
anchors in the default order, so an anchor can receive input over a button. A child can stop
propagation to prevent the parent from handling a gesture.

```ts
import { Block, Component, type Click } from "@gravity-ui/graph";

class Button extends Component<{}, { clicks: number }> {
  public override state = { clicks: 0 };

  protected override onClick(event: Click) {
    event.stopPropagation();
    this.setState(previous => ({ clicks: previous.clicks + 1 }));
  }

  protected override schematic() {
    return [{ kind: "rect" as const, x: 8, y: 8, width: 18, height: 18,
      fill: this.state.clicks ? "#065" : "#ccc" }];
  }
}

class BlockWithButton extends Block {
  protected override updateChildren() {
    return [Button.create({}, { key: "run", lod: ["schematic", "detailed"] })];
  }
}
```

## Events

Use the component hooks or `on` with graph events. Picking follows scene order. See the
[event model](../system/event-model.md) for gesture propagation and cancellation.

## Registering custom blocks

```typescript
import { CanvasBlock, EAnchorType, Graph } from "@gravity-ui/graph";
import type { TScenePrimitive } from "@gravity-ui/graph";

class GoldBlock extends CanvasBlock {
  protected override schematic(): readonly TScenePrimitive[] {
    return [
      { kind: "rect", part: "body", x: 0, y: 0, width: this.model.width, height: this.model.height, radius: 10, fill: "#FFD700" },
      {
        kind: "rect",
        part: "border",
        x: 0,
        y: 0,
        width: this.model.width,
        height: this.model.height,
        radius: 10,
        border: { width: { px: 2, minWorld: 2, maxWorld: 10 }, align: "inside" },
      },
      {
        kind: "text",
        part: "title",
        text: this.model.name,
        family: "sans-serif",
        size: 13,
        cameraAware: { maxWorld: 60 },
        lineHeight: 16,
        x: 8,
        y: 8,
        width: this.model.width - 16,
        height: this.model.height - 16,
        align: "center",
        verticalAlign: "middle",
        color: "#000000",
        minScale: this.blockLook.textMinScale,
      },
    ];
  }
}

const container = document.body.appendChild(document.createElement("div"));
const graph = new Graph(
  {
    blocks: [
      {
        id: "block1",
        is: "gold",
        x: 100,
        y: 200,
        width: 180,
        height: 120,
        name: "Gold block",
        anchors: [
          { id: "in", blockId: "block1", type: EAnchorType.IN },
          { id: "out", blockId: "block1", type: EAnchorType.OUT },
        ],
      },
    ],
    settings: { blockComponents: { gold: GoldBlock } },
  },
  container
);
```

`GoldBlock` overrides `schematic` only: the minimalistic level takes the same list, and the detailed level keeps
`Block`'s default look. The `border` part keeps the theme's colours and the selection colour, because it sets no
colour of its own.

The built-in renderer constructs registered block components with `id`, `initialIndex` and `font` only. The registry
type cannot reject classes that declare additional required props, so put custom data into the block's `meta`, or give
extra props defaults in the constructor.
