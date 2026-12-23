import type { Graph } from "../../../../graph";
import { prepare } from "../../../../lib/scene/lifecycle";
import { selectedTag } from "../../../../services/tags/builtinTags";
import { anchorEntityId } from "../../../../store/anchor/anchorEntityId";
import { Block } from "../../blocks/Block";
import { FAR, NEAR, anchored, frames, startAnchoredGraph } from "../../blocks/test/utils/anchoredGraph";
import { Anchor } from "../index";
import type { TAnchorClass } from "../index";

class CustomAnchor extends Anchor {
  public static override readonly geometryTags = [selectedTag];
  public seen: boolean[] = [];
  protected override onPrepared() {
    this.seen.push(this.tags.has(selectedTag));
  }
}
class CustomBlock extends Block {
  protected override getAnchorClass(): TAnchorClass {
    return CustomAnchor;
  }
}

describe("anchor selection via the scene tag", () => {
  let graph: Graph;
  const state = (id = "a") => {
    const model = graph.rootStore.blocksList.getBlockState(id);
    if (!model) throw new Error("Missing output anchor");
    return model;
  };
  const view = (id = "a") => {
    const component = state(id).getViewComponent()?.getAnchor("out");
    if (!component) throw new Error("Missing output anchor view");
    return component;
  };
  const check = (id: string, selected: boolean) => {
    const model = state(id);
    const element = graph.scene.store.get(view(id).getSceneElementId());
    if (!element) throw new Error("Missing output anchor element");
    const style = graph.scene.store.getStyles()[element.styleId];
    expect(model.isAnchorSelected("out")).toBe(selected);
    expect(graph.scene.tags.peekOf("anchor", anchorEntityId(id, "out")).has(selectedTag)).toBe(selected);
    expect(style.parts?.border?.visible ?? style.base?.border?.visible).toBe(selected);
  };
  afterEach(() => {
    graph.unmount();
    jest.restoreAllMocks();
  });

  it("uses the current tag when mounting, without storing or subscribing to selection", () => {
    graph = startAnchoredGraph([anchored("a", 100), anchored("b", 600)], FAR);
    expect(state().getViewComponent()?.getAnchor("out")).toBeUndefined();
    graph.api.setAnchorSelection("a", "out", true);
    graph.cameraService.set({ scale: NEAR });
    frames();
    expect(view().state).not.toHaveProperty("selected");
    check("a", true);
    check("b", false);
    const prepared = jest.spyOn(view(), prepare);
    graph.api.setAnchorSelection("b", "out", true);
    frames();
    check("a", false);
    check("b", true);
    expect(prepared).not.toHaveBeenCalled();
    view("b").toggleSelected();
    frames();
    check("b", false);
  });

  it("uses the live model when two toggles occur before a frame", () => {
    graph = startAnchoredGraph([anchored("a", 100)], NEAR);
    view().toggleSelected();
    expect(state().isAnchorSelected("out")).toBe(true);
    view().toggleSelected();
    expect(state().isAnchorSelected("out")).toBe(false);
    frames();
    check("a", false);
  });

  it("observes selection through geometryTags after removing and recreating a custom anchor", () => {
    graph = startAnchoredGraph([anchored("a", 100, 100, "custom")], NEAR, { blockComponents: { custom: CustomBlock } });
    const first = view();
    if (!(first instanceof CustomAnchor)) throw new Error("Missing custom anchor");
    expect(first.state).not.toHaveProperty("selected");
    state().onAnchorSelected("out", true);
    frames();
    expect(first.seen.at(-1)).toBe(true);
    const block = state();
    const anchors = block.$anchors.peek()?.slice();
    if (!anchors) throw new Error("Missing anchors");
    block.updateAnchors([]);
    block.updateAnchors(anchors);
    frames();
    const current = view();
    if (!(current instanceof CustomAnchor)) throw new Error("Missing replacement");
    expect(current).not.toBe(first);
    const before = first.seen.length;
    state().onAnchorSelected("out", false);
    frames();
    expect(current.seen.at(-1)).toBe(false);
    state().onAnchorSelected("out", true);
    frames();
    expect(current.seen.at(-1)).toBe(true);
    expect(first.seen).toHaveLength(before);
  });
});
