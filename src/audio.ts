/**
 * Sound, synthesised live with WebAudio (0 KB of audio files):
 * - a generative lo-fi loop at 72 BPM: Rhodes-like chords (Fmaj7 · Em7 · Dm9 · Cmaj9), soft bass,
 *   swung drums, a sparse pentatonic melody, vinyl crackle and a touch of reverb;
 * - ocean ambience (low surf that swells and washes) and a water rush that follows the boat's speed;
 * - small effects: bump, chime when a panel opens, splash on hop, cannons, the whale's breath, a camera shutter;
 * - gamelan-like bronze keys for discoveries, and now and then near the sea temple.
 * Browsers only allow audio after a user gesture, so it starts on "set sail". Mute is remembered.
 */
const STORE = 'sound';
const BPM = 72;
const STEP = 60 / BPM / 4; // one 16th note

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

const CHORDS = [
  { notes: [53, 57, 60, 64], bass: 41 }, // Fmaj7
  { notes: [52, 55, 59, 62], bass: 40 }, // Em7
  { notes: [50, 53, 57, 60, 64], bass: 38 }, // Dm9
  { notes: [48, 52, 55, 59, 62], bass: 36 }, // Cmaj9
];
const SCALE = [72, 74, 76, 79, 81, 84, 86]; // C major pentatonic, over the chords
/** Pelog, near enough: E F G B C, which also sits well on the chords. */
const PELOG = [64, 65, 67, 71, 72, 76, 77, 79, 83];
const WALK = [-2, -1, -1, 0, 1, 1, 2];

export class Soundtrack {
  muted: boolean;
  private ctx: BaseAudioContext | null = null;
  /** One 16th note in seconds (the promo render plays faster). */
  private stepLen = STEP;
  /** Bar where the drums come in. */
  private drumsFrom = 2;
  private master!: GainNode;
  private music!: GainNode;
  private fx!: GainNode;
  private verb!: ConvolverNode;
  private noise!: AudioBuffer;
  private rush!: GainNode;
  private storm!: GainNode;
  private next = 0;
  private step = 0;
  private melody = 2;

  constructor() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORE);
    } catch {
      /* storage blocked: default to sound on */
    }
    this.muted = stored === 'off';
  }

  /** Opens the sound device and builds the mixer. Takes a moment, so it is done while loading; silent until `start`. */
  prepare() {
    if (this.ctx) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.init(ctx, 1.2);
  }

  start() {
    this.prepare();
    const ctx = this.ctx as AudioContext | null;
    if (!ctx) return;
    // Browsers only let sound play after a click or key press. This is one, but some want to see another.
    const wake = () => void ctx.resume();
    wake();
    addEventListener('pointerdown', wake, { once: true });
    addEventListener('keydown', wake, { once: true });
    window.setInterval(() => this.schedule(), 25);
  }

  /** Builds the mixer, ambience and effects on a (live or offline) audio context. */
  private init(ctx: BaseAudioContext, fadeIn: number) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(comp);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, ctx.currentTime + 0.1, fadeIn); // slow fade in

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Small room reverb from a decaying noise impulse.
    this.verb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.6), ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
    }
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.verb.connect(wet).connect(this.master);

    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 3800;
    this.music = ctx.createGain();
    this.music.gain.value = 0.55;
    this.music.connect(warm).connect(this.master);

    this.fx = ctx.createGain();
    this.fx.gain.value = 0.7;
    this.fx.connect(this.master);

    this.ocean();
    this.vinyl();
    this.stormBed();

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 650;
    bp.Q.value = 0.6;
    this.rush = ctx.createGain();
    this.rush.gain.value = 0;
    this.loop(this.noise, 0.8).connect(bp).connect(this.rush).connect(this.fx);

    this.next = ctx.currentTime + 0.4;
  }

  /**
   * Renders the soundtrack offline (for the promo video): music at the given tempo plus effects at set times,
   * e.g. [2.5, 'chime'] or [12, 'bump', 1]. Returns 16-bit stereo PCM as base64.
   */
  static async renderOffline(seconds: number, events: [number, string, number?][], bpm: number) {
    const sr = 44100;
    const ctx = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
    const s = new Soundtrack();
    s.muted = false;
    s.stepLen = 60 / bpm / 4;
    s.drumsFrom = 0;
    s.init(ctx, 0.05);
    s.next = 0.02;
    while (s.next < seconds) {
      s.play(s.step, s.next);
      s.step++;
      s.next += s.stepLen;
    }
    const groups = new Map<number, [string, number?][]>();
    for (const [t, kind, arg] of events) {
      const q = Math.max(1, Math.round((t * sr) / 128)) * 128 / sr;
      groups.set(q, [...(groups.get(q) ?? []), [kind, arg]]);
    }
    for (const [q, list] of groups)
      void ctx.suspend(q).then(() => {
        for (const [kind, arg] of list) (s as unknown as Record<string, (a: number, b: number) => void>)[kind].call(s, arg ?? 1, 0);
        void ctx.resume();
      });
    const buf = await ctx.startRendering();
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const pcm = new Int16Array(L.length * 2);
    for (let i = 0; i < L.length; i++) {
      pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767;
      pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
    }
    const bytes = new Uint8Array(pcm.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { sr, data: btoa(bin) };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    try {
      localStorage.setItem(STORE, muted ? 'off' : 'on');
    } catch {
      /* ignore */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.25);
  }

  /** Silence everything while the tab is hidden. */
  pause(hidden: boolean) {
    if (!this.ctx) return;
    const ctx = this.ctx as AudioContext;
    if (hidden) void ctx.suspend();
    else void ctx.resume();
  }

  /** 0..1, the boat's speed: water rushing past the hull. */
  setSpeed(v: number) {
    if (this.ctx) this.rush.gain.setTargetAtTime(Math.min(1, v) * 0.06, this.ctx.currentTime, 0.25);
  }

  /** 0..1, how close the ship is to the storm at the rim: wind and a low rumble swell, the music steps back. */
  setStorm(k: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.storm.gain.setTargetAtTime(k * k, ctx.currentTime, 0.8);
    this.music.gain.setTargetAtTime(0.55 * (1 - 0.5 * k), ctx.currentTime, 1.2);
  }

  /** A thunderclap: a dry crack, then a low roll that tumbles on for a few seconds. */
  thunder(strength: number, delay: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const k = Math.min(1, strength);
    const t = ctx.currentTime + delay;
    if (k > 0.5) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 0.7;
      this.noiseLoop(t, 0.5).connect(bp).connect(this.envelope(t, 0.35 * (k - 0.4), 0.004, 0.09)).connect(this.fx);
    }
    const bursts = 4 + Math.floor(Math.random() * 3);
    let at = t + 0.03;
    for (let i = 0; i < bursts; i++) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 180 + Math.random() * 140 - i * 15;
      const g = this.envelope(at, 2.2 * k * (1 - i / (bursts + 1)), 0.06 + Math.random() * 0.1, 0.35 + Math.random() * 0.45);
      this.noiseLoop(at, 3).connect(lp).connect(g);
      g.connect(this.fx);
      g.connect(this.verb);
      at += 0.25 + Math.random() * 0.45;
    }
  }

  bump(strength: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const k = Math.min(1, strength);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const g = this.envelope(t, 0.5 * k, 0.005, 0.12);
    o.connect(g).connect(this.fx);
    o.start(t);
    o.stop(t + 1);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    this.noiseHit(t, 0.4).connect(lp).connect(this.envelope(t, 0.35 * k, 0.003, 0.08)).connect(this.fx);
  }

  chime() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    [88, 95].forEach((n, i) => {
      const f = midi(n);
      const g = this.envelope(t + i * 0.09, 0.07, 0.004, 0.45);
      for (const [mult, amp] of [
        [1, 1],
        [2.76, 0.3],
      ]) {
        const o = ctx.createOscillator();
        o.frequency.value = f * mult;
        const a = ctx.createGain();
        a.gain.value = amp;
        o.connect(a).connect(g);
        o.start(t + i * 0.09);
        o.stop(t + 3);
      }
      g.connect(this.fx);
      g.connect(this.verb);
    });
  }

  splash(volume = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(1600, t);
    bp.frequency.exponentialRampToValueAtTime(380, t + 0.45);
    this.noiseHit(t, 0.8).connect(bp).connect(this.envelope(t, 0.3 * volume, 0.01, 0.16)).connect(this.fx);
  }

  /** Cannon: a sharp crack over a deep boom that rolls away in the reverb. */
  cannon(balls: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    for (let i = 0; i < balls; i++) {
      const t = ctx.currentTime + i * 0.055 + Math.random() * 0.02;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(34, t + 0.3);
      const g = this.envelope(t, 0.42, 0.003, 0.16);
      o.connect(g);
      g.connect(this.fx);
      g.connect(this.verb);
      o.start(t);
      o.stop(t + 1.2);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3200, t);
      lp.frequency.exponentialRampToValueAtTime(240, t + 0.35);
      const n = this.envelope(t, 0.4, 0.002, 0.1);
      this.noiseHit(t, 0.8).connect(lp).connect(n);
      n.connect(this.fx);
      n.connect(this.verb);
    }
  }

  /** Splintering wood. */
  crack() {
    const ctx = this.ctx;
    if (!ctx) return;
    for (let i = 0; i < 5; i++) {
      const t = ctx.currentTime + i * 0.03 + Math.random() * 0.025;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 700 + Math.random() * 1500;
      bp.Q.value = 3;
      this.noiseHit(t, 0.2).connect(bp).connect(this.envelope(t, 0.5, 0.001, 0.03)).connect(this.fx);
    }
  }

  /** The whale breathes out; `volume` falls off with distance. */
  breath(volume: number) {
    const ctx = this.ctx;
    if (!ctx || volume < 0.03) return;
    const t = ctx.currentTime;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(900, t);
    bp.frequency.linearRampToValueAtTime(420, t + 1.4);
    const g = this.envelope(t, 0.34 * volume, 0.12, 0.38);
    this.noiseLoop(t, 2.6).connect(bp).connect(g);
    g.connect(this.fx);
    g.connect(this.verb);
  }

  shutter() {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const d of [0, 0.085]) {
      const t = ctx.currentTime + d;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = d ? 2200 : 3400;
      this.noiseHit(t, 0.06).connect(hp).connect(this.envelope(t, 0.28, 0.001, 0.012)).connect(this.fx);
    }
  }

  /** One bronze key: a pair tuned slightly apart, so it shimmers like a Balinese gangsa. */
  gangsa(note: number, delay = 0, volume = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const f = midi(PELOG[((note % PELOG.length) + PELOG.length) % PELOG.length]);
    const g = this.envelope(t, 0.075 * volume, 0.003, 0.5);
    for (const [mult, amp] of [[1, 1], [2.71, 0.34], [5.2, 0.1]])
      for (const beat of [0, 6]) {
        const o = ctx.createOscillator();
        o.frequency.value = f * mult + beat;
        const a = ctx.createGain();
        a.gain.value = amp * 0.6;
        o.connect(a).connect(g);
        o.start(t);
        o.stop(t + 3.2);
      }
    g.connect(this.fx);
    g.connect(this.verb);
  }

  /** A short run up the scale: something new for the captain's log. */
  discover() {
    [0, 2, 1, 3, 2, 4, 5, 7].forEach((n, i) => this.gangsa(n, i * 0.095, i === 7 ? 1.3 : 0.9));
  }

  // ------------------------------------------------------------ building blocks

  private loop(buffer: AudioBuffer, rate = 1) {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start();
    return src;
  }

  private noiseHit(t: number, dur: number) {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.start(t, Math.random() * 1.5, dur);
    return src;
  }

  /** Looping noise from a random point, for hits longer than the noise buffer. */
  private noiseLoop(t: number, dur: number) {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(t, Math.random() * 1.9);
    src.stop(t + dur);
    return src;
  }

  /** Gain node with an attack-then-exponential-decay envelope. */
  private envelope(t: number, peak: number, attack: number, decay: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay);
    return g;
  }

  private ocean() {
    const ctx = this.ctx!;
    // Low surf that swells and recedes every ~9 s.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 460;
    const surf = ctx.createGain();
    surf.gain.value = 0.2;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const depth = ctx.createGain();
    depth.gain.value = 0.13;
    lfo.connect(depth).connect(surf.gain);
    lfo.start();
    this.loop(this.noise, 0.5).connect(lp).connect(surf).connect(this.master);
    // The fizz of the wash, a little after each swell.
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 0.4;
    const wash = ctx.createGain();
    wash.gain.value = 0.022;
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.11;
    const depth2 = ctx.createGain();
    depth2.gain.value = 0.02;
    lfo2.connect(depth2).connect(wash.gain);
    lfo2.start(ctx.currentTime + 1.6);
    this.loop(this.noise, 1.07).connect(bp).connect(wash).connect(this.master);
  }

  /** Storm bed, silent until setStorm: a deep rolling rumble and a wind that howls up and down. */
  private stormBed() {
    const ctx = this.ctx!;
    this.storm = ctx.createGain();
    this.storm.gain.value = 0;
    this.storm.connect(this.master);
    // Rumble: low noise, twice filtered, swelling every ~14 s.
    const lp1 = ctx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = 170;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 220;
    const rumble = ctx.createGain();
    rumble.gain.value = 1.1;
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.07;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.55;
    swell.connect(swellDepth).connect(rumble.gain);
    swell.start();
    this.loop(this.noise, 0.6).connect(lp1).connect(lp2).connect(rumble).connect(this.storm);
    // Wind: a narrow band of noise whose pitch and loudness wander.
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 480;
    bp.Q.value = 2.6;
    const howl = ctx.createOscillator();
    howl.frequency.value = 0.13;
    const howlDepth = ctx.createGain();
    howlDepth.gain.value = 200;
    howl.connect(howlDepth).connect(bp.frequency);
    howl.start();
    const wind = ctx.createGain();
    wind.gain.value = 0.32;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.21;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 0.18;
    gust.connect(gustDepth).connect(wind.gain);
    gust.start();
    this.loop(this.noise, 1).connect(bp).connect(wind).connect(this.storm);
  }

  private vinyl() {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 3;
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() < 0.0004 ? (Math.random() * 2 - 1) * 0.6 : (Math.random() * 2 - 1) * 0.01;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200;
    const g = ctx.createGain();
    g.gain.value = 0.16;
    this.loop(b).connect(hp).connect(g).connect(this.music);
  }

  // ------------------------------------------------------------ sequencer

  private schedule() {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') return;
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.05; // after a pause, do not play a backlog
    while (this.next < ctx.currentTime + 0.15) {
      this.play(this.step, this.next);
      this.step++;
      this.next += this.stepLen;
    }
  }

  private play(n: number, t: number) {
    const bar = Math.floor(n / 16);
    const s = n % 16;
    const chord = CHORDS[bar % CHORDS.length];
    const swung = t + (s % 4 === 2 ? this.stepLen * 0.3 : 0); // lazy swing on the off-beat 8ths

    if (s === 0) {
      chord.notes.forEach((m, i) => this.keys(midi(m), t + i * 0.03, this.stepLen * 15));
      this.bass(midi(chord.bass), t, this.stepLen * 7);
    }
    if (s === 10) this.bass(midi(chord.bass + (bar % 2 ? 7 : 12)), swung, this.stepLen * 5);

    if (bar >= this.drumsFrom) {
      // drums come in after two bars
      if (s === 0 || s === 10 || (s === 7 && bar % 2 === 1)) this.kick(s === 10 ? swung : t);
      if (s === 4 || s === 12) this.snare(t + 0.012);
      if (s % 2 === 0) this.hat(swung, s % 4 === 0 ? 0.05 : 0.028);
    }

    if (bar >= 1 && bar % 8 < 6 && s % 2 === 0 && Math.random() < (s % 4 === 0 ? 0.4 : 0.2)) {
      this.melody = Math.max(0, Math.min(SCALE.length - 1, this.melody + WALK[Math.floor(Math.random() * WALK.length)]));
      this.pluck(midi(SCALE[this.melody]), swung);
    }
  }

  private keys(f: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.02);
    g.gain.setTargetAtTime(0.03, t + 0.02, 0.7);
    g.gain.setTargetAtTime(0, t + dur, 0.35);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    const o1 = ctx.createOscillator();
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = f * 2;
    o2.detune.value = 5;
    const bell = ctx.createGain();
    bell.gain.value = 0.16;
    o1.connect(g);
    o2.connect(bell).connect(g);
    g.connect(lp);
    lp.connect(this.music);
    lp.connect(this.verb);
    o1.start(t);
    o2.start(t);
    o1.stop(t + dur + 2);
    o2.stop(t + dur + 2);
  }

  private bass(f: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.03);
    g.gain.setTargetAtTime(0.12, t + 0.03, 0.4);
    g.gain.setTargetAtTime(0, t + dur, 0.12);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.connect(lp).connect(g).connect(this.music);
    o.start(t);
    o.stop(t + dur + 1);
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(115, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    o.connect(g).connect(this.music);
    o.start(t);
    o.stop(t + 0.5);
  }

  private snare(t: number) {
    const ctx = this.ctx!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1700;
    bp.Q.value = 0.8;
    const g = this.envelope(t, 0.14, 0.002, 0.07);
    this.noiseHit(t, 0.4).connect(bp).connect(g);
    g.connect(this.music);
    g.connect(this.verb);
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.value = 190;
    body.connect(this.envelope(t, 0.06, 0.002, 0.04)).connect(this.music);
    body.start(t);
    body.stop(t + 0.3);
  }

  private hat(t: number, vol: number) {
    const ctx = this.ctx!;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7500;
    this.noiseHit(t, 0.15).connect(hp).connect(this.envelope(t, vol, 0.001, 0.025)).connect(this.music);
  }

  private pluck(f: number, t: number) {
    const ctx = this.ctx!;
    const g = this.envelope(t, 0.05, 0.005, 0.32);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.connect(lp).connect(g);
    g.connect(this.music);
    g.connect(this.verb);
    o.start(t);
    o.stop(t + 2.5);
  }
}
