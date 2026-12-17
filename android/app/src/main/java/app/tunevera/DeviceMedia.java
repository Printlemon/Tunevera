package app.tunevera;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.LruCache;
import android.util.Size;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Music stored on the phone. Files are listed from Android's media library and handed to the
 * page at addresses on the site's own origin (/__device/...), which the WebView never sends
 * to the network: shouldInterceptRequest answers them from here.
 */
final class DeviceMedia {
    private DeviceMedia() {}

    static final String PREFIX = "/__device/";

    /** Files opened from another app ("Open with Tunevera"), by token */
    private static final Map<String, Uri> opened = new ConcurrentHashMap<>();
    private static final LruCache<String, byte[]> art = new LruCache<String, byte[]>(8 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, byte[] value) {
            return Math.max(1, value.length);
        }
    };
    private static final byte[] NONE = new byte[0];

    // ------------------------------------------------------------------ listing

    static JSONArray list(Context c) throws JSONException {
        JSONArray out = new JSONArray();
        String[] cols = {
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.ALBUM_ID,
                MediaStore.Audio.Media.DURATION,
        };
        String where = MediaStore.Audio.Media.IS_MUSIC + " != 0";
        try (Cursor q = c.getContentResolver().query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, cols, where, null,
                MediaStore.Audio.Media.TITLE + " COLLATE NOCASE")) {
            if (q == null) return out;
            while (q.moveToNext()) {
                out.put(new JSONObject()
                        .put("id", String.valueOf(q.getLong(0)))
                        .put("title", str(q.getString(1)))
                        .put("artist", str(q.getString(2)))
                        .put("album", str(q.getString(3)))
                        .put("albumId", String.valueOf(q.getLong(4)))
                        .put("duration", q.getLong(5)));
            }
        }
        return out;
    }

    /** A file another app asked us to play: remembered under a token the page can address */
    static JSONObject open(Context c, Uri uri) throws JSONException {
        String token = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        opened.put(token, uri);
        String title = null, artist = null, album = null;
        long duration = 0;
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(c, uri);
            title = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            artist = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            album = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String d = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (d != null) duration = Long.parseLong(d);
        } catch (Exception ignored) {
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
            }
        }
        if (title == null || title.isEmpty()) title = displayName(c, uri);
        return new JSONObject()
                .put("id", "f" + token)
                .put("title", str(title))
                .put("artist", str(artist))
                .put("album", str(album))
                .put("duration", duration)
                .put("src", PREFIX + "file/" + token)
                .put("art", PREFIX + "file-art/" + token);
    }

    private static String displayName(Context c, Uri uri) {
        try (Cursor q = c.getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (q != null && q.moveToFirst()) {
                String n = q.getString(0);
                if (n != null) return n.replaceFirst("\\.[A-Za-z0-9]{2,5}$", "");
            }
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "Audio file";
    }

    private static String str(String s) {
        return s == null ? "" : s;
    }

    // ------------------------------------------------------------------ serving

    /** Answers a /__device/ request, or returns null when the path isn't ours */
    static WebResourceResponse serve(Context c, WebResourceRequest req) {
        String path = req.getUrl().getPath();
        if (path == null || !path.startsWith(PREFIX)) return null;
        String[] parts = path.substring(PREFIX.length()).split("/");
        if (parts.length != 2) return status(404, "Not Found");
        try {
            switch (parts[0]) {
                case "audio":
                    return audio(c, req, ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, Long.parseLong(parts[1])));
                case "file": {
                    Uri u = opened.get(parts[1]);
                    return u == null ? status(404, "Not Found") : audio(c, req, u);
                }
                case "art":
                    return image(albumArt(c, Long.parseLong(parts[1])));
                case "file-art": {
                    Uri u = opened.get(parts[1]);
                    return image(u == null ? null : embeddedArt(c, "file:" + parts[1], u));
                }
                default:
                    return status(404, "Not Found");
            }
        } catch (SecurityException e) {
            return status(403, "Forbidden");
        } catch (Exception e) {
            return status(404, "Not Found");
        }
    }

    private static WebResourceResponse audio(Context c, WebResourceRequest req, Uri uri) throws IOException {
        ContentResolver cr = c.getContentResolver();
        AssetFileDescriptor fd = cr.openAssetFileDescriptor(uri, "r");
        if (fd == null) return status(404, "Not Found");
        long total = fd.getLength();
        if (total < 0) total = size(cr, uri);
        String mime = cr.getType(uri);
        if (mime == null || !(mime.startsWith("audio/") || mime.equals("application/ogg"))) mime = "audio/mpeg";

        Map<String, String> h = new HashMap<>();
        h.put("Accept-Ranges", "bytes");
        h.put("Cache-Control", "no-store");
        InputStream in = fd.createInputStream();

        String range = header(req, "Range");
        long start = 0, end = total - 1;
        boolean partial = false;
        if (range != null && total > 0 && range.startsWith("bytes=")) {
            String spec = range.substring(6).split(",")[0].trim();
            int dash = spec.indexOf('-');
            try {
                if (dash == 0) {
                    start = Math.max(0, total - Long.parseLong(spec.substring(1)));
                } else {
                    start = Long.parseLong(spec.substring(0, dash));
                    String e = spec.substring(dash + 1);
                    if (!e.isEmpty()) end = Math.min(total - 1, Long.parseLong(e));
                }
                partial = true;
            } catch (NumberFormatException ignored) {
                start = 0;
                end = total - 1;
            }
            if (start >= total || start > end) {
                in.close();
                fd.close();
                h.put("Content-Range", "bytes */" + total);
                return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(NONE));
            }
        }
        if (start > 0) skipFully(in, start);
        if (partial) {
            long len = end - start + 1;
            h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            h.put("Content-Length", String.valueOf(len));
            return new WebResourceResponse(mime, null, 206, "Partial Content", h, new Limited(in, len, fd));
        }
        if (total >= 0) h.put("Content-Length", String.valueOf(total));
        return new WebResourceResponse(mime, null, 200, "OK", h, new Limited(in, total >= 0 ? total : Long.MAX_VALUE, fd));
    }

    private static long size(ContentResolver cr, Uri uri) {
        try (Cursor q = cr.query(uri, new String[]{OpenableColumns.SIZE}, null, null, null)) {
            if (q != null && q.moveToFirst() && !q.isNull(0)) return q.getLong(0);
        } catch (Exception ignored) {
        }
        return -1;
    }

    private static String header(WebResourceRequest req, String name) {
        for (Map.Entry<String, String> e : req.getRequestHeaders().entrySet()) {
            if (e.getKey().equalsIgnoreCase(name)) return e.getValue();
        }
        return null;
    }

    private static void skipFully(InputStream in, long n) throws IOException {
        while (n > 0) {
            long s = in.skip(n);
            if (s <= 0) {
                if (in.read() < 0) return;
                s = 1;
            }
            n -= s;
        }
    }

    // ------------------------------------------------------------------ artwork

    /** JPEG bytes of an album's cover, or null */
    static byte[] albumArt(Context c, long albumId) {
        String key = "album:" + albumId;
        byte[] hit = art.get(key);
        if (hit != null) return hit.length == 0 ? null : hit;
        byte[] out = null;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                Uri u = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId);
                out = jpeg(c.getContentResolver().loadThumbnail(u, new Size(512, 512), null));
            } else {
                try (Cursor q = c.getContentResolver().query(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI,
                        new String[]{MediaStore.Audio.Albums.ALBUM_ART}, MediaStore.Audio.Albums._ID + "=?",
                        new String[]{String.valueOf(albumId)}, null)) {
                    if (q != null && q.moveToFirst() && q.getString(0) != null) {
                        out = jpeg(scaled(BitmapFactory.decodeFile(q.getString(0))));
                    }
                }
            }
        } catch (Exception ignored) {
        }
        art.put(key, out == null ? NONE : out);
        return out;
    }

    private static byte[] embeddedArt(Context c, String key, Uri uri) {
        byte[] hit = art.get(key);
        if (hit != null) return hit.length == 0 ? null : hit;
        byte[] out = null;
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(c, uri);
            byte[] pic = r.getEmbeddedPicture();
            if (pic != null) out = jpeg(scaled(BitmapFactory.decodeByteArray(pic, 0, pic.length)));
        } catch (Exception ignored) {
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
            }
        }
        art.put(key, out == null ? NONE : out);
        return out;
    }

    /** Artwork for the notification, from a /__device/ address */
    static Bitmap bitmapFor(Context c, String path) {
        try {
            String[] parts = path.substring(PREFIX.length()).split("/");
            byte[] b = null;
            if (parts[0].equals("art")) b = albumArt(c, Long.parseLong(parts[1]));
            else if (parts[0].equals("file-art")) {
                Uri u = opened.get(parts[1]);
                if (u != null) b = embeddedArt(c, "file:" + parts[1], u);
            }
            return b == null ? null : BitmapFactory.decodeByteArray(b, 0, b.length);
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap scaled(Bitmap b) {
        if (b == null) return null;
        int max = Math.max(b.getWidth(), b.getHeight());
        if (max <= 512) return b;
        float k = 512f / max;
        return Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * k), Math.round(b.getHeight() * k), true);
    }

    private static byte[] jpeg(Bitmap b) {
        if (b == null) return null;
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 88, o);
        return o.toByteArray();
    }

    private static WebResourceResponse image(byte[] b) {
        if (b == null) return status(404, "Not Found");
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "max-age=86400");
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new ByteArrayInputStream(b));
    }

    private static WebResourceResponse status(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, new HashMap<>(), new ByteArrayInputStream(NONE));
    }

    /** Reads at most `left` bytes, and closes the file descriptor with the stream */
    private static final class Limited extends FilterInputStream {
        private long left;
        private final AssetFileDescriptor fd;

        Limited(InputStream in, long left, AssetFileDescriptor fd) {
            super(in);
            this.left = left;
            this.fd = fd;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] buf, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(buf, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), left);
        }

        @Override
        public void close() throws IOException {
            try {
                super.close();
            } finally {
                fd.close();
            }
        }
    }
}
