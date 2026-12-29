import {LayerVariant} from '../types/soundscape';
import {AudioBufferBank} from './buffers';

export interface WaveEventState {
  startTime: number;
  duration: number;
  peakRatio: number;
  amplitude: number;
  panStart: number;
  panEnd: number;
  plunged: boolean;
}

export interface ThunderSpawnResult {
  flashStrength: number;
  start: number;
  distKm: number;
}

export interface FoghornSpawnResult {
  dur: number;
}

export interface SporadicTracker {
  track(source: AudioScheduledSourceNode, onEnded: () => void): void;
}

function randomBufferOffset(buffer: AudioBuffer, minTailSec = 0.25): number {
  const maxStart = Math.max(0, buffer.duration - minTailSec);
  return maxStart > 0 ? Math.random() * maxStart : 0;
}

function bindScheduledCleanup(
  source: AudioScheduledSourceNode,
  onEnded: () => void,
  tracker?: SporadicTracker,
): void {
  if (tracker) {
    tracker.track(source, onEnded);
  } else {
    source.onended = onEnded;
  }
}

/**
 * Layer 3 of the 6-Layer Hydro-Acoustic Ocean Wave Engine:
 * Synthesizes plunging air-tube organ-pipe resonance (48-78Hz), falling-lip water slam (~100Hz),
 * and Deane-Stokes cavity-collapse bubble plume burst (~300Hz) with +/-8 dB natural variation.
 */
export function spawnPlungingWaveCrash(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  wave: WaveEventState,
  intensity: number,
  variant: LayerVariant,
  tracker?: SporadicTracker,
): void {
  const isSpilling = variant === 'b';
  const isRocky = variant === 'd';
  const powerVar = 0.52 + Math.random() * 0.85; // Natural +/-8 dB crash-to-crash variation
  const strength = Math.min(
    1.25,
    wave.amplitude * (0.06 + Math.pow(intensity, 0.85) * 1.2) * powerVar,
  );

  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(wave.panStart, time);
  panner.pan.linearRampToValueAtTime(
    isRocky ? wave.panStart * 0.7 + wave.panEnd * 0.3 : wave.panEnd,
    time + (isRocky ? 1.1 : 1.5) + Math.random() * 1.0,
  );
  panner.connect(destination);

  let pending = isRocky ? 4 : 2;
  const releasePanner = () => {
    pending--;
    if (pending <= 0) {
      panner.disconnect();
    }
  };

  // 1. Sub-bass Air-Tube Organ-Pipe Burst (or steep hydraulic cliff slam for Rocky Surge 'd')
  const subSrc = ctx.createBufferSource();
  subSrc.buffer = buffers.brownA;
  const subLp = ctx.createBiquadFilter();
  subLp.type = 'lowpass';
  subLp.frequency.value = (isRocky ? 260 : 220) + intensity * 95;
  subLp.Q.value = 0.6;

  const tubePeak = ctx.createBiquadFilter();
  tubePeak.type = 'peaking';
  tubePeak.frequency.value = isRocky ? 44 + Math.random() * 24 : 50 + Math.random() * 28;
  tubePeak.Q.value = isRocky ? 2.1 : 1.8;
  tubePeak.gain.value = isSpilling ? 3.0 : isRocky ? 6.5 : 5.5;

  const lipPeak = ctx.createBiquadFilter();
  lipPeak.type = 'peaking';
  lipPeak.frequency.value = isRocky ? 125 + Math.random() * 48 : 96 + Math.random() * 20;
  lipPeak.Q.value = isRocky ? 1.7 : 1.4;
  lipPeak.gain.value = isSpilling ? 1.8 : isRocky ? 4.6 : 3.5;

  const subGain = ctx.createGain();
  const subDur = (isSpilling ? 1.1 : isRocky ? 0.85 : 0.75) + Math.random() * 0.55;
  const subPeakAmp = strength * (isSpilling ? 0.2 : isRocky ? 0.42 : 0.34);
  const subAttack = isSpilling ? 0.22 : isRocky ? 0.058 : 0.11;
  subGain.gain.setValueAtTime(0.0001, time);
  subGain.gain.linearRampToValueAtTime(subPeakAmp, time + subAttack);
  subGain.gain.exponentialRampToValueAtTime(0.0001, time + subDur);

  subSrc.connect(subLp);
  subLp.connect(tubePeak);
  tubePeak.connect(lipPeak);
  lipPeak.connect(subGain);
  subGain.connect(panner);
  bindScheduledCleanup(
    subSrc,
    () => {
      subSrc.disconnect();
      subLp.disconnect();
      tubePeak.disconnect();
      lipPeak.disconnect();
      subGain.disconnect();
      releasePanner();
    },
    tracker,
  );
  subSrc.start(time, randomBufferOffset(buffers.brownA, subDur + 0.15), subDur + 0.08);

  // 2. Deane-Stokes ~300 Hz Cavity-Collapse Bubble Plume Burst (appears right after impact)
  const cavOnset = time + (isRocky ? 0.055 : 0.08);
  const cavSrc = ctx.createBufferSource();
  cavSrc.buffer = buffers.pinkA;
  const cavBp = ctx.createBiquadFilter();
  cavBp.type = 'bandpass';
  cavBp.frequency.value = (isRocky ? 235 : 265) + Math.random() * 85;
  cavBp.Q.value = 0.88; // Low-Q broad bubble cloud roar, never whistly
  const cavGain = ctx.createGain();
  const cavDur = (isRocky ? 0.8 : 0.95) + Math.random() * 0.75;
  const cavPeakAmp = strength * (isSpilling ? 0.19 : isRocky ? 0.28 : 0.25);
  cavGain.gain.setValueAtTime(0.0001, cavOnset);
  cavGain.gain.linearRampToValueAtTime(cavPeakAmp, cavOnset + (isRocky ? 0.1 : 0.16));
  cavGain.gain.exponentialRampToValueAtTime(0.0001, cavOnset + cavDur);

  cavSrc.connect(cavBp);
  cavBp.connect(cavGain);
  cavGain.connect(panner);
  bindScheduledCleanup(
    cavSrc,
    () => {
      cavSrc.disconnect();
      cavBp.disconnect();
      cavGain.disconnect();
      releasePanner();
    },
    tracker,
  );
  cavSrc.start(cavOnset, randomBufferOffset(buffers.pinkA, cavDur + 0.15), cavDur + 0.08);

  if (isRocky) {
    // 3. Rocky Surge Upward Spray Plume (shoots up cliff face and rains back down)
    const plumeOnset = time + 0.09;
    const plumeDur = 1.15 + Math.random() * 0.7;
    const plumeSrc = ctx.createBufferSource();
    plumeSrc.buffer = buffers.pinkB;
    const plumeBp = ctx.createBiquadFilter();
    plumeBp.type = 'bandpass';
    plumeBp.frequency.setValueAtTime(1450 + Math.random() * 450, plumeOnset);
    plumeBp.frequency.exponentialRampToValueAtTime(3600 + intensity * 1200, plumeOnset + 0.28);
    plumeBp.frequency.exponentialRampToValueAtTime(1150, plumeOnset + plumeDur);
    plumeBp.Q.value = 0.75;
    const plumeGain = ctx.createGain();
    plumeGain.gain.setValueAtTime(0.0001, plumeOnset);
    plumeGain.gain.linearRampToValueAtTime(strength * (0.14 + intensity * 0.1), plumeOnset + 0.14);
    plumeGain.gain.exponentialRampToValueAtTime(0.0001, plumeOnset + plumeDur);

    plumeSrc.connect(plumeBp);
    plumeBp.connect(plumeGain);
    plumeGain.connect(panner);
    bindScheduledCleanup(
      plumeSrc,
      () => {
        plumeSrc.disconnect();
        plumeBp.disconnect();
        plumeGain.disconnect();
        releasePanner();
      },
      tracker,
    );
    plumeSrc.start(plumeOnset, randomBufferOffset(buffers.pinkB, plumeDur + 0.15), plumeDur + 0.08);

    // 4. Hollow Stone-Wall Rebound Slap (delayed reflection off cliff/breakwater face)
    const rebOnset = time + 0.28 + Math.random() * 0.18;
    const rebDur = 0.65 + Math.random() * 0.4;
    const rebSrc = ctx.createBufferSource();
    rebSrc.buffer = buffers.brownB;
    const rebBp = ctx.createBiquadFilter();
    rebBp.type = 'bandpass';
    rebBp.frequency.value = 145 + Math.random() * 75;
    rebBp.Q.value = 1.3;
    const rebGain = ctx.createGain();
    rebGain.gain.setValueAtTime(0.0001, rebOnset);
    rebGain.gain.linearRampToValueAtTime(strength * 0.22, rebOnset + 0.09);
    rebGain.gain.exponentialRampToValueAtTime(0.0001, rebOnset + rebDur);

    rebSrc.connect(rebBp);
    rebBp.connect(rebGain);
    rebGain.connect(panner);
    bindScheduledCleanup(
      rebSrc,
      () => {
        rebSrc.disconnect();
        rebBp.disconnect();
        rebGain.disconnect();
        releasePanner();
      },
      tracker,
    );
    rebSrc.start(rebOnset, randomBufferOffset(buffers.brownB, rebDur + 0.15), rebDur + 0.08);
  }
}

/**
 * Harbor Lapping (Variant C): intimate, non-breaking water slosh & hollow piling slap
 * with subtle rising-pitch Minnaert water glug in a sheltered harbor or cove.
 */
export function spawnHarborLapSlap(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  wave: WaveEventState,
  intensity: number,
  tracker?: SporadicTracker,
): void {
  const strength = Math.min(1.15, wave.amplitude * (0.48 + intensity * 0.55) * (0.65 + Math.random() * 0.7));
  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(wave.panStart, time);
  panner.pan.linearRampToValueAtTime(wave.panEnd, time + 0.55);
  panner.connect(destination);

  const hasGlug = Math.random() < 0.65;
  let pending = hasGlug ? 3 : 2;
  const releasePanner = () => {
    pending--;
    if (pending <= 0) panner.disconnect();
  };

  // 1. Hollow piling / rock waterline slap (160-340 Hz body)
  const bodyDur = 0.34 + Math.random() * 0.32;
  const bodySrc = ctx.createBufferSource();
  bodySrc.buffer = buffers.brownA;
  const bodyBp = ctx.createBiquadFilter();
  bodyBp.type = 'bandpass';
  bodyBp.frequency.value = 165 + Math.random() * 175;
  bodyBp.Q.value = 1.65;
  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.linearRampToValueAtTime(strength * 0.28, time + 0.045);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + bodyDur);

  bodySrc.connect(bodyBp);
  bodyBp.connect(bodyGain);
  bodyGain.connect(panner);
  bindScheduledCleanup(
    bodySrc,
    () => {
      bodySrc.disconnect();
      bodyBp.disconnect();
      bodyGain.disconnect();
      releasePanner();
    },
    tracker,
  );
  bodySrc.start(time, randomBufferOffset(buffers.brownA, bodyDur + 0.1), bodyDur + 0.05);

  // 2. Soft liquid slosh wash (680-1600 Hz, gentle and non-hissy)
  const sloshOnset = time + 0.02;
  const sloshDur = 0.24 + Math.random() * 0.26;
  const sloshSrc = ctx.createBufferSource();
  sloshSrc.buffer = buffers.pinkA;
  const sloshBp = ctx.createBiquadFilter();
  sloshBp.type = 'bandpass';
  sloshBp.frequency.setValueAtTime(1150 + Math.random() * 550, sloshOnset);
  sloshBp.frequency.exponentialRampToValueAtTime(620 + Math.random() * 260, sloshOnset + sloshDur);
  sloshBp.Q.value = 1.15;
  const sloshGain = ctx.createGain();
  sloshGain.gain.setValueAtTime(0.0001, sloshOnset);
  sloshGain.gain.linearRampToValueAtTime(strength * 0.11, sloshOnset + 0.032);
  sloshGain.gain.exponentialRampToValueAtTime(0.0001, sloshOnset + sloshDur);

  sloshSrc.connect(sloshBp);
  sloshBp.connect(sloshGain);
  sloshGain.connect(panner);
  bindScheduledCleanup(
    sloshSrc,
    () => {
      sloshSrc.disconnect();
      sloshBp.disconnect();
      sloshGain.disconnect();
      releasePanner();
    },
    tracker,
  );
  sloshSrc.start(sloshOnset, randomBufferOffset(buffers.pinkA, sloshDur + 0.1), sloshDur + 0.05);

  // 3. Subtle rising-pitch Minnaert water-glug resonant bubble chirp
  if (hasGlug) {
    const glugOnset = time + 0.03 + Math.random() * 0.06;
    const glugDur = 0.065 + Math.random() * 0.055;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = 250 + Math.random() * 210;
    osc.frequency.setValueAtTime(f0, glugOnset);
    osc.frequency.exponentialRampToValueAtTime(f0 * (1.42 + Math.random() * 0.32), glugOnset + glugDur);
    const glugGain = ctx.createGain();
    glugGain.gain.setValueAtTime(0.0001, glugOnset);
    glugGain.gain.linearRampToValueAtTime(strength * 0.045, glugOnset + 0.012);
    glugGain.gain.exponentialRampToValueAtTime(0.0001, glugOnset + glugDur);

    osc.connect(glugGain);
    glugGain.connect(panner);
    bindScheduledCleanup(
      osc,
      () => {
        osc.disconnect();
        glugGain.disconnect();
        releasePanner();
      },
      tracker,
    );
    osc.start(glugOnset);
    osc.stop(glugOnset + glugDur + 0.02);
  }
}

/**
 * Open Sea / Hull Wash (Variant F): offshore waterline slap against a vessel hull
 * paired with a silky bow-wake hiss sliding aft across the stereo field.
 */
export function spawnHullChopSlap(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  wave: WaveEventState,
  intensity: number,
  tracker?: SporadicTracker,
): void {
  const strength = Math.min(1.15, wave.amplitude * (0.45 + intensity * 0.58) * (0.65 + Math.random() * 0.65));
  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(wave.panStart, time);
  panner.pan.linearRampToValueAtTime(wave.panEnd, time + 0.85);
  panner.connect(destination);

  let pending = 2;
  const releasePanner = () => {
    pending--;
    if (pending <= 0) panner.disconnect();
  };

  // 1. Warm hull-damped waterline thump (wood/fiberglass resonance 125-210 Hz)
  const hullDur = 0.32 + Math.random() * 0.28;
  const hullSrc = ctx.createBufferSource();
  hullSrc.buffer = buffers.brownB;
  const hullLp = ctx.createBiquadFilter();
  hullLp.type = 'lowpass';
  hullLp.frequency.value = 260 + intensity * 90;
  hullLp.Q.value = 0.7;
  const hullRes = ctx.createBiquadFilter();
  hullRes.type = 'peaking';
  hullRes.frequency.value = 135 + Math.random() * 75;
  hullRes.Q.value = 2.1;
  hullRes.gain.value = 4.2;
  const hullGain = ctx.createGain();
  hullGain.gain.setValueAtTime(0.0001, time);
  hullGain.gain.linearRampToValueAtTime(strength * 0.26, time + 0.038);
  hullGain.gain.exponentialRampToValueAtTime(0.0001, time + hullDur);

  hullSrc.connect(hullLp);
  hullLp.connect(hullRes);
  hullRes.connect(hullGain);
  hullGain.connect(panner);
  bindScheduledCleanup(
    hullSrc,
    () => {
      hullSrc.disconnect();
      hullLp.disconnect();
      hullRes.disconnect();
      hullGain.disconnect();
      releasePanner();
    },
    tracker,
  );
  hullSrc.start(time, randomBufferOffset(buffers.brownB, hullDur + 0.1), hullDur + 0.05);

  // 2. Silky bow-wake hiss sliding past the hull (950-2400 Hz)
  const wakeOnset = time + 0.04;
  const wakeDur = 0.45 + Math.random() * 0.55;
  const wakeSrc = ctx.createBufferSource();
  wakeSrc.buffer = buffers.pinkB;
  const wakeBp = ctx.createBiquadFilter();
  wakeBp.type = 'bandpass';
  wakeBp.frequency.setValueAtTime(1650 + Math.random() * 650, wakeOnset);
  wakeBp.frequency.exponentialRampToValueAtTime(880 + Math.random() * 280, wakeOnset + wakeDur);
  wakeBp.Q.value = 0.9;
  const wakeGain = ctx.createGain();
  wakeGain.gain.setValueAtTime(0.0001, wakeOnset);
  wakeGain.gain.linearRampToValueAtTime(strength * (0.095 + intensity * 0.065), wakeOnset + 0.07);
  wakeGain.gain.exponentialRampToValueAtTime(0.0001, wakeOnset + wakeDur);

  wakeSrc.connect(wakeBp);
  wakeBp.connect(wakeGain);
  wakeGain.connect(panner);
  bindScheduledCleanup(
    wakeSrc,
    () => {
      wakeSrc.disconnect();
      wakeBp.disconnect();
      wakeGain.disconnect();
      releasePanner();
    },
    tracker,
  );
  wakeSrc.start(wakeOnset, randomBufferOffset(buffers.pinkB, wakeDur + 0.1), wakeDur + 0.05);
}

/**
 * Layer 3 of the Physical Rain Engine:
 * Surface-material-aware foreground droplet impacts (Open Shower, Broadleaf Canopy, Farnell Wood Deck).
 */
export function spawnRainSurfaceImpact(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  rainOutGain: AudioNode,
  woodInput: AudioNode,
  time: number,
  intensity: number,
  variant: LayerVariant,
): void {
  const pan = (Math.random() - 0.5) * 1.55;

  // Variant C: Wood Deck & Shelter -> excite persistent Farnell 5-band wood modal resonator bank
  if (variant === 'c') {
    const src = ctx.createBufferSource();
    src.buffer = buffers.white;
    const tapGain = ctx.createGain();
    const peak = (0.09 + Math.random() * 0.16) * (0.7 + intensity * 0.45);
    tapGain.gain.setValueAtTime(0.0001, time);
    tapGain.gain.linearRampToValueAtTime(peak, time + 0.0015);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.007 + Math.random() * 0.006);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    src.connect(tapGain);
    tapGain.connect(panner);
    panner.connect(woodInput);
    src.onended = () => {
      src.disconnect();
      tapGain.disconnect();
      panner.disconnect();
    };
    src.start(time, randomBufferOffset(buffers.white, 0.05), 0.02);
    return;
  }

  // Variant B: Broadleaf Canopy & Foliage -> crisp leaf flutter taps + coalesced heavy runoff drips
  if (variant === 'b') {
    const isHeavyDrip = Math.random() < 0.24;
    const src = ctx.createBufferSource();
    src.buffer = buffers.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const g = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      g.disconnect();
      panner.disconnect();
    };

    if (isHeavyDrip) {
      bp.frequency.value = 360 + Math.random() * 500;
      bp.Q.value = 3.2;
      const dur = 0.032 + Math.random() * 0.025;
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(0.085 + Math.random() * 0.08, time + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(panner);
      panner.connect(rainOutGain);
      src.start(time, randomBufferOffset(buffers.white, dur + 0.05), dur + 0.01);
    } else {
      bp.frequency.value = 2200 + Math.random() * 4600;
      bp.Q.value = 2.4;
      const dur = 0.012 + Math.random() * 0.014;
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(
        (0.035 + Math.random() * 0.05) * (0.8 + intensity * 0.35),
        time + 0.002,
      );
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(panner);
      panner.connect(rainOutGain);
      src.start(time, randomBufferOffset(buffers.white, dur + 0.05), dur + 0.01);
    }
    return;
  }

  // Variant A: Open Shower -> neutral coastal rainfall patter over wet ground/stone
  const src = ctx.createBufferSource();
  src.buffer = buffers.white;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1850 + Math.random() * 3400;
  bp.Q.value = 1.6 + Math.random() * 1.3;

  const g = ctx.createGain();
  const dur = 0.01 + Math.random() * 0.016;
  const peak = (0.032 + Math.random() * 0.048) * (0.95 - intensity * 0.15);
  g.gain.setValueAtTime(0.0001, time);
  g.gain.linearRampToValueAtTime(peak, time + 0.0018);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;

  src.connect(bp);
  bp.connect(g);
  g.connect(panner);
  panner.connect(rainOutGain);
  src.onended = () => {
    src.disconnect();
    bp.disconnect();
    g.disconnect();
    panner.disconnect();
  };
  src.start(time, randomBufferOffset(buffers.white, dur + 0.05), dur + 0.01);
}

/**
 * Dedicated Foreground Rain Puddle Droplet Synthesizer:
 * - Variant A (Tide Pool): crisp resonant standing-water bandpass plinks
 * - Variant B (Deep Puddles): hollow rising-pitch Minnaert water blops
 * - Variant C (Eaves & Drips): prominent heavy hanging drops splashing into shallow water
 */
export function spawnPuddleDrop(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  intensity: number,
  variant: LayerVariant,
): void {
  const pan = (Math.random() - 0.5) * 1.6;

  if (variant === 'b' || variant === 'c') {
    const isEaves = variant === 'c';
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(destination);

    let pending = isEaves ? 2 : 1;
    const releasePanner = () => {
      pending--;
      if (pending <= 0) {
        panner.disconnect();
      }
    };

    // Rising-pitch Minnaert cavity blop oscillator
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const fStart = isEaves ? 760 + Math.random() * 1150 : 440 + Math.random() * 680;
    const dur = isEaves ? 0.036 + Math.random() * 0.038 : 0.028 + Math.random() * 0.036;
    const riseRatio = isEaves ? 1.32 + Math.random() * 0.12 : 1.2 + Math.random() * 0.14;
    osc.frequency.setValueAtTime(fStart, time);
    osc.frequency.exponentialRampToValueAtTime(fStart * riseRatio, time + dur);

    const g = ctx.createGain();
    const peak =
      (isEaves ? 0.075 + Math.random() * 0.095 : 0.052 + Math.random() * 0.068) *
      (1.05 - intensity * 0.18);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.0025);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(g);
    g.connect(panner);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      releasePanner();
    };
    osc.start(time);
    osc.stop(time + dur + 0.006);

    // Crisp dipole surface snap right at drop entry for Eaves & Drips
    if (isEaves) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = buffers.white;
      const clickBp = ctx.createBiquadFilter();
      clickBp.type = 'bandpass';
      clickBp.frequency.value = 2200 + Math.random() * 2600;
      clickBp.Q.value = 3.2;
      const clickG = ctx.createGain();
      clickG.gain.setValueAtTime(0.0001, time);
      clickG.gain.linearRampToValueAtTime(peak * 0.85, time + 0.0012);
      clickG.gain.exponentialRampToValueAtTime(0.0001, time + 0.011);

      clickSrc.connect(clickBp);
      clickBp.connect(clickG);
      clickG.connect(panner);
      clickSrc.onended = () => {
        clickSrc.disconnect();
        clickBp.disconnect();
        clickG.disconnect();
        releasePanner();
      };
      clickSrc.start(time, randomBufferOffset(buffers.white, 0.05), 0.018);
    }
    return;
  }

  // Variant A (Tide Pool): crisp resonant water-on-water plink (1.3-4.6kHz, Q=7-16, 18-50ms)
  const src = ctx.createBufferSource();
  src.buffer = buffers.white;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1350 + Math.random() * 3300;
  bp.Q.value = 7 + Math.random() * 9;

  const g = ctx.createGain();
  const dur = 0.018 + Math.random() * 0.032;
  const peak = (0.048 + Math.random() * 0.075) * (1.05 - intensity * 0.22);
  g.gain.setValueAtTime(0.0001, time);
  g.gain.linearRampToValueAtTime(peak, time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;

  src.connect(bp);
  bp.connect(g);
  g.connect(panner);
  panner.connect(destination);
  src.onended = () => {
    src.disconnect();
    bp.disconnect();
    g.disconnect();
    panner.disconnect();
  };
  src.start(time, randomBufferOffset(buffers.white, dur + 0.05), dur + 0.01);
}

/** Fallback pebble click cluster when the coastal actors AudioWorklet is unavailable. */
export function spawnPebbleCluster(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  intensity: number,
  drive: number,
  variant: LayerVariant,
): void {
  const count =
    variant === 'c'
      ? 2 + Math.floor(Math.random() * (2 + intensity * 3))
      : 2 + Math.floor(Math.random() * (3 + intensity * 4));

  for (let i = 0; i < count; i++) {
    const onset = time + Math.random() * 0.16;
    const src = ctx.createBufferSource();
    src.buffer = buffers.white;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    if (variant === 'c') {
      filter.frequency.value = (420 + Math.random() * 780) * (1.12 - intensity * 0.28);
      filter.Q.value = 4.6 + Math.random() * 3.2;
    } else if (variant === 'b') {
      filter.frequency.value = (680 + Math.random() * 1250) * (1.15 - intensity * 0.32);
      filter.Q.value = 5.0 + Math.random() * 3.8;
    } else {
      filter.frequency.value = (920 + Math.random() * 1700) * (1.15 - intensity * 0.35);
      filter.Q.value = 3.6 + Math.random() * 3.4;
    }

    const gain = ctx.createGain();
    const dur =
      (variant === 'c' ? 0.028 : variant === 'b' ? 0.022 : 0.016) + Math.random() * 0.032;
    const peak = (0.045 + Math.random() * 0.095) * drive * (0.58 + intensity * 0.72);
    gain.gain.setValueAtTime(0.0001, onset);
    gain.gain.linearRampToValueAtTime(peak, onset + 0.0035);
    gain.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

    const pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.1;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(destination);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      pan.disconnect();
    };

    src.start(onset, randomBufferOffset(buffers.white, dur + 0.05), dur + 0.01);
  }
}

/**
 * 4-Stage Physically Grounded Coastal Thunder Synthesizer
 * (Fineberg, Walters & Reiss AES 2022 + A. A. Few 1969 weak-shock N-wave broadening
 * + 3D tortuous channel polyline + coastal marine temperature-inversion ducting).
 */
export function spawnThunderEvent(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  intensity: number,
  variant: LayerVariant,
  tracker?: SporadicTracker,
): ThunderSpawnResult {
  const distKm =
    variant === 'b'
      ? Math.max(0.22, 1.35 - intensity * 0.98 + (Math.random() - 0.5) * 0.25)
      : variant === 'c'
        ? 5.2 + (1 - intensity) * 6.2 + Math.random() * 2.5
        : Math.max(0.45, 3.6 - intensity * 2.75 + (Math.random() - 0.5) * 0.7);

  const flashStrength = Math.min(
    1,
    (variant === 'c' ? 0.22 : variant === 'b' ? 0.52 : 0.36) +
      intensity * 0.52 * Math.max(0.35, 1.1 - distKm * 0.07),
  );

  const arrivalDelay = variant === 'b' ? 0.08 : Math.min(1.45, 0.14 + distKm * 0.14);
  const start = time + arrivalDelay;
  const basePan = (Math.random() - 0.5) * (distKm > 4 ? 0.75 : 1.15);

  const isoCrackLp = Math.max(220, Math.min(6200, 5600 * Math.exp(-distKm * 0.52)));
  // Few (1969) weak-shock N-wave period broadening: tau(r) = tau0 * (r / R_c)^(1/4)
  const tauMs = Math.max(6.5, Math.min(26, 8.0 * Math.pow(Math.max(0.18, distKm) / 0.2, 0.25)));
  const shockRate = Math.max(0.3, Math.min(1.25, 8.0 / tauMs));

  // --- STAGE 1A: Pre-Strike Electrical Leader Crackle (close flashes < 1.15-1.45 km) ---
  if (variant !== 'c' && (distKm < 1.15 || (variant === 'b' && distKm < 1.45))) {
    const prePanner = ctx.createStereoPanner();
    prePanner.pan.value = basePan;
    prePanner.connect(destination);

    const crackles = 4 + Math.floor(Math.random() * 4);
    const leaderSpan = 0.025 + Math.random() * 0.095;
    const leaderDistScale = Math.max(0.25, 1.25 - distKm * 0.65);
    let pendingCrackles = crackles;

    for (let c = 0; c < crackles; c++) {
      const onset = Math.max(time + 0.008, start - leaderSpan + (c / crackles) * leaderSpan * 0.92);
      const src = ctx.createBufferSource();
      src.buffer = buffers.white;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200 + Math.random() * 5600;
      bp.Q.value = 2.2 + Math.random() * 2.4;
      const g = ctx.createGain();
      const peak = (0.09 + Math.random() * 0.14) * leaderDistScale * (0.65 + intensity * 0.5);
      g.gain.setValueAtTime(0.0001, onset);
      g.gain.linearRampToValueAtTime(peak, onset + 0.0014);
      g.gain.exponentialRampToValueAtTime(0.0001, onset + 0.012 + Math.random() * 0.014);

      src.connect(bp);
      bp.connect(g);
      g.connect(prePanner);
      bindScheduledCleanup(
        src,
        () => {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
          pendingCrackles--;
          if (pendingCrackles <= 0) prePanner.disconnect();
        },
        tracker,
      );
      src.start(onset, randomBufferOffset(buffers.white, 0.08), 0.036);
    }
  }

  // --- STAGE 1B: Physical N-Wave Primary Claps & Broadband Ripping Crack ---
  // Empirical lightning flash structure: dominant primary clap (>40% peak amplitude, ~102 Hz core),
  // optional rapid return-stroke snap (55-140 ms), and optional second broadside clap (0.85-2.25 s).
  const claps: Array<{offset: number; scale: number; freqMult: number}> = [
    {offset: 0, scale: 1.0, freqMult: 1.0},
  ];
  if (variant !== 'c' && Math.random() < (variant === 'b' ? 0.65 : 0.48) * (0.65 + intensity * 0.45)) {
    claps.push({
      offset: 0.055 + Math.random() * 0.085,
      scale: 0.62,
      freqMult: 0.88,
    });
  }
  if (variant !== 'c' && Math.random() < 0.48) {
    claps.push({
      offset: 0.85 + Math.random() * 1.4,
      scale: 0.68,
      freqMult: 0.78,
    });
  }

  const shockDistScale = Math.max(0.32, Math.min(1.18, 1.18 - distKm * 0.14));
  for (let ci = 0; ci < claps.length; ci++) {
    const clap = claps[ci];
    const onset = start + clap.offset;
    const clapPan = Math.max(-0.85, Math.min(0.85, basePan + (Math.random() - 0.5) * 0.14));

    // 1. Wright-Medendorp / Few N-wave shock impulse stretched by playbackRate = 8.0 / tauMs
    const shockSrc = ctx.createBufferSource();
    shockSrc.buffer = buffers.thunderShock;
    const rate = Math.max(0.28, shockRate * (0.93 + Math.random() * 0.14) * clap.freqMult);
    shockSrc.playbackRate.setValueAtTime(rate, onset);

    const shockHp = ctx.createBiquadFilter();
    shockHp.type = 'highpass';
    shockHp.frequency.value = 30;
    shockHp.Q.value = 0.707;

    const clapBody = ctx.createBiquadFilter();
    clapBody.type = 'peaking';
    clapBody.frequency.value = Math.max(58, (102 + (Math.random() - 0.5) * 44) * clap.freqMult);
    clapBody.Q.value = 1.1;
    clapBody.gain.value = 4.5;

    const shockLp = ctx.createBiquadFilter();
    shockLp.type = 'lowpass';
    shockLp.frequency.value = Math.max(150, Math.min(6400, isoCrackLp * 1.15 * clap.freqMult));
    shockLp.Q.value = 0.65;

    const shockDrive = ctx.createWaveShaper();
    shockDrive.curve = buffers.brassCurve;

    const shockGain = ctx.createGain();
    const shockPeak =
      (variant === 'b' ? 0.96 : variant === 'c' ? 0.34 : 0.76) *
      (0.65 + intensity * 0.52) *
      clap.scale *
      shockDistScale;
    const playDur = buffers.thunderShock.duration / rate;
    shockGain.gain.setValueAtTime(0.0001, onset);
    shockGain.gain.linearRampToValueAtTime(shockPeak, onset + 0.0012);
    shockGain.gain.setValueAtTime(shockPeak, onset + Math.max(0.005, playDur * 0.85));
    shockGain.gain.exponentialRampToValueAtTime(0.0001, onset + playDur + 0.02);

    const shockPan = ctx.createStereoPanner();
    shockPan.pan.value = clapPan;

    shockSrc.connect(shockHp);
    shockHp.connect(clapBody);
    clapBody.connect(shockLp);
    shockLp.connect(shockDrive);
    shockDrive.connect(shockGain);
    shockGain.connect(shockPan);
    shockPan.connect(destination);
    bindScheduledCleanup(
      shockSrc,
      () => {
        shockSrc.disconnect();
        shockHp.disconnect();
        clapBody.disconnect();
        shockLp.disconnect();
        shockDrive.disconnect();
        shockGain.disconnect();
        shockPan.disconnect();
      },
      tracker,
    );
    shockSrc.start(onset);

    // 2. Broadband ripping crack & downward-sweeping shock clap tail (250 Hz - 6 kHz close)
    if (distKm < 5.2 && variant !== 'c') {
      const src = ctx.createBufferSource();
      src.buffer = ci === 0 ? buffers.white : buffers.pinkA;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 140;
      hp.Q.value = 0.707;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const fcStart = Math.max(
        260,
        Math.min(6000, isoCrackLp * (variant === 'b' ? 1.05 : 0.85) * clap.freqMult),
      );
      const sweepDur = 0.48 + Math.random() * 0.26;
      lp.frequency.setValueAtTime(fcStart, onset);
      lp.frequency.exponentialRampToValueAtTime(Math.max(115, fcStart * 0.16), onset + sweepDur);
      lp.Q.value = 0.72;

      const midPeak = ctx.createBiquadFilter();
      midPeak.type = 'peaking';
      midPeak.frequency.value = (260 + Math.random() * 160) * clap.freqMult;
      midPeak.Q.value = 0.9;
      midPeak.gain.value = 3.5;

      const g = ctx.createGain();
      const clapPeak =
        (variant === 'b' ? 0.62 : 0.42) *
        clap.scale *
        (0.62 + intensity * 0.56) *
        Math.max(0.28, 1.15 - distKm * 0.18);
      const dur = 0.42 + Math.random() * 0.42;
      const attack = distKm < 1.0 ? 0.003 : distKm < 2.2 ? 0.009 : 0.018;
      g.gain.setValueAtTime(0.0001, onset);
      g.gain.linearRampToValueAtTime(clapPeak, onset + attack);
      g.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, clapPeak * 0.42),
        onset + attack + 0.095 + distKm * 0.018,
      );
      g.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

      const pan = ctx.createStereoPanner();
      pan.pan.value = clapPan;

      src.connect(hp);
      hp.connect(lp);
      lp.connect(midPeak);
      midPeak.connect(g);
      g.connect(pan);
      pan.connect(destination);
      bindScheduledCleanup(
        src,
        () => {
          src.disconnect();
          hp.disconnect();
          lp.disconnect();
          midPeak.disconnect();
          g.disconnect();
          pan.disconnect();
        },
        tracker,
      );
      src.start(onset, randomBufferOffset(src.buffer, dur + 0.1), dur + 0.05);
    }
  }

  // --- STAGE 2: 3D Tortuous Lightning Channel Arrival Bank (14-18 macro-segments) ---
  const segCount = variant === 'c' ? 10 : 14 + Math.floor(Math.random() * 4);
  const baseDistM = distKm * 1000;
  const baseAz = basePan * 1.05;
  let xM = baseDistM * Math.sin(baseAz);
  let yM = baseDistM * Math.cos(baseAz);
  let zM = 120;
  const segs: Array<{r: number; az: number; directivity: number}> = [];
  let rMin = Infinity;

  for (let k = 0; k < segCount; k++) {
    const dx = (Math.random() - 0.5) * 340;
    const dy = (Math.random() - 0.5) * 280;
    const dz = 160 + Math.random() * 210;
    const nx = xM + dx;
    const ny = yM + dy;
    const nz = zM + dz;
    const mx = 0.5 * (xM + nx);
    const my = 0.5 * (yM + ny);
    const mz = 0.5 * (zM + nz);
    const r = Math.sqrt(mx * mx + my * my + mz * mz);
    if (r < rMin) rMin = r;

    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const cosPsi = Math.abs((dx * mx + dy * my + dz * mz) / (segLen * Math.max(1, r)));
    const sin2Psi = Math.max(0.14, 1.0 - cosPsi * cosPsi);
    const az = Math.atan2(mx, Math.max(120, Math.abs(my)));

    segs.push({r, az, directivity: sin2Psi});
    xM = nx;
    yM = ny;
    zM = nz;
  }

  let maxArrivalOffset = 0;
  for (let k = 0; k < segs.length; k++) {
    const seg = segs[k];
    const rawOffset = (seg.r - rMin) / 343.0;
    const tOffset = Math.min(7.5, rawOffset * 0.72);
    if (tOffset > maxArrivalOffset) maxArrivalOffset = tOffset;
    const segOnset = start + tOffset;

    if (seg.directivity < 0.25 && k % 2 === 1) continue;

    const src = ctx.createBufferSource();
    src.buffer = buffers.pinkA;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 65;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const segKm = seg.r / 1000;
    const segCut = Math.max(
      135,
      Math.min(1450, 1650 * Math.exp(-segKm * 0.34) * (0.75 + Math.random() * 0.45)),
    );
    lp.frequency.setValueAtTime(segCut, segOnset);
    lp.frequency.exponentialRampToValueAtTime(Math.max(85, segCut * 0.48), segOnset + 0.55);
    lp.Q.value = 0.65;

    const g = ctx.createGain();
    const segDur = 0.28 + Math.random() * 0.46 + segKm * 0.06;
    const segPeak =
      (variant === 'c' ? 0.14 : 0.24 + intensity * 0.22) *
      seg.directivity *
      Math.min(1.0, (rMin / Math.max(250, seg.r)) * 1.1) *
      (0.65 + Math.random() * 0.55);
    g.gain.setValueAtTime(0.0001, segOnset);
    g.gain.linearRampToValueAtTime(segPeak, segOnset + 0.03 + segKm * 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, segOnset + segDur);

    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.88, Math.min(0.88, seg.az * 0.85));

    src.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(pan);
    pan.connect(destination);
    bindScheduledCleanup(
      src,
      () => {
        src.disconnect();
        hp.disconnect();
        lp.disconnect();
        g.disconnect();
        pan.disconnect();
      },
      tracker,
    );
    src.start(segOnset, randomBufferOffset(buffers.pinkA, segDur + 0.12), segDur + 0.08);
  }

  // --- STAGE 3: Undulating Rolling Tail (Rumbler) + Marine Inversion Ducting ---
  const inversionFactor = variant === 'c' ? 0.92 : variant === 'a' ? 0.48 : 0.22;
  const rumblerDur = Math.min(
    21,
    Math.max(7.2, maxArrivalOffset + 6.8 + inversionFactor * 7.2 + Math.random() * 2.5),
  );
  const rumblerSrc = ctx.createBufferSource();
  rumblerSrc.buffer = buffers.brownA;
  rumblerSrc.loop = true;

  const rumblerHp = ctx.createBiquadFilter();
  rumblerHp.type = 'highpass';
  rumblerHp.frequency.value = 34;

  const rumblerLp = ctx.createBiquadFilter();
  rumblerLp.type = 'lowpass';
  const rumblerCut =
    variant === 'c' ? 115 + intensity * 45 : Math.max(105, 250 - distKm * 22 + intensity * 65);
  rumblerLp.frequency.setValueAtTime(rumblerCut, start);
  rumblerLp.frequency.exponentialRampToValueAtTime(
    Math.max(68, rumblerCut * 0.52),
    start + rumblerDur,
  );
  rumblerLp.Q.value = 0.65;

  const modSrc = ctx.createBufferSource();
  modSrc.buffer = buffers.pinkA;
  modSrc.loop = true;
  const modLp = ctx.createBiquadFilter();
  modLp.type = 'lowpass';
  modLp.frequency.value = 2.6 + Math.random() * 2.0;
  // Half-wave rectification: RN = max(H_LP(WN2), 0) for positive-going turbulent rumble billows
  const modRect = ctx.createWaveShaper();
  modRect.curve = buffers.halfWaveRectCurve;
  const modDepth = ctx.createGain();
  modDepth.gain.value = 0.95;

  const rumblerModGain = ctx.createGain();
  rumblerModGain.gain.value = 0.35;

  const rumblerEnv = ctx.createGain();
  const rumblerPeak =
    (variant === 'c' ? 0.46 : 0.36 + intensity * 0.3) * (0.9 + inversionFactor * 0.25);
  const peakAt = start + 0.42 + distKm * 0.08;
  const midAt = Math.min(start + rumblerDur * 0.55, Math.max(peakAt + 0.8, start + 1.8));
  rumblerEnv.gain.setValueAtTime(0.0001, start);
  rumblerEnv.gain.linearRampToValueAtTime(rumblerPeak, peakAt);
  rumblerEnv.gain.exponentialRampToValueAtTime(Math.max(0.0001, rumblerPeak * 0.52), midAt);
  rumblerEnv.gain.exponentialRampToValueAtTime(0.0001, start + rumblerDur);

  const rumblerPan = ctx.createStereoPanner();
  rumblerPan.pan.value = basePan * (variant === 'c' ? 0.3 : 0.55);

  modSrc.connect(modLp);
  modLp.connect(modRect);
  modRect.connect(modDepth);
  modDepth.connect(rumblerModGain.gain);

  rumblerSrc.connect(rumblerHp);
  rumblerHp.connect(rumblerLp);
  rumblerLp.connect(rumblerModGain);
  rumblerModGain.connect(rumblerEnv);
  rumblerEnv.connect(rumblerPan);
  rumblerPan.connect(destination);

  let rumblerPending = 2;
  const cleanupRumbler = () => {
    rumblerPending--;
    if (rumblerPending <= 0) {
      rumblerSrc.disconnect();
      modSrc.disconnect();
      modLp.disconnect();
      modRect.disconnect();
      modDepth.disconnect();
      rumblerHp.disconnect();
      rumblerLp.disconnect();
      rumblerModGain.disconnect();
      rumblerEnv.disconnect();
      rumblerPan.disconnect();
    }
  };
  bindScheduledCleanup(rumblerSrc, cleanupRumbler, tracker);
  bindScheduledCleanup(modSrc, cleanupRumbler, tracker);

  modSrc.start(start, randomBufferOffset(buffers.pinkA, 0.5));
  modSrc.stop(start + rumblerDur + 0.12);
  rumblerSrc.start(start, randomBufferOffset(buffers.brownA, 0.5));
  rumblerSrc.stop(start + rumblerDur + 0.12);

  // --- STAGE 4: Sub-Bass Foundation (Deepener) — Hard 30 Hz HPF + Few Weak-Shock Broadening ---
  const fewPeakHz = Math.max(33, Math.min(82, 81 * Math.pow(0.2 / Math.max(0.18, distKm), 0.25)));
  const deepDur = Math.min(13, 4.6 + distKm * 0.75 + inversionFactor * 3.2);

  const deepSrc = ctx.createBufferSource();
  deepSrc.buffer = buffers.brownA;
  deepSrc.loop = true;

  const deepHp = ctx.createBiquadFilter();
  deepHp.type = 'highpass';
  deepHp.frequency.value = 30;
  deepHp.Q.value = 0.707;

  const deepPeak = ctx.createBiquadFilter();
  deepPeak.type = 'peaking';
  deepPeak.frequency.value = fewPeakHz;
  deepPeak.Q.value = 1.45;
  deepPeak.gain.value = 5.5;

  const deepLp = ctx.createBiquadFilter();
  deepLp.type = 'lowpass';
  deepLp.frequency.value = variant === 'c' ? 92 : 125;
  deepLp.Q.value = 0.7;

  const deepEnv = ctx.createGain();
  const deepAmp = variant === 'c' ? 0.54 : 0.48 + intensity * 0.42;
  const deepAttack =
    variant === 'c' ? 0.28 + distKm * 0.03 : distKm < 1.0 ? 0.022 : 0.055 + distKm * 0.012;
  deepEnv.gain.setValueAtTime(0.0001, start);
  if (variant === 'c') {
    deepEnv.gain.linearRampToValueAtTime(deepAmp, start + deepAttack);
  } else {
    // Immediate sub-bass shock front synchronized with primary N-wave, settling into rolling sub tail
    deepEnv.gain.linearRampToValueAtTime(deepAmp * 1.25, start + deepAttack);
    deepEnv.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, deepAmp * 0.68),
      start + deepAttack + 0.52,
    );
  }
  deepEnv.gain.exponentialRampToValueAtTime(0.0001, start + deepDur);

  deepSrc.connect(deepHp);
  deepHp.connect(deepPeak);
  deepPeak.connect(deepLp);
  deepLp.connect(deepEnv);
  deepEnv.connect(destination);
  bindScheduledCleanup(
    deepSrc,
    () => {
      deepSrc.disconnect();
      deepHp.disconnect();
      deepPeak.disconnect();
      deepLp.disconnect();
      deepEnv.disconnect();
    },
    tracker,
  );
  deepSrc.start(start, randomBufferOffset(buffers.brownA, 0.5));
  deepSrc.stop(start + deepDur + 0.12);

  return {flashStrength, start, distKm};
}

/** Bright shoreline sandpiper peep cadence (used in Distant Shorebirds Variant C). */
export function spawnSandpiperPeeps(
  ctx: AudioContext,
  destination: AudioNode,
  time: number,
  tracker?: SporadicTracker,
): void {
  const pan = (Math.random() - 0.5) * 1.5;
  const distAtten = 0.4 + Math.random() * 0.28;
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  panner.connect(destination);

  const peeps = 3 + Math.floor(Math.random() * 3);
  const base = 3350 + Math.random() * 750;
  let pending = peeps;

  for (let i = 0; i < peeps; i++) {
    const onset = time + i * (0.165 + Math.random() * 0.055);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6400;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * 0.94, onset);
    osc.frequency.exponentialRampToValueAtTime(base * 1.18, onset + 0.042);
    osc.frequency.exponentialRampToValueAtTime(base * 0.9, onset + 0.11);

    g.gain.setValueAtTime(0.0001, onset);
    g.gain.linearRampToValueAtTime(0.158 * distAtten * (1 - i * 0.09), onset + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, onset + 0.12);

    osc.connect(lp);
    lp.connect(g);
    g.connect(panner);
    bindScheduledCleanup(
      osc,
      () => {
        osc.disconnect();
        lp.disconnect();
        g.disconnect();
        pending--;
        if (pending <= 0) panner.disconnect();
      },
      tracker,
    );
    osc.start(onset);
    osc.stop(onset + 0.14);
  }
}

/** Fallback formant/waveshaping gull call when the Mindlin RK4 AudioWorklet is unavailable. */
export function spawnFallbackGullCall(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  variant: LayerVariant,
  tracker?: SporadicTracker,
): void {
  const pan = (Math.random() - 0.5) * (variant === 'c' ? 1.55 : 1.35);
  const distanceAtten =
    variant === 'c' ? 0.36 + Math.random() * 0.3 : 0.5 + Math.random() * 0.45;
  const base = 960 + Math.random() * 240;
  const dur = 0.44 + Math.random() * 0.2;

  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  panner.connect(destination);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(base * 0.84, time);
  osc.frequency.exponentialRampToValueAtTime(base * 1.22, time + dur * 0.24);
  osc.frequency.exponentialRampToValueAtTime(base * 0.66, time + dur);

  const shaper = ctx.createWaveShaper();
  shaper.curve = buffers.brassCurve;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2350;
  bp.Q.value = 2.4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, time);
  g.gain.linearRampToValueAtTime(0.095 * distanceAtten, time + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

  osc.connect(shaper);
  shaper.connect(bp);
  bp.connect(g);
  g.connect(panner);
  bindScheduledCleanup(
    osc,
    () => {
      osc.disconnect();
      shaper.disconnect();
      bp.disconnect();
      g.disconnect();
      panner.disconnect();
    },
    tracker,
  );
  osc.start(time);
  osc.stop(time + dur + 0.04);
}

/**
 * Unified Pneumatic Marine Foghorn Synthesizer (Type F2T Diaphone, COLREG Supertyfon, Steam Chime):
 * Includes Hirschberg/Gilbert bore steepening, horn-flare HPF, 3 standing-mode formants,
 * pneumatic valve chuffs, ISO 9613-1 fog LPF, +3 dB sea-surface reinforcement, and headland slap echo.
 */
export function spawnFoghornEvent(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  intensity: number,
  variant: LayerVariant,
  durOverride?: number,
  tracker?: SporadicTracker,
  atmosFadeMult = 1.0,
): FoghornSpawnResult {
  const fade = Math.max(0.45, Math.min(1.65, atmosFadeMult));
  const isSteamChime = variant === 'c' && Math.random() < 0.52;
  const dur =
    durOverride ??
    (variant === 'b'
      ? 4.2 + Math.random() * 1.1
      : variant === 'c'
        ? 3.2 + Math.random() * 0.8
        : 2.8 + Math.random() * 0.7);

  const releaseDur = variant === 'a' ? 0.52 : variant === 'b' ? 0.13 : isSteamChime ? 0.28 : 0.42;
  const attackDur = variant === 'b' ? 0.055 : variant === 'a' ? 0.075 : 0.11;

  const fLow =
    variant === 'b'
      ? 98 + Math.random() * 18
      : variant === 'c'
        ? isSteamChime
          ? 172 + Math.random() * 26
          : 122 + Math.random() * 16
        : 118 + Math.random() * 14;
  const fHigh = variant === 'a' ? fLow * 1.72 : fLow;

  const boreDrive = ctx.createGain();
  boreDrive.gain.setValueAtTime(0.18, time);
  boreDrive.gain.linearRampToValueAtTime(1.04, time + attackDur);
  boreDrive.gain.linearRampToValueAtTime(0.96, time + attackDur + 0.12);
  boreDrive.gain.setValueAtTime(0.94, time + dur);
  boreDrive.gain.exponentialRampToValueAtTime(0.18, time + dur + releaseDur);

  const shaper = ctx.createWaveShaper();
  shaper.curve = buffers.hornCurve;
  shaper.oversample = '2x';

  const hornCutoffHp = ctx.createBiquadFilter();
  hornCutoffHp.type = 'highpass';
  hornCutoffHp.frequency.value = Math.max(58, fLow * 0.75);
  hornCutoffHp.Q.value = 0.707;

  const f1 = ctx.createBiquadFilter();
  f1.type = 'peaking';
  f1.frequency.value = fLow * 1.82;
  f1.Q.value = 3.4;
  f1.gain.value = 5.5;

  const f2 = ctx.createBiquadFilter();
  f2.type = 'peaking';
  f2.frequency.value = fLow * 3.1;
  f2.Q.value = 4.2;
  f2.gain.value = 4.2;

  const f3 = ctx.createBiquadFilter();
  f3.type = 'peaking';
  f3.frequency.value = Math.min(2800, fLow * 4.9);
  f3.Q.value = 4.8;
  f3.gain.value = isSteamChime ? 2.8 : 3.2;

  const distKm = variant === 'c' ? (isSteamChime ? 2.4 : 4.3) : variant === 'b' ? 2.6 : 1.9;
  const isoCut = Math.max(
    240,
    Math.min(
      960,
      (1080 * Math.exp(-distKm * 0.28) + intensity * 120) * (0.85 + 0.15 * fade),
    ),
  );

  const fogLp1 = ctx.createBiquadFilter();
  fogLp1.type = 'lowpass';
  fogLp1.frequency.value = isoCut;
  fogLp1.Q.value = 0.65;

  const fogLp2 = ctx.createBiquadFilter();
  fogLp2.type = 'lowpass';
  fogLp2.frequency.value = isoCut * 1.28;
  fogLp2.Q.value = 0.55;

  const seaBoost = ctx.createBiquadFilter();
  seaBoost.type = 'lowshelf';
  seaBoost.frequency.value = 250;
  seaBoost.gain.value = 3.0;

  const driftLfo = ctx.createOscillator();
  driftLfo.type = 'sine';
  driftLfo.frequency.value = 1.4 + Math.random() * 1.1;
  const driftDepth = ctx.createGain();
  driftDepth.gain.setValueAtTime(0, time);
  driftDepth.gain.linearRampToValueAtTime(0.016, time + attackDur);
  driftDepth.gain.setValueAtTime(0.016, time + dur);
  driftDepth.gain.linearRampToValueAtTime(0, time + dur + Math.min(0.06, releaseDur * 0.5));

  const envGain = ctx.createGain();
  const peak =
    ((variant === 'c' ? (isSteamChime ? 0.32 : 0.45) : 0.34) + intensity * 0.11) * fade;
  envGain.gain.setValueAtTime(0.0001, time);
  envGain.gain.linearRampToValueAtTime(peak * 1.04, time + attackDur);
  envGain.gain.linearRampToValueAtTime(peak * 0.96, time + attackDur + 0.14);
  envGain.gain.setValueAtTime(peak * 0.94, time + dur);
  envGain.gain.exponentialRampToValueAtTime(0.0001, time + dur + releaseDur);

  driftLfo.connect(driftDepth);
  driftDepth.connect(envGain.gain);

  const hornPanVal = -0.45 + Math.random() * 0.9;
  const panner = ctx.createStereoPanner();
  panner.pan.value = hornPanVal;

  const slapDelay = ctx.createDelay(3.0);
  const slapTime = 1.15 + Math.random() * 1.15;
  slapDelay.delayTime.value = slapTime;
  const slapLp = ctx.createBiquadFilter();
  slapLp.type = 'lowpass';
  slapLp.frequency.value = 340;
  const slapGain = ctx.createGain();
  slapGain.gain.value = 0.14;
  const slapPan = ctx.createStereoPanner();
  slapPan.pan.value = -hornPanVal * 0.7;

  boreDrive.connect(shaper);
  shaper.connect(hornCutoffHp);
  hornCutoffHp.connect(f1);
  f1.connect(f2);
  f2.connect(f3);
  f3.connect(fogLp1);
  fogLp1.connect(fogLp2);
  fogLp2.connect(seaBoost);
  seaBoost.connect(envGain);
  envGain.connect(panner);
  panner.connect(destination);

  envGain.connect(slapDelay);
  slapDelay.connect(slapLp);
  slapLp.connect(slapGain);
  slapGain.connect(slapPan);
  slapPan.connect(destination);

  const totalStop = time + dur + releaseDur + 0.08;
  const cleanupAt = totalStop + slapTime + 0.15;

  const addPneumaticVoice = (
    startHz: number,
    sustainHz: number,
    endGruntHz: number,
    stepMidTime: number | null,
    voiceGain: number,
    scoopUp: boolean,
  ) => {
    const types: OscillatorType[] = ['sawtooth', 'square'];
    const weights = [0.68, 0.32];
    for (let i = 0; i < types.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = types[i];
      const og = ctx.createGain();
      og.gain.value = voiceGain * weights[i];

      if (scoopUp) {
        osc.frequency.setValueAtTime(startHz * 0.885, time);
        osc.frequency.exponentialRampToValueAtTime(sustainHz, time + 0.24);
      } else {
        osc.frequency.setValueAtTime(startHz * 0.97, time);
        osc.frequency.exponentialRampToValueAtTime(startHz, time + attackDur);
      }

      if (stepMidTime !== null && dur > 1.3) {
        osc.frequency.setValueAtTime(startHz, time + stepMidTime);
        osc.frequency.exponentialRampToValueAtTime(sustainHz, time + stepMidTime + 0.125);
      }

      osc.frequency.setValueAtTime(sustainHz, time + dur);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(55, endGruntHz),
        time + dur + releaseDur,
      );

      osc.connect(og);
      og.connect(boreDrive);
      bindScheduledCleanup(
        osc,
        () => {
          osc.disconnect();
          og.disconnect();
        },
        tracker,
      );
      osc.start(time);
      osc.stop(totalStop);
    }
  };

  if (variant === 'a') {
    const stepOffset = dur * 0.44;
    addPneumaticVoice(fHigh, fLow, 88 + Math.random() * 6, stepOffset, 0.52, false);
  } else if (variant === 'b') {
    const beatOffsetHz = 12 + Math.random() * 5;
    addPneumaticVoice(fLow, fLow, fLow * 0.96, null, 0.36, false);
    addPneumaticVoice(
      fLow + beatOffsetHz,
      fLow + beatOffsetHz,
      (fLow + beatOffsetHz) * 0.96,
      null,
      0.32,
      false,
    );
  } else if (isSteamChime) {
    addPneumaticVoice(fLow, fLow, fLow * 0.91, null, 0.3, true);
    addPneumaticVoice(fLow * 1.25, fLow * 1.25, fLow * 1.14, null, 0.24, true);
    addPneumaticVoice(fLow * 1.5, fLow * 1.5, fLow * 1.36, null, 0.2, true);
  } else {
    addPneumaticVoice(fLow * 1.38, fLow * 1.38, 86, null, 0.48, false);
  }

  const spawnChuff = (onset: number, chuffDur: number, chuffGain: number, centerHz: number) => {
    const cSrc = ctx.createBufferSource();
    cSrc.buffer = buffers.pinkA;
    const cBp = ctx.createBiquadFilter();
    cBp.type = 'bandpass';
    cBp.frequency.value = centerHz;
    cBp.Q.value = 1.4;
    const cG = ctx.createGain();
    cG.gain.setValueAtTime(0.0001, onset);
    cG.gain.linearRampToValueAtTime(chuffGain, onset + 0.018);
    cG.gain.exponentialRampToValueAtTime(0.0001, onset + chuffDur);
    cSrc.connect(cBp);
    cBp.connect(cG);
    cG.connect(fogLp1);
    bindScheduledCleanup(
      cSrc,
      () => {
        cSrc.disconnect();
        cBp.disconnect();
        cG.disconnect();
      },
      tracker,
    );
    cSrc.start(onset, randomBufferOffset(buffers.pinkA, chuffDur + 0.08), chuffDur + 0.04);
  };

  spawnChuff(time, 0.14, isSteamChime ? 0.24 : 0.16, isSteamChime ? 1450 : 950);
  spawnChuff(time + dur, 0.16, 0.12, 780);
  if (isSteamChime) {
    spawnChuff(time + 0.04, dur + releaseDur * 0.6, 0.19, 1750);
  }

  bindScheduledCleanup(
    driftLfo,
    () => {
      driftLfo.disconnect();
      driftDepth.disconnect();
      boreDrive.disconnect();
      shaper.disconnect();
      hornCutoffHp.disconnect();
      f1.disconnect();
      f2.disconnect();
      f3.disconnect();
      fogLp1.disconnect();
      fogLp2.disconnect();
      seaBoost.disconnect();
      envGain.disconnect();
      panner.disconnect();
      slapDelay.disconnect();
      slapLp.disconnect();
      slapGain.disconnect();
      slapPan.disconnect();
    },
    tracker,
  );
  driftLfo.start(time);
  driftLfo.stop(cleanupAt);

  return {dur};
}

/**
 * Fallback Cast-Bronze Harbor Buoy Bell (used when off-thread 24-resonator AudioWorklet is unavailable).
 * Uses ref-counted onended teardown so every oscillator, gain, filter, and shared bus disconnects cleanly.
 */
export function spawnHarborBellFallback(
  ctx: AudioContext,
  buffers: AudioBufferBank,
  destination: AudioNode,
  time: number,
  intensity: number,
  variant: LayerVariant,
  tracker?: SporadicTracker,
): void {
  const strikes =
    variant === 'b' ? 1 : Math.random() < 0.42 + intensity * 0.28 ? 2 : 1;

  const primeFreq =
    variant === 'b'
      ? 238 + Math.random() * 24
      : variant === 'c'
        ? 430 + Math.random() * 40
        : 335 + Math.random() * 32;

  const partials: {ratio: number; amp: number; decay: number; beatHz: number}[] =
    variant === 'b'
      ? [
          {ratio: 0.5, amp: 0.48, decay: 6.4, beatHz: 0.4},
          {ratio: 1.0, amp: 0.55, decay: 5.2, beatHz: 0.65},
          {ratio: 1.183, amp: 0.42, decay: 4.1, beatHz: 0.8},
          {ratio: 1.506, amp: 0.26, decay: 3.0, beatHz: 0.5},
          {ratio: 2.0, amp: 0.34, decay: 2.6, beatHz: 0.9},
          {ratio: 2.514, amp: 0.14, decay: 1.6, beatHz: 0},
        ]
      : [
          {ratio: 0.5, amp: 0.32, decay: 5.5, beatHz: 0.35},
          {ratio: 1.0, amp: 0.62, decay: 4.6, beatHz: 0.55},
          {ratio: 1.183, amp: 0.46, decay: 3.6, beatHz: 0.72},
          {ratio: 1.506, amp: 0.28, decay: 2.7, beatHz: 0.48},
          {ratio: 2.0, amp: 0.44, decay: 2.3, beatHz: 0.85},
          {ratio: 2.514, amp: 0.16, decay: 1.3, beatHz: 0},
          {ratio: 3.011, amp: 0.1, decay: 0.85, beatHz: 0},
        ];

  const pan = (Math.random() - 0.5) * 1.05;
  const bellBus = ctx.createGain();
  bellBus.gain.value = 1.0;

  const airFilter = ctx.createBiquadFilter();
  airFilter.type = 'lowpass';
  airFilter.frequency.value = variant === 'c' ? 1280 : variant === 'b' ? 1450 : 1950;
  airFilter.Q.value = 0.6;

  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;

  bellBus.connect(airFilter);
  airFilter.connect(panner);
  panner.connect(destination);

  let pending = 0;
  const releaseBus = () => {
    pending--;
    if (pending <= 0) {
      bellBus.disconnect();
      airFilter.disconnect();
      panner.disconnect();
    }
  };

  for (let s = 0; s < strikes; s++) {
    const onset = time + s * (0.58 + Math.random() * 0.36);
    const strikeGain =
      (variant === 'c' ? 0.085 : 0.125 + intensity * 0.05) * (s === 0 ? 1.0 : 0.68);

    // 1. Iron clapper-on-bronze physical strike transient
    pending++;
    const clapperSrc = ctx.createBufferSource();
    clapperSrc.buffer = buffers.white;
    const clapperBp = ctx.createBiquadFilter();
    clapperBp.type = 'bandpass';
    clapperBp.frequency.value = primeFreq * 4.2;
    clapperBp.Q.value = 2.8;
    const clapperG = ctx.createGain();
    clapperG.gain.setValueAtTime(0.0001, onset);
    clapperG.gain.linearRampToValueAtTime(strikeGain * 1.15, onset + 0.003);
    clapperG.gain.exponentialRampToValueAtTime(0.0001, onset + 0.032);
    clapperSrc.connect(clapperBp);
    clapperBp.connect(clapperG);
    clapperG.connect(bellBus);
    bindScheduledCleanup(
      clapperSrc,
      () => {
        clapperSrc.disconnect();
        clapperBp.disconnect();
        clapperG.disconnect();
        releaseBus();
      },
      tracker,
    );
    clapperSrc.start(onset, randomBufferOffset(buffers.white, 0.08), 0.04);

    // 2. Cast-bronze modal partials with realistic beating pairs
    for (const p of partials) {
      const freq = primeFreq * p.ratio;
      const decay = p.decay * (0.88 + Math.random() * 0.24);
      const amp = strikeGain * p.amp;

      pending++;
      const oscA = ctx.createOscillator();
      const gA = ctx.createGain();
      oscA.type = 'sine';
      oscA.frequency.value = freq;
      gA.gain.setValueAtTime(0.0001, onset);
      gA.gain.linearRampToValueAtTime(amp, onset + 0.006);
      gA.gain.exponentialRampToValueAtTime(0.0001, onset + decay);
      oscA.connect(gA);
      gA.connect(bellBus);
      bindScheduledCleanup(
        oscA,
        () => {
          oscA.disconnect();
          gA.disconnect();
          releaseBus();
        },
        tracker,
      );
      oscA.start(onset);
      oscA.stop(onset + decay + 0.08);

      if (p.beatHz > 0) {
        pending++;
        const oscB = ctx.createOscillator();
        const gB = ctx.createGain();
        oscB.type = 'sine';
        oscB.frequency.value = freq + p.beatHz;
        gB.gain.setValueAtTime(0.0001, onset);
        gB.gain.linearRampToValueAtTime(amp * 0.62, onset + 0.009);
        gB.gain.exponentialRampToValueAtTime(0.0001, onset + decay * 0.94);
        oscB.connect(gB);
        gB.connect(bellBus);
        bindScheduledCleanup(
          oscB,
          () => {
            oscB.disconnect();
            gB.disconnect();
            releaseBus();
          },
          tracker,
        );
        oscB.start(onset);
        oscB.stop(onset + decay + 0.08);
      }
    }
  }
}
