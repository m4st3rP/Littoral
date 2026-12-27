package app.littoral.coast;

/**
 * Thread-safe bridge state shared between MainActivity (WebView) and LittoralMediaService
 * (Foreground Service + MediaSessionCompat).
 */
public final class LittoralMediaState {
    public interface ActionListener {
        void onMediaAction(String action);
    }

    private static volatile boolean playing = false;
    private static volatile String title = "Littoral";
    private static volatile String subtitle = "Coastal Soundscape";
    private static volatile ActionListener actionListener = null;

    private LittoralMediaState() {}

    public static boolean isPlaying() {
        return playing;
    }

    public static void setPlaying(boolean isPlaying) {
        playing = isPlaying;
    }

    public static String getTitle() {
        return title;
    }

    public static void setTitle(String value) {
        title = (value != null && !value.trim().isEmpty()) ? value.trim() : "Littoral";
    }

    public static String getSubtitle() {
        return subtitle;
    }

    public static void setSubtitle(String value) {
        subtitle = (value != null && !value.trim().isEmpty()) ? value.trim() : "Coastal Soundscape";
    }

    public static synchronized void setActionListener(ActionListener listener) {
        actionListener = listener;
    }

    public static synchronized void clearActionListener(ActionListener expected) {
        if (actionListener == expected) {
            actionListener = null;
        }
    }

    public static boolean hasActionListener() {
        return actionListener != null;
    }

    public static void dispatchAction(String action) {
        ActionListener listener = actionListener;
        if (listener != null && action != null) {
            listener.onMediaAction(action);
        }
    }
}
