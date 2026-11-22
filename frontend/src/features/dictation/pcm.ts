export type PcmCapture = { stop: () => Promise<void>; cancel: () => void };

export async function capturePcm(
  stream: MediaStream,
  onChunk: (chunk: Uint8Array) => void,
): Promise<PcmCapture> {
  const context = new AudioContext({ sampleRate: 16000 });
  let source: MediaStreamAudioSourceNode | undefined;
  let node: AudioWorkletNode | undefined;
  let silence: GainNode | undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    stream.getTracks().forEach((track) => track.stop());
    source?.disconnect();
    node?.disconnect();
    node?.port.close();
    silence?.disconnect();
    void context.close().catch(() => {});
  };
  try {
    await context.audioWorklet.addModule("/dictation-processor.js");
    source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, "servus-dictation", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    silence = context.createGain();
    silence.gain.value = 0;
    source.connect(node);
    node.connect(silence);
    silence.connect(context.destination);
    let flushed: (() => void) | undefined;
    node.port.onmessage = ({ data }) => {
      if (closed) return;
      if (data.pcm instanceof ArrayBuffer) onChunk(new Uint8Array(data.pcm));
      if (data.flushed) flushed?.();
    };
    await context.resume();
    return {
      cancel: close,
      stop: async () => {
        if (closed) return;
        // Cut the input before flushing, so no late audio can follow the marker.
        source?.disconnect();
        stream.getTracks().forEach((track) => track.stop());
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 200);
          flushed = () => {
            clearTimeout(timer);
            resolve();
          };
          node?.port.postMessage("flush");
        });
        close();
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
