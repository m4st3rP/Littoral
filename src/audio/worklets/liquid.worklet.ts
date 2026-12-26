/**
 * Typed AudioWorkletProcessor ('littoral-liquid-processor') for physically grounded liquid synthesis:
 * - Output 0: Smooth high-density Velvet Noise sea foam fizz
 * - Output 1: Bounded 20-voice van den Doel rising-pitch Minnaert bubble pool for breaking surf & swash
 * - Output 2: Hansen width-extended sparse grit noise (mid-field "boiling" anti-wind rain bridge)
 * - Output 3: Ultra-smooth stereo Velvet (2200 pps) + Paul Kellet 6-state pink noise for far rain sheet
 * - Output 4: Bounded 48-voice van den Doel Minnaert puddle bubbles + Liu et al. dipole impact clicks
 */

class LittoralLiquidProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return [
      {name: 'foamDensity', defaultValue: 1850, minValue: 1200, maxValue: 3200, automationRate: 'k-rate'},
      {name: 'waveBubbleRate', defaultValue: 0, minValue: 0, maxValue: 90, automationRate: 'k-rate'},
      {name: 'waveBubbleGain', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate'},
      {name: 'rainSparseRate', defaultValue: 220, minValue: 40, maxValue: 1200, automationRate: 'k-rate'},
      {name: 'rainGrit', defaultValue: 0.58, minValue: 0.35, maxValue: 0.9, automationRate: 'k-rate'},
      {name: 'rainBubbleRate', defaultValue: 0, minValue: 0, maxValue: 120, automationRate: 'k-rate'},
      {name: 'rainBubbleGain', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate'},
      {name: 'rainIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
      {name: 'windSuppress', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
    ];
  }

  private seedL = 0x9e3779b9;
  private seedR = 0x85ebca6b;
  private seedE = 0xc2b2ae35;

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

  private readonly wavePoolSize = 20;
  private readonly wActive = new Uint8Array(20);
  private readonly wPhase = new Float64Array(20);
  private readonly wF0 = new Float32Array(20);
  private readonly wD = new Float32Array(20);
  private readonly wXi = new Float32Array(20);
  private readonly wT = new Float32Array(20);
  private readonly wEnv = new Float32Array(20);
  private readonly wDecay = new Float32Array(20);
  private readonly wGainL = new Float32Array(20);
  private readonly wGainR = new Float32Array(20);

  private readonly rainPoolSize = 48;
  private readonly rActive = new Uint8Array(48);
  private readonly rPhase = new Float64Array(48);
  private readonly rF0 = new Float32Array(48);
  private readonly rD = new Float32Array(48);
  private readonly rXi = new Float32Array(48);
  private readonly rT = new Float32Array(48);
  private readonly rEnv = new Float32Array(48);
  private readonly rDecay = new Float32Array(48);
  private readonly rGainL = new Float32Array(48);
  private readonly rGainR = new Float32Array(48);
  private readonly rClickPhase = new Float64Array(48);
  private readonly rClickOmega = new Float32Array(48);
  private readonly rClickEnv = new Float32Array(48);
  private readonly rClickDecay = new Float32Array(48);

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
    s[0] = 0.99886 * s[0] + white * 0.0555179;
    s[1] = 0.99332 * s[1] + white * 0.0750759;
    s[2] = 0.969 * s[2] + white * 0.153852;
    s[3] = 0.8665 * s[3] + white * 0.3104856;
    s[4] = 0.55 * s[4] + white * 0.5329522;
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

    const gamma = 5.4 - rainIntensity * 1.65 - windSuppress * 0.8;
    const rMin = 0.00042 + windSuppress * 0.00045;
    const rMax = 0.0032 + rainIntensity * 0.003;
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

    for (let i = 0; i < n; i++) {
      // Output 0: Smooth high-density Velvet Sea-Foam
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

      // Output 2: Hansen Width-Extended Sparse Grit Noise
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
      if (rsL) rsL[i] = spL;
      if (rsR) rsR[i] = spR;

      // Output 3: Smooth 2200 pps Stereo Velvet + Kellet Pink Far Rain Sheet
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

      // Output 1: Wave Minnaert Bubble Pool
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

      // Output 4: Rain Puddle Minnaert Bubble + Dipole Impact Pool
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
