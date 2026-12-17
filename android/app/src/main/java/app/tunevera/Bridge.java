package app.tunevera;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * The one place the native side talks to the page. The page runs the queue and both players;
 * the notification, lock screen, headphones and audio focus all end up here as commands.
 */
final class Bridge {
    private Bridge() {}

    static final Handler main = new Handler(Looper.getMainLooper());
    static final Uri SITE = Uri.parse(BuildConfig.SITE_URL);

    /** The page, while MainActivity is alive. Main thread only. */
    static WebView web;

    static String origin() {
        return SITE.getScheme() + "://" + SITE.getAuthority();
    }

    /** Hand a message to the page's window.__tvNative */
    static void toPage(JSONObject m) {
        final String js = "window.__tvNative&&window.__tvNative(" + m + ")";
        main.post(() -> {
            if (web != null) web.evaluateJavascript(js, null);
        });
    }

    static void command(String action) {
        command(action, -1);
    }

    /** play, pause, toggle, next, prev, stop, or seek (with a position in seconds) */
    static void command(String action, double pos) {
        try {
            JSONObject m = new JSONObject().put("t", "cmd").put("a", action);
            if (pos >= 0) m.put("pos", pos);
            toPage(m);
        } catch (JSONException ignored) {
        }
    }
}
