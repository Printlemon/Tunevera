package app.tunevera;

import android.content.Context;
import android.view.View;
import android.webkit.WebView;

/**
 * The page's WebView. When the app goes to the background or the screen turns off, Android
 * tells the WebView its window is hidden, and the page then treats itself as hidden and its
 * player stops. Telling it the window is still showing keeps the music going.
 */
final class PageView extends WebView {
    PageView(Context context) {
        super(context);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(View.VISIBLE);
    }
}
