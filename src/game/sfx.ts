// Little synthesised sound effects (no files), mixed over the song.

let ac: AudioContext | null = null;
let out: GainNode | null = null;
export const sfxState = { muted: false };

/** Call from a user gesture (browsers only allow audio to start from one). */
export function initSfx() {
  try {
    if (!ac) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ac = new AC();
      out = ac.createGain();
      out.gain.value = 0.5;
      out.connect(ac.destination);
    }
    if (ac.state === 'suspended') void ac.resume();
  } catch { ac = null; }
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'triangle', vol = 0.3, slide?: number) {
  if (!ac || !out || sfxState.muted) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  found(combo: number) {
    const k = Math.pow(2, Math.min(combo, 6) / 12);
    tone(660 * k, 0, 0.1); tone(990 * k, 0.07, 0.18);
  },
  wrong() { tone(220, 0, 0.22, 'square', 0.12, 110); },
  crab() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.06, 0.16, 'square', 0.12)); },
  tick() { tone(1400, 0, 0.04, 'sine', 0.15); },
  over() { [784, 659, 523, 392].forEach((f, i) => tone(f, i * 0.12, 0.25, 'triangle', 0.25)); },
};
