export type ChessSoundKind =
  | "move"
  | "capture"
  | "castle"
  | "check"
  | "promote"
  | "gameEnd";

const SOUND_STORAGE_KEY = "chessuz_sound_enabled_v1";

let sharedCtx: AudioContext | null = null;
let cachedEnabled: boolean | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedCtx.state === "suspended") {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function isSoundEnabled(): boolean {
  if (cachedEnabled !== null) {
    return cachedEnabled;
  }
  if (typeof window === "undefined") {
    return true;
  }
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    cachedEnabled = raw === null ? true : raw === "1";
    return cachedEnabled;
  } catch {
    cachedEnabled = true;
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? "1" : "0");
  } catch {}
}

function playWoodTap(
  ctx: AudioContext,
  startAt: number,
  baseFreq: number,
  endFreq: number,
  gainPeak: number,
  duration: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = "triangle";
  osc.frequency.setValueAtTime(baseFreq, startAt);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startAt + duration);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(baseFreq * 2.8, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startAt);
  osc.stop(startAt + duration + 0.01);
}

function playTone(
  ctx: AudioContext,
  startAt: number,
  freq: number,
  gainPeak: number,
  duration: number,
  type: OscillatorType = "sine"
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startAt);
  osc.stop(startAt + duration + 0.01);
}

export function playChessSound(kind: ChessSoundKind): void {
  if (!isSoundEnabled()) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  const now = ctx.currentTime;

  switch (kind) {
    case "move":
      playWoodTap(ctx, now, 210, 95, 0.22, 0.068);
      break;
    case "capture":
      playWoodTap(ctx, now, 320, 115, 0.28, 0.055);
      playWoodTap(ctx, now + 0.022, 175, 72, 0.24, 0.085);
      break;
    case "castle":
      playWoodTap(ctx, now, 215, 96, 0.2, 0.062);
      playWoodTap(ctx, now + 0.072, 245, 108, 0.22, 0.068);
      break;
    case "check":
      playWoodTap(ctx, now, 250, 105, 0.22, 0.065);
      playTone(ctx, now + 0.015, 660, 0.12, 0.13, "sine");
      playTone(ctx, now + 0.08, 520, 0.09, 0.14, "sine");
      break;
    case "promote":
      playWoodTap(ctx, now, 240, 110, 0.2, 0.06);
      playTone(ctx, now + 0.02, 523.25, 0.11, 0.12, "sine");
      playTone(ctx, now + 0.09, 659.25, 0.12, 0.15, "sine");
      playTone(ctx, now + 0.16, 783.99, 0.12, 0.2, "sine");
      break;
    case "gameEnd":
      playTone(ctx, now, 440, 0.1, 0.22, "sine");
      playTone(ctx, now + 0.1, 554.37, 0.1, 0.24, "sine");
      playTone(ctx, now + 0.2, 659.25, 0.11, 0.32, "sine");
      break;
  }
}
