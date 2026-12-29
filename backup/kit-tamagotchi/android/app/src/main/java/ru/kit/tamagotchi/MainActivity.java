package ru.kit.tamagotchi;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

/**
 * Показывает тамагочи (assets/web/index.html) во весь экран.
 * Страница открывается по адресу https://appassets.androidplatform.net/… — так в WebView
 * работают fetch('photos.json') и localStorage, как на обычном сайте, но без интернета.
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/assets/web/index.html";

    private WebView web;
    private volatile String lastState;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        int bg = dark ? Color.rgb(0x1d, 0x17, 0x13) : Color.rgb(0xff, 0xf7, 0xee);

        web = new WebView(this);
        web.setBackgroundColor(bg);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // localStorage — там живёт сохранение кота
        s.setTextZoom(100);                    // крупный шрифт системы не ломает вёрстку
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // никуда, кроме своей страницы, не уходим
                return !HOST.equals(r.getUrl().getHost());
            }
        });
        web.addJavascriptInterface(new Bridge(), "KitAndroid");

        if (saved != null) web.restoreState(saved);
        if (web.getUrl() == null) web.loadUrl(START);

        askNotifications();
    }

    /** Страница присылает сюда свои шкалы при каждом сохранении. */
    class Bridge {
        @JavascriptInterface
        public void state(String json) {
            lastState = json;
        }
    }

    private void askNotifications() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        if (getPreferences(MODE_PRIVATE).getBoolean("askedNotif", false)) return;
        getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotif", true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        KitNotify.cancelAll(this);   // хозяин пришёл — напоминания не нужны
    }

    @Override
    protected void onPause() {
        web.onPause();
        KitNotify.schedule(this, lastState);
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // сначала просим страницу закрыть открытую шторку; если закрывать нечего — сворачиваемся
        web.evaluateJavascript("window.kitBack?kitBack():false", v -> {
            if (!"true".equals(v)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
