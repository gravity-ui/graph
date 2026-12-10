# Changelog

## 1.0.0-next.0 (2026-12-10)


### ⚠ BREAKING CHANGES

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

## Changelog
