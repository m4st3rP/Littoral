import {LayerVariant} from '../types/soundscape';

export type QueueActorMessageFn = (at: number, msg: Record<string, unknown>) => void;

type GullCallType = 'kyow' | 'long' | 'mew' | 'kek';

/**
 * Schedules a physically grounded coastal gull vocalization phrase (lead call + optional distant
 * call-and-response) into the Mindlin RK4 avian syrinx AudioWorklet.
 */
export function scheduleCoastalGullPhrase(
  queueMessage: QueueActorMessageFn,
  time: number,
  intensity: number,
  variant: LayerVariant,
  isManualAudition: boolean,
): void {
  const flyDir = Math.random() < 0.5 ? 1 : -1;
  const speed = (11.3 + Math.random() * 3.2) * flyDir;
  const panCenter = (Math.random() - 0.5) * 1.15;

  const scheduleMindlinGull = (
    at: number,
    callType: GullCallType,
    isDistant: boolean,
    bearing: number,
  ): number => {
    const yDist = isDistant ? 52 + Math.random() * 32 : 20 + Math.random() * 18;
    const zAlt = isDistant ? 18 + Math.random() * 14 : 12 + Math.random() * 10;
    const isoLp = isDistant ? 4200 + Math.random() * 900 : 6600 + Math.random() * 1400;
    const distGain = isDistant ? 0.19 + Math.random() * 0.07 : 0.34 + Math.random() * 0.08;
    const panSpan = isDistant ? 0.16 : 0.34;
    const panS = Math.max(-0.88, Math.min(0.88, bearing - flyDir * panSpan * 0.5));
    const panE = Math.max(-0.88, Math.min(0.88, bearing + flyDir * panSpan * 0.5));

    if (callType === 'long') {
      let cursor = at;
      queueMessage(cursor, {
        type: 'birdCall',
        dur: 0.42,
        gamma: 6400 + Math.random() * 500,
        asym: 1.24,
        alpha: -0.15,
        betaStart: -0.14,
        betaPeak: -0.025,
        betaEnd: -0.014,
        peakRatio: 0.3,
        eps: 0.018,
        eta: 0.3,
        gain: distGain * 0.85,
        breathAmt: 0.14,
        vtl: 0.215,
        trachRefl: 0.66,
        oecFreq: 2150,
        oecQ: 2.3,
        beakHp: 840,
        isoLp,
        vx: speed * 0.5,
        y0: yDist,
        z0: zAlt,
        panStart: panS,
        panEnd: panS + (panE - panS) * 0.2,
      });
      cursor += 0.48;

      const arches = 3 + Math.floor(Math.random() * 3);
      for (let a = 0; a < arches; a++) {
        const uDur = 0.23 + Math.random() * 0.08;
        const frac = (a + 1) / (arches + 1);
        queueMessage(cursor, {
          type: 'birdCall',
          dur: uDur,
          gamma: 8600 + Math.random() * 700 - a * 180,
          asym: 1.18 + Math.random() * 0.12,
          alpha: -0.15,
          betaStart: -0.22,
          betaPeak: -0.31,
          betaEnd: -0.09,
          peakRatio: 0.24,
          eps: 0.016,
          eta: 0.22,
          gain: distGain * (1.05 - a * 0.08),
          breathAmt: 0.16,
          vtl: 0.222,
          trachRefl: 0.64,
          oecFreq: 2650 + Math.random() * 350,
          oecQ: 2.5,
          beakHp: 1120,
          isoLp,
          vx: speed * 0.65,
          y0: yDist,
          z0: zAlt,
          panStart: panS + (panE - panS) * frac,
          panEnd: panS + (panE - panS) * Math.min(1, frac + 0.18),
        });
        cursor += uDur + 0.11 + Math.random() * 0.05;
      }
      return cursor;
    }

    if (callType === 'kek') {
      let cursor = at;
      const units = 4 + Math.floor(Math.random() * 3);
      for (let u = 0; u < units; u++) {
        const uDur = 0.095 + Math.random() * 0.035;
        queueMessage(cursor, {
          type: 'birdCall',
          dur: uDur,
          gamma: 6000 + Math.random() * 650,
          asym: 1.28,
          alpha: -0.15,
          betaStart: -0.085,
          betaPeak: -0.032,
          betaEnd: -0.015,
          peakRatio: 0.2,
          eps: 0.022,
          eta: 0.34,
          gain: distGain * (1.0 - u * 0.07),
          breathAmt: 0.15,
          vtl: 0.205,
          trachRefl: 0.72,
          oecFreq: 2450 + Math.random() * 300,
          oecQ: 2.8,
          beakHp: 960,
          isoLp,
          vx: speed * 0.85,
          y0: yDist,
          z0: zAlt,
          panStart: panS,
          panEnd: panE,
        });
        cursor += uDur + 0.085 + Math.random() * 0.035;
      }
      return cursor;
    }

    if (callType === 'mew') {
      const dur = 0.68 + Math.random() * 0.28;
      queueMessage(at, {
        type: 'birdCall',
        dur,
        gamma: 6900 + Math.random() * 550,
        asym: 1.21,
        alpha: -0.15,
        betaStart: -0.12,
        betaPeak: -0.065,
        betaEnd: -0.016,
        peakRatio: 0.28,
        eps: 0.012,
        eta: 0.24,
        gain: distGain * 0.9,
        breathAmt: 0.12,
        vtl: 0.212,
        trachRefl: 0.68,
        oecFreq: 2150,
        oecQ: 2.4,
        beakHp: 880,
        isoLp,
        vx: speed * 0.7,
        y0: yDist,
        z0: zAlt,
        panStart: panS,
        panEnd: panE,
      });
      return at + dur;
    }

    let cursor = at;
    const cries = variant === 'b' ? 3 : isDistant ? 1 : Math.random() < 0.45 ? 1 : 2;
    for (let c = 0; c < cries; c++) {
      const dur = (variant === 'b' ? 0.26 : 0.36) + Math.random() * 0.14;
      queueMessage(cursor, {
        type: 'birdCall',
        dur,
        gamma: (variant === 'b' ? 9300 : 8900) + Math.random() * 800 - c * 220,
        asym: 1.2 + Math.random() * 0.14,
        alpha: -0.15,
        betaStart: -0.25,
        betaPeak: -0.314,
        betaEnd: -0.075,
        peakRatio: 0.22,
        eps: variant === 'b' ? 0.023 : 0.015,
        eta: 0.26,
        gain: distGain * (1.0 - c * 0.12),
        breathAmt: 0.16,
        vtl: 0.198,
        trachRefl: 0.62,
        oecFreq: 2700 + Math.random() * 420,
        oecQ: 2.4,
        beakHp: 1100,
        isoLp,
        vx: speed,
        y0: yDist,
        z0: zAlt,
        panStart: panS,
        panEnd: panE,
      });
      cursor += dur + (variant === 'b' ? 0.13 : 0.26) + Math.random() * 0.1;
    }
    return cursor;
  };

  let leadEnd = time + 0.5;
  if (variant === 'b') {
    const pick = Math.random() < 0.52 ? 'kyow' : 'kek';
    leadEnd = scheduleMindlinGull(time, pick, false, panCenter);
  } else if (variant === 'c') {
    const pick = Math.random() < 0.55 ? 'kyow' : 'mew';
    leadEnd = scheduleMindlinGull(time, pick, true, panCenter);
  } else {
    const r = Math.random();
    const pick = r < 0.5 ? 'kyow' : r < 0.8 ? 'long' : 'mew';
    leadEnd = scheduleMindlinGull(time, pick, false, panCenter);
  }

  const answerChance = isManualAudition ? 0.8 : variant === 'c' ? 0.45 : 0.68 + intensity * 0.2;
  if (Math.random() < answerChance) {
    const answers = variant === 'b' && Math.random() < 0.45 ? 2 : 1;
    for (let a = 0; a < answers; a++) {
      const answerAt = leadEnd + 0.45 + a * 0.7 + Math.random() * 1.15;
      const oppositeBearing = Math.max(
        -0.88,
        Math.min(
          0.88,
          -panCenter * (0.55 + Math.random() * 0.45) + (Math.random() - 0.5) * 0.35,
        ),
      );
      const answerType = variant === 'b' ? 'kyow' : Math.random() < 0.65 ? 'kyow' : 'mew';
      scheduleMindlinGull(answerAt, answerType, true, oppositeBearing);
    }
  }
}
