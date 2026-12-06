package cl.cerca.rovalia;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.Locale;
import org.json.JSONObject;

public final class CercaActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ASSETS = "/assets/";
    private static final int CAMERA = 100;
    private static final int PHOTO = 101;
    private static final int SAVE_CARD = 102;

    private WebView web;
    private PermissionRequest pendingCamera;
    private ValueCallback<Uri[]> photoCallback;
    private byte[] pendingCard;
    private TextToSpeech voice;
    private boolean voiceReady;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(250, 246, 234));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return insets;
            });
        }
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        web.addJavascriptInterface(new NativeActions(), "CercaAndroid");
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new CameraClient());
        setupVoice();
        web.loadUrl("https://" + HOST + ASSETS + "index.html");
    }

    private static boolean isLocal(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static String contentType(String file) {
        if (file.endsWith(".html")) return "text/html";
        if (file.endsWith(".css")) return "text/css";
        if (file.endsWith(".js") || file.endsWith(".mjs")) return "text/javascript";
        if (file.endsWith(".json")) return "application/json";
        if (file.endsWith(".jpg")) return "image/jpeg";
        if (file.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    private final class LocalClient extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isLocal(uri)) return null;
            String file = uri.getPath();
            if (file != null && file.startsWith(ASSETS) && !file.contains("..") && !file.contains("\\")) {
                file = file.substring(ASSETS.length());
                try {
                    String mime = contentType(file);
                    String encoding = mime.startsWith("text/") || mime.equals("application/json") ? "UTF-8" : null;
                    return new WebResourceResponse(mime, encoding, getAssets().open(file));
                } catch (IOException ignored) {
                    // Las rutas que faltan en el APK no se solicitan a la red.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isLocal(uri)) return false;
            if (!request.isForMainFrame()) return true;
            try {
                if ("tel".equals(uri.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_DIAL, uri));
                } else if ("https".equals(uri.getScheme()) || "mailto".equals(uri.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                }
            } catch (ActivityNotFoundException ignored) {
                Toast.makeText(CercaActivity.this, "No hay una aplicación para abrir este enlace.", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
    }

    private final class CameraClient extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!isLocal(request.getOrigin())
                || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                return;
            }
            if (pendingCamera != null) {
                request.deny();
                return;
            }
            pendingCamera = request;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingCamera == request) pendingCamera = null;
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (!isLocal(Uri.parse(view.getUrl()))) return false;
            if (photoCallback != null) photoCallback.onReceiveValue(null);
            photoCallback = callback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
            try {
                startActivityForResult(intent, PHOTO);
            } catch (ActivityNotFoundException error) {
                photoCallback = null;
                callback.onReceiveValue(null);
            }
            return true;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != CAMERA || pendingCamera == null) return;
        PermissionRequest request = pendingCamera;
        pendingCamera = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED && isLocal(request.getOrigin())) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            request.deny();
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        boolean content = uri != null && "content".equals(uri.getScheme());
        if (code == PHOTO && photoCallback != null) {
            ValueCallback<Uri[]> callback = photoCallback;
            photoCallback = null;
            callback.onReceiveValue(content ? new Uri[]{uri} : null);
        }
        if (code == SAVE_CARD && pendingCard != null) {
            byte[] png = pendingCard;
            pendingCard = null;
            if (!content) return;
            try (OutputStream file = getContentResolver().openOutputStream(uri)) {
                if (file == null) throw new IOException();
                file.write(png);
                Toast.makeText(this, "Carnet guardado.", Toast.LENGTH_SHORT).show();
            } catch (IOException | SecurityException ex) {
                Toast.makeText(this, "No se pudo guardar el carnet.", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private void setupVoice() {
        voice = new TextToSpeech(this, status -> {
            voiceReady = status == TextToSpeech.SUCCESS;
            if (!voiceReady) return;
            voice.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) {}
                @Override public void onDone(String id) { notifyVoice(id, true); }
                @Override public void onError(String id) { notifyVoice(id, false); }
            });
        });
    }

    private void notifyVoice(String id, boolean ok) {
        runOnUiThread(() -> {
            if (web != null && isLocal(Uri.parse(web.getUrl()))) {
                web.evaluateJavascript("window.cercaVoiceResult?.(" + JSONObject.quote(id) + "," + ok + ")", null);
            }
        });
    }

    private final class NativeActions {
        @JavascriptInterface public void speak(String text, String id, float rate) {
            runOnUiThread(() -> {
                if (!voiceReady || text == null || text.trim().isEmpty() || text.length() > 2400) {
                    notifyVoice(id, false);
                    return;
                }
                if (voice.setLanguage(Locale.forLanguageTag("es-CL")) < TextToSpeech.LANG_AVAILABLE) {
                    voice.setLanguage(Locale.forLanguageTag("es"));
                }
                voice.setSpeechRate(Math.max(.5f, Math.min(rate, 1.5f)));
                if (voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) == TextToSpeech.ERROR) notifyVoice(id, false);
            });
        }

        @JavascriptInterface public void stopVoice() {
            runOnUiThread(() -> { if (voice != null) voice.stop(); });
        }

        @JavascriptInterface public void saveCard(String encoded) {
            if (encoded == null || encoded.length() > 8_000_000 || !encoded.startsWith("iVBORw0KGgo")) return;
            try {
                byte[] png = Base64.decode(encoded, Base64.NO_WRAP);
                runOnUiThread(() -> {
                    if (pendingCard != null) return;
                    pendingCard = png;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("image/png")
                        .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, "cerca-carnet-de-apoyo.png");
                    try {
                        startActivityForResult(intent, SAVE_CARD);
                    } catch (ActivityNotFoundException error) {
                        pendingCard = null;
                        Toast.makeText(CercaActivity.this, "No se encontró dónde guardar el carnet.", Toast.LENGTH_SHORT).show();
                    }
                });
            } catch (IllegalArgumentException ignored) {
                // Solo se aceptan imágenes PNG generadas por Cerca.
            }
        }
    }

    @Override protected void onStop() {
        if (web != null && pendingCamera == null) {
            web.evaluateJavascript("window.dispatchEvent(new Event('pagehide'))", null);
        }
        super.onStop();
    }

    @Override protected void onDestroy() {
        if (voice != null) voice.shutdown();
        if (web != null) {
            web.removeJavascriptInterface("CercaAndroid");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
