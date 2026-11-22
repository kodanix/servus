/* Local mono PCM capture. A silent output keeps the worklet scheduled. */
class ServusDictationProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.weight = 0;
    this.sum = 0;
    this.buffer = new Int16Array(3200);
    this.used = 0;
    this.port.onmessage = ({ data }) => {
      if (data === "flush") {
        this.flush();
        this.port.postMessage({ flushed: true });
      }
    };
  }
  flush() {
    if (!this.used) return;
    const chunk = this.buffer.slice(0, this.used);
    this.port.postMessage({ pcm: chunk.buffer }, [chunk.buffer]);
    this.used = 0;
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const value of samples) {
      let left = 1;
      while (left > 1e-8) {
        const take = Math.min(left, this.ratio - this.weight);
        this.sum += value * take;
        this.weight += take;
        left -= take;
        if (this.weight >= this.ratio - 1e-8) {
          const normalized = Math.max(-1, Math.min(1, this.sum / this.ratio));
          this.buffer[this.used++] = Math.round(
            normalized * (normalized < 0 ? 32768 : 32767),
          );
          this.weight = this.sum = 0;
          if (this.used === this.buffer.length) this.flush();
        }
      }
    }
    return true;
  }
}
registerProcessor("servus-dictation", ServusDictationProcessor);
