:robot: I have created a release *beep* *boop*
---


<details><summary>2.0.0-next.0</summary>

## [2.0.0-next.0](https://github.com/gravity-ui/graph/compare/v1.11.3...v2.0.0-next.0) (2026-12-15)


###   BREAKING CHANGES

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
</details>

<details><summary>graph-connection-editing: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** Configure pointer, click, touch, hover and drag arbitration through settings.input. Keep canDrag at the graph settings level.
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))
* **connection-editing:** extract ConnectionEditingLayer into @gravity-ui/graph-connection-editing ([#410](https://github.com/gravity-ui/graph/issues/410))

### Features

* **connection-editing:** extract ConnectionEditingLayer into @gravity-ui/graph-connection-editing ([#410](https://github.com/gravity-ui/graph/issues/410)) ([b6e8773](https://github.com/gravity-ui/graph/commit/b6e87739e9b8b15600a214119bbaeee796b36b9e))
* **graph:** group pointer settings and resolve competing drag claims ([#471](https://github.com/gravity-ui/graph/issues/471)) ([3e499ad](https://github.com/gravity-ui/graph/commit/3e499adb267b1287b44f82a9c4c1af3313ba2ced))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))


### Bug Fixes

* **graph:** preserve scene drags across HTML changes and guard anchor gestures ([#491](https://github.com/gravity-ui/graph/issues/491)) ([7710970](https://github.com/gravity-ui/graph/commit/7710970782391535e126fe1784cc98c35ca0785f))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-css-variables: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))
* **graph-css-variables:** extract CSSVariablesLayer into @gravity-ui/graph-css-variables ([#403](https://github.com/gravity-ui/graph/issues/403))

### Features

* **graph-css-variables:** extract CSSVariablesLayer into @gravity-ui/graph-css-variables ([#403](https://github.com/gravity-ui/graph/issues/403)) ([fd5bbaa](https://github.com/gravity-ui/graph/commit/fd5bbaa2dff99d82ecd3f7369dffe97e461b8f83))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))


### Bug Fixes

* **graph:** make the graph root a containing block for layers ([#414](https://github.com/gravity-ui/graph/issues/414)) ([#425](https://github.com/gravity-ui/graph/issues/425)) ([e5f38c7](https://github.com/gravity-ui/graph/commit/e5f38c70e608711865fad94d94f34a723a9ab7d3))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-devtools: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))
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
* **graph-devtools:** @gravity-ui/graph derives LayerPublicProps and Layers.createLayer input from the concrete constructor parameter instead of the Layer runtime-props generic. Preserve typeof LayerClass when declaring layer configuration. @gravity-ui/graph-react uses LayerReactiveProps for useLayer and GraphLayer, requiring declarative input to be accepted by both the constructor and setProps; custom constructor normalization must also be supported by the setter.

### Features

* extract DevTools into graph-devtools package ([b6d97d8](https://github.com/gravity-ui/graph/commit/b6d97d8df6f77be16fc9c5d199597c3d509345ac))
* extract Playwright page objects into @gravity-ui/graph-playwright ([#406](https://github.com/gravity-ui/graph/issues/406)) ([21431ae](https://github.com/gravity-ui/graph/commit/21431ae6f57ea41de5d30617b84289e4dd9083ae))
* **graph:** cull canvas components by the viewport in the layer tree ([#432](https://github.com/gravity-ui/graph/issues/432)) ([7b209ee](https://github.com/gravity-ui/graph/commit/7b209eecb7a112d7bff6426eee7709811839fb6f))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))


### Bug Fixes

* **graph-devtools:** normalize visual props and enable strict ([#383](https://github.com/gravity-ui/graph/issues/383)) ([a6adb7b](https://github.com/gravity-ui/graph/commit/a6adb7b72d516ac06c3100f91b765fa435985846))
* **graph:** make the graph root a containing block for layers ([#414](https://github.com/gravity-ui/graph/issues/414)) ([#425](https://github.com/gravity-ui/graph/issues/425)) ([e5f38c7](https://github.com/gravity-ui/graph/commit/e5f38c70e608711865fad94d94f34a723a9ab7d3))
* **graph:** release root schedulers and destroy layers removed by useLayer ([#394](https://github.com/gravity-ui/graph/issues/394)) ([ac83ca7](https://github.com/gravity-ui/graph/commit/ac83ca73f336505ec3c26e550d497d265210572f))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-duplicate-block: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** Configure pointer, click, touch, hover and drag arbitration through settings.input. Keep canDrag at the graph settings level.
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))
* **graph:** CanvasBlock uses scene primitives and style rules. See packages/graph/docs/migration-guides/v1-to-v2.md for the v2 migration.

### Features

* extract NewBlockLayer into @gravity-ui/graph-duplicate-block as DuplicateBlockLayer ([#408](https://github.com/gravity-ui/graph/issues/408)) ([54e031a](https://github.com/gravity-ui/graph/commit/54e031a8474753722170bb79ebc7fe3f835ef545))
* **graph:** group pointer settings and resolve competing drag claims ([#471](https://github.com/gravity-ui/graph/issues/471)) ([3e499ad](https://github.com/gravity-ui/graph/commit/3e499adb267b1287b44f82a9c4c1af3313ba2ced))
* **graph:** render blocks, anchors and connections in one scene ([#454](https://github.com/gravity-ui/graph/issues/454)) ([4c0a69e](https://github.com/gravity-ui/graph/commit/4c0a69e36d77f589bec1c99c8b3cccda2669e212))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))


### Bug Fixes

* **graph:** let layers prevent the graph mousedown before the camera pans ([#405](https://github.com/gravity-ui/graph/issues/405)) ([#424](https://github.com/gravity-ui/graph/issues/424)) ([6dc0124](https://github.com/gravity-ui/graph/commit/6dc012493cbfb7332be033369265b97b0d0c8fb2))
* **graph:** make the graph root a containing block for layers ([#414](https://github.com/gravity-ui/graph/issues/414)) ([#425](https://github.com/gravity-ui/graph/issues/425)) ([e5f38c7](https://github.com/gravity-ui/graph/commit/e5f38c70e608711865fad94d94f34a723a9ab7d3))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-elk: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** CanvasBlock uses scene primitives and style rules. See packages/graph/docs/migration-guides/v1-to-v2.md for the v2 migration.
* **graph-elk:** extract ELK layout into @gravity-ui/graph-elk ([#411](https://github.com/gravity-ui/graph/issues/411))

### Features

* **graph-elk:** extract ELK layout into @gravity-ui/graph-elk ([#411](https://github.com/gravity-ui/graph/issues/411)) ([6611947](https://github.com/gravity-ui/graph/commit/66119471ae1b38767f2818ff832d3dbafe7a0529))
* **graph:** render blocks, anchors and connections in one scene ([#454](https://github.com/gravity-ui/graph/issues/454)) ([4c0a69e](https://github.com/gravity-ui/graph/commit/4c0a69e36d77f589bec1c99c8b3cccda2669e212))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-layered: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** CanvasBlock uses scene primitives and style rules. See packages/graph/docs/migration-guides/v1-to-v2.md for the v2 migration.
* **graph-layered:** extract layered layout into @gravity-ui/graph-layered ([#407](https://github.com/gravity-ui/graph/issues/407))

### Features

* **graph-layered:** extract layered layout into @gravity-ui/graph-layered ([#407](https://github.com/gravity-ui/graph/issues/407)) ([a8f30b8](https://github.com/gravity-ui/graph/commit/a8f30b82387bc561e041d7f5b6e5db208adb634e))
* **graph:** render blocks, anchors and connections in one scene ([#454](https://github.com/gravity-ui/graph/issues/454)) ([4c0a69e](https://github.com/gravity-ui/graph/commit/4c0a69e36d77f589bec1c99c8b3cccda2669e212))


### Bug Fixes

* **graph-layered:** align differently sized blocks by center ([#420](https://github.com/gravity-ui/graph/issues/420)) ([6c834f3](https://github.com/gravity-ui/graph/commit/6c834f373ee4ba8bc9204b1a691e8d10d84e8d06))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-minimap: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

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

### Features

* extract minimap into graph-minimap package ([#344](https://github.com/gravity-ui/graph/issues/344)) ([f472728](https://github.com/gravity-ui/graph/commit/f47272842f52fd8235bb7558add91fecc39856d0))
* extract Playwright page objects into @gravity-ui/graph-playwright ([#406](https://github.com/gravity-ui/graph/issues/406)) ([21431ae](https://github.com/gravity-ui/graph/commit/21431ae6f57ea41de5d30617b84289e4dd9083ae))
* **graph:** cull canvas components by the viewport in the layer tree ([#432](https://github.com/gravity-ui/graph/issues/432)) ([7b209ee](https://github.com/gravity-ui/graph/commit/7b209eecb7a112d7bff6426eee7709811839fb6f))
* **graph:** group pointer settings and resolve competing drag claims ([#471](https://github.com/gravity-ui/graph/issues/471)) ([3e499ad](https://github.com/gravity-ui/graph/commit/3e499adb267b1287b44f82a9c4c1af3313ba2ced))
* **graph:** render blocks, anchors and connections in one scene ([#454](https://github.com/gravity-ui/graph/issues/454)) ([4c0a69e](https://github.com/gravity-ui/graph/commit/4c0a69e36d77f589bec1c99c8b3cccda2669e212))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))


### Bug Fixes

* **graph:** detach scene query snapshots ([#460](https://github.com/gravity-ui/graph/issues/460)) ([609d503](https://github.com/gravity-ui/graph/commit/609d5038bcf1278090200c37ec8a9850b175d4d2))
* **minimap:** isolate positioning and enable strict types ([#382](https://github.com/gravity-ui/graph/issues/382)) ([9319479](https://github.com/gravity-ui/graph/commit/9319479a09397d09a9c402059319b6bbed8a5480))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-playwright: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))

### Features

* extract Playwright page objects into @gravity-ui/graph-playwright ([#406](https://github.com/gravity-ui/graph/issues/406)) ([21431ae](https://github.com/gravity-ui/graph/commit/21431ae6f57ea41de5d30617b84289e4dd9083ae))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))


### Bug Fixes

* **graph:** make the graph root a containing block for layers ([#414](https://github.com/gravity-ui/graph/issues/414)) ([#425](https://github.com/gravity-ui/graph/issues/425)) ([e5f38c7](https://github.com/gravity-ui/graph/commit/e5f38c70e608711865fad94d94f34a723a9ab7d3))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

<details><summary>graph-react: 1.0.0-next.0</summary>

## 1.0.0-next.0 (2026-12-15)


###   BREAKING CHANGES

* **graph:** Configure pointer, click, touch, hover and drag arbitration through settings.input. Keep canDrag at the graph settings level.
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462))
* **graph:** CanvasBlock uses scene primitives and style rules. See packages/graph/docs/migration-guides/v1-to-v2.md for the v2 migration.
* **graph-elk:** extract ELK layout into @gravity-ui/graph-elk ([#411](https://github.com/gravity-ui/graph/issues/411))
* **graph-layered:** extract layered layout into @gravity-ui/graph-layered ([#407](https://github.com/gravity-ui/graph/issues/407))
* **graph:** let the graph drive its layers and keep graphs collectable ([#395](https://github.com/gravity-ui/graph/issues/395))
* **graph-devtools:** @gravity-ui/graph derives LayerPublicProps and Layers.createLayer input from the concrete constructor parameter instead of the Layer runtime-props generic. Preserve typeof LayerClass when declaring layer configuration. @gravity-ui/graph-react uses LayerReactiveProps for useLayer and GraphLayer, requiring declarative input to be accepted by both the constructor and setProps; custom constructor normalization must also be supported by the setter.

### Features

* extract Playwright page objects into @gravity-ui/graph-playwright ([#406](https://github.com/gravity-ui/graph/issues/406)) ([21431ae](https://github.com/gravity-ui/graph/commit/21431ae6f57ea41de5d30617b84289e4dd9083ae))
* extract React integration into graph-react ([#343](https://github.com/gravity-ui/graph/issues/343)) ([7ed145e](https://github.com/gravity-ui/graph/commit/7ed145ee8ed356a1b01f9d03839bf3543b3bc9cf))
* **graph-elk:** extract ELK layout into @gravity-ui/graph-elk ([#411](https://github.com/gravity-ui/graph/issues/411)) ([6611947](https://github.com/gravity-ui/graph/commit/66119471ae1b38767f2818ff832d3dbafe7a0529))
* **graph-layered:** extract layered layout into @gravity-ui/graph-layered ([#407](https://github.com/gravity-ui/graph/issues/407)) ([a8f30b8](https://github.com/gravity-ui/graph/commit/a8f30b82387bc561e041d7f5b6e5db208adb634e))
* **graph-react:** export the useTagValue hook ([#482](https://github.com/gravity-ui/graph/issues/482)) ([b944b0f](https://github.com/gravity-ui/graph/commit/b944b0f006631e4a9dc1894ba2d16245dffd21c3))
* **graph-react:** expose the block wrapper border width ([#481](https://github.com/gravity-ui/graph/issues/481)) ([b240536](https://github.com/gravity-ui/graph/commit/b240536e1b2cfc426dd1145ce9e0229b478e50c0))
* **graph-react:** preserve mounted block DOM order during pan ([#518](https://github.com/gravity-ui/graph/issues/518)) ([d1a9a82](https://github.com/gravity-ui/graph/commit/d1a9a82d654fce5b4a594a3c87788adc67962d9f))
* **graph:** group pointer settings and resolve competing drag claims ([#471](https://github.com/gravity-ui/graph/issues/471)) ([3e499ad](https://github.com/gravity-ui/graph/commit/3e499adb267b1287b44f82a9c4c1af3313ba2ced))
* **graph:** normalize configuration and add explicit resets ([#370](https://github.com/gravity-ui/graph/issues/370)) ([f9b9f22](https://github.com/gravity-ui/graph/commit/f9b9f222642882fe62cf10af6a618e354cd994a5))
* **graph:** render blocks, anchors and connections in one scene ([#454](https://github.com/gravity-ui/graph/issues/454)) ([4c0a69e](https://github.com/gravity-ui/graph/commit/4c0a69e36d77f589bec1c99c8b3cccda2669e212))
* **graph:** unify graph input on native Pointer Events ([#462](https://github.com/gravity-ui/graph/issues/462)) ([6cc58f7](https://github.com/gravity-ui/graph/commit/6cc58f76da8a3325ba97e2a39856bd4dcedbc4ae))
* preserve component construction contracts ([#380](https://github.com/gravity-ui/graph/issues/380)) ([3ffdaa0](https://github.com/gravity-ui/graph/commit/3ffdaa018a8aaac43f9609b0e97a4f809eff419b))


### Bug Fixes

* **graph-devtools:** normalize visual props and enable strict ([#383](https://github.com/gravity-ui/graph/issues/383)) ([a6adb7b](https://github.com/gravity-ui/graph/commit/a6adb7b72d516ac06c3100f91b765fa435985846))
* **graph:** let the graph drive its layers and keep graphs collectable ([#395](https://github.com/gravity-ui/graph/issues/395)) ([15e7e6f](https://github.com/gravity-ui/graph/commit/15e7e6f308daaf5ff9d7704fe386ba84547837d5))
* **graph:** preserve nullable lookup contracts ([#371](https://github.com/gravity-ui/graph/issues/371)) ([3c7469d](https://github.com/gravity-ui/graph/commit/3c7469d36e1475e487ee3cd1c653798132311bb0))
* **graph:** preserve typed event payloads and listener cleanup ([#378](https://github.com/gravity-ui/graph/issues/378)) ([a50a06c](https://github.com/gravity-ui/graph/commit/a50a06cd54644a1f3c9c816924a5f465f13eda2a))
* **graph:** release root schedulers and destroy layers removed by useLayer ([#394](https://github.com/gravity-ui/graph/issues/394)) ([ac83ca7](https://github.com/gravity-ui/graph/commit/ac83ca73f336505ec3c26e550d497d265210572f))
* make Scheduler strict-safe and guard TypeScript debt ([#368](https://github.com/gravity-ui/graph/issues/368)) ([078d936](https://github.com/gravity-ui/graph/commit/078d936e8022ba375fec6b9722a77779bc6ed162))
* **react:** keep owned useGraph graph alive in StrictMode ([#390](https://github.com/gravity-ui/graph/issues/390)) ([5430c3d](https://github.com/gravity-ui/graph/commit/5430c3d3e620f4832b4d5c5a83b85ac0bacfe7a8))
* **react:** preserve readiness and enable strict contracts ([#384](https://github.com/gravity-ui/graph/issues/384)) ([a38cbbb](https://github.com/gravity-ui/graph/commit/a38cbbb29b482af00eb9bf99f14009212a098ce2))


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


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * @gravity-ui/graph bumped to 2.0.0-next.0
</details>

---
This PR was generated with [Release Please](https://github.com/googleapis/release-please). See [documentation](https://github.com/googleapis/release-please#release-please).