import type { AudioCueType } from '../types/nang.ts';

let sharedCtx: AudioContext | null = null;
let cueEnergy = 0;
let lastCueTimestamp = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function triggerVisualPulse(strength = 0.85): void {
  cueEnergy = Math.min(1.4, Math.max(cueEnergy, strength));
  lastCueTimestamp = performance.now();
}

export function getCueIntensity(): number {
  const elapsedSec = (performance.now() - lastCueTimestamp) / 1000;
  if (elapsedSec <= 0) return cueEnergy;
  const decayed = cueEnergy * Math.exp(-elapsedSec * 2.6);
  return decayed < 0.005 ? 0 : decayed;
}

interface ToneStep {
  freq: number;
  delay: number;
  duration: number;
  type: OscillatorType;
  gain: number;
  slideTo?: number;
}

const CUE_PATTERNS: Record<AudioCueType, ToneStep[]> = {
  create: [
    { freq: 523.25, delay: 0, duration: 0.14, type: 'sine', gain: 0.12 },
    { freq: 659.25, delay: 0.08, duration: 0.16, type: 'sine', gain: 0.12 },
    { freq: 783.99, delay: 0.16, duration: 0.28, type: 'triangle', gain: 0.13 },
  ],
  use: [
    { freq: 392.0, delay: 0, duration: 0.14, type: 'sine', gain: 0.11, slideTo: 587.33 },
    { freq: 587.33, delay: 0.11, duration: 0.24, type: 'triangle', gain: 0.11 },
  ],
  pin: [
    { freq: 987.77, delay: 0, duration: 0.18, type: 'sine', gain: 0.11 },
    { freq: 1479.98, delay: 0.05, duration: 0.24, type: 'sine', gain: 0.07 },
  ],
  list: [
    { freq: 523.25, delay: 0, duration: 0.09, type: 'sine', gain: 0.09 },
    { freq: 587.33, delay: 0.06, duration: 0.09, type: 'sine', gain: 0.09 },
    { freq: 659.25, delay: 0.12, duration: 0.09, type: 'sine', gain: 0.09 },
    { freq: 783.99, delay: 0.18, duration: 0.18, type: 'sine', gain: 0.1 },
  ],
  delete: [
    { freq: 440.0, delay: 0, duration: 0.11, type: 'triangle', gain: 0.1 },
    { freq: 311.13, delay: 0.09, duration: 0.2, type: 'sine', gain: 0.09 },
  ],
  remember: [
    { freq: 659.25, delay: 0, duration: 0.12, type: 'sine', gain: 0.1 },
    { freq: 880.0, delay: 0.09, duration: 0.24, type: 'sine', gain: 0.1 },
  ],
  visualizer: [
    { freq: 440.0, delay: 0, duration: 0.28, type: 'sine', gain: 0.08, slideTo: 554.37 },
    { freq: 659.25, delay: 0.06, duration: 0.3, type: 'triangle', gain: 0.07 },
  ],
  call_start: [
    { freq: 440.0, delay: 0, duration: 0.12, type: 'sine', gain: 0.11 },
    { freq: 554.37, delay: 0.09, duration: 0.12, type: 'sine', gain: 0.11 },
    { freq: 659.25, delay: 0.18, duration: 0.24, type: 'sine', gain: 0.12 },
  ],
  call_end: [
    { freq: 587.33, delay: 0, duration: 0.12, type: 'sine', gain: 0.1 },
    { freq: 392.0, delay: 0.1, duration: 0.22, type: 'sine', gain: 0.1 },
  ],
  command: [
    { freq: 740.0, delay: 0, duration: 0.1, type: 'sine', gain: 0.08 },
  ],
};

export function playAudioCue(type: AudioCueType, muted = false): void {
  triggerVisualPulse(type === 'visualizer' ? 1.15 : 0.9);
  if (muted) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const steps = CUE_PATTERNS[type] || CUE_PATTERNS.command;
  const now = ctx.currentTime;

  for (const step of steps) {
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = step.type;
    const startAt = now + step.delay;
    osc.frequency.setValueAtTime(step.freq, startAt);
    if (step.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(step.slideTo, startAt + step.duration);
    }

    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.linearRampToValueAtTime(step.gain, startAt + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startAt + step.duration);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(startAt);
    osc.stop(startAt + step.duration + 0.02);
  }
}
