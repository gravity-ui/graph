import { Anchor, CanvasBlock } from "@gravity-ui/graph";
import type { PortState, TAnchor } from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";
import type { IPortConnectionMeta } from "@gravity-ui/graph-connection-editing";

/** The block owns the port before its anchor becomes visible. */
function getBlock(port: PortState) {
  const owner = port.owner;
  if (owner instanceof Anchor) return owner.getBlockState();
  return owner instanceof CanvasBlock ? owner.connectedState : undefined;
}

function direction(port: PortState) {
  if (port.owner instanceof Anchor) return port.owner.model.type;
  const meta = port.meta;
  return meta && typeof meta === "object" && "direction" in meta ? meta.direction : undefined;
}

function dataType(port: PortState) {
  const meta = port.meta;
  return meta && typeof meta === "object" && "dataType" in meta ? meta.dataType : undefined;
}

const snapMeta: IPortConnectionMeta = {
  snappable: true,
  snapCondition({ sourcePort, targetPort }) {
    const source = getBlock(sourcePort);
    if (source && source === getBlock(targetPort)) return false;
    const from = direction(sourcePort);
    const to = direction(targetPort);
    if (from && to && from === to) return false;
    const output = dataType(sourcePort);
    const input = dataType(targetPort);
    return !output || !input || output === input;
  },
};

/** Configure both ends on first layout and when the owner's anchor list changes. */
export class PortBasedBlock extends CanvasBlock {
  private configured?: readonly TAnchor[];
  protected readonly dataType?: string;

  protected override layout(): void {
    if (this.configured === this.model.anchors) return;
    this.configured = this.model.anchors;
    for (const anchor of this.configured ?? []) {
      this.requireAnchorPort(anchor.id).updatePort({
        meta: { [ConnectionEditingLayer.PortMetaKey]: snapMeta, direction: anchor.type, dataType: this.dataType },
      });
    }
  }
}

export class ConditionalPortBlock extends PortBasedBlock {
  protected override readonly dataType = "number";
}
