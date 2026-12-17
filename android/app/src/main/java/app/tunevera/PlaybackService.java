package app.tunevera;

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
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Keeps Tunevera alive and audible while it's in the background: a foreground service with the
 * media notification, the lock-screen and headphone controls (a MediaSession), audio focus
 * (calls and other apps pause it), and wake/Wi-Fi locks so the phone doesn't sleep mid-song.
 * The page stays in charge of what plays; this only mirrors its state and passes commands back.
 */
public final class PlaybackService extends Service {
    private static final String CHANNEL = "playback";
    private static final int NOTIFICATION = 1;
    private static final String EXTRA_STATE = "state";
    private static final String ACT_PREFIX = "app.tunevera.";
    /** How long a paused player keeps its place in the foreground before it can be swiped away */
    private static final long PAUSED_GRACE_MS = 10 * 60 * 1000;

    static PlaybackService instance;

    private MediaSessionCompat session;
    private NotificationManager nm;
    private AudioManager audio;
    private AudioFocusRequest focusRequest;
    private boolean hasFocus, resumeOnFocus;
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;
    private boolean noisyRegistered, foreground;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private JSONObject state = new JSONObject();
    private String artUrl;
    private Bitmap artBitmap;
    private Bitmap fallbackArt;

    private final Runnable demote = () -> {
        if (!state.optBoolean("playing")) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
            foreground = false;
            nm.notify(NOTIFICATION, build());
        }
    };

    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            // headphones unplugged or Bluetooth disconnected
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) Bridge.command("pause");
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusListener = change -> {
        switch (change) {
            case AudioManager.AUDIOFOCUS_LOSS:
                hasFocus = false;
                resumeOnFocus = false;
                Bridge.command("pause");
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                // a call or a voice assistant: pause, and carry on afterwards
                if (state.optBoolean("playing")) {
                    resumeOnFocus = true;
                    Bridge.command("pause");
                }
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                hasFocus = true;
                if (resumeOnFocus) Bridge.command("play");
                resumeOnFocus = false;
                break;
        }
    };

    // ------------------------------------------------------------------ entry points

    /** Called with each state message from the page (main thread) */
    static void update(Context c, JSONObject s) {
        if (instance != null) {
            instance.apply(s);
        } else if (s.optBoolean("active") && s.optBoolean("playing")) {
            Intent i = new Intent(c, PlaybackService.class).putExtra(EXTRA_STATE, s.toString());
            ContextCompat.startForegroundService(c, i);
        }
    }

    static void shutdown() {
        if (instance != null) instance.stopEverything();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.channel_playback), NotificationManager.IMPORTANCE_LOW));

        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Tunevera:playback");
        wake.setReferenceCounted(false);
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (wm != null) {
            //noinspection deprecation
            wifi = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Tunevera:stream");
            wifi.setReferenceCounted(false);
        }

        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build())
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener(focusListener, Bridge.main)
                .build();

        session = new MediaSessionCompat(this, "Tunevera");
        session.setSessionActivity(openApp());
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                Bridge.command("play");
            }

            @Override
            public void onPause() {
                Bridge.command("pause");
            }

            @Override
            public void onSkipToNext() {
                Bridge.command("next");
            }

            @Override
            public void onSkipToPrevious() {
                Bridge.command("prev");
            }

            @Override
            public void onSeekTo(long ms) {
                Bridge.command("seek", ms / 1000.0);
            }

            @Override
            public void onStop() {
                Bridge.command("pause");
            }
        });
        session.setActive(true);
        fallbackArt = drawFallbackArt();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (intent != null && intent.hasExtra(EXTRA_STATE)) {
            try {
                apply(new JSONObject(intent.getStringExtra(EXTRA_STATE)));
            } catch (JSONException ignored) {
            }
        } else if (action != null && action.startsWith(ACT_PREFIX)) {
            String a = action.substring(ACT_PREFIX.length());
            if (a.equals("dismiss")) {
                // the paused notification was swiped away
                Bridge.command("pause");
                stopEverything();
            } else {
                Bridge.command(a);
            }
        }
        // the page has to be running for anything to play, so don't come back on our own
        if (!foreground && !state.optBoolean("active")) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // swiped out of recent apps: the page is gone, so is the music
        stopEverything();
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        abandonFocus();
        Bridge.main.removeCallbacks(demote);
        session.setActive(false);
        session.release();
        io.shutdownNow();
        instance = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ------------------------------------------------------------------ state

    private void apply(JSONObject s) {
        state = s;
        if (!s.optBoolean("active")) {
            stopEverything();
            return;
        }
        boolean playing = s.optBoolean("playing");
        String url = s.optString("art", "");
        if (!url.equals(artUrl)) {
            artUrl = url;
            artBitmap = null;
            loadArt(url);
        }
        publish();

        if (playing) {
            Bridge.main.removeCallbacks(demote);
            acquireLocks();
            requestFocus();
            goForeground();
        } else {
            releaseLocks();
            if (foreground) {
                nm.notify(NOTIFICATION, build());
                Bridge.main.removeCallbacks(demote);
                Bridge.main.postDelayed(demote, PAUSED_GRACE_MS);
            } else {
                nm.notify(NOTIFICATION, build());
            }
        }
    }

    private void publish() {
        JSONObject s = state;
        long dur = Math.round(s.optDouble("dur", 0) * 1000);
        MediaMetadataCompat.Builder m = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, s.optString("title"))
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, s.optString("artist"))
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, s.optString("album"))
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, dur > 0 ? dur : -1);
        Bitmap art = artBitmap != null ? artBitmap : fallbackArt;
        if (art != null) m.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art);
        session.setMetadata(m.build());

        boolean playing = s.optBoolean("playing");
        long actions = PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT | PlaybackStateCompat.ACTION_SEEK_TO
                | PlaybackStateCompat.ACTION_STOP;
        session.setPlaybackState(new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                        Math.round(s.optDouble("pos", 0) * 1000), playing ? 1f : 0f, SystemClock.elapsedRealtime())
                .build());
    }

    private Notification build() {
        boolean playing = state.optBoolean("playing");
        Bitmap art = artBitmap != null ? artBitmap : fallbackArt;
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(state.optString("title"))
                .setContentText(state.optString("artist"))
                .setSubText(state.optString("album"))
                .setLargeIcon(art)
                .setContentIntent(openApp())
                .setDeleteIntent(action("dismiss"))
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setOngoing(playing)
                .addAction(R.drawable.ic_prev, getString(R.string.previous), action("prev"))
                .addAction(playing ? R.drawable.ic_pause : R.drawable.ic_play,
                        getString(playing ? R.string.pause : R.string.play), action(playing ? "pause" : "play"))
                .addAction(R.drawable.ic_next, getString(R.string.next), action("next"))
                .setStyle(new MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                .build();
    }

    private void goForeground() {
        Notification n = build();
        try {
            ServiceCompat.startForeground(this, NOTIFICATION, n,
                    Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
            foreground = true;
        } catch (RuntimeException e) {
            // Android can refuse a foreground start from the background; keep the notification anyway
            nm.notify(NOTIFICATION, n);
        }
    }

    private void stopEverything() {
        Bridge.main.removeCallbacks(demote);
        releaseLocks();
        abandonFocus();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        foreground = false;
        nm.cancel(NOTIFICATION);
        stopSelf();
    }

    private PendingIntent openApp() {
        Intent i = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent action(String a) {
        Intent i = new Intent(this, PlaybackService.class).setAction(ACT_PREFIX + a);
        return PendingIntent.getService(this, a.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // ------------------------------------------------------------------ locks, focus

    private void acquireLocks() {
        if (!wake.isHeld()) wake.acquire(6 * 60 * 60 * 1000L);
        if (wifi != null && !wifi.isHeld()) wifi.acquire();
        if (!noisyRegistered) {
            ContextCompat.registerReceiver(this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
            noisyRegistered = true;
        }
    }

    private void releaseLocks() {
        if (wake != null && wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        if (noisyRegistered) {
            unregisterReceiver(noisy);
            noisyRegistered = false;
        }
    }

    private void requestFocus() {
        if (hasFocus) return;
        hasFocus = audio.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonFocus() {
        if (audio != null && focusRequest != null) audio.abandonAudioFocusRequest(focusRequest);
        hasFocus = false;
        resumeOnFocus = false;
    }

    // ------------------------------------------------------------------ artwork

    /** The Tunevera mark on the app's dark background, for songs without a cover */
    private Bitmap drawFallbackArt() {
        Bitmap b = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(ContextCompat.getColor(this, R.color.bg_dark));
        Drawable d = ContextCompat.getDrawable(this, R.drawable.ic_launcher_foreground);
        if (d != null) {
            d.setBounds(0, 0, 256, 256);
            d.draw(c);
        }
        return b;
    }

    private void loadArt(String url) {
        if (url.isEmpty()) return;
        io.execute(() -> {
            Bitmap b = null;
            try {
                Uri u = Uri.parse(url);
                String path = u.getPath();
                if (path != null && path.startsWith(DeviceMedia.PREFIX)) {
                    b = DeviceMedia.bitmapFor(this, path);
                } else if ("https".equals(u.getScheme())) {
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    try (InputStream in = c.getInputStream()) {
                        b = BitmapFactory.decodeStream(in);
                    } finally {
                        c.disconnect();
                    }
                }
            } catch (Exception ignored) {
            }
            final Bitmap result = b;
            Bridge.main.post(() -> {
                if (result == null || !url.equals(artUrl) || instance != this) return;
                artBitmap = result;
                publish();
                if (state.optBoolean("active")) nm.notify(NOTIFICATION, build());
            });
        });
    }
}
