package com.knowmybike.safety;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the service needs to act alone: who to text, and how sensitive to be.
 * Saved on the phone so an SOS never waits for the web page or the internet.
 */
class SafetyConfig {

    static class Contact {
        final String name;
        final String phone;

        Contact(String name, String phone) {
            this.name = name;
            this.phone = phone;
        }
    }

    private static final String PREFS = "ride_safety";
    private static final String KEY = "config";

    String riderName = "";
    double impactG = 4;
    int crashCountdownSec = 30;
    /** Ring the first contact once the texts are on their way. */
    boolean autoCall = true;
    final List<Contact> contacts = new ArrayList<>();

    static void save(Context context, JSONObject json) {
        prefs(context).edit().putString(KEY, json.toString()).commit();
    }

    static void clear(Context context) {
        prefs(context).edit().remove(KEY).commit();
    }

    static SafetyConfig load(Context context) {
        SafetyConfig config = new SafetyConfig();
        try {
            JSONObject json = new JSONObject(prefs(context).getString(KEY, "{}"));
            config.riderName = json.optString("riderName", "");
            config.impactG = json.optDouble("impactG", 4);
            config.crashCountdownSec = json.optInt("crashCountdownSec", 30);
            config.autoCall = json.optBoolean("autoCall", true);
            JSONArray list = json.optJSONArray("contacts");
            for (int i = 0; list != null && i < list.length(); i++) {
                JSONObject c = list.getJSONObject(i);
                String phone = c.optString("phone", "");
                if (!phone.isEmpty()) config.contacts.add(new Contact(c.optString("name", phone), phone));
            }
        } catch (JSONException e) {
            // Unreadable settings are the same as no settings.
        }
        return config;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
