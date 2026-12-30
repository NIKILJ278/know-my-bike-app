package com.knowmybike.safety;

import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Android 16 draws an app that targets it behind the clock, the navigation
 * buttons and the keyboard, with no way to opt out. Capacitor 6 doesn't make
 * room for them, so keep the page clear of all three here.
 */
@CapacitorPlugin(name = "ScreenEdges")
public class ScreenEdgesPlugin extends Plugin {

    private boolean drawnBehindBars() {
        return Build.VERSION.SDK_INT >= 36 && getContext().getApplicationInfo().targetSdkVersion >= 36;
    }

    @Override
    public void load() {
        if (!drawnBehindBars()) return;
        View content = getActivity().findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets room = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            view.setPadding(room.left, room.top, room.right, room.bottom);
            return WindowInsetsCompat.CONSUMED; // or the page would make room a second time
        });
        ViewCompat.requestApplyInsets(content);
    }

    /** Paints behind the bars, and picks dark or light buttons to match. */
    @PluginMethod
    public void setColor(PluginCall call) {
        if (!drawnBehindBars()) {
            call.resolve();
            return;
        }
        int color = Color.parseColor(call.getString("color", "#FFFFFF"));
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            window.getDecorView().setBackgroundColor(color);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }
}
