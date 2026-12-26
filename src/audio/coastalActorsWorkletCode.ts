/**
 * Off-thread AudioWorkletProcessor ('littoral-actors-processor') implementing the four
 * sample-accurate physical-modeling DSP engines from the coastal soundscape research report:
 *
 * - Output 0 (Stereo): Coastal Wind Engine
 *   Three-timescale non-repeating OU gust field, 0-1000 ms lateral advection delay line,
 *   exact Selfridge et al. piecewise Reynolds-Strouhal Aeolian tones (lift f_l, drag 2f_l,
 *   3rd harmonic 3f_l) with Reynolds-linked Q broadening via constant-peak-gain Cytomic TPT SVFs,
 *   speed-gated Rossiter cavity howl, marram grass + 4 kHz coastal brush foliage, and
 *   uncorrelated stereo (IACC ~ 0) TBL ear-buffeting.
 *
 * - Output 1 (Stereo): Swash-Locked Shoreline Gravel / Shingle Engine (pure stone, zero foam fizz)
 *   Conan et al. (2014) 3-voice ARMA(1,1) autocorrelated rolling shingle exciters with
 *   irregular-stone AM (v_m = 3|v|/S_k) and raised-cosine Hertzian pulses, Cook's PhISM
 *   fine-gravel saltation reservoir, Thorne & Foden D^-0.9 air-dipole / modal cobble resonators,
 *   and 4-phase wave-swash depth exposure LPF + 200 Hz HPF.
 *
 * - Output 2 (Stereo): Float32-Safe Cast-Bronze Harbor Bell Buoy Engine
 *   24 coupled-form (Gold-Rader) complex resonators (12 minor-third modal doublets) using
 *   Faust's exact 1-r = 2t/(1+t) decay stability formulation, Fletcher-McGee-Tarnopolsky
 *   velocity-scaled Hertzian clapper pulse (0.25-1.3 ms) + metallic clank burst, and a 200 Hz
 *   JONSWAP sea-slope -> damped buoy hull roll/pitch -> 4 orthogonal external tapper pendulum ODE
 *   with restitution (e=0.45), per-tapper doublet phase excitation, and low-velocity rim choking.
 *
 * - Output 3 (Stereo): Dual-Voice Takens-Bogdanov Mindlin Avian Syrinx Engine
 *   2 polyphonic voices of bilaterally coupled Mindlin 2D syrinx ODEs integrated via 3x-oversampled
 *   RK4 with nonlinear Bernoulli airflow mixing, Hardouin et al. (2014) open-open uniform tracheal
 *   waveguide delay line, 2-pole OEC Helmholtz resonance, variable conical beak-gape HPF,
 *   Hermite-interpolated fractional Doppler flyby delay (11.3-14.5 m/s), and ISO 9613-1 air LPF.
 */
export const COASTAL_ACTORS_WORKLET_CODE = `
class LittoralActorsProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      // Wind controls
      { name: 'windEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'windIntensity', defaultValue: 0.25, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'windVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'windDuck', defaultValue: 1, minValue: 0.25, maxValue: 1, automationRate: 'k-rate' },

      // Swash-locked Shoreline Gravel controls
      { name: 'gravelEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'gravelIntensity', defaultValue: 0.3, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'gravelVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'swashVel', defaultValue: 0, minValue: -1, maxValue: 1, automationRate: 'k-rate' },
      { name: 'swashDepth', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'swashPhase', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },

      // Cast-Bronze Harbor Bell Buoy controls
      { name: 'bellEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'bellIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'bellVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'seaSwell', defaultValue: 0.3, minValue: 0, maxValue: 1, automationRate: 'k-rate' },

      // Seagull Syrinx master gate
      { name: 'birdsEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.seedL = 0x7a2b5c91;
    this.seedR = 0x3f8d1e47;
    this.seedE = 0x91e10da5;

    // Unified 200 Hz control-rate physics tick counter
    this.ctrlStep = Math.max(1, Math.round(sampleRate / 200));
    this.ctrlCounter = 0;
    this.ctrlDt = this.ctrlStep / sampleRate;
    this.simTime = 17.3;

    this.initWind();
    this.initGravel();
    this.initBell();
    this.initBirds();

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || !msg.type) return;
      if (msg.type === 'bellStrike') {
        this.triggerBellStrike(msg.tapper ?? 0, msg.velocity ?? 0.32, msg.variant ?? 0);
      } else if (msg.type === 'birdCall') {
        this.triggerBirdCall(msg);
      }
    };
  }

  randL() {
    let x = this.seedL | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seedL = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  randR() {
    let x = this.seedR | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seedR = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  randE() {
    let x = this.seedE | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seedE = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  randn() {
    // Fast Irwin-Hall approximate Gaussian (zero transcendental cost, zero allocations)
    return (this.randE() + this.randE() + this.randE() - 1.5) * 1.1547;
  }

  // Constant-peak-gain Cytomic TPT SVF helper
  makeSvf() {
    return { ic1: 0, ic2: 0, a1: 0, a2: 0, a3: 0, k: 1 };
  }

  tuneSvf(s, fc, Q) {
    const clampedFc = Math.max(18, Math.min(sampleRate * 0.44, fc));
    const g = Math.tan(Math.PI * clampedFc / sampleRate);
    const k = 1.0 / Math.max(0.5, Q);
    const a1 = 1.0 / (1.0 + g * (g + k));
    s.a1 = a1;
    s.a2 = g * a1;
    s.a3 = g * s.a2;
    s.k = k;
  }

  stepSvfBP(s, x) {
    const v3 = x - s.ic2;
    const v1 = s.a1 * s.ic1 + s.a2 * v3;
    const v2 = s.ic2 + s.a2 * s.ic1 + s.a3 * v3;
    s.ic1 = 2.0 * v1 - s.ic1;
    s.ic2 = 2.0 * v2 - s.ic2;
    return s.k * v1; // Exact 0 dB constant-peak-gain bandpass!
  }

  stepSvfLP(s, x) {
    const v3 = x - s.ic2;
    const v1 = s.a1 * s.ic1 + s.a2 * v3;
    const v2 = s.ic2 + s.a2 * s.ic1 + s.a3 * v3;
    s.ic1 = 2.0 * v1 - s.ic1;
    s.ic2 = 2.0 * v2 - s.ic2;
    return v2;
  }

  stepSvfHP(s, x) {
    const v3 = x - s.ic2;
    const v1 = s.a1 * s.ic1 + s.a2 * v3;
    const v2 = s.ic2 + s.a2 * s.ic1 + s.a3 * v3;
    s.ic1 = 2.0 * v1 - s.ic1;
    s.ic2 = 2.0 * v2 - s.ic2;
    return x - s.k * v1 - v2;
  }

  // Selfridge et al. (2016/2017) piecewise empirical Strouhal relation S(Re) = lambda + tau / sqrt(Re)
  strouhal(Re) {
    if (Re < 47) return 0.115;
    if (Re < 180) return 0.2684 - 1.0356 / Math.sqrt(Re);
    if (Re < 230) return 0.2437 - 0.8607 / Math.sqrt(Re);
    if (Re < 240) return 0.4291 - 3.6735 / Math.sqrt(Re);
    if (Re < 360) return 0.2492 - 0.8861 / Math.sqrt(Re);
    if (Re < 1300) return 0.2257 - 0.4402 / Math.sqrt(Re);
    if (Re < 5000) return 0.2040 + 0.3364 / Math.sqrt(Re);
    if (Re < 200000) return 0.1776 + 2.2023 / Math.sqrt(Re);
    if (Re < 1000000) return Math.min(0.45, Math.max(0.18, 0.5760 - 175.956 / Math.sqrt(Re)));
    return 0.20;
  }

  // ============================================================================
  // 1. COASTAL WIND ENGINE (Selfridge / Farnell / Corcos TBL)
  // ============================================================================
  initWind() {
    // 3-timescale non-repeating OU wind field (m/s)
    this.ouSynoptic = 0;
    this.ouGust = 0;
    this.ouMed = 0;
    this.ouSquall = 0;
    this.gustBuf = new Float32Array(256); // 1.28 s control-rate advection delay line at 200 Hz
    this.gustBuf.fill(2.0);
    this.gustWr = 0;

    // Ambient diffuse L/R air bed (HPF 120 Hz + broad low-Q BP)
    this.wAmbHpL = this.makeSvf(); this.wAmbHpR = this.makeSvf();
    this.wAmbBpL = this.makeSvf(); this.wAmbBpR = this.makeSvf();
    this.tuneSvf(this.wAmbHpL, 120, 0.707);
    this.tuneSvf(this.wAmbHpR, 120, 0.707);

    // 2 Aeolian wire/rigging voices (d = 6mm shroud & d = 12mm halyard) with f_l, 2f_l, 3f_l
    this.wire1F1 = this.makeSvf(); this.wire1F2 = this.makeSvf(); this.wire1F3 = this.makeSvf();
    this.wire2F1 = this.makeSvf(); this.wire2F2 = this.makeSvf(); this.wire2F3 = this.makeSvf();

    // Cavity / Edge Howl (2 cascaded SVFs for steep high-Q narrowband squall howl)
    this.cavL1 = this.makeSvf(); this.cavL2 = this.makeSvf();
    this.cavR1 = this.makeSvf(); this.cavR2 = this.makeSvf();

    // Coastal foliage: 2.5mm marram grass Strouhal + 4kHz deciduous brush peak (L/R)
    this.grassL = this.makeSvf(); this.grassR = this.makeSvf();
    this.leafL = this.makeSvf(); this.leafR = this.makeSvf();
    this.tuneSvf(this.leafL, 4050, 1.7);
    this.tuneSvf(this.leafR, 3920, 1.7);

    // Uncorrelated Stereo TBL Ear-Buffeting (22 Hz HPF + f^-2 LPF + 42 Hz peak)
    this.tblHpL = this.makeSvf(); this.tblHpR = this.makeSvf();
    this.tblLpL = this.makeSvf(); this.tblLpR = this.makeSvf();
    this.tblPkL = this.makeSvf(); this.tblPkR = this.makeSvf();
    this.tuneSvf(this.tblHpL, 22, 0.707); this.tuneSvf(this.tblHpR, 22, 0.707);
    this.tuneSvf(this.tblLpL, 62, 0.707); this.tuneSvf(this.tblLpR, 65, 0.707);
    this.tuneSvf(this.tblPkL, 42, 1.35);  this.tuneSvf(this.tblPkR, 46, 1.35);

    this.wAmbGain = 0; this.wWire1Gain = 0; this.wWire2Gain = 0;
    this.wCavGain = 0; this.wGrassGain = 0; this.wLeafGain = 0; this.wTblGain = 0;
  }

  sampleGustDelayed(ms) {
    const off = Math.min(250, Math.max(0, Math.round(ms * 0.2)));
    const idx = (this.gustWr - off + 256) & 255;
    return this.gustBuf[idx];
  }

  updateWindControl(intensity, variant) {
    const dt = this.ctrlDt;
    // Ultra-gentle at 0% (1.0 m/s whisper) -> Beaufort 9 gale (21 m/s) at 100%
    const u0 = 1.0 + Math.pow(intensity, 1.25) * 19.5;
    const sqrtDt = Math.sqrt(dt);

    // 3-timescale mean-reverting Ornstein-Uhlenbeck stochastic wind velocity
    this.ouSynoptic += (-this.ouSynoptic / 28.0) * dt + (0.25 + intensity * 0.85) * sqrtDt * this.randn();
    this.ouGust += (-this.ouGust / 5.8) * dt + (0.35 + intensity * 2.4) * sqrtDt * this.randn();
    this.ouMed += (-this.ouMed / 1.35) * dt + (0.18 + intensity * 1.45) * sqrtDt * this.randn();
    this.ouSquall += (-this.ouSquall / 0.22) * dt + (0.08 + intensity * 1.3) * sqrtDt * this.randn();

    const uNow = Math.max(0.4, Math.min(28.0, u0 + this.ouSynoptic + this.ouGust + this.ouMed * 0.65 + this.ouSquall * 0.35));
    this.gustWr = (this.gustWr + 1) & 255;
    this.gustBuf[this.gustWr] = uNow;

    const u0ms = uNow;
    const u100 = this.sampleGustDelayed(100);
    const u350 = this.sampleGustDelayed(350);
    const u400 = this.sampleGustDelayed(400);
    const u1000 = this.sampleGustDelayed(1000);

    // Physical constants: rho = 1.225 kg/m^3, mu = 1.81e-5 Pa*s => rho/mu = 67679.56
    const rhoOverMu = 67679.56;

    // 1. Ambient Air Bed (carved 340-1020 Hz so surf owns <150 Hz and foam owns >6 kHz)
    const ambFc = (variant === 2 ? 260 : 340) + Math.min(1, u0ms / 22.0) * (variant === 2 ? 320 : 660);
    this.tuneSvf(this.wAmbBpL, ambFc, variant === 2 ? 0.85 : 1.05);
    this.tuneSvf(this.wAmbBpR, ambFc * 1.03, variant === 2 ? 0.85 : 1.05);
    // Keep 0% intensity very soft (user preference!) while scaling naturally with (u + 0.2)
    const calmFloor = 0.032 + Math.pow(intensity, 1.35) * 0.36;
    const ambScale = variant === 1 ? 0.68 : variant === 2 ? 0.92 : 1.0;
    this.wAmbGain = calmFloor * (0.35 + (u0ms / 18.0)) * ambScale;

    // 2. Aeolian Rigging & Wires (d1 = 6mm shroud @ 100ms, d2 = 12mm halyard @ 1000ms)
    const d1 = 0.006;
    const Re1 = rhoOverMu * d1 * u100;
    const fl1 = Math.max(140, Math.min(2200, (this.strouhal(Re1) * u100) / d1));
    const q1 = 12 + 20 * Math.exp(-Re1 / 6500);
    this.tuneSvf(this.wire1F1, fl1, q1);
    this.tuneSvf(this.wire1F2, fl1 * 2.0, q1 * 0.85);
    this.tuneSvf(this.wire1F3, fl1 * 3.0, q1 * 0.8);

    const d2 = 0.012;
    const Re2 = rhoOverMu * d2 * u1000;
    const fl2 = Math.max(95, Math.min(1400, (this.strouhal(Re2) * u1000) / d2));
    const q2 = 11 + 18 * Math.exp(-Re2 / 11000);
    this.tuneSvf(this.wire2F1, fl2, q2);
    this.tuneSvf(this.wire2F2, fl2 * 2.0, q2 * 0.85);
    this.tuneSvf(this.wire2F3, fl2 * 3.0, q2 * 0.8);

    const wireGate1 = Math.max(0, (u100 - 4.2) / 16.0);
    const wireGate2 = Math.max(0, (u1000 - 3.8) / 16.0);
    const wireMult = variant === 0 ? 1.0 : variant === 1 ? 0.28 : 0.0;
    this.wWire1Gain = Math.pow(wireGate1, 1.55) * 0.145 * wireMult;
    this.wWire2Gain = Math.pow(wireGate2, 1.45) * 0.16 * wireMult;

    // 3. Cavity / Edge Howl (smooth speed-gated Rossiter whistle strictly during strong gusts)
    const cavGate = 1.0 / (1.0 + Math.exp(-(u350 - 11.2) * 0.72));
    const cavFcL = 290 + Math.min(1, u350 / 24.0) * 640;
    const cavFcR = 355 + Math.min(1, u1000 / 24.0) * 690;
    const cavQ = variant === 2 ? 14 : 24;
    this.tuneSvf(this.cavL1, cavFcL, cavQ);
    this.tuneSvf(this.cavL2, cavFcL * 1.008, cavQ * 0.85);
    this.tuneSvf(this.cavR1, cavFcR, cavQ);
    this.tuneSvf(this.cavR2, cavFcR * 0.992, cavQ * 0.85);
    const cavMult = variant === 0 ? 0.11 : variant === 1 ? 0.045 : 0.08;
    this.wCavGain = cavGate * Math.max(0, intensity - 0.25) * cavMult;

    // 4. Coastal Foliage (2.5 mm marram grass Strouhal + 4 kHz deciduous brush rustle)
    const dGrass = 0.0025;
    const ReG = rhoOverMu * dGrass * u400;
    const fGrass = Math.max(480, Math.min(2400, (this.strouhal(ReG) * u400) / dGrass));
    const qGrass = 2.8 + 4.5 * Math.exp(-ReG / 2800);
    this.tuneSvf(this.grassL, fGrass, qGrass);
    this.tuneSvf(this.grassR, fGrass * 1.05, qGrass);
    const folGate = Math.max(0, (u400 - 1.4) / 17.0);
    const grassMult = variant === 1 ? 0.36 : variant === 0 ? 0.075 : 0.025;
    const leafMult = variant === 1 ? 0.22 : variant === 0 ? 0.035 : 0.0;
    this.wGrassGain = Math.pow(folGate, 1.2) * grassMult;
    this.wLeafGain = Math.pow(folGate, 1.35) * leafMult;

    // 5. Uncorrelated Stereo TBL Ear-Buffeting (squared gust-excess gate, kept below surf peaks)
    const tblExcess = Math.max(0, (u0ms - (variant === 2 ? 5.5 : 9.8)) / 12.0);
    const tblMult = variant === 2 ? 0.88 : variant === 0 ? 0.42 : 0.22;
    this.wTblGain = Math.min(0.95, tblExcess * tblExcess * tblMult);
  }

  // ============================================================================
  // 2. SWASH-LOCKED SHORELINE GRAVEL / SHINGLE ENGINE (Conan ARMA + PhISM + Thorne)
  // ============================================================================
  initGravel() {
    // 3 staggered Conan ARMA(1,1) rolling voices (sizes S_k: fine/medium/heavy)
    this.conanCount = 3;
    this.cNext = new Float32Array([0.02, 0.04, 0.07]);
    this.cAmpState = new Float32Array(3);
    this.cAmpPrevW = new Float32Array(3);
    this.cDtState = new Float32Array(3);
    this.cDtPrevW = new Float32Array(3);
    this.cModPhase = new Float32Array([0, 2.1, 4.3]);
    this.cPulseRem = new Int32Array(3);
    this.cPulseLen = new Int32Array([1, 1, 1]);
    this.cPulseAmp = new Float32Array(3);
    this.cPanL = new Float32Array([0.85, 0.71, 0.52]);
    this.cPanR = new Float32Array([0.52, 0.71, 0.85]);

    // 3 voices x 2 Thorne rigid-body dipole / cobble modal resonators
    this.cResA = [this.makeSvf(), this.makeSvf(), this.makeSvf()];
    this.cResB = [this.makeSvf(), this.makeSvf(), this.makeSvf()];

    // Cook PhISM fine-gravel saltation reservoir + 2 resonant filters (L/R)
    this.shakeEnergy = 0;
    this.soundLevelL = 0;
    this.soundLevelR = 0;
    this.phismL = this.makeSvf();
    this.phismR = this.makeSvf();
    this.tuneSvf(this.phismL, 4800, 3.2);
    this.tuneSvf(this.phismR, 5600, 3.4);

    // Exposure LPF (opens inversely with swash depth h) + Sub-Bass Priority 200 Hz HPF
    this.gravExpLpL = this.makeSvf(); this.gravExpLpR = this.makeSvf();
    this.gravHpL = this.makeSvf();    this.gravHpR = this.makeSvf();
    this.tuneSvf(this.gravHpL, 205, 0.707);
    this.tuneSvf(this.gravHpR, 205, 0.707);
    this.tuneSvf(this.gravExpLpL, 2600, 0.65);
    this.tuneSvf(this.gravExpLpR, 2600, 0.65);

    this.gSizes = [0.24, 0.48, 0.85];
    this.gVel = 0;
    this.gActiveGain = 0;
  }

  updateGravelControl(intensity, variant, swashVel, swashDepth, swashPhase) {
    const absV = Math.abs(swashVel);
    this.gVel = absV;

    // 4 Hydraulic Phases:
    // 1. Breaking Bore (0.00-0.20): muffled low gain, heavy cobbles only on strong Shields shear
    // 2. Submerged Uprush (0.20-0.45): moderate muffled rolling (LPF 1.5-2.5 kHz)
    // 3. Runup Apex (0.45-0.55): reversal pause -> triggers drop toward zero!
    // 4. Exposed Backwash Drag (0.55-0.95): peak prominence, exposure LPF opens inversely with h(t)
    let phaseGain = 0;
    let expFc = 1400;
    if (swashPhase < 0.20) {
      phaseGain = (variant === 2 ? 0.38 : 0.18) * absV;
      expFc = 1250;
    } else if (swashPhase < 0.45) {
      phaseGain = 0.42 * absV;
      expFc = 1550 + (1 - swashDepth) * 1100;
    } else if (swashPhase < 0.55) {
      // Natural quiet breath at wave runup reversal
      phaseGain = 0.04;
      expFc = 2200;
    } else {
      // Exposed backwash traction & saltation (capped cleanly below wave foam shimmer band)
      phaseGain = Math.min(1.15, (0.35 + absV * 0.88) * (1.0 - swashDepth * 0.45));
      const maxFc = variant === 2 ? 2600 : variant === 1 ? 4800 : 6200;
      expFc = 1750 + (1.0 - swashDepth) * (maxFc - 1750);
    }

    this.gActiveGain = phaseGain * (0.42 + intensity * 0.72);
    this.tuneSvf(this.gravExpLpL, expFc, 0.65);
    this.tuneSvf(this.gravExpLpR, expFc * 1.03, 0.65);

    // Variant stone diameter scaling (Thorne D^-0.9 air-dipole / modal cobble frequencies)
    if (variant === 2) {
      // C: Cove Cobbles (60-110 mm: 460-1750 Hz damped flexural/dipole knocks)
      this.gSizes[0] = 0.55; this.gSizes[1] = 0.78; this.gSizes[2] = 1.05;
      this.tuneSvf(this.cResA[0], 1120 - intensity * 240, 8.5); this.tuneSvf(this.cResB[0], 1680 - intensity * 320, 10.0);
      this.tuneSvf(this.cResA[1], 740 - intensity * 160, 9.5);  this.tuneSvf(this.cResB[1], 1180 - intensity * 210, 11.0);
      this.tuneSvf(this.cResA[2], 460 - intensity * 90, 10.5); this.tuneSvf(this.cResB[2], 790 - intensity * 140, 11.5);
      this.tuneSvf(this.phismL, 2200, 3.6); this.tuneSvf(this.phismR, 2650, 3.8);
    } else if (variant === 1) {
      // B: Pebble Beach (22-45 mm: crisp rounded 1.2-3.9 kHz dipole clacks)
      this.gSizes[0] = 0.34; this.gSizes[1] = 0.52; this.gSizes[2] = 0.74;
      this.tuneSvf(this.cResA[0], 2650 - intensity * 420, 11.0); this.tuneSvf(this.cResB[0], 3850 - intensity * 550, 12.0);
      this.tuneSvf(this.cResA[1], 1780 - intensity * 300, 10.5); this.tuneSvf(this.cResB[1], 2720 - intensity * 420, 11.5);
      this.tuneSvf(this.cResA[2], 1180 - intensity * 220, 9.5);  this.tuneSvf(this.cResB[2], 1840 - intensity * 310, 10.5);
      this.tuneSvf(this.phismL, 3600, 3.8); this.tuneSvf(this.phismR, 4300, 4.0);
    } else {
      // A: Shingle Wash (10-32 mm: fine/medium rolling shingle 1.5-5.6 kHz)
      this.gSizes[0] = 0.22; this.gSizes[1] = 0.40; this.gSizes[2] = 0.62;
      this.tuneSvf(this.cResA[0], 3650 - intensity * 600, 7.5); this.tuneSvf(this.cResB[0], 5150 - intensity * 750, 8.5);
      this.tuneSvf(this.cResA[1], 2350 - intensity * 420, 8.5); this.tuneSvf(this.cResB[1], 3500 - intensity * 560, 9.5);
      this.tuneSvf(this.cResA[2], 1450 - intensity * 280, 9.0); this.tuneSvf(this.cResB[2], 2220 - intensity * 380, 10.0);
      this.tuneSvf(this.phismL, 4800, 3.4); this.tuneSvf(this.phismR, 5600, 3.6);
    }

    // Feed Cook's PhISM shakeEnergy reservoir proportional to swash shear |v|^2
    this.shakeEnergy = this.shakeEnergy * 0.91 + (absV * absV) * phaseGain * (0.14 + intensity * 0.24);
  }

  // ============================================================================
  // 3. FLOAT32-SAFE CAST-BRONZE HARBOR BELL BUOY (24 Coupled-Form Doublets + 4-Tapper ODE)
  // ============================================================================
  initBell() {
    // 12 inharmonic cast-bronze modal doublets = 24 coupled-form complex oscillators
    // Ratios: Hum(0.5), Prime(1.0), Minor Tierce(1.194), Quint(1.505), Nominal(2.0),
    // Deciem(2.51), Twelfth(3.01), Upper(3.48), DoubleOct(4.01), Upper(4.96), (6.08), TripleOct(7.92)
    this.bRatios = new Float32Array([0.500, 1.000, 1.194, 1.505, 2.000, 2.512, 3.008, 3.485, 4.012, 4.960, 6.080, 7.920]);
    this.bT60    = new Float32Array([16.5,  8.2,   7.1,   4.8,   4.1,   2.8,   2.05,  1.65,  1.35,  0.85,  0.58,  0.38]);
    // 2:3:4 virtual strike-tone triad (indices 4, 6, 8) emphasized strongly at impact!
    this.bGain   = new Float32Array([0.46,  0.36,  0.52,  0.26,  0.82,  0.22,  0.58,  0.18,  0.46,  0.15,  0.11,  0.08]);
    this.bWarble = new Float32Array([0.45,  0.65,  0.82,  1.08,  1.45,  1.85,  2.18,  2.45,  2.85,  3.40,  4.05,  4.75]);
    this.bMerid  = new Float32Array([2,     2,     3,     3,     4,     4,     5,     5,     6,     6,     7,     8]);
    this.bPhi0   = new Float32Array([0.12,  0.71,  1.24,  0.45,  1.88,  0.93,  2.15,  0.31,  1.52,  2.60,  0.84,  1.95]);
    // Weathered maritime casting detuning (+/-1.5%)
    this.bDetune = new Float32Array([0.994, 1.006, 0.991, 1.012, 1.000, 0.989, 1.008, 0.993, 1.004, 0.988, 1.011, 0.995]);

    this.nModes = 24;
    this.mS1 = new Float32Array(24);
    this.mS2 = new Float32Array(24);
    this.mCos = new Float32Array(24);
    this.mSin = new Float32Array(24);
    this.mR = new Float32Array(24);
    this.mRChoke = new Float32Array(24);
    this.mG = new Float32Array(24);
    this.mTapW = new Float32Array(24);
    this.mTapW.fill(0.707);

    this.bellLastVariant = -1;
    this.bellPrime = 293.7;
    this.bellChokeSamples = 0;

    // Velocity-controlled Hertzian half-sine clapper pulse + 2ms metallic clank burst
    this.impIdx = 0;
    this.impLen = 0;
    this.impAmp = 0;
    this.clankRem = 0;
    this.clankAmp = 0;
    this.clankBp = this.makeSvf();
    this.tuneSvf(this.clankBp, 5200, 1.4);
    this.bellAirLp = this.makeSvf();
    this.tuneSvf(this.bellAirLp, 3600, 0.65);
    this.bellPanL = 0.82;
    this.bellPanR = 0.58;

    // 200 Hz Wave-Driven Buoy Hull Roll/Pitch + 4 Orthogonal External Tapper Pendulums
    this.hullPhiX = 0; this.hullVelX = 0;
    this.hullPhiY = 0; this.hullVelY = 0;
    this.tapPsi = new Float32Array(4);
    this.tapVel = new Float32Array(4);
    this.tapCooldown = new Float32Array(4);
    // 8 JONSWAP-weighted directional wave frequencies & phases
    this.jwFreq = new Float32Array([0.62, 0.74, 0.85, 0.97, 1.12, 1.29, 1.48, 1.71]);
    this.jwAmp  = new Float32Array([0.14, 0.24, 0.28, 0.21, 0.16, 0.12, 0.08, 0.06]);
    this.jwDir  = new Float32Array([0.1,  -0.35, 0.22, 0.68, -0.52, 0.91, -0.84, 0.45]);
    this.jwPh   = new Float32Array([0.4,  1.9,  3.1,  4.8,  0.9,  2.6,  5.2,  1.3]);

    this.retuneBell(0);
  }

  retuneBell(variant) {
    this.bellLastVariant = variant;
    // Variant 0: Classic 225 lb USCG bronze buoy bell (293.7 Hz D4)
    // Variant 1: Heavy cast-bronze fog-tower / gong bell (212 Hz G#3)
    // Variant 2: Smaller far-channel brass navigation bell (372 Hz F#4)
    this.bellPrime = variant === 1 ? 212.0 : variant === 2 ? 372.0 : 293.7;
    const decayScale = variant === 1 ? 1.25 : variant === 2 ? 0.78 : 1.0;
    const airCut = variant === 2 ? 1650 : variant === 1 ? 2350 : 3200;
    this.tuneSvf(this.bellAirLp, airCut, 0.65);

    const ln1000 = 6.90775527898;
    for (let k = 0; k < 12; k++) {
      const fBase = this.bellPrime * this.bRatios[k] * this.bDetune[k];
      const df = this.bWarble[k] * (variant === 1 ? 0.72 : 1.0);
      const t60 = Math.max(0.22, this.bT60[k] * decayScale);

      // Faust pm.modeFilter exact float32-safe pole radius: 1 - r = 2*t/(1+t), t = tanh(u/2)
      const u = ln1000 / (t60 * sampleRate);
      const t = Math.tanh(u * 0.5);
      const r = 1.0 - (2.0 * t) / (1.0 + t);

      // Resting-tapper choking multiplies damping by ~4.2x
      const uC = u * 4.2;
      const tC = Math.tanh(uC * 0.5);
      const rC = 1.0 - (2.0 * tC) / (1.0 + tC);

      for (let d = 0; d < 2; d++) {
        const idx = k * 2 + d;
        const f = Math.min(sampleRate * 0.44, fBase + (d === 1 ? df : 0));
        const w = (2.0 * Math.PI * f) / sampleRate;
        this.mCos[idx] = Math.cos(w);
        this.mSin[idx] = Math.sin(w);
        this.mR[idx] = r;
        this.mRChoke[idx] = rC;
        this.mG[idx] = this.bGain[k] * (d === 0 ? 1.0 : 0.88);
      }
    }
  }

  triggerBellStrike(tapperIdx, velocity, variant) {
    if (variant !== this.bellLastVariant) {
      this.retuneBell(variant);
    }
    const vNorm = Math.max(0.12, Math.min(1.0, velocity / 0.42));
    // Fletcher-McGee-Tarnopolsky Hertzian half-sine width: 0.25-1.3 ms (tau_H ~ V^-1/5)
    const widthSec = 0.00028 + Math.pow(1.0 - vNorm, 1.3) * 0.00095;
    this.impLen = Math.max(10, Math.round(widthSec * sampleRate));
    this.impIdx = 0;
    // Normalize pulse energy so gentle strikes are warm & steep crests are bright/clangy
    this.impAmp = (0.045 + vNorm * 0.14) * (18.0 / Math.max(12, this.impLen));
    this.clankRem = Math.round(0.0024 * sampleRate);
    this.clankAmp = 0.045 * vNorm * vNorm;

    // Per-tapper rotational-asymmetry doublet phase weighting
    const thetaTap = (tapperIdx & 3) * (Math.PI * 0.5) + (this.randE() - 0.5) * 0.08;
    for (let k = 0; k < 12; k++) {
      const ang = this.bMerid[k] * (thetaTap - this.bPhi0[k]);
      this.mTapW[k * 2] = Math.cos(ang);
      this.mTapW[k * 2 + 1] = Math.sin(ang);
    }

    // Subtle stereo placement based on buoy sway
    const pan = 0.22 + (variant === 1 ? -0.45 : variant === 2 ? 0.35 : 0.0) + this.hullPhiX * 0.5;
    const th = (Math.max(-0.85, Math.min(0.85, pan)) * 0.5 + 0.5) * 1.5707963;
    this.bellPanL = Math.cos(th);
    this.bellPanR = Math.sin(th);
  }

  updateBellBuoyPhysics(intensity, variant, seaSwell) {
    if (variant !== this.bellLastVariant) {
      this.retuneBell(variant);
    }
    const dt = this.ctrlDt;
    const t = this.simTime;

    // 1. Multi-component JONSWAP directional sea slope coupled to live swell & intensity
    const slopeScale = (0.055 + intensity * 0.095 + seaSwell * 0.045) * (variant === 1 ? 0.78 : 1.0);
    let ax = 0;
    let ay = 0;
    for (let i = 0; i < 8; i++) {
      const s = Math.sin(this.jwFreq[i] * t + this.jwPh[i]) * this.jwAmp[i];
      ax += s * Math.cos(this.jwDir[i]);
      ay += s * Math.sin(this.jwDir[i]) * 0.58;
    }
    ax *= slopeScale;
    ay *= slopeScale;

    // 2. Buoy Hull Roll/Pitch Hydrodynamics (T_b = 3.8s, zeta_b = 0.22)
    const wb = variant === 1 ? 1.38 : 1.68;
    const zb = 0.22;
    const accX = wb * wb * (ax - this.hullPhiX) - 2.0 * zb * wb * this.hullVelX;
    const accY = wb * wb * (ay - this.hullPhiY) - 2.0 * zb * wb * this.hullVelY;
    this.hullVelX += accX * dt;
    this.hullPhiX += this.hullVelX * dt;
    this.hullVelY += accY * dt;
    this.hullPhiY += this.hullVelY * dt;

    // 3. Four Orthogonal External Iron Tappers (90 deg azimuths, restitution e=0.45, rim choking)
    const wt = 4.67; // sqrt(g / 0.45m)
    const zt = 0.08;
    const ka = 0.85;
    // Clearance angle narrows slightly in stormier settings -> calm 4-10/min to active double-strikes
    const thetaC = (variant === 1 ? 0.20 : 0.185) - intensity * 0.058;
    const vMin = 0.115;

    for (let k = 0; k < 4; k++) {
      if (this.tapCooldown[k] > 0) this.tapCooldown[k] -= dt;
      const phiK = k === 0 ? this.hullPhiX : k === 1 ? this.hullPhiY : k === 2 ? -this.hullPhiX : -this.hullPhiY;
      const ddpK = k === 0 ? accX : k === 1 ? accY : k === 2 ? -accX : -accY;

      const psiAcc = -wt * wt * (this.tapPsi[k] - phiK) - 2.0 * zt * wt * this.tapVel[k] - ka * ddpK;
      this.tapVel[k] += psiAcc * dt;
      this.tapPsi[k] += this.tapVel[k] * dt;

      if (this.tapPsi[k] >= thetaC) {
        this.tapPsi[k] = thetaC;
        if (this.tapVel[k] > vMin && this.tapCooldown[k] <= 0) {
          const vImp = this.tapVel[k];
          this.tapVel[k] = -0.45 * vImp; // Restitution rebound
          this.tapCooldown[k] = 0.16;
          this.triggerBellStrike(k, vImp, variant);
        } else if (Math.abs(this.tapVel[k]) <= vMin) {
          // Low-velocity tapper leaning against bronze rim -> realistic modal choking!
          this.tapVel[k] *= -0.15;
          this.bellChokeSamples = Math.max(this.bellChokeSamples, Math.round(0.14 * sampleRate));
        }
      } else if (this.tapPsi[k] < -0.45) {
        this.tapPsi[k] = -0.45;
        this.tapVel[k] *= -0.3;
      }
    }
  }

  // ============================================================================
  // 4. DUAL-VOICE MINDLIN RK4 AVIAN SYRINX + OPEN-OPEN TRACHEAL WAVEGUIDE + DOPPLER
  // ============================================================================
  initBirds() {
    this.birdVoices = [];
    for (let v = 0; v < 2; v++) {
      this.birdVoices.push({
        active: false,
        t: 0,
        dur: 0.5,
        // Coupled dual-voice Takens-Bogdanov state
        x1: 0.05, y1: 0,
        x2: -0.04, y2: 0,
        gamma1: 7800,
        gamma2: 9600,
        alpha: -0.15,
        betaStart: -0.28,
        betaPeak: -0.31,
        betaEnd: -0.08,
        peakRatio: 0.25,
        eps: 0.014, // Cross-coupling safely <= 0.028
        eta: 0.24,  // Nonlinear Bernoulli mixing
        gain: 0.2,
        breathAmt: 0.12,
        // Open-open tracheal reflective waveguide delay line (tau = 2L/c ~ 1.15-1.35 ms)
        trachBuf: new Float32Array(256),
        trachWr: 0,
        trachDelay: 54,
        trachRefl: 0.62,
        trachLp: 0,
        // OEC 2-pole Helmholtz resonance + conical beak-gape HPF + ISO 9613-1 air LPF
        oecSvf: this.makeSvf(),
        beakHp: this.makeSvf(),
        isoLp: this.makeSvf(),
        // Hermite fractional Doppler delay line (real over-sea flight speed 11.3-14.5 m/s)
        dopBuf: new Float32Array(4096),
        dopWr: 0,
        x0: -8, vx: 12.2, y0: 26, z0: 18, rMin: 31.6,
        panStart: 0, panEnd: 0,
      });
    }
  }

  triggerBirdCall(cfg) {
    // Pick inactive voice or oldest voice
    let v = this.birdVoices[0];
    if (this.birdVoices[0].active && !this.birdVoices[1].active) {
      v = this.birdVoices[1];
    } else if (this.birdVoices[0].active && this.birdVoices[1].active) {
      v = this.birdVoices[0].t > this.birdVoices[1].t ? this.birdVoices[0] : this.birdVoices[1];
    }

    v.active = true;
    v.t = 0;
    v.dur = Math.max(0.08, Math.min(1.6, cfg.dur ?? 0.45));
    v.x1 = 0.08; v.y1 = 0;
    v.x2 = -0.06; v.y2 = 0;
    v.gamma1 = Math.max(4200, Math.min(11500, cfg.gamma ?? 8200));
    v.gamma2 = v.gamma1 * (cfg.asym ?? 1.24);
    v.alpha = cfg.alpha ?? -0.15;
    v.betaStart = cfg.betaStart ?? -0.25;
    v.betaPeak = cfg.betaPeak ?? -0.305;
    v.betaEnd = cfg.betaEnd ?? -0.04;
    v.peakRatio = cfg.peakRatio ?? 0.24;
    v.eps = Math.min(0.028, Math.max(0, cfg.eps ?? 0.015));
    v.eta = cfg.eta ?? 0.25;
    v.gain = cfg.gain ?? 0.26;
    v.breathAmt = cfg.breathAmt ?? 0.14;

    // Hardouin et al. (2014) open-open uniform tube: tau = 2L / 350, L = 19-23 cm
    const vtl = cfg.vtl ?? 0.205;
    v.trachDelay = Math.max(16, Math.min(200, Math.round((2.0 * vtl / 350.0) * sampleRate)));
    v.trachRefl = cfg.trachRefl ?? 0.62;
    v.trachBuf.fill(0);
    v.trachLp = 0;

    // OEC Helmholtz resonance + variable conical beak-gape HPF + ISO 9613-1 distance LPF
    this.tuneSvf(v.oecSvf, cfg.oecFreq ?? 2350, cfg.oecQ ?? 2.4);
    this.tuneSvf(v.beakHp, cfg.beakHp ?? 1050, 0.707);
    this.tuneSvf(v.isoLp, cfg.isoLp ?? 5800, 0.6);

    // Flying Doppler kinematics (median 11.3-14.5 m/s over-sea Herring Gull flight)
    v.dopBuf.fill(0);
    v.vx = cfg.vx ?? 12.0;
    v.x0 = cfg.x0 ?? -v.vx * v.dur * 0.5;
    v.y0 = cfg.y0 ?? 26.0;
    v.z0 = cfg.z0 ?? 16.0;
    v.rMin = Math.sqrt(v.y0 * v.y0 + v.z0 * v.z0);
    v.panStart = cfg.panStart ?? -0.4;
    v.panEnd = cfg.panEnd ?? 0.4;
  }

  stepMindlinVoice(v, dtSample) {
    const u = v.t / v.dur;
    if (u >= 1.0) {
      v.active = false;
      return 0;
    }

    // Smooth continuous muscle-tension spline beta(t) morphing Hopf <-> SNILC
    let beta;
    if (u < v.peakRatio) {
      const p = u / Math.max(0.05, v.peakRatio);
      beta = v.betaStart + (v.betaPeak - v.betaStart) * Math.sin(p * Math.PI * 0.5);
    } else {
      const p = (u - v.peakRatio) / Math.max(0.05, 1.0 - v.peakRatio);
      beta = v.betaPeak + (v.betaEnd - v.betaPeak) * Math.pow(p, 1.15);
    }
    // Keep strictly below SNILC fixed-point collapse threshold
    beta = Math.max(-0.325, Math.min(-0.004, beta));

    // Subsyringeal air-sac pressure envelope alpha(t)
    const env = u < 0.08
      ? u / 0.08
      : u < 0.72
        ? 1.0 - 0.14 * ((u - 0.08) / 0.64)
        : Math.pow(Math.max(0, (1.0 - u) / 0.28), 1.45);
    const alpha = v.alpha;

    // 3x-oversampled RK4 integration of coupled Takens-Bogdanov dual-voice syrinx
    const h = dtSample / 3.0;
    const g1 = v.gamma1;
    const g2 = v.gamma2;
    const g1Sq = g1 * g1;
    const g2Sq = g2 * g2;
    const eps = v.eps;

    let x1 = v.x1, y1 = v.y1, x2 = v.x2, y2 = v.y2;
    for (let s = 0; s < 3; s++) {
      // k1
      const dx1_1 = y1;
      const dy1_1 = (alpha + beta * x1 + x1 * x1 - x1 * x1 * x1) * g1Sq - (x1 * x1 + x1) * g1 * y1 + eps * g1Sq * x2;
      const dx2_1 = y2;
      const dy2_1 = (alpha + beta * x2 + x2 * x2 - x2 * x2 * x2) * g2Sq - (x2 * x2 + x2) * g2 * y2 + eps * g2Sq * x1;

      // k2
      const tx1_2 = x1 + 0.5 * h * dx1_1, ty1_2 = y1 + 0.5 * h * dy1_1;
      const tx2_2 = x2 + 0.5 * h * dx2_1, ty2_2 = y2 + 0.5 * h * dy2_1;
      const dx1_2 = ty1_2;
      const dy1_2 = (alpha + beta * tx1_2 + tx1_2 * tx1_2 - tx1_2 * tx1_2 * tx1_2) * g1Sq - (tx1_2 * tx1_2 + tx1_2) * g1 * ty1_2 + eps * g1Sq * tx2_2;
      const dx2_2 = ty2_2;
      const dy2_2 = (alpha + beta * tx2_2 + tx2_2 * tx2_2 - tx2_2 * tx2_2 * tx2_2) * g2Sq - (tx2_2 * tx2_2 + tx2_2) * g2 * ty2_2 + eps * g2Sq * tx1_2;

      // k3
      const tx1_3 = x1 + 0.5 * h * dx1_2, ty1_3 = y1 + 0.5 * h * dy1_2;
      const tx2_3 = x2 + 0.5 * h * dx2_2, ty2_3 = y2 + 0.5 * h * dy2_2;
      const dx1_3 = ty1_3;
      const dy1_3 = (alpha + beta * tx1_3 + tx1_3 * tx1_3 - tx1_3 * tx1_3 * tx1_3) * g1Sq - (tx1_3 * tx1_3 + tx1_3) * g1 * ty1_3 + eps * g1Sq * tx2_3;
      const dx2_3 = ty2_3;
      const dy2_3 = (alpha + beta * tx2_3 + tx2_3 * tx2_3 - tx2_3 * tx2_3 * tx2_3) * g2Sq - (tx2_3 * tx2_3 + tx2_3) * g2 * ty2_3 + eps * g2Sq * tx1_3;

      // k4
      const tx1_4 = x1 + h * dx1_3, ty1_4 = y1 + h * dy1_3;
      const tx2_4 = x2 + h * dx2_3, ty2_4 = y2 + h * dy2_3;
      const dx1_4 = ty1_4;
      const dy1_4 = (alpha + beta * tx1_4 + tx1_4 * tx1_4 - tx1_4 * tx1_4 * tx1_4) * g1Sq - (tx1_4 * tx1_4 + tx1_4) * g1 * ty1_4 + eps * g1Sq * tx2_4;
      const dx2_4 = ty2_4;
      const dy2_4 = (alpha + beta * tx2_4 + tx2_4 * tx2_4 - tx2_4 * tx2_4 * tx2_4) * g2Sq - (tx2_4 * tx2_4 + tx2_4) * g2 * ty2_4 + eps * g2Sq * tx1_4;

      x1 += (h / 6.0) * (dx1_1 + 2.0 * dx1_2 + 2.0 * dx1_3 + dx1_4);
      y1 += (h / 6.0) * (dy1_1 + 2.0 * dy1_2 + 2.0 * dy1_3 + dy1_4);
      x2 += (h / 6.0) * (dx2_1 + 2.0 * dx2_2 + 2.0 * dx2_3 + dx2_4);
      y2 += (h / 6.0) * (dy2_1 + 2.0 * dy2_2 + 2.0 * dy2_3 + dy2_4);
    }

    // Safety guard against numerical divergence
    if (!Number.isFinite(x1) || Math.abs(x1) > 3.0) { x1 = 0.05; y1 = 0; }
    if (!Number.isFinite(x2) || Math.abs(x2) > 3.0) { x2 = -0.05; y2 = 0; }
    v.x1 = x1; v.y1 = y1; v.x2 = x2; v.y2 = y2;

    // Nonlinear Bernoulli airflow mixing + subtle airy syrinx breath
    const breath = (this.randE() * 2.0 - 1.0) * v.breathAmt;
    const uSrc = (x1 + 0.55 * x2 + v.eta * x1 * x2) * 0.48 + breath;

    // Open-open uniform tracheal reflective waveguide: P_i(t) = u_src(t) - r * P_i(t - tau)
    const rdIdx = (v.trachWr - v.trachDelay + 256) & 255;
    const reflected = v.trachBuf[rdIdx];
    v.trachLp += 0.58 * (reflected - v.trachLp);
    const piVal = uSrc - v.trachRefl * v.trachLp;
    v.trachBuf[v.trachWr] = piVal;
    const halfIdx = (v.trachWr - (v.trachDelay >> 1) + 256) & 255;
    const ptVal = (1.0 - v.trachRefl) * v.trachBuf[halfIdx];
    v.trachWr = (v.trachWr + 1) & 255;

    // OEC Helmholtz cavity peak + direct radiation blend -> conical beak-gape HPF -> ISO air LPF
    const oecOut = this.stepSvfBP(v.oecSvf, ptVal) * 0.72 + ptVal * 0.42;
    const beakOut = this.stepSvfHP(v.beakHp, oecOut);
    const drySig = this.stepSvfLP(v.isoLp, beakOut) * env * v.gain;

    // Hermite-interpolated fractional Doppler delay line driven by slant distance r(t)
    v.dopBuf[v.dopWr] = drySig;
    const xPos = v.x0 + v.vx * v.t;
    const rDist = Math.sqrt(xPos * xPos + v.y0 * v.y0 + v.z0 * v.z0);
    const delaySamp = Math.max(2.0, Math.min(3900.0, ((rDist - v.rMin) / 343.0) * sampleRate + 4.0));
    const dInt = Math.floor(delaySamp);
    const frac = delaySamp - dInt;

    const i0 = (v.dopWr - dInt + 1 + 4096) & 4095;
    const i1 = (v.dopWr - dInt + 4096) & 4095;
    const i2 = (v.dopWr - dInt - 1 + 4096) & 4095;
    const i3 = (v.dopWr - dInt - 2 + 4096) & 4095;
    const y0 = v.dopBuf[i0], y1s = v.dopBuf[i1], y2s = v.dopBuf[i2], y3 = v.dopBuf[i3];
    const c0 = y1s;
    const c1 = 0.5 * (y2s - y0);
    const c2 = y0 - 2.5 * y1s + 2.0 * y2s - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1s - y2s);
    const dopOut = ((c3 * frac + c2) * frac + c1) * frac + c0;

    v.dopWr = (v.dopWr + 1) & 4095;
    v.t += dtSample;
    return dopOut * (v.rMin / Math.max(10.0, rDist));
  }

  // ============================================================================
  // AUDIO RENDER LOOP (128-frame quantum, zero heap allocations)
  // ============================================================================
  process(_inputs, outputs, parameters) {
    const outWind = outputs[0];
    const outGrav = outputs[1];
    const outBell = outputs[2];
    const outBird = outputs[3];

    const n = outWind && outWind[0] ? outWind[0].length : 128;
    const dt = 1.0 / sampleRate;

    const windEn = parameters.windEnabled[0] > 0.5;
    const windI = parameters.windIntensity[0];
    const windVar = Math.round(parameters.windVariant[0]);
    const windDuck = parameters.windDuck[0];

    const gravEn = parameters.gravelEnabled[0] > 0.5;
    const gravI = parameters.gravelIntensity[0];
    const gravVar = Math.round(parameters.gravelVariant[0]);
    const swashVel = parameters.swashVel[0];
    const swashDepth = parameters.swashDepth[0];
    const swashPhase = parameters.swashPhase[0];

    const bellEn = parameters.bellEnabled[0] > 0.5;
    const bellI = parameters.bellIntensity[0];
    const bellVar = Math.round(parameters.bellVariant[0]);
    const seaSwell = parameters.seaSwell[0];

    const birdsEn = parameters.birdsEnabled[0] > 0.5;

    const wL = outWind && outWind[0], wR = outWind && outWind[1];
    const gL = outGrav && outGrav[0], gR = outGrav && outGrav[1];
    const bL = outBell && outBell[0], bR = outBell && outBell[1];
    const sL = outBird && outBird[0], sR = outBird && outBird[1];

    for (let i = 0; i < n; i++) {
      // Unified 200 Hz Control-Rate Physics Bus
      if (this.ctrlCounter <= 0) {
        this.ctrlCounter = this.ctrlStep;
        this.simTime += this.ctrlDt;
        if (windEn) this.updateWindControl(windI, windVar);
        if (gravEn) this.updateGravelControl(gravI, gravVar, swashVel, swashDepth, swashPhase);
        if (bellEn) this.updateBellBuoyPhysics(bellI, bellVar, seaSwell);
      }
      this.ctrlCounter--;

      // --- OUTPUT 0: Physically Grounded Coastal Wind ---
      if (windEn) {
        const nL = this.randL() * 2.0 - 1.0;
        const nR = this.randR() * 2.0 - 1.0;
        const nM = this.randE() * 2.0 - 1.0;

        // 1. Ambient diffuse air bed (HPF 120 Hz + broad low-Q BP)
        const ambL = this.stepSvfBP(this.wAmbBpL, this.stepSvfHP(this.wAmbHpL, nL)) * this.wAmbGain * windDuck;
        const ambR = this.stepSvfBP(this.wAmbBpR, this.stepSvfHP(this.wAmbHpR, nR)) * this.wAmbGain * windDuck;

        // 2. Aeolian rigging wires (f_l + 2f_l @ -10dB + 3f_l @ -2.2dB, panned 0.28 & 0.68)
        let wireL = 0, wireR = 0;
        if (this.wWire1Gain > 0.0005) {
          const w1 = (
            this.stepSvfBP(this.wire1F1, nM) +
            this.stepSvfBP(this.wire1F2, nM) * 0.316 +
            this.stepSvfBP(this.wire1F3, nM) * 0.77
          ) * this.wWire1Gain;
          wireL += w1 * 0.89;
          wireR += w1 * 0.45;
        }
        if (this.wWire2Gain > 0.0005) {
          const w2 = (
            this.stepSvfBP(this.wire2F1, nL) +
            this.stepSvfBP(this.wire2F2, nL) * 0.316 +
            this.stepSvfBP(this.wire2F3, nL) * 0.77
          ) * this.wWire2Gain;
          wireL += w2 * 0.48;
          wireR += w2 * 0.87;
        }

        // 3. Speed-gated Cavity / Edge Howl (wide stereo)
        let cavL = 0, cavR = 0;
        if (this.wCavGain > 0.0005) {
          cavL = this.stepSvfBP(this.cavL2, this.stepSvfBP(this.cavL1, nL)) * this.wCavGain;
          cavR = this.stepSvfBP(this.cavR2, this.stepSvfBP(this.cavR1, nR)) * this.wCavGain;
        }

        // 4. Coastal foliage (2.5mm marram grass + 4kHz brush rustle)
        let folL = 0, folR = 0;
        if (this.wGrassGain > 0.0005 || this.wLeafGain > 0.0005) {
          folL = this.stepSvfBP(this.grassL, nL) * this.wGrassGain + this.stepSvfBP(this.leafL, nL) * this.wLeafGain;
          folR = this.stepSvfBP(this.grassR, nR) * this.wGrassGain + this.stepSvfBP(this.leafR, nR) * this.wLeafGain;
        }

        // 5. Uncorrelated Stereo TBL Ear-Buffeting (IACC ~ 0)
        let tblL = 0, tblR = 0;
        if (this.wTblGain > 0.001) {
          const tl = this.stepSvfLP(this.tblLpL, this.stepSvfHP(this.tblHpL, nL));
          const tr = this.stepSvfLP(this.tblLpR, this.stepSvfHP(this.tblHpR, nR));
          tblL = (tl + this.stepSvfBP(this.tblPkL, tl) * 0.75) * this.wTblGain * 0.48;
          tblR = (tr + this.stepSvfBP(this.tblPkR, tr) * 0.75) * this.wTblGain * 0.48;
        }

        if (wL) wL[i] = Math.tanh(ambL + wireL + cavL + folL + tblL);
        if (wR) wR[i] = Math.tanh(ambR + wireR + cavR + folR + tblR);
      } else {
        if (wL) wL[i] = 0;
        if (wR) wR[i] = 0;
      }

      // --- OUTPUT 1: Swash-Locked Shoreline Gravel / Shingle (Conan ARMA + PhISM + Thorne) ---
      if (gravEn && this.gActiveGain > 0.002) {
        let sumGL = 0;
        let sumGR = 0;
        const mDepth = gravVar === 1 ? 0.38 : gravVar === 2 ? 0.34 : 0.28;

        for (let k = 0; k < this.conanCount; k++) {
          this.cNext[k] -= dt;
          if (this.cNext[k] <= 0) {
            // Conan ARMA(1,1) inverse-whitening autocorrelation (theta ~ 0.29)
            const wA = this.randn();
            const cA = 0.56 * this.cAmpState[k] + wA + 0.29 * this.cAmpPrevW[k];
            this.cAmpState[k] = Math.max(-2.5, Math.min(2.5, cA));
            this.cAmpPrevW[k] = wA;

            const wT = this.randn();
            const cT = 0.52 * this.cDtState[k] + wT + 0.29 * this.cDtPrevW[k];
            this.cDtState[k] = Math.max(-2.5, Math.min(2.5, cT));
            this.cDtPrevW[k] = wT;

            const S = this.gSizes[k];
            // Mean inter-impact interval scales with stone size and inversely with swash velocity
            const muDt = (0.014 + S * 0.048) / (0.28 + this.gVel * 1.15 + gravI * 0.65);
            this.cNext[k] = Math.max(0.0025, muDt * (1.0 + 0.32 * this.cDtState[k]));

            // Velocity-scaled Hertzian raised-cosine contact duration (t0 ~ a * |v|^-1/5)
            const pLen = Math.max(4, Math.min(34, Math.round((0.00012 + S * 0.00034) * sampleRate * Math.pow(0.25 + this.gVel, -0.2))));
            this.cPulseLen[k] = pLen;
            this.cPulseRem[k] = pLen;
            this.cPulseAmp[k] = Math.max(0.08, Math.min(1.4, (0.48 + 0.26 * this.cAmpState[k]) * (0.4 + this.gVel * 0.75)));
          }

          let force = 0;
          if (this.cPulseRem[k] > 0) {
            const pU = 1.0 - this.cPulseRem[k] / this.cPulseLen[k];
            force = this.cPulseAmp[k] * 0.5 * (1.0 - Math.cos(6.2831853 * pU)) * (this.randE() < 0.5 ? 1.0 : -1.0);
            this.cPulseRem[k]--;
          }

          // Irregular-stone periodic AM: v_m = 3 * |v(t)| / S_k sweeping downward as backwash slows!
          const vm = (3.0 * Math.max(0.06, this.gVel)) / Math.max(0.18, this.gSizes[k]);
          this.cModPhase[k] += 6.2831853 * vm * dt;
          if (this.cModPhase[k] > 6.2831853) this.cModPhase[k] -= 6.2831853;
          const am = 1.0 + mDepth * Math.cos(this.cModPhase[k]);

          const stoneSig = (this.stepSvfBP(this.cResA[k], force) * 0.72 + this.stepSvfBP(this.cResB[k], force) * 0.52) * am;
          sumGL += stoneSig * this.cPanL[k];
          sumGR += stoneSig * this.cPanR[k];
        }

        // Cook's PhISM fine-gravel saltation micro-impacts (pure granular clicks, no high foam hiss)
        const saltProb = Math.min(0.12, this.shakeEnergy * (gravVar === 2 ? 0.04 : 0.14));
        if (this.randL() < saltProb) this.soundLevelL += this.shakeEnergy * (0.4 + 0.6 * this.randL());
        if (this.randR() < saltProb) this.soundLevelR += this.shakeEnergy * (0.4 + 0.6 * this.randR());
        this.soundLevelL *= 0.965;
        this.soundLevelR *= 0.965;
        const phL = this.stepSvfBP(this.phismL, (this.randL() * 2.0 - 1.0) * this.soundLevelL) * 0.34;
        const phR = this.stepSvfBP(this.phismR, (this.randR() * 2.0 - 1.0) * this.soundLevelR) * 0.34;

        // Exposure LPF (depth-coupled) + Sub-Bass Priority 200 Hz HPF
        const outGL = this.stepSvfHP(this.gravHpL, this.stepSvfLP(this.gravExpLpL, sumGL + phL)) * this.gActiveGain * 1.15;
        const outGR = this.stepSvfHP(this.gravHpR, this.stepSvfLP(this.gravExpLpR, sumGR + phR)) * this.gActiveGain * 1.15;
        if (gL) gL[i] = Math.tanh(outGL);
        if (gR) gR[i] = Math.tanh(outGR);
      } else {
        if (gL) gL[i] = 0;
        if (gR) gR[i] = 0;
      }

      // --- OUTPUT 2: Float32-Safe 24-Resonator Cast-Bronze Harbor Bell Buoy ---
      if (bellEn) {
        let xImp = 0;
        if (this.impIdx < this.impLen) {
          xImp = Math.sin((Math.PI * (this.impIdx + 0.5)) / this.impLen) * this.impAmp;
          this.impIdx++;
        }

        let clank = 0;
        if (this.clankRem > 0) {
          clank = this.stepSvfBP(this.clankBp, (this.randE() * 2.0 - 1.0) * this.clankAmp);
          this.clankRem--;
          this.clankAmp *= 0.975;
        }

        const isChoked = this.bellChokeSamples > 0;
        if (isChoked) this.bellChokeSamples--;

        let bellSum = clank;
        for (let m = 0; m < this.nModes; m++) {
          const r = isChoked ? this.mRChoke[m] : this.mR[m];
          const s1 = this.mS1[m];
          const s2 = this.mS2[m];
          const c = this.mCos[m];
          const sn = this.mSin[m];
          const ns1 = r * (s1 * c - s2 * sn) + this.mTapW[m] * xImp;
          const ns2 = r * (s1 * sn + s2 * c);
          this.mS1[m] = ns1;
          this.mS2[m] = ns2;
          bellSum += ns1 * this.mG[m];
        }

        const bellOut = Math.tanh(this.stepSvfLP(this.bellAirLp, bellSum) * 1.35);
        if (bL) bL[i] = bellOut * this.bellPanL;
        if (bR) bR[i] = bellOut * this.bellPanR;
      } else {
        if (bL) bL[i] = 0;
        if (bR) bR[i] = 0;
      }

      // --- OUTPUT 3: Dual-Voice Mindlin RK4 Avian Syrinx + Tracheal Waveguide + Doppler ---
      let birdL = 0;
      let birdR = 0;
      if (birdsEn) {
        for (let v = 0; v < 2; v++) {
          const bv = this.birdVoices[v];
          if (!bv.active) continue;
          const sig = this.stepMindlinVoice(bv, dt);
          const u = Math.min(1, bv.t / bv.dur);
          const pan = bv.panStart + (bv.panEnd - bv.panStart) * u;
          const th = (Math.max(-0.92, Math.min(0.92, pan)) * 0.5 + 0.5) * 1.5707963;
          birdL += sig * Math.cos(th);
          birdR += sig * Math.sin(th);
        }
      }
      if (sL) sL[i] = Math.tanh(birdL);
      if (sR) sR[i] = Math.tanh(birdR);
    }

    return true;
  }
}

registerProcessor('littoral-actors-processor', LittoralActorsProcessor);
`;
