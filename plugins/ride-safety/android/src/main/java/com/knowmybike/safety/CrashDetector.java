package com.knowmybike.safety;

/**
 * Decides whether a hard knock was a crash. Plain Java with no Android
 * classes, so it can be tested on any computer.
 *
 * A crash needs all three of:
 *  1. the bike was moving at riding speed just before,
 *  2. a hard impact on the motion sensor,
 *  3. the bike stopped soon after, and stayed stopped.
 *
 * Potholes fail (3) because the ride goes on. A dropped phone fails (1).
 * Hard braking fails (2).
 */
public class CrashDetector {

    static final double RIDING_KMH = 20;
    static final double STOPPED_KMH = 5;
    static final double STILL_RIDING_KMH = 15;

    /** How recently riding speed must have been seen. Allows for GPS lag. */
    static final long RIDING_WINDOW_MS = 12_000;
    /** GPS speed lags, so fixes right after the impact are ignored. */
    static final long SETTLE_MS = 1_500;
    /** The bike must have stopped within this time of the impact... */
    static final long STOP_WITHIN_MS = 10_000;
    /** ...and stay stopped for this long. */
    static final long STOPPED_FOR_MS = 3_000;
    /** With no GPS after the impact, the phone must lie still this long. */
    static final long STILL_FOR_MS = 5_000;
    static final long GIVE_UP_MS = 25_000;
    /** Change in g between readings that still counts as lying still. */
    static final double STILL_G = 0.15;

    private static final long NEVER = Long.MIN_VALUE / 2;

    private final double impactG;

    private long ridingAt = NEVER;
    private long impactAt = NEVER;
    private long stoppedSince = NEVER;
    private long movedAt = NEVER;
    private boolean gpsSinceImpact;
    private double restG = 1;

    public CrashDetector(double impactG) {
        this.impactG = impactG;
    }

    public void onSpeed(long now, double kmh) {
        if (impactAt == NEVER) {
            if (kmh >= RIDING_KMH) ridingAt = now;
            return;
        }
        if (now - impactAt < SETTLE_MS) return;

        gpsSinceImpact = true;
        if (kmh >= STILL_RIDING_KMH) {
            clearImpact();
            if (kmh >= RIDING_KMH) ridingAt = now;
        } else if (kmh < STOPPED_KMH) {
            if (stoppedSince == NEVER) stoppedSince = now;
        } else {
            stoppedSince = NEVER;
        }
    }

    /** @return true once, at the moment a crash is confirmed. */
    public boolean onAccel(long now, double g) {
        if (impactAt == NEVER) {
            if (g >= impactG && now - ridingAt <= RIDING_WINDOW_MS) {
                impactAt = now;
                movedAt = now;
                stoppedSince = NEVER;
                gpsSinceImpact = false;
                restG = g;
            }
            return false;
        }

        // restG follows the readings slowly, so a phone that is still being
        // thrown about keeps differing from it.
        if (Math.abs(g - restG) > STILL_G) movedAt = now;
        restG += (g - restG) * 0.1;

        boolean stoppedByGps = stoppedSince != NEVER
            && stoppedSince - impactAt <= STOP_WITHIN_MS
            && now - stoppedSince >= STOPPED_FOR_MS;
        boolean stoppedWithoutGps = !gpsSinceImpact && now - movedAt >= STILL_FOR_MS;

        if (stoppedByGps || stoppedWithoutGps) {
            reset();
            return true;
        }
        if (now - impactAt > GIVE_UP_MS) clearImpact();
        return false;
    }

    public void reset() {
        clearImpact();
        ridingAt = NEVER;
    }

    private void clearImpact() {
        impactAt = NEVER;
        stoppedSince = NEVER;
        gpsSinceImpact = false;
    }
}
