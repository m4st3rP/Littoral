import {describe, expect, it} from 'vitest';
import {
  compareSemVerTags,
  computeAndroidVersionCode,
  resolveReleaseVersion,
} from '../../scripts/resolve-release-version.mjs';

describe('Android GitHub Release version resolver', () => {
  it('auto-creates initial v1.0.0 release on first push to main', () => {
    const res = resolveReleaseVersion({
      packageVersion: '1.0.0',
      existingTags: [],
      headTags: [],
      eventName: 'push',
      ref: 'refs/heads/main',
      refType: 'branch',
      runNumber: 1,
    });

    expect(res).toEqual({
      tag: 'v1.0.0',
      versionName: '1.0.0',
      versionCode: 10_000_999,
      prerelease: false,
      shouldRelease: true,
      reason: 'auto-release',
    });
  });

  it('auto-increments patch version on subsequent pushes to main', () => {
    const res = resolveReleaseVersion({
      packageVersion: '1.0.0',
      existingTags: ['v1.0.0', 'v1.0.1', 'v1.0.2'],
      headTags: [],
      eventName: 'push',
      ref: 'refs/heads/main',
      refType: 'branch',
      runNumber: 7,
    });

    expect(res.tag).toBe('v1.0.3');
    expect(res.versionName).toBe('1.0.3');
    expect(res.versionCode).toBe(10_003_999);
    expect(res.shouldRelease).toBe(true);
  });

  it('jumps to new minor version when package.json is bumped', () => {
    const res = resolveReleaseVersion({
      packageVersion: '1.2.0',
      existingTags: ['v1.0.0', 'v1.0.5', 'v1.1.3'],
      headTags: [],
      eventName: 'push',
      ref: 'refs/heads/main',
      refType: 'branch',
      runNumber: 12,
    });

    expect(res.tag).toBe('v1.2.0');
    expect(res.versionName).toBe('1.2.0');
    expect(res.versionCode).toBe(10_200_999);
    expect(res.shouldRelease).toBe(true);
  });

  it('skips duplicate release on branch push when HEAD already has a v* tag', () => {
    const res = resolveReleaseVersion({
      packageVersion: '1.0.0',
      existingTags: ['v1.0.0', 'v1.0.1'],
      headTags: ['v1.0.1'],
      eventName: 'push',
      ref: 'refs/heads/main',
      refType: 'branch',
      runNumber: 5,
    });

    expect(res.tag).toBe('v1.0.1');
    expect(res.shouldRelease).toBe(false);
    expect(res.reason).toBe('head-already-tagged');
  });

  it('ranks stable SemVer tags above prereleases when multiple tags point at HEAD', () => {
    const ordered = ['v1.0.0-rc.2', 'v1.0.0', 'v1.0.0-rc.1', 'v1.0.0-alpha.1'].sort(
      compareSemVerTags,
    );
    expect(ordered).toEqual(['v1.0.0-alpha.1', 'v1.0.0-rc.1', 'v1.0.0-rc.2', 'v1.0.0']);

    const res = resolveReleaseVersion({
      packageVersion: '1.0.0',
      existingTags: ['v1.0.0-rc.1', 'v1.0.0'],
      headTags: ['v1.0.0-rc.1', 'v1.0.0'],
      eventName: 'push',
      ref: 'refs/heads/main',
      refType: 'branch',
      runNumber: 6,
    });

    expect(res.tag).toBe('v1.0.0');
    expect(res.prerelease).toBe(false);
    expect(res.shouldRelease).toBe(false);
  });

  it('produces strictly monotonic, collision-free versionCodes across prerelease channels and multi-digit indices', () => {
    const progression = [
      '1.0.0',
      '1.0.1-dev.1',
      '1.0.1-alpha.1',
      '1.0.1-alpha.2',
      '1.0.1-alpha.10',
      '1.0.1-beta.1',
      '1.0.1-beta.10',
      '1.0.1-rc.1',
      '1.0.1-rc.9',
      '1.0.1-rc.10',
      '1.0.1',
      '1.0.2-alpha.1',
    ];
    const codes = progression.map((v) => computeAndroidVersionCode(v));
    for (let i = 1; i < codes.length; i++) {
      expect(codes[i]).toBeGreaterThan(codes[i - 1]);
    }
  });

  it('uses the pushed tag and marks SemVer pre-releases properly on v* tag pushes', () => {
    const pre = resolveReleaseVersion({
      packageVersion: '1.0.0',
      existingTags: ['v1.0.0'],
      headTags: ['v1.1.0-rc.2'],
      eventName: 'push',
      ref: 'refs/tags/v1.1.0-rc.2',
      refType: 'tag',
      runNumber: 8,
    });

    expect(pre.tag).toBe('v1.1.0-rc.2');
    expect(pre.versionName).toBe('1.1.0-rc.2');
    expect(pre.prerelease).toBe(true);
    expect(pre.shouldRelease).toBe(true);

    const stableCode = computeAndroidVersionCode('1.1.0');
    expect(stableCode).toBeGreaterThan(pre.versionCode);
  });

  it('rejects unsafe tag characters on both refs/tags/ pushes and workflow_dispatch', () => {
    expect(() =>
      resolveReleaseVersion({
        packageVersion: '1.0.0',
        existingTags: [],
        eventName: 'push',
        ref: 'refs/tags/v1.0.0;rm -rf /',
        refType: 'tag',
      }),
    ).toThrow(/Invalid git tag/);

    expect(() =>
      resolveReleaseVersion({
        packageVersion: '1.0.0',
        existingTags: [],
        eventName: 'workflow_dispatch',
        ref: 'refs/heads/main',
        inputTag: 'v1.0.0$(whoami)',
      }),
    ).toThrow(/Invalid release_tag/);
  });

  it('clamps extreme SemVer components so Android versionCode never overflows 2.1B', () => {
    const maxCode = computeAndroidVersionCode('999.9999.9999');
    expect(maxCode).toBeLessThanOrEqual(2_100_000_000);
    expect(maxCode).toBe(200 * 10_000_000 + 99 * 100_000 + 99 * 1_000 + 999);

    const clampedMinor = computeAndroidVersionCode('1.1200.0');
    const nextMajor = computeAndroidVersionCode('2.0.0');
    expect(clampedMinor).toBeLessThan(nextMajor);
  });

  it('supports manual workflow_dispatch with custom tag and prerelease flag', () => {
    const res = resolveReleaseVersion({
      packageVersion: '1.0.0',
      existingTags: ['v1.0.0'],
      headTags: [],
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/main',
      refType: 'branch',
      inputTag: '2.0.0',
      inputPrerelease: true,
      inputCreateRelease: true,
      runNumber: 10,
    });

    expect(res.tag).toBe('v2.0.0');
    expect(res.versionName).toBe('2.0.0');
    expect(res.prerelease).toBe(true);
    expect(res.shouldRelease).toBe(true);
  });
});
