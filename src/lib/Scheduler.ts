import { Tree } from "./Tree";

const rAF: Function = typeof window !== "undefined" ? window.requestAnimationFrame : (fn) => global.setTimeout(fn, 16);
const cAF: Function = typeof window !== "undefined" ? window.cancelAnimationFrame : global.clearTimeout;
const getNow =
  typeof window !== "undefined" ? window.performance.now.bind(window.performance) : global.Date.now.bind(global.Date);

interface IScheduler {
  performUpdate: (time: number) => void;
}

export enum ESchedulerPriority {
  HIGHEST = 0,
  HIGH = 1,
  MEDIUM = 2,
  LOW = 3,
  LOWEST = 4,
}
export class GlobalScheduler {
  private schedulers: [IScheduler[], IScheduler[], IScheduler[], IScheduler[], IScheduler[]];
  private _cAFID: number;
  private updateDepth = 0;
  private toRemove: Array<[IScheduler, ESchedulerPriority]> = [];
  private visibilityChangeHandler: (() => void) | null = null;

  constructor() {
    this.tick = this.tick.bind(this);
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);

    this.schedulers = [[], [], [], [], []];
    this.setupVisibilityListener();
  }

  /**
   * Setup listener for page visibility changes.
   * When tab becomes visible after being hidden, force immediate update.
   * This fixes the issue where tabs opened in background don't render HTML until interaction.
   */
  private setupVisibilityListener(): void {
    if (typeof document === "undefined") {
      return; // Not in browser environment
    }

    this.visibilityChangeHandler = this.handleVisibilityChange;
    document.addEventListener("visibilitychange", this.visibilityChangeHandler);
  }

  /**
   * Handle page visibility changes.
   * When page becomes visible, perform immediate update if scheduler is running.
   */
  private handleVisibilityChange(): void {
    // Only update if page becomes visible and scheduler is running
    if (!document.hidden && this._cAFID) {
      // Perform immediate update when tab becomes visible
      this.performUpdate();
    }
  }

  /**
   * Cleanup visibility listener
   */
  private cleanupVisibilityListener(): void {
    if (this.visibilityChangeHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityChangeHandler);
      this.visibilityChangeHandler = null;
    }
  }

  public getSchedulers() {
    return this.schedulers;
  }

  public addScheduler(scheduler: IScheduler, index = ESchedulerPriority.MEDIUM) {
    this.schedulers[index].push(scheduler);
    return () => this.removeScheduler(scheduler, index);
  }

  public removeScheduler(scheduler: IScheduler, index = ESchedulerPriority.MEDIUM) {
    // Only defer while iterating. A stopped graph may never get another frame.
    if (this.updateDepth > 0) {
      this.toRemove.push([scheduler, index]);
      return;
    }
    const queue = this.schedulers[index];
    const position = queue.indexOf(scheduler);
    if (position !== -1) {
      queue.splice(position, 1);
    }
  }

  public start() {
    if (!this._cAFID) {
      this._cAFID = rAF(this.tick);
    }
  }

  public stop() {
    cAF(this._cAFID);
    this._cAFID = undefined;
  }

  /**
   * Cleanup method to be called when GlobalScheduler is no longer needed.
   * Stops the scheduler and removes event listeners.
   */
  public destroy(): void {
    this.stop();
    this.cleanupVisibilityListener();
  }

  public tick() {
    this.performUpdate();
    this._cAFID = rAF(this.tick);
  }

  public performUpdate() {
    const startTime = getNow();
    this.updateDepth++;
    try {
      for (const queue of this.schedulers) {
        for (const scheduler of queue) {
          scheduler.performUpdate(getNow() - startTime);
        }
      }
    } finally {
      this.updateDepth--;
      if (this.updateDepth === 0) {
        for (const [scheduler, index] of this.toRemove) {
          this.removeScheduler(scheduler, index);
        }
        this.toRemove.length = 0;
      }
    }
  }
}

export const globalScheduler = new GlobalScheduler();

export const scheduler = globalScheduler;
export class Scheduler {
  private unregister?: () => void;
  private sheduled: boolean;
  private root: Tree;

  constructor() {
    this.performUpdate = this.performUpdate.bind(this);

    this.sheduled = false;
  }

  public setRoot(root: Tree) {
    this.root = root;
  }

  public start() {
    this.unregister ??= globalScheduler.addScheduler(this);
  }

  public stop() {
    this.unregister?.();
    this.unregister = undefined;
  }

  public update() {
    this.root?.traverseDown(this.iterator);
  }

  public iterator(node: Tree) {
    return node.data.iterate();
  }

  public scheduleUpdate() {
    this.sheduled = true;
  }

  public performUpdate() {
    // A previous callback can stop this root during the same frame.
    if (this.unregister && this.sheduled) {
      this.sheduled = false;
      this.update();
    }
  }
}
