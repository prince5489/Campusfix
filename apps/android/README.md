# CampusFix for Android

This app opens https://mycampusfix.vercel.app/ as a Trusted Web Activity.
It uses the browser's login session and permission prompts for the camera and
microphone. Install a current version of Chrome on Android. A browser that
cannot verify the app may display the address bar. Most features require a
network connection. Existing offline draft support comes from the website.

## Build a signed APK

Use JDK 17, Gradle 8.11.1 and Android SDK platform 36 with build tools 35.0.0.
Set ANDROID_HOME to the SDK directory. From the repository root run

```sh
gradle -p apps/android assembleRelease
```

The output is under `apps/android/build/outputs/apk/release/`. The build
expects the original signing key at `.local/android/campusfix.p12` (alias
`campusfix`) and its password in `.local/android/signing.pass`. Keep secure
backups of both outside Git. Increment versionCode for each update.

The public certificate fingerprint in
`apps/web/public/.well-known/assetlinks.json` must match the installed APK.
If you use Play App Signing, add the Play distribution certificate fingerprint
before releasing through the store. Keep the package name unchanged.
