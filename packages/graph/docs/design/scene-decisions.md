# Scene decisions

## Hit levels

A hit box tells the graph **where** a component can receive a pointer event. By default a scene child is eligible
on the levels assigned to its primitives, or on every level while it or an ancestor is shown outside the scene.
A part's paint style or scale threshold can change its appearance within a level. A child with no primitives gives
the graph no way to infer its levels, so by default it receives no hits. If the parent paints a button only at the schematic level,
its child can declare `static override hitLevels = ["schematic"] as const` and supply the button's hit box. The button then
receives clicks where it is visible and leaves clicks at other levels to the block. An explicit declaration also
applies during HTML handover. A root owner with a hit box defaults to all levels.
[SceneComponent.ts:320](../../src/components/canvas/scene/SceneComponent.ts#L320) · [hitLevels.test.ts:217](../../src/components/canvas/scene/test/hitLevels.test.ts#L217)

Anchor creation and hit eligibility are separate decisions. The block keeps the port positioned before it creates
the anchor component, so edges can connect at any zoom. The stock anchor draws at the schematic level. At the
detailed level a mounted HTML view can supply the visible anchor. Explicit render delegation also marks the
block as shown outside the scene. When the scene alone draws the block at detailed zoom, the stock anchor yields
the hit to the component underneath.
[index.ts:99](../../src/components/canvas/anchors/index.ts#L99) · [Block.ts:1036](../../src/components/canvas/blocks/Block.ts#L1036)

## Hidden subtrees

A **hit barrier** is a scene component hidden for a reason independent of render delegation, such as a block
hidden by a collapsed group. It excludes every descendant from hit testing, even one that declares the current
level or has an HTML view. A hidden child also excludes itself. This keeps controls inside a hidden block from
receiving clicks. A root owner can still receive hits on its allowed levels if the caller explicitly keeps its hit
box with `removeHitbox: false`. Delegating drawing to HTML keeps the visible controls interactive.
[SceneComponent.ts:373](../../src/components/canvas/scene/SceneComponent.ts#L373) · [SceneComponent.ts:500](../../src/components/canvas/scene/SceneComponent.ts#L500)

## Child order

Give an interactive part, such as an anchor, a child scene component in `updateChildren()`. It then has its own
hit target and can receive events on the ordinary component tree. The store draws each root followed by its
descendants in preorder. Among siblings, `childOrder` comes first and insertion order breaks ties.
[SceneComponent.ts:231](../../src/components/canvas/scene/SceneComponent.ts#L231) · [SceneStore.ts:515](../../src/lib/scene/store/SceneStore.ts#L515)

**Children use their root owner's z-index bucket.** If two blocks overlap, the lower block's anchor must stay
under the upper block. Raising the lower block brings its body and controls forward together and preserves their
internal order. Hit testing uses the same scene order, so the part on top gets the click. A child inherits its
parent's element opacity multiplicatively and inherits its dim unless it supplies its own.
[SceneStore.ts:504](../../src/lib/scene/store/SceneStore.ts#L504) · [GraphScene.ts:770](../../src/services/scene/GraphScene.ts#L770) · [style.ts:326](../../src/lib/scene/styles/style.ts#L326)

## Pointer events and hover

A graph gesture has one target across scene rendering and HTML handover. Its component ancestors can handle the
gesture and inspect `event.target`. Hover events also carry `relatedTarget`, so a block can tell that the pointer
moved from its body onto its anchor and keep its own `hoveredTag`. Native HTML controls keep their browser click
behavior. Each component controls its own hover styling. A decorative component can set `transparentToEvents` to
let a click reach the component beneath it while keeping its bounds available to rectangle queries.
[GraphEventDispatcher.ts:61](../../src/services/events/GraphEventDispatcher.ts#L61) · [Block.ts:1114](../../src/components/canvas/blocks/Block.ts#L1114) · [index.ts:46](../../src/components/canvas/GraphComponent/index.ts#L46)

## HTML handover

A mounted HTML view holds its block. At the detailed level it can ask the scene to hide the canvas look. Waiting
for the mount keeps the block visible until the HTML is ready. On zoom-out the React layer switches at frame end
so the returning scene block and the disappearing HTML share a frame. HTML containers use dense ranks among
watched blocks to preserve scene order with bounded CSS z-index values.
[Block.ts:778](../../src/components/canvas/blocks/Block.ts#L778) · [ReactLayer.tsx:42](../../../graph-react/src/layer/ReactLayer.tsx#L42) · [DelegatedRanks.ts:94](../../src/services/scene/DelegatedRanks.ts#L94)

## Bounds and fonts

Culling bounds cover the largest painted extent over the supported scales. A wider stroke or larger hover style
must still draw where it meets the viewport. The component owns its hit shape, so enlarging an anchor for emphasis
can keep its original target. A late web font can change line breaks and measured widths. The scene clears its
text caches, invalidates the components that measured text and grows bounds for heightless text.
[elementBounds.ts:27](../../src/lib/scene/utils/elementBounds.ts#L27) · [SceneStore.ts:892](../../src/lib/scene/store/SceneStore.ts#L892) · [GraphScene.ts:579](../../src/services/scene/GraphScene.ts#L579)

## Styles and depth

Renderers and React can retain a computed style row, so the resolver freezes the row and its part values.
Selection raises newly selected owners in their existing scene order so selecting a group preserves its stacking.
The WebGL depth key reserves sub-orders for an owner's primitives and its children. Development builds report
part, bucket and depth limits when the scene exceeds them, before a renderer fallback would obscure the cause.
[computeStyle.ts:80](../../src/services/styles/computeStyle.ts#L80) · [sceneRaises.ts:13](../../src/services/scene/sceneRaises.ts#L13) · [sceneLimits.ts:17](../../src/lib/scene/diagnostics/sceneLimits.ts#L17)

## Minimap and image export

The minimap caches its block picture in block-list order and coalesces updates. This lets a drag move the live
scene without requiring another full minimap paint for every input sample.
[layer.ts:288](../../../graph-minimap/src/layer.ts#L288)

Image export uses the Canvas interpreter and evaluates styles at the requested level and scale. Its query uses the
live spatial index, so geometry enlarged only by an export style can be cropped. Existing inherited style rows are
recomputed down the subtree. If dim or opacity first appears on the parent during export, the additional rows
cover its direct children. The live scene keeps its own style rows throughout.
[GraphScene.ts:974](../../src/services/scene/GraphScene.ts#L974) · [SceneStore.ts:349](../../src/lib/scene/store/SceneStore.ts#L349)
