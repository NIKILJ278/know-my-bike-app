package com.knowmybike.safety;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** The bridge between the app's screens and {@link SafetyService}. */
@CapacitorPlugin(
    name = "RideSafety",
    permissions = {
        @Permission(alias = "call", strings = { Manifest.permission.CALL_PHONE }),
        @Permission(alias = "sms", strings = { Manifest.permission.SEND_SMS }),
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }
        ),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class SafetyPlugin extends Plugin {

    interface TestListener {
        void onTestStatus(String phone, String status);
    }

    static TestListener testListener;

    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        main.post(() -> {
            SafetyState.listener = () -> {
                showOverLockScreen(SafetyState.sosActive());
                notifyListeners("state", SafetyState.toJson());
            };
            testListener = (phone, status) -> {
                JSObject o = new JSObject();
                o.put("phone", phone);
                o.put("status", status);
                notifyListeners("test", o);
            };
            // Opened by the crash alarm: the countdown is already running.
            showOverLockScreen(SafetyState.sosActive());
        });
    }

    @Override
    protected void handleOnDestroy() {
        SafetyState.listener = null;
        testListener = null;
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SafetyConfig.save(getContext(), call.getData());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        main.post(() -> {
            if (SafetyState.guard) SafetyService.start(getContext(), SafetyService.ACTION_GUARD_OFF, 0);
            SafetyConfig.clear(getContext());
            call.resolve();
        });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        main.post(() -> call.resolve(SafetyState.toJson()));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        List<String> missing = new ArrayList<>();
        if (!granted(Manifest.permission.CALL_PHONE)) missing.add("call");
        if (canAskForSms() && !granted(Manifest.permission.SEND_SMS)) missing.add("sms");
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) missing.add("location");
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) missing.add("notifications");
        if (missing.isEmpty()) call.resolve(status());
        else requestPermissionForAliases(missing.toArray(new String[0]), call, "prepared");
    }

    @PermissionCallback
    private void prepared(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void startGuard(PluginCall call) {
        if (!canAskForSms()) {
            call.reject("Crash detection isn't in this version of the app.");
            return;
        }
        run(call, SafetyService.ACTION_GUARD_ON, 0);
    }

    @PluginMethod
    public void stopGuard(PluginCall call) {
        main.post(() -> {
            if (!SafetyState.guard) call.resolve();
            else run(call, SafetyService.ACTION_GUARD_OFF, 0);
        });
    }

    @PluginMethod
    public void startSos(PluginCall call) {
        run(call, SafetyService.ACTION_SOS, call.getInt("seconds", 3));
    }

    @PluginMethod
    public void cancelSos(PluginCall call) {
        run(call, SafetyService.ACTION_CANCEL, 0);
    }

    @PluginMethod
    public void sendNow(PluginCall call) {
        run(call, SafetyService.ACTION_SEND_NOW, 0);
    }

    @PluginMethod
    public void sendSafe(PluginCall call) {
        run(call, SafetyService.ACTION_SAFE, 0);
    }

    @PluginMethod
    public void sendTest(PluginCall call) {
        run(call, SafetyService.ACTION_TEST, 0);
    }

    @PluginMethod
    public void dismiss(PluginCall call) {
        main.post(() -> {
            if (!SafetyState.sosActive()) SafetyState.phase = SafetyState.IDLE;
            SafetyState.changed();
            call.resolve();
        });
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", getContext().getPackageName(), null)
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    private void run(PluginCall call, String action, int seconds) {
        main.post(() -> {
            try {
                SafetyService.start(getContext(), action, seconds);
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Android did not let the safety service start.", e);
            }
        });
    }

    private JSObject status() {
        SensorManager sensors = (SensorManager) getContext().getSystemService(android.content.Context.SENSOR_SERVICE);
        JSObject o = new JSObject();
        o.put("native", true);
        o.put("telephony", getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY));
        o.put("autoSms", canAskForSms());
        o.put("sms", granted(Manifest.permission.SEND_SMS));
        o.put("call", granted(Manifest.permission.CALL_PHONE));
        o.put("location", granted(Manifest.permission.ACCESS_FINE_LOCATION));
        o.put("notifications", Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS));
        o.put("motionSensor", sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null);
        return o;
    }

    /** Some builds leave the SMS permission out. See scripts/remove-sms-permission.cjs. */
    private boolean canAskForSms() {
        try {
            String[] declared = getContext()
                .getPackageManager()
                .getPackageInfo(getContext().getPackageName(), PackageManager.GET_PERMISSIONS)
                .requestedPermissions;
            return declared != null && Arrays.asList(declared).contains(Manifest.permission.SEND_SMS);
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private boolean granted(String permission) {
        return getContext().checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void showOverLockScreen(boolean on) {
        if (getActivity() == null) return;
        if (Build.VERSION.SDK_INT >= 27) {
            getActivity().setShowWhenLocked(on);
            getActivity().setTurnScreenOn(on);
        }
        if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
