/** Gapless playback of PCM chunks; can be cut off when the user interrupts. */
export class Player {
  private ctx = new AudioContext({ sampleRate: 24000 });
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  level = 0;
  private analyser = this.ctx.createAnalyser();
  private data = new Uint8Array(256);

  constructor() { this.analyser.connect(this.ctx.destination); this.analyser.fftSize = 256; }

  async resume() { await this.ctx.resume(); }

  play(pcm: Int16Array, sampleRate: number) {
    const buf = this.ctx.createBuffer(1, pcm.length, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.analyser);
    this.next = Math.max(this.next, this.ctx.currentTime + 0.03);
    src.start(this.next);
    this.next += buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  get speaking() { return this.sources.size > 0; }

  readLevel(): number {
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
}
