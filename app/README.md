# JaundiceScreen app

The React Native (Android-first) mobile app. A user takes or uploads a photo of a newborn's skin,
the app sends it to the JaundiceScreen API, and shows **"Jaundice detected"** or
**"No jaundice detected"** with signs to look for, next steps and danger signs.
If the server rejects the photo (too dark, blurry, not enough skin), the app asks for another one.

## Screens
| Screen | What it does |
|---|---|
| Home | Take a photo or Upload a photo, plus tips for a clear photo |
| Camera | In-app camera with shutter and close |
| Your photo | Preview, **Check for jaundice**, Retake / Choose a different photo; shows "Checking…", errors and "Please take another photo" |
| Result | Red or green result, signs of jaundice / healthy skin, what to do, danger signs, Scan again, Upload another photo |

All screen code is in `App.tsx`. The API client is in `src/api/`.

## Folder layout
```
app/
├── App.tsx                 # all screens and navigation
├── src/
│   ├── api/analyzeImage.ts # POST /predict, GET /health, timeouts, error messages
│   ├── api/useScan.ts      # loading / result / error state for one check
│   ├── config.example.ts   # template, committed
│   └── config.ts           # your real API_URL + API_KEY, git-ignored (create it yourself)
├── scripts/test-predict.js # check the server from the terminal
├── android/  ios/          # native projects
└── __tests__/
```

## Setup (first time)
Requirements: Node 20+, JDK 17, Android Studio with an emulator (an x86_64 image is fine).

```powershell
cd app
npm ci
copy src\config.example.ts src\config.ts
```
Then open `src/config.ts` and set:
- `API_URL`: the `https://….trycloudflare.com` URL printed by the Kaggle serving notebook
- `API_KEY`: the same value as the `API_KEY` secret in Kaggle

Build and install the app on the emulator once (about 25 minutes the first time):
```powershell
npx react-native run-android
```
You only need to build again after adding a **native** library. Code and config changes reload
through Metro.

## Running it day to day
Use three terminals:

```powershell
# 1. emulator (the -camera-back webcam0 flag uses your laptop webcam as the phone camera)
& $env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe -avd <your_avd> -camera-back webcam0

# 2. Metro (the JavaScript server); --max-workers 2 uses less memory
cd app
npx react-native start --max-workers 2

# 3. connect the emulator to Metro and open the app
adb reverse tcp:8081 tcp:8081
adb shell monkey -p com.jaundicescreen -c android.intent.category.LAUNCHER 1
```

To put test photos in the emulator's gallery:
```powershell
adb push photo.jpg /sdcard/Pictures/
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/photo.jpg
```
Or drag an image file onto the emulator window.

## Check the server without the app
```powershell
node scripts/test-predict.js "path\to\photo.jpg"                       # uses src/config.ts
node scripts/test-predict.js photo.jpg https://xxxx.trycloudflare.com <key>
```
It prints the `/health` and `/predict` answers. A wrong or missing key gives `401 Invalid API key`.
The first scan after the server starts takes about 30 seconds; later ones take a few seconds.

## Troubleshooting
| Problem | Fix |
|---|---|
| "Couldn't reach the server" | The Kaggle session ended or the URL changed. Restart the serving notebook and update `API_URL` |
| Stuck on "Downloading…%" | `adb shell am force-stop com.jaundicescreen`, then open the app again |
| "Fast Refresh disconnected" | Press **r** in the Metro terminal, or **R R** in the emulator. Scanning still works |
| "System UI isn't responding" | Click **Wait**, never "Close app". Usually the laptop is low on memory: close other programs |
| Emulator window off screen | Close it with the side toolbar's ×; it reopens at the last position and size |
| Metro: port 8081 in use | An old Metro is still running. Close its terminal or end the `node` process |

## Notes
- Photos are sent to the server and never saved by the app.
- `API_KEY` ends up inside the built app, so it only keeps casual strangers out. Never commit
  `src/config.ts`.
- Lint (`npm run lint`) currently fails because of a missing dev dependency; the type-check
  (`npx tsc --noEmit`) and tests (`npx jest`) are the checks to run before a pull request.
