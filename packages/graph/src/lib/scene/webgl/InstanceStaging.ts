import type { DynamicBuffer } from "@luma.gl/engine";
import { WEBGLBuffer } from "@luma.gl/webgl";

import type { TInstanceSpan } from "./instances/InstanceRanges";

const CAPACITY = 64 * 1024;
// Avoid the binding changes and GPU copies for short lists.
const MIN_SPANS = 8;

/** One bounded transfer buffer per backend. Destination buffers can change on every resize. */
export class InstanceStaging {
  private storage?: { buffer: WebGLBuffer; scratch: Float32Array };
  private disabled = false;
  public transfers = 0;
  public copies = 0;
  public copyBytes = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  public beginFrame(): void {
    this.transfers = this.copies = this.copyBytes = 0;
  }

  public uploadFull(buffer: DynamicBuffer, data: Float32Array): void {
    buffer.write(data);
    this.transfers++;
  }

  public upload(buffer: DynamicBuffer, spans: readonly TInstanceSpan[]): void {
    const backing = buffer.buffer;
    // Raw WebGL writes bypass both luma debug mirrors. Keep their normal write path when either is enabled.
    if (
      this.disabled ||
      spans.length < MIN_SPANS ||
      !(backing instanceof WEBGLBuffer) ||
      buffer.device.props.debug ||
      buffer.debugData.byteLength ||
      backing.debugData.byteLength ||
      !spans.some(({ data }) => data.byteLength > 0 && data.byteLength <= CAPACITY)
    ) {
      this.direct(buffer, spans);
      return;
    }

    const gl = this.gl;
    const read = gl.COPY_READ_BUFFER;
    const write = gl.COPY_WRITE_BUFFER;
    // Snapshot once per destination, outside the packet loop. No state survives a draw or an exception.
    const oldRead = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
    const oldWrite = gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);
    try {
      if (!this.storage) {
        this.storage = this.allocate();
        if (!this.storage) {
          this.disabled = true;
          this.direct(buffer, spans);
          return;
        }
      } else {
        gl.bindBuffer(read, this.storage.buffer);
      }
      gl.bindBuffer(write, backing.handle);
      this.pack(spans, this.storage.scratch);
      // DynamicBuffer.write advances this version. All writes here form one synchronous update.
      buffer.updateTimestamp = buffer.device.incrementTimestamp();
    } finally {
      gl.bindBuffer(read, oldRead);
      gl.bindBuffer(write, oldWrite);
    }
  }

  private allocate() {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    if (!buffer) return undefined;
    try {
      gl.bindBuffer(gl.COPY_READ_BUFFER, buffer);
      gl.bufferData(gl.COPY_READ_BUFFER, CAPACITY, gl.STREAM_DRAW);
      if (gl.getBufferParameter(gl.COPY_READ_BUFFER, gl.BUFFER_SIZE) === CAPACITY) {
        return { buffer, scratch: new Float32Array(CAPACITY / 4) };
      }
    } catch (error) {
      gl.deleteBuffer(buffer);
      throw error;
    }
    gl.deleteBuffer(buffer);
    return undefined;
  }

  private direct(buffer: DynamicBuffer, spans: readonly TInstanceSpan[]): void {
    for (const { data, byteOffset } of spans) {
      if (!data.byteLength) continue;
      buffer.write(data, byteOffset);
      this.transfers++;
    }
  }

  private pack(spans: readonly TInstanceSpan[], scratch: Float32Array): void {
    const gl = this.gl;
    for (let i = 0; i < spans.length; ) {
      const first = i;
      let used = 0;
      while (i < spans.length && used + spans[i].data.length <= scratch.length) {
        const part = spans[i++].data;
        scratch.set(part, used);
        used += part.length;
      }
      if (i === first) {
        const { data, byteOffset } = spans[i++];
        gl.bufferSubData(gl.COPY_WRITE_BUFFER, byteOffset, data);
        this.transfers++;
        continue;
      }
      // In WebGL a zero source length means the entire remaining array.
      if (!used) continue;
      gl.bufferSubData(gl.COPY_READ_BUFFER, 0, scratch, 0, used);
      this.transfers++;
      let offset = 0;
      for (let j = first; j < i; j++) {
        const { data, byteOffset } = spans[j];
        if (!data.byteLength) continue;
        gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, offset, byteOffset, data.byteLength);
        this.copies++;
        offset += data.byteLength;
      }
      this.copyBytes += offset;
    }
  }

  public dispose(ownsObjects: boolean): void {
    if (ownsObjects && this.storage) this.gl.deleteBuffer(this.storage.buffer);
    this.storage = undefined;
    this.disabled = true;
  }
}
