package app.tunevera;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Window;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Tunevera's website in a WebView, plus what a website can't do: background play and phone files */
public final class MainActivity extends Activity {
    private static final int REQ_AUDIO = 1;

    private FrameLayout root;
    private PageView web;
    private boolean pageReady, offline, listOnResume;
    private JSONObject pendingOpen;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(themeBg());
        setContentView(root);
        createPage();
        handleIntent(getIntent());
    }

    private void createPage() {
        web = new PageView(this);
        web.setBackgroundColor(themeBg());
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setUserAgentString(ws.getUserAgentString() + " TuneveraApp/" + BuildConfig.VERSION_NAME);
        // keep the page's process at full priority even when it can't be seen
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            // only Tunevera's own pages get the bridge, never the YouTube player inside them
            WebViewCompat.addWebMessageListener(web, "TuneveraApp", Collections.singleton(Bridge.origin()),
                    (view, message, origin, isMainFrame, reply) -> {
                        if (isMainFrame && message.getData() != null) onMessage(message.getData());
                    });
        }
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient());
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        Bridge.web = web;
        pageReady = false;
        web.loadUrl(BuildConfig.SITE_URL);
    }

    /** Background before the page has painted, following the phone's dark mode */
    private int themeBg() {
        int night = getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
        return getColor(night == android.content.res.Configuration.UI_MODE_NIGHT_YES ? R.color.bg_dark : R.color.bg_light);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (listOnResume) {
            // back from the app's settings page, where the permission may have been given
            listOnResume = false;
            listDevice(false);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        // the page closes its own sheets first (Now Playing, menus)
        web.evaluateJavascript("!!(window.__tvBack&&window.__tvBack())", handled -> {
            if ("true".equals(handled)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true); // keep playing, like pressing Home
        });
    }

    @Override
    protected void onDestroy() {
        Bridge.web = null;
        PlaybackService.shutdown();
        io.shutdownNow();
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    // ------------------------------------------------------------------ messages from the page

    private void onMessage(String data) {
        JSONObject m;
        try {
            m = new JSONObject(data);
        } catch (JSONException e) {
            return;
        }
        switch (m.optString("t")) {
            case "ready":
                pageReady = true;
                flushOpen();
                break;
            case "state":
                PlaybackService.update(this, m);
                break;
            case "theme":
                applyBars(m.optString("color"), m.optBoolean("dark", true));
                break;
            case "device:list":
                listDevice(true);
                break;
        }
    }

    private void applyBars(String color, boolean dark) {
        int c;
        try {
            c = Color.parseColor(color);
        } catch (IllegalArgumentException e) {
            return;
        }
        Window w = getWindow();
        w.setStatusBarColor(c);
        w.setNavigationBarColor(c);
        root.setBackgroundColor(c);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(w, w.getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
    }

    // ------------------------------------------------------------------ files on the phone

    private static String audioPermission() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    private void listDevice(boolean ask) {
        String perm = audioPermission();
        if (checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED) {
            io.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    JSONArray tracks = DeviceMedia.list(getApplicationContext());
                    out.put("t", "device:list").put("ok", true).put("tracks", tracks);
                } catch (Exception e) {
                    try {
                        out.put("t", "device:list").put("ok", false);
                    } catch (JSONException ignored) {
                    }
                }
                Bridge.toPage(out);
            });
            return;
        }
        if (!ask) {
            sendDenied();
            return;
        }
        SharedPreferences prefs = getSharedPreferences("tunevera", MODE_PRIVATE);
        if (prefs.getBoolean("askedAudio", false) && !shouldShowRequestPermissionRationale(perm)) {
            // Android won't ask again: the switch is in the app's settings now
            listOnResume = true;
            sendDenied();
            try {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
            } catch (ActivityNotFoundException ignored) {
            }
            return;
        }
        prefs.edit().putBoolean("askedAudio", true).apply();
        requestPermissions(new String[]{perm}, REQ_AUDIO);
    }

    private void sendDenied() {
        try {
            Bridge.toPage(new JSONObject().put("t", "device:list").put("ok", false).put("denied", true));
        } catch (JSONException ignored) {
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_AUDIO) listDevice(false);
    }

    /** "Open with Tunevera" from a file manager or another app */
    private void handleIntent(Intent i) {
        if (i == null || !Intent.ACTION_VIEW.equals(i.getAction()) || i.getData() == null) return;
        Uri uri = i.getData();
        String scheme = uri.getScheme();
        if (!"content".equals(scheme) && !"file".equals(scheme)) return;
        io.execute(() -> {
            try {
                JSONObject f = DeviceMedia.open(getApplicationContext(), uri);
                runOnUiThread(() -> {
                    pendingOpen = f;
                    flushOpen();
                });
            } catch (JSONException ignored) {
            }
        });
    }

    private void flushOpen() {
        if (!pageReady || pendingOpen == null) return;
        try {
            Bridge.toPage(new JSONObject().put("t", "open").put("file", pendingOpen));
        } catch (JSONException ignored) {
        }
        pendingOpen = null;
    }

    // ------------------------------------------------------------------ loading the site

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (Bridge.SITE.getHost() != null && Bridge.SITE.getHost().equals(u.getHost())) {
                return DeviceMedia.serve(getApplicationContext(), req);
            }
            return null;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            if (!req.isForMainFrame()) return false;
            Uri u = req.getUrl();
            if (Bridge.SITE.getHost() != null && Bridge.SITE.getHost().equals(u.getHost())) return false;
            // anything else (a shared link, a lyrics source) opens in the browser
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (ActivityNotFoundException ignored) {
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (offline && url != null && url.startsWith(BuildConfig.SITE_URL)) {
                offline = false;
                view.clearHistory();
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            offline = true;
            view.loadDataWithBaseURL(null, offlinePage(), "text/html", "utf-8", null);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // the page's process was stopped (rarely, under memory pressure): start it again
            PlaybackService.shutdown();
            root.removeView(view);
            view.destroy();
            createPage();
            return true;
        }
    }

    private String offlinePage() {
        return "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<body style='margin:0;height:100vh;display:grid;place-items:center;background:#0f0f10;color:#f4f4f5;"
                + "font:16px system-ui,sans-serif;text-align:center'><div style='padding:24px'>"
                + "<p style='font-size:18px;font-weight:600;margin:0 0 8px'>" + getString(R.string.offline_title) + "</p>"
                + "<p style='color:#a1a1a6;margin:0 0 20px'>" + getString(R.string.offline_body) + "</p>"
                + "<a href='" + BuildConfig.SITE_URL + "' style='display:inline-block;padding:10px 20px;border-radius:10px;"
                + "background:#e8c27a;color:#141415;text-decoration:none;font-weight:600'>" + getString(R.string.retry) + "</a>"
                + "</div></body>";
    }
}
