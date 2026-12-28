package com.knowmybike.safety;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Before;
import org.junit.Test;

public class CrashDetectorTest {

    private CrashDetector detector;
    private long now;

    @Before
    public void setUp() {
        detector = new CrashDetector(4);
        now = 1_000_000;
    }

    /** Feeds one GPS fix a second (none if kmh is negative) and 100 motion readings a second. */
    private int run(int seconds, double kmh, double shake) {
        int crashes = 0;
        for (int s = 0; s < seconds; s++) {
            if (kmh >= 0) detector.onSpeed(now, kmh);
            for (int i = 0; i < 100; i++) {
                now += 10;
                double g = 1 + shake * Math.sin(i * 1.3);
                if (detector.onAccel(now, g)) crashes++;
            }
        }
        return crashes;
    }

    private void hit(double g) {
        now += 10;
        assertFalse(detector.onAccel(now, g));
    }

    @Test
    public void crashAtSpeedIsDetectedOnce() {
        run(60, 50, 0.5);
        hit(7);
        run(1, 30, 1.5); // GPS speed lags behind
        assertEquals(1, run(60, 0, 0.02));
    }

    @Test
    public void crashWithGpsLostIsDetectedWhenPhoneLiesStill() {
        run(60, 50, 0.5);
        hit(7);
        assertEquals(1, run(20, -1, 0.02));
    }

    @Test
    public void tunnelPotholeWithoutGpsIsIgnoredWhileShaking() {
        run(60, 50, 0.5);
        hit(5);
        assertEquals(0, run(40, -1, 0.5));
    }

    @Test
    public void potholeIsIgnored() {
        run(60, 50, 0.5);
        hit(6);
        assertEquals(0, run(60, 45, 0.5));
    }

    @Test
    public void normalStopLongAfterPotholeIsIgnored() {
        run(60, 50, 0.5);
        hit(6);
        run(5, 45, 0.5);
        assertEquals(0, run(60, 0, 0.02));
    }

    @Test
    public void slowRollToAStopAfterABumpIsIgnored() {
        run(60, 40, 0.5);
        hit(5);
        run(12, 10, 0.4);
        assertEquals(0, run(60, 0, 0.02));
    }

    @Test
    public void droppedPhoneWhileParkedIsIgnored() {
        run(60, 0, 0.02);
        hit(12);
        assertEquals(0, run(60, 0, 0.02));
    }

    @Test
    public void hardBrakingWithoutImpactIsIgnored() {
        run(60, 60, 0.5);
        run(3, 25, 1.2);
        assertEquals(0, run(60, 0, 0.02));
    }

    @Test
    public void detectsASecondCrashLater() {
        run(30, 50, 0.5);
        hit(7);
        assertEquals(1, run(20, 0, 0.02));
        run(30, 50, 0.5);
        hit(7);
        assertTrue(run(20, 0, 0.02) == 1);
    }

    @Test
    public void messageFitsTwoTextsAndHasAPlainMapLink() {
        String text = SosMessage.alert("Asha Kumar", true, SosMessage.location(12.9716, -77.5946, 12.4f, 0));
        assertTrue(text, text.contains("https://maps.google.com/?q=12.97160,-77.59460"));
        assertTrue(text, text.length() <= 306);
        assertTrue(text, text.chars().allMatch(c -> c < 128));
    }
}
