import type { Graph } from "../../../../graph";
import type { ComponentConstructor, ComponentDescriptor } from "../../../../lib/scene/descriptors";
import { ConnectionViews } from "../BlockConnections";

export function mountLine<C extends ComponentConstructor>(
  graph: Graph,
  descriptor: ComponentDescriptor<C>
): InstanceType<C> {
  const surface = new ConnectionViews(graph.getGraphLayer().context);
  const view = graph.scene.runtime.mount(descriptor, surface.context);
  view.onUnmounted(() => surface.dispose());
  graph.scene.runtime.applyNow(view, 1);
  return view;
}
