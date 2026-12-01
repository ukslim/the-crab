// The song for Crab Team!, played so the game knows exactly when each moment reaches the player's
// ears.
//
// Web Audio first: the mp3 is decoded up front and played from an AudioBuffer, so the song clock
// is the audio hardware's clock. getOutputTimestamp() maps it to performance.now() at the moment
// the sound leaves the device, which takes the output latency into account where the browser
// reports it. (An <audio> element's currentTime moves in coarse, irregular steps on phones, which is
// what made the game hard to sync there.) If Web Audio can't decode the file, it falls back to an
// <audio> element with a smoothed clock.
//
// Either way the clock is smoothed: a straight line through performance time, nudged towards the
// measured position each frame and reset if it is ever far off, so notes move evenly.

export interface SongPlayer {
  backend: 'webaudio' | 'element';
  ready: Promise<void>;
  isReady(): boolean;
  /** Call from a user gesture: lets the audio start (and plays through the iPhone's silent switch). */
  unlock(): void;
  /** Start at song time `from` (seconds; may be negative for a lead-in). */
  play(from: number): void;
  pause(): void;
  /** Stop and set the position (what timeAt reports until play). */
  cue(at: number): void;
  playing(): boolean;
  /** Song time (seconds) being heard at performance time p (seconds). */
  timeAt(p: number): number;
  /** Once per frame: refine the clock. */
  tick(p: number): void;
  setMuted(m: boolean): void;
  /** The tape slows to a stop over `sec` seconds. */
  tapeStop(sec: number): void;
  onEnded: () => void;
}

const VOLUME = 0.9;

/** A straight line of song time against performance time, kept close to a noisy measurement. */
export class Smooth {
  private a = 0;
  private p = 0;
  private ok = false;
  reset() { this.ok = false; }
  feed(p: number, measured: number, snap: number, gain: number) {
    if (!this.ok) { this.a = measured; this.p = p; this.ok = true; return; }
    const pred = this.at(p);
    const err = measured - pred;
    this.a = Math.abs(err) > snap ? measured : pred + err * gain;
    this.p = p;
  }
  at(p: number) { return this.a + (p - this.p); }
  get valid() { return this.ok; }
}

type AC = typeof AudioContext;

function webAudio(url: string): SongPlayer | null {
  const Ctor: AC | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext;
  if (!Ctor) return null;
  let ctx: AudioContext;
  try { ctx = new Ctor({ latencyHint: 'interactive' }); } catch { return null; }
  const gain = ctx.createGain();
  gain.gain.value = VOLUME;
  gain.connect(ctx.destination);
  let buf: AudioBuffer | null = null;
  let src: AudioBufferSourceNode | null = null;
  let startCtx = 0, startPos = 0, pos = 0, on = false, muted = false;
  const smooth = new Smooth();

  /** Song time being heard at performance time p, straight from the audio clock. */
  const measure = (p: number): number => {
    let heard: number;
    const ts = ctx.getOutputTimestamp?.();
    if (ts && ts.contextTime && ts.performanceTime) heard = ts.contextTime + (p * 1000 - ts.performanceTime) / 1000;
    else heard = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) + (p - performance.now() / 1000);
    return startPos + (heard - startCtx);
  };
  const stopSrc = () => {
    if (!src) return;
    const s = src;
    src = null;
    s.onended = null;
    try { s.stop(); } catch { /* not started */ }
    s.disconnect();
  };

  const player: SongPlayer = {
    backend: 'webaudio',
    ready: fetch(url)
      .then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
      .then(ab => new Promise<AudioBuffer>((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p) p.then(res, rej); }))
      .then(b => { buf = b; }),
    isReady: () => !!buf,
    unlock() {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      try { if (nav.audioSession) nav.audioSession.type = 'playback'; } catch { /* older browsers */ }
      if (ctx.state !== 'running') void ctx.resume();
    },
    play(from: number) {
      if (!buf) return;
      stopSrc();
      if (ctx.state !== 'running') void ctx.resume();
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.value = muted ? 0 : VOLUME;
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.connect(gain);
      const when = ctx.currentTime + 0.06;
      // A negative start is a lead-in of silence.
      if (from < 0) s.start(when - from, 0); else s.start(when, Math.min(from, buf.duration - 0.01));
      startCtx = when; startPos = from;
      s.onended = () => { if (src === s) { src = null; on = false; pos = buf!.duration; player.onEnded(); } };
      src = s; on = true;
      smooth.reset();
    },
    pause() {
      if (!on) return;
      pos = player.timeAt(performance.now() / 1000);
      on = false;
      stopSrc();
    },
    cue(at: number) { on = false; stopSrc(); pos = at; },
    playing: () => on,
    timeAt(p: number) {
      if (!on) return pos;
      return smooth.valid ? smooth.at(p) : measure(p);
    },
    tick(p: number) {
      if (on) smooth.feed(p, measure(p), 0.04, 0.1);
    },
    setMuted(m: boolean) {
      muted = m;
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.value = m ? 0 : VOLUME;
    },
    tapeStop(sec: number) {
      if (!src || !on) return;
      const t = ctx.currentTime;
      pos = player.timeAt(performance.now() / 1000);
      on = false;
      src.playbackRate.setValueAtTime(1, t);
      src.playbackRate.linearRampToValueAtTime(0.25, t + sec);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + sec);
      const s = src;
      s.onended = null;
      s.stop(t + sec + 0.05);
      src = null;
    },
    onEnded: () => {},
  };
  return player;
}

function element(url: string): SongPlayer {
  const audio = new Audio(url);
  audio.preload = 'auto';
  audio.volume = VOLUME;
  const smooth = new Smooth();
  let lastA = -1;
  const player: SongPlayer = {
    backend: 'element',
    ready: Promise.resolve(),
    isReady: () => true,
    unlock() { /* play() from the gesture does it */ },
    play(from: number) {
      audio.pause();
      audio.playbackRate = 1;
      audio.preservesPitch = true;
      audio.volume = VOLUME;
      audio.currentTime = Math.max(0, from);
      smooth.reset(); lastA = -1;
      void audio.play().catch(() => {});
    },
    pause() { audio.pause(); },
    cue(at: number) { audio.pause(); audio.currentTime = Math.max(0, at); smooth.reset(); },
    playing: () => !audio.paused && !audio.ended,
    timeAt(p: number) {
      if (audio.paused || !smooth.valid) return audio.currentTime;
      return smooth.at(p);
    },
    tick(p: number) {
      const a = audio.currentTime;
      if (audio.paused || audio.ended || a <= 0) { smooth.reset(); return; }
      // currentTime only means something when it changes.
      if (a !== lastA) { lastA = a; smooth.feed(p, a, 0.2, 0.08); }
    },
    setMuted(m: boolean) { audio.muted = m; },
    tapeStop(sec: number) {
      audio.preservesPitch = false;
      const t0 = performance.now();
      const slow = () => {
        const k = (performance.now() - t0) / (sec * 1000);
        if (k >= 1) { audio.pause(); audio.playbackRate = 1; return; }
        audio.playbackRate = Math.max(0.25, 1 - 0.75 * k);
        audio.volume = VOLUME * (1 - k);
        requestAnimationFrame(slow);
      };
      requestAnimationFrame(slow);
    },
    onEnded: () => {},
  };
  audio.addEventListener('ended', () => player.onEnded());
  return player;
}

/**
 * The song player: Web Audio, or an <audio> element if that can't be had. `?audio=element` forces
 * the fallback (for comparing).
 */
export function makeSongPlayer(url: string, forceElement = false): SongPlayer {
  const wa = forceElement ? null : webAudio(url);
  if (!wa) return element(url);
  // If decoding fails, quietly swap in the element player behind the same object.
  const facade: SongPlayer = { ...wa };
  const bind = (p: SongPlayer) => {
    for (const k of ['isReady', 'unlock', 'play', 'pause', 'cue', 'playing', 'timeAt', 'tick', 'setMuted', 'tapeStop'] as const) {
      (facade as unknown as Record<string, unknown>)[k] = (p[k] as (...a: unknown[]) => unknown).bind(p);
    }
    p.onEnded = () => facade.onEnded();
    facade.backend = p.backend;
  };
  bind(wa);
  facade.ready = wa.ready.catch(() => { bind(element(url)); });
  return facade;
}
