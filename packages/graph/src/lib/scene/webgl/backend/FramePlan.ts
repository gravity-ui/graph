type TFrameOp =
  | "connections"
  | "scene"
  | "multisampleScene"
  | "resolve"
  | "submit"
  | "end"
  | "composite"
  | "alpha"
  | "cover"
  | "uncover"
  | "opaqueDepth"
  | "unionDepth"
  | "endDepth"
  | "instances";

type TFrameCommand = {
  op: TFrameOp;
  source: string;
  first: number;
  count: number;
  vertices: number;
  curveStep: number;
};

export type TFramePlanSnapshot = {
  commands: TFrameCommand[];
  drawCalls: number;
  instances: number;
  translucentDrawCalls: number;
};

/** The active prefix describes one submission. GPU resources belong to the executor. */
export class FramePlan {
  // Reserve the common mixed and opaque passes up front. Larger schedules grow to their high-water mark.
  public readonly commands: TFrameCommand[] = Array.from(
    { length: 16 },
    (): TFrameCommand => ({
      op: "end",
      source: "",
      first: 0,
      count: 0,
      vertices: 0,
      curveStep: 0,
    })
  );
  public count = 0;
  public drawCalls = 0;
  public instanceCount = 0;
  public translucentDrawCalls = 0;
  private mixed = false;
  private beforeTranslucent = 0;

  public begin(mixed: boolean): void {
    this.count = this.drawCalls = this.instanceCount = this.translucentDrawCalls = 0;
    this.mixed = mixed;
    if (mixed) this.append("connections");
  }

  public beginOpaque(multisample = false): void {
    if (this.mixed) {
      this.translucentDrawCalls = this.drawCalls;
      this.append("end");
    }
    this.append(multisample && !this.mixed ? "multisampleScene" : "scene");
    if (this.mixed) {
      this.append("composite");
      this.drawCalls++;
    }
    this.append("cover");
  }

  public beginTranslucent(opaque: boolean): void {
    this.append("uncover");
    if (opaque) {
      this.append("alpha");
      this.drawCalls++;
    }
    this.beforeTranslucent = this.drawCalls;
  }

  public beginDepth(opaque: boolean): void {
    this.append(opaque ? "opaqueDepth" : "unionDepth");
    if (opaque) this.append("cover");
  }

  public endDepth(opaque: boolean): void {
    if (opaque) this.append("uncover");
    this.append("endDepth");
  }

  public end(resolve = false): void {
    this.translucentDrawCalls += this.drawCalls - this.beforeTranslucent;
    this.append("end");
    if (resolve) this.append("resolve");
    this.append("submit");
  }

  public instances(source: string, first: number, count: number, vertices = 0, curveStep = 0): void {
    this.drawCalls++;
    this.instanceCount += count;
    this.append("instances", source, first, count, vertices, curveStep);
  }

  private append(op: TFrameOp, source = "", first = 0, count = 0, vertices = 0, curveStep = 0): void {
    const index = this.count++;
    const command = this.commands[index];
    if (command) {
      command.op = op;
      command.source = source;
      command.first = first;
      command.count = count;
      command.vertices = vertices;
      command.curveStep = curveStep;
    } else this.commands[index] = { op, source, first, count, vertices, curveStep };
  }

  public snapshot(): TFramePlanSnapshot {
    return {
      commands: this.commands.slice(0, this.count).map((command) => ({ ...command })),
      drawCalls: this.drawCalls,
      instances: this.instanceCount,
      translucentDrawCalls: this.translucentDrawCalls,
    };
  }
}
