// One fresh page per case. Install before Graph starts, only in diagnostic runs.
export function instrument(InstanceRanges, WebGLSceneBackend, DynamicBuffer, proto) {
  let counters;
  const capacities = new Map();
  function reset() {
    counters = {
      encodedElements: 0,
      dirtySpans: 0,
      dirtyBytes: 0,
      bufferWrites: 0,
      bufferBytes: 0,
      bufferDataWithData: 0,
      bufferDataSizeOnly: 0,
      copyCalls: 0,
      resizes: 0,
      copyBytes: 0,
    };
  }
  reset();
  function observe(proto, key, callback) {
    const original = proto[key];
    if (typeof original !== "function") throw Error("Missing benchmark hook " + key);
    proto[key] = function (...args) {
      callback.call(this, ...args);
      return original.apply(this, args);
    };
  }
  observe(WebGLSceneBackend.prototype, "encode", () => counters.encodedElements++);
  // DynamicBuffer allocates a new GL object when its size changes.
  observe(DynamicBuffer.prototype, "resize", function ({ byteLength }) {
    if (byteLength !== this.byteLength) counters.resizes++;
  });
  // clear runs after compaction and clipping. spanStarts/Ends still describe
  // the exact union before the upload policy bridges gaps.
  observe(InstanceRanges.prototype, "clear", function () {
    if (this.full) {
      counters.dirtySpans++;
      counters.dirtyBytes += this.data.byteLength;
    } else {
      counters.dirtySpans += this.spanStarts.length;
      this.spanStarts.forEach((start, i) => {
        counters.dirtyBytes += (this.spanEnds[i] - start) * this.floats * 4;
      });
    }
  });

  const bytes = (src, offset = 0, length = 0) =>
    typeof src === "number"
      ? src
      : length
        ? length * (src.BYTES_PER_ELEMENT || 1)
        : src.byteLength - offset * (src.BYTES_PER_ELEMENT || 1);
  observe(proto, "bufferSubData", (_, dst, src, offset, length) => {
    counters.bufferWrites++;
    counters.bufferBytes += bytes(src, offset, length);
  });
  // Mirror bindings instead of forcing synchronous GL queries on the upload path.
  // ELEMENT_ARRAY_BUFFER belongs to the current VAO. Other targets belong to the context.
  const bindings = new WeakMap();
  const vertexArrays = new WeakMap();
  observe(proto, "bindVertexArray", function (vao) {
    vertexArrays.set(this, vao);
  });
  function owner(gl, target) {
    return target === gl.ELEMENT_ARRAY_BUFFER ? vertexArrays.get(gl) ?? gl : gl;
  }
  observe(proto, "bindBuffer", function (target, buffer) {
    const key = owner(this, target);
    if (!bindings.has(key)) bindings.set(key, new Map());
    bindings.get(key).set(target, buffer);
  });
  const staging = new WeakSet();
  observe(proto, "bufferData", function (target, src, usage, offset, length) {
    const buffer = bindings.get(owner(this, target))?.get(target);
    if (!buffer) throw Error("No bound buffer for " + target);
    const size = bytes(src, offset, length);
    capacities.set(buffer, size);
    // A dedicated upload source is identifiable by its COPY_READ_BUFFER store.
    if (target === this.COPY_READ_BUFFER) staging.add(buffer);
    else staging.delete(buffer);
    if (typeof src === "number") counters.bufferDataSizeOnly++;
    else {
      counters.bufferDataWithData++;
      counters.bufferWrites++;
      counters.bufferBytes += size;
    }
  });
  observe(proto, "deleteBuffer", (b) => capacities.delete(b));
  observe(proto, "copyBufferSubData", (_a, _b, _c, _d, size) => {
    counters.copyCalls++;
    counters.copyBytes += size;
  });
  return () => {
    let stagingBytes = 0,
      workingBytes = 0;
    for (const [buffer, size] of capacities) {
      if (staging.has(buffer)) stagingBytes += size;
      else workingBytes += size;
    }
    const snapshot = { ...counters, stagingBytes, workingBytes, capacityBytes: stagingBytes + workingBytes };
    reset();
    return snapshot;
  };
}
