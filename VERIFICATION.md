# Verification • INNOVISION 2

## Completed in the build environment

- Node 24.24.0, TypeScript and Vite production build succeeded. The Three.js bundle exceeds Vite's 500 kB advisory threshold. Reduced effects skips environment lighting and shadows. No frame-rate benchmark on a physical Windows laptop was performed.
- All eight automated tests passed with npm test. They cover serial framing and validation, stale echoes, mount isolation, profile fitting, road motion including zero and unavailable speed, directory categorization, service failure and dispatch state transitions using stubs.
- Headless Chromium at 1366 × 768 with software WebGL opened Drive without hardware. Checked Driver, Exterior and the close-echo inset. Exercised tabs, QR generation, wrong and reused codes, phone revocation and incident deduplication. Injected location packets at 35 km/h and zero. A 12-second-old fix suppressed speed and a later fresh fix restored it.
- A browser serial fixture exercised live gating, disconnect during collection, reconnect, three reference captures and a fourth independent measurement. Checked corrected distance changing from 1.60 to 0.50 m, stale stream and unplug. These are protocol tests with synthetic measurements and do not establish physical accuracy.
- The Android application was compiled with Kotlin, Android API 35, ZXing 3.5.3 and Android SDK build tools. The packaged APK uses a local signing key and passed apksigner v2 and v3 verification. Package iv.connect.live2, version 2.0, minimum SDK 26. The scanner uses Android's legacy camera API, which produced a deprecation warning.
- On a desktop JVM, ZXing decoded the generated QR image. The compiled Kotlin networking function rejected a mismatched certificate fingerprint, connected with the correct pin, paired and submitted authenticated phone data and a local-only manual SOS. This was a loopback integration check. The Android UI and camera were not executed.
- A local HTTP fixture emulating Overpass returned five categories to the authenticated phone endpoint. Checked probe mirroring, expiry and stop sharing. External maps and live location feeds were blocked or stubbed for browser verification. No emergency service or actual dispatch partner was contacted.

## Remaining physical checks

1. On your own Wi-Fi, open the dashboard on a Windows laptop, scan the QR with Android, grant precise location and check the phone model and status. Test phone locking, stopping, temporary Wi-Fi loss, reconnection and revocation while stationary.
2. Test GNSS outdoors. Compare against independent vehicle instrumentation with a passenger observing. Do not operate the interface while driving. Confirm updates stop on permission loss and disconnection.
3. Verify your sensor model, supply, mounting geometry, beam and usable range on a bench. Check known flat-target distances, lost echoes, disconnection and the independent buzzer. The minimal three-part setup has no motion sensor or physical emergency buttons.
4. Confirm local service listings with their operators. Test dispatch exclusively with an approved partner sandbox and test recipients. Keep automatic impact delivery disabled. Never rely on this prototype for emergency assistance.

APK SHA-256

`af290085505d40d846a031a32cfaeb7cba982c0a84d6b93135e10084902e1a57`
