# SmartBazar Android

Android 8.0+ app connected to your existing Vercel website and Supabase backend. The same mobile-responsive UI, Bangla/English translations, roles, meal planner, online recipe reviews, products and orders load from your website. No private database, credentials or second data copy are bundled. Internet is required.

## Get your APK without Android Studio

1. Open the existing `quayum-ahnaf/SuperShop` repository on GitHub.
2. Open **Actions → Build Android APK**. The build starts when the Android source changes; you can also select **Run workflow**.
3. Wait for the green check. Open that successful run, then download **SmartBazar-Android-APK** under **Artifacts**.
4. Extract the downloaded artifact ZIP. Copy `SmartBazar-Android.apk` to your phone and open it. Android may ask you to allow installation from that browser/file manager. Grant it only for the APK you built.
5. Launch **SmartBazar**. It connects to `https://super-shop-dxpr.vercel.app` automatically.
6. Sign in with the same store account as on the website/desktop.

Use the app menu's **Change server** option if your production website address changes. Enter the **Vercel website URL**, not the Supabase project URL, database password or connection string. No repository secrets are needed to build this Android app.

## What is included

- Server connection screen with HTTPS validation and `/health` compatibility check.
- Persistent cookies and web storage for login/language preferences. Session expiration still follows the website's rules.
- Same shared recipes, products, orders and inventory; the deployed website refreshes visible data approximately every ten seconds.
- Camera permission handling for the website's barcode scanner. Scanner availability depends on Android System WebView; manual barcode entry remains available.
- Product image selection from the Android file picker.
- Print / Save PDF through Android's system print dialog, including the website's receipt button and the app menu.
- CSV report export using Android's Save dialog, with a 5 MB limit. Choose a smaller reporting period for larger exports.
- Native menu: Change server, Print / Save PDF, Open in browser; reload button and network-error feedback.

WebView is supplied by Android. Keep **Android System WebView/Chrome** up to date. Some general downloads or new-window links may need **Open in browser**; that browser has its own login session. This app does not queue orders offline or automatically merge old offline desktop data.

## Verify all three clients

1. Connect website, desktop and Android to the same production website address.
2. In website Admin, change a product price or add a recipe.
3. Check the Android and desktop views after about ten seconds.
4. Place a test order in Android and confirm that website Admin sees it and stock availability changes.

Phone and desktop login sessions are separate. The server database is shared. Clearing/reinstalling the app removes local login/settings, but not store records in Supabase.

## Build and signing details

The GitHub workflow uses JDK 17, Gradle 8.11.1, Android Gradle Plugin 8.9.2 and Android SDK 35. It runs Java unit tests, bridge tests and Android lint before uploading the APK. No SDK or IDE is downloaded on your PC.

This is a **development-signed APK for direct installation/testing**, not a Google Play release. GitHub caches the development signing key to allow updates, but caches can expire. If Android reports an incompatible update, uninstall the previous build and install the new APK, then sign in again. Do not use a debug key for a Play Store release. A production release needs your own retained signing key, current Play requirements and release build configuration.

The ZIP contains source, not a prebuilt APK. Native compilation and lint run on GitHub. Bridge tests were run during preparation; hardware camera/printing and physical-device behavior still need testing on your phone.

If you already have JDK 17, Android SDK 35 and Gradle 8.11.1 locally, `gradle testDebugUnitTest lintDebug assembleDebug` builds the same development APK. The Gradle wrapper binary is intentionally not needed by this project: CI installs the pinned Gradle distribution using setup-gradle.

## Troubleshooting

- **No workflow:** ensure `.github/workflows/android.yml` is on the default branch.
- **Cannot connect:** use the stable HTTPS production URL, check Internet, and open `/health` in your phone browser. A Vercel-protected preview is not a public store URL.
- **Login/stock errors:** check the website directly; the mobile app uses the same backend.
- **Camera unavailable:** allow Camera in Android settings, update WebView, or enter the barcode manually.
- **Build failed:** open the red Actions step and read its error. No APK is uploaded unless build/tests/lint finish successfully.
