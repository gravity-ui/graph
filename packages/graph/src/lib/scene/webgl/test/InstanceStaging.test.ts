import type { DynamicBuffer } from "@luma.gl/engine";
import { WEBGLBuffer } from "@luma.gl/webgl";

import { InstanceStaging } from "../InstanceStaging";

jest.mock("@luma.gl/webgl", () => ({ WEBGLBuffer: class {} }));

function fixture() {
  const bindings = new Map<number, unknown>([
    [1, "read"],
    [2, "write"],
  ]);
  const gl = {
    COPY_READ_BUFFER: 1,
    COPY_WRITE_BUFFER: 2,
    COPY_READ_BUFFER_BINDING: 1,
    COPY_WRITE_BUFFER_BINDING: 2,
    STREAM_DRAW: 3,
    BUFFER_SIZE: 4,
    createBuffer: jest.fn((): WebGLBuffer | null => ({})),
    getParameter: jest.fn((key: number) => bindings.get(key)),
    getBufferParameter: jest.fn(() => 65536),
    bindBuffer: jest.fn((key: number, value: unknown) => bindings.set(key, value)),
    bufferData: jest.fn(),
    bufferSubData: jest.fn(),
    copyBufferSubData: jest.fn(),
    deleteBuffer: jest.fn(),
  };
  const backing = Object.assign(Object.create(WEBGLBuffer.prototype), { handle: {}, debugData: new ArrayBuffer(0) });
  const buffer = {
    buffer: backing,
    debugData: new ArrayBuffer(0),
    device: { props: { debug: false }, incrementTimestamp: () => 42 },
    write: jest.fn(),
  } as unknown as DynamicBuffer;
  return { gl, buffer, backing, stage: new InstanceStaging(gl as unknown as WebGL2RenderingContext) };
}

const spans = Array.from({ length: 8 }, (_, i) => ({ byteOffset: 8 + i * 16, data: new Float32Array([i, i + 1]) }));

test("packs once, keeps gaps and uses the current handle after a resize", () => {
  const { gl, stage, buffer, backing } = fixture();
  stage.upload(buffer, spans);
  expect(gl.bufferSubData).toHaveBeenCalledTimes(1);
  expect(gl.bufferSubData.mock.calls[0][2].slice(0, 4)).toEqual(new Float32Array([0, 1, 1, 2]));
  expect(gl.copyBufferSubData.mock.calls).toEqual(spans.map((s, i) => [1, 2, i * 8, s.byteOffset, 8]));
  expect(buffer.updateTimestamp).toBe(42);
  expect([stage.transfers, stage.copies, stage.copyBytes]).toEqual([1, 8, 64]);
  stage.beginFrame();
  expect([stage.transfers, stage.copies, stage.copyBytes]).toEqual([0, 0, 0]);
  backing.handle = { replacement: true };
  stage.upload(buffer, spans);
  expect(gl.bindBuffer).toHaveBeenCalledWith(2, backing.handle);
  expect(gl.bufferData).toHaveBeenCalledTimes(1);
  stage.dispose(true);
  stage.dispose(true);
  expect(gl.deleteBuffer).toHaveBeenCalledTimes(1);
});

test.each(["null", "short"])("falls back permanently after %s allocation", (failure) => {
  const { gl, stage, buffer } = fixture();
  if (failure === "null") gl.createBuffer.mockReturnValue(null);
  else gl.getBufferParameter.mockReturnValue(0);
  stage.upload(buffer, spans);
  stage.upload(buffer, spans);
  expect(buffer.write).toHaveBeenCalledTimes(16);
  expect(gl.copyBufferSubData).not.toHaveBeenCalled();
  expect(gl.createBuffer).toHaveBeenCalledTimes(1);
  expect(gl.deleteBuffer).toHaveBeenCalledTimes(failure === "short" ? 1 : 0);
});

test("restores both bindings if a later copy throws and abandons lost objects", () => {
  const { gl, stage, buffer } = fixture();
  gl.copyBufferSubData
    .mockImplementationOnce(() => undefined)
    .mockImplementationOnce(() => {
      throw Error("copy");
    });
  expect(() => stage.upload(buffer, spans)).toThrow("copy");
  expect(gl.getParameter(1)).toBe("read");
  expect(gl.getParameter(2)).toBe("write");
  stage.dispose(false);
  expect(gl.deleteBuffer).not.toHaveBeenCalled();
});

test.each(["dynamic", "core", "debug", "short", "large"])(
  "keeps %s uploads on luma without binding queries",
  (kind) => {
    const { gl, stage, buffer, backing } = fixture();
    if (kind === "dynamic") buffer.debugData = new ArrayBuffer(4);
    if (kind === "core") backing.debugData = new ArrayBuffer(4);
    if (kind === "debug") Object.assign(buffer.device.props, { debug: true });
    let list = spans;
    if (kind === "short") list = spans.slice(0, 1);
    if (kind === "large") list = spans.map((s) => ({ ...s, data: new Float32Array(16385) }));
    stage.upload(buffer, list);
    expect(buffer.write).toHaveBeenCalledTimes(list.length);
    expect(gl.getParameter).not.toHaveBeenCalled();
  }
);

test("flushes before overflow and writes oversized spans directly between packets", () => {
  const { gl, stage, buffer } = fixture();
  const data = new Float32Array(16385);
  stage.upload(buffer, [
    { data: new Float32Array(16384), byteOffset: 0 },
    ...spans.map((s) => ({ ...s, byteOffset: s.byteOffset + 65536 })),
    { data, byteOffset: 100000 },
    ...spans.map((s) => ({ ...s, byteOffset: s.byteOffset + 170000 })),
  ]);
  expect(gl.getParameter).toHaveBeenCalledTimes(2);
  expect(gl.bufferSubData).toHaveBeenCalledWith(2, 100000, data);
  expect([stage.transfers, stage.copies, stage.copyBytes]).toEqual([4, 17, 65664]);
});
