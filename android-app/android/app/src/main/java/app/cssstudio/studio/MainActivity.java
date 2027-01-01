package app.cssstudio.studio;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Android counterpart of ios/App/App/MainViewController.swift.
 *
 * The app is a shell around https://cssstudio.app. Everything Android-specific on the page side
 * lives in assets/cssos-android-shell.js, which is injected before any page script runs, so the
 * live site needs no change for this app to work.
 */
public class MainActivity extends BridgeActivity {

    private static final String SHELL_SCRIPT = "cssos-android-shell.js";
    private static final Set<String> SITE = new HashSet<>(Arrays.asList("https://cssstudio.app", "https://*.cssstudio.app"));

    private String shellScript;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CssosShellPlugin.class);
        super.onCreate(savedInstanceState);
        if (isPhone()) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        getWindow().getAttributes().layoutInDisplayCutoutMode =
            android.os.Build.VERSION.SDK_INT >= 28 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES : 0;
        hideStatusBar();
    }

    /** Called by BridgeActivity right before the bridge creates its page load. */
    @Override
    protected void load() {
        shellScript = readAsset(SHELL_SCRIPT);
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        boolean early = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (early) WebViewCompat.addDocumentStartJavaScript(webView, shellScript, SITE);
        super.load();
        if (!early && bridge != null) {
            // Old WebView: run it as early as the callbacks allow. The script guards against running twice.
            bridge.addWebViewListener(
                new WebViewListener() {
                    @Override
                    public void onPageStarted(WebView view) {
                        view.evaluateJavascript(shellScript, null);
                    }

                    @Override
                    public void onPageLoaded(WebView view) {
                        view.evaluateJavascript(shellScript, null);
                    }
                }
            );
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideStatusBar();
    }

    boolean isPhone() {
        return getResources().getConfiguration().smallestScreenWidthDp < 600;
    }

    /** Same as iPhone: no clock/battery strip over the video. A swipe from the top brings it back for a moment. */
    private void hideStatusBar() {
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.statusBars());
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            // The payment gate lives in this script. Without it the app must not show the site.
            throw new IllegalStateException("Missing asset " + name, e);
        }
    }
}
