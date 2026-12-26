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
                } else {
                    // Notification PendingIntent broadcast is explicitly exempted to start a FGS on Android 12-16
                    Intent startIntent = new Intent(context, LittoralMediaService.class);
                    startIntent.setAction(LittoralMediaService.ACTION_START);
                    startIntent.putExtra(LittoralMediaService.EXTRA_TITLE, LittoralMediaState.getTitle());
                    startIntent.putExtra(LittoralMediaService.EXTRA_SUBTITLE, LittoralMediaState.getSubtitle());
                    startIntent.putExtra(LittoralMediaService.EXTRA_IS_PLAYING, true);
                    try {
                        ContextCompat.startForegroundService(context, startIntent);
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
