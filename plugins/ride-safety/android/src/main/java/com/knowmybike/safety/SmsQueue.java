package com.knowmybike.safety;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.telephony.SmsManager;
import android.telephony.SubscriptionManager;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * Sends texts over the phone network and keeps trying when there is no
 * signal. Everything here runs on the main thread.
 */
class SmsQueue {

    static final String SENDING = "sending";
    static final String SENT = "sent";
    static final String FAILED = "failed";

    interface Listener {
        void onStatus(String status);
    }

    private static final String ACTION_SENT = "com.knowmybike.safety.SMS_SENT";
    private static final long RETRY_MS = 20_000;
    /** No answer from the phone within this time counts as a failed try. */
    private static final long ANSWER_TIMEOUT_MS = 60_000;
    private static final int MAX_TRIES = 30;

    private static class Job {
        final int id;
        final String phone;
        final String text;
        final Listener listener;
        int tries;
        int partsLeft;
        boolean partFailed;
        Runnable timer;

        Job(int id, String phone, String text, Listener listener) {
            this.id = id;
            this.phone = phone;
            this.text = text;
            this.listener = listener;
        }
    }

    private static int nextId = 1;

    private final Context context;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<Integer, Job> jobs = new HashMap<>();

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent intent) {
            Job job = jobs.get(intent.getIntExtra("job", -1));
            // A late answer about an earlier try must not count for this one.
            if (job == null || intent.getIntExtra("attempt", -1) != job.tries) return;
            if (getResultCode() != Activity.RESULT_OK) job.partFailed = true;
            if (--job.partsLeft > 0) return;
            if (job.partFailed) retry(job);
            else finish(job, SENT);
        }
    };

    SmsQueue(Context context) {
        this.context = context.getApplicationContext();
        IntentFilter filter = new IntentFilter(ACTION_SENT);
        if (Build.VERSION.SDK_INT >= 33) {
            this.context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            this.context.registerReceiver(receiver, filter);
        }
    }

    void send(String phone, String text, Listener listener) {
        Job job = new Job(nextId++, phone, text, listener);
        jobs.put(job.id, job);
        listener.onStatus(SENDING);
        attempt(job);
    }

    boolean isBusy() {
        return !jobs.isEmpty();
    }

    /** Drops unsent texts, for example when the rider says they are OK. */
    void cancelAll() {
        for (Job job : new ArrayList<>(jobs.values())) finish(job, FAILED);
    }

    void close() {
        cancelAll();
        context.unregisterReceiver(receiver);
    }

    private void attempt(Job job) {
        job.tries++;
        job.partFailed = false;
        try {
            SmsManager sms = smsManager();
            ArrayList<String> parts = sms.divideMessage(job.text);
            job.partsLeft = parts.size();
            ArrayList<PendingIntent> answers = new ArrayList<>();
            for (int i = 0; i < parts.size(); i++) {
                Intent intent = new Intent(ACTION_SENT)
                    .setPackage(context.getPackageName())
                    .putExtra("job", job.id)
                    .putExtra("attempt", job.tries);
                int code = (job.id * MAX_TRIES + job.tries) * 10 + i;
                answers.add(
                    PendingIntent.getBroadcast(
                        context,
                        code,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    )
                );
            }
            sms.sendMultipartTextMessage(job.phone, null, parts, answers, null);
            schedule(job, () -> retry(job), ANSWER_TIMEOUT_MS);
        } catch (SecurityException | UnsupportedOperationException e) {
            finish(job, FAILED); // no permission or no SIM hardware: trying again won't help
        } catch (RuntimeException e) {
            retry(job);
        }
    }

    private void retry(Job job) {
        if (job.tries >= MAX_TRIES) finish(job, FAILED);
        else schedule(job, () -> attempt(job), RETRY_MS);
    }

    private void schedule(Job job, Runnable action, long delay) {
        if (job.timer != null) handler.removeCallbacks(job.timer);
        job.timer = action;
        handler.postDelayed(action, delay);
    }

    private void finish(Job job, String status) {
        if (job.timer != null) handler.removeCallbacks(job.timer);
        jobs.remove(job.id);
        job.listener.onStatus(status);
    }

    private SmsManager smsManager() {
        int sub = SubscriptionManager.getDefaultSmsSubscriptionId();
        // Two SIMs with "ask every time" have no default for texts. Use the
        // SIM for calls or data instead of failing.
        if (sub == SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
            sub = SubscriptionManager.getDefaultVoiceSubscriptionId();
        }
        if (sub == SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
            sub = SubscriptionManager.getDefaultDataSubscriptionId();
        }
        boolean known = sub != SubscriptionManager.INVALID_SUBSCRIPTION_ID;
        if (Build.VERSION.SDK_INT >= 31) {
            SmsManager sms = context.getSystemService(SmsManager.class);
            if (sms == null) throw new UnsupportedOperationException("No SMS on this device");
            return known ? sms.createForSubscriptionId(sub) : sms;
        }
        return known ? SmsManager.getSmsManagerForSubscriptionId(sub) : SmsManager.getDefault();
    }
}
