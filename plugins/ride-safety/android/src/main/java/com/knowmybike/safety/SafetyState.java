package com.knowmybike.safety;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.List;

/**
 * What is happening right now, shared between the service and the app's
 * screens. Lives as long as the app's process. Main thread only.
 */
final class SafetyState {

    static final String IDLE = "idle";
    static final String COUNTDOWN = "countdown";
    static final String SENDING = "sending";
    static final String SENT = "sent";
    static final String FAILED = "failed";
    /** The app may not send texts itself: offer the phone's own SMS app. */
    static final String MANUAL = "manual";

    static class Recipient {
        final String name;
        final String phone;
        String status = SmsQueue.SENDING;

        Recipient(String name, String phone) {
            this.name = name;
            this.phone = phone;
        }
    }

    interface Listener {
        void onChange();
    }

    static String phase = IDLE;
    static boolean crash;
    static String sosId = "";
    static long deadline;
    /** Whether the texts and the call can go out without a tap. */
    static boolean willText;
    static boolean willCall;
    /** "", "calling" or "failed". */
    static String callStatus = "";
    static boolean guard;
    static boolean safeSent;
    static String message = "";
    static boolean hasFix;
    static double lat;
    static double lng;
    static float accuracy;
    static long fixAt;
    static final List<Recipient> recipients = new ArrayList<>();
    static Listener listener;

    private SafetyState() {}

    static boolean sosActive() {
        return phase.equals(COUNTDOWN) || phase.equals(SENDING);
    }

    static void changed() {
        if (listener != null) listener.onChange();
    }

    static JSObject toJson() {
        JSObject o = new JSObject();
        o.put("phase", phase);
        o.put("reason", crash ? "crash" : "manual");
        o.put("sosId", sosId);
        o.put("deadline", deadline);
        o.put("guard", guard);
        o.put("willText", willText);
        o.put("willCall", willCall);
        o.put("callStatus", callStatus);
        o.put("safeSent", safeSent);
        o.put("message", message);
        if (hasFix) {
            JSObject fix = new JSObject();
            fix.put("lat", lat);
            fix.put("lng", lng);
            fix.put("accuracy", (double) accuracy);
            fix.put("at", fixAt);
            o.put("location", fix);
        }
        JSArray list = new JSArray();
        for (Recipient r : recipients) {
            JSObject item = new JSObject();
            item.put("name", r.name);
            item.put("phone", r.phone);
            item.put("status", r.status);
            list.put(item);
        }
        o.put("recipients", list);
        return o;
    }
}
