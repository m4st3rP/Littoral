import {describe, expect, it} from 'vitest';
import {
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
      versionCode: 10_000_009,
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
    expect(res.versionCode).toBe(10_000_039);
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
    expect(res.versionCode).toBe(10_020_009);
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
