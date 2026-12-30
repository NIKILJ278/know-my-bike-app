package com.knowmybike.safety;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.telecom.TelecomManager;
import java.util.UUID;

/**
 * Watches for a crash and carries an SOS through to the end. It lives in a
 * foreground service because Android freezes the app's web page when the
 * screen is off, which is exactly when a crash is likely to happen.
 */
public class SafetyService extends Service implements SensorEventListener, LocationListener {

    static final String ACTION_GUARD_ON = "guard_on";
    static final String ACTION_GUARD_OFF = "guard_off";
    static final String ACTION_SOS = "sos";
    static final String ACTION_CANCEL = "cancel";
    static final String ACTION_SEND_NOW = "send_now";
    static final String ACTION_SAFE = "safe";
    static final String ACTION_TEST = "test";
    static final String EXTRA_SECONDS = "seconds";

    private static final int NOTIFICATION_ID = 7311;
    private static final int STOPPED_NOTIFICATION_ID = 7312;
    /** Separate from the ongoing one: Android only pops up new notifications. */
    private static final int ALERT_NOTIFICATION_ID = 7313;
    private static final String CHANNEL_GUARD = "ride_safety_guard";
    private static final String CHANNEL_ALERT = "ride_safety_alert";

    /** A position older than this is refreshed before the text goes out. */
    private static final long FRESH_FIX_MS = 30_000;
    private static final long WAIT_FOR_FIX_MS = 8_000;
    /** Lets the texts leave, or the messages app open, before the call starts. */
    private static final long CALL_DELAY_MS = 4_000;
    private static final long USABLE_FIX_MS = 30 * 60_000;
    /** How long to keep looking for a better position to send afterwards. */
    private static final long FOLLOW_UP_MS = 5 * 60_000;
    private static final float GOOD_ACCURACY_M = 100;

    /** After this long without riding, check GPS less often to save battery. */
    private static final long PARKED_AFTER_MS = 5 * 60_000;
    private static final long RIDING_GPS_MS = 1_000;
    private static final long PARKED_GPS_MS = 10_000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private SafetyConfig config;
    private SmsQueue sms;
    private CrashDetector detector;
    private SensorManager sensors;
    private LocationManager locations;
    private PowerManager.WakeLock wakeLock;
    private Ringtone alarm;
    private Location lastFix;
    private long movingAt;
    private long gpsInterval;
    private boolean usingNetworkPosition;
    private boolean alertsQueued;
    private boolean followUpWanted;
    private boolean callWaiting;

    private final Runnable countdownEnd = this::beginSending;
    private final Runnable fixWaitEnd = () -> sendAlerts(lastFix);
    private final Runnable callTime = this::callFirstContact;
    private final Runnable followUpEnd = () -> {
        followUpWanted = false;
        stopIfDone();
    };

    static void start(Context context, String action, int seconds) {
        Intent intent = new Intent(context, SafetyService.class).setAction(action).putExtra(EXTRA_SECONDS, seconds);
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
        else context.startService(intent);
    }

    static boolean hasLocation(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean canSendSms(Context context) {
        return context.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
            && context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY);
    }

    /** Emergency numbers can't be called this way: Android keeps those for the dialer. */
    static boolean canCall(Context context) {
        return context.checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
            && context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        config = SafetyConfig.load(this);
        sms = new SmsQueue(this);
        sensors = (SensorManager) getSystemService(SENSOR_SERVICE);
        locations = (LocationManager) getSystemService(LOCATION_SERVICE);
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        // The motion sensor stops reporting when the processor sleeps.
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KnowMyBike:safety");
        wakeLock.setReferenceCounted(false);
        createChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // A null intent means Android restarted us after killing the app.
        String action = intent == null ? ACTION_GUARD_ON : intent.getAction();
        if (action == null) action = ACTION_GUARD_ON;

        if (!enterForeground()) {
            if (intent == null || ACTION_GUARD_ON.equals(action)) {
                notifyGuardStopped();
                SafetyState.guard = false;
                SafetyState.changed();
                stopSelf();
                return START_NOT_STICKY;
            }
            // For an SOS, carry on: the app is open, so texts can still go.
        }
        wakeLock.acquire();
        config = SafetyConfig.load(this);

        switch (action) {
            case ACTION_GUARD_ON:
                startGuard();
                break;
            case ACTION_GUARD_OFF:
                stopGuard();
                break;
            case ACTION_SOS:
                startCountdown(false, intent.getIntExtra(EXTRA_SECONDS, 3));
                break;
            case ACTION_CANCEL:
                cancelCountdown();
                break;
            case ACTION_SEND_NOW:
                if (SafetyState.phase.equals(SafetyState.COUNTDOWN)) beginSending();
                break;
            case ACTION_SAFE:
                sendSafe();
                break;
            case ACTION_TEST:
                sendTest();
                break;
            default:
                break;
        }
        stopIfDone();
        return SafetyState.guard ? START_STICKY : START_NOT_STICKY;
    }

    // ---- Crash detection ----

    private void startGuard() {
        if (SafetyState.guard && detector != null) {
            // Settings may have changed, so take the new sensitivity.
            detector = new CrashDetector(impactThreshold());
            return;
        }
        Sensor accelerometer = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accelerometer == null || !hasLocation(this)) {
            notifyGuardStopped();
            return;
        }
        detector = new CrashDetector(impactThreshold());
        sensors.registerListener(this, accelerometer, 10_000, handler);
        movingAt = SystemClock.elapsedRealtime();
        SafetyState.guard = true;
        listenToGps(RIDING_GPS_MS);
        updateNotification();
        SafetyState.changed();
    }

    private void stopGuard() {
        sensors.unregisterListener(this);
        detector = null;
        SafetyState.guard = false;
        updateNotification();
        SafetyState.changed();
    }

    private double impactThreshold() {
        Sensor accelerometer = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accelerometer == null) return config.impactG;
        // Some phones cannot measure above 2 g or 4 g. Stay within reach.
        double reachable = accelerometer.getMaximumRange() / SensorManager.GRAVITY_EARTH * 0.9;
        return Math.min(config.impactG, reachable);
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (detector == null) return;
        float x = event.values[0];
        float y = event.values[1];
        float z = event.values[2];
        double g = Math.sqrt(x * x + y * y + z * z) / SensorManager.GRAVITY_EARTH;
        if (detector.onAccel(SystemClock.elapsedRealtime(), g) && !SafetyState.sosActive()) {
            startCountdown(true, config.crashCountdownSec);
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    // ---- Location ----

    private void listenToGps(long interval) {
        if (!hasLocation(this)) return;
        gpsInterval = interval;
        try {
            locations.removeUpdates(this);
            usingNetworkPosition = false;
            if (locations.getAllProviders().contains(LocationManager.GPS_PROVIDER)) {
                locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, interval, 0, this, Looper.getMainLooper());
            }
            // Coarser, but works indoors and before GPS warms up.
            if (needsPosition() && locations.getAllProviders().contains(LocationManager.NETWORK_PROVIDER)) {
                locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, interval, 0, this, Looper.getMainLooper());
                usingNetworkPosition = true;
            }
        } catch (SecurityException e) {
            // Permission was taken away while running. Texts still go out.
        }
    }

    private boolean needsPosition() {
        return SafetyState.sosActive() || followUpWanted;
    }

    @Override
    public void onLocationChanged(Location fix) {
        long now = SystemClock.elapsedRealtime();
        boolean gps = LocationManager.GPS_PROVIDER.equals(fix.getProvider());

        // Don't let a rough network position replace a recent exact one.
        if (gps || lastFix == null || ageOf(lastFix) > FRESH_FIX_MS || fix.getAccuracy() <= lastFix.getAccuracy()) {
            lastFix = fix;
        }

        if (gps && fix.hasSpeed()) {
            double kmh = fix.getSpeed() * 3.6;
            if (detector != null) detector.onSpeed(now, kmh);
            if (kmh >= 10) movingAt = now;
        }

        if (SafetyState.phase.equals(SafetyState.SENDING) && !alertsQueued) {
            if (fix.getAccuracy() <= GOOD_ACCURACY_M) sendAlerts(fix);
        } else if (followUpWanted && alertsQueued && fix.getAccuracy() <= GOOD_ACCURACY_M) {
            sendFollowUp(fix);
        }

        if (SafetyState.guard && !needsPosition()) {
            long wanted = now - movingAt > PARKED_AFTER_MS ? PARKED_GPS_MS : RIDING_GPS_MS;
            if (wanted != gpsInterval || usingNetworkPosition) listenToGps(wanted);
        }
    }

    // Older Android versions crash if these are missing.
    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onProviderEnabled(String provider) {}

    @Override
    public void onProviderDisabled(String provider) {}

    private long ageOf(Location fix) {
        return (SystemClock.elapsedRealtimeNanos() - fix.getElapsedRealtimeNanos()) / 1_000_000;
    }

    private Location bestKnownFix() {
        Location best = lastFix;
        if (hasLocation(this)) {
            try {
                for (String provider : locations.getAllProviders()) {
                    Location known = locations.getLastKnownLocation(provider);
                    if (known != null && (best == null || ageOf(known) + 10_000 < ageOf(best))) best = known;
                }
            } catch (SecurityException e) {
                // Same as having no position.
            }
        }
        return best;
    }

    // ---- SOS ----

    private void startCountdown(boolean crash, int seconds) {
        if (SafetyState.sosActive()) return;
        handler.removeCallbacks(followUpEnd);
        followUpWanted = false;
        alertsQueued = false;
        dropCall();
        sms.cancelAll();

        SafetyState.phase = SafetyState.COUNTDOWN;
        SafetyState.crash = crash;
        SafetyState.sosId = UUID.randomUUID().toString();
        SafetyState.deadline = System.currentTimeMillis() + seconds * 1000L;
        SafetyState.safeSent = false;
        SafetyState.message = "";
        SafetyState.callStatus = "";
        SafetyState.willText = canSendSms(this);
        SafetyState.willCall = config.autoCall && canCall(this) && !config.contacts.isEmpty();
        SafetyState.recipients.clear();
        for (SafetyConfig.Contact c : config.contacts) {
            SafetyState.recipients.add(new SafetyState.Recipient(c.name, c.phone));
        }

        listenToGps(RIDING_GPS_MS); // warm up GPS while the countdown runs
        handler.postDelayed(countdownEnd, seconds * 1000L);
        if (crash) soundAlarm();
        updateNotification();
        SafetyState.changed();
    }

    private void cancelCountdown() {
        if (!SafetyState.phase.equals(SafetyState.COUNTDOWN)) return;
        handler.removeCallbacks(countdownEnd);
        silenceAlarm();
        if (detector != null) detector.reset();
        SafetyState.phase = SafetyState.IDLE;
        updateNotification();
        SafetyState.changed();
    }

    private void beginSending() {
        handler.removeCallbacks(countdownEnd);
        silenceAlarm();
        SafetyState.phase = SafetyState.SENDING;
        lastFix = bestKnownFix();
        updateNotification();
        SafetyState.changed();

        boolean fresh = lastFix != null && ageOf(lastFix) <= FRESH_FIX_MS && lastFix.getAccuracy() <= GOOD_ACCURACY_M;
        if (fresh || !hasLocation(this)) sendAlerts(lastFix);
        else handler.postDelayed(fixWaitEnd, WAIT_FOR_FIX_MS);
    }

    private void sendAlerts(Location fix) {
        handler.removeCallbacks(fixWaitEnd);
        if (alertsQueued || !SafetyState.phase.equals(SafetyState.SENDING)) return;
        alertsQueued = true;

        boolean usable = fix != null && ageOf(fix) <= USABLE_FIX_MS;
        boolean good = usable && ageOf(fix) <= FRESH_FIX_MS && fix.getAccuracy() <= GOOD_ACCURACY_M;
        if (usable) publish(fix);
        SafetyState.message = SosMessage.alert(
            config.riderName,
            SafetyState.crash,
            usable ? describe(fix) : SosMessage.noLocation()
        );

        if (!good && hasLocation(this)) {
            followUpWanted = true;
            handler.postDelayed(followUpEnd, FOLLOW_UP_MS);
        }

        if (!canSendSms(this)) {
            for (SafetyState.Recipient r : SafetyState.recipients) r.status = SmsQueue.FAILED;
            SafetyState.phase = SafetyState.MANUAL;
        } else {
            for (SafetyState.Recipient r : SafetyState.recipients) {
                sms.send(r.phone, SafetyState.message, status -> {
                    r.status = status;
                    refreshPhase();
                });
            }
            if (SafetyState.recipients.isEmpty()) SafetyState.phase = SafetyState.FAILED;
        }
        if (SafetyState.willCall) {
            callWaiting = true;
            handler.postDelayed(callTime, CALL_DELAY_MS);
        }
        updateNotification();
        SafetyState.changed();
        stopIfDone();
    }

    /** Rings the first contact on speaker, so a hurt rider can just talk. */
    private void callFirstContact() {
        callWaiting = false;
        // Closed or marked safe in the last few seconds: no call.
        if (!SafetyState.safeSent && !SafetyState.phase.equals(SafetyState.IDLE) && !SafetyState.recipients.isEmpty()) {
            try {
                Bundle extras = new Bundle();
                extras.putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, true);
                Uri number = Uri.fromParts("tel", SafetyState.recipients.get(0).phone, null);
                ((TelecomManager) getSystemService(TELECOM_SERVICE)).placeCall(number, extras);
                SafetyState.callStatus = "calling";
            } catch (RuntimeException e) {
                SafetyState.callStatus = "failed";
            }
            SafetyState.changed();
        }
        stopIfDone();
    }

    private void dropCall() {
        callWaiting = false;
        handler.removeCallbacks(callTime);
    }

    /** A better position arrived after the first text went out. */
    private void sendFollowUp(Location fix) {
        handler.removeCallbacks(followUpEnd);
        followUpWanted = false;
        publish(fix);
        if (canSendSms(this)) {
            String text = SosMessage.locationUpdate(config.riderName, describe(fix));
            for (SafetyState.Recipient r : SafetyState.recipients) {
                sms.send(r.phone, text, status -> handler.post(this::stopIfDone));
            }
        } else {
            SafetyState.message = SosMessage.alert(config.riderName, SafetyState.crash, describe(fix));
        }
        SafetyState.changed();
        stopIfDone();
    }

    private void refreshPhase() {
        if (!SafetyState.phase.equals(SafetyState.SENDING)) return;
        boolean anySent = false;
        boolean anyWaiting = false;
        for (SafetyState.Recipient r : SafetyState.recipients) {
            anySent |= r.status.equals(SmsQueue.SENT);
            anyWaiting |= r.status.equals(SmsQueue.SENDING);
        }
        if (!anyWaiting) SafetyState.phase = anySent ? SafetyState.SENT : SafetyState.FAILED;
        updateNotification();
        SafetyState.changed();
        handler.post(this::stopIfDone);
    }

    private void sendSafe() {
        boolean active = !SafetyState.phase.equals(SafetyState.IDLE);
        if (!active || SafetyState.phase.equals(SafetyState.COUNTDOWN) || SafetyState.safeSent) return;
        handler.removeCallbacks(fixWaitEnd);
        handler.removeCallbacks(followUpEnd);
        followUpWanted = false;
        dropCall();
        SafetyState.safeSent = true;
        // Everyone the alert may have reached gets the all-clear. A text that
        // is still waiting for signal is dropped, not sent late.
        boolean queued = alertsQueued;
        SafetyState.phase = SafetyState.SENT;
        sms.cancelAll();
        if (queued && canSendSms(this)) {
            for (SafetyState.Recipient r : SafetyState.recipients) {
                sms.send(r.phone, SosMessage.safe(config.riderName), status -> {
                    r.status = status;
                    SafetyState.changed();
                    handler.post(this::stopIfDone);
                });
            }
        }
        alertsQueued = true;
        if (detector != null) detector.reset();
        updateNotification();
        SafetyState.changed();
    }

    private void sendTest() {
        if (!canSendSms(this)) return;
        for (SafetyConfig.Contact c : config.contacts) {
            sms.send(c.phone, SosMessage.test(config.riderName), status -> {
                if (SafetyPlugin.testListener != null) SafetyPlugin.testListener.onTestStatus(c.phone, status);
                handler.post(this::stopIfDone);
            });
        }
    }

    private void publish(Location fix) {
        SafetyState.hasFix = true;
        SafetyState.lat = fix.getLatitude();
        SafetyState.lng = fix.getLongitude();
        SafetyState.accuracy = fix.getAccuracy();
        SafetyState.fixAt = fix.getTime();
    }

    private String describe(Location fix) {
        return SosMessage.location(fix.getLatitude(), fix.getLongitude(), fix.getAccuracy(), fix.getTime());
    }

    // ---- Lifecycle ----

    private void stopIfDone() {
        if (SafetyState.sosActive() || followUpWanted || callWaiting || sms.isBusy()) return;
        if (SafetyState.guard) return;
        locations.removeUpdates(this);
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onTimeout(int startId) {
        // Android 14+ gives an SOS without location access about 3 minutes.
        followUpWanted = false;
        sms.cancelAll();
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        sensors.unregisterListener(this);
        locations.removeUpdates(this);
        silenceAlarm();
        sms.close();
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ALERT_NOTIFICATION_ID);
        if (wakeLock.isHeld()) wakeLock.release();
        SafetyState.guard = false;
        if (SafetyState.sosActive()) SafetyState.phase = SafetyState.FAILED;
        SafetyState.changed();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---- Alarm ----

    private void soundAlarm() {
        Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        alarm = uri == null ? null : RingtoneManager.getRingtone(this, uri);
        if (alarm != null) {
            // The alarm stream still sounds when the ringer is on silent.
            alarm.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            if (Build.VERSION.SDK_INT >= 28) alarm.setLooping(true);
            alarm.play();
        }
        Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (vibrator != null && vibrator.hasVibrator()) {
            long[] pattern = { 0, 700, 400 };
            if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            else vibrator.vibrate(pattern, 0);
        }
    }

    private void silenceAlarm() {
        if (alarm != null) alarm.stop();
        alarm = null;
        Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (vibrator != null) vibrator.cancel();
    }

    // ---- Notifications ----

    private void createChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel quiet = new NotificationChannel(
            CHANNEL_GUARD,
            "Crash detection running",
            NotificationManager.IMPORTANCE_LOW
        );
        NotificationChannel loud = new NotificationChannel(
            CHANNEL_ALERT,
            "SOS and crash alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        loud.setSound(null, null); // soundAlarm() plays the sound itself
        loud.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(quiet);
        manager.createNotificationChannel(loud);
    }

    private boolean enterForeground() {
        Notification notification = ongoingNotification();
        if (Build.VERSION.SDK_INT < 34) {
            try {
                startForeground(NOTIFICATION_ID, notification);
                return true;
            } catch (RuntimeException e) {
                return false; // Android refuses when the app is not on screen
            }
        }
        if (hasLocation(this)) {
            try {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
                return true;
            } catch (RuntimeException e) {
                if (SafetyState.guard) return false; // already running in the foreground
            }
        }
        try {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
        } catch (RuntimeException e) {
            // Nothing more to try.
        }
        return false;
    }

    private void updateNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        manager.notify(NOTIFICATION_ID, ongoingNotification());
        if (SafetyState.sosActive()) manager.notify(ALERT_NOTIFICATION_ID, alertNotification());
        else manager.cancel(ALERT_NOTIFICATION_ID);
    }

    private Notification ongoingNotification() {
        Notification.Builder builder = builder(CHANNEL_GUARD);
        if (SafetyState.guard) {
            builder
                .setContentTitle("Crash detection is on")
                .setContentText("Turn it off when your ride is over to save battery.")
                .addAction(action("Turn off", ACTION_GUARD_OFF, 4));
        } else {
            builder.setContentTitle("Know My Bike").setContentText("Ride safety");
        }
        return builder.build();
    }

    private Notification alertNotification() {
        Notification.Builder builder = builder(CHANNEL_ALERT).setCategory(Notification.CATEGORY_ALARM);
        if (SafetyState.phase.equals(SafetyState.COUNTDOWN)) {
            builder
                .setContentTitle(SafetyState.crash ? "Crash detected. Are you OK?" : "Sending SOS")
                .setContentText("Your emergency contacts will be alerted unless you cancel.")
                .setWhen(SafetyState.deadline)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setFullScreenIntent(openApp(), true)
                .addAction(action("I'm OK, cancel", ACTION_CANCEL, 1))
                .addAction(action("Send now", ACTION_SEND_NOW, 2));
            if (Build.VERSION.SDK_INT >= 24) builder.setChronometerCountDown(true);
        } else {
            builder
                .setContentTitle("Sending SOS")
                .setContentText("Texting your emergency contacts. Keeps trying if there is no signal.")
                .setOnlyAlertOnce(true)
                .addAction(action("I'm OK now", ACTION_SAFE, 3));
        }
        return builder.build();
    }

    private void notifyGuardStopped() {
        Notification notification = builder(CHANNEL_ALERT)
            .setContentTitle("Crash detection is off")
            .setContentText("Android stopped it. Tap to open the app and turn it on again.")
            .setOngoing(false)
            .setAutoCancel(true)
            .build();
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(STOPPED_NOTIFICATION_ID, notification);
    }

    private Notification.Builder builder(String channel) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, channel)
            : new Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH);
        return builder
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentIntent(openApp())
            .setOngoing(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC);
    }

    private PendingIntent openApp() {
        Intent intent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (intent == null) intent = new Intent();
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification.Action action(String title, String action, int code) {
        Intent intent = new Intent(this, SafetyService.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pending = Build.VERSION.SDK_INT >= 26
            ? PendingIntent.getForegroundService(this, code, intent, flags)
            : PendingIntent.getService(this, code, intent, flags);
        return new Notification.Action.Builder(null, title, pending).build();
    }
}
