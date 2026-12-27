package app.littoral.coast;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/**
 * Non-exported BroadcastReceiver for notification shade media action buttons.
 * Uses PendingIntent.getBroadcast() instead of PendingIntent.getService() so tapping
 * Play/Pause/Next/Prev/Dismiss while paused in the background complies with Android 8-16
 * background service and foreground-service start restrictions.
 */
public class LittoralMediaControlReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) {
            return;
        }

        String action = intent.getAction();
        switch (action) {
            case LittoralMediaService.ACTION_CTRL_PLAY_PAUSE:
                if (LittoralMediaState.isPlaying()) {
                    LittoralMediaState.dispatchAction("pause");
                } else if (!LittoralMediaState.hasActionListener()) {
                    Intent launchIntent = new Intent(context, MainActivity.class);
                    launchIntent.setFlags(
                            Intent.FLAG_ACTIVITY_NEW_TASK
                                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    );
                    try {
                        context.startActivity(launchIntent);
                    } catch (Exception ignored) {
                        // Ignore if activity launch is blocked
                    }
                } else {
                    // Notification PendingIntent broadcast is exempted to start a FGS on Android 12-16.
                    // Use ACTION_PREPARE_PLAY so Playing state & WakeLock wait for JS confirmation.
                    Intent prepareIntent = new Intent(context, LittoralMediaService.class);
                    prepareIntent.setAction(LittoralMediaService.ACTION_PREPARE_PLAY);
                    try {
                        ContextCompat.startForegroundService(context, prepareIntent);
                    } catch (Exception ignored) {
                        // Fall through to JS dispatch
                    }
                    LittoralMediaState.dispatchAction("play");
                }
                break;

            case LittoralMediaService.ACTION_CTRL_NEXT:
                LittoralMediaState.dispatchAction("next");
                break;

            case LittoralMediaService.ACTION_CTRL_PREV:
                LittoralMediaState.dispatchAction("previous");
                break;

            case LittoralMediaService.ACTION_CTRL_DISMISS:
                if (!LittoralMediaState.isPlaying()) {
                    context.stopService(new Intent(context, LittoralMediaService.class));
                }
                break;

            default:
                break;
        }
    }
}
