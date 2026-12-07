import { StrictMode } from "react";

import { Graph, defineTag } from "@gravity-ui/graph";
import { act, renderHook } from "@testing-library/react";

import { useTagValue } from "../useTagValue";

it("follows a tag's value as the entity or the value changes", () => {
  const graph = new Graph({});
  const status = defineTag<string>("status");
  const { result, rerender, unmount } = renderHook(({ id }) => useTagValue(graph, "block", id, status), {
    initialProps: { id: "first" },
    wrapper: StrictMode,
  });

  expect(result.current).toBeUndefined();
  act(() => graph.scene.tags.add(status, { block: new Map([["first", "running"]]) }));
  expect(result.current).toBe("running");
  act(() => graph.scene.tags.add(status, { block: new Map([["first", "done"]]) }));
  expect(result.current).toBe("done");

  rerender({ id: "second" });
  expect(result.current).toBeUndefined();
  act(() => graph.scene.tags.add(status, { block: new Map([["second", "queued"]]) }));
  expect(result.current).toBe("queued");
  act(() => graph.scene.tags.clear(status));
  expect(result.current).toBeUndefined();
  unmount();
  graph.unmount();
});
