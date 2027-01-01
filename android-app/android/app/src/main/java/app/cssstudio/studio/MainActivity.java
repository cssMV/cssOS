package app.cssstudio.studio;

import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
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
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attrs = getWindow().getAttributes();
            attrs.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attrs);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        ViewCompat.setOnApplyWindowInsetsListener(getWindow().getDecorView(), this::fitPage);
        hideBars();
    }

    /**
     * Capacitor's own handling (off in capacitor.config.json) always keeps the page clear of the camera cutout
     * and the gesture bar on WebViews before 140. In landscape that left black strips beside and under the video,
     * so there the page gets the whole screen, as on iPhone. Portrait keeps clear of both.
     */
    private WindowInsetsCompat fitPage(View v, WindowInsetsCompat insets) {
        int around = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
        Insets bars = insets.getInsets(around);
        boolean typing = insets.isVisible(WindowInsetsCompat.Type.ime());
        int keyboard = typing ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
        boolean pageKnowsInsets = webViewMajor() >= 140; // env(safe-area-inset-*) is wrong before that.
        if (pageKnowsInsets) {
            v.setPadding(0, 0, 0, keyboard);
            if (typing) bars = Insets.of(bars.left, bars.top, bars.right, 0);
        } else {
            if (isFullScreenLandscape()) v.setPadding(0, 0, 0, keyboard);
            else v.setPadding(bars.left, bars.top, bars.right, typing ? keyboard : bars.bottom);
            bars = Insets.NONE;
        }
        return new WindowInsetsCompat.Builder(insets).setInsets(around, bars).build();
    }

    private boolean isFullScreenLandscape() {
        return isPhone() && getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
    }

    private int webViewMajor() {
        PackageInfo info = WebViewCompat.getCurrentWebViewPackage(this);
        try {
            return info == null ? 0 : Integer.parseInt(info.versionName.split("\\.")[0]);
        } catch (RuntimeException e) {
            return 0;
        }
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        hideBars();
        ViewCompat.requestApplyInsets(getWindow().getDecorView());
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
        if (hasFocus) hideBars();
    }

    boolean isPhone() {
        return getResources().getConfiguration().smallestScreenWidthDp < 600;
    }

    /** Same as iPhone: no clock/battery strip over the video, and nothing at all in landscape. A swipe brings them back for a moment. */
    private void hideBars() {
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.statusBars());
        if (isFullScreenLandscape()) bars.hide(WindowInsetsCompat.Type.navigationBars());
        else bars.show(WindowInsetsCompat.Type.navigationBars());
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
