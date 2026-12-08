import { StrictMode, Suspense, createElement, useLayoutEffect } from "react";

import { Graph, defineTag } from "@gravity-ui/graph";
import { act, render, renderHook } from "@testing-library/react";

import { useTagValue } from "../useTagValue";

it("follows a tag's value as the entity or the value changes", () => {
  const graph = new Graph({});
  const status = defineTag<string>("status");
  const useStatus = ({ id }: { id: string }) => useTagValue(graph, "block", id, status);
  const { result, rerender, unmount } = renderHook(useStatus, {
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

it("only acquires a tag signal for a reader that commits", () => {
  const graph = new Graph({});
  const status = defineTag<string>("status");
  graph.scene.tags.add(status, { block: new Map([["live", "running"]]) });
  const signalFor = jest.spyOn(graph.scene.tags, "$of");
  const pending = new Promise<never>(() => undefined);

  function Reader({ id }: { id: string }) {
    const value = useTagValue(graph, "block", id, status);
    if (id === "temporary") throw pending;
    return createElement("span", null, value);
  }

  function reader(id: string) {
    return createElement(Suspense, { fallback: "Waiting" }, createElement(Reader, { id }));
  }
  const view = render(reader("temporary"));
  expect(view.container.textContent).toBe("Waiting");

  view.rerender(reader("live"));
  expect(view.container.textContent).toBe("running");
  expect(signalFor).toHaveBeenCalledWith("block", "live");
  expect(signalFor).not.toHaveBeenCalledWith("block", "temporary");
  view.unmount();
  graph.unmount();
});

it("preserves object identity across a pre-subscription update and a different tag", () => {
  const graph = new Graph({});
  const status = defineTag<{ text: string }>("status");
  const label = defineTag<{ text: string }>("label");
  const running = { text: "Running" };
  const title = { text: "Title" };
  const peek = jest.spyOn(graph.scene.tags, "peekOf");
  graph.scene.tags.set(label, { block: new Map([["first", title]]) });

  const hook = renderHook(
    ({ tag }) => {
      const value = useTagValue(graph, "block", "first", tag);
      useLayoutEffect(() => {
        graph.scene.tags.set(status, { block: new Map([["first", running]]) });
      }, []);
      return value;
    },
    { initialProps: { tag: status } }
  );
  expect(hook.result.current).toBe(running);
  peek.mockClear();
  hook.rerender({ tag: label });
  expect(hook.result.current).toBe(title);
  act(() => graph.scene.tags.clear(status));
  expect(hook.result.current).toBe(title);
  expect(peek).not.toHaveBeenCalled();
  hook.unmount();
  graph.unmount();
});
