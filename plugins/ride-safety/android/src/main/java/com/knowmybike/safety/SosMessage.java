package com.knowmybike.safety;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * The words of each text message. Our own wording stays plain ASCII: one
 * special character would cut the size of an SMS part from 160 letters to 70.
 */
final class SosMessage {

    private SosMessage() {}

    static String alert(String name, boolean crash, String location) {
        String who = who(name);
        String what = crash
            ? "SOS! " + who + " may have had a bike crash and is not responding."
            : "SOS! " + who + " needs help.";
        return what + " " + location + " Sent by Know My Bike.";
    }

    static String locationUpdate(String name, String location) {
        return "SOS update for " + who(name) + ". " + location;
    }

    static String safe(String name) {
        return who(name) + " is OK now. Please ignore the earlier SOS. Sent by Know My Bike.";
    }

    static String test(String name) {
        return "This is only a test. " + who(name)
            + " added you as an emergency contact in Know My Bike. No action needed.";
    }

    static String location(double lat, double lng, float accuracyM, long atMs) {
        // Locale.US: other locales can write 12,97 or non-Latin digits,
        // which would break the map link.
        return String.format(
            Locale.US,
            "Location at %s (within %d m): https://maps.google.com/?q=%.5f,%.5f",
            new SimpleDateFormat("h:mm a, d MMM", Locale.US).format(new Date(atMs)),
            Math.max(1, Math.round(accuracyM)),
            lat,
            lng
        );
    }

    static String noLocation() {
        return "Location not available yet. Please call.";
    }

    private static String who(String name) {
        return name == null || name.trim().isEmpty() ? "A rider" : name.trim();
    }
}
