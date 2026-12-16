import type { Graph } from "../../../../graph";
import { selectedTag } from "../../../../services/tags/builtinTags";
import { Block } from "../../blocks/Block";
import { FAR, NEAR, anchored, frames, startAnchoredGraph } from "../../blocks/test/utils/anchoredGraph";
import { Anchor } from "../index";
import type { TAnchorClass } from "../index";

class CustomAnchor extends Anchor {}
class CustomBlock extends Block {
  protected override getAnchorClass(): TAnchorClass {
    return CustomAnchor;
  }
}

describe("anchor selection via the scene tag", () => {
  let graph: Graph;
  const state = (id = "a") => {
    const model = graph.rootStore.blocksList.getBlockState(id)?.getAnchorById("out");
    if (!model) throw new Error("Missing output anchor");
    return model;
  };
  const view = (id = "a") => {
    const component = state(id).getViewComponent();
    if (!component) throw new Error("Missing output anchor view");
    return component;
  };
  const check = (id: string, selected: boolean) => {
    const model = state(id);
    const element = graph.scene.store.get(view(id).getSceneElementId());
    if (!element) throw new Error("Missing output anchor element");
    const style = graph.scene.store.getStyles()[element.styleId];
    expect(model.$selected.peek()).toBe(selected);
    expect(graph.scene.tags.peekOf("anchor", model.entityId).has(selectedTag)).toBe(selected);
    expect(style.parts?.border?.visible ?? style.base?.border?.visible).toBe(selected);
  };
  afterEach(() => {
    graph.unmount();
    jest.restoreAllMocks();
  });

  it("uses the current tag when mounting, without storing or subscribing to selection", () => {
    graph = startAnchoredGraph([anchored("a", 100), anchored("b", 600)], FAR);
    const sub = jest.spyOn(state().$selected, "subscribe");
    expect(state().getViewComponent()).toBeUndefined();
    graph.api.setAnchorSelection("a", "out", true);
    graph.cameraService.set({ scale: NEAR });
    frames();
    expect(view().state).not.toHaveProperty("selected");
    expect(sub).not.toHaveBeenCalled();
    check("a", true);
    check("b", false);
    const prepare = jest.spyOn(view(), "prepareUpdate");
    graph.api.setAnchorSelection("b", "out", true);
    frames();
    check("a", false);
    check("b", true);
    expect(prepare).not.toHaveBeenCalled();
    view("b").toggleSelected();
    frames();
    check("b", false);
  });

  it("uses the live model when two toggles occur before a frame", () => {
    graph = startAnchoredGraph([anchored("a", 100)], NEAR);
    view().toggleSelected();
    expect(state().$selected.peek()).toBe(true);
    view().toggleSelected();
    expect(state().$selected.peek()).toBe(false);
    frames();
    check("a", false);
  });

  it("keeps the selection field and subscription on custom anchors after a rebind", () => {
    graph = startAnchoredGraph([anchored("a", 100, 100, "custom")], NEAR, { blockComponents: { custom: CustomBlock } });
    const kept = view();
    expect(kept).toBeInstanceOf(CustomAnchor);
    expect(kept.state.selected).toBe(false);
    state().setSelection(true);
    frames();
    expect(kept.state.selected).toBe(true);
    const before = state();
    const block = before.block;
    const anchors = block.$anchors.peek()?.slice();
    if (!anchors) throw new Error("Missing anchors");
    block.updateAnchors([]);
    block.updateAnchors(anchors);
    frames();
    expect(view() === kept).toBe(true);
    expect(state() === before).toBe(false);
    state().setSelection(false);
    frames();
    expect(kept.state.selected).toBe(false);
    state().setSelection(true);
    frames();
    expect(kept.state.selected).toBe(true);
  });
});
