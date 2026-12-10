/** Microphone capture as 16 kHz PCM chunks of about 100 ms (see public/mic-worklet.js). */
export class Mic {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  /** Input level, 0 to 1, for the meter. */
  level = 0;

  async start(onChunk: (pcm: Int16Array) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.ctx = new AudioContext();
    await this.ctx.audioWorklet.addModule("/mic-worklet.js");
    this.node = new AudioWorkletNode(this.ctx, "mic-processor");
    this.node.port.onmessage = (e: MessageEvent<{ pcm: Int16Array; level: number }>) => {
      this.level = e.data.level;
      onChunk(e.data.pcm);
    };
    this.ctx.createMediaStreamSource(this.stream).connect(this.node);
  }

  stop() {
    this.node?.disconnect();
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    void this.ctx?.close();
    this.ctx = undefined;
    this.stream = undefined;
    this.node = undefined;
    this.level = 0;
  }
}

/** Gapless playback of PCM chunks; cut off when the learner interrupts. */
export class Player {
  private ctx = new AudioContext({ sampleRate: 24000 });
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private analyser = this.ctx.createAnalyser();
  private data = new Uint8Array(256);

  constructor() {
    this.analyser.fftSize = 256;
    this.analyser.connect(this.ctx.destination);
  }

  async resume() {
    await this.ctx.resume();
  }

  play(pcm: Int16Array, sampleRate: number) {
    const buf = this.ctx.createBuffer(1, pcm.length, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = (pcm[i] ?? 0) / 0x8000;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.analyser);
    this.next = Math.max(this.next, this.ctx.currentTime + 0.03);
    src.start(this.next);
    this.next += buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  get speaking() {
    return this.sources.size > 0;
  }

  /** Output level, 0 to 1, for the meter. */
  level(): number {
    this.analyser.getByteTimeDomainData(this.data);
    let peak = 0;
    for (const v of this.data) peak = Math.max(peak, Math.abs(v - 128) / 128);
    return peak;
  }

  interrupt() {
    for (const s of this.sources) s.stop();
    this.sources.clear();
    this.next = 0;
  }

  close() {
    this.interrupt();
    void this.ctx.close();
  }
}
