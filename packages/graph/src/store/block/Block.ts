import type { ReadonlySignal, Signal } from "@preact/signals-core";
import { batch, computed, signal } from "@preact/signals-core";
import cloneDeep from "lodash/cloneDeep";

import type { Anchor, TAnchor, TAnchorId } from "../../components/canvas/anchors";
import { Block, TBlock } from "../../components/canvas/blocks/Block";
import { ESelectionStrategy, ISelectionBucket } from "../../services/selection/types";
import { anchorEntityId, parseAnchorEntityId } from "../anchor/anchorEntityId";

import { BlockListStore } from "./BlocksList";

export type TBlockId = string | number;

export const IS_BLOCK_TYPE = "Block" as const;

const EMPTY_ANCHORS: TAnchor[] = [];
Object.freeze(EMPTY_ANCHORS);

/** @internal Bound a short scan of individual anchors, for data and for mounted children. */
export const LINEAR_ANCHOR_LIMIT = 12;

export class BlockState<T extends TBlock = TBlock> {
  public static fromTBlock(store: BlockListStore, block: TBlock): BlockState<TBlock> {
    return new BlockState(store, block, store.blockSelectionBucket);
  }

  protected $rawState: Signal<T>;

  /**
   * Current model snapshot. Publish by replacement. Nested fields (including anchor data and custom metadata)
   * are immutable inputs: pass a new object for each changed branch. A position update reuses those fields.
   */
  public get $state(): ReadonlySignal<T> {
    return this.$rawState;
  }

  /**
   * Block id
   */
  public get id() {
    return this.$state.value.id;
  }

  /**
   * Block x position
   */
  public get x() {
    return this.$state.value.x;
  }

  /**
   * Block y position
   */
  public get y() {
    return this.$state.value.y;
  }

  /**
   * Block width
   */
  public get width() {
    return this.$state.value.width;
  }

  /**
   * Block height
   */
  public get height() {
    return this.$state.value.height;
  }

  /** Selection belongs to the shared block bucket and can be queried before the view mounts. */
  public isSelected(): boolean {
    return this.blockSelectionBucket.isSelected(this.$rawState.peek().id);
  }

  /**
   * Block geometry signal
   *
   * Pay attention!! x and y are rounded to integer
   *
   * @returns {ReadonlySignal<{x: number, y: number, width: number, height: number}>} Block geometry
   */
  public readonly $geometry = computed(() => {
    const state = this.$state.value;
    return {
      x: state.x | 0,
      y: state.y | 0,
      width: state.width,
      height: state.height,
    };
  });

  /**
   * Block anchor indexes signal
   *
   * @returns {ReadonlySignal<Map<string, number>>} Block anchor indexes
   */
  private declare indexSignal?: ReadonlySignal<Map<string, number>>;
  public get $anchorIndexs(): ReadonlySignal<Map<string, number>> {
    return (this.indexSignal ??= computed(() => {
      const typeIndex = new Map<string, number>();
      return new Map(
        this.$anchors.value
          .slice()
          .sort((a, b) => (a.index || 0) - (b.index || 0))
          .map(({ id, type }) => {
            const index = typeIndex.get(type) ?? 0;
            typeIndex.set(type, index + 1);
            return [id, index];
          })
      );
    }));
  }

  /**
   * Block anchors signal
   *
   * @returns {ReadonlySignal<TAnchor[]>} Block anchors
   */
  public $anchors = computed(() => this.$rawState.value.anchors ?? EMPTY_ANCHORS);

  /**
   * The selected anchors of this block (the anchor selection bucket holds block-qualified ids, see `anchorEntityId`)
   *
   * @returns {TAnchor[]} Block selected anchors
   */
  private declare selectedAnchorsSignal?: ReadonlySignal<TAnchor[]>;
  public get $selectedAnchors(): ReadonlySignal<TAnchor[]> {
    return (this.selectedAnchorsSignal ??= computed(() => {
      for (const id of this.store.anchorSelectionBucket.$selected.value) {
        const address = parseAnchorEntityId(id);
        if (address?.blockId === this.id && this.isAttached()) {
          const selected = this.getAnchorData(address.anchorId);
          if (selected) return [selected];
        }
      }
      return [];
    }));
  }

  public readonly $viewComponent = signal<Block | undefined>(undefined);

  private declare pendingHidden?: boolean;

  /** Reactive flag that mirrors the canvas component's hidden state. */
  public readonly $hidden = signal<boolean>(false);

  constructor(
    public readonly store: BlockListStore,
    block: T,
    private readonly blockSelectionBucket: ISelectionBucket<string | number>
  ) {
    // Keep membership independent of edits to the caller's array. The block and its anchors share this list.
    this.$rawState = signal(block.anchors ? { ...block, anchors: block.anchors.slice() } : { ...block });
  }

  public onAnchorSelected(anchorId: TAnchorId, selected: boolean) {
    if (!this.isAttached()) return;
    this.store.setAnchorSelection(this.id, anchorId, selected);
  }

  /** Whether this state is still the entity registered under its ID. */
  public isAttached(): boolean {
    return this.store.getBlockState(this.id) === this;
  }

  public setSelection(selected: boolean, strategy: ESelectionStrategy = ESelectionStrategy.REPLACE) {
    if (!this.isAttached()) return;
    this.store.updateBlocksSelection([this.id], selected, strategy);
  }

  public getSelectedAnchor(): TAnchor | undefined {
    return this.$selectedAnchors.value[0];
  }

  /** Selection belongs to the qualified address even before a view exists. */
  public isAnchorSelected(id: TAnchorId): boolean {
    return (
      this.isAttached() &&
      this.getAnchorData(id) !== undefined &&
      this.store.anchorSelectionBucket.isSelected(anchorEntityId(this.id, id))
    );
  }

  private declare longList?: { items: TAnchor[]; index: Map<TAnchorId, TAnchor> };

  /** Reactive data lookup independent of the current level of detail. */
  public getAnchorData(id: TAnchorId): TAnchor | undefined {
    const items = this.$anchors.value;
    if (items.length <= LINEAR_ANCHOR_LIMIT) return items.find((anchor) => anchor.id === id);
    if (this.longList?.items !== items) this.longList = { items, index: new Map(items.map((item) => [item.id, item])) };
    return this.longList.index.get(id);
  }

  private declare selectedView?: { id: TAnchorId; view: Signal<Anchor | undefined> };

  /** @internal Only the currently selected anchor needs a reactive view for SelectionService. */
  public observeSelectedAnchor(id: TAnchor["id"]): Anchor | undefined {
    if (this.selectedView?.id !== id) {
      const view = signal(this.$viewComponent.peek()?.getAnchor(id), {
        unwatched: () => {
          if (this.selectedView?.view === view) this.selectedView = undefined;
        },
      });
      this.selectedView = { id, view };
    }
    return this.selectedView.view.value;
  }

  /** @internal A visual anchor may mount before or after selection. */
  public bindAnchorView(id: TAnchorId, view: Anchor): void {
    if (this.selectedView?.id === id) this.selectedView.view.value = view;
  }

  /** @internal Ignore cleanup from an earlier instance after a class change. */
  public unbindAnchorView(id: TAnchorId, view: Anchor): void {
    if (this.selectedView?.id === id && this.selectedView.view.peek() === view) {
      this.selectedView.view.value = undefined;
    }
  }

  public updateXY(x: number, y: number, forceUpdate = false) {
    if (!this.isAttached()) return;
    this.store.updatePosition(this.id, { x, y });
    if (forceUpdate) {
      this.$viewComponent.value?.updatePosition(x, y, true);
    }
  }

  public setViewComponent(blockComponent: Block): void {
    this.$viewComponent.value = blockComponent;
    if (this.pendingHidden !== undefined || this.$hidden.peek()) {
      blockComponent.setHiddenBlock(this.$hidden.peek());
      this.pendingHidden = undefined;
    }
  }

  /** The scene no longer presents this block. */
  public unsetViewComponent(): void {
    this.$viewComponent.value = undefined;
  }

  /**
   * Request to hide or show this block's canvas component.
   * Safe to call before the canvas component is mounted — the request is
   * deferred and applied automatically in setViewComponent().
   */
  public requestHidden(hidden: boolean): void {
    this.$hidden.value = hidden;
    const canvasBlock = this.getViewComponent();
    if (canvasBlock) {
      canvasBlock.setHiddenBlock(hidden);
    } else {
      this.pendingHidden = hidden;
    }
  }

  public getViewComponent(): Block | undefined {
    return this.$viewComponent.value;
  }

  public getConnections() {
    return this.store.getBlockConnections(this.id);
  }

  public clearAnchorsSelection() {
    this.store.anchorSelectionBucket.reset();
  }

  private publish(next: T): void {
    batch(() => {
      this.$rawState.value = next;
      const view = this.$viewComponent.peek();
      // A $viewComponent subscriber may write while the subclass constructor is still running.
      // Initial input commit already reads the latest model.
      if (view?.isMounted()) view.performRender();
    });
  }

  public setName(newName: string) {
    this.publish({ ...this.$rawState.value, name: newName });
  }

  public updateAnchors(anchors: TAnchor[]) {
    this.applyBlock({ ...this.$rawState.peek(), anchors }, true);
  }

  private syncAnchors(before: TAnchor[], after: TAnchor[]): void {
    if (this.longList) this.longList = undefined;
    const block = this.$viewComponent.peek();
    if (!block && !this.selectedView) return;
    // The usual case is an edit in place. Only a structural change needs a temporary index.
    if (before.every((anchor, index) => anchor.id === after[index]?.id)) return;
    const remaining = new Set(after.map((anchor) => anchor.id));
    for (const entry of before) {
      const { id } = entry;
      if (remaining.has(id)) continue;
      // The retiring view may still be held by a press. It must keep its old binding until reconciliation.
      block?.noteRemovedAnchor(entry);
      if (this.selectedView?.id === id) this.selectedView.view.value = undefined;
    }
  }

  /**
   * Updates block state
   *
   * @param block {Partial<TBlock>} Block to update
   * @returns void
   */
  public updateBlock(block: Partial<T>): void {
    const previous = this.$rawState.value;
    this.applyBlock(Object.assign({}, previous, block, { id: previous.id }), "anchors" in block);
  }

  /** @internal Replaces the data of a retained block when applying a complete snapshot. */
  public replaceBlock(block: T): void {
    this.applyBlock({ ...block, id: this.$rawState.value.id }, true);
  }

  private applyBlock(next: T, replaceAnchors: boolean): void {
    if (next.is !== this.$rawState.value.is) this.store.noteViewClassChange();
    if (replaceAnchors) {
      const before = this.$anchors.peek();
      if (next.anchors) next.anchors = next.anchors.slice();
      batch(() => {
        this.syncAnchors(before, next.anchors ?? EMPTY_ANCHORS);
        this.publish(next);
      });
    } else {
      this.publish(next);
    }
    this.getViewComponent()?.updateHitBox(this.$geometry.value, true);
  }

  /**
   * Converts the block state to a TBlock
   *
   * @returns {TBlock} TBlock
   */
  public asTBlock(): T {
    return cloneDeep({
      ...this.$rawState.toJSON(),
    });
  }

  /**
   * Cheap snapshot for graph events (e.g. `block-change`): one object spread, no deep clone.
   * Nested values (`anchors`, `meta`, `settings`, …) are shared with the live store — treat as read-only.
   */
  public asTBlockShallow(): Readonly<T> {
    return {
      ...this.$rawState.value,
    };
  }
}
