package org.tsukiweb.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private static final int PICK_MEDIA = 1, PICK_SAVE = 2, WRITE_SAVE = 3;
    private FrameLayout container;
    private WebView web;
    private LocalServer server;
    private ValueCallback<Uri[]> chooser;
    private File media;
    private File pendingSave;
    private boolean importing;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        String directory = getPreferences(MODE_PRIVATE).getString("media", "");
        if (!directory.isEmpty()) {
            File candidate = new File(getFilesDir(), directory);
            if (candidate.isDirectory()) media = candidate;
        }
        try {
            server = new LocalServer(getAssets(), media);
        } catch (IOException error) {
            Log.e("Tsukiweb", "Cannot start loopback server", error);
            new AlertDialog.Builder(this).setMessage("无法启动本地服务，请退出后重试。")
                    .setPositiveButton("退出", (dialog, which) -> finish()).setCancelable(false).show();
            return;
        }
        if (state != null && state.getBoolean("pendingSave")) pendingSave = saveTempFile();
        container = new FrameLayout(this);
        container.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        web = new WebView(this);
        web.setBackgroundColor(android.graphics.Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true); // File chooser grants access to the selected save.
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new SaveBridge(), "TsukiAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                return !isLocal(url) || path == null
                        || (!"/index.html".equals(path) && path.substring(path.lastIndexOf('/') + 1).contains("."));
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isLocal(url) || "content".equals(url.getScheme())) return null;
                return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                      FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                if (!openDocument("*/*", PICK_SAVE)) {
                    chooser = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        container.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(container);
        web.loadUrl(LocalServer.ORIGIN + "/");
        if (media == null && state == null && !hasBundledMedia()) showMediaPrompt();
    }

    private boolean hasBundledMedia() {
        try (InputStream marker = getAssets().open("portable-media")) {
            return true;
        } catch (IOException missing) {
            return false;
        }
    }

    private static boolean isLocal(Uri uri) {
        return "http".equals(uri.getScheme()) && LocalServer.HOST.equals(uri.getHost())
                && uri.getPort() == LocalServer.PORT;
    }

    private void showMediaPrompt() {
        new AlertDialog.Builder(this).setTitle("离线资源")
                .setMessage("当前缺少背景图片、配乐和语音。请选择项目 Releases 中文件名以 -Portable.zip 结尾的完整离线整合包。稍后也可按安卓返回键导入。")
                .setPositiveButton("选择 ZIP", (dialog, which) -> openDocument("application/zip", PICK_MEDIA))
                .setNegativeButton("稍后", null).show();
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        new AlertDialog.Builder(this).setItems(new String[] {"导入离线资源", "退出游戏"}, (dialog, which) -> {
            if (which == 0 && !importing) openDocument("application/zip", PICK_MEDIA);
            if (which == 1 && !importing) finish();
        }).show();
    }

    private boolean openDocument(String type, int request) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(type)
                .addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(intent, request);
            return true;
        } catch (android.content.ActivityNotFoundException error) {
            toast("系统文件选择器不可用");
            return false;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == PICK_SAVE && chooser != null) {
            ValueCallback<Uri[]> callback = chooser;
            chooser = null;
            callback.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[] { uri } : null);
        } else if (request == PICK_MEDIA && uri != null && !importing) {
            importMedia(uri);
        } else if (request == WRITE_SAVE && pendingSave != null) {
            File source = pendingSave;
            pendingSave = null;
            try {
                if (uri != null) {
                    try (InputStream input = new FileInputStream(source);
                         OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
                        if (output == null) throw new IOException();
                        byte[] buffer = new byte[8192];
                        for (int count; (count = input.read(buffer)) != -1; ) output.write(buffer, 0, count);
                    }
                    toast("存档已导出");
                }
            } catch (IOException | SecurityException error) {
                toast("无法写入存档");
            } finally {
                source.delete();
            }
        }
    }

    private void importMedia(Uri uri) {
        importing = true;
        AlertDialog progress = new AlertDialog.Builder(this).setMessage("正在解压离线资源，请稍候…")
                .setCancelable(false).show();
        new Thread(() -> {
            File previous = media;
            try (InputStream input = getContentResolver().openInputStream(uri)) {
                if (input == null) throw new IOException("无法打开 ZIP");
                File installed = MediaImport.unpack(input, getFilesDir());
                if (!getPreferences(MODE_PRIVATE).edit().putString("media", installed.getName()).commit()) {
                    MediaImport.delete(installed);
                    throw new IOException("无法保存资源设置");
                }
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    media = installed;
                    server.setMedia(installed);
                    web.loadUrl(LocalServer.ORIGIN + "/");
                    toast("离线资源已导入");
                });
                if (previous != null) runOnUiThread(() ->
                        new Thread(() -> MediaImport.delete(previous), "tsuki-media-cleanup").start());
            } catch (IOException | SecurityException error) {
                runOnUiThread(() -> {
                    if (!isDestroyed()) toast("导入失败：" + error.getLocalizedMessage());
                });
            } finally {
                runOnUiThread(() -> {
                    importing = false;
                    if (!isDestroyed()) progress.dismiss();
                });
            }
        }, "tsuki-media-import").start();
    }

    private File saveTempFile() {
        return new File(getCacheDir(), "pending-save.thfull");
    }

    public final class SaveBridge {
        private final android.util.AtomicFile primary = file("autosave.thfull");
        private final android.util.AtomicFile backup = file("autosave.previous.thfull");

        private android.util.AtomicFile file(String name) {
            return new android.util.AtomicFile(new File(getFilesDir(), name));
        }

        private byte[] read(android.util.AtomicFile file) throws IOException {
            try {
                byte[] data = file.readFully();
                new org.json.JSONObject(new String(data, StandardCharsets.UTF_8));
                return data;
            } catch (FileNotFoundException | org.json.JSONException invalid) {
                return null;
            }
        }

        private void write(android.util.AtomicFile file, byte[] data) throws IOException {
            FileOutputStream stream = file.startWrite();
            try {
                stream.write(data);
                stream.getFD().sync();
                file.finishWrite(stream);
            } catch (IOException error) {
                file.failWrite(stream);
                throw error;
            }
        }

        @JavascriptInterface public synchronized String diskSave(String method, String payload) {
            try {
                if ("DELETE".equals(method)) {
                    backup.delete();
                    primary.delete();
                    return "";
                }
                byte[] current = read(primary);
                if ("GET".equals(method)) {
                    if (current != null) return "P" + new String(current, StandardCharsets.UTF_8);
                    byte[] previous = read(backup);
                    return previous == null ? "" : "B" + new String(previous, StandardCharsets.UTF_8);
                }
                if ("POST".equals(method)) {
                    new org.json.JSONObject(payload);
                    if (current != null) write(backup, current);
                    write(primary, payload.getBytes(StandardCharsets.UTF_8));
                    return "";
                }
            } catch (IOException | org.json.JSONException error) {
                android.util.Log.e("Tsuki", "Disk save failed", error);
            }
            return null;
        }

        @JavascriptInterface public void exportSave(String name, String text) {
            if (!name.matches("[0-9_-]+\\.thfull")) return;
            runOnUiThread(() -> {
                if (pendingSave != null || isDestroyed()) return;
                File output = saveTempFile();
                try (OutputStream stream = new FileOutputStream(output)) {
                    stream.write(text.getBytes(StandardCharsets.UTF_8));
                    pendingSave = output;
                    Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream")
                            .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, name);
                    startActivityForResult(picker, WRITE_SAVE);
                } catch (IOException | android.content.ActivityNotFoundException error) {
                    pendingSave = null;
                    output.delete();
                    toast("无法导出存档");
                }
            });
        }
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean("pendingSave", pendingSave != null);
    }

    @Override protected void onDestroy() {
        if (chooser != null) chooser.onReceiveValue(null);
        if (server != null) server.close();
        if (web != null) {
            container.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
