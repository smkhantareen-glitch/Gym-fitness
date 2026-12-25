export type CheckInSoundCue = 'active' | 'warning' | 'blocked';

const SOUND_MUTE_KEY = 'yahya_checkin_sound_muted';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isCheckInSoundMuted(): boolean {
  try {
    return localStorage.getItem(SOUND_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setCheckInSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function playTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    frequency: number;
    startOffsetSec: number;
    durationSec: number;
    gain: number;
  }
): void {
  const now = ctx.currentTime + options.startOffsetSec;
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = options.type;
  osc.frequency.setValueAtTime(options.frequency, now);

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.exponentialRampToValueAtTime(options.gain, now + 0.015);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + options.durationSec);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + options.durationSec + 0.02);
}

/**
 * Plays lightweight Web Audio API feedback cues (zero external MP3 assets):
 *  - active:  soft ascending two-note chime
 *  - warning: clear double tone for Expired / Pending Due members
 *  - blocked: short low buzz for Suspended / Frozen / Archived members
 */
export function playCheckInSound(cue: CheckInSoundCue): void {
  if (isCheckInSoundMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (cue === 'active') {
      playTone(ctx, { type: 'sine', frequency: 587.33, startOffsetSec: 0, durationSec: 0.11, gain: 0.11 });
      playTone(ctx, { type: 'sine', frequency: 880, startOffsetSec: 0.09, durationSec: 0.16, gain: 0.12 });
      return;
    }

    if (cue === 'warning') {
      playTone(ctx, { type: 'triangle', frequency: 440, startOffsetSec: 0, durationSec: 0.12, gain: 0.13 });
      playTone(ctx, { type: 'triangle', frequency: 392, startOffsetSec: 0.15, durationSec: 0.15, gain: 0.13 });
      return;
    }

    // blocked
    playTone(ctx, { type: 'sawtooth', frequency: 145, startOffsetSec: 0, durationSec: 0.22, gain: 0.09 });
  } catch {
    // Gracefully ignore audio errors in headless or restricted environments
  }
}
