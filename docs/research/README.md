# Coastal Soundscape Acoustic Synthesis Research

This directory contains the two deep research reports informing Littoral's real-time procedural Web Audio / AudioWorklet synthesis architecture:

1. **`Ocean_Waves_and_Rain_Synthesis.md`** — *Eliminating the "Windy" Artifact: Physically Grounded Synthesis for Ocean Waves and Rain*
   - Covers 6-layer hydro-acoustic ocean wave synthesis (Stokes/bore asymmetry, plunging air-tube organ-pipe resonance, Deane–Stokes Hinze-scale surf wall, Velvet Noise sea foam, ISO 9613-1 air absorption, and van den Doel rising-pitch Minnaert bubbles) and 4-layer physical coastal rain & surface material modelling (Marshall–Palmer drop regimes, Hansen sparse grit noise, dipole impact clicks, and Farnell modal wood resonators).

2. **`Procedural_Coastal_Soundscape_Synthesis.pdf`** — *Real-Time Procedural Synthesis of Coastal and Maritime Soundscapes*
   - Covers physically derived real-time DSP for coastal wind (Selfridge piecewise Reynolds–Strouhal vortex shedding, constant-peak-gain SVFs, OU multi-timescale gust advection, cavity howls, foliage, and uncorrelated TBL buffeting), 4-stage 3D tortuous thunder (Few weak-shock broadening + Fineberg–Walters–Reiss 2022 model with 30 Hz Deepener HPF), Mindlin dual-voice RK4 seagull syrinx + open–open tracheal waveguide + Weibull–Hawkes flocking & Doppler flybys, Conan ARMA + PhISM + Thorne/Foden swash-locked shoreline shingle, pneumatic diaphone / COLREG Supertyfon / steam foghorns with multi-km ISO 9613-1 propagation, float32-safe 24-resonator Gold–Rader coupled-form cast-bronze harbour bell buoys with 4-tapper wave-roll ODEs, and scene-level spectral/spatial/anti-fatigue choreography.
