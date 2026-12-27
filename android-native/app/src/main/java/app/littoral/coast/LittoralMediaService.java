package app.littoral.coast;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

/**
 * Android Foreground Service (mediaPlayback) providing:
 * - System notification shade & lock-screen media controls via MediaSessionCompat + MediaStyle
 * - Uninterrupted background Web Audio playback while switched away or screen-locked
 * - Partial CPU wake lock, AudioFocus management, and headphone-unplug (ACTION_AUDIO_BECOMING_NOISY) handling
 */
public class LittoralMediaService extends Service {
    public static final String CHANNEL_ID = "littoral_media_playback";
    public static final int NOTIFICATION_ID = 1042;

    public static final String ACTION_START = "app.littoral.coast.action.START";
    public static final String ACTION_PREPARE_PLAY = "app.littoral.coast.action.PREPARE_PLAY";
    public static final String ACTION_UPDATE = "app.littoral.coast.action.UPDATE";
    public static final String ACTION_PAUSE_STATE = "app.littoral.coast.action.PAUSE_STATE";
    public static final String ACTION_STOP = "app.littoral.coast.action.STOP";

    private static final long PREPARE_PLAY_TIMEOUT_MS = 3000L;

    public static final String ACTION_CTRL_PLAY_PAUSE = "app.littoral.coast.ctrl.PLAY_PAUSE";
    public static final String ACTION_CTRL_NEXT = "app.littoral.coast.ctrl.NEXT";
    public static final String ACTION_CTRL_PREV = "app.littoral.coast.ctrl.PREV";
    public static final String ACTION_CTRL_DISMISS = "app.littoral.coast.ctrl.DISMISS";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_IS_PLAYING = "is_playing";

    private MediaSessionCompat mediaSession;
    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private Bitmap artworkBitmap;
    private boolean isForeground = false;
    private boolean noisyReceiverRegistered = false;
    private boolean pausedByTransientFocus = false;
    private boolean duckedByTransientFocus = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable pendingPlayTimeoutRunnable = () -> {
        if (!LittoralMediaState.isPlaying()) {
            releaseWakeLock();
            if (isForeground) {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
                isForeground = false;
            }
            syncMediaSession(false);
            postNotificationSafe(buildNotification(false));
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            pausedByTransientFocus = false;
            if (duckedByTransientFocus) {
                duckedByTransientFocus = false;
                LittoralMediaState.dispatchAction("unduck");
            }
            LittoralMediaState.dispatchAction("pause");
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (LittoralMediaState.isPlaying()) {
                pausedByTransientFocus = true;
                LittoralMediaState.dispatchAction("pause");
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (LittoralMediaState.isPlaying()) {
                duckedByTransientFocus = true;
                LittoralMediaState.dispatchAction("duck");
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            if (duckedByTransientFocus) {
                duckedByTransientFocus = false;
                LittoralMediaState.dispatchAction("unduck");
            }
            if (pausedByTransientFocus) {
                pausedByTransientFocus = false;
                LittoralMediaState.dispatchAction("play");
            }
        }
    };

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                if (LittoralMediaState.isPlaying()) {
                    LittoralMediaState.dispatchAction("pause");
                }
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        artworkBitmap = loadLauncherArtwork();

        mediaSession = new MediaSessionCompat(this, "LittoralMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                LittoralMediaState.dispatchAction("play");
            }

            @Override
            public void onPause() {
                LittoralMediaState.dispatchAction("pause");
            }

            @Override
            public void onSkipToNext() {
                LittoralMediaState.dispatchAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                LittoralMediaState.dispatchAction("previous");
            }

            @Override
            public void onStop() {
                LittoralMediaState.dispatchAction("pause");
                stopServiceCleanly();
            }
        });
        mediaSession.setActive(true);

        IntentFilter noisyFilter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        ContextCompat.registerReceiver(this, noisyReceiver, noisyFilter, ContextCompat.RECEIVER_NOT_EXPORTED);
        noisyReceiverRegistered = true;
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        switch (action) {
            case ACTION_STOP:
                stopServiceCleanly();
                return START_NOT_STICKY;

            case ACTION_PREPARE_PLAY: {
                // Satisfies Android 12-16 foreground-service start exemption while waiting for JS
                // to confirm AudioContext.resume() via updateMediaState(true, ...).
                mainHandler.removeCallbacks(pendingPlayTimeoutRunnable);
                if (!LittoralMediaState.isPlaying()) {
                    syncMediaSession(false);
                    promoteToForeground(buildNotification(false));
                    mainHandler.postDelayed(pendingPlayTimeoutRunnable, PREPARE_PLAY_TIMEOUT_MS);
                }
                return START_NOT_STICKY;
            }

            case ACTION_START:
            case ACTION_UPDATE:
            case ACTION_PAUSE_STATE: {
                mainHandler.removeCallbacks(pendingPlayTimeoutRunnable);
                if (intent.hasExtra(EXTRA_TITLE)) {
                    LittoralMediaState.setTitle(intent.getStringExtra(EXTRA_TITLE));
                }
                if (intent.hasExtra(EXTRA_SUBTITLE)) {
                    LittoralMediaState.setSubtitle(intent.getStringExtra(EXTRA_SUBTITLE));
                }
                boolean playing = intent.getBooleanExtra(EXTRA_IS_PLAYING, LittoralMediaState.isPlaying());
                if (ACTION_PAUSE_STATE.equals(action)) {
                    playing = false;
                }
                LittoralMediaState.setPlaying(playing);
                syncMediaSession(playing);

                if (playing) {
                    pausedByTransientFocus = false;
                    promoteToForeground(buildNotification(true));
                    int focusResult = requestAudioFocus();
                    if (focusResult == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                        acquireWakeLock();
                    } else {
                        pausedByTransientFocus = (focusResult == AudioManager.AUDIOFOCUS_REQUEST_DELAYED);
                        releaseWakeLock();
                        LittoralMediaState.setPlaying(false);
                        syncMediaSession(false);
                        if (isForeground) {
                            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
                            isForeground = false;
                        }
                        postNotificationSafe(buildNotification(false));
                        LittoralMediaState.dispatchAction("pause");
                    }
                } else {
                    releaseWakeLock();
                    if (duckedByTransientFocus) {
                        duckedByTransientFocus = false;
                        LittoralMediaState.dispatchAction("unduck");
                    }
                    if (!pausedByTransientFocus) {
                        abandonAudioFocus();
                    }
                    if (isForeground) {
                        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
                        isForeground = false;
                    }
                    postNotificationSafe(buildNotification(false));
                }
                return START_NOT_STICKY;
            }

            default:
                return START_NOT_STICKY;
        }
    }

    private void syncMediaSession(boolean isPlaying) {
        if (mediaSession == null) return;

        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, LittoralMediaState.getTitle())
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, "Littoral")
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, LittoralMediaState.getSubtitle());

        if (artworkBitmap != null) {
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artworkBitmap);
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, artworkBitmap);
        }
        mediaSession.setMetadata(meta.build());

        long allowedActions = PlaybackStateCompat.ACTION_PLAY
                | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_STOP;

        int state = isPlaying
                ? PlaybackStateCompat.STATE_PLAYING
                : PlaybackStateCompat.STATE_PAUSED;

        PlaybackStateCompat playbackState = new PlaybackStateCompat.Builder()
                .setActions(allowedActions)
                .setState(state, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, isPlaying ? 1.0f : 0.0f)
                .build();

        mediaSession.setPlaybackState(playbackState);
        mediaSession.setActive(true);
    }

    private Notification buildNotification(boolean isPlaying) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevIntent = createControlPendingIntent(ACTION_CTRL_PREV, 1);
        PendingIntent playPauseIntent = createControlPendingIntent(ACTION_CTRL_PLAY_PAUSE, 2);
        PendingIntent nextIntent = createControlPendingIntent(ACTION_CTRL_NEXT, 3);
        PendingIntent dismissIntent = createControlPendingIntent(ACTION_CTRL_DISMISS, 4);

        int playPauseIcon = isPlaying
                ? android.R.drawable.ic_media_pause
                : android.R.drawable.ic_media_play;
        String playPauseLabel = isPlaying ? "Pause" : "Play";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_littoral)
                .setContentTitle(LittoralMediaState.getTitle())
                .setContentText(LittoralMediaState.getSubtitle())
                .setSubText("Littoral")
                .setContentIntent(contentIntent)
                .setDeleteIntent(dismissIntent)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setOngoing(isPlaying)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .addAction(android.R.drawable.ic_media_previous, "Previous preset", prevIntent)
                .addAction(playPauseIcon, playPauseLabel, playPauseIntent)
                .addAction(android.R.drawable.ic_media_next, "Next preset", nextIntent)
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        if (artworkBitmap != null) {
            builder.setLargeIcon(artworkBitmap);
        }

        return builder.build();
    }

    private PendingIntent createControlPendingIntent(String action, int requestCode) {
        Intent intent = new Intent(this, LittoralMediaControlReceiver.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
                this,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void promoteToForeground(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(
                        this,
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            isForeground = true;
        } catch (Exception e) {
            postNotificationSafe(notification);
        }
    }

    private void postNotificationSafe(Notification notification) {
        try {
            NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, notification);
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS permission not granted
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Soundscape Playback Controls",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Lock-screen and notification media controls for Littoral coastal soundscapes");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);

            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private int requestAudioFocus() {
        if (audioManager == null) return AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .setAcceptsDelayedFocusGain(true)
                        .setWillPauseWhenDucked(false)
                        .build();
            }
            return audioManager.requestAudioFocus(audioFocusRequest);
        }
        //noinspection deprecation
        return audioManager.requestAudioFocus(
                focusChangeListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
        );
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } else {
            //noinspection deprecation
            audioManager.abandonAudioFocus(focusChangeListener);
        }
    }

    private void acquireWakeLock() {
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Littoral:BackgroundAudio");
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) {
            // 12-hour upper safety timeout; released immediately on pause/stop
            wakeLock.acquire(12L * 60L * 60L * 1000L);
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (RuntimeException ignored) {
                // Already released
            }
        }
    }

    @Nullable
    private Bitmap loadLauncherArtwork() {
        try {
            Drawable drawable = ContextCompat.getDrawable(this, R.mipmap.ic_launcher);
            if (drawable == null) return null;
            int size = 256;
            Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, size, size);
            drawable.draw(canvas);
            return bitmap;
        } catch (Exception e) {
            return null;
        }
    }

    private void stopServiceCleanly() {
        mainHandler.removeCallbacks(pendingPlayTimeoutRunnable);
        LittoralMediaState.setPlaying(false);
        releaseWakeLock();
        abandonAudioFocus();
        if (isForeground) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            isForeground = false;
        }
        NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopServiceCleanly();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(pendingPlayTimeoutRunnable);
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(noisyReceiver);
            } catch (IllegalArgumentException ignored) {
                // Already unregistered
            }
            noisyReceiverRegistered = false;
        }
        releaseWakeLock();
        abandonAudioFocus();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (isForeground) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            isForeground = false;
        }
        NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
