package app.cssstudio.studio;

import android.content.pm.ActivityInfo;
import android.content.pm.verify.domain.DomainVerificationManager;
import android.content.pm.verify.domain.DomainVerificationUserState;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import androidx.core.graphics.ColorUtils;
import androidx.core.view.WindowCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Small native helpers used by assets/cssos-android-shell.js. */
@CapacitorPlugin(name = "CssosShell")
public class CssosShellPlugin extends Plugin {

    private static final String SITE_HOST = "cssstudio.app";
    private static final Pattern AUTH_START = Pattern.compile("^/(?:api/)?auth/(google|apple|facebook|github|x|wechat|weixin|bsky)/?$");

    // Google Play: digital goods may not be sold through these inside the app.
    private static final Set<String> PAYMENT_HOSTS = new HashSet<>(
        Arrays.asList(
            "checkout.stripe.com",
            "buy.stripe.com",
            "hooks.stripe.com",
            "nihaopay.com",
            "alipay.com",
            "alipayobjects.com",
            "wx.tenpay.com",
            "pay.weixin.qq.com",
            "paypal.com"
        )
    );
    private static final Set<String> PAYMENT_SCHEMES = new HashSet<>(Arrays.asList("weixin", "alipay", "alipays", "upwrp", "uppay"));

    /** "landscape" while the player or the generation view is open, otherwise "portrait". Phones only. */
    @PluginMethod
    public void setOrientation(PluginCall call) {
        boolean landscape = "landscape".equals(call.getString("mode"));
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> {
            if (activity.isPhone()) {
                activity.setRequestedOrientation(
                    landscape ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                );
            }
            call.resolve();
        });
    }

    /** Colour of the strips above and below the page in portrait, so they match its theme instead of staying black. */
    @PluginMethod
    public void setFrameColor(PluginCall call) {
        int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException e) {
            call.reject("bad color");
            return;
        }
        getActivity().runOnUiThread(() -> {
            View decor = getActivity().getWindow().getDecorView();
            decor.setBackgroundColor(color);
            boolean light = ColorUtils.calculateLuminance(color) > 0.5;
            WindowCompat.getInsetsController(getActivity().getWindow(), decor).setAppearanceLightNavigationBars(light);
            WindowCompat.getInsetsController(getActivity().getWindow(), decor).setAppearanceLightStatusBars(light);
            call.resolve();
        });
    }

    /** Whether https://cssstudio.app/auth/return opens this app (needs assetlinks.json on the site). */
    @PluginMethod
    public void getSignInMode(PluginCall call) {
        boolean verified = false;
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                DomainVerificationManager manager = getContext().getSystemService(DomainVerificationManager.class);
                DomainVerificationUserState state = manager.getDomainVerificationUserState(getContext().getPackageName());
                if (state != null && state.isLinkHandlingAllowed()) {
                    for (Map.Entry<String, Integer> host : state.getHostToStateMap().entrySet()) {
                        if (SITE_HOST.equals(host.getKey())) {
                            verified = host.getValue() != DomainVerificationUserState.DOMAIN_STATE_NONE;
                        }
                    }
                }
            } catch (Exception ignored) {
                // Falls back to the code sign-in.
            }
        }
        call.resolve(new JSObject().put("appLinks", verified));
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase();
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase();
        if (PAYMENT_SCHEMES.contains(scheme) || isOneOf(host, PAYMENT_HOSTS)) {
            notifyListeners("paymentBlocked", new JSObject());
            return true;
        }
        if (host.equals(SITE_HOST) || host.endsWith("." + SITE_HOST)) {
            // Google refuses OAuth inside a WebView, so sign-in starts go to the system browser.
            Matcher m = AUTH_START.matcher(url.getPath() == null ? "" : url.getPath());
            if (m.matches()) {
                notifyListeners("signIn", new JSObject().put("provider", m.group(1)));
                return true;
            }
        }
        return null;
    }

    private static boolean isOneOf(String host, Set<String> hosts) {
        for (String h : hosts) {
            if (host.equals(h) || host.endsWith("." + h)) return true;
        }
        return false;
    }
}
