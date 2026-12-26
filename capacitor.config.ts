// Capacitor configuration for compiling Littoral into a self-contained offline Android APK.
// Run: npm install @capacitor/core @capacitor/cli @capacitor/android && npm run build && npx cap add android && npx cap sync android

const config = {
  appId: 'app.littoral.coast',
  appName: 'Littoral',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#08131c',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: '#08131c',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#08131c',
    },
    SystemBars: {
      insetsHandling: 'disable',
      style: 'DARK',
      hidden: false,
    },
  },
};

export default config;
