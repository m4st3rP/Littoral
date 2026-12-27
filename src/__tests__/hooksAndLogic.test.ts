import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {
  applyMasterStormSweep,
  BUILT_IN_PRESETS,
  cloneMix,
  computeMasterIntensityPct,
  LAYER_ORDER,
} from '../data/presets';
import {computeDriftOffsets, DRIFT_RAMP_SEC, getDriftSpeedParams} from '../hooks/useWeatherDrift';
import {configureAndroid} from '../../scripts/configure-android.mjs';

describe('weather drift continuous modulation helpers', () => {
  it('starts strictly at zero offset on enable (no sudden initial jump) and ramps smoothly', () => {
    const speed = getDriftSpeedParams('natural');
    const atZero = computeDriftOffsets(0, speed.amplitude, 0);
    for (const id of LAYER_ORDER) {
      expect(Math.abs(atZero[id])).toBe(0);
    }

    const halfT = 10 / DRIFT_RAMP_SEC;
    const halfEnv = halfT * halfT * (3 - 2 * halfT);
    const atTenSec = computeDriftOffsets(10 * speed.rate, speed.amplitude, halfEnv);
    const atFullRamp = computeDriftOffsets(30 * speed.rate, speed.amplitude, 1);

    const magTen = LAYER_ORDER.reduce((sum, id) => sum + Math.abs(atTenSec[id]), 0);
    const magFull = LAYER_ORDER.reduce((sum, id) => sum + Math.abs(atFullRamp[id]), 0);
    expect(magTen).toBeGreaterThan(0);
    expect(magFull).toBeGreaterThan(0);

    // Every offset remains bounded within amplitude
    for (const id of LAYER_ORDER) {
      expect(Math.abs(atFullRamp[id])).toBeLessThanOrEqual(speed.amplitude);
    }
  });

  it('orders gentle < natural < dramatic drift rates and amplitudes monotonically', () => {
    const gentle = getDriftSpeedParams('gentle');
    const natural = getDriftSpeedParams('natural');
    const dramatic = getDriftSpeedParams('dramatic');

    expect(gentle.rate).toBeLessThan(natural.rate);
    expect(natural.rate).toBeLessThan(dramatic.rate);
    expect(gentle.amplitude).toBeLessThan(natural.amplitude);
    expect(natural.amplitude).toBeLessThan(dramatic.amplitude);
  });
});

describe('applyMasterStormSweep', () => {
  it('enables waves with audible level (55) when sweeping from an all-muted mix', () => {
    const allMuted = cloneMix(BUILT_IN_PRESETS[0].layers);
    for (const id of LAYER_ORDER) {
      allMuted[id].enabled = false;
      allMuted[id].level = 0;
    }

    const swept = applyMasterStormSweep(allMuted, 68);
    expect(swept.waves.enabled).toBe(true);
    expect(swept.waves.level).toBe(55);
    expect(swept.waves.intensity).toBe(68);
    expect(swept.rain.enabled).toBe(false);
  });

  it('updates enabled layers smoothly without enabling muted layers', () => {
    const base = cloneMix(BUILT_IN_PRESETS[0].layers);
    base.thunder.enabled = false;
    base.thunder.intensity = 15;

    const swept = applyMasterStormSweep(base, 80);
    expect(computeMasterIntensityPct(swept)).toBe(80);
    expect(swept.waves.intensity).toBeGreaterThan(base.waves.intensity);
    expect(swept.thunder.enabled).toBe(false);
    expect(swept.thunder.intensity).toBe(15);
  });
});

describe('configureAndroid script patching', () => {
  it('patches build.gradle, AndroidManifest.xml, styles.xml idempotently in an isolated directory', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'littoral-android-test-'));
    try {
      const appDir = path.join(tmpRoot, 'android', 'app');
      const mainDir = path.join(appDir, 'src', 'main');
      const valuesDir = path.join(mainDir, 'res', 'values');
      fs.mkdirSync(valuesDir, {recursive: true});

      // Copy minimal android-native marker file
      const overlayFile = path.join(
        tmpRoot,
        'android-native',
        'app',
        'src',
        'main',
        'res',
        'drawable',
        'ic_stat_littoral.xml',
      );
      fs.mkdirSync(path.dirname(overlayFile), {recursive: true});
      fs.writeFileSync(overlayFile, '<vector />', 'utf8');

      fs.writeFileSync(
        path.join(tmpRoot, 'package.json'),
        JSON.stringify({version: '1.2.3'}),
        'utf8',
      );
      fs.writeFileSync(
        path.join(appDir, 'build.gradle'),
        `android {\n    defaultConfig {\n        versionCode 1\n        versionName "1.0"\n    }\n}\ndependencies {\n    implementation "androidx.appcompat:appcompat:1.7.0"\n}\n`,
        'utf8',
      );
      fs.writeFileSync(
        path.join(mainDir, 'AndroidManifest.xml'),
        `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application>\n    </application>\n</manifest>\n`,
        'utf8',
      );
      fs.writeFileSync(path.join(valuesDir, 'styles.xml'), '<resources />', 'utf8');

      // Run twice to ensure full idempotency
      const env = {ANDROID_VERSION_NAME: '2.4.1', ANDROID_VERSION_CODE: '20401999'};
      configureAndroid({rootDir: tmpRoot, env});
      configureAndroid({rootDir: tmpRoot, env});

      const gradle = fs.readFileSync(path.join(appDir, 'build.gradle'), 'utf8');
      expect(gradle).toContain('implementation "androidx.media:media:1.7.0"');
      expect(gradle.match(/androidx\.media:media:/g)?.length).toBe(1);
      expect(gradle).toContain('versionName "2.4.1"');
      expect(gradle).toContain('versionCode 20401999');

      const manifest = fs.readFileSync(path.join(mainDir, 'AndroidManifest.xml'), 'utf8');
      expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK');
      expect(manifest).toContain('android.permission.POST_NOTIFICATIONS');
      expect(manifest).toContain('android:name=".LittoralMediaService"');
      expect(manifest).toContain('android:name=".LittoralMediaControlReceiver"');
      expect(manifest.match(/LittoralMediaService/g)?.length).toBe(1);

      const styles = fs.readFileSync(path.join(valuesDir, 'styles.xml'), 'utf8');
      expect(styles).toContain('android:windowFullscreen">false');
      expect(fs.existsSync(path.join(mainDir, 'res', 'drawable', 'ic_stat_littoral.xml'))).toBe(
        true,
      );
    } finally {
      fs.rmSync(tmpRoot, {recursive: true, force: true});
    }
  });
});
