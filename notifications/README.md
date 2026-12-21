# Dayflow

Daily planner and productivity tracker for Android. Planner data syncs to Supabase after sign-in. Screen-time usage stays on the device.

## Features

- Today dashboard with progress, grouped tasks, and a floating add button
- Task create, edit, complete, skip, reschedule, and delete
- Recurring tasks that keep historical occurrences
- Real local Android notifications with Expo Notifications
- Automatic missed-task detection on launch, resume, and while the app is active
- Monthly calendar
- Daily, weekly, and monthly analytics from SQLite records
- Screen time from Android UsageStatsManager and iOS Screen Time (iOS 26.4+), stored locally in SQLite
- End-of-day review with local reflections
- Light, dark, and system themes
- Supabase Auth with Google sign-in and planner sync

## Requirements

- Node.js 22+
- npm
- Android Studio / emulator, or a physical Android device
- For a standalone APK: an Expo account and EAS CLI

## Run locally

```bash
cd notifications
npm install
npx expo start
```

Then open the project in Expo Go, or press `a` for Android.

Local notifications work in Expo Go. Screen time requires a development or preview build because it uses a custom native module. For the most reliable reminder behavior on a real device, use a development or preview build.

```bash
npx expo start --android
```

## Quality checks

```bash
npx tsc --noEmit
npx expo lint
npm test
```

## Build an Android APK

Install EAS CLI and sign in:

```bash
npm install -g eas-cli
eas login
```

Create a preview APK:

```bash
cd notifications
eas build -p android --profile preview
```

The `preview` profile in `eas.json` sets `android.buildType` to `apk`. When the build finishes, download the APK from the Expo dashboard or the URL printed by the CLI.

### Local release APK without EAS

Run these commands from `notifications/`. The repo root has no Expo `package.json`.

Gradle needs JDK 17 and the Android SDK. On macOS, Homebrew OpenJDK 17 is enough:

```bash
export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"

npx expo prebuild --platform android
cd android
./gradlew assembleRelease
```

The APK is written to `android/app/build/outputs/apk/release/`.

## Run on an iPhone

iOS screen time reads usage through `DeviceActivityData.activityData(filteredBy:using:)`, which needs iOS 26.4+, the Family Controls and Family Controls App and Website Usage capabilities, and a paid Apple Developer account. Apple only returns this data to development-signed builds, or to App Store installs on EU devices with an EU Apple Account. Ad hoc, TestFlight, and App Store builds also need Apple's approved Family Controls (Distribution) entitlement.

For personal use, connect the iPhone, turn on Developer Mode, and install a development-signed build from Xcode:

```bash
npx expo run:ios --device --configuration Release
```

Select your team under Signing & Capabilities in Xcode if signing fails. Then open Screen time in the app, tap Allow Screen Time access, and confirm with Face ID. iOS lets only one app hold Screen Time data access at a time.

## Architecture

- `src/app` — Expo Router screens and navigation
- `src/screens` — screen implementations
- `src/components` — reusable UI
- `src/database` — SQLite client, migrations, repositories
- `src/services` — notifications, usage sync, and app bootstrap
- `modules/usage-stats` — Kotlin UsageStatsManager and Swift Screen Time bridge
- `src/hooks`, `src/contexts`, `src/utils`, `src/types`, `src/constants`

## Data and reminders

- Tasks, categories, reviews, and settings are stored in `dayflow.db`
- Recurring series materialize dated occurrences and keep completed or missed history
- Pending tasks become missed after their end time, or start time if no end time is set
- Reminders are scheduled with `expo-notifications` and cancelled when a task is completed, skipped, or deleted
- On restart, the app reloads SQLite data, reconciles missed tasks, and reschedules upcoming reminders
- Screen time requires Android Usage Access or iOS Screen Time access. Daily aggregates stay in SQLite and are never uploaded
