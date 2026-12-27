package app.littoral.coast;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * Custom Capacitor BridgeActivity for Littoral:
 * 1. Keeps the app strictly out of fullscreen/edge-to-edge overlap mode so the notification
 *    bar sits cleanly above the app and the system navigation bar sits cleanly below it on
 *    all Android versions (Android 10 through Android 16+).
 * 2. Keeps Web Audio (AudioContext + AudioWorklet + scheduler timers) running smoothly when
 *    switching apps or locking the screen while playback is active, backed by LittoralMediaService.
 * 3. Bridges native Android MediaSession controls (lock screen, notification shade, Bluetooth)
 *    with the web soundscape engine via window.LittoralAndroid and CustomEvents.
 */
public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 2042;
    // Generous headroom beyond CoastalAudioEngine's 600ms pause fade + AudioContext.suspend()
    private static final long BACKGROUND_PAUSE_SUSPEND_DELAY_MS = 1500L;

    private int currentBarColor = Color.parseColor("#08131c");
    private boolean notificationPermissionRequested = false;
    private boolean activityVisible = false;
    private BackgroundAudioContainer backgroundAudioContainer;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final LittoralMediaState.ActionListener mediaActionListener =
            action -> runOnUiThread(() -> dispatchMediaActionToJs(action));
    private final Runnable backgroundPauseSuspendRunnable = () -> {
        if (!activityVisible && !LittoralMediaState.isPlaying()) {
            if (backgroundAudioContainer != null) {
                backgroundAudioContainer.restoreHidden();
            }
            if (bridge != null && bridge.getWebView() != null) {
                WebView webView = bridge.getWebView();
                webView.onPause();
                webView.pauseTimers();
            }
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        configureNonFullscreenWindow();
        setupWebViewForBackgroundAudio();

        // Fresh WebView starts paused (React isPlaying=false); clear any stale notification/service state
        LittoralMediaState.setPlaying(false);
        try {
            stopService(new Intent(this, LittoralMediaService.class));
        } catch (Exception ignored) {
            // Service may not be running
        }

        LittoralMediaState.setActionListener(mediaActionListener);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applySystemBarAppearance();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        activityVisible = true;
        mainHandler.removeCallbacks(backgroundPauseSuspendRunnable);
        applySystemBarAppearance();
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().onResume();
            bridge.getWebView().resumeTimers();
        }
        dispatchAppVisibilityToJs(true);
    }

    @Override
    public void onPause() {
        activityVisible = false;
        dispatchAppVisibilityToJs(false);
        super.onPause();
        keepWebViewAudioAliveIfPlaying();
    }

    @Override
    public void onStop() {
        activityVisible = false;
        super.onStop();
        keepWebViewAudioAliveIfPlaying();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(backgroundPauseSuspendRunnable);
        LittoralMediaState.clearActionListener(mediaActionListener);
        if (!isChangingConfigurations()) {
            Intent stopIntent = new Intent(this, LittoralMediaService.class);
            stopIntent.setAction(LittoralMediaService.ACTION_STOP);
            try {
                startService(stopIntent);
            } catch (Exception ignored) {
                stopService(new Intent(this, LittoralMediaService.class));
            }
        }
        super.onDestroy();
    }

    private void keepWebViewAudioAliveIfPlaying() {
        if (LittoralMediaState.isPlaying() && bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            webView.onResume();
            webView.resumeTimers();
        }
    }

    /**
     * Ensures Littoral runs in standard non-fullscreen mode across Android 10-16+:
     * - Clears any fullscreen / no-limits flags
     * - Forces system bars (notification bar + navigation bar) visible with light icons
     * - Applies systemBars + displayCutout + IME insets to the root content view with a solid
     *   matching bar background so WebView content never draws underneath the notification bar.
     */
    private void configureNonFullscreenWindow() {
        Window window = getWindow();
        if (window == null) return;

        // Consistent edge-to-edge base across Android 10-16+; manual insets on android.R.id.content
        // apply exact systemBars + displayCutout + IME padding without double-insetting on Android 10-14.
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        window.clearFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        applySystemBarAppearance();

        View rootContent = findViewById(android.R.id.content);
        if (rootContent != null) {
            rootContent.setBackgroundColor(currentBarColor);
            ViewCompat.setOnApplyWindowInsetsListener(rootContent, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(rootContent);
        }
    }

    private void applySystemBarAppearance() {
        Window window = getWindow();
        if (window == null) return;

        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        //noinspection deprecation
        window.setStatusBarColor(currentBarColor);
        //noinspection deprecation
        window.setNavigationBarColor(currentBarColor);

        View rootContent = findViewById(android.R.id.content);
        if (rootContent != null) {
            rootContent.setBackgroundColor(currentBarColor);
        }

        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.show(WindowInsetsCompat.Type.systemBars());
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }

    private void setupWebViewForBackgroundAudio() {
        if (bridge == null || bridge.getWebView() == null) return;
        WebView webView = bridge.getWebView();
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        webView.addJavascriptInterface(new LittoralAndroidBridge(), "LittoralAndroid");

        // Wrap CapacitorWebView inside a container that keeps Chromium from receiving
        // View.GONE window-visibility suspension while background audio is actively playing.
        if (webView.getParent() instanceof ViewGroup) {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (!(parent instanceof BackgroundAudioContainer)) {
                int index = parent.indexOfChild(webView);
                ViewGroup.LayoutParams originalParams = webView.getLayoutParams();
                parent.removeView(webView);

                BackgroundAudioContainer container = new BackgroundAudioContainer(this);
                container.setLayoutParams(originalParams);
                container.addView(
                        webView,
                        new FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                        )
                );
                parent.addView(container, index);
                backgroundAudioContainer = container;
            } else {
                backgroundAudioContainer = (BackgroundAudioContainer) parent;
            }
        }
    }

    private void dispatchMediaActionToJs(String action) {
        if (bridge == null || bridge.getWebView() == null) return;
        WebView webView = bridge.getWebView();
        if ("play".equals(action) || "next".equals(action) || "previous".equals(action)) {
            mainHandler.removeCallbacks(backgroundPauseSuspendRunnable);
            if (backgroundAudioContainer != null) {
                backgroundAudioContainer.forceVisible();
            }
            webView.onResume();
            webView.resumeTimers();
        }
        String safeAction = action.replaceAll("[^a-zA-Z0-9_-]", "");
        String js = "window.dispatchEvent(new CustomEvent('littoral:mediaAction',{detail:{action:'"
                + safeAction + "'}}));";
        webView.evaluateJavascript(js, null);
    }

    private void dispatchAppVisibilityToJs(boolean visible) {
        if (bridge == null || bridge.getWebView() == null) return;
        String js = "window.dispatchEvent(new CustomEvent('littoral:appVisibility',{detail:{visible:"
                + (visible ? "true" : "false") + "}}));";
        bridge.getWebView().evaluateJavascript(js, null);
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (notificationPermissionRequested) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        notificationPermissionRequested = true;
        ActivityCompat.requestPermissions(
                this,
                new String[]{Manifest.permission.POST_NOTIFICATIONS},
                REQ_POST_NOTIFICATIONS
        );
    }

    private static final class BackgroundAudioContainer extends FrameLayout {
        BackgroundAudioContainer(Context context) {
            super(context);
        }

        void forceVisible() {
            super.dispatchWindowVisibilityChanged(View.VISIBLE);
        }

        void restoreHidden() {
            super.dispatchWindowVisibilityChanged(View.GONE);
        }

        @Override
        public void dispatchWindowVisibilityChanged(int visibility) {
            if (visibility != View.VISIBLE && LittoralMediaState.isPlaying()) {
                super.dispatchWindowVisibilityChanged(View.VISIBLE);
                return;
            }
            super.dispatchWindowVisibilityChanged(visibility);
        }
    }

    private final class LittoralAndroidBridge {
        @JavascriptInterface
        public boolean isNativeAndroid() {
            return true;
        }

        @JavascriptInterface
        public void updateMediaState(boolean isPlaying, String title, String subtitle) {
            runOnUiThread(() -> {
                boolean wasPlaying = LittoralMediaState.isPlaying();
                LittoralMediaState.setTitle(title);
                LittoralMediaState.setSubtitle(subtitle);
                LittoralMediaState.setPlaying(isPlaying);

                if (isPlaying) {
                    mainHandler.removeCallbacks(backgroundPauseSuspendRunnable);
                    requestNotificationPermissionIfNeeded();
                } else if (!activityVisible) {
                    mainHandler.removeCallbacks(backgroundPauseSuspendRunnable);
                    mainHandler.postDelayed(backgroundPauseSuspendRunnable, BACKGROUND_PAUSE_SUSPEND_DELAY_MS);
                }

                Intent serviceIntent = new Intent(MainActivity.this, LittoralMediaService.class);
                serviceIntent.putExtra(LittoralMediaService.EXTRA_TITLE, LittoralMediaState.getTitle());
                serviceIntent.putExtra(LittoralMediaService.EXTRA_SUBTITLE, LittoralMediaState.getSubtitle());
                serviceIntent.putExtra(LittoralMediaService.EXTRA_IS_PLAYING, isPlaying);

                try {
                    if (isPlaying && !wasPlaying) {
                        serviceIntent.setAction(LittoralMediaService.ACTION_START);
                        ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
                    } else if (isPlaying) {
                        serviceIntent.setAction(LittoralMediaService.ACTION_UPDATE);
                        startService(serviceIntent);
                    } else {
                        serviceIntent.setAction(LittoralMediaService.ACTION_PAUSE_STATE);
                        startService(serviceIntent);
                    }
                } catch (Exception ignored) {
                    if (isPlaying) {
                        try {
                            serviceIntent.setAction(LittoralMediaService.ACTION_START);
                            ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
                        } catch (Exception ignoredAgain) {
                            // Protect against background start restrictions if system blocks FGS
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void stopMediaSession() {
            runOnUiThread(() -> {
                LittoralMediaState.setPlaying(false);
                Intent serviceIntent = new Intent(MainActivity.this, LittoralMediaService.class);
                serviceIntent.setAction(LittoralMediaService.ACTION_STOP);
                try {
                    startService(serviceIntent);
                } catch (Exception ignored) {
                    stopService(new Intent(MainActivity.this, LittoralMediaService.class));
                }
            });
        }

        @JavascriptInterface
        public void setSystemBarColor(String hexColor) {
            if (hexColor == null || hexColor.isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    currentBarColor = Color.parseColor(hexColor);
                    applySystemBarAppearance();
                } catch (IllegalArgumentException ignored) {
                    // Ignore malformed color string
                }
            });
        }
    }
}
