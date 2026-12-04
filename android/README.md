# Metal Guardian — Android app

Android wrapper for the Metal Guardian web app (same live site, same data). Adds what a browser cannot do:

- **Screen off par bhi chalti hai** — foreground service + wake lock; the web engine keeps analysing every few seconds.
- **Phone ki apni notification sound** — signals/urgent alerts (loud, ~15 s), market updates (normal). Sounds can be changed in
  Android Settings → Apps → Metal Guardian → Notifications.
- **Permanent "live monitoring" notification** with current price / market state; "Band karein" button stops it.
- Restarts after phone reboot.

Download: https://github.com/syedrahatalizaidi09-maker/metal-guardian/releases/latest/download/MetalGuardian.apk

Build: GitHub Actions → "Build Android app" (runs automatically when files in `android/` change).
