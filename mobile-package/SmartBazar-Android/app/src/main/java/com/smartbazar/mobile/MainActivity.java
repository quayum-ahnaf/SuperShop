package com.smartbazar.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintManager;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    private static final String DEFAULT_SERVER = "https://super-shop-dxpr.vercel.app";
    private static final int CAMERA = 11, PICK_IMAGE = 12, SAVE_CSV = 13;
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LinearLayout root;
    private WebView web;
    private TextView status;
    private String server = "";
    private int screen = 0;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;
    private byte[] pendingExport;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        server = getPreferences(MODE_PRIVATE).getString("server", DEFAULT_SERVER);
        if (server.isEmpty()) showConnection();
        else {
            try { server = UrlPolicy.normalize(server); openStore(); }
            catch (IllegalArgumentException e) { showConnection(); }
        }
    }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private TextView text(String value, int size) {
        TextView view = new TextView(this); view.setText(value); view.setTextSize(size);
        view.setTextColor(Color.rgb(24, 60, 43)); view.setPadding(0, dp(8), 0, dp(8)); return view;
    }
    private Button button(String label) { Button b = new Button(this); b.setText(label); b.setAllCaps(false); return b; }
    private void newScreen() {
        screen++;
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        if (cameraRequest != null) { cameraRequest.deny(); cameraRequest = null; }
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(246, 247, 239));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(root);
    }
    private void showConnection() {
        newScreen();
        LinearLayout form = new LinearLayout(this); form.setOrientation(LinearLayout.VERTICAL); form.setPadding(dp(24), dp(24), dp(24), dp(24));
        form.addView(text("SmartBazar", 30)); form.addView(text("Connect to your store", 21));
        form.addView(text("Enter the same Vercel website address used by your desktop.\nওয়েবসাইটের ঠিকানা দিন—সব ডিভাইসে একই তথ্য থাকবে।", 16));
        EditText input = new EditText(this); input.setSingleLine(true); input.setHint("https://your-shop.vercel.app");
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI); input.setText(server);
        form.addView(input); Button connect = button("Connect / সংযোগ করুন"); form.addView(connect);
        status = text("Use your website URL, not a Supabase password or database connection string.", 14); form.addView(status);
        root.addView(form);
        connect.setOnClickListener(v -> {
            final String url;
            try { url = UrlPolicy.normalize(input.getText().toString()); }
            catch (IllegalArgumentException e) { status.setText(e.getMessage()); return; }
            connect.setEnabled(false); status.setText("Checking your server…"); final int generation = screen;
            network.execute(() -> {
                String error = null;
                try { verify(url); } catch (Exception e) { error = "Cannot connect. Check your website address, Internet connection and deployment. " + e.getMessage(); }
                final String message = error;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed() || generation != screen) return;
                    connect.setEnabled(true);
                    if (message != null) { status.setText(message); return; }
                    server = url; getPreferences(MODE_PRIVATE).edit().putString("server", server).apply(); openStore();
                });
            });
        });
    }
    private void verify(String url) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(url + "/health").openConnection();
        connection.setConnectTimeout(12000); connection.setReadTimeout(12000); connection.setInstanceFollowRedirects(false);
        try {
            if (connection.getResponseCode() != 200) throw new IllegalArgumentException("Health check failed.");
            try (InputStream stream = connection.getInputStream()) {
                byte[] bytes = readLimited(stream, 8192);
                JSONObject health = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                if (!"smartbazar".equals(health.optString("service")) || health.optInt("apiVersion") != 1)
                    throw new IllegalArgumentException("This is not a compatible SmartBazar server.");
            }
        } finally { connection.disconnect(); }
    }
    private static byte[] readLimited(InputStream input, int limit) throws Exception {
        java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream(); byte[] part = new byte[4096]; int count;
        while ((count = input.read(part)) != -1) { if (buffer.size() + count > limit) throw new IllegalArgumentException("File too large."); buffer.write(part, 0, count); }
        return buffer.toByteArray();
    }
    @SuppressLint("SetJavaScriptEnabled")
    private void openStore() {
        newScreen();
        LinearLayout bar = new LinearLayout(this); bar.setPadding(dp(10), 0, dp(6), 0);
        TextView title = text("SmartBazar", 18); bar.addView(title, new LinearLayout.LayoutParams(0, dp(52), 1));
        Button reload = button("↻"); reload.setContentDescription("Reload store"); bar.addView(reload);
        Button menu = button("⋮"); menu.setContentDescription("App menu"); bar.addView(menu); root.addView(bar);
        status = text("", 13); status.setVisibility(View.GONE); root.addView(status);
        web = new WebView(this); root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        WebSettings settings = web.getSettings(); settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(true); settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true); settings.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        reload.setOnClickListener(v -> web.loadUrl(server));
        menu.setOnClickListener(v -> {
            PopupMenu popup = new PopupMenu(this, menu);
            popup.getMenu().add("Change server"); popup.getMenu().add("Print / Save PDF"); popup.getMenu().add("Open in browser");
            popup.setOnMenuItemClickListener(item -> {
                switch (item.getTitle().toString()) {
                    case "Change server": showConnection(); break;
                    case "Print / Save PDF": printPage(); break;
                    default: external(server);
                } return true;
            }); popup.show();
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "SmartBazarMobile", Collections.singleton(server), (view, message, origin, mainFrame, reply) -> {
                if (!mainFrame || !UrlPolicy.sameOrigin(server, origin.toString())) return;
                try {
                    String payload = message.getData(); if (payload == null || payload.length() > 6000000) return;
                    JSONObject request = new JSONObject(payload);
                    if ("print".equals(request.optString("type"))) printPage();
                    else if ("csv".equals(request.optString("type"))) saveCsv(request.optString("text"));
                } catch (Exception e) { toast("Unable to export this report."); }
            });
        }
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (UrlPolicy.sameOrigin(server, request.getUrl().toString())) return false;
                if (request.isForMainFrame() && request.hasGesture()) external(request.getUrl().toString());
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (!UrlPolicy.sameOrigin(server, url)) { view.stopLoading(); showProblem("Navigation outside your store was blocked."); }
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!UrlPolicy.sameOrigin(server, url)) return;
                CookieManager.getInstance().flush();
                try (InputStream input = getAssets().open("bridge.js")) { view.evaluateJavascript(new String(readLimited(input, 30000), StandardCharsets.UTF_8), null); }
                catch (Exception e) { showProblem("Use the app menu to print this page."); }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showProblem("Unable to connect. Check Internet access, then tap ↻ to retry.");
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) showProblem("Server returned " + response.getStatusCode() + ". Check the Vercel deployment, then retry.");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int progress) { if (progress < 10) status.setVisibility(View.GONE); }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try { Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"); startActivityForResult(pick, PICK_IMAGE); }
                catch (Exception e) { fileCallback.onReceiveValue(null); fileCallback = null; toast("No file picker is available."); }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!UrlPolicy.sameOrigin(server, request.getOrigin().toString()) || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { request.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    else { if (cameraRequest != null) cameraRequest.deny(); cameraRequest = request; requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA); }
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) { if (cameraRequest == request) cameraRequest = null; }
        });
        web.setDownloadListener((url, agent, disposition, mime, size) -> toast("For this download, use Open in browser. CSV reports use the system Save dialog."));
        web.loadUrl(server);
    }
    private void external(String address) {
        Uri uri = Uri.parse(address);
        if (!Arrays.asList("https", "mailto", "tel").contains(uri.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception e) { toast("No app can open this link."); }
    }
    private void printPage() {
        if (web == null || !UrlPolicy.sameOrigin(server, web.getUrl())) return;
        PrintManager manager = (PrintManager) getSystemService(PRINT_SERVICE);
        if (manager != null) manager.print("SmartBazar", web.createPrintDocumentAdapter("SmartBazar"), null);
    }
    private void saveCsv(String contents) {
        if (pendingExport != null) { toast("Finish the current export first."); return; }
        byte[] bytes = contents.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 5000000) { toast("Report too large. Export a smaller date range."); return; }
        pendingExport = bytes;
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/csv").putExtra(Intent.EXTRA_TITLE, "SmartBazar.csv"), SAVE_CSV); }
        catch (Exception e) { pendingExport = null; toast("No file picker is available."); }
    }
    @Override public void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK_IMAGE && fileCallback != null) { fileCallback.onReceiveValue(result == RESULT_OK && data != null && data.getData() != null ? new Uri[]{data.getData()} : null); fileCallback = null; }
        if (code == SAVE_CSV) {
            byte[] bytes = pendingExport; pendingExport = null;
            if (result == RESULT_OK && data != null && data.getData() != null && bytes != null) {
                Uri destination = data.getData();
                network.execute(() -> {
                    try (OutputStream output = getContentResolver().openOutputStream(destination)) { if (output == null) throw new IllegalStateException(); output.write(bytes); runOnUiThread(() -> toast("Report saved.")); }
                    catch (Exception e) { runOnUiThread(() -> toast("Could not save the report. Try again.")); }
                });
            }
        }
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CAMERA && cameraRequest != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) cameraRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else cameraRequest.deny();
            cameraRequest = null;
        }
    }
    private void showProblem(String message) { status.setText(message); status.setVisibility(View.VISIBLE); }
    private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }
    private void back() { if (web != null && web.canGoBack()) web.goBack(); else finish(); }
    @Override public void onBackPressed() { back(); }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) { web.onResume(); web.evaluateJavascript("window.dispatchEvent(new Event('focus'))", null); } }
    @Override protected void onDestroy() {
        screen++; if (fileCallback != null) fileCallback.onReceiveValue(null);
        if (cameraRequest != null) cameraRequest.deny(); if (web != null) web.destroy(); network.shutdownNow(); super.onDestroy();
    }
}
