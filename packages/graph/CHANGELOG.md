# Changelog

## Unreleased (v2)

- Scene drags now capture on the graph root. Replacing a card's HTML keeps a live drag and its pan-to-pinch handoff intact. Native events during capture and the browser's click may target the root. Use `gesture.target` for the scene target. [Pointer input](./docs/system/event-model.md#presses-and-drags)

- The scene and minimap share gesture ownership. A scene drag claim retains the initial hover target, and cancellation discards the claim even when it only has an `end` callback. Use `press.signal` to clear pressed feedback on release or interruption. Associated HTML labels and controls in open shadow roots keep their native input. [Gesture delivery](./docs/system/event-model.md)

- Component dragging is enabled by default. A mouse or pen can drag a block directly. A finger pans over unselected blocks and drags selected ones. Set `settings.canDrag` to `ECanDrag.NONE` for a fixed layout or override individual pointer types. [Drag settings](./docs/system/graph-settings.md#dragging-selected-blocks-on-touch)
- Set `settings.clickPolicy` to `"exclusive"` when single and double clicks trigger separate actions. The default remains `"immediate"`. [Activation](./docs/system/event-model.md#activation)
- Graph input requires native Pointer Events. Subscribe to `press` and `release` for button transitions and `click` or `dblclick` for activation. Hover events use `pointerenter`, `pointerleave`, `pointerover` and `pointerout`.
- Hover refreshes by default after the camera moves beneath a stationary pointer. Set `retargetHoverOnCameraChange` to `false` to opt out. [Hover model](./docs/system/event-model.md#hover)
- A tool claims `dragstart`, commits its drop in `end` and discards its preview in `cancel`. The camera applies its default action after event handlers. Observe `graph.$camera` for committed changes.
- Touch dragging and pinch use the graph by default. Set `settings.touchPolicy` to `"page"` in embeds where swiping should scroll the surrounding page. [Pointer input migration](./docs/migration-guides/v1-to-v2.md#migrating-pointer-input)

## [2.0.0-next.0](https://github.com/gravity-ui/graph/compare/v1.11.3...v2.0.0-next.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **graph:** Configure pointer, click, touch, hover and drag arbitration through settings.input. Keep canDrag at the graph settings level.
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))
* **graph:** CanvasBlock uses scene primitives and style rules. See packages/graph/docs/migration-guides/v1-to-v2.md for the v2 migration.
* **graph:** custom canvas components and connections follow the culled lifecycle (see "Viewport culling and the component lifecycle" and "Detached components" in the v1-to-v2 migration guide):
    - A clean component outside the viewport gets no willIterate/render/didIterate calls and is not painted on mount;
      read external state through subscriptions and performRender(), not by polling in willIterate().
    - Overriding isVisible() no longer stops painting: override isRenderAllowed(). isVisible() is a query.
    - Children walking is decided by shouldRenderChildren (or prepareUpdate()); in a culled layer the value iterate()
      returns is ignored.
    - BlockConnection subclasses no longer receive iterate(), render() or other per-frame hooks, nor viewportChanged():
      draw extra content in afterRender() or declare `static detached = false`; call updateGeometry() when createPath()
      or collectBBoxPoints() read data that changed elsewhere; endpoint moves apply in the next frame.
    - isIterated() in a culled layer means "attached in a walked branch"; CanvasBlock.isRendered() is false outside the
      viewport.
    - Layers are tree roots: a layer mounted as a child component must pass `culling: "none"`; layers drawing at screen
      positions need `culling: "screen"`.
* **connection-editing:** extract ConnectionEditingLayer into @gravity-ui/graph-connection-editing ([#410](https://github.com/gravity-ui/graph/issues/410))
* **graph-elk:** extract ELK layout into @gravity-ui/graph-elk ([#411](https://github.com/gravity-ui/graph/issues/411))
* **graph-css-variables:** extract CSSVariablesLayer into @gravity-ui/graph-css-variables ([#403](https://github.com/gravity-ui/graph/issues/403))
* **graph-layered:** extract layered layout into @gravity-ui/graph-layered ([#407](https://github.com/gravity-ui/graph/issues/407))
* **graph:** let the graph drive its layers and keep graphs collectable ([#395](https://github.com/gravity-ui/graph/issues/395))
* **graph:** align layer configuration and element queries with runtime behavior ([#388](https://github.com/gravity-ui/graph/issues/388))
* **graph-devtools:** @gravity-ui/graph derives LayerPublicProps and Layers.createLayer input from the concrete constructor parameter instead of the Layer runtime-props generic. Preserve typeof LayerClass when declaring layer configuration. @gravity-ui/graph-react uses LayerReactiveProps for useLayer and GraphLayer, requiring declarative input to be accepted by both the constructor and setProps; custom constructor normalization must also be supported by the setter.
* **graph:** make scheduling and text contracts accurate ([#381](https://github.com/gravity-ui/graph/issues/381))
* **graph:** use structural geometry with public factories ([#379](https://github.com/gravity-ui/graph/issues/379))

### Features

* **connection-editing:** extract ConnectionEditingLayer into @gravity-ui/graph-connection-editing ([#410](https://github.com/gravity-ui/graph/issues/410)) ([b6e8773](https://github.com/gravity-ui/graph/commit/b6e87739e9b8b15600a214119bbaeee796b36b9e))
* extract DevTools into graph-devtools package ([b6d97d8](https://github.com/gravity-ui/graph/commit/b6d97d8df6f77be16fc9c5d199597c3d509345ac))
* extract minimap into graph-minimap package ([#344](https://github.com/gravity-ui/graph/issues/344)) ([f472728](https://github.com/gravity-ui/graph/commit/f47272842f52fd8235bb7558add91fecc39856d0))
* extract NewBlockLayer into @gravity-ui/graph-duplicate-block as DuplicateBlockLayer ([#408](https://github.com/gravity-ui/graph/issues/408)) ([54e031a](https://github.com/gravity-ui/graph/commit/54e031a8474753722170bb79ebc7fe3f835ef545))
* extract Playwright page objects into @gravity-ui/graph-playwright ([#406](https://github.com/gravity-ui/graph/issues/406)) ([21431ae](https://github.com/gravity-ui/graph/commit/21431ae6f57ea41de5d30617b84289e4dd9083ae))
* extract private scheduler package and prove inlining ([#340](https://github.com/gravity-ui/graph/issues/340)) ([eccb9eb](https://github.com/gravity-ui/graph/commit/eccb9eb97464b6c4a24376a96495d9316dd46942))
* extract React integration into graph-react ([#343](https://github.com/gravity-ui/graph/issues/343)) ([7ed145e](https://github.com/gravity-ui/graph/commit/7ed145ee8ed356a1b01f9d03839bf3543b3bc9cf))
* **graph-css-variables:** extract CSSVariablesLayer into @gravity-ui/graph-css-variables ([#403](https://github.com/gravity-ui/graph/issues/403)) ([fd5bbaa](https://github.com/gravity-ui/graph/commit/fd5bbaa2dff99d82ecd3f7369dffe97e461b8f83))
* **graph-elk:** extract ELK layout into @gravity-ui/graph-elk ([#411](https://github.com/gravity-ui/graph/issues/411)) ([6611947](https://github.com/gravity-ui/graph/commit/66119471ae1b38767f2818ff832d3dbafe7a0529))
* **graph-layered:** extract layered layout into @gravity-ui/graph-layered ([#407](https://github.com/gravity-ui/graph/issues/407)) ([a8f30b8](https://github.com/gravity-ui/graph/commit/a8f30b82387bc561e041d7f5b6e5db208adb634e))
* **graph-react:** preserve mounted block DOM order during pan ([#518](https://github.com/gravity-ui/graph/issues/518)) ([d1a9a82](https://github.com/gravity-ui/graph/commit/d1a9a82d654fce5b4a594a3c87788adc67962d9f))
* **graph:** add a public API for scene data entities ([#488](https://github.com/gravity-ui/graph/issues/488)) ([e1e0aa5](https://github.com/gravity-ui/graph/commit/e1e0aa5a5e2e7c3e656a87046bf9bcd928dd9da0))
* **graph:** add click and hover helpers for scene components ([#483](https://github.com/gravity-ui/graph/issues/483)) ([7ec922a](https://github.com/gravity-ui/graph/commit/7ec922a2725c196ad7f61285a6c85daf660a4fec))
* **graph:** chunk connection batches by grid cell and draw labels in their own pass ([#450](https://github.com/gravity-ui/graph/issues/450)) ([22931f9](https://github.com/gravity-ui/graph/commit/22931f9ceb3d9324aaaf6f8356174ca0f6f552d7))
* **graph:** compare scene component inputs before rebuilding primitives ([#486](https://github.com/gravity-ui/graph/issues/486)) ([850deec](https://github.com/gravity-ui/graph/commit/850deecbc1c91a7dc5a0a89878da885178629530))
* **graph:** cull canvas components by the viewport in the layer tree ([#432](https://github.com/gravity-ui/graph/issues/432)) ([7b209ee](https://github.com/gravity-ui/graph/commit/7b209eecb7a112d7bff6426eee7709811839fb6f))
* **graph:** export circle and rounded rectangle paths ([#485](https://github.com/gravity-ui/graph/issues/485)) ([5079ff3](https://github.com/gravity-ui/graph/commit/5079ff366b7d4e9b046faae02f3d9c2283490c7c))
* **graph:** group pointer settings and resolve competing drag claims ([#471](https://github.com/gravity-ui/graph/issues/471)) ([3e499ad](https://github.com/gravity-ui/graph/commit/3e499adb267b1287b44f82a9c4c1af3313ba2ced))
* **graph:** normalize configuration and add explicit resets ([#370](https://github.com/gravity-ui/graph/issues/370)) ([f9b9f22](https://github.com/gravity-ui/graph/commit/f9b9f222642882fe62cf10af6a618e354cd994a5))
* **graph:** render blocks, anchors and connections in one scene ([#454](https://github.com/gravity-ui/graph/issues/454)) ([4c0a69e](https://github.com/gravity-ui/graph/commit/4c0a69e36d77f589bec1c99c8b3cccda2669e212))
* **graph:** share playback controls for scene animations ([#484](https://github.com/gravity-ui/graph/issues/484)) ([e7692c9](https://github.com/gravity-ui/graph/commit/e7692c9197e8f3a46534858690289078dce0db5d))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))
* preserve component construction contracts ([#380](https://github.com/gravity-ui/graph/issues/380)) ([3ffdaa0](https://github.com/gravity-ui/graph/commit/3ffdaa018a8aaac43f9609b0e97a4f809eff419b))


### Bug Fixes

* **connections:** notify subscribers when updateConnections adds connections ([#389](https://github.com/gravity-ui/graph/issues/389)) ([27932f4](https://github.com/gravity-ui/graph/commit/27932f450c8db4ea2a5139aa4d5ba150d7dc2bf0))
* **graph-devtools:** normalize visual props and enable strict ([#383](https://github.com/gravity-ui/graph/issues/383)) ([a6adb7b](https://github.com/gravity-ui/graph/commit/a6adb7b72d516ac06c3100f91b765fa435985846))
* **graph:** align layer configuration and element queries with runtime behavior ([#388](https://github.com/gravity-ui/graph/issues/388)) ([a9153f9](https://github.com/gravity-ui/graph/commit/a9153f92fc9562c0df2d3856ea190d6cc6a1ea95))
* **graph:** allocate WebGL depth ranges for complex scene owners ([#503](https://github.com/gravity-ui/graph/issues/503)) ([305b05f](https://github.com/gravity-ui/graph/commit/305b05f56a731ae5815f9be43271cced7ac4e395))
* **graph:** allow more than 16 zIndex bands in WebGL ([#504](https://github.com/gravity-ui/graph/issues/504)) ([4b8598f](https://github.com/gravity-ui/graph/commit/4b8598f669f7b91a9a6ef5b0e714354609b7f881))
* **graph:** cancel drag sessions when an owner callback throws ([#493](https://github.com/gravity-ui/graph/issues/493)) ([2a39638](https://github.com/gravity-ui/graph/commit/2a39638e123b60f333fd896fe9bb48c0eef6b421))
* **graph:** cancel pending hover updates when locking the cursor ([#492](https://github.com/gravity-ui/graph/issues/492)) ([427c70e](https://github.com/gravity-ui/graph/commit/427c70ecf83deeed35a91f60ecaf0bc7c3c82545))
* **graph:** complete reattached children during nested painting ([#480](https://github.com/gravity-ui/graph/issues/480)) ([e48c17f](https://github.com/gravity-ui/graph/commit/e48c17f7ca29896a31a8f286b2b6b1f5d6123ad6))
* **GraphComponent:** run onUnmounted callbacks on unmount ([#393](https://github.com/gravity-ui/graph/issues/393)) ([d7c7f8f](https://github.com/gravity-ui/graph/commit/d7c7f8f0ed067bfe4049c99c592438afd100e2e8))
* **graph:** detach scene query snapshots ([#460](https://github.com/gravity-ui/graph/issues/460)) ([609d503](https://github.com/gravity-ui/graph/commit/609d5038bcf1278090200c37ec8a9850b175d4d2))
* **graph:** do not draw zero-size selection rect ([#298](https://github.com/gravity-ui/graph/issues/298)) ([#423](https://github.com/gravity-ui/graph/issues/423)) ([e8c66b5](https://github.com/gravity-ui/graph/commit/e8c66b511ec01f22ab9b9fa3690ab73e0404d215))
* **graph:** keep background aligned with usable rect ([#417](https://github.com/gravity-ui/graph/issues/417)) ([266c443](https://github.com/gravity-ui/graph/commit/266c44378c55128aa9d74597e8dc592181f021fc))
* **graph:** let layers prevent the graph mousedown before the camera pans ([#405](https://github.com/gravity-ui/graph/issues/405)) ([#424](https://github.com/gravity-ui/graph/issues/424)) ([6dc0124](https://github.com/gravity-ui/graph/commit/6dc012493cbfb7332be033369265b97b0d0c8fb2))
* **graph:** let the graph drive its layers and keep graphs collectable ([#395](https://github.com/gravity-ui/graph/issues/395)) ([15e7e6f](https://github.com/gravity-ui/graph/commit/15e7e6f308daaf5ff9d7704fe386ba84547837d5))
* **graph:** make entity operations safe and enable strict types ([#385](https://github.com/gravity-ui/graph/issues/385)) ([3b9b5c2](https://github.com/gravity-ui/graph/commit/3b9b5c2a3ad832c665371d5c4012f6c3f2b3544e))
* **graph:** make scheduling and text contracts accurate ([#381](https://github.com/gravity-ui/graph/issues/381)) ([945ad6e](https://github.com/gravity-ui/graph/commit/945ad6e97e338bdf3185b100a6b133b060d0e98e))
* **graph:** make the graph root a containing block for layers ([#414](https://github.com/gravity-ui/graph/issues/414)) ([#425](https://github.com/gravity-ui/graph/issues/425)) ([e5f38c7](https://github.com/gravity-ui/graph/commit/e5f38c70e608711865fad94d94f34a723a9ab7d3))
* **graph:** make wheel zoom steps reciprocal ([#419](https://github.com/gravity-ui/graph/issues/419)) ([6a5c3f8](https://github.com/gravity-ui/graph/commit/6a5c3f81e8d42afb488a7ee4ee396ee321ab456e))
* **graph:** preserve nullable lookup contracts ([#371](https://github.com/gravity-ui/graph/issues/371)) ([3c7469d](https://github.com/gravity-ui/graph/commit/3c7469d36e1475e487ee3cd1c653798132311bb0))
* **graph:** preserve scene drags across HTML changes and guard anchor gestures ([#491](https://github.com/gravity-ui/graph/issues/491)) ([7710970](https://github.com/gravity-ui/graph/commit/7710970782391535e126fe1784cc98c35ca0785f))
* **graph:** preserve typed event payloads and listener cleanup ([#378](https://github.com/gravity-ui/graph/issues/378)) ([a50a06c](https://github.com/gravity-ui/graph/commit/a50a06cd54644a1f3c9c816924a5f465f13eda2a))
* **graph:** read getHitBox() as [x, y, width, height] in getHitBoxRect ([#448](https://github.com/gravity-ui/graph/issues/448)) ([c25423e](https://github.com/gravity-ui/graph/commit/c25423ed5913b99229be7b0f4603c9b8d50cee4b))
* **graph:** release root schedulers and destroy layers removed by useLayer ([#394](https://github.com/gravity-ui/graph/issues/394)) ([ac83ca7](https://github.com/gravity-ui/graph/commit/ac83ca73f336505ec3c26e550d497d265210572f))
* **graph:** scope WebGL named part slots to style rows ([#505](https://github.com/gravity-ui/graph/issues/505)) ([a7993b3](https://github.com/gravity-ui/graph/commit/a7993b3635abad325e1612ca691cd06a939d4da7))
* **graph:** tighten bezier usable bounds ([#418](https://github.com/gravity-ui/graph/issues/418)) ([6badf96](https://github.com/gravity-ui/graph/commit/6badf96daee6de8edb45d38544ad05d4cce541c1))
* **graph:** transfer collapsed group port delegation ([#461](https://github.com/gravity-ui/graph/issues/461)) ([a95fba6](https://github.com/gravity-ui/graph/commit/a95fba682d4b2a4f40609a6d0e59931d629583c1))
* make Scheduler strict-safe and guard TypeScript debt ([#368](https://github.com/gravity-ui/graph/issues/368)) ([078d936](https://github.com/gravity-ui/graph/commit/078d936e8022ba375fec6b9722a77779bc6ed162))
* **minimap:** isolate positioning and enable strict types ([#382](https://github.com/gravity-ui/graph/issues/382)) ([9319479](https://github.com/gravity-ui/graph/commit/9319479a09397d09a9c402059319b6bbed8a5480))
* **react:** keep owned useGraph graph alive in StrictMode ([#390](https://github.com/gravity-ui/graph/issues/390)) ([5430c3d](https://github.com/gravity-ui/graph/commit/5430c3d3e620f4832b4d5c5a83b85ac0bacfe7a8))
* **react:** preserve readiness and enable strict contracts ([#384](https://github.com/gravity-ui/graph/issues/384)) ([a38cbbb](https://github.com/gravity-ui/graph/commit/a38cbbb29b482af00eb9bf99f14009212a098ce2))


### Performance Improvements

* **graph:** cache Canvas2D rectangle paths with resolved paints ([#515](https://github.com/gravity-ui/graph/issues/515)) ([cbfe9e9](https://github.com/gravity-ui/graph/commit/cbfe9e9e5c30e85702dc1c2c509809a6633c173c))
* **graph:** pack scattered WebGL instance uploads into a reusable staging buffer ([#516](https://github.com/gravity-ui/graph/issues/516)) ([5ae7e52](https://github.com/gravity-ui/graph/commit/5ae7e5260dd5b47bac97eee0f9462c7b7a1ec1d8))
* **graph:** reduce allocations during scene traversal ([#476](https://github.com/gravity-ui/graph/issues/476)) ([bfada60](https://github.com/gravity-ui/graph/commit/bfada60058e182335fca6352f5a7086ce4a09f69))
* **graph:** reuse the Canvas viewport result during scene draws ([#478](https://github.com/gravity-ui/graph/issues/478)) ([cbf1a4d](https://github.com/gravity-ui/graph/commit/cbf1a4d1d628a724f30915705a510b0fddd08e3d))
* **graph:** reuse WebGL depth keys and connection plans on hover ([#477](https://github.com/gravity-ui/graph/issues/477)) ([cf9362c](https://github.com/gravity-ui/graph/commit/cf9362c9e7193d2cebcd1e0095211505a73c6c61))


### Miscellaneous Chores

* release 0.0.2 ([29a092d](https://github.com/gravity-ui/graph/commit/29a092d1f3d74759dc0cd322b4bc08c4777fc3af))
* release 0.0.3 ([b724fe9](https://github.com/gravity-ui/graph/commit/b724fe983595c3964a50ba344d702c350eb0f073))
* release 0.0.4 ([fbe3c6e](https://github.com/gravity-ui/graph/commit/fbe3c6eba9c72bdf004168c6370dfc09f2c63b85))
* release 0.0.5 ([f1204ad](https://github.com/gravity-ui/graph/commit/f1204ad4d47128f2352fcd100a18418c0fe9b38f))
* release 0.0.6 ([e71ef16](https://github.com/gravity-ui/graph/commit/e71ef16d9a3d2c36a531e9224ba8d5180956743e))
* release 0.1.1 ([8126d0a](https://github.com/gravity-ui/graph/commit/8126d0ad61d9427d48857fd1d6768742ab36636d))
* release 0.3.1 ([9b43f89](https://github.com/gravity-ui/graph/commit/9b43f89c36a259c7121268da4d53fcb0517b20c9))
* release 1.0.0 ([48fdd24](https://github.com/gravity-ui/graph/commit/48fdd24c63c3653adc18cd1d3ce5e2c353384efa))
* release 1.1.2 ([79a1098](https://github.com/gravity-ui/graph/commit/79a109807fbd96118732c5a4082da2aba7ab1c71))
* release 1.1.4 ([f45c596](https://github.com/gravity-ui/graph/commit/f45c596e271d7d696a4b11960e8d7a208c3bbb4a))
* release 1.10.1 ([5ab2b80](https://github.com/gravity-ui/graph/commit/5ab2b801ce3e7bf54697ed75cf7e4a4819f96240))
* release 1.10.2 ([d38b444](https://github.com/gravity-ui/graph/commit/d38b444fed97b670558efcac189cdc002a30402d))
* release 1.11.0 ([4f25c34](https://github.com/gravity-ui/graph/commit/4f25c346e970c23702874db40366b8e5f9784f71))
* release 1.11.1 ([1b7175c](https://github.com/gravity-ui/graph/commit/1b7175cf2964f3020dc0273e70f66d8a22aa78d0))
* release 1.2.0-rc ([342203f](https://github.com/gravity-ui/graph/commit/342203f9f53ae9d9bce0ad8224bce0939cf44893))
* release 1.2.1 ([1370c00](https://github.com/gravity-ui/graph/commit/1370c009e15070b201f710b60df280c924f7883f))
* release 1.7.0 ([aa6dadd](https://github.com/gravity-ui/graph/commit/aa6dadd01bd6beeba27be77f4558d36a3b86f2a4))
* release 1.7.3 ([41f0055](https://github.com/gravity-ui/graph/commit/41f00550d54ed28c8fb9d7deace62f27ab731eb5))
* release 1.8.0 ([4500891](https://github.com/gravity-ui/graph/commit/45008919601610ecab95b7c4e12516fee3adfc36))
* release 1.8.0-rc.1 ([37570cd](https://github.com/gravity-ui/graph/commit/37570cd597942f3e566bf3ea500e9df0f917dd68))
* release 1.8.0-rc.2 ([8781a7d](https://github.com/gravity-ui/graph/commit/8781a7dc84f29ea0b573ab9e665ca41e02cfa853))
* release 1.8.0-rc.3 ([4a5fd70](https://github.com/gravity-ui/graph/commit/4a5fd70e83ce40de321221f3cfe07b9888d4404d))
* release 1.8.0-rc.4 ([50f5cb4](https://github.com/gravity-ui/graph/commit/50f5cb48b8a6b8ff0a02422209bcce00bef1b002))
* release 1.8.0-rc.6 ([21abb71](https://github.com/gravity-ui/graph/commit/21abb710c2d4674434d15e71f55fe4cfd8ae941a))
* release 1.8.0-rc.7 ([3f2170c](https://github.com/gravity-ui/graph/commit/3f2170cec6b11e3beede3a558f15e8b9fe0bf876))
* release 1.8.0-rc.8 ([e82120b](https://github.com/gravity-ui/graph/commit/e82120b8355a274c5e2a18a4f6f0e366593ee758))
* release 1.8.2 ([3f3b14f](https://github.com/gravity-ui/graph/commit/3f3b14f39929a3c5d5e1579cc100c02ab9a03fe7))
* release 1.8.5 ([357f5b0](https://github.com/gravity-ui/graph/commit/357f5b08636be84b2d7418cb4b10da71e882e7ed))


### Code Refactoring

* **graph:** use structural geometry with public factories ([#379](https://github.com/gravity-ui/graph/issues/379)) ([a7cd9e2](https://github.com/gravity-ui/graph/commit/a7cd9e29e9fa44fa7de34784a261c20e98e03af4))

## [1.11.3](https://github.com/gravity-ui/graph/compare/v1.11.2...v1.11.3) (2026-07-15)


### Bug Fixes

* **HitTest:** don't hang waitUsableRectUpdate when graph stabilizes via processQueue drain ([#325](https://github.com/gravity-ui/graph/issues/325)) ([9294f05](https://github.com/gravity-ui/graph/commit/9294f05e531efe0bed2619ab5431885cbc979d14))

## [1.11.2](https://github.com/gravity-ui/graph/compare/v1.11.1...v1.11.2) (2026-07-08)


### Bug Fixes

* **camera:** restore pan on non-draggable graph components ([#309](https://github.com/gravity-ui/graph/issues/309)) ([25021a7](https://github.com/gravity-ui/graph/commit/25021a7720ac3d3ea2ee90c288fdd65f75fd1d7e))
* **connections:** guard isPointInStroke before graph initialization ([#307](https://github.com/gravity-ui/graph/issues/307)) ([ddc252a](https://github.com/gravity-ui/graph/commit/ddc252a880e9cc7a73243ca33f509af62cb1eedb))

## [1.11.1](https://github.com/gravity-ui/graph/compare/v1.11.0...v1.11.1) (2026-06-29)


### chore

* release 1.11.1 ([1b7175c](https://github.com/gravity-ui/graph/commit/1b7175cf2964f3020dc0273e70f66d8a22aa78d0))


### Features

* **camera:** add committed $camera signal and Layer.onCameraChange hook ([#303](https://github.com/gravity-ui/graph/issues/303)) ([12c24d3](https://github.com/gravity-ui/graph/commit/12c24d3f29aa202578c63227b68a780eae06e288))


### Bug Fixes

* hittest pending entities update ([#297](https://github.com/gravity-ui/graph/issues/297)) ([ad2cdfe](https://github.com/gravity-ui/graph/commit/ad2cdfe86db06ce2457934870689a7c4464abc9d))
* **wheel:** improve cross-platform wheel intent and suppress text selection on drag ([#304](https://github.com/gravity-ui/graph/issues/304)) ([cc41fca](https://github.com/gravity-ui/graph/commit/cc41fcaf63bac97d2e2d1640619f4cb0d4d31fe8))
* **wheel:** improve Mac Chrome trackpad intent and wheel policy API([#306](https://github.com/gravity-ui/graph/issues/306)) ([1d39a7e](https://github.com/gravity-ui/graph/commit/1d39a7ec25e7ccda3137932e24870b99bc08c641))

## [1.11.0](https://github.com/gravity-ui/graph/compare/v1.10.3...v1.11.0) (2026-06-24)


### ⚠ BREAKING CHANGES

* **camera:** remove setting resolveWheelDevice

### chore

* release 1.11.0 ([4f25c34](https://github.com/gravity-ui/graph/commit/4f25c346e970c23702874db40366b8e5f9784f71))


### Features

* **camera:** add wheel intent resolver and fix layer DPR observation ([#302](https://github.com/gravity-ui/graph/issues/302)) ([f1793f5](https://github.com/gravity-ui/graph/commit/f1793f5b7572423042c1a140f61cb78eff03f528))


### Bug Fixes

* **ConnectionState:** unify connection selection with block selection pattern ([#300](https://github.com/gravity-ui/graph/issues/300)) ([b0a573b](https://github.com/gravity-ui/graph/commit/b0a573b24ca0e5eb9921516e45bdd63b22413d2a))

## [1.10.3](https://github.com/gravity-ui/graph/compare/v1.10.2...v1.10.3) (2026-04-29)


### Bug Fixes

* **camera:** don't apply PAN_SPEED to pointer drag ([#295](https://github.com/gravity-ui/graph/issues/295)) ([a1e40d7](https://github.com/gravity-ui/graph/commit/a1e40d73275129ed98aa4c4024d0e7fcf2fbdf3e))
* **groups:** toggle selection on meta-click ([#294](https://github.com/gravity-ui/graph/issues/294)) ([91371fb](https://github.com/gravity-ui/graph/commit/91371fb27f434baac6c1f566d75675ced4d15cc9))

## [1.10.2](https://github.com/gravity-ui/graph/compare/v1.10.1...v1.10.2) (2026-04-27)


### chore

* release 1.10.2 ([d38b444](https://github.com/gravity-ui/graph/commit/d38b444fed97b670558efcac189cdc002a30402d))


### Features

* coalesced blocks-geometry-change on position updates ([#289](https://github.com/gravity-ui/graph/issues/289)) ([52b50d2](https://github.com/gravity-ui/graph/commit/52b50d2d9611cfc5f02e19166a790113bc2cd8d5))


### Bug Fixes

* **dragListener:** prevent spurious DRAG_UPDATE after drag ends ([#290](https://github.com/gravity-ui/graph/issues/290)) ([e434b9f](https://github.com/gravity-ui/graph/commit/e434b9f916cae95938e5227b4fba5bd053cefdbd))
* **Groups:** prevent stale state from overwriting drag position in subscribeToGroup ([#291](https://github.com/gravity-ui/graph/issues/291)) ([8efdc12](https://github.com/gravity-ui/graph/commit/8efdc128b8d2d9be60833d240bbb69005199c9f0))

## [1.10.1](https://github.com/gravity-ui/graph/compare/v1.10.0...v1.10.1) (2026-04-21)


### chore

* release 1.10.1 ([5ab2b80](https://github.com/gravity-ui/graph/commit/5ab2b801ce3e7bf54697ed75cf7e4a4819f96240))


### Features

* **camera:** add PAN_SPEED constant to configure camera pan speed ([#287](https://github.com/gravity-ui/graph/issues/287)) ([7f43ff7](https://github.com/gravity-ui/graph/commit/7f43ff77e7c120df79ba6c6d03d78a8c9fe8bc6c))

## [1.10.0](https://github.com/gravity-ui/graph/compare/v1.9.3...v1.10.0) (2026-04-15)


### Features

* **Groups:** CollapsibleGroup ([#259](https://github.com/gravity-ui/graph/issues/259)) ([4f88cdd](https://github.com/gravity-ui/graph/commit/4f88cddc12d414b27577444872ea58b9ace21364))


### Bug Fixes

* **camera:** pan with middle mouse button instead of dragging blocks ([#286](https://github.com/gravity-ui/graph/issues/286)) ([28b3fdd](https://github.com/gravity-ui/graph/commit/28b3fddb9bb60e8d65012ad2e795e2a0b9361695))
* **Group:** add resolver for groups selection bucket ([#281](https://github.com/gravity-ui/graph/issues/281)) ([c5fce35](https://github.com/gravity-ui/graph/commit/c5fce35c5b24c6811cbd175f2bc199474bf1e753))
* **Group:** support snapping in group ([#283](https://github.com/gravity-ui/graph/issues/283)) ([80ea0fc](https://github.com/gravity-ui/graph/commit/80ea0fc75bf94af423811c8d9c8615fd65a6025b))

## [1.9.3](https://github.com/gravity-ui/graph/compare/v1.9.2...v1.9.3) (2026-03-27)


### Bug Fixes

* **Graph:** enhance color and constant management to preserve updates across unrelated changes ([#278](https://github.com/gravity-ui/graph/issues/278)) ([6bd7f3d](https://github.com/gravity-ui/graph/commit/6bd7f3d4b2ed685bdbe51c62959567fb515ea935))

## [1.9.2](https://github.com/gravity-ui/graph/compare/v1.9.1...v1.9.2) (2026-03-25)


### Bug Fixes

* **Camera:** fix device detector. add setting to override device detector ([#273](https://github.com/gravity-ui/graph/issues/273)) ([d9a3ad7](https://github.com/gravity-ui/graph/commit/d9a3ad7718c6e761808a15537dac9be6554990c9))
* fix blocks flashing on mount at zero-zero position ([#268](https://github.com/gravity-ui/graph/issues/268)) ([055ce4f](https://github.com/gravity-ui/graph/commit/055ce4f362d6b877b179921f06cf93c7e53b4e01))
* include bezier control points in connection hitbox calculation ([#275](https://github.com/gravity-ui/graph/issues/275)) ([93b718e](https://github.com/gravity-ui/graph/commit/93b718e94812da92962fe86d934b7b0d7b77b48a))

## [1.9.1](https://github.com/gravity-ui/graph/compare/v1.9.0...v1.9.1) (2026-03-18)


### Bug Fixes

* remove desynchronized layer canvas ([#271](https://github.com/gravity-ui/graph/issues/271)) ([ca955f1](https://github.com/gravity-ui/graph/commit/ca955f144745e8436f6b3712644036a950bec7b5))

## [1.9.0](https://github.com/gravity-ui/graph/compare/v1.8.6...v1.9.0) (2026-03-18)


### Features

* **Plugin:** add layered plugin ([#250](https://github.com/gravity-ui/graph/issues/250)) ([080bbbd](https://github.com/gravity-ui/graph/commit/080bbbd01ca35e1e11fcdce9d13090c59e8ca63b))


### Bug Fixes

* **Block:** remove lodash dependency and update noop usage ([#263](https://github.com/gravity-ui/graph/issues/263)) ([04a0ecc](https://github.com/gravity-ui/graph/commit/04a0eccde75195a62a1b57b8f2065bbe2cc062af))
* **colorUtils:** fix resolving color and apply aplha ([#267](https://github.com/gravity-ui/graph/issues/267)) ([9d746e3](https://github.com/gravity-ui/graph/commit/9d746e392b06569068d32ea7fbb385adaaf95b3d))
* **Events:** fix resolve coords for touch event ([#266](https://github.com/gravity-ui/graph/issues/266)) ([329db95](https://github.com/gravity-ui/graph/commit/329db95a8482447a5d04cdafb3b29e728b0da496))
* reset usableRect in setEntities to prevent stale zoom target ([#270](https://github.com/gravity-ui/graph/issues/270)) ([e519442](https://github.com/gravity-ui/graph/commit/e5194421f3dccae1631defad83f6c23e7b2b1b8b))

## [1.8.6](https://github.com/gravity-ui/graph/compare/v1.8.5...v1.8.6) (2026-03-04)


### Bug Fixes

* **LayersService:** handle devicePixelRatio changes when moving window between monitors ([#260](https://github.com/gravity-ui/graph/issues/260)) ([a6f52f8](https://github.com/gravity-ui/graph/commit/a6f52f8d3ea66ff26d933b06de8c4f59ef5de603))

## [1.8.5](https://github.com/gravity-ui/graph/compare/v1.8.4...v1.8.5) (2026-03-02)


### chore

* release 1.8.5 ([357f5b0](https://github.com/gravity-ui/graph/commit/357f5b08636be84b2d7418cb4b10da71e882e7ed))


### Features

* Add setting emulateMouseEventsOnCameraChange ([#255](https://github.com/gravity-ui/graph/issues/255)) ([253007b](https://github.com/gravity-ui/graph/commit/253007b1550643d034c05d5af03ae3a57cafafe2))
* **GraphBlock:** Add ref prop ([69079bc](https://github.com/gravity-ui/graph/commit/69079bc3935277f423aa7a87af7d9e67cfbd3ea1))
* some improvements ([#251](https://github.com/gravity-ui/graph/issues/251)) ([69079bc](https://github.com/gravity-ui/graph/commit/69079bc3935277f423aa7a87af7d9e67cfbd3ea1))


### Bug Fixes

* **Block:** make block.viewComponent signal ([#256](https://github.com/gravity-ui/graph/issues/256)) ([89e4fd2](https://github.com/gravity-ui/graph/commit/89e4fd2388b9e057ff99a4ca1ac67cc9bfae393c))
* **ConnectionState:** fix resolving BlockState ([#252](https://github.com/gravity-ui/graph/issues/252)) ([e81896f](https://github.com/gravity-ui/graph/commit/e81896f0aeee90cfcefc2ee3d7c8dcf1592779ae))
* **debounce:** fix `undefined is not iterable` issue ([725440f](https://github.com/gravity-ui/graph/commit/725440fb850674fcc29376f11109e1eb73247a7e))
* **debounce:** fix canceling debounce function ([#254](https://github.com/gravity-ui/graph/issues/254)) ([b2db0b2](https://github.com/gravity-ui/graph/commit/b2db0b29811d3742ba20953778d95cadd1260da2))
* **MiniMapLayer:** refactor MinimapLayer ([#258](https://github.com/gravity-ui/graph/issues/258)) ([085cd23](https://github.com/gravity-ui/graph/commit/085cd230d80be261868e117017db6b412a9c7a2c))

## [1.8.4](https://github.com/gravity-ui/graph/compare/v1.8.3...v1.8.4) (2026-02-17)


### Bug Fixes

* apply initial styles on init CssVariablesLayer ([#248](https://github.com/gravity-ui/graph/issues/248)) ([f33a1d7](https://github.com/gravity-ui/graph/commit/f33a1d7e2c0b04e9df99ca40797a82714a8b73b6))
* **NewBlockLayer:** prevent opening context menu and start drag on alt+click on a block  ([#245](https://github.com/gravity-ui/graph/issues/245)) ([7adef5b](https://github.com/gravity-ui/graph/commit/7adef5b972c04464537dfa276707182d672d6b3b))
* resolve race condition in anchor positioning for newly created anchors ([#244](https://github.com/gravity-ui/graph/issues/244)) ([9ce95c5](https://github.com/gravity-ui/graph/commit/9ce95c54f717b4f2670d876ca7bfe154682f5c36))

## [1.8.3](https://github.com/gravity-ui/graph/compare/v1.8.2...v1.8.3) (2026-02-12)


### Bug Fixes

* **useBlockAnchorPosition:** handle error on anchor's view not ready ([#242](https://github.com/gravity-ui/graph/issues/242)) ([20c2e68](https://github.com/gravity-ui/graph/commit/20c2e680c9ac664056b8e4ecb1aa4153cdb008d8))

## [1.8.2](https://github.com/gravity-ui/graph/compare/v1.8.1...v1.8.2) (2026-02-09)


### chore

* release 1.8.2 ([3f3b14f](https://github.com/gravity-ui/graph/commit/3f3b14f39929a3c5d5e1579cc100c02ab9a03fe7))


### Features

* added custom behaviour for SelectionLayer on press Shift ([#239](https://github.com/gravity-ui/graph/issues/239)) ([e6b48e8](https://github.com/gravity-ui/graph/commit/e6b48e80109267feca054c655d602930ab56c942))
* **CanvasBlock:** allow to override click and selection block ([#240](https://github.com/gravity-ui/graph/issues/240)) ([b81dc0c](https://github.com/gravity-ui/graph/commit/b81dc0c0affa28c43eaa1072fd2b564084876fec))


### Bug Fixes

* Label type checks ([#238](https://github.com/gravity-ui/graph/issues/238)) ([92d9f3e](https://github.com/gravity-ui/graph/commit/92d9f3ecae9c634b777675b15e516285dbe89ad4))

## [1.8.1](https://github.com/gravity-ui/graph/compare/v1.8.0...v1.8.1) (2026-02-08)


### Bug Fixes

* Lot of fixes for PortConnectionLayer ([#235](https://github.com/gravity-ui/graph/issues/235)) ([5e0db8c](https://github.com/gravity-ui/graph/commit/5e0db8c4dad391a13f0acf27f9e182d6408f2d73))
* **SelectionService:** batch signal updates to prevent intermediate notifications ([#234](https://github.com/gravity-ui/graph/issues/234)) ([8a912b3](https://github.com/gravity-ui/graph/commit/8a912b3b82b17153130699d9ba5e64d0564cc8c5))

## [1.8.0](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.8...v1.8.0) (2026-02-04)


### chore

* release 1.8.0 ([4500891](https://github.com/gravity-ui/graph/commit/45008919601610ecab95b7c4e12516fee3adfc36))


### Features

* Introduce PortConnectionLayer ([#219](https://github.com/gravity-ui/graph/issues/219)) ([130ff1e](https://github.com/gravity-ui/graph/commit/130ff1e8f6e1d2b5464ac3dca83bd24dd1c7b600))

## [1.8.0-rc.8](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.7...v1.8.0-rc.8) (2026-02-04)


### chore

* release 1.8.0-rc.8 ([e82120b](https://github.com/gravity-ui/graph/commit/e82120b8355a274c5e2a18a4f6f0e366593ee758))


### Bug Fixes

* fix release ([c1a7b32](https://github.com/gravity-ui/graph/commit/c1a7b32f1bb346f8f6e7412d2e4be6f049f1f81e))

## [1.8.0-rc.7](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.6...v1.8.0-rc.7) (2026-02-04)


### chore

* release 1.8.0-rc.7 ([3f2170c](https://github.com/gravity-ui/graph/commit/3f2170cec6b11e3beede3a558f15e8b9fe0bf876))


### Features

* made renderLabelText and labelGeometry protected, fix: backgrou… ([#227](https://github.com/gravity-ui/graph/issues/227)) ([691479d](https://github.com/gravity-ui/graph/commit/691479d13fdb691c932fcb6c97d366886f34a4a6))
* Support for transferring blocks between groups ([#207](https://github.com/gravity-ui/graph/issues/207)) ([b3116a8](https://github.com/gravity-ui/graph/commit/b3116a890adc91a9f68607b25dc47174a66ea9ba))
* **useSignal:** add lots of hooks for React wrapper ([#228](https://github.com/gravity-ui/graph/issues/228)) ([f12c224](https://github.com/gravity-ui/graph/commit/f12c2242a01cd48fe11382b1c3e72e1456ac9c33))


### Bug Fixes

* allow configure strategy the SelectionLayer to apply selection ([#229](https://github.com/gravity-ui/graph/issues/229)) ([9464d44](https://github.com/gravity-ui/graph/commit/9464d44da7b06547e6785e78e83fe60c54206d2f))
* **graph:** prevent race condition error in GraphBlockAnchor component ([#225](https://github.com/gravity-ui/graph/issues/225)) ([f1894f0](https://github.com/gravity-ui/graph/commit/f1894f00deb22afde703606183b46c76d93380c2))
* make react block renders in sync with canvas ([#222](https://github.com/gravity-ui/graph/issues/222)) ([f930fa4](https://github.com/gravity-ui/graph/commit/f930fa41bd2f2bbb5f910b942be9cd6d5eed4b10))
* prevent preventDefault on mousedown on some Layers ([#231](https://github.com/gravity-ui/graph/issues/231)) ([a7ac7ba](https://github.com/gravity-ui/graph/commit/a7ac7baf1d175e5993bf2d6a20d024a9d9e2b9bc))
* set canDrag=ECanDrag.NONE, as default(as before) ([#230](https://github.com/gravity-ui/graph/issues/230)) ([4b6f593](https://github.com/gravity-ui/graph/commit/4b6f5936d4284b16297ef96963fde9fb3443901f))

## [1.8.0-rc.6](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.5...v1.8.0-rc.6) (2026-01-23)


### chore

* release 1.8.0-rc.6 ([21abb71](https://github.com/gravity-ui/graph/commit/21abb710c2d4674434d15e71f55fe4cfd8ae941a))


### Bug Fixes

* **Anchor:** fix calculation hitbox of achor on hover ([efadf44](https://github.com/gravity-ui/graph/commit/efadf444bca7410487dfb097ea70f6179db93ad4))
* **ConnectionLayer:** fix creating connection after preventDefault() ([efadf44](https://github.com/gravity-ui/graph/commit/efadf444bca7410487dfb097ea70f6179db93ad4))
* **CursorLayer:** Add debounce to set cursor ([efadf44](https://github.com/gravity-ui/graph/commit/efadf444bca7410487dfb097ea70f6179db93ad4))
* fix creating connections via ConnectionLayer ([#218](https://github.com/gravity-ui/graph/issues/218)) ([efadf44](https://github.com/gravity-ui/graph/commit/efadf444bca7410487dfb097ea70f6179db93ad4))

## [1.8.0-rc.5](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.4...v1.8.0-rc.5) (2026-01-21)


### chore

* release 1.8.0-rc.5 ([ebe4bff](https://github.com/gravity-ui/graph/commit/ebe4bff0587fece34973e755f0645622d4055f05))


### Bug Fixes

* **BlockList:** render items to wrapper instead to portal direcly to improve reconcilation ([a3ea095](https://github.com/gravity-ui/graph/commit/a3ea0958097ef62c130678a6e3e2873e26b9e1de))
* **useSignal:** useLayoutEffect to faster get signal-value ([a3ea095](https://github.com/gravity-ui/graph/commit/a3ea0958097ef62c130678a6e3e2873e26b9e1de))

## [1.8.0-rc.4](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.3...v1.8.0-rc.4) (2026-01-21)


### chore

* release 1.8.0-rc.4 ([50f5cb4](https://github.com/gravity-ui/graph/commit/50f5cb48b8a6b8ff0a02422209bcce00bef1b002))


### Bug Fixes

* **Background:** remove border of BelowLayer(just add extra space to fill in Background) ([b8780fa](https://github.com/gravity-ui/graph/commit/b8780fa545ee0da0666ea944be0dd74e8dac9773))

## [1.8.0-rc.3](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.2...v1.8.0-rc.3) (2026-01-20)


### chore

* release 1.8.0-rc.3 ([4a5fd70](https://github.com/gravity-ui/graph/commit/4a5fd70e83ce40de321221f3cfe07b9888d4404d))


### Features

* **BlockConnection:** optimize rendering and connection updates with caching and debouncing ([a443e0a](https://github.com/gravity-ui/graph/commit/a443e0af364488a90c2bfaf88db01abad99a4ee0))
* **CameraService:** add method to increase some size with scale factor ([a443e0a](https://github.com/gravity-ui/graph/commit/a443e0af364488a90c2bfaf88db01abad99a4ee0))


### Bug Fixes

* **Layer:** some fixes in Layer.css ([a443e0a](https://github.com/gravity-ui/graph/commit/a443e0af364488a90c2bfaf88db01abad99a4ee0))

## [1.8.0-rc.2](https://github.com/gravity-ui/graph/compare/v1.8.0-rc.1...v1.8.0-rc.2) (2026-01-19)


### chore

* release 1.8.0-rc.2 ([8781a7d](https://github.com/gravity-ui/graph/commit/8781a7dc84f29ea0b573ab9e665ca41e02cfa853))


### Bug Fixes

* **color:** Changed canvas clearing method to prevent color compositing. ([15916fc](https://github.com/gravity-ui/graph/commit/15916fc8f270ee6cad25165209651eb61a6eadb3))

## [1.8.0-rc.1](https://github.com/gravity-ui/graph/compare/v1.7.3...v1.8.0-rc.1) (2026-01-15)


### chore

* release 1.8.0-rc.1 ([37570cd](https://github.com/gravity-ui/graph/commit/37570cd597942f3e566bf3ea500e9df0f917dd68))


### Features

* add raf debouncing for  useGraphEvent ([6fc3b55](https://github.com/gravity-ui/graph/commit/6fc3b555e36fe86f674aded44314a99a45dccb05))
* **Camera:** add pinch-to-zoom speed factor to increase zoom speed on pinch ([#208](https://github.com/gravity-ui/graph/issues/208)) ([fc3dff0](https://github.com/gravity-ui/graph/commit/fc3dff08bae127ee24d325a74fa9bba941a9cd46))
* fix border position, to prevent increasing a block size ([6fc3b55](https://github.com/gravity-ui/graph/commit/6fc3b555e36fe86f674aded44314a99a45dccb05))
* **graph:** enhance event handling for mousedown to allow default prevention and improve drag functionality ([#209](https://github.com/gravity-ui/graph/issues/209)) ([2e2d443](https://github.com/gravity-ui/graph/commit/2e2d443de0e906b6a4bbea0da4b2b0a3b3aa2706))
* lot of fixes ([#203](https://github.com/gravity-ui/graph/issues/203)) ([6fc3b55](https://github.com/gravity-ui/graph/commit/6fc3b555e36fe86f674aded44314a99a45dccb05))


### Bug Fixes

* **ConnectionLayer:** pre-save initial sourceComponent on start creating connection ([#212](https://github.com/gravity-ui/graph/issues/212)) ([930e663](https://github.com/gravity-ui/graph/commit/930e6636d20e82ae581c062b9e469c6050b34330))
* **isTrackpadDetector:** added some accurate trackpad usage checks ([fc3dff0](https://github.com/gravity-ui/graph/commit/fc3dff08bae127ee24d325a74fa9bba941a9cd46))

## [1.7.3](https://github.com/gravity-ui/graph/compare/v1.7.2...v1.7.3) (2025-12-23)


### chore

* release 1.7.3 ([41f0055](https://github.com/gravity-ui/graph/commit/41f00550d54ed28c8fb9d7deace62f27ab731eb5))


### Features

* add threshold for dragListener and set default threshold=5 ([dbdefa9](https://github.com/gravity-ui/graph/commit/dbdefa9f2c8b5909df11ad77ca74c405bd4dd57f))


### Bug Fixes

* prevent preventDefault of native event. ([#205](https://github.com/gravity-ui/graph/issues/205)) ([dbdefa9](https://github.com/gravity-ui/graph/commit/dbdefa9f2c8b5909df11ad77ca74c405bd4dd57f))

## [1.7.2](https://github.com/gravity-ui/graph/compare/v1.7.1...v1.7.2) (2025-12-16)


### Bug Fixes

* disable drag anchors and create connection in one time ([#201](https://github.com/gravity-ui/graph/issues/201)) ([2ac585f](https://github.com/gravity-ui/graph/commit/2ac585fb6e7cfa33f5e7a4517f689671cac94e7a))

## [1.7.1](https://github.com/gravity-ui/graph/compare/v1.7.0...v1.7.1) (2025-12-15)


### Bug Fixes

* **anchor:** delegate drag events to parent block ([#199](https://github.com/gravity-ui/graph/issues/199)) ([bc95c4b](https://github.com/gravity-ui/graph/commit/bc95c4b0f031c534587f8616a56e8853cd661995))

## [1.7.0](https://github.com/gravity-ui/graph/compare/v1.6.1...v1.7.0) (2025-12-11)


### ⚠ BREAKING CHANGES

* **GraphComponent:** `diffX`/`diffY` in `onDragUpdate` callback now represent absolute displacement from drag start position instead of incremental frame-to-frame values.

### chore

* release 1.7.0 ([aa6dadd](https://github.com/gravity-ui/graph/commit/aa6dadd01bd6beeba27be77f4558d36a3b86f2a4))


### Features

* Add helpers to subsribe events for GraphComponent ([#189](https://github.com/gravity-ui/graph/issues/189)) ([25fd4c8](https://github.com/gravity-ui/graph/commit/25fd4c8287804fc45de524054cd923aa6afc1af2))
* **GraphComponent:** emit event on component unmount ([#196](https://github.com/gravity-ui/graph/issues/196)) ([0de6d11](https://github.com/gravity-ui/graph/commit/0de6d11b61e1d37848c8c0876a6cc4fd76344fd6))
* **GraphComponent:** provide absolute diff from drag start in onDrag callback ([#194](https://github.com/gravity-ui/graph/issues/194)) ([696f4b7](https://github.com/gravity-ui/graph/commit/696f4b74f0cdc9994da083a16ed378b8351e783f))
* introduce DragSystem ([#198](https://github.com/gravity-ui/graph/issues/198)) ([ab2b5ef](https://github.com/gravity-ui/graph/commit/ab2b5ef7b1d3a22bf29513b2667b0d7b934355d4))


### Bug Fixes

* consider renderOrder in hit test sorting for overlapping blocks ([#197](https://github.com/gravity-ui/graph/issues/197)) ([fa9c492](https://github.com/gravity-ui/graph/commit/fa9c49219d4c2fcae93e578986c19803ed938305))

## [1.6.1](https://github.com/gravity-ui/graph/compare/v1.6.0...v1.6.1) (2025-11-10)


### Bug Fixes

* fix way to select rect for zoomToBlocks ([#187](https://github.com/gravity-ui/graph/issues/187)) ([7a51aa3](https://github.com/gravity-ui/graph/commit/7a51aa31f87894d00b06d8e502c1e130641135f6))

## [1.6.0](https://github.com/gravity-ui/graph/compare/v1.5.1...v1.6.0) (2025-11-10)


### Features

* **SelectionManager:** add way to resolve selection ids to selection GraphComponents ([#184](https://github.com/gravity-ui/graph/issues/184)) ([cc51366](https://github.com/gravity-ui/graph/commit/cc5136621d5356159c66af1b5f6a405b6bd6f617))


### Bug Fixes

* **BlockList:** fix race condition in BlockList ([#185](https://github.com/gravity-ui/graph/issues/185)) ([b24f536](https://github.com/gravity-ui/graph/commit/b24f53662908dc9fa2bff63091eb80b7a2810ff0))

## [1.5.1](https://github.com/gravity-ui/graph/compare/v1.5.0...v1.5.1) (2025-10-28)


### Bug Fixes

* **ConnectionLayers:** fix start point rendering ([#180](https://github.com/gravity-ui/graph/issues/180)) ([636743e](https://github.com/gravity-ui/graph/commit/636743e80e5c200757917a51909d2c5b51728a87))
* mouse wheel behavior scroll on linux and windows ([#181](https://github.com/gravity-ui/graph/issues/181)) ([c186515](https://github.com/gravity-ui/graph/commit/c1865159a25d093449d46c8e196a7a642fb19d12))

## [1.5.0](https://github.com/gravity-ui/graph/compare/v1.4.0...v1.5.0) (2025-10-22)


### Features

* **Camera:** add auto-panning ([#165](https://github.com/gravity-ui/graph/issues/165)) ([562dbbc](https://github.com/gravity-ui/graph/commit/562dbbc6a7eb2819e205f583d775a009ef100c19))
* **Camera:** implement configurable mouse wheel behavior for zooming and scrolling ([#173](https://github.com/gravity-ui/graph/issues/173)) ([c769d55](https://github.com/gravity-ui/graph/commit/c769d55fc91b979a8fa242d5dece17cbf14c653c))
* introduce CSSVariablesLayer ([#142](https://github.com/gravity-ui/graph/issues/142)) ([f66ee7b](https://github.com/gravity-ui/graph/commit/f66ee7bb1daf77118b86bc7878c5161fe0dc1572))


### Bug Fixes

* **GraphPlayground:** implement unique block index generation using timestamp ([81ea6c2](https://github.com/gravity-ui/graph/commit/81ea6c27e8665543f2c815037b00443a8db96553))

## [1.4.0](https://github.com/gravity-ui/graph/compare/v1.3.6...v1.4.0) (2025-10-06)


### Features

* add SelectionEvent export ([#162](https://github.com/gravity-ui/graph/issues/162)) ([c0a58d1](https://github.com/gravity-ui/graph/commit/c0a58d17276bcd948d4185f8b48954aecf1d2408))

## [1.3.6](https://github.com/gravity-ui/graph/compare/v1.3.5...v1.3.6) (2025-09-29)


### Bug Fixes

* **PublicGraphApi:** handle empty rectangle case in zoomToViewPort method ([#160](https://github.com/gravity-ui/graph/issues/160)) ([3918896](https://github.com/gravity-ui/graph/commit/39188967372f3a020aeafdd02660452770f54a84))

## [1.3.5](https://github.com/gravity-ui/graph/compare/v1.3.4...v1.3.5) (2025-09-26)


### Bug Fixes

* attempt to fix double click on element and stopPropagation ([#158](https://github.com/gravity-ui/graph/issues/158)) ([f60360b](https://github.com/gravity-ui/graph/commit/f60360b257f37bebf04eac09f0c39c62db82c07b))
* **react:** add no-pointer-event to React Layer to prevent stop mouse event on the lower html-layers ([ab346f1](https://github.com/gravity-ui/graph/commit/ab346f1cc5afbccb33c79a685860d0185e1e079b))

## [1.3.4](https://github.com/gravity-ui/graph/compare/v1.3.3...v1.3.4) (2025-09-26)


### Bug Fixes

* fix events bubbling ([#157](https://github.com/gravity-ui/graph/issues/157)) ([add1fa7](https://github.com/gravity-ui/graph/commit/add1fa74c9dec852ee8a28d66d486fda5132b89b))
* fix propagating events ([f4bdb08](https://github.com/gravity-ui/graph/commit/f4bdb08ae783aa44cd488c91e6bf0cf2b1b24160))

## [1.3.3](https://github.com/gravity-ui/graph/compare/v1.3.2...v1.3.3) (2025-09-25)


### Bug Fixes

* **Event:** fix handling events on phase `AT_TARGET` ([0576d99](https://github.com/gravity-ui/graph/commit/0576d99040f5af75f44b92561cfd97f69ef11267))

## [1.3.2](https://github.com/gravity-ui/graph/compare/v1.3.1...v1.3.2) (2025-09-25)


### Bug Fixes

* cursorLayer blocking propagation events ([#153](https://github.com/gravity-ui/graph/issues/153)) ([6b03a6d](https://github.com/gravity-ui/graph/commit/6b03a6dd118385d3d90dfed572d485151f4a2709))

## [1.3.1](https://github.com/gravity-ui/graph/compare/v1.3.0...v1.3.1) (2025-09-24)


### Bug Fixes

* add export GraphComponent ([f1ad0e3](https://github.com/gravity-ui/graph/commit/f1ad0e3b1248c789eb7cbf63fb1daf322c2f6ed0))

## [1.3.0](https://github.com/gravity-ui/graph/compare/v1.2.2...v1.3.0) (2025-09-24)


### Features

* **CameraService:** add viewport insets management and update related methods ([#141](https://github.com/gravity-ui/graph/issues/141)) ([ce7afbc](https://github.com/gravity-ui/graph/commit/ce7afbc2914950aa802dcbe61ebf27bf0879aae8))
* Introduce CursorLayer ([#149](https://github.com/gravity-ui/graph/issues/149)) ([2bcb7d9](https://github.com/gravity-ui/graph/commit/2bcb7d9310ba419547ca296e0477ac807fe4e9ca))
* Unified Selection service ([#133](https://github.com/gravity-ui/graph/issues/133)) ([f267984](https://github.com/gravity-ui/graph/commit/f2679842d1df616ea66ba87ad7a5b18d8f951ae6))


### Bug Fixes

* **BlocksList:** improve hitTest update handling ([#145](https://github.com/gravity-ui/graph/issues/145)) ([5c8bfc7](https://github.com/gravity-ui/graph/commit/5c8bfc789239dda666656067ca80f3b9d7baef99))
* fix drag block on multiple selection ([0a5ca66](https://github.com/gravity-ui/graph/commit/0a5ca66206e26998687a9fea794dfa58e866b20d))
* fix resolve unstable state on empty graph ([#151](https://github.com/gravity-ui/graph/issues/151)) ([0559302](https://github.com/gravity-ui/graph/commit/055930293661e1b9cb1a1f5f46436f3d3946c333))

## [1.2.2](https://github.com/gravity-ui/graph/compare/v1.2.1...v1.2.2) (2025-09-17)


### Bug Fixes

* correct lodash dependency declaration ([#139](https://github.com/gravity-ui/graph/issues/139)) ([41a6868](https://github.com/gravity-ui/graph/commit/41a68684c39f10f1b561bd081b0a6d92ef913045))

## [1.2.1](https://github.com/gravity-ui/graph/compare/v1.2.0-rc...v1.2.1) (2025-09-12)


### chore

* release 1.2.1 ([1370c00](https://github.com/gravity-ui/graph/commit/1370c009e15070b201f710b60df280c924f7883f))


### Features

* **GlobalScheduler:** implement deferred removal of schedulers ([#136](https://github.com/gravity-ui/graph/issues/136)) ([48d5022](https://github.com/gravity-ui/graph/commit/48d502263e3003e893e4923d28ab2a75d9b4b436))


### Bug Fixes

* **Block:** fix update anchor's port positions after update state ([#137](https://github.com/gravity-ui/graph/issues/137)) ([22e396d](https://github.com/gravity-ui/graph/commit/22e396ddea5d327150fa9213e4e60167edc7cae2))

## [1.2.0-rc](https://github.com/gravity-ui/graph/compare/v1.1.4...v1.2.0-rc) (2025-09-04)


### chore

* release 1.2.0-rc ([342203f](https://github.com/gravity-ui/graph/commit/342203f9f53ae9d9bce0ad8224bce0939cf44893))


### Features

* add declarative way to add layers on the graph canvas ([#120](https://github.com/gravity-ui/graph/issues/120)) ([fa77af8](https://github.com/gravity-ui/graph/commit/fa77af85cec3379790a1a203f394b74e06f06ce3))
* **ConnectionState:** add link to BlockConnection in ConnectionState ([#124](https://github.com/gravity-ui/graph/issues/124)) ([f1f802e](https://github.com/gravity-ui/graph/commit/f1f802e44a14146895dade5278231c4ead6281c9))
* export scheduler tools from lib ([#132](https://github.com/gravity-ui/graph/issues/132)) ([f4048a9](https://github.com/gravity-ui/graph/commit/f4048a9751204d4d5cf5b7f375316f2ad68e52e9))
* **GraphComponent, HitBox:** introduce interactive and non-boundary components ([#130](https://github.com/gravity-ui/graph/issues/130)) ([ec53993](https://github.com/gravity-ui/graph/commit/ec53993a88e689fecfdccf707aa8c3e50db2684e))
* introduce Port System ([#128](https://github.com/gravity-ui/graph/issues/128)) ([6e062fe](https://github.com/gravity-ui/graph/commit/6e062fe0d4d5cb67de79dea79f038e136e096537))
* make selected and anchors fields optional in TBlock type ([#129](https://github.com/gravity-ui/graph/issues/129)) ([badfdfb](https://github.com/gravity-ui/graph/commit/badfdfb2d1ba27c1297df3b3710c840535b501e8))


### Bug Fixes

* **ConnectionState:** fix breaking change with $sourceBlock and $targetBloc ([6587d5a](https://github.com/gravity-ui/graph/commit/6587d5a1a0c70ef2a5699ad7f328325bdd409bd0))
* fix getCoord in safari ([fa6f463](https://github.com/gravity-ui/graph/commit/fa6f463eabda462c995f255090d48e29768cb88c))
* make cursor field writable ([#127](https://github.com/gravity-ui/graph/issues/127)) ([01a7e10](https://github.com/gravity-ui/graph/commit/01a7e101ad45f25f3168fcf93ac5d348db6024aa))
* **PortList:** fix performance issue on update portsMap ([04b5d37](https://github.com/gravity-ui/graph/commit/04b5d37d82ff67858e3f40aead0799d83c5877ba))
* **zoom:** return valid rect instead of Infinity when blocks not found ([#123](https://github.com/gravity-ui/graph/issues/123)) ([9ad6828](https://github.com/gravity-ui/graph/commit/9ad6828e688d273a1c2af73b7fa383982e59fe21))

## [1.1.4](https://github.com/gravity-ui/graph/compare/v1.1.3...v1.1.4) (2025-07-10)


### chore

* release 1.1.4 ([f45c596](https://github.com/gravity-ui/graph/commit/f45c596e271d7d696a4b11960e8d7a208c3bbb4a))


### Features

* **Graph:** Add method to get elements in viewport ([9f10e1c](https://github.com/gravity-ui/graph/commit/9f10e1c37a654bc6a1c901601d638a63b930ce8e))


### Bug Fixes

* **Layer:** fix Layer lifecycle ([#112](https://github.com/gravity-ui/graph/issues/112)) ([9f10e1c](https://github.com/gravity-ui/graph/commit/9f10e1c37a654bc6a1c901601d638a63b930ce8e))

## [1.1.3](https://github.com/gravity-ui/graph/compare/v1.1.2...v1.1.3) (2025-07-09)


### Bug Fixes

* fix add/remove hitbox item ([3b0bb42](https://github.com/gravity-ui/graph/commit/3b0bb42a774c71609c4268e28485679452d5b026))

## [1.1.2](https://github.com/gravity-ui/graph/compare/v1.1.0...v1.1.2) (2025-07-09)

### Bug Fixes

* fix for react strict mode ([#107](https://github.com/gravity-ui/graph/issues/107)) ([07ba2ee](https://github.com/gravity-ui/graph/commit/07ba2ee95ccc334b18db8c10a58067085d7d8f8d))

## [1.1.0](https://github.com/gravity-ui/graph/compare/v1.0.1...v1.1.0) (2025-07-06)


### Features

* Improved performance ([#101](https://github.com/gravity-ui/graph/issues/101)) ([51f0279](https://github.com/gravity-ui/graph/commit/51f0279d132ed041b24a5754ccef17e3d323ff99))

## [1.0.1](https://github.com/gravity-ui/graph/compare/v1.0.0...v1.0.1) (2025-06-27)


### Bug Fixes

* minor fixes ([#100](https://github.com/gravity-ui/graph/issues/100)) ([178d24c](https://github.com/gravity-ui/graph/commit/178d24cf7ea0270e85717f74060ee9ba43010a24))

## [1.0.0](https://github.com/gravity-ui/graph/compare/v0.5.0...v1.0.0) (2025-06-20)


### ⚠ BREAKING CHANGES

* React components moved to separate module

### chore

* release 1.0.0 ([48fdd24](https://github.com/gravity-ui/graph/commit/48fdd24c63c3653adc18cd1d3ce5e2c353384efa))


### refactor

* separate React dependencies from core library ([#74](https://github.com/gravity-ui/graph/issues/74)) ([12648c4](https://github.com/gravity-ui/graph/commit/12648c47b33cbf4f5945a09a54197d4ed61c46fc))

## [0.5.0](https://github.com/gravity-ui/graph/compare/v0.4.3...v0.5.0) (2025-06-19)


### Features

* add double-click event support for graph components ([#92](https://github.com/gravity-ui/graph/issues/92)) ([df6ed69](https://github.com/gravity-ui/graph/commit/df6ed698a952d3e1863b9e86400fdd460c04833c))


### Bug Fixes

* update anchors before geometry to fix React positioning ([#98](https://github.com/gravity-ui/graph/issues/98)) ([59700fa](https://github.com/gravity-ui/graph/commit/59700fa88a371c75c2abf13ef8aedc77fcc729c8))

## [0.4.3](https://github.com/gravity-ui/graph/compare/v0.4.2...v0.4.3) (2025-05-14)


### Bug Fixes

* **layers:** set attached flag on start to enable proper detach/remount ([#82](https://github.com/gravity-ui/graph/issues/82)) ([a01be39](https://github.com/gravity-ui/graph/commit/a01be39d90ab065148703a4a2e0c54d086168f99))
* **story:** always deep-clone state on export to prevent frozen/proxied object errors ([#87](https://github.com/gravity-ui/graph/issues/87)) ([a936de5](https://github.com/gravity-ui/graph/commit/a936de5a07bdebaeefeb22f6e8768418cc821986))

## [0.4.2](https://github.com/gravity-ui/graph/compare/v0.4.1...v0.4.2) (2025-04-28)


### Bug Fixes

* **Layer:** streamline context setting in afterInit and createCanvas methods ([a7b93e3](https://github.com/gravity-ui/graph/commit/a7b93e35a0fc10393e3579664f501647349bd2c7))

## [0.4.1](https://github.com/gravity-ui/graph/compare/v0.4.0...v0.4.1) (2025-04-28)


### Bug Fixes

* **package.json:** update copy-styles command to use quotes for path consistency ([#76](https://github.com/gravity-ui/graph/issues/76)) ([172254a](https://github.com/gravity-ui/graph/commit/172254a694989dbd3a583599a5eb39b16a307ef7))

## [0.4.0](https://github.com/gravity-ui/graph/compare/v0.3.1...v0.4.0) (2025-04-27)


### Features

* add useLayer hook for managing graph layers and enhance documentation ([c7e083f](https://github.com/gravity-ui/graph/commit/c7e083f62429346c0d9396f73de016468f1a8e38))
* **Camera:** add methods for converting relative coordinates to absolute screen space ([84a8111](https://github.com/gravity-ui/graph/commit/84a81113ac9fa5c7474c35f3fbc3f6a4093fc798))
* **DevTools:** introduce DevToolsLayer for enhanced graph debugging and measurement ([d450e12](https://github.com/gravity-ui/graph/commit/d450e12d7ec9070f7dfd833cec58e48394ba0f8e))
* export useLayer hook from index file to enhance layer management ([43d4e9c](https://github.com/gravity-ui/graph/commit/43d4e9c6da6682a2cd7ddb1a79fa1aa36c24ba2a))
* **Layers:** add an AbortController to manage events ([#64](https://github.com/gravity-ui/graph/issues/64)) ([714fb0e](https://github.com/gravity-ui/graph/commit/714fb0ee1738988b967469391dc86298d5ace47c))
* **NewBlockLayer, ConnectionLayer:** added validation and duplication of blocks by a group ([#62](https://github.com/gravity-ui/graph/issues/62)) ([4df468d](https://github.com/gravity-ui/graph/commit/4df468dc6dd75cab288c05bb0d08591e25579bf1))


### Bug Fixes

* **Events:** remove mousemove event from API/docs: it was never actually dispatched ([8393772](https://github.com/gravity-ui/graph/commit/8393772ca602b59f987bebc6407f45a0ec2f2ca9))
* **Group:** stop click event propagation to prevent selection reset ([#65](https://github.com/gravity-ui/graph/issues/65)) ([7b438de](https://github.com/gravity-ui/graph/commit/7b438decc1da886bf66fbb334e38116fcddbcbc2))
* Improve block signal handling and add $blocksReactiveState for full state tracking ([48c78aa](https://github.com/gravity-ui/graph/commit/48c78aa9432809bc4ab1059b1528a4db956a9135))
* make showConnectionArrows setting properly control arrow visibility ([#67](https://github.com/gravity-ui/graph/issues/67)) ([8139e37](https://github.com/gravity-ui/graph/commit/8139e3706ff071fa337054b9292e93340d77f82c))

## [0.3.1](https://github.com/gravity-ui/graph/compare/v0.3.0...v0.3.1) (2025-03-19)


### chore

* release 0.3.1 ([9b43f89](https://github.com/gravity-ui/graph/commit/9b43f89c36a259c7121268da4d53fcb0517b20c9))


### Features

* **canvas:** allow customize below layer ([#56](https://github.com/gravity-ui/graph/issues/56)) ([8b20838](https://github.com/gravity-ui/graph/commit/8b208381a8a3ff6fee3d9d2252155661f273083c))


### Bug Fixes

* delayed anchor render on html layer ([#54](https://github.com/gravity-ui/graph/issues/54)) ([da92917](https://github.com/gravity-ui/graph/commit/da929176ed073aef30a572671caf9b9e5b9d7a47))
* Delegate pointer-events from the BlockGroupLayer to the Camera on interact with groups ([#57](https://github.com/gravity-ui/graph/issues/57)) ([450475b](https://github.com/gravity-ui/graph/commit/450475bfc7ac369a408565611ca57afab995297a))
* improve anchors props type ([#52](https://github.com/gravity-ui/graph/issues/52)) ([0553bfa](https://github.com/gravity-ui/graph/commit/0553bfa4687eadbcc2d314a6d31254266eccbb3e))

## [0.3.0](https://github.com/gravity-ui/graph/compare/v0.2.1...v0.3.0) (2025-03-05)


### Features

* Presented BlockGroups layer ([#48](https://github.com/gravity-ui/graph/issues/48)) ([096543a](https://github.com/gravity-ui/graph/commit/096543aad79409adf9cd587633ec5c7f76c95f74))
* **Storybook:** change elk examples ([#46](https://github.com/gravity-ui/graph/issues/46)) ([a3a181a](https://github.com/gravity-ui/graph/commit/a3a181a8607fd2333b343610797698fe357bd9f4))

## [0.2.1](https://github.com/gravity-ui/graph/compare/v0.2.0...v0.2.1) (2025-01-31)


### Bug Fixes

* unselect entities without meta key pressed ([#42](https://github.com/gravity-ui/graph/issues/42)) ([fc670dc](https://github.com/gravity-ui/graph/commit/fc670dc96f7bfd8a49f5f17f8bfbde8feefde1b0))

## [0.2.0](https://github.com/gravity-ui/graph/compare/v0.1.2...v0.2.0) (2025-01-14)


### Features

* elk converter ([#37](https://github.com/gravity-ui/graph/issues/37)) ([afe4c67](https://github.com/gravity-ui/graph/commit/afe4c67ed6280d611368c6c05146c80333a96494))


### Bug Fixes

* get correct scale ([#38](https://github.com/gravity-ui/graph/issues/38)) ([2323ca9](https://github.com/gravity-ui/graph/commit/2323ca9b5f04c6bd3608ccc423a405b52a337956))
* unmount connection arrow on unmount connection ([#40](https://github.com/gravity-ui/graph/issues/40)) ([b5c46c4](https://github.com/gravity-ui/graph/commit/b5c46c41665e1454d76d4a91cbed0de997093f43))

## [0.1.2](https://github.com/gravity-ui/graph/compare/v0.1.1...v0.1.2) (2024-12-18)


### Bug Fixes

* update snapshots on release on CI ([#34](https://github.com/gravity-ui/graph/issues/34)) ([e5c0daa](https://github.com/gravity-ui/graph/commit/e5c0daad291bdac249bd771bf6573bff7cf2ad87))

## [0.1.1](https://github.com/gravity-ui/graph/compare/v0.1.0...v0.1.1) (2024-12-18)


### chore

* release 0.1.1 ([8126d0a](https://github.com/gravity-ui/graph/commit/8126d0ad61d9427d48857fd1d6768742ab36636d))

## [0.1.0](https://github.com/gravity-ui/graph/compare/v0.0.6...v0.1.0) (2024-12-18)


### Features

* Allow to customization the connections ([#29](https://github.com/gravity-ui/graph/issues/29)) ([fe4fb33](https://github.com/gravity-ui/graph/commit/fe4fb3350719954945fe003b6aa3833a8215800f))

## [0.0.6](https://github.com/gravity-ui/graph/compare/v0.0.5...v0.0.6) (2024-12-03)


### chore

* release 0.0.6 ([e71ef16](https://github.com/gravity-ui/graph/commit/e71ef16d9a3d2c36a531e9224ba8d5180956743e))


### Features

* add connection label inner paddings ([#27](https://github.com/gravity-ui/graph/issues/27)) ([a6791e0](https://github.com/gravity-ui/graph/commit/a6791e0a1ef68238a79bae0d03d7ac108dec57fa))

## [0.0.5](https://github.com/gravity-ui/graph/compare/v0.0.4...v0.0.5) (2024-11-29)


### chore

* release 0.0.5 ([f1204ad](https://github.com/gravity-ui/graph/commit/f1204ad4d47128f2352fcd100a18418c0fe9b38f))

## [0.0.4](https://github.com/gravity-ui/graph/compare/v0.0.3...v0.0.4) (2024-11-26)


### chore

* release 0.0.4 ([fbe3c6e](https://github.com/gravity-ui/graph/commit/fbe3c6eba9c72bdf004168c6370dfc09f2c63b85))


### Features

* **anchor:** add selected field for anchor selection change event ([49b9c10](https://github.com/gravity-ui/graph/commit/49b9c10818cecd7fa0bda27c79edbff344fe813e))


### Bug Fixes

* update css after call setEntities ([a38b363](https://github.com/gravity-ui/graph/commit/a38b363f31ee7f7a84826ce616706e9e659ec5d5))

## [0.0.3](https://github.com/gravity-ui/graph/compare/v0.0.2...v0.0.3) (2024-10-22)


### chore

* release 0.0.3 ([b724fe9](https://github.com/gravity-ui/graph/commit/b724fe983595c3964a50ba344d702c350eb0f073))


### Features

* **TConnection:** add id field ([3e5b9a7](https://github.com/gravity-ui/graph/commit/3e5b9a7cf891a1a08908026d1065da59f793be7a))


### Bug Fixes

* **selection:** stop emit unselect event if select field not specified ([8642d3b](https://github.com/gravity-ui/graph/commit/8642d3b49dd5b53f496d8cca3506ad3593e2084e))
* **useBlockAnchorState:** fix no blockState when graph entities updated ([4fbdc37](https://github.com/gravity-ui/graph/commit/4fbdc37e876c6c9f08f77b684f19789a65b95982))

## 0.0.2 (2024-10-17)


### chore

* release 0.0.2 ([29a092d](https://github.com/gravity-ui/graph/commit/29a092d1f3d74759dc0cd322b4bc08c4777fc3af))


### Features

* add Playground story ([#5](https://github.com/gravity-ui/graph/issues/5)) ([fec352a](https://github.com/gravity-ui/graph/commit/fec352acb5cc91bbeeffab1075f0cf615f2b4201))
* **CI:** Add ci actions ([59cf335](https://github.com/gravity-ui/graph/commit/59cf33500148cc71ae5d95fd78f2cae595a025c6))
* **utils:** trackpad detector improvements ([bec6a31](https://github.com/gravity-ui/graph/commit/bec6a311775f10057708fd12f21a8cddc2fe825c))


### Bug Fixes

* **Camera:** fix block event propagation ([0b9ca02](https://github.com/gravity-ui/graph/commit/0b9ca02da0863a7c7e555ea34dad8b7e7fb2e0ef))
* **LayersService:** disconnect resizeObserver when the service is detached ([bcabe44](https://github.com/gravity-ui/graph/commit/bcabe442cfe640136683729711032bdbc99a6a6e))
* **Minimap:** fix crashes when block has no viewComponent ([78e3186](https://github.com/gravity-ui/graph/commit/78e31860d0d9075a2eef20abd68236241d9f1442))
