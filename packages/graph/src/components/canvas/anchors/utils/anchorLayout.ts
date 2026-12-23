import type { Graph } from "../../../../graph";
import { LEVEL_BIT, unionLevelMasks } from "../../../../lib/scene/levels";
import { Anchor } from "../index";
import type { TAnchorClass } from "../index";

export type TAnchorLook = {
  readonly levels: number;
  readonly reach: number;
  readonly hasCustomClass: boolean;
};

export type TResolvedAnchorClasses = TAnchorLook & { readonly list: readonly TAnchorClass[] };

export const STOCK_ANCHORS: TAnchorLook = {
  levels: LEVEL_BIT.schematic + LEVEL_BIT.detailed,
  // Anchor and Block can import each other through the component tree.
  get reach() {
    return Anchor.LOOK_EXTENT;
  },
  hasCustomClass: false,
};

// Keep only the most recent homogeneous layout per class. A wide graph
// usually repeats a handful of shapes. Mixed lists remain per owner.
const homogeneous = new WeakMap<TAnchorClass, TResolvedAnchorClasses>();
class Layout implements TResolvedAnchorClasses {
  constructor(
    public readonly list: readonly TAnchorClass[],
    public readonly levels: number,
    public readonly hasCustomClass: boolean
  ) {}
  public get reach(): number {
    let reach = 0;
    for (const klass of this.list) reach = Math.max(reach, klass.LOOK_EXTENT);
    return reach;
  }
}
class UniformLayout extends Layout {
  public override get reach(): number {
    return this.list[0].LOOK_EXTENT;
  }
}
export function describeAnchorClasses(list: readonly TAnchorClass[]): TResolvedAnchorClasses {
  const first = list[0];
  if (first && list.every((klass) => klass === first)) {
    const levels = Anchor.creationLevelsOf(first);
    const cached = homogeneous.get(first);
    if (cached && cached.levels === levels && cached.list.length === list.length) return cached;
    const next = new UniformLayout(Object.freeze(list), levels, first !== Anchor);
    homogeneous.set(first, next);
    return next;
  }
  let levels = 0;
  let custom = false;
  for (const klass of list) {
    levels = unionLevelMasks(levels, Anchor.creationLevelsOf(klass));
    custom ||= klass !== Anchor;
  }
  return new Layout(list, levels, custom);
}

type TAnchorLimits = { overflow: number; reach: number; levels: number };
const graphLimits = new WeakMap<Graph, TAnchorLimits>();

/** Blocks widen the camera search as their anchors change. The block list resets it when a block leaves. */
export function anchorLimitsOf(graph: Graph): TAnchorLimits {
  let limits = graphLimits.get(graph);
  if (!limits) {
    limits = { overflow: 0, reach: STOCK_ANCHORS.reach, levels: STOCK_ANCHORS.levels };
    graphLimits.set(graph, limits);
  }
  return limits;
}
