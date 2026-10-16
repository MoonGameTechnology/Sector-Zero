package com.moongametechnology.sectorzero;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Own hosted origin only; no JavaScript-to-native bridge, file access or TLS bypass. */
public final class MainActivity extends Activity {
    private WebView web;
    private LinearLayout failure;
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private boolean checking;

    private boolean sameOrigin(Uri uri) {
        Uri game = Uri.parse(BuildConfig.GAME_URL);
        return "https".equals(uri.getScheme()) && game.getHost().equals(uri.getHost()) &&
            (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
    }
    private void external(Uri uri) {
        if (!"https".equals(uri.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(7,18,28));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        Button menu = new Button(this); menu.setText(getString(R.string.app_name) + "  ⋮");
        menu.setOnClickListener(view -> {
            PopupMenu popup = new PopupMenu(this, menu);
            popup.getMenu().add(0,1,0,R.string.updates); popup.getMenu().add(0,2,1,R.string.reload); popup.getMenu().add(0,3,2,R.string.browser);
            popup.setOnMenuItemClickListener(item -> {
                if (item.getItemId() == 1) checkUpdate(true);
                else if (item.getItemId() == 2) web.reload();
                else external(Uri.parse(BuildConfig.GAME_URL));
                return true;
            }); popup.show();
        }); root.addView(menu, new LinearLayout.LayoutParams(-1,48*(int)getResources().getDisplayMetrics().density));
        failure = new LinearLayout(this); failure.setOrientation(LinearLayout.VERTICAL);
        TextView note = new TextView(this); note.setText(R.string.offline); note.setTextColor(Color.WHITE); note.setPadding(24,24,24,24); failure.addView(note);
        Button retry = new Button(this); retry.setText(R.string.retry); retry.setOnClickListener(v -> web.reload()); failure.addView(retry); root.addView(failure);
        failure.setVisibility(android.view.View.GONE);
        web = new WebView(this); root.addView(web,new LinearLayout.LayoutParams(-1,0,1)); setContentView(root);
        WebSettings settings = web.getSettings(); settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false); settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW); settings.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        WebView.setWebContentsDebuggingEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (sameOrigin(uri) && !"/downloads/sector-zero.apk".equals(uri.getPath())) return false;
                if (req.isForMainFrame()) external(uri);
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) { failure.setVisibility(android.view.View.GONE); }
            @Override public void onPageFinished(WebView view, String url) { CookieManager.getInstance().flush(); }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) { if (req.isForMainFrame()) failure.setVisibility(android.view.View.VISIBLE); }
        });
        web.setDownloadListener((url, ua, disposition, mime, length) -> { Uri uri = Uri.parse(url); if (sameOrigin(uri) && "/downloads/sector-zero.apk".equals(uri.getPath())) external(uri); });
        web.loadUrl(BuildConfig.GAME_URL);
    }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); checkUpdate(false); }
    @Override protected void onPause() {
        if (web != null) { web.evaluateJavascript("window.dispatchEvent(new Event('pagehide'));",null); CookieManager.getInstance().flush(); web.onPause(); }
        super.onPause();
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else new AlertDialog.Builder(this).setTitle(R.string.exit_title).setPositiveButton(R.string.exit,(dialog,which)->finish()).setNegativeButton(R.string.stay,null).show();
    }
    @Override protected void onDestroy() { network.shutdownNow(); if (web != null) web.destroy(); super.onDestroy(); }
    private void checkUpdate(boolean manual) {
        long now = System.currentTimeMillis(); long last = getPreferences(0).getLong("updateAt",0);
        if (checking || (!manual && now >= last && now-last < 15*60*1000)) return;
        checking = true; getPreferences(0).edit().putLong("updateAt",now).apply();
        network.execute(() -> {
            JSONObject remote = null;
            try {
                HttpURLConnection connection = (HttpURLConnection)new URL(BuildConfig.GAME_URL + "android/version.json").openConnection();
                connection.setInstanceFollowRedirects(false); connection.setConnectTimeout(8000); connection.setReadTimeout(8000);
                try {
                    if (connection.getResponseCode() == 200) try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[2048]; int count;
                        while ((count = input.read(buffer)) != -1) { output.write(buffer,0,count); if (output.size() > 16384) throw new Exception("size"); }
                        remote = new JSONObject(output.toString("UTF-8"));
                    }
                } finally { connection.disconnect(); }
            } catch (Exception ignored) { }
            final JSONObject result = remote;
            runOnUiThread(() -> {
                checking = false; if (isFinishing() || isDestroyed()) return;
                try {
                    if (result == null) throw new Exception("unavailable");
                    int version = result.getInt("versionCode"); Uri apk = Uri.parse(result.getString("apkUrl"));
                    if (!sameOrigin(apk) || !"/downloads/sector-zero.apk".equals(apk.getPath()) || !result.getString("sha256").matches("[a-f0-9]{64}")) throw new Exception("manifest");
                    if (version > BuildConfig.VERSION_CODE) new AlertDialog.Builder(this).setTitle(R.string.update_title)
                        .setMessage(getString(R.string.update_message,result.getString("versionName")))
                        .setPositiveButton(R.string.download,(dialog,which)->external(apk)).setNegativeButton(R.string.later,null).show();
                    else if (manual) Toast.makeText(this,R.string.current,Toast.LENGTH_LONG).show();
                } catch (Exception ignored) { if (manual) Toast.makeText(this,R.string.update_failed,Toast.LENGTH_LONG).show(); }
            });
        });
    }
}
