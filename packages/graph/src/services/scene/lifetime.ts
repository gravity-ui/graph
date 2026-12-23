import type { ScenePlacement } from "../../lib/ScenePlacement";
import type { Component } from "../../lib/scene/Component";
import {
  attachModel,
  clearHover,
  closeResources,
  disposed,
  notifyUnmount,
  releaseDrawing,
  releaseModel,
  rollbackMount,
  start,
  tagsChanged,
  unmountHook,
} from "../../lib/scene/lifecycle";
import { getEntityAddress } from "../tags/entity";

/** Only components declaring tag-dependent geometry pay for a tag subscription. */
function watchGeometry(view: Component, slot: ScenePlacement): void {
  const watched = (view.constructor as typeof Component).geometryTags;
  if (!watched?.length) return;
  const address = getEntityAddress(view);
  if (!address) return;
  const tags = slot.runtime.scene.tags.$of(address.type, address.id);
  let last = tags.peek();
  slot.register(
    tags.subscribe((next) => {
      if (watched.some((tag) => last.has(tag) !== next.has(tag) || !Object.is(last.get(tag), next.get(tag))))
        view[tagsChanged]();
      last = next;
    })
  );
}

/** Attachment precedes the public hook. A failed hook is retriable without attaching its model again. */
export function connect(view: Component, slot: ScenePlacement): void {
  if (slot.began) return;
  if (slot.began === undefined) {
    view[attachModel]?.();
    if (slot.unmounted) return;
    watchGeometry(view, slot);
    slot.began = false;
  }
  const offset = slot.cleanup?.length ?? 0;
  try {
    const release = view[start]();
    if (typeof release === "function") slot.register(release);
    if (slot.rollbackListeners) slot.rollbackListeners = undefined;
    if (!slot.unmounted) slot.began = true;
  } catch (error) {
    const undo = slot.rollbackListeners;
    slot.rollbackListeners = undefined;
    if (!slot.unmounted) {
      const failed: unknown[] = [];
      const attempt = (stop: () => void) => {
        try {
          stop();
        } catch (cause) {
          failed.push(cause);
        }
      };
      for (const stop of undo ?? []) attempt(stop);
      attempt(() => view[rollbackMount]?.());
      for (const stop of slot.cleanup?.splice(offset) ?? []) attempt(stop);
      for (const cause of failed) console.error("Component mount rollback failed", cause);
    }
    throw error;
  }
}

/** User code cannot skip mandatory release or keep a sibling mounted by throwing. */
export function disconnect(view: Component, slot: ScenePlacement): void {
  let failure: unknown[] | undefined;
  function attempt(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      (failure ??= []).push(e);
    }
  }
  attempt(() => view[unmountHook]());
  if (slot.cleanup) for (const stop of slot.cleanup) attempt(stop);
  slot.cleanup = undefined;
  slot.rollbackListeners = undefined;
  if (view[releaseModel]) attempt(() => view[releaseModel]?.());
  if (view[closeResources]) attempt(() => view[closeResources]?.());
  if (slot.began) attempt(() => view[clearHover]());
  attempt(() => slot.runtime.scene.forgetComponent?.(view));
  attempt(() => view.destroyHitBox());
  attempt(() => view[releaseDrawing]());
  if (slot.began) attempt(() => view[notifyUnmount]());
  view[disposed]();
  if (failure) throw failure[0];
}
