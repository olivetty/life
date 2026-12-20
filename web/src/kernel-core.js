// The wasm meeting kernel, wrapped for both the browser and Node.
// No DOM, no fetch: give it the bytes and it gives you the protocol.

const decoder = new TextDecoder();

export function createKernel(wasmBytes) {
  const module = wasmBytes instanceof WebAssembly.Module ? wasmBytes : new WebAssembly.Module(wasmBytes);
  const instance = new WebAssembly.Instance(module, {});
  const e = instance.exports;
  const encoder = new TextEncoder();
  let manifestCache = null;

  function bytesOf(ptr, len) {
    if (len === 0) return new Uint8Array(0);
    return new Uint8Array(e.memory.buffer, ptr, len);
  }

  function readString(ptr, len) {
    return decoder.decode(bytesOf(ptr, len));
  }

  function error() {
    return readString(e.error_ptr(), e.error_len());
  }

  function fail(message) {
    throw new Error(message || error() || "the wasm kernel failed");
  }

  function writeString(text) {
    const bytes = encoder.encode(text);
    if (bytes.length === 0) return { ptr: 0, len: 0 };
    const ptr = e.alloc(bytes.length);
    bytesOf(ptr, bytes.length).set(bytes);
    return { ptr, len: bytes.length };
  }

  function release(handle) {
    if (handle.len !== 0) e.dealloc(handle.ptr, handle.len);
  }

  return {
    /** Start a meeting. Throws an Error with the kernel's message on bad input. */
    init(topic, rounds, maxTokens) {
      const handle = writeString(topic);
      let code;
      try {
        code = e.init(handle.ptr, handle.len, rounds, maxTokens);
      } finally {
        release(handle);
      }
      if (code !== 0) fail();
    },

    /**
     * The next speaker, or null when the meeting is over.
     * Returns { speaker, prompt, meta }; prompt is the request body for the model.
     */
    nextTurn() {
      const id = e.next_turn();
      if (id === -1) return null;
      if (id < 0) fail();
      const prompt = JSON.parse(readString(e.prompt_ptr(), e.prompt_len()));
      const meta = JSON.parse(readString(e.meta_ptr(), e.meta_len()));
      return { speaker: id, prompt, meta };
    },

    /** Hand the model's reply back to the kernel. */
    addMessage(speaker, text) {
      const handle = writeString(text);
      let code;
      try {
        code = e.add_message(speaker, handle.ptr, handle.len);
      } finally {
        release(handle);
      }
      if (code !== 0) fail();
    },

    /** The four agents, from the kernel's own manifest. */
    manifest() {
      if (manifestCache === null) {
        manifestCache = JSON.parse(readString(e.manifest_ptr(), e.manifest_len()));
      }
      return manifestCache;
    },

    /** Turns in the meeting started by init, or -1 before init. */
    totalTurns() {
      return e.total_turns();
    },

    /** The last error text, for diagnostics. */
    error,

    /** The wasm memory size in bytes, for the stats line. */
    memoryBytes() {
      return e.memory.buffer.byteLength;
    },
  };
}
