import { getAttributeInfosFromLayouts } from "@luma.gl/core";
import type { Device, Framebuffer, RenderPass } from "@luma.gl/core";
import type { DynamicBuffer, Model } from "@luma.gl/engine";
import { WEBGLBuffer, WEBGLVertexArray } from "@luma.gl/webgl";

import { LEVEL_BIT } from "../../levels";
import type { TSceneFrame } from "../../renderer/backendTypes";
import type { createMultisampleTarget } from "../multisampleTarget";

import type { FramePlan } from "./FramePlan";
import type { TInstancePointerTarget, TPointer, TUniforms } from "./batchTypes";
import { WRITE_ALL, WRITE_ALPHA } from "./programs";

const CLEAR: [number, number, number, number] = [0, 0, 0, 0];
const SAMPLE_ALPHA_TO_COVERAGE = 0x809e;

/** Device-local resources follow the plan's instanced commands in submission order. */
export class FrameExecutor {
  private readonly targets: TInstancePointerTarget[] = [];
  private readonly uniforms: TUniforms[] = [];
  private bound = 0;
  private activePass?: RenderPass;
  private parentPass?: RenderPass;
  private readonly viewport = [0, 0];
  private readonly camera = [0, 0, 1];

  constructor(
    private readonly device: Device,
    private readonly gl: WebGL2RenderingContext
  ) {}

  public bind(target: TInstancePointerTarget, uniforms: TUniforms): void {
    this.targets[this.bound] = target;
    this.uniforms[this.bound++] = uniforms;
  }

  public execute(
    plan: FramePlan,
    frame: TSceneFrame,
    subs: number,
    dim: readonly number[],
    alpha: Model,
    composite: Model | undefined,
    connections: Framebuffer | undefined,
    target: ReturnType<typeof createMultisampleTarget>
  ): void {
    // A scene or connection command opens the pass before any draws; a depth pass temporarily replaces it.
    let draw = 0;
    this.viewport[0] = frame.width;
    this.viewport[1] = frame.height;
    this.camera[0] = frame.x;
    this.camera[1] = frame.y;
    this.camera[2] = frame.scale;
    const level = frame.level === undefined ? 0 : LEVEL_BIT[frame.level];
    for (let i = 0; i < plan.count; i++) {
      const command = plan.commands[i];
      const pass = this.activePass!;
      switch (command.op) {
        case "connections":
          this.activePass = this.device.beginRenderPass({
            framebuffer: connections,
            clearColor: CLEAR,
            clearDepth: false,
            clearStencil: false,
          });
          break;
        case "multisampleScene":
        case "scene":
          this.activePass = this.device.beginRenderPass({
            framebuffer: command.op === "multisampleScene" ? target?.framebuffer : undefined,
            clearColor: CLEAR,
            clearDepth: 0,
            clearStencil: false,
          });
          break;
        case "resolve":
          if (!target) throw new Error("Missing multisample target for frame resolve");
          target.resolve();
          break;
        case "submit":
          this.device.submit();
          break;
        case "end":
          pass.end();
          this.activePass = undefined;
          break;
        case "cover":
          this.gl.enable(SAMPLE_ALPHA_TO_COVERAGE);
          break;
        case "uncover":
          this.gl.disable(SAMPLE_ALPHA_TO_COVERAGE);
          break;
        case "alpha":
          pass.setParameters({ colorMask: WRITE_ALPHA });
          alpha.draw(pass);
          pass.setParameters({ colorMask: WRITE_ALL });
          break;
        case "composite":
          if (!composite) throw new Error("Missing mixed scene composite");
          composite.draw(pass);
          break;
        case "opaqueDepth":
        case "unionDepth":
          this.activePass = this.device.beginRenderPass({
            framebuffer: pass.props.framebuffer,
            clearColor: false,
            clearDepth: command.op === "opaqueDepth" ? 0 : false,
            clearStencil: false,
            parameters: { colorMask: 0 },
          });
          this.parentPass = pass;
          break;
        case "endDepth":
          pass.end();
          this.activePass = this.parentPass;
          this.parentPass = undefined;
          break;
        case "instances": {
          const batch = this.targets[draw];
          const uniforms = this.uniforms[draw++];
          this.pointInstances(batch, command.first);
          if (command.vertices) batch.model.setVertexCount(command.vertices);
          if (command.curveStep) uniforms.graph_curveStep = command.curveStep;
          uniforms.scene_viewport = this.viewport;
          uniforms.scene_camera = this.camera;
          uniforms.scene_time = frame.time;
          uniforms.scene_level = level;
          uniforms.scene_subs = subs;
          uniforms.scene_dimColor = dim;
          uniforms.graph_viewport = this.viewport;
          uniforms.graph_camera = this.camera;
          uniforms.graph_dpr = frame.dpr;
          uniforms.graph_time = frame.time;
          batch.model.setInstanceCount(command.count);
          batch.model.draw(pass);
          break;
        }
      }
    }
    this.targets.length = this.uniforms.length = this.bound;
    this.bound = 0;
  }

  public clear(): void {
    this.targets.length = this.uniforms.length = this.bound = 0;
    const pass = this.activePass;
    const parent = this.parentPass;
    this.activePass = this.parentPass = undefined;
    // Ending a luma pass restores its saved WebGL state. Unwind a depth pass before its parent.
    try {
      pass?.end();
    } finally {
      parent?.end();
    }
  }

  /**
   * Points the batch's per-instance attributes at instance `first`. WebGL 2 has no base instance, so a run that starts
   * inside the instance buffer moves the attribute offsets in the model's vertex array; the formats are float32.
   */
  private pointInstances(batch: TInstancePointerTarget, first: number): void {
    if (batch.pointedAt === first) return;
    const vertexArray = batch.model.vertexArray;
    if (!(vertexArray instanceof WEBGLVertexArray)) throw new Error("The scene backend needs a WebGL vertex array");
    batch.pointers ??= this.instancePointers(batch);
    const { gl } = this;
    gl.bindVertexArray(vertexArray.handle);
    for (const { buffer, attributes } of batch.pointers) {
      const target = buffer.buffer;
      if (!(target instanceof WEBGLBuffer)) throw new Error("The scene backend needs WebGL buffers");
      gl.bindBuffer(gl.ARRAY_BUFFER, target.handle);
      for (const { location, components, byteOffset, stride } of attributes) {
        gl.vertexAttribPointer(location, components, gl.FLOAT, false, stride, byteOffset + first * stride);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindVertexArray(null);
    batch.pointedAt = first;
  }

  /**
   * The pointers luma sets for the batch's per-instance attributes (`WEBGLVertexArray.setBuffer`), per buffer. Each
   * must be a float32 attribute, neither integer nor normalized: `pointInstances` re-points them as such.
   */
  private instancePointers(batch: TInstancePointerTarget): { buffer: DynamicBuffer; attributes: TPointer[] }[] {
    const infos = Object.values(getAttributeInfosFromLayouts(batch.model.pipeline.shaderLayout, [...batch.layout]));
    return batch.instanceBuffers.map(({ name, buffer }) => ({
      buffer,
      attributes: infos
        .filter((info) => info.bufferName === name)
        .map((info) => {
          if (info.bufferDataType !== "float32" || info.integer || info.normalized) {
            throw new Error(
              `The scene backend re-points ${info.attributeName} of ${batch.model.id} as float32, but it is ` +
                `${info.bufferDataType}${info.integer ? " integer" : ""}${info.normalized ? " normalized" : ""}`
            );
          }
          return {
            location: info.location,
            components: info.bufferComponents,
            byteOffset: info.byteOffset,
            stride: info.byteStride,
          };
        }),
    }));
  }
}
