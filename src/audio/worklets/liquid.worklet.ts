import {expDecayCoeff, fastSinHalfTurn, onePoleAlpha} from '../dspMath';
import {LIQUID_WORKLET_PARAM_DESCRIPTORS} from '../workletParams';

/**
 * Typed AudioWorkletProcessor ('littoral-liquid-processor') for physically grounded liquid synthesis:
 * - Output 0: Smooth high-density Velvet Noise sea foam fizz (gated when waves muted)
 * - Output 1: Bounded 20-voice van den Doel rising-pitch Minnaert bubble pool for breaking surf & swash
 * - Output 2: Hansen width-extended sparse grit noise + zero-allocation foreground rain surface impacts
 * - Output 3: Ultra-smooth stereo Velvet (2200 pps) + sample-rate-compensated Kellet pink far rain sheet
 * - Output 4: Bounded 48-voice Minnaert puddle bubbles + foreground Tide Pool / Deep Puddle / Eaves drops
 * - Output 5: Stereo impulsive tap excitation stream for the Farnell 5-band Wood Deck resonator bank
 */

export class LittoralLiquidProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return LIQUID_WORKLET_PARAM_DESCRIPTORS.map((d) => ({...d}));
  }

  private seedL = 0x9e3779b9;
  private seedR = 0x85ebca6b;
  private seedE = 0xc2b2ae35;

  private readonly foamLpAlpha = onePoleAlpha(10500, sampleRate);
  private readonly pkSrScale = 44100 / Math.max(8000, sampleRate);
  private readonly pkP0 = Math.pow(0.99886, this.pkSrScale);
  private readonly pkP1 = Math.pow(0.99332, this.pkSrScale);
  private readonly pkP2 = Math.pow(0.969, this.pkSrScale);
  private readonly pkP3 = Math.pow(0.8665, this.pkSrScale);
  private readonly pkP4 = Math.pow(0.55, this.pkSrScale);
  private readonly pkGScale = Math.sqrt(this.pkSrScale);

  // Smooth click-free internal gates so idle generators sleep cleanly
  private foamGate = 0;
  private rainGate = 0;

  private foamCountL = 0;
  private foamImpulseL = 6;
  private foamSignL = 1;
  private foamLpL = 0;
  private foamCountR = 0;
  private foamImpulseR = 11;
  private foamSignR = -1;
  private foamLpR = 0;

  private sparseRemL = 0;
  private sparseLenL = 1;
  private sparseAmpL = 0;
  private sparseRemR = 0;
  private sparseLenR = 1;
  private sparseAmpR = 0;

  private sheetCountL = 0;
  private sheetImpulseL = 4;
  private sheetSignL = 1;
  private sheetCountR = 0;
  private sheetImpulseR = 9;
  private sheetSignR = -1;
  private readonly pkL = new Float32Array(7);
  private readonly pkR = new Float32Array(7);

  // Wave Minnaert bubble pool (20 voices; wPhase normalized to half-turns [-1, 1))
  private readonly wavePoolSize = 20;
  private readonly wActive = new Uint8Array(20);
  private readonly wPhase = new Float32Array(20);
  private readonly wF0 = new Float32Array(20);
  private readonly wD = new Float32Array(20);
  private readonly wXi = new Float32Array(20);
  private readonly wT = new Float32Array(20);
  private readonly wEnv = new Float32Array(20);
  private readonly wDecay = new Float32Array(20);
  private readonly wGainL = new Float32Array(20);
  private readonly wGainR = new Float32Array(20);
  private wavePoolCleared = true;

  // Rain puddle Minnaert bubble pool (48 voices; phases normalized to half-turns [-1, 1))
  private readonly rainPoolSize = 48;
  private readonly rActive = new Uint8Array(48);
  private readonly rPhase = new Float32Array(48);
  private readonly rF0 = new Float32Array(48);
  private readonly rD = new Float32Array(48);
  private readonly rXi = new Float32Array(48);
  private readonly rT = new Float32Array(48);
  private readonly rEnv = new Float32Array(48);
  private readonly rDecay = new Float32Array(48);
  private readonly rGainL = new Float32Array(48);
  private readonly rGainR = new Float32Array(48);
  private readonly rClickPhase = new Float32Array(48);
  private readonly rClickStep = new Float32Array(48);
  private readonly rClickEnv = new Float32Array(48);
  private readonly rClickDecay = new Float32Array(48);
  private rainPoolCleared = true;

  // Off-thread foreground Rain Surface Impact pool (16 voices, replaces main-thread AudioNode churn)
  private readonly impactPoolSize = 16;
  private readonly impActive = new Uint8Array(16);
  private readonly impIsWood = new Uint8Array(16);
  private readonly impEnv = new Float32Array(16);
  private readonly impDecay = new Float32Array(16);
  private readonly impGainL = new Float32Array(16);
  private readonly impGainR = new Float32Array(16);
  private readonly impIc1 = new Float32Array(16);
  private readonly impIc2 = new Float32Array(16);
  private readonly impA1 = new Float32Array(16);
  private readonly impA2 = new Float32Array(16);
  private readonly impA3 = new Float32Array(16);
  private readonly impK = new Float32Array(16);
  private impactPoolCleared = true;

  // Off-thread foreground Puddle Drop pool (16 voices: resonant plinks, Minnaert blops & eaves snaps)
  private readonly dropPoolSize = 16;
  private readonly dpActive = new Uint8Array(16);
  private readonly dpMode = new Uint8Array(16); // 0 = Tide Pool BP plink, 1 = Deep/Eaves sine blop
  private readonly dpEnv = new Float32Array(16);
  private readonly dpDecay = new Float32Array(16);
  private readonly dpGainL = new Float32Array(16);
  private readonly dpGainR = new Float32Array(16);
  private readonly dpPhase = new Float32Array(16);
  private readonly dpStep = new Float32Array(16);
  private readonly dpStepMul = new Float32Array(16);
  private readonly dpClickEnv = new Float32Array(16);
  private readonly dpClickDecay = new Float32Array(16);
  private readonly dpIc1 = new Float32Array(16);
  private readonly dpIc2 = new Float32Array(16);
  private readonly dpA1 = new Float32Array(16);
  private readonly dpA2 = new Float32Array(16);
  private readonly dpA3 = new Float32Array(16);
  private readonly dpK = new Float32Array(16);
  private dropPoolCleared = true;

  private randL(): number {
    let x = this.seedL | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedL = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  private randR(): number {
    let x = this.seedR | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedR = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  private randE(): number {
    let x = this.seedE | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedE = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  private kelletPink(white: number, s: Float32Array): number {
    s[0] = this.pkP0 * s[0] + white * 0.0555179 * this.pkGScale;
    s[1] = this.pkP1 * s[1] + white * 0.0750759 * this.pkGScale;
    s[2] = this.pkP2 * s[2] + white * 0.153852 * this.pkGScale;
    s[3] = this.pkP3 * s[3] + white * 0.3104856 * this.pkGScale;
    s[4] = this.pkP4 * s[4] + white * 0.5329522 * this.pkGScale;
    s[5] = -0.7616 * s[5] - white * 0.016898;
    const out = (s[0] + s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + white * 0.5362) * 0.11;
    s[6] = white * 0.115926;
    return out;
  }

  private pickFreeVoice(activeArr: Uint8Array, envArr: Float32Array, size: number): number {
    let quietIdx = 0;
    let minEnv = 999;
    for (let i = 0; i < size; i++) {
      if (!activeArr[i]) return i;
      if (envArr[i] < minEnv) {
        minEnv = envArr[i];
        quietIdx = i;
      }
    }
    return quietIdx;
  }

  private spawnWaveBubble(dt: number): void {
    const idx = this.pickFreeVoice(this.wActive, this.wEnv, this.wavePoolSize);
    this.wavePoolCleared = false;

    const rMin = 0.0011;
    const rMax = 0.0055;
    const p = -1.2;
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

  private spawnRainBubble(dt: number, rainIntensity: number, windSuppress: number): void {
    const idx = this.pickFreeVoice(this.rActive, this.rEnv, this.rainPoolSize);
    this.rainPoolCleared = false;

    const gamma = 5.4 - rainIntensity * 1.65 - windSuppress * 0.8;
    // Allow calm drizzle to reach ~0.21 mm (~14.3 kHz Type I shimmer), suppressed cleanly by wind
    const rMin = 0.00021 + rainIntensity * 0.00016 + windSuppress * 0.00048;
    const rMax = 0.0032 + rainIntensity * 0.003;
    const p = 1.0 - gamma;
    const u = this.randE();
    const r = Math.pow(Math.pow(rMin, p) + u * (Math.pow(rMax, p) - Math.pow(rMin, p)), 1 / p);

    const f0 = Math.min(sampleRate * 0.42, 3.0 / r);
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

    const fClick = Math.min(
      sampleRate * 0.42,
      1600 + this.randE() * (11400 - windSuppress * 4200),
    );
    const betaClick = fClick * 2.0;
    this.rClickPhase[idx] = 0;
    this.rClickStep[idx] = 2.0 * fClick * dt;
    this.rClickEnv[idx] = amp * (0.45 + 0.45 * rainIntensity);
    this.rClickDecay[idx] = Math.exp(-betaClick * dt);
  }

  private spawnRainImpact(variant: number, intensity: number): void {
    const idx = this.pickFreeVoice(this.impActive, this.impEnv, this.impactPoolSize);
    this.impactPoolCleared = false;

    const pan = (this.randE() - 0.5) * 1.55;
    const theta = (Math.max(-0.9, Math.min(0.9, pan)) * 0.5 + 0.5) * 1.5707963;
    this.impActive[idx] = 1;
    this.impGainL[idx] = Math.cos(theta);
    this.impGainR[idx] = Math.sin(theta);
    this.impIc1[idx] = 0;
    this.impIc2[idx] = 0;

    if (variant === 2) {
      // Wood Deck impulse excitation (routed to Output 5 -> Farnell 5-band wood resonator bank)
      this.impIsWood[idx] = 1;
      const dur = 0.004 + this.randE() * 0.004;
      this.impEnv[idx] = (0.09 + this.randE() * 0.16) * (0.7 + intensity * 0.45);
      this.impDecay[idx] = expDecayCoeff(dur * 0.45, sampleRate);
      return;
    }

    this.impIsWood[idx] = 0;
    let fc: number;
    let q: number;
    let dur: number;
    let peak: number;

    if (variant === 1) {
      const isHeavyDrip = this.randE() < 0.24;
      if (isHeavyDrip) {
        fc = 360 + this.randE() * 500;
        q = 3.2;
        dur = 0.032 + this.randE() * 0.025;
        peak = 0.085 + this.randE() * 0.08;
      } else {
        fc = 2200 + this.randE() * 4600;
        q = 2.4;
        dur = 0.012 + this.randE() * 0.014;
        peak = (0.035 + this.randE() * 0.05) * (0.8 + intensity * 0.35);
      }
    } else {
      fc = 1850 + this.randE() * 3400;
      q = 1.6 + this.randE() * 1.3;
      dur = 0.01 + this.randE() * 0.016;
      peak = (0.032 + this.randE() * 0.048) * (0.95 - intensity * 0.15);
    }

    const clampedFc = Math.max(80, Math.min(sampleRate * 0.43, fc));
    const g = Math.tan((Math.PI * clampedFc) / sampleRate);
    const k = 1.0 / Math.max(0.5, q);
    const a1 = 1.0 / (1.0 + g * (g + k));
    this.impA1[idx] = a1;
    this.impA2[idx] = g * a1;
    this.impA3[idx] = g * this.impA2[idx];
    this.impK[idx] = k;
    this.impEnv[idx] = peak * 1.65;
    this.impDecay[idx] = expDecayCoeff(dur * 0.32, sampleRate);
  }

  private spawnPuddleDrop(dt: number, variant: number, intensity: number): void {
    const idx = this.pickFreeVoice(this.dpActive, this.dpEnv, this.dropPoolSize);
    this.dropPoolCleared = false;

    const pan = (this.randE() - 0.5) * 1.6;
    const theta = (Math.max(-0.9, Math.min(0.9, pan)) * 0.5 + 0.5) * 1.5707963;
    this.dpActive[idx] = 1;
    this.dpGainL[idx] = Math.cos(theta);
    this.dpGainR[idx] = Math.sin(theta);
    this.dpIc1[idx] = 0;
    this.dpIc2[idx] = 0;

    if (variant === 1 || variant === 2) {
      const isEaves = variant === 2;
      this.dpMode[idx] = 1;
      const fStart = isEaves ? 760 + this.randE() * 1150 : 440 + this.randE() * 680;
      const dur = isEaves ? 0.036 + this.randE() * 0.038 : 0.028 + this.randE() * 0.036;
      const riseRatio = isEaves ? 1.32 + this.randE() * 0.12 : 1.2 + this.randE() * 0.14;
      const peak =
        (isEaves ? 0.075 + this.randE() * 0.095 : 0.052 + this.randE() * 0.068) *
        (1.05 - intensity * 0.18);

      this.dpPhase[idx] = 0;
      this.dpStep[idx] = 2.0 * Math.min(sampleRate * 0.4, fStart) * dt;
      this.dpStepMul[idx] = Math.pow(riseRatio, 1.0 / Math.max(1, dur * sampleRate));
      this.dpEnv[idx] = peak;
      this.dpDecay[idx] = expDecayCoeff(dur * 0.28, sampleRate);

      if (isEaves) {
        const fc = Math.min(sampleRate * 0.42, 2200 + this.randE() * 2600);
        const g = Math.tan((Math.PI * fc) / sampleRate);
        const k = 1.0 / 3.2;
        const a1 = 1.0 / (1.0 + g * (g + k));
        this.dpA1[idx] = a1;
        this.dpA2[idx] = g * a1;
        this.dpA3[idx] = g * this.dpA2[idx];
        this.dpK[idx] = k;
        this.dpClickEnv[idx] = peak * 1.4;
        this.dpClickDecay[idx] = expDecayCoeff(0.0032, sampleRate);
      } else {
        this.dpClickEnv[idx] = 0;
      }
      return;
    }

    // Variant A (Tide Pool): crisp resonant bandpass plink
    this.dpMode[idx] = 0;
    const fc = Math.min(sampleRate * 0.42, 1350 + this.randE() * 3300);
    const q = 7 + this.randE() * 9;
    const g = Math.tan((Math.PI * fc) / sampleRate);
    const k = 1.0 / q;
    const a1 = 1.0 / (1.0 + g * (g + k));
    const dur = 0.018 + this.randE() * 0.032;
    const peak = (0.048 + this.randE() * 0.075) * (1.05 - intensity * 0.22);

    this.dpA1[idx] = a1;
    this.dpA2[idx] = g * a1;
    this.dpA3[idx] = g * this.dpA2[idx];
    this.dpK[idx] = k;
    this.dpEnv[idx] = peak * 2.2;
    this.dpDecay[idx] = expDecayCoeff(dur * 0.3, sampleRate);
    this.dpClickEnv[idx] = 0;
  }

  process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean {
    const outFoam = outputs[0];
    const outWaveBub = outputs[1];
    const outRainSparse = outputs[2];
    const outRainSheet = outputs[3];
    const outRainBub = outputs[4];
    const outWoodExcite = outputs[5];

    const n = outFoam && outFoam[0] ? outFoam[0].length : 128;
    const dt = 1.0 / sampleRate;
    const twoDt = 2.0 * dt;
    const gateRate = dt / 0.04;

    const foamTarget = parameters.foamEnabled[0] > 0.5 ? 1 : 0;
    const foamDensity = parameters.foamDensity[0];
    const foamTd = Math.max(8, Math.floor(sampleRate / foamDensity));
    const sheetTd = Math.max(6, Math.floor(sampleRate / 2200));

    const rainTarget = parameters.rainEnabled[0] > 0.5 ? 1 : 0;
    const rainVariant = Math.round(parameters.rainVariant[0]);
    const sparseRate = parameters.rainSparseRate[0];
    const sparseProb = Math.min(0.16, sparseRate * dt);
    const grit = parameters.rainGrit[0];
    const rainDropProb = Math.min(0.05, parameters.rainDropRate[0] * dt);
    const rainDropIntensity = parameters.rainDropIntensity[0];

    const waveBubRate = parameters.waveBubbleRate[0];
    const waveBubGain = parameters.waveBubbleGain[0];
    const waveBubProb = Math.min(0.05, waveBubRate * dt);

    const rainBubRate = parameters.rainBubbleRate[0];
    const rainBubGain = parameters.rainBubbleGain[0];
    const rainBubProb = Math.min(0.07, rainBubRate * dt);
    const rainIntensity = parameters.rainIntensity[0];
    const windSuppress = parameters.windSuppress[0];

    const puddleDropProb = Math.min(0.05, parameters.puddleDropRate[0] * dt);
    const puddleVariant = Math.round(parameters.puddleVariant[0]);
    const puddleIntensity = parameters.puddleIntensity[0];

    const fL = outFoam?.[0];
    const fR = outFoam?.[1];
    const wbL = outWaveBub?.[0];
    const wbR = outWaveBub?.[1];
    const rsL = outRainSparse?.[0];
    const rsR = outRainSparse?.[1];
    const shL = outRainSheet?.[0];
    const shR = outRainSheet?.[1];
    const rbL = outRainBub?.[0];
    const rbR = outRainBub?.[1];
    const wdL = outWoodExcite?.[0];
    const wdR = outWoodExcite?.[1];

    const waveBubActive = waveBubGain > 0.001;
    if (!waveBubActive && !this.wavePoolCleared) {
      this.wActive.fill(0);
      this.wavePoolCleared = true;
    }

    const rainBubActive = rainBubGain > 0.001;
    if (!rainBubActive && !this.rainPoolCleared) {
      this.rActive.fill(0);
      this.rainPoolCleared = true;
    }

    const puddlesActive = rainBubActive || puddleDropProb > 0;
    if (!puddlesActive && !this.dropPoolCleared) {
      this.dpActive.fill(0);
      this.dropPoolCleared = true;
    }

    // Hoist hot typed arrays into locals to eliminate repeated property lookups inside the 128-sample loop
    const wActive = this.wActive;
    const wPhase = this.wPhase;
    const wF0 = this.wF0;
    const wD = this.wD;
    const wXi = this.wXi;
    const wT = this.wT;
    const wEnv = this.wEnv;
    const wDecay = this.wDecay;
    const wGainL = this.wGainL;
    const wGainR = this.wGainR;

    const rActive = this.rActive;
    const rPhase = this.rPhase;
    const rF0 = this.rF0;
    const rD = this.rD;
    const rXi = this.rXi;
    const rT = this.rT;
    const rEnv = this.rEnv;
    const rDecay = this.rDecay;
    const rGainL = this.rGainL;
    const rGainR = this.rGainR;
    const rClickPhase = this.rClickPhase;
    const rClickStep = this.rClickStep;
    const rClickEnv = this.rClickEnv;
    const rClickDecay = this.rClickDecay;

    const dpActive = this.dpActive;
    const dpMode = this.dpMode;
    const dpEnv = this.dpEnv;
    const dpDecay = this.dpDecay;
    const dpGainL = this.dpGainL;
    const dpGainR = this.dpGainR;
    const dpPhase = this.dpPhase;
    const dpStep = this.dpStep;
    const dpStepMul = this.dpStepMul;
    const dpClickEnv = this.dpClickEnv;
    const dpClickDecay = this.dpClickDecay;
    const dpIc1 = this.dpIc1;
    const dpIc2 = this.dpIc2;
    const dpA1 = this.dpA1;
    const dpA2 = this.dpA2;
    const dpA3 = this.dpA3;
    const dpK = this.dpK;

    for (let i = 0; i < n; i++) {
      if (foamTarget > this.foamGate) this.foamGate = Math.min(1, this.foamGate + gateRate);
      else if (foamTarget < this.foamGate) this.foamGate = Math.max(0, this.foamGate - gateRate);

      if (rainTarget > this.rainGate) this.rainGate = Math.min(1, this.rainGate + gateRate);
      else if (rainTarget < this.rainGate) this.rainGate = Math.max(0, this.rainGate - gateRate);

      // Output 0: Low-density Velvet Sea-Foam effervescence (300-900 pps, sleeps when waves muted)
      if (this.foamGate > 0.0005) {
        let rawFL = 0;
        if (this.foamCountL === this.foamImpulseL) {
          const rAmp = this.randL();
          rawFL = this.foamSignL * (0.16 + 0.36 * rAmp * rAmp);
        }
        this.foamCountL++;
        if (this.foamCountL >= foamTd) {
          this.foamCountL = 0;
          this.foamImpulseL = Math.floor(this.randL() * foamTd);
          this.foamSignL = this.randL() < 0.5 ? -1 : 1;
        }
        this.foamLpL += this.foamLpAlpha * (rawFL - this.foamLpL);

        let rawFR = 0;
        if (this.foamCountR === this.foamImpulseR) {
          const rAmp = this.randR();
          rawFR = this.foamSignR * (0.16 + 0.36 * rAmp * rAmp);
        }
        this.foamCountR++;
        if (this.foamCountR >= foamTd) {
          this.foamCountR = 0;
          this.foamImpulseR = Math.floor(this.randR() * foamTd);
          this.foamSignR = this.randR() < 0.5 ? -1 : 1;
        }
        this.foamLpR += this.foamLpAlpha * (rawFR - this.foamLpR);

        if (fL) fL[i] = this.foamLpL * this.foamGate;
        if (fR) fR[i] = this.foamLpR * this.foamGate;
      } else {
        if (fL) fL[i] = 0;
        if (fR) fR[i] = 0;
      }

      // Outputs 2, 3, 5: Rain Sparse Grit, Rain Sheet & Off-Thread Rain Surface Impacts
      if (this.rainGate > 0.0005) {
        let spL = 0;
        if (this.sparseRemL <= 0 && this.randL() < sparseProb) {
          const len = 3 + Math.floor(this.randL() * 5);
          this.sparseLenL = len;
          this.sparseRemL = len;
          const rawA = this.randL();
          this.sparseAmpL = 0.18 + 0.52 * rawA * rawA;
        }
        if (this.sparseRemL > 0) {
          const w = this.randL() * 2 - 1;
          const edge = this.sparseRemL === this.sparseLenL || this.sparseRemL === 1 ? 0.5 : 1.0;
          spL = (w < 0 ? -1 : 1) * Math.pow(Math.abs(w), grit) * this.sparseAmpL * edge;
          this.sparseRemL--;
        }

        let spR = 0;
        if (this.sparseRemR <= 0 && this.randR() < sparseProb) {
          const len = 3 + Math.floor(this.randR() * 5);
          this.sparseLenR = len;
          this.sparseRemR = len;
          const rawA = this.randR();
          this.sparseAmpR = 0.18 + 0.52 * rawA * rawA;
        }
        if (this.sparseRemR > 0) {
          const w = this.randR() * 2 - 1;
          const edge = this.sparseRemR === this.sparseLenR || this.sparseRemR === 1 ? 0.5 : 1.0;
          spR = (w < 0 ? -1 : 1) * Math.pow(Math.abs(w), grit) * this.sparseAmpR * edge;
          this.sparseRemR--;
        }

        // Foreground rain surface impacts (open shower, broadleaf canopy, wood deck impulse)
        if (rainDropProb > 0 && this.randE() < rainDropProb) {
          this.spawnRainImpact(rainVariant, rainDropIntensity);
        }
        let impSumL = 0;
        let impSumR = 0;
        let woodSumL = 0;
        let woodSumR = 0;
        if (!this.impactPoolCleared) {
          let anyActive = false;
          for (let v = 0; v < this.impactPoolSize; v++) {
            if (!this.impActive[v]) continue;
            anyActive = true;
            const env = this.impEnv[v];
            const noise = (this.randE() * 2.0 - 1.0) * env;
            if (this.impIsWood[v]) {
              woodSumL += noise * this.impGainL[v];
              woodSumR += noise * this.impGainR[v];
            } else {
              const v3 = noise - this.impIc2[v];
              const v1 = this.impA1[v] * this.impIc1[v] + this.impA2[v] * v3;
              const v2 = this.impIc2[v] + this.impA2[v] * this.impIc1[v] + this.impA3[v] * v3;
              this.impIc1[v] = 2.0 * v1 - this.impIc1[v];
              this.impIc2[v] = 2.0 * v2 - this.impIc2[v];
              const bp = this.impK[v] * v1;
              impSumL += bp * this.impGainL[v];
              impSumR += bp * this.impGainR[v];
            }
            const nextEnv = env * this.impDecay[v];
            this.impEnv[v] = nextEnv;
            if (nextEnv < 0.0003) this.impActive[v] = 0;
          }
          if (!anyActive) this.impactPoolCleared = true;
        }

        if (rsL) rsL[i] = (spL + impSumL) * this.rainGate;
        if (rsR) rsR[i] = (spR + impSumR) * this.rainGate;
        if (wdL) wdL[i] = woodSumL * this.rainGate;
        if (wdR) wdR[i] = woodSumR * this.rainGate;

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
        if (shL) shL[i] = (pinkL * 0.78 + velL * 0.28) * this.rainGate;
        if (shR) shR[i] = (pinkR * 0.78 + velR * 0.28) * this.rainGate;
      } else {
        if (!this.impactPoolCleared) {
          this.impActive.fill(0);
          this.impactPoolCleared = true;
        }
        if (rsL) rsL[i] = 0;
        if (rsR) rsR[i] = 0;
        if (shL) shL[i] = 0;
        if (shR) shR[i] = 0;
        if (wdL) wdL[i] = 0;
        if (wdR) wdR[i] = 0;
      }

      // Output 1: Wave Minnaert Bubble Pool
      if (waveBubActive) {
        if (waveBubProb > 0 && this.randE() < waveBubProb) {
          this.spawnWaveBubble(dt);
        }
        let sumWL = 0;
        let sumWR = 0;
        if (!this.wavePoolCleared) {
          let anyWave = false;
          for (let v = 0; v < this.wavePoolSize; v++) {
            if (!wActive[v]) continue;
            anyWave = true;
            const f0 = wF0[v];
            const t = wT[v];
            const rise = 1.0 + wXi[v] * wD[v] * t;
            const fInst = f0 * (rise < 1.4142 ? rise : 1.4142);
            let ph = wPhase[v] + twoDt * fInst;
            if (ph >= 1.0) ph -= 2.0;
            wPhase[v] = ph;
            wT[v] = t + dt;
            const attack = t < 0.0018 ? t * 555.5555556 : 1.0;
            const env = wEnv[v];
            const s = fastSinHalfTurn(ph) * env * attack;
            sumWL += s * wGainL[v];
            sumWR += s * wGainR[v];
            const nextEnv = env * wDecay[v];
            wEnv[v] = nextEnv;
            if (nextEnv < 0.0004) wActive[v] = 0;
          }
          if (!anyWave) this.wavePoolCleared = true;
        }
        if (wbL) wbL[i] = sumWL * waveBubGain;
        if (wbR) wbR[i] = sumWR * waveBubGain;
      } else {
        if (wbL) wbL[i] = 0;
        if (wbR) wbR[i] = 0;
      }

      // Output 4: Rain Puddle Minnaert Bubble + Foreground Puddle Drop Pool
      if (puddlesActive) {
        let sumRL = 0;
        let sumRR = 0;

        if (rainBubActive) {
          if (rainBubProb > 0 && this.randE() < rainBubProb) {
            this.spawnRainBubble(dt, rainIntensity, windSuppress);
          }
          if (!this.rainPoolCleared) {
            let anyRainBub = false;
            for (let v = 0; v < this.rainPoolSize; v++) {
              if (!rActive[v]) continue;
              anyRainBub = true;
              const f0 = rF0[v];
              const t = rT[v];
              const rise = 1.0 + rXi[v] * rD[v] * t;
              const fInst = f0 * (rise < 1.4142 ? rise : 1.4142);
              let ph = rPhase[v] + twoDt * fInst;
              if (ph >= 1.0) ph -= 2.0;
              rPhase[v] = ph;
              rT[v] = t + dt;
              const attack = t < 0.0012 ? t * 833.3333333 : 1.0;
              const env = rEnv[v];
              let s = fastSinHalfTurn(ph) * env * attack;

              const cEnv = rClickEnv[v];
              if (cEnv > 0.0005) {
                let cPh = rClickPhase[v] + rClickStep[v];
                if (cPh >= 1.0) cPh -= 2.0;
                rClickPhase[v] = cPh;
                s += fastSinHalfTurn(cPh) * cEnv;
                rClickEnv[v] = cEnv * rClickDecay[v];
              }

              sumRL += s * rGainL[v];
              sumRR += s * rGainR[v];
              const nextEnv = env * rDecay[v];
              rEnv[v] = nextEnv;
              if (nextEnv < 0.0004 && cEnv < 0.0005) rActive[v] = 0;
            }
            if (!anyRainBub) this.rainPoolCleared = true;
          }
          sumRL *= rainBubGain;
          sumRR *= rainBubGain;
        }

        if (puddleDropProb > 0 && this.randE() < puddleDropProb) {
          this.spawnPuddleDrop(dt, puddleVariant, puddleIntensity);
        }
        if (!this.dropPoolCleared) {
          let anyDrop = false;
          for (let v = 0; v < this.dropPoolSize; v++) {
            if (!dpActive[v]) continue;
            anyDrop = true;
            const env = dpEnv[v];
            let s = 0;
            if (dpMode[v] === 1) {
              const step = dpStep[v];
              let ph = dpPhase[v] + step;
              if (ph >= 1.0) ph -= 2.0;
              dpPhase[v] = ph;
              const nextStep = step * dpStepMul[v];
              dpStep[v] = nextStep < 0.92 ? nextStep : 0.92;
              s = fastSinHalfTurn(ph) * env;

              const cEnv = dpClickEnv[v];
              if (cEnv > 0.0004) {
                const noise = (this.randE() * 2.0 - 1.0) * cEnv;
                const ic1 = dpIc1[v];
                const ic2 = dpIc2[v];
                const v3 = noise - ic2;
                const v1 = dpA1[v] * ic1 + dpA2[v] * v3;
                const v2 = ic2 + dpA2[v] * ic1 + dpA3[v] * v3;
                dpIc1[v] = 2.0 * v1 - ic1;
                dpIc2[v] = 2.0 * v2 - ic2;
                s += dpK[v] * v1;
                dpClickEnv[v] = cEnv * dpClickDecay[v];
              }
            } else {
              const noise = (this.randE() * 2.0 - 1.0) * env;
              const ic1 = dpIc1[v];
              const ic2 = dpIc2[v];
              const v3 = noise - ic2;
              const v1 = dpA1[v] * ic1 + dpA2[v] * v3;
              const v2 = ic2 + dpA2[v] * ic1 + dpA3[v] * v3;
              dpIc1[v] = 2.0 * v1 - ic1;
              dpIc2[v] = 2.0 * v2 - ic2;
              s = dpK[v] * v1;
            }
            sumRL += s * dpGainL[v];
            sumRR += s * dpGainR[v];
            const nextEnv = env * dpDecay[v];
            dpEnv[v] = nextEnv;
            if (nextEnv < 0.0003 && dpClickEnv[v] < 0.0004) dpActive[v] = 0;
          }
          if (!anyDrop) this.dropPoolCleared = true;
        }

        if (rbL) rbL[i] = sumRL;
        if (rbR) rbR[i] = sumRR;
      } else {
        if (rbL) rbL[i] = 0;
        if (rbR) rbR[i] = 0;
      }
    }

    return true;
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('littoral-liquid-processor', LittoralLiquidProcessor);
}
