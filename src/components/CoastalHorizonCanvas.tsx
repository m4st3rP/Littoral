import React, {useEffect, useRef} from 'react';
import {useI18n} from '../i18n/I18nContext';
import {AudioTelemetry, LayerMixMap} from '../types/soundscape';

interface CoastalHorizonCanvasProps {
  stormIndex: number;
  nightMode: boolean;
  isPlaying: boolean;
  layers: LayerMixMap;
  telemetry: AudioTelemetry;
  className?: string;
}

interface RainParticle {
  x: number;
  y: number;
  len: number;
  speed: number;
}

interface StarParticle {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
}

interface CloudBand {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  opacity: number;
}

const MAX_RAIN = 150;
const STAR_COUNT = 58;
const CLOUD_COUNT = 7;
const RAIN_BUCKET_ALPHA = [0.28, 0.42, 0.56] as const;

/**
 * Automatically runs at the screen's native refresh rate (60Hz / 90Hz / 120Hz / 144Hz)
 * using delta-time-independent physics, cached gradients/cloud sprites, and batched rain strokes.
 */
export const CoastalHorizonCanvas: React.FC<CoastalHorizonCanvasProps> = ({
  stormIndex,
  nightMode,
  isPlaying,
  layers,
  telemetry,
  className = '',
}) => {
  const {t} = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    stormIndex,
    nightMode,
    isPlaying,
    layers,
    telemetry,
  });

  stateRef.current = {
    stormIndex,
    nightMode,
    isPlaying,
    layers,
    telemetry,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx =
      (canvas.getContext('2d', {
        alpha: false,
        desynchronized: true,
      }) as CanvasRenderingContext2D | null) || canvas.getContext('2d', {alpha: false});
    if (!ctx) return;

    const motionMediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionMediaQuery.matches;
    const handleMotionChange = (ev: MediaQueryListEvent) => {
      reducedMotion = ev.matches;
    };
    if (typeof motionMediaQuery.addEventListener === 'function') {
      motionMediaQuery.addEventListener('change', handleMotionChange);
    } else if (typeof motionMediaQuery.addListener === 'function') {
      motionMediaQuery.addListener(handleMotionChange);
    }

    const rain: RainParticle[] = Array.from({length: MAX_RAIN}, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 11 + Math.random() * 19,
      speed: 0.55 + Math.random() * 0.75,
    }));

    const stars: StarParticle[] = Array.from({length: STAR_COUNT}, () => ({
      x: Math.random(),
      y: Math.random() * 0.48,
      r: 0.55 + Math.random() * 1.15,
      phase: Math.random() * Math.PI * 2,
      speed: 0.4 + Math.random() * 1.1,
    }));

    const clouds: CloudBand[] = Array.from({length: CLOUD_COUNT}, (_, idx) => ({
      x: (idx / CLOUD_COUNT) * 1.3 - 0.15,
      y: 0.12 + (idx % 4) * 0.085,
      w: 0.32 + (idx % 3) * 0.14,
      h: 0.065 + (idx % 2) * 0.04,
      speed: 0.004 + (idx % 3) * 0.003,
      opacity: 0.14 + (idx % 3) * 0.08,
    }));

    // Pre-allocated typed buffers for wave ridge geometry (computes sin() once per ridge)
    let ridgeX = new Float32Array(128);
    let ridgeY = new Float32Array(128);

    // Pre-rendered offscreen cloud, lightning flash, and lighthouse glow sprites (zero per-frame gradient allocations)
    const cloudSprite = document.createElement('canvas');
    cloudSprite.width = 128;
    cloudSprite.height = 64;
    const cloudCtx = cloudSprite.getContext('2d');
    let cachedCloudColorKey = '';

    const flashSprite = document.createElement('canvas');
    flashSprite.width = 128;
    flashSprite.height = 128;
    const flashCtx = flashSprite.getContext('2d');
    if (flashCtx) {
      const fg = flashCtx.createRadialGradient(64, 64, 2, 64, 64, 64);
      fg.addColorStop(0, 'rgba(218, 232, 255, 1)');
      fg.addColorStop(0.55, 'rgba(154, 185, 228, 0.42)');
      fg.addColorStop(1, 'rgba(10, 18, 28, 0)');
      flashCtx.fillStyle = fg;
      flashCtx.fillRect(0, 0, 128, 128);
    }

    const lighthouseSprite = document.createElement('canvas');
    lighthouseSprite.width = 128;
    lighthouseSprite.height = 128;
    const lhCtx = lighthouseSprite.getContext('2d');
    if (lhCtx) {
      const lg = lhCtx.createRadialGradient(64, 64, 1, 64, 64, 64);
      lg.addColorStop(0, 'rgba(248, 206, 136, 1)');
      lg.addColorStop(0.26, 'rgba(224, 164, 88, 0.35)');
      lg.addColorStop(1, 'rgba(224, 164, 88, 0)');
      lhCtx.fillStyle = lg;
      lhCtx.fillRect(0, 0, 128, 128);
    }

    const updateCloudSprite = (r: number, g: number, b: number) => {
      if (!cloudCtx) return;
      const key = `${r},${g},${b}`;
      if (key === cachedCloudColorKey) return;
      cachedCloudColorKey = key;
      cloudCtx.clearRect(0, 0, 128, 64);
      cloudCtx.save();
      cloudCtx.scale(1, 0.5);
      const grad = cloudCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
      grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      cloudCtx.fillStyle = grad;
      cloudCtx.beginPath();
      cloudCtx.arc(64, 64, 60, 0, Math.PI * 2);
      cloudCtx.fill();
      cloudCtx.restore();
    };

    // Cached sky, sea, orb glow, and water shimmer gradients
    let cachedSkyKey = '';
    let cachedSkyGrad: CanvasGradient | null = null;
    let cachedSeaKey = '';
    let cachedSeaGrad: CanvasGradient | null = null;
    let cachedOrbKey = '';
    let cachedOrbGrad: CanvasGradient | null = null;
    let cachedShimmerKey = '';
    let cachedShimmerGrad: CanvasGradient | null = null;

    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cachedSkyKey = '';
      cachedSeaKey = '';
      cachedOrbKey = '';
      cachedShimmerKey = '';
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    let isForeground = true;
    let lastPerf = performance.now();
    let lastRenderPerf = 0;
    let simTime = 0;
    let smoothStorm = stateRef.current.stormIndex;
    let smoothWaveEnergy = 0.25;
    let smoothNight = stateRef.current.nightMode ? 1 : 0;

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const renderFrame = (now: number) => {
      if (!isForeground) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(renderFrame);

      if (reducedMotion && lastRenderPerf > 0 && now - lastRenderPerf < 250) {
        return;
      }
      lastRenderPerf = now;

      const s = stateRef.current;
      const rawDt = (now - lastPerf) / 1000;
      const dt = Math.min(reducedMotion ? 0.25 : 0.05, Math.max(0.0005, rawDt));
      lastPerf = now;

      const smoothFactor = 1 - Math.exp(-dt * 3.5);
      smoothStorm = lerp(smoothStorm, s.stormIndex, smoothFactor);
      smoothNight = lerp(smoothNight, s.nightMode ? 1 : 0, smoothFactor);

      const targetWaveEnergy = s.isPlaying
        ? s.telemetry.waveEnergy
        : 0.24 + 0.08 * Math.sin(now * 0.0007);
      smoothWaveEnergy = lerp(smoothWaveEnergy, targetWaveEnergy, 1 - Math.exp(-dt * 4.5));

      const motionScale = reducedMotion ? 0.12 : s.isPlaying ? 1.0 : 0.42;
      simTime += dt * motionScale;

      const w = width;
      const h = height;
      const horizonY = h * 0.55;

      // 1. Sky gradient (cached by rounded RGB + height)
      const sLo = Math.min(1, smoothStorm * 2);
      const sHi = Math.max(0, smoothStorm * 2 - 1);

      const dayTopR = lerp(lerp(12, 18, sLo), 8, sHi);
      const dayTopG = lerp(lerp(36, 30, sLo), 13, sHi);
      const dayTopB = lerp(lerp(52, 42, sLo), 21, sHi);

      const dayMidR = lerp(lerp(24, 30, sLo), 18, sHi);
      const dayMidG = lerp(lerp(66, 48, sLo), 27, sHi);
      const dayMidB = lerp(lerp(86, 63, sLo), 39, sHi);

      const dayHorR = lerp(lerp(42, 48, sLo), 30, sHi);
      const dayHorG = lerp(lerp(96, 71, sLo), 41, sHi);
      const dayHorB = lerp(lerp(116, 89, sLo), 54, sHi);

      const topR = Math.round(lerp(dayTopR, 3, smoothNight));
      const topG = Math.round(lerp(dayTopG, 6, smoothNight));
      const topB = Math.round(lerp(dayTopB, 13, smoothNight));

      const midR = Math.round(lerp(dayMidR, 8, smoothNight));
      const midG = Math.round(lerp(dayMidG, 15, smoothNight));
      const midB = Math.round(lerp(dayMidB, 27, smoothNight));

      const horR = Math.round(lerp(dayHorR, 17, smoothNight));
      const horG = Math.round(lerp(dayHorG, 28, smoothNight));
      const horB = Math.round(lerp(dayHorB, 46, smoothNight));

      const skyKey = `${topR},${topG},${topB}|${midR},${midG},${midB}|${horR},${horG},${horB}|${h}`;
      if (skyKey !== cachedSkyKey || !cachedSkyGrad) {
        cachedSkyKey = skyKey;
        const grad = ctx.createLinearGradient(0, 0, 0, horizonY + 8);
        grad.addColorStop(0, `rgb(${topR},${topG},${topB})`);
        grad.addColorStop(0.58, `rgb(${midR},${midG},${midB})`);
        grad.addColorStop(1, `rgb(${horR},${horG},${horB})`);
        cachedSkyGrad = grad;
      }
      ctx.fillStyle = cachedSkyGrad;
      ctx.fillRect(0, 0, w, horizonY + 8);

      // 2. Starfield (batched into 3 twinkle buckets) & moonlight glow in Night Mode
      const starVisibility = smoothNight * Math.max(0, 1 - smoothStorm * 1.1);
      if (starVisibility > 0.02) {
        for (let b = 0; b < 3; b++) {
          const bucketAlpha = starVisibility * (0.28 + b * 0.16);
          ctx.fillStyle = `rgba(222, 234, 250, ${bucketAlpha.toFixed(3)})`;
          ctx.beginPath();
          for (let i = 0; i < STAR_COUNT; i++) {
            const st = stars[i];
            const twinkle = 0.55 + 0.45 * Math.sin(simTime * st.speed + st.phase);
            const bucket = twinkle < 0.42 ? 0 : twinkle < 0.76 ? 1 : 2;
            if (bucket !== b) continue;
            const sx = st.x * w;
            const sy = st.y * h;
            ctx.moveTo(sx + st.r, sy);
            ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }

      const orbX = w * 0.74;
      const orbY = horizonY * 0.44;
      const orbCalmVisibility = Math.max(0.14, 1 - smoothStorm * 0.8);
      const glowRadius = Math.min(w, h) * (0.3 + orbCalmVisibility * 0.18);
      const orbKey = `${Math.round(smoothNight * 50)}|${Math.round(orbCalmVisibility * 40)}|${w}|${h}`;
      if (orbKey !== cachedOrbKey || !cachedOrbGrad) {
        cachedOrbKey = orbKey;
        const g = ctx.createRadialGradient(orbX, orbY, 2, orbX, orbY, glowRadius);
        const r0 = Math.round(lerp(170, 210, smoothNight));
        const g0 = Math.round(lerp(232, 228, smoothNight));
        const b0 = Math.round(lerp(224, 252, smoothNight));
        const a0 = lerp(0.28, 0.3, smoothNight) * orbCalmVisibility;
        const r1 = Math.round(lerp(105, 120, smoothNight));
        const g1 = Math.round(lerp(185, 158, smoothNight));
        const b1 = Math.round(lerp(194, 208, smoothNight));
        const a1 = lerp(0.11, 0.12, smoothNight) * orbCalmVisibility;
        const r2 = Math.round(lerp(20, 6, smoothNight));
        const g2 = Math.round(lerp(48, 11, smoothNight));
        const b2 = Math.round(lerp(66, 19, smoothNight));
        g.addColorStop(0, `rgba(${r0}, ${g0}, ${b0}, ${a0.toFixed(3)})`);
        g.addColorStop(0.41, `rgba(${r1}, ${g1}, ${b1}, ${a1.toFixed(3)})`);
        g.addColorStop(1, `rgba(${r2}, ${g2}, ${b2}, 0)`);
        cachedOrbGrad = g;
      }
      ctx.fillStyle = cachedOrbGrad;
      ctx.fillRect(0, 0, w, horizonY + 6);

      if (orbCalmVisibility > 0.22) {
        const discR = Math.round(lerp(225, 228, smoothNight));
        const discG = Math.round(lerp(248, 238, smoothNight));
        const discB = Math.round(lerp(244, 252, smoothNight));
        const discA = lerp(0.56, 0.62, smoothNight) * orbCalmVisibility;
        ctx.fillStyle = `rgba(${discR}, ${discG}, ${discB}, ${discA.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(orbX, orbY, lerp(14, 12, smoothNight), 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Sheet lightning horizon flash coupled to thunder events (softened in Night Mode)
      const flash = s.isPlaying ? s.telemetry.lightningFlash * (1 - smoothNight * 0.58) : 0;
      if (flash > 0.015) {
        const fAlpha = Math.min(0.46, flash * 0.42);
        const fx = w * 0.38;
        const fy = horizonY * 0.78;
        const fr = w * 0.7;
        const prevFlashAlpha = ctx.globalAlpha;
        ctx.globalAlpha = fAlpha;
        ctx.drawImage(flashSprite, fx - fr, fy - fr, fr * 2, fr * 2);
        ctx.globalAlpha = prevFlashAlpha;
      }

      // 4. Drifting coastal cloud & mist bands (reuses pre-rendered offscreen sprite)
      const windSpeedBoost = s.layers.wind.enabled
        ? 0.5 + (s.layers.wind.intensity / 100) * 2.4 + s.telemetry.gustEnergy * 0.9
        : 0.45;
      const cloudDensity = 0.28 + smoothStorm * 0.72;
      const cr = Math.round(lerp(lerp(130, 56, smoothStorm), 42, smoothNight));
      const cgCol = Math.round(lerp(lerp(168, 72, smoothStorm), 58, smoothNight));
      const cb = Math.round(lerp(lerp(186, 90, smoothStorm), 82, smoothNight));
      updateCloudSprite(cr, cgCol, cb);

      const prevAlpha = ctx.globalAlpha;
      for (let i = 0; i < CLOUD_COUNT; i++) {
        const c = clouds[i];
        c.x += c.speed * windSpeedBoost * dt * motionScale;
        if (c.x - c.w > 1.05) c.x = -c.w - 0.05;

        const cx = c.x * w;
        const cy = c.y * h;
        const rx = c.w * w * 0.65;
        const ry = c.h * h;
        ctx.globalAlpha = c.opacity * cloudDensity * (1 - smoothNight * 0.35);
        ctx.drawImage(cloudSprite, cx - rx, cy - ry, rx * 2, ry * 2);
      }
      ctx.globalAlpha = prevAlpha;

      // 5. Distant Lighthouse Beam when Foghorn layer is enabled
      if (s.layers.foghorn.enabled && s.layers.foghorn.level > 0) {
        const sweep = Math.max(0, Math.sin(simTime * 0.55));
        const beamAlpha = Math.pow(sweep, 4) * lerp(0.28, 0.32, smoothNight);
        if (beamAlpha > 0.005) {
          const lx = w * 0.14;
          const ly = horizonY - 5;
          const lr = w * 0.24;
          const prevLhAlpha = ctx.globalAlpha;
          ctx.globalAlpha = Math.min(1, beamAlpha * 1.45);
          ctx.drawImage(lighthouseSprite, lx - lr, ly - lr, lr * 2, lr * 2);
          ctx.globalAlpha = prevLhAlpha;
        }
      }

      // 6. Ocean Body (cached gradient)
      const seaTopR = Math.round(lerp(lerp(16, 13, smoothStorm), 14, smoothNight));
      const seaTopG = Math.round(lerp(lerp(48, 28, smoothStorm), 26, smoothNight));
      const seaTopB = Math.round(lerp(lerp(66, 40, smoothStorm), 44, smoothNight));
      const seaBotR = Math.round(lerp(lerp(8, 6, smoothStorm), 5, smoothNight));
      const seaBotG = Math.round(lerp(lerp(22, 13, smoothStorm), 11, smoothNight));
      const seaBotB = Math.round(lerp(lerp(33, 21, smoothStorm), 21, smoothNight));

      const seaKey = `${seaTopR},${seaTopG},${seaTopB}|${seaBotR},${seaBotG},${seaBotB}|${h}`;
      if (seaKey !== cachedSeaKey || !cachedSeaGrad) {
        cachedSeaKey = seaKey;
        const grad = ctx.createLinearGradient(0, horizonY, 0, h);
        grad.addColorStop(0, `rgb(${seaTopR},${seaTopG},${seaTopB})`);
        grad.addColorStop(1, `rgb(${seaBotR},${seaBotG},${seaBotB})`);
        cachedSeaGrad = grad;
      }
      ctx.fillStyle = cachedSeaGrad;
      ctx.fillRect(0, horizonY - 2, w, h - horizonY + 4);

      // Clearer silver-blue moonlight shimmer path on water in Night Mode (cached gradient)
      if (orbCalmVisibility > 0.18) {
        const shimmerAlpha = lerp(0.16, 0.24, smoothNight) * orbCalmVisibility;
        const shR = Math.round(lerp(145, 196, smoothNight));
        const shG = Math.round(lerp(224, 220, smoothNight));
        const shB = Math.round(lerp(216, 248, smoothNight));
        const shimmerKey = `${shR},${shG},${shB}|${Math.round(shimmerAlpha * 100)}|${h}`;
        if (shimmerKey !== cachedShimmerKey || !cachedShimmerGrad) {
          cachedShimmerKey = shimmerKey;
          const sg = ctx.createLinearGradient(0, horizonY, 0, h * 0.9);
          sg.addColorStop(0, `rgba(${shR}, ${shG}, ${shB}, ${shimmerAlpha.toFixed(3)})`);
          sg.addColorStop(1, 'rgba(0,0,0,0)');
          cachedShimmerGrad = sg;
        }
        ctx.fillStyle = cachedShimmerGrad;
        ctx.beginPath();
        ctx.moveTo(orbX - 20, horizonY);
        ctx.lineTo(orbX + 20, horizonY);
        ctx.lineTo(orbX + 82, h * 0.92);
        ctx.lineTo(orbX - 82, h * 0.92);
        ctx.closePath();
        ctx.fill();
      }

      // 4 Undulating Ocean Wave Ridges (compute ridge points ONCE per ridge into typed arrays)
      const waveIntensity = s.layers.waves.enabled ? s.layers.waves.intensity / 100 : 0.18;
      const waveSpeed = 0.72 + waveIntensity * 1.45;
      const waveAmpBase = (5 + waveIntensity * 14.5) * (0.65 + smoothWaveEnergy * 0.72);
      const step = Math.max(8, Math.floor(w / 52));
      const pointCount = Math.floor((w + step) / step) + 1;
      if (pointCount > ridgeX.length) {
        ridgeX = new Float32Array(pointCount + 16);
        ridgeY = new Float32Array(pointCount + 16);
      }

      for (let layerIdx = 0; layerIdx < 4; layerIdx++) {
        const depthT = layerIdx / 3;
        const baseY = horizonY + 6 + depthT * (h - horizonY - 14) * 0.84;
        const amp = waveAmpBase * (0.45 + depthT * 0.85);
        const freq = (0.0085 - depthT * 0.0022) * (1 + waveIntensity * 0.45);
        const speed = waveSpeed * (0.65 + depthT * 0.55) * (layerIdx % 2 === 0 ? 1 : -0.82);

        let nPts = 0;
        for (let x = 0; x <= w + step; x += step) {
          ridgeX[nPts] = x;
          ridgeY[nPts] =
            baseY +
            Math.sin(x * freq + simTime * speed + layerIdx * 1.9) * amp +
            Math.sin(x * freq * 1.73 - simTime * speed * 0.72 + layerIdx) * amp * 0.35;
          nPts++;
        }

        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let p = 0; p < nPts; p++) {
          ctx.lineTo(ridgeX[p], ridgeY[p]);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const ridgeLift = lerp(4, (1 - depthT) * 9 + 4, smoothNight);
        const r = Math.round(lerp(seaTopR + ridgeLift, seaBotR + 2, depthT));
        const g = Math.round(lerp(seaTopG + ridgeLift * 1.35, seaBotG + 4, depthT));
        const b = Math.round(lerp(seaTopB + ridgeLift * 1.85, seaBotB + 7, depthT));
        ctx.fillStyle = `rgba(${r},${g},${b},${(0.82 + depthT * 0.16).toFixed(2)})`;
        ctx.fill();

        const baseFoam = 0.16 + smoothWaveEnergy * 0.24 + waveIntensity * 0.16;
        const foamAlpha = Math.min(
          0.72,
          baseFoam * (0.55 + depthT * 0.5) * lerp(0.92, 1.08, smoothNight),
        );
        const foamR = Math.round(lerp(182, 186, smoothNight));
        const foamG = Math.round(lerp(236, 214, smoothNight));
        const foamB = Math.round(lerp(232, 244, smoothNight));
        ctx.strokeStyle = `rgba(${foamR}, ${foamG}, ${foamB}, ${foamAlpha.toFixed(3)})`;
        ctx.lineWidth = (1.35 + depthT * 0.65) * lerp(1.0, 1.12, smoothNight);
        ctx.beginPath();
        if (nPts > 0) {
          ctx.moveTo(ridgeX[0], ridgeY[0]);
          for (let p = 1; p < nPts; p++) {
            ctx.lineTo(ridgeX[p], ridgeY[p]);
          }
        }
        ctx.stroke();
      }

      // 7. Wind-slanted Rain Streaks — batched into 3 alpha buckets (3 strokes total per frame)
      if (s.layers.rain.enabled && s.layers.rain.level > 0) {
        const rainLevel = s.layers.rain.level / 100;
        const rainInt = s.layers.rain.intensity / 100;
        const activeDrops = Math.floor(
          (22 + rainInt * (MAX_RAIN - 22)) * (0.38 + rainLevel * 0.62),
        );
        const windSlant =
          (s.layers.wind.enabled ? (s.layers.wind.intensity / 100) * 0.34 : 0.05) +
          s.telemetry.gustEnergy * 0.14;

        ctx.lineWidth = lerp(1.05, 1.2, smoothNight);
        const rainR = Math.round(lerp(202, 194, smoothNight));
        const rainG = Math.round(lerp(232, 218, smoothNight));
        const rainB = Math.round(lerp(242, 245, smoothNight));
        const dropColorBase = `${rainR}, ${rainG}, ${rainB}`;
        const nightRainBoost = lerp(1.0, 1.18, smoothNight);
        const lenScale = 0.75 + rainInt * 0.9;
        const speedScale = (0.9 + rainInt * 1.35) * dt * motionScale;

        for (let i = 0; i < activeDrops; i++) {
          const p = rain[i];
          const vy = p.speed * speedScale;
          p.y += vy;
          p.x -= vy * windSlant;

          if (p.y > 1.05) {
            p.y = -0.05;
            p.x = Math.random() * 1.2;
          }
          if (p.x < -0.1) {
            p.x = 1.1;
          }
        }

        for (let bucket = 0; bucket < 3; bucket++) {
          const alpha = Math.min(
            0.78,
            RAIN_BUCKET_ALPHA[bucket] * (0.5 + rainLevel * 0.5) * nightRainBoost,
          );
          ctx.strokeStyle = `rgba(${dropColorBase}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          for (let i = bucket; i < activeDrops; i += 3) {
            const p = rain[i];
            const px = p.x * w;
            const py = p.y * h;
            const length = p.len * lenScale;
            ctx.moveTo(px, py);
            ctx.lineTo(px - length * windSlant, py + length);
          }
          ctx.stroke();
        }
      }
    };

    const setForeground = (visible: boolean) => {
      if (isForeground === visible) return;
      isForeground = visible;
      if (visible) {
        lastPerf = performance.now();
        if (rafId === 0) {
          rafId = window.requestAnimationFrame(renderFrame);
        }
      } else if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleAppVisibility = (event: Event) => {
      const detail = (event as CustomEvent<{visible?: boolean}>).detail;
      if (typeof detail?.visible === 'boolean') {
        setForeground(detail.visible);
      }
    };

    const handleDocumentVisibility = () => {
      setForeground(document.visibilityState === 'visible');
    };

    window.addEventListener('littoral:appVisibility', handleAppVisibility);
    document.addEventListener('visibilitychange', handleDocumentVisibility);

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      if (typeof motionMediaQuery.removeEventListener === 'function') {
        motionMediaQuery.removeEventListener('change', handleMotionChange);
      } else if (typeof motionMediaQuery.removeListener === 'function') {
        motionMediaQuery.removeListener(handleMotionChange);
      }
      window.removeEventListener('littoral:appVisibility', handleAppVisibility);
      document.removeEventListener('visibilitychange', handleDocumentVisibility);
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={t.horizon.canvasAria}
      className={`block w-full h-full ${className}`}
    />
  );
};
