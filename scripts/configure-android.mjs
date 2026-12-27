import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, {recursive: true});
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.copyFileSync(src, dest);
  }
}

/**
 * Configures the generated Capacitor `android/` project with Littoral's native
 * foreground media service, permissions, non-fullscreen styles, and release version metadata.
 *
 * @param {{rootDir?: string, env?: NodeJS.ProcessEnv}} [options]
 */
export function configureAndroid(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const env = options.env ?? process.env;
  const androidDir = path.join(rootDir, 'android');
  const nativeOverlayDir = path.join(rootDir, 'android-native');

  if (!fs.existsSync(androidDir)) {
    throw new Error('Error: android/ directory not found. Run "npx cap add android" first.');
  }

  // 1. Copy native Java classes and drawable resources into android/
  copyRecursive(nativeOverlayDir, androidDir);
  console.log('Copied native Android Java sources and notification icon.');

  // 2. Patch android/app/build.gradle with media dependency and release version metadata
  const appGradlePath = path.join(androidDir, 'app', 'build.gradle');
  if (fs.existsSync(appGradlePath)) {
    let gradle = fs.readFileSync(appGradlePath, 'utf8');
    let changed = false;

    if (!gradle.includes('androidx.media:media:')) {
      const updated = gradle.replace(
        /^dependencies\s*\{/m,
        'dependencies {\n    implementation "androidx.media:media:1.7.0"',
      );
      if (updated === gradle) {
        throw new Error('Could not find dependencies block in android/app/build.gradle');
      }
      gradle = updated;
      changed = true;
      console.log('Added androidx.media:media:1.7.0 to android/app/build.gradle.');
    } else {
      console.log('androidx.media:media already present in android/app/build.gradle.');
    }

    let fallbackVersion = '';
    const pkgPath = path.join(rootDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        fallbackVersion = String(pkg.version ?? '').trim();
      } catch {
        fallbackVersion = '';
      }
    }

    const versionName = (env.ANDROID_VERSION_NAME ?? fallbackVersion)
      .trim()
      .replace(/["\\\r\n]/g, '');
    if (versionName && /^\s*versionName\s+"[^"]*"/m.test(gradle)) {
      const updated = gradle.replace(
        /^(\s*)versionName\s+"[^"]*"/m,
        `$1versionName "${versionName}"`,
      );
      if (updated !== gradle) {
        gradle = updated;
        changed = true;
      }
      console.log(`Set Android versionName to "${versionName}".`);
    }

    const versionCode = Number.parseInt(env.ANDROID_VERSION_CODE ?? '', 10);
    if (Number.isInteger(versionCode) && versionCode > 0 && /^\s*versionCode\s+\d+/m.test(gradle)) {
      const updated = gradle.replace(
        /^(\s*)versionCode\s+\d+/m,
        `$1versionCode ${versionCode}`,
      );
      if (updated !== gradle) {
        gradle = updated;
        changed = true;
      }
      console.log(`Set Android versionCode to ${versionCode}.`);
    }

    if (changed) {
      fs.writeFileSync(appGradlePath, gradle, 'utf8');
    }
  }

  // 3. Patch AndroidManifest.xml with foreground service permissions & LittoralMediaService declaration
  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    let manifest = fs.readFileSync(manifestPath, 'utf8');

    const requiredPermissions = [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.WAKE_LOCK',
      'android.permission.POST_NOTIFICATIONS',
    ];

    const missingPerms = requiredPermissions
      .filter((perm) => !manifest.includes(perm))
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');

    if (missingPerms) {
      manifest = manifest.replace(
        /<application\b/,
        `${missingPerms}\n\n    <application`,
      );
    }

    if (!manifest.includes('LittoralMediaService')) {
      const serviceXml = `        <service
            android:name=".LittoralMediaService"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback"
            android:stopWithTask="true" />
`;
      manifest = manifest.replace(/<\/application>/, `${serviceXml}    </application>`);
    }

    if (!manifest.includes('LittoralMediaControlReceiver')) {
      const receiverXml = `        <receiver
            android:name=".LittoralMediaControlReceiver"
            android:exported="false" />
`;
      manifest = manifest.replace(/<\/application>/, `${receiverXml}    </application>`);
    }

    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('Patched AndroidManifest.xml with mediaPlayback foreground service & permissions.');
  }

  // 4. Patch styles.xml so the app launches and runs strictly in non-fullscreen mode with visible dark system bars
  const stylesPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'styles.xml');
  if (fs.existsSync(stylesPath)) {
    const nonFullscreenStyles = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools">

    <style name="AppTheme" parent="Theme.AppCompat.DayNight.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:windowFullscreen">false</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:statusBarColor">#08131c</item>
        <item name="android:navigationBarColor">#08131c</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">#08131c</item>
        <item name="android:windowBackground">#08131c</item>
        <item name="android:windowFullscreen">false</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:statusBarColor">#08131c</item>
        <item name="android:navigationBarColor">#08131c</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowFullscreen">false</item>
        <item name="android:statusBarColor">#08131c</item>
        <item name="android:navigationBarColor">#08131c</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>
`;
    fs.writeFileSync(stylesPath, nonFullscreenStyles, 'utf8');
    console.log('Updated styles.xml for clean non-fullscreen window & system bar theming.');
  }

  console.log('Littoral Android native configuration complete.');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    configureAndroid();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
