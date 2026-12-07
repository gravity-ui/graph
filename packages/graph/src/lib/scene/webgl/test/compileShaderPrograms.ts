import { luma } from "@luma.gl/core";
import { Model } from "@luma.gl/engine";
import type { ModelProps } from "@luma.gl/engine";
import { WEBGLRenderPipeline, webgl2Adapter } from "@luma.gl/webgl";

import { toPathEffect } from "../../effects/PathEffect";
import * as effects from "../../effects/library";
import type { TUniformTypes } from "../../effects/types";
import { GLYPH_PROGRAM, RECT_PROGRAM, TRIANGLE_PROGRAM, compilerLog } from "../backend/programs";
import { MIXED_PATH_MAX_SOURCES } from "../contract";
import { SAMPLE_SPRITE, SPRITE_VERTEX, spriteFragment } from "../instances/sprites";
import { MIXED_COMPOSITE_FRAGMENT, MIXED_COMPOSITE_VERTEX } from "../shaders/composite";
import {
  MIXED_PATH_FRAGMENT,
  PATH_FRAGMENT,
  PATH_VERTEX,
  SAMPLE_PATH_FRAGMENT,
  SAMPLE_PATH_VERTEX,
  STOCK_PATH_FRAGMENT,
  createMixedPathVertex,
  createPathPlugin,
  createStockPathPlugin,
} from "../shaders/path";
import { ALPHA_FRAGMENT, ALPHA_VERTEX } from "../shaders/scene";

function scenePrograms(): ModelProps[] {
  const plain = createPathPlugin(undefined);
  const stock = createStockPathPlugin();
  const programs: ModelProps[] = [
    { id: "rect", ...RECT_PROGRAM },
    { id: "triangle", ...TRIANGLE_PROGRAM },
    { id: "glyph", ...GLYPH_PROGRAM },
    { id: "alpha", vs: ALPHA_VERTEX, fs: ALPHA_FRAGMENT },
    { id: "composite", vs: MIXED_COMPOSITE_VERTEX, fs: MIXED_COMPOSITE_FRAGMENT },
    { id: "sprite", vs: SPRITE_VERTEX, fs: spriteFragment(SAMPLE_SPRITE) },
    { id: "path", vs: PATH_VERTEX, fs: PATH_FRAGMENT, plugins: [plain] },
    { id: "sample-edges", vs: SAMPLE_PATH_VERTEX, fs: SAMPLE_PATH_FRAGMENT, plugins: [plain] },
  ];
  for (const [name, effect] of Object.entries(effects)) {
    const plugin = createPathPlugin(toPathEffect<TUniformTypes, never>(effect));
    programs.push({ id: name, vs: PATH_VERTEX, fs: PATH_FRAGMENT, plugins: [plugin] });
  }
  for (let count = 1; count <= MIXED_PATH_MAX_SOURCES; count++) {
    const vs = createMixedPathVertex(count);
    programs.push(
      { id: `mixed-${count}`, vs, fs: MIXED_PATH_FRAGMENT, plugins: [plain] },
      { id: `stock-${count}`, vs, fs: STOCK_PATH_FRAGMENT, plugins: [stock] }
    );
  }
  return programs;
}

/** Run by Playwright in the browser so path plugins pass through the renderer's GLSL assembler. */
export async function compileShaderPrograms(): Promise<{
  maxSources: number;
  effectCount: number;
  generated: number;
  linked: number;
  errors: string[];
}> {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) throw new Error("The shader compile test requires WebGL2.");
  const device = await luma.attachDevice(gl, {
    adapters: [webgl2Adapter],
    debug: false,
    debugShaders: "never",
  });
  const programs = scenePrograms();
  const errors: string[] = [];
  let linked = 0;
  for (const program of programs) {
    const model = new Model(device, program);
    const pipeline = model.pipeline;
    if (!(pipeline instanceof WEBGLRenderPipeline)) {
      throw new Error("Expected a WebGL render pipeline.");
    }
    if (gl.getProgramParameter(pipeline.handle, gl.LINK_STATUS)) {
      linked++;
    } else {
      errors.push(`${program.id}: ${gl.getProgramInfoLog(pipeline.handle)}\n${compilerLog(model)}`);
    }
    model.vertexArray.destroy();
    model.destroy();
  }
  device.getDefaultCanvasContext().destroy();
  device.destroy();
  return {
    maxSources: MIXED_PATH_MAX_SOURCES,
    effectCount: Object.keys(effects).length,
    generated: programs.length,
    linked,
    errors,
  };
}
