import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SEMVER_CORE_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/;
const SAFE_TAG_RE = /^[a-zA-Z0-9._+-]+$/;

/**
 * Computes a monotonically increasing Android versionCode (1..2100000000) from a
 * SemVer string. Allocates 1,000 slots per patch release:
 * - other/dev prereleases: +0..99
 * - alpha prereleases:     +100..399
 * - beta prereleases:      +400..699
 * - rc prereleases:        +700..998
 * - stable release:        +999
 *
 * @param {string} versionName
 * @param {number} fallbackRunNumber
 * @returns {number}
 */
export function computeAndroidVersionCode(versionName, fallbackRunNumber = 1) {
  const safeRun = Number.isInteger(fallbackRunNumber) && fallbackRunNumber > 0 ? fallbackRunNumber : 1;
  const match = SEMVER_CORE_RE.exec(String(versionName || '').trim());
  if (!match) {
    return safeRun;
  }

  const major = Math.min(200, Math.max(0, Number.parseInt(match[1], 10)));
  const minor = Math.min(99, Math.max(0, Number.parseInt(match[2], 10)));
  const patch = Math.min(99, Math.max(0, Number.parseInt(match[3], 10)));
  const prerelease = match[4];

  const base = major * 10_000_000 + minor * 100_000 + patch * 1_000;
  if (!prerelease) {
    return Math.max(1, base + 999);
  }

  const lowerPre = prerelease.toLowerCase();
  let channelOffset = 0;
  let maxPreNum = 99;
  if (/(^|[.-])rc([.-]|\d|$)/.test(lowerPre)) {
    channelOffset = 700;
    maxPreNum = 298;
  } else if (/(^|[.-])beta([.-]|\d|$)/.test(lowerPre)) {
    channelOffset = 400;
    maxPreNum = 299;
  } else if (/(^|[.-])alpha([.-]|\d|$)/.test(lowerPre)) {
    channelOffset = 100;
    maxPreNum = 299;
  }

  const numMatch = /(\d+)(?!.*\d)/.exec(prerelease);
  const preNum = numMatch ? Math.min(maxPreNum, Math.max(0, Number.parseInt(numMatch[1], 10))) : 0;
  return Math.max(1, base + channelOffset + preNum);
}

/**
 * Compares two SemVer tag strings (e.g. v1.0.0-rc.1 < v1.0.0) in ascending SemVer precedence.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareSemVerTags(a, b) {
  const ma = SEMVER_CORE_RE.exec(String(a || '').trim());
  const mb = SEMVER_CORE_RE.exec(String(b || '').trim());
  if (!ma || !mb) {
    return String(a).localeCompare(String(b), undefined, {numeric: true});
  }
  for (let i = 1; i <= 3; i++) {
    const diff = Number.parseInt(ma[i], 10) - Number.parseInt(mb[i], 10);
    if (diff !== 0) return diff;
  }
  const preA = ma[4];
  const preB = mb[4];
  if (!preA && !preB) return 0;
  if (!preA) return 1; // Stable release outranks prerelease
  if (!preB) return -1;

  const partsA = preA.split('.');
  const partsB = preB.split('.');
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const pa = partsA[i];
    const pb = partsB[i];
    if (pa === undefined) return -1;
    if (pb === undefined) return 1;
    const numA = /^\d+$/.test(pa);
    const numB = /^\d+$/.test(pb);
    if (numA && numB) {
      const diff = Number.parseInt(pa, 10) - Number.parseInt(pb, 10);
      if (diff !== 0) return diff;
    } else if (numA !== numB) {
      return numA ? -1 : 1;
    } else {
      const cmp = pa.localeCompare(pb);
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

/**
 * Resolves the GitHub Release tag, Android versionName/versionCode, and whether
 * a new GitHub Release should be published for the current CI trigger.
 *
 * @param {{
 *   packageVersion: string,
 *   existingTags: string[],
 *   headTags?: string[],
 *   eventName: string,
 *   ref: string,
 *   refType?: string,
 *   inputTag?: string,
 *   inputCreateRelease?: boolean,
 *   inputPrerelease?: boolean,
 *   runNumber?: number,
 * }} options
 */
export function resolveReleaseVersion(options) {
  const {
    packageVersion,
    existingTags = [],
    headTags = [],
    eventName = 'push',
    ref = '',
    refType = '',
    inputTag = '',
    inputCreateRelease = true,
    inputPrerelease = false,
    runNumber = 1,
  } = options;

  const trimmedInputTag = String(inputTag || '').trim();

  // 1. Explicit v* tag push
  if (ref.startsWith('refs/tags/')) {
    const tag = ref.slice('refs/tags/'.length).trim();
    if (!SAFE_TAG_RE.test(tag)) {
      throw new Error(`Invalid git tag "${tag}". Use letters, numbers, ".", "_", "+", or "-".`);
    }
    const versionName = tag.replace(/^v/, '');
    const prerelease = /-/.test(versionName);
    return {
      tag,
      versionName,
      versionCode: computeAndroidVersionCode(versionName, runNumber),
      prerelease,
      shouldRelease: true,
      reason: 'tag-push',
    };
  }

  // 2. Manual workflow_dispatch with explicit release_tag
  if (eventName === 'workflow_dispatch' && trimmedInputTag) {
    const normalizedTag = trimmedInputTag.startsWith('v') ? trimmedInputTag : `v${trimmedInputTag}`;
    if (!SAFE_TAG_RE.test(normalizedTag)) {
      throw new Error(`Invalid release_tag "${trimmedInputTag}". Use letters, numbers, ".", "_", "+", or "-".`);
    }
    const versionName = normalizedTag.replace(/^v/, '');
    const prerelease = Boolean(inputPrerelease) || /-/.test(versionName);
    return {
      tag: normalizedTag,
      versionName,
      versionCode: computeAndroidVersionCode(versionName, runNumber),
      prerelease,
      shouldRelease: inputCreateRelease !== false,
      reason: 'manual-tag',
    };
  }

  // 3. Branch push on a commit that already has a v* release tag -> avoid duplicate release
  const cleanHeadTags = headTags
    .map((t) => String(t).trim())
    .filter((t) => /^v\d+\.\d+\.\d+/.test(t))
    .sort(compareSemVerTags);

  if (eventName === 'push' && refType === 'branch' && cleanHeadTags.length > 0) {
    const existingTag = cleanHeadTags[cleanHeadTags.length - 1];
    const versionName = existingTag.replace(/^v/, '');
    return {
      tag: existingTag,
      versionName,
      versionCode: computeAndroidVersionCode(versionName, runNumber),
      prerelease: /-/.test(versionName),
      shouldRelease: false,
      reason: 'head-already-tagged',
    };
  }

  // 4. Automatic SemVer patch progression based on package.json major.minor and existing tags
  const pkgMatch = SEMVER_CORE_RE.exec(String(packageVersion || '1.0.0').trim());
  const major = pkgMatch ? Number.parseInt(pkgMatch[1], 10) : 1;
  const minor = pkgMatch ? Number.parseInt(pkgMatch[2], 10) : 0;
  const pkgPatch = pkgMatch ? Number.parseInt(pkgMatch[3], 10) : 0;

  let highestPatch = -1;
  const sameMinorRe = new RegExp(`^v${major}\\.${minor}\\.(\\d+)$`);
  for (const rawTag of existingTags) {
    const match = sameMinorRe.exec(String(rawTag).trim());
    if (match) {
      const patchNum = Number.parseInt(match[1], 10);
      if (patchNum > highestPatch) {
        highestPatch = patchNum;
      }
    }
  }

  const nextPatch = highestPatch >= 0 ? Math.max(pkgPatch, highestPatch + 1) : pkgPatch;
  const versionName = `${major}.${minor}.${nextPatch}`;
  const tag = `v${versionName}`;
  const shouldRelease = eventName === 'workflow_dispatch' ? inputCreateRelease !== false : true;

  return {
    tag,
    versionName,
    versionCode: computeAndroidVersionCode(versionName, runNumber),
    prerelease: Boolean(inputPrerelease),
    shouldRelease,
    reason: 'auto-release',
  };
}

function readGitLines(args) {
  try {
    const output = execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function main() {
  const pkgPath = path.join(process.cwd(), 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const existingTags = readGitLines(['tag', '-l', 'v*']);
  const headTags = readGitLines(['tag', '--points-at', 'HEAD', '--list', 'v*']);

  const result = resolveReleaseVersion({
    packageVersion: pkg.version || '1.0.0',
    existingTags,
    headTags,
    eventName: process.env.GITHUB_EVENT_NAME || 'push',
    ref: process.env.GITHUB_REF || '',
    refType: process.env.GITHUB_REF_TYPE || '',
    inputTag: process.env.INPUT_RELEASE_TAG || '',
    inputCreateRelease: process.env.INPUT_CREATE_RELEASE !== 'false',
    inputPrerelease: process.env.INPUT_PRERELEASE === 'true',
    runNumber: Number.parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10),
  });

  const githubOutput = process.env.GITHUB_OUTPUT;
  const lines = [
    `tag=${result.tag}`,
    `version_name=${result.versionName}`,
    `version_code=${result.versionCode}`,
    `prerelease=${result.prerelease}`,
    `should_release=${result.shouldRelease}`,
    `reason=${result.reason}`,
  ];

  if (githubOutput) {
    fs.appendFileSync(githubOutput, `${lines.join('\n')}\n`, 'utf8');
  }

  console.log('Resolved Android release metadata:');
  for (const line of lines) {
    console.log(`  ${line}`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
