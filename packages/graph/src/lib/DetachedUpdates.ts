/** One detached component's place in its tree's update queue. */
export type TDetachedEntry = {
  /** Position in the queue; -1 while not queued. */
  slot: number;
  /** Owner depth for the scene. Connections read ports after these updates. */
  phase?: number;
  connection?: boolean;
  /** Frame in which the entry last applied: an entry applies at most once per frame. */
  appliedFrame: number;
  /** Applies the component's pending update. */
  apply(): void;
};

/**
 * Pending updates of the detached components of one component tree. The frame does not walk detached components: a
 * component that changes enqueues itself, and the tree applies the queue once per frame before painting, so the cost
 * follows the number of changed components. Entries keep their slot, so enqueueing and removal cost no hashing.
 */
export class DetachedUpdates {
  private readonly levels: Array<Array<TDetachedEntry | undefined>> = [[]];
  private readonly connections: Array<Array<TDetachedEntry | undefined>> = [];

  private queueFor(entry: TDetachedEntry): Array<TDetachedEntry | undefined> {
    const group = entry.connection ? this.connections : this.levels;
    return (group[entry.phase ?? 0] ??= []);
  }

  private frame = 0;

  private flushing = false;

  /** Starts a new frame: entries that applied in the previous one may apply again. */
  public beginFrame(): void {
    this.frame++;
  }

  public enqueue(entry: TDetachedEntry): void {
    if (entry.slot >= 0) return;
    const queue = this.queueFor(entry);
    entry.slot = queue.length;
    queue.push(entry);
  }

  public delete(entry: TDetachedEntry): void {
    if (entry.slot < 0) return;
    this.queueFor(entry)[entry.slot] = undefined;

    entry.slot = -1;
  }

  /**
   * Applies queued entries in order, including entries queued while it runs. An entry that already applied in this
   * frame stays queued for the next one, like a tree node that asks for an update during its own preparation. A call
   * made while it runs does nothing: the running call reaches new entries. Returns whether any entry applied.
   *
   * An entry whose update throws leaves the queue, like a tree node whose preparation threw: it applies again when it
   * asks again, so a broken update does not throw in every frame. The entries behind it stay queued in order.
   */
  public flush(): boolean {
    if (this.flushing) return false;
    this.flushing = true;
    let applied = false;
    try {
      // Lists grow during reconciliation. No sorting and no scan of clean owners.
      for (const levels of [this.levels, this.connections]) {
        for (let i = 0; i < levels.length; i++) {
          const queue = levels[i];
          if (queue?.length && this.drain(queue)) applied = true;
        }
      }
      return applied;
    } finally {
      this.flushing = false;
    }
  }

  private drain(queue: Array<TDetachedEntry | undefined>): boolean {
    let applied = false;
    let kept = 0;
    let index = 0;
    try {
      for (; index < queue.length; index++) {
        const entry = queue[index];
        if (!entry) continue;
        queue[index] = undefined;
        if (entry.appliedFrame === this.frame) {
          entry.slot = kept;
          queue[kept++] = entry;
          continue;
        }
        entry.slot = -1;

        entry.appliedFrame = this.frame;
        applied = true;
        entry.apply();
      }
    } finally {
      for (let i = index + 1; i < queue.length; i++) {
        const entry = queue[i];
        if (entry) {
          entry.slot = kept;
          queue[kept++] = entry;
        }
      }
      queue.length = kept;
    }
    return applied;
  }

  /**
   * Runs `run` with flushes suppressed: a `flush()` it causes (a reconcile of detached children outside a frame)
   * does nothing, and what it queues stays queued for the caller to apply or for the next frame. Used to apply chosen
   * entries now (`CoreComponent.applyUpdatesNow`) without applying the rest of the queue.
   */
  public isolate(run: () => void): void {
    const flushing = this.flushing;
    this.flushing = true;
    try {
      run();
    } finally {
      this.flushing = flushing;
    }
  }

  /** Drops every queued entry, for example when the tree's root unmounts. */
  public clear(): void {
    for (const queue of [...this.levels, ...this.connections]) {
      if (!queue) continue;
      for (const entry of queue) if (entry) entry.slot = -1;
      queue.length = 0;
    }
  }
}
