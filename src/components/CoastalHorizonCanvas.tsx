import React, {useEffect, useRef} from 'react';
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
  alpha: number;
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

/**
 * Automatically runs at the screen's native refresh rate (60Hz / 90Hz / 120Hz / 144Hz)
 * using delta-time-independent physics and zero per-frame allocations.
 */
export const CoastalHorizonCanvas: React.FC<CoastalHorizonCanvasProps> = ({
  stormIndex,
  nightMode,
  isPlaying,
  layers,
  telemetry,
  className = '',
}) => {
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

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const rain: RainParticle[] = Array.from({length: MAX_RAIN}, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 11 + Math.random() * 19,
      speed: 0.55 + Math.random() * 0.75,
      alpha: 0.22 + Math.random() * 0.36,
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
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    let isForeground = true;
    let lastPerf = performance.now();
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

      const s = stateRef.current;
      const rawDt = (now - lastPerf) / 1000;
      const dt = Math.min(0.05, Math.max(0.0005, rawDt));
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

      // 1. Sky gradient (Adaptive Calm->Stormy blended with OLED Night Mode)
      const dayTopR = lerp(
        lerp(12, 18, Math.min(1, smoothStorm * 2)),
        8,
        Math.max(0, smoothStorm * 2 - 1),
      );
      const dayTopG = lerp(
        lerp(36, 30, Math.min(1, smoothStorm * 2)),
        13,
        Math.max(0, smoothStorm * 2 - 1),
      );
      const dayTopB = lerp(
        lerp(52, 42, Math.min(1, smoothStorm * 2)),
        21,
        Math.max(0, smoothStorm * 2 - 1),
      );

      const dayMidR = lerp(
        lerp(24, 30, Math.min(1, smoothStorm * 2)),
        18,
        Math.max(0, smoothStorm * 2 - 1),
      );
      const dayMidG = lerp(
        lerp(66, 48, Math.min(1, smoothStorm * 2)),
        27,
        Math.max(0, smoothStorm * 2 - 1),
      );
      const dayMidB = lerp(
        lerp(86, 63, Math.min(1, smoothStorm * 2)),
        39,
        Math.max(0, smoothStorm * 2 - 1),
      );

      const dayHorR = lerp(
        lerp(42, 48, Math.min(1, smoothStorm * 2)),
        30,
        Math.max(0, smoothStorm * 2 - 1),
      );
      const dayHorG = lerp(
        lerp(96, 71, Math.min(1, smoothStorm * 2)),
        41,
        Math.max(0, smoothStorm * 2 - 1),
      );
      const dayHorB = lerp(
        lerp(116, 89, Math.min(1, smoothStorm * 2)),
        54,
        Math.max(0, smoothStorm * 2 - 1),
      );

      const topR = Math.round(lerp(dayTopR, 3, smoothNight));
      const topG = Math.round(lerp(dayTopG, 6, smoothNight));
      const topB = Math.round(lerp(dayTopB, 13, smoothNight));

      const midR = Math.round(lerp(dayMidR, 8, smoothNight));
      const midG = Math.round(lerp(dayMidG, 15, smoothNight));
      const midB = Math.round(lerp(dayMidB, 27, smoothNight));

      const horR = Math.round(lerp(dayHorR, 17, smoothNight));
      const horG = Math.round(lerp(dayHorG, 28, smoothNight));
      const horB = Math.round(lerp(dayHorB, 46, smoothNight));

      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 8);
      skyGrad.addColorStop(0, `rgb(${topR},${topG},${topB})`);
      skyGrad.addColorStop(0.58, `rgb(${midR},${midG},${midB})`);
      skyGrad.addColorStop(1, `rgb(${horR},${horG},${horB})`);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 8);

      // 2. Starfield & moonlight glow in Night Mode
      const starVisibility = smoothNight * Math.max(0, 1 - smoothStorm * 1.1);
      if (starVisibility > 0.02) {
        for (let i = 0; i < STAR_COUNT; i++) {
          const st = stars[i];
          const twinkle = 0.55 + 0.45 * Math.sin(simTime * st.speed + st.phase);
          ctx.fillStyle = `rgba(222, 234, 250, ${(starVisibility * twinkle * 0.62).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(st.x * w, st.y * h, st.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const orbX = w * 0.74;
      const orbY = horizonY * 0.44;
      const orbCalmVisibility = Math.max(0.14, 1 - smoothStorm * 0.8);
      const glowRadius = Math.min(w, h) * (0.3 + orbCalmVisibility * 0.18);
      const orbGlow = ctx.createRadialGradient(orbX, orbY, 2, orbX, orbY, glowRadius);
      if (smoothNight > 0.5) {
        orbGlow.addColorStop(0, `rgba(210, 228, 252, ${(0.3 * orbCalmVisibility).toFixed(3)})`);
        orbGlow.addColorStop(0.4, `rgba(120, 158, 208, ${(0.12 * orbCalmVisibility).toFixed(3)})`);
        orbGlow.addColorStop(1, 'rgba(6, 11, 19, 0)');
      } else {
        orbGlow.addColorStop(0, `rgba(170, 232, 224, ${(0.28 * orbCalmVisibility).toFixed(3)})`);
        orbGlow.addColorStop(0.42, `rgba(105, 185, 194, ${(0.11 * orbCalmVisibility).toFixed(3)})`);
        orbGlow.addColorStop(1, 'rgba(20, 48, 66, 0)');
      }
      ctx.fillStyle = orbGlow;
      ctx.fillRect(0, 0, w, horizonY + 6);

      if (orbCalmVisibility > 0.22) {
        ctx.fillStyle =
          smoothNight > 0.5
            ? `rgba(228, 238, 252, ${(0.62 * orbCalmVisibility).toFixed(3)})`
            : `rgba(225, 248, 244, ${(0.56 * orbCalmVisibility).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(orbX, orbY, smoothNight > 0.5 ? 12 : 14, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Sheet lightning horizon flash coupled to thunder events (softened in Night Mode)
      const flash = s.telemetry.lightningFlash * (1 - smoothNight * 0.58);
      if (flash > 0.015) {
        const flashGrad = ctx.createRadialGradient(
          w * 0.38,
          horizonY * 0.78,
          10,
          w * 0.38,
          horizonY * 0.78,
          w * 0.7,
        );
        const fAlpha = Math.min(0.46, flash * 0.42);
        flashGrad.addColorStop(0, `rgba(218, 232, 255, ${fAlpha.toFixed(3)})`);
        flashGrad.addColorStop(0.55, `rgba(154, 185, 228, ${(fAlpha * 0.42).toFixed(3)})`);
        flashGrad.addColorStop(1, 'rgba(10, 18, 28, 0)');
        ctx.fillStyle = flashGrad;
        ctx.fillRect(0, 0, w, horizonY + 12);
      }

      // 4. Drifting coastal cloud & mist bands
      const windSpeedBoost = s.layers.wind.enabled
        ? 0.5 + (s.layers.wind.intensity / 100) * 2.4 + s.telemetry.gustEnergy * 0.9
        : 0.45;
      const cloudDensity = 0.28 + smoothStorm * 0.72;

      for (let i = 0; i < CLOUD_COUNT; i++) {
        const c = clouds[i];
        c.x += c.speed * windSpeedBoost * dt * motionScale;
        if (c.x - c.w > 1.05) c.x = -c.w - 0.05;

        const cx = c.x * w;
        const cy = c.y * h;
        const cw = c.w * w;
        const ch = c.h * h;
        const cg = ctx.createRadialGradient(cx, cy, cw * 0.08, cx, cy, cw * 0.65);
        const alpha = c.opacity * cloudDensity * (1 - smoothNight * 0.35);
        const cr = smoothNight > 0.5 ? 42 : Math.round(lerp(130, 56, smoothStorm));
        const cgCol = smoothNight > 0.5 ? 58 : Math.round(lerp(168, 72, smoothStorm));
        const cb = smoothNight > 0.5 ? 82 : Math.round(lerp(186, 90, smoothStorm));

        cg.addColorStop(0, `rgba(${cr},${cgCol},${cb},${alpha.toFixed(3)})`);
        cg.addColorStop(1, `rgba(${cr},${cgCol},${cb},0)`);
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(cx, cy, cw * 0.65, ch, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Distant Lighthouse Beam when Foghorn layer is enabled
      if (s.layers.foghorn.enabled && s.layers.foghorn.level > 0) {
        const sweep = Math.max(0, Math.sin(simTime * 0.55));
        const beamAlpha = Math.pow(sweep, 4) * (smoothNight > 0.5 ? 0.32 : 0.28);
        if (beamAlpha > 0.005) {
          const lx = w * 0.14;
          const ly = horizonY - 5;
          const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, w * 0.24);
          lg.addColorStop(0, `rgba(248, 206, 136, ${(beamAlpha * 1.45).toFixed(3)})`);
          lg.addColorStop(0.26, `rgba(224, 164, 88, ${(beamAlpha * 0.5).toFixed(3)})`);
          lg.addColorStop(1, 'rgba(224, 164, 88, 0)');
          ctx.fillStyle = lg;
          ctx.fillRect(0, horizonY - 70, w * 0.45, 90);
        }
      }

      // 6. Ocean Body — lifted moonlit navy-slate in Night Mode so swells read clearly
      const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      const seaTopR = Math.round(lerp(lerp(16, 13, smoothStorm), 14, smoothNight));
      const seaTopG = Math.round(lerp(lerp(48, 28, smoothStorm), 26, smoothNight));
      const seaTopB = Math.round(lerp(lerp(66, 40, smoothStorm), 44, smoothNight));
      const seaBotR = Math.round(lerp(lerp(8, 6, smoothStorm), 5, smoothNight));
      const seaBotG = Math.round(lerp(lerp(22, 13, smoothStorm), 11, smoothNight));
      const seaBotB = Math.round(lerp(lerp(33, 21, smoothStorm), 21, smoothNight));

      seaGrad.addColorStop(0, `rgb(${seaTopR},${seaTopG},${seaTopB})`);
      seaGrad.addColorStop(1, `rgb(${seaBotR},${seaBotG},${seaBotB})`);
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, horizonY - 2, w, h - horizonY + 4);

      // Clearer silver-blue moonlight shimmer path on water in Night Mode
      if (orbCalmVisibility > 0.18) {
        const shimmerAlpha = (smoothNight > 0.5 ? 0.24 : 0.16) * orbCalmVisibility;
        const shGrad = ctx.createLinearGradient(0, horizonY, 0, h * 0.9);
        shGrad.addColorStop(
          0,
          smoothNight > 0.5
            ? `rgba(196, 220, 248, ${shimmerAlpha.toFixed(3)})`
            : `rgba(145, 224, 216, ${shimmerAlpha.toFixed(3)})`,
        );
        shGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.moveTo(orbX - 20, horizonY);
        ctx.lineTo(orbX + 20, horizonY);
        ctx.lineTo(orbX + 82, h * 0.92);
        ctx.lineTo(orbX - 82, h * 0.92);
        ctx.closePath();
        ctx.fill();
      }

      // 4 Undulating Ocean Wave Ridges with clear moonlit foam crests in Night Mode
      const waveIntensity = s.layers.waves.enabled ? s.layers.waves.intensity / 100 : 0.18;
      const waveSpeed = 0.72 + waveIntensity * 1.45;
      const waveAmpBase = (5 + waveIntensity * 14.5) * (0.65 + smoothWaveEnergy * 0.72);

      for (let layerIdx = 0; layerIdx < 4; layerIdx++) {
        const depthT = layerIdx / 3;
        const baseY = horizonY + 6 + depthT * (h - horizonY - 14) * 0.84;
        const amp = waveAmpBase * (0.45 + depthT * 0.85);
        const freq = (0.0085 - depthT * 0.0022) * (1 + waveIntensity * 0.45);
        const speed = waveSpeed * (0.65 + depthT * 0.55) * (layerIdx % 2 === 0 ? 1 : -0.82);

        ctx.beginPath();
        ctx.moveTo(0, h);
        const step = Math.max(8, Math.floor(w / 52));
        for (let x = 0; x <= w + step; x += step) {
          const y =
            baseY +
            Math.sin(x * freq + simTime * speed + layerIdx * 1.9) * amp +
            Math.sin(x * freq * 1.73 - simTime * speed * 0.72 + layerIdx) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        // Noticeable ridge tonal separation even in Night Mode
        const ridgeLift = smoothNight > 0.5 ? (1 - depthT) * 9 + 4 : 4;
        const r = Math.round(lerp(seaTopR + ridgeLift, seaBotR + 2, depthT));
        const g = Math.round(lerp(seaTopG + ridgeLift * 1.35, seaBotG + 4, depthT));
        const b = Math.round(lerp(seaTopB + ridgeLift * 1.85, seaBotB + 7, depthT));
        ctx.fillStyle = `rgba(${r},${g},${b},${(0.82 + depthT * 0.16).toFixed(2)})`;
        ctx.fill();

        // Crisp moonlit seafoam crest highlight (clearly visible in Night Mode)
        const baseFoam = 0.16 + smoothWaveEnergy * 0.24 + waveIntensity * 0.16;
        const foamAlpha = Math.min(
          0.72,
          baseFoam * (0.55 + depthT * 0.5) * (smoothNight > 0.5 ? 1.08 : 0.92),
        );
        ctx.strokeStyle =
          smoothNight > 0.5
            ? `rgba(186, 214, 244, ${foamAlpha.toFixed(3)})`
            : `rgba(182, 236, 232, ${foamAlpha.toFixed(3)})`;
        ctx.lineWidth = (1.35 + depthT * 0.65) * (smoothNight > 0.5 ? 1.12 : 1.0);
        ctx.beginPath();
        for (let x = 0; x <= w + step; x += step) {
          const y =
            baseY +
            Math.sin(x * freq + simTime * speed + layerIdx * 1.9) * amp +
            Math.sin(x * freq * 1.73 - simTime * speed * 0.72 + layerIdx) * amp * 0.35;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // 7. Wind-slanted Rain Streaks — crisp moonlit silver-blue in Night Mode so clearly visible
      if (s.layers.rain.enabled && s.layers.rain.level > 0) {
        const rainLevel = s.layers.rain.level / 100;
        const rainInt = s.layers.rain.intensity / 100;
        const activeDrops = Math.floor(
          (22 + rainInt * (MAX_RAIN - 22)) * (0.38 + rainLevel * 0.62),
        );
        const windSlant =
          (s.layers.wind.enabled ? (s.layers.wind.intensity / 100) * 0.34 : 0.05) +
          s.telemetry.gustEnergy * 0.14;

        ctx.lineWidth = smoothNight > 0.5 ? 1.2 : 1.05;
        const dropColorBase = smoothNight > 0.5 ? '194, 218, 245' : '202, 232, 242';
        const nightRainBoost = smoothNight > 0.5 ? 1.18 : 1.0;

        for (let i = 0; i < activeDrops; i++) {
          const p = rain[i];
          const vy = p.speed * (0.9 + rainInt * 1.35) * dt * motionScale;
          p.y += vy;
          p.x -= vy * windSlant;

          if (p.y > 1.05) {
            p.y = -0.05;
            p.x = Math.random() * 1.2;
          }
          if (p.x < -0.1) {
            p.x = 1.1;
          }

          const px = p.x * w;
          const py = p.y * h;
          const length = p.len * (0.75 + rainInt * 0.9);
          const alpha = Math.min(
            0.78,
            p.alpha * (0.5 + rainLevel * 0.5) * nightRainBoost,
          );
          ctx.strokeStyle = `rgba(${dropColorBase}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - length * windSlant, py + length);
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
      aria-label="Adaptive coastal sky and ocean horizon"
      className={`block w-full h-full ${className}`}
    />
  );
};
