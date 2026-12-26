/**
 * Self-contained AudioWorkletProcessor code for physically grounded liquid synthesis:
 * - Output 0: Low-density Original Velvet Noise (300-950 pulses/s) for high-kurtosis wave foam fizz
 * - Output 1: Bounded 20-voice van den Doel rising-pitch Minnaert bubble pool for breaking surf & swash
 * - Output 2: Hansen width-extended sparse grit noise (mid-field "boiling" anti-wind rain bridge)
 * - Output 3: Ultra-smooth stereo Velvet (2200 pps) + Paul Kellet 6-state pink noise for far rain sheet
 * - Output 4: Bounded 28-voice van den Doel Minnaert puddle bubbles + Liu et al. dipole impact clicks
 *
 * Uses independent L/R xorshift32 PRNGs (IACC ~ 0), zero per-frame allocations,
 * and exact sample-by-sample phase integration for rising-pitch bubble chirps.
 */
export const LIQUID_WORKLET_CODE = `
class LittoralLiquidProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'foamDensity', defaultValue: 1850, minValue: 1200, maxValue: 3200, automationRate: 'k-rate' },
      { name: 'waveBubbleRate', defaultValue: 0, minValue: 0, maxValue: 90, automationRate: 'k-rate' },
      { name: 'waveBubbleGain', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      { name: 'rainSparseRate', defaultValue: 220, minValue: 40, maxValue: 1200, automationRate: 'k-rate' },
      { name: 'rainGrit', defaultValue: 0.58, minValue: 0.35, maxValue: 0.9, automationRate: 'k-rate' },
      { name: 'rainBubbleRate', defaultValue: 0, minValue: 0, maxValue: 120, automationRate: 'k-rate' },
      { name: 'rainBubbleGain', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      { name: 'rainIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'windSuppress', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    // Independent PRNG states for uncorrelated stereo channels
    this.seedL = 0x9e3779b9;
    this.seedR = 0x85ebca6b;
    this.seedE = 0xc2b2ae35;

    // Output 0: Smooth high-density Velvet Sea-Foam state (L & R, above 1554 pps smoothness threshold)
    this.foamCountL = 0;
    this.foamImpulseL = 6;
    this.foamSignL = 1;
    this.foamLpL = 0;
    this.foamCountR = 0;
    this.foamImpulseR = 11;
    this.foamSignR = -1;
    this.foamLpR = 0;

    // Output 2: Width-extended Sparse Grit Noise state (L & R, windowed bursts)
    this.sparseRemL = 0;
    this.sparseLenL = 1;
    this.sparseAmpL = 0;
    this.sparseRemR = 0;
    this.sparseLenR = 1;
    this.sparseAmpR = 0;

    // Output 3: Smooth 2200 pps Velvet + Paul Kellet 6-state Stereo Pink Noise
    this.sheetCountL = 0;
    this.sheetImpulseL = 4;
    this.sheetSignL = 1;
    this.sheetCountR = 0;
    this.sheetImpulseR = 9;
    this.sheetSignR = -1;
    this.pkL = new Float32Array(7);
    this.pkR = new Float32Array(7);

    // Output 1: Wave Minnaert Bubble Pool (20 voices)
    this.wavePoolSize = 20;
    this.wActive = new Uint8Array(this.wavePoolSize);
    this.wPhase = new Float64Array(this.wavePoolSize);
    this.wF0 = new Float32Array(this.wavePoolSize);
    this.wD = new Float32Array(this.wavePoolSize);
    this.wXi = new Float32Array(this.wavePoolSize);
    this.wT = new Float32Array(this.wavePoolSize);
    this.wEnv = new Float32Array(this.wavePoolSize);
    this.wDecay = new Float32Array(this.wavePoolSize);
    this.wGainL = new Float32Array(this.wavePoolSize);
    this.wGainR = new Float32Array(this.wavePoolSize);

    // Output 4: Rain Puddle Minnaert Bubble + Dipole Click Pool (48 voices so heavy rain never saturates)
    this.rainPoolSize = 48;
    this.rActive = new Uint8Array(this.rainPoolSize);
    this.rPhase = new Float64Array(this.rainPoolSize);
    this.rF0 = new Float32Array(this.rainPoolSize);
    this.rD = new Float32Array(this.rainPoolSize);
    this.rXi = new Float32Array(this.rainPoolSize);
    this.rT = new Float32Array(this.rainPoolSize);
    this.rEnv = new Float32Array(this.rainPoolSize);
    this.rDecay = new Float32Array(this.rainPoolSize);
    this.rGainL = new Float32Array(this.rainPoolSize);
    this.rGainR = new Float32Array(this.rainPoolSize);
    this.rClickPhase = new Float64Array(this.rainPoolSize);
    this.rClickOmega = new Float32Array(this.rainPoolSize);
    this.rClickEnv = new Float32Array(this.rainPoolSize);
    this.rClickDecay = new Float32Array(this.rainPoolSize);
  }

  randL() {
    let x = this.seedL | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedL = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  randR() {
    let x = this.seedR | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedR = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  randE() {
    let x = this.seedE | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedE = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  kelletPink(white, s) {
    s[0] = 0.99886 * s[0] + white * 0.0555179;
    s[1] = 0.99332 * s[1] + white * 0.0750759;
    s[2] = 0.96900 * s[2] + white * 0.1538520;
    s[3] = 0.86650 * s[3] + white * 0.3104856;
    s[4] = 0.55000 * s[4] + white * 0.5329522;
    s[5] = -0.7616 * s[5] - white * 0.0168980;
    const out = (s[0] + s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + white * 0.5362) * 0.11;
    s[6] = white * 0.115926;
    return out;
  }

  pickFreeVoice(activeArr, envArr, size) {
    let quietIdx = 0;
    let minEnv = 999;
    for (let i = 0; i < size; i++) {
      if (!activeArr[i]) return i;
      if (envArr[i] < minEnv) {
        minEnv = envArr[i];
        quietIdx = i;
      }
    }
    // Reuse the quietest voice cleanly (paired with smooth onset ramp so it never stalls or clicks)
    return quietIdx;
  }

  spawnWaveBubble(dt) {
    const idx = this.pickFreeVoice(this.wActive, this.wEnv, this.wavePoolSize);

    // Warm submerged surf bubbles (r = 1.1mm..5.5mm -> 545Hz..2720Hz, zero high-pitched clicks)
    const rMin = 0.0011;
    const rMax = 0.0055;
    const p = -1.2; // gamma = 2.2
    const u = this.randE();
    const r = Math.pow(Math.pow(rMin, p) + u * (Math.pow(rMax, p) - Math.pow(rMin, p)), 1 / p);

    const f0 = Math.min(sampleRate * 0.32, 3.0 / r);
    const d = 0.13 / r + 0.0072 * Math.pow(r, -1.5);
    const depth = Math.pow(this.randE(), 3.8);
    const amp = (0.025 + 0.18 * depth) * Math.min(1.0, Math.pow(r * 1000, 0.45));
    const pan = (this.randE() - 0.5) * 1.4;
    const theta = (pan * 0.5 + 0.5) * 1.5707963;

    this.wActive[idx] = 1;
    this.wPhase[idx] = 0;
    this.wF0[idx] = f0;
    this.wD[idx] = d;
    this.wXi[idx] = depth > 0.42 ? 0.09 : 0.03;
    this.wT[idx] = 0;
    this.wEnv[idx] = amp;
    this.wDecay[idx] = Math.exp(-d * dt);
    this.wGainL[idx] = Math.cos(theta);
    this.wGainR[idx] = Math.sin(theta);
  }

  spawnRainBubble(dt, rainIntensity, windSuppress) {
    const idx = this.pickFreeVoice(this.rActive, this.rEnv, this.rainPoolSize);

    // Marshall-Palmer drop-size shift + physical wind suppression of fragile high-frequency bubbles
    const gamma = 5.4 - rainIntensity * 1.65 - windSuppress * 0.8;
    const rMin = 0.00042 + windSuppress * 0.00045;
    const rMax = 0.0032 + rainIntensity * 0.0030;
    const p = 1.0 - gamma;
    const u = this.randE();
    const r = Math.pow(Math.pow(rMin, p) + u * (Math.pow(rMax, p) - Math.pow(rMin, p)), 1 / p);

    const f0 = Math.min(sampleRate * 0.36, 3.0 / r);
    const d = 0.13 / r + 0.0072 * Math.pow(r, -1.5);
    const depth = Math.pow(this.randE(), 4.2);
    const amp = (0.03 + 0.28 * depth) * Math.min(1.1, Math.pow(r * 1000, 0.42));
    const pan = (this.randE() - 0.5) * 1.75;
    const theta = (pan * 0.5 + 0.5) * 1.5707963;

    this.rActive[idx] = 1;
    this.rPhase[idx] = 0;
    this.rF0[idx] = f0;
    this.rD[idx] = d;
    this.rXi[idx] = depth > 0.35 ? 0.1 : 0.025;
    this.rT[idx] = 0;
    this.rEnv[idx] = amp;
    this.rDecay[idx] = Math.exp(-d * dt);
    this.rGainL[idx] = Math.cos(theta);
    this.rGainR[idx] = Math.sin(theta);

    const fClick = 1600 + this.randE() * (6800 - windSuppress * 2000);
    const betaClick = fClick * 2.0;
    this.rClickPhase[idx] = 0;
    this.rClickOmega[idx] = 6.2831853 * fClick * dt;
    this.rClickEnv[idx] = amp * (0.45 + 0.45 * rainIntensity);
    this.rClickDecay[idx] = Math.exp(-betaClick * dt);
  }

  process(_inputs, outputs, parameters) {
    const outFoam = outputs[0];
    const outWaveBub = outputs[1];
    const outRainSparse = outputs[2];
    const outRainSheet = outputs[3];
    const outRainBub = outputs[4];

    const n = outFoam && outFoam[0] ? outFoam[0].length : 128;
    const dt = 1.0 / sampleRate;
    const twoPiDt = 6.28318530718 * dt;

    const foamDensity = parameters.foamDensity[0];
    const foamTd = Math.max(8, Math.floor(sampleRate / foamDensity));
    const sheetTd = Math.max(6, Math.floor(sampleRate / 2200));

    const sparseRate = parameters.rainSparseRate[0];
    const sparseProb = Math.min(0.16, sparseRate * dt);
    const grit = parameters.rainGrit[0];

    const waveBubRate = parameters.waveBubbleRate[0];
    const waveBubGain = parameters.waveBubbleGain[0];
    const waveBubProb = Math.min(0.05, waveBubRate * dt);

    const rainBubRate = parameters.rainBubbleRate[0];
    const rainBubGain = parameters.rainBubbleGain[0];
    const rainBubProb = Math.min(0.07, rainBubRate * dt);
    const rainIntensity = parameters.rainIntensity[0];
    const windSuppress = parameters.windSuppress[0];

    const fL = outFoam && outFoam[0];
    const fR = outFoam && outFoam[1];
    const wbL = outWaveBub && outWaveBub[0];
    const wbR = outWaveBub && outWaveBub[1];
    const rsL = outRainSparse && outRainSparse[0];
    const rsR = outRainSparse && outRainSparse[1];
    const shL = outRainSheet && outRainSheet[0];
    const shR = outRainSheet && outRainSheet[1];
    const rbL = outRainBub && outRainBub[0];
    const rbR = outRainBub && outRainBub[1];

    for (let i = 0; i < n; i++) {
      // --- Output 0: Smooth high-density Velvet Sea-Foam (1650-2800 pps + gentle 1-pole de-click) ---
      let rawFL = 0;
      if (this.foamCountL === this.foamImpulseL) {
        rawFL = this.foamSignL * (0.24 + 0.14 * this.randL());
      }
      this.foamCountL++;
      if (this.foamCountL >= foamTd) {
        this.foamCountL = 0;
        this.foamImpulseL = Math.floor(this.randL() * foamTd);
        this.foamSignL = this.randL() < 0.5 ? -1 : 1;
      }
      this.foamLpL += 0.32 * (rawFL - this.foamLpL);

      let rawFR = 0;
      if (this.foamCountR === this.foamImpulseR) {
        rawFR = this.foamSignR * (0.24 + 0.14 * this.randR());
      }
      this.foamCountR++;
      if (this.foamCountR >= foamTd) {
        this.foamCountR = 0;
        this.foamImpulseR = Math.floor(this.randR() * foamTd);
        this.foamSignR = this.randR() < 0.5 ? -1 : 1;
      }
      this.foamLpR += 0.32 * (rawFR - this.foamLpR);

      if (fL) fL[i] = this.foamLpL;
      if (fR) fR[i] = this.foamLpR;

      // --- Output 2: Hansen Width-Extended Sparse Grit Noise (windowed micro-bursts for organic rain) ---
      let spL = 0;
      if (this.sparseRemL <= 0 && this.randL() < sparseProb) {
        const len = 3 + Math.floor(this.randL() * 5);
        this.sparseLenL = len;
        this.sparseRemL = len;
        const rawA = this.randL();
        this.sparseAmpL = (0.18 + 0.52 * rawA * rawA);
      }
      if (this.sparseRemL > 0) {
        const w = this.randL() * 2 - 1;
        const edge = (this.sparseRemL === this.sparseLenL || this.sparseRemL === 1) ? 0.5 : 1.0;
        spL = (w < 0 ? -1 : 1) * Math.pow(Math.abs(w), grit) * this.sparseAmpL * edge;
        this.sparseRemL--;
      }

      let spR = 0;
      if (this.sparseRemR <= 0 && this.randR() < sparseProb) {
        const len = 3 + Math.floor(this.randR() * 5);
        this.sparseLenR = len;
        this.sparseRemR = len;
        const rawA = this.randR();
        this.sparseAmpR = (0.18 + 0.52 * rawA * rawA);
      }
      if (this.sparseRemR > 0) {
        const w = this.randR() * 2 - 1;
        const edge = (this.sparseRemR === this.sparseLenR || this.sparseRemR === 1) ? 0.5 : 1.0;
        spR = (w < 0 ? -1 : 1) * Math.pow(Math.abs(w), grit) * this.sparseAmpR * edge;
        this.sparseRemR--;
      }
      if (rsL) rsL[i] = spL;
      if (rsR) rsR[i] = spR;

      // --- Output 3: Smooth 2200 pps Stereo Velvet + Kellet Pink Far Rain Sheet ---
      let velL = 0;
      if (this.sheetCountL === this.sheetImpulseL) velL = this.sheetSignL * 0.34;
      this.sheetCountL++;
      if (this.sheetCountL >= sheetTd) {
        this.sheetCountL = 0;
        this.sheetImpulseL = Math.floor(this.randL() * sheetTd);
        this.sheetSignL = this.randL() < 0.5 ? -1 : 1;
      }

      let velR = 0;
      if (this.sheetCountR === this.sheetImpulseR) velR = this.sheetSignR * 0.34;
      this.sheetCountR++;
      if (this.sheetCountR >= sheetTd) {
        this.sheetCountR = 0;
        this.sheetImpulseR = Math.floor(this.randR() * sheetTd);
        this.sheetSignR = this.randR() < 0.5 ? -1 : 1;
      }

      const pinkL = this.kelletPink(this.randL() * 2 - 1, this.pkL);
      const pinkR = this.kelletPink(this.randR() * 2 - 1, this.pkR);
      if (shL) shL[i] = pinkL * 0.78 + velL * 0.28;
      if (shR) shR[i] = pinkR * 0.78 + velR * 0.28;

      // --- Output 1: Wave van den Doel Minnaert Bubble Pool ---
      if (waveBubProb > 0 && waveBubGain > 0.001 && this.randE() < waveBubProb) {
        this.spawnWaveBubble(dt);
      }
      let sumWL = 0;
      let sumWR = 0;
      if (waveBubGain > 0.001) {
        for (let v = 0; v < this.wavePoolSize; v++) {
          if (!this.wActive[v]) continue;
          const f0 = this.wF0[v];
          const t = this.wT[v];
          const fInst = f0 * Math.min(1.4142, 1.0 + this.wXi[v] * this.wD[v] * t);
          this.wPhase[v] += twoPiDt * fInst;
          this.wT[v] = t + dt;
          const attack = t < 0.0018 ? t / 0.0018 : 1.0;
          const env = this.wEnv[v];
          const s = Math.sin(this.wPhase[v]) * env * attack;
          sumWL += s * this.wGainL[v];
          sumWR += s * this.wGainR[v];
          const nextEnv = env * this.wDecay[v];
          this.wEnv[v] = nextEnv;
          if (nextEnv < 0.0004) this.wActive[v] = 0;
        }
      }
      if (wbL) wbL[i] = sumWL * waveBubGain;
      if (wbR) wbR[i] = sumWR * waveBubGain;

      // --- Output 4: Rain Puddle Minnaert Bubble + Dipole Impact Pool ---
      if (rainBubProb > 0 && rainBubGain > 0.001 && this.randE() < rainBubProb) {
        this.spawnRainBubble(dt, rainIntensity, windSuppress);
      }
      let sumRL = 0;
      let sumRR = 0;
      if (rainBubGain > 0.001) {
        for (let v = 0; v < this.rainPoolSize; v++) {
          if (!this.rActive[v]) continue;
          const f0 = this.rF0[v];
          const t = this.rT[v];
          const fInst = f0 * Math.min(1.4142, 1.0 + this.rXi[v] * this.rD[v] * t);
          this.rPhase[v] += twoPiDt * fInst;
          this.rT[v] = t + dt;
          const attack = t < 0.0012 ? t / 0.0012 : 1.0;
          const env = this.rEnv[v];
          let s = Math.sin(this.rPhase[v]) * env * attack;

          const cEnv = this.rClickEnv[v];
          if (cEnv > 0.0005) {
            this.rClickPhase[v] += this.rClickOmega[v];
            s += Math.sin(this.rClickPhase[v]) * cEnv;
            this.rClickEnv[v] = cEnv * this.rClickDecay[v];
          }

          sumRL += s * this.rGainL[v];
          sumRR += s * this.rGainR[v];
          const nextEnv = env * this.rDecay[v];
          this.rEnv[v] = nextEnv;
          if (nextEnv < 0.0004 && cEnv < 0.0005) this.rActive[v] = 0;
        }
      }
      if (rbL) rbL[i] = sumRL * rainBubGain;
      if (rbR) rbR[i] = sumRR * rainBubGain;
    }

    return true;
  }
}

registerProcessor('littoral-liquid-processor', LittoralLiquidProcessor);
`;

/**
 * Generates a smooth uncorrelated stereo Velvet Noise AudioBuffer
 * as an automatic fallback when AudioWorklet is unavailable.
 */
export function createVelvetNoiseBuffer(
  ctx: AudioContext,
  seconds: number,
  densityPps: number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  const td = Math.max(8, Math.floor(sr / Math.max(1650, densityPps)));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let grid = 0; grid + td < length; grid += td) {
      const idx = grid + Math.floor(Math.random() * td);
      const sign = Math.random() < 0.5 ? -1 : 1;
      data[idx] = sign * 0.3;
    }
    for (let i = 0; i < length; i++) {
      lp += 0.32 * (data[i] - lp);
      data[i] = lp;
    }
  }
  return buffer;
}

/**
 * Generates an uncorrelated stereo Hansen width-extended sparse grit noise buffer
 * as an automatic fallback for the anti-wind mid-field rain bridge.
 */
export function createSparseGritNoiseBuffer(
  ctx: AudioContext,
  seconds: number,
  rateHz: number,
  grit = 0.54,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  const prob = Math.min(0.15, rateHz / sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let rem = 0;
    let amp = 0;
    for (let i = 0; i < length; i++) {
      if (rem <= 0 && Math.random() < prob) {
        rem = 2 + Math.floor(Math.random() * 5);
        const a = Math.random();
        amp = 0.25 + 0.75 * a * a;
      }
      if (rem > 0) {
        const w = Math.random() * 2 - 1;
        data[i] = Math.sign(w) * Math.pow(Math.abs(w), grit) * amp;
        rem--;
      }
    }
  }
  return buffer;
}
