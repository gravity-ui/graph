import { computed, effect, signal, untracked } from "@preact/signals-core";

import type { Graph } from "../../graph";
import { reportListenerError } from "../../utils/eventListener";

import type { SceneClock } from "./SceneClock";
import type { TSceneAnimation, TSceneAnimationOptions } from "./types";

/** Share playback boundaries with GPU effects, which already read the scene clock in the shader. */
export function followSceneAnimation(
  graph: Graph,
  clock: SceneClock,
  animation: TSceneAnimation,
  { bounds, minScale }: TSceneAnimationOptions = {}
): () => void {
  const view = graph.layers.$root?.ownerDocument.defaultView ?? globalThis.window;
  const motion = view?.matchMedia?.("(prefers-reduced-motion: reduce)");
  const reduced = signal(Boolean(motion?.matches));
  const motionChanged = (): void => {
    reduced.value = Boolean(motion?.matches);
  };
  const playback = computed(() => {
    if (bounds || minScale !== undefined) {
      const { scale } = graph.$camera.value;
      if (minScale !== undefined && scale < minScale) return "below-min-scale";
      if (bounds && !graph.cameraService.isRectVisible(bounds.x, bounds.y, bounds.width, bounds.height)) {
        return "paused";
      }
    }
    return clock.paused || reduced.value ? "paused" : "playing";
  });

  const stop = effect(() => {
    const state = playback.value;
    if (typeof animation !== "function") {
      try {
        untracked(() => animation.onPlaybackChange(state));
      } catch (error) {
        reportListenerError(error);
      }
    } else if (state === "playing") {
      let last = clock.now();
      return graph.scene.onFrameEnd(() => {
        const now = clock.now();
        const delta = now - last;
        last = now;
        animation(delta);
      });
    }
    return undefined;
  });
  motion?.addEventListener("change", motionChanged);
  return () => {
    motion?.removeEventListener("change", motionChanged);
    stop();
  };
}
