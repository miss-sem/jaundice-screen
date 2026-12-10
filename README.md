# JaundiceScreen

AI-assisted newborn jaundice screening from smartphone photos.

A parent or health worker takes or uploads a photo of a newborn's skin. The app sends it to
a fine-tuned MedGemma model, which checks whether the photo is usable and then answers
**"Jaundice detected"** or **"No jaundice detected"**, followed by clear next steps.

> **Screening aid, not a diagnosis.** JaundiceScreen is a student research prototype. It can
> miss jaundice and can flag healthy babies. A health worker must confirm every result, and a
> baby who is very sleepy, not feeding, or yellow in the first 24 hours needs care immediately.

## Contents
- [How it works](#how-it-works)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [The model](#the-model)
- [Data](#data)
- [Known limitations](#known-limitations)
- [Privacy and safety](#privacy-and-safety)
- [Contributing](#contributing)
- [Team](#team)

## How it works

```
Mobile app ──photo──▶ Cloudflare tunnel ──▶ FastAPI server on a Kaggle GPU
(React Native)                                │ 1. photo checks: size, light, blur, enough skin
                                              │ 2. MedGemma-4B + LoRA adapter → P(jaundice)
     ◀──── {"status":"ok","label":"Jaundice"} │ 3. compare with the tuned threshold
     ◀──── {"status":"rejected","message":…}  ▼
```

1. **App** (`app/`): screens for taking or uploading a photo, the preview, and the result with
   signs to look for, next steps and danger signs.
2. **Server** (inside `ml/notebooks/02_serve_on_kaggle.ipynb`): a FastAPI service protected by an
   API key. It runs on a Kaggle GPU and is exposed through a Cloudflare quick tunnel.
3. **Model** (`ml/`): Google's MedGemma-4B, fine-tuned with a LoRA adapter (Unsloth, 4-bit),
   published to Hugging Face with its preprocessing code and threshold.

More detail: [docs/architecture.md](docs/architecture.md) and [docs/api.md](docs/api.md).

## Repository layout

| Folder | What's inside | Main owner |
|---|---|---|
| `app/` | React Native app (Android first) | App developer |
| `ml/data/raw/` | Original dataset images | Model trainer |
| `ml/data/preprocess/` | Preprocessing code and the preprocessed images | Model trainer |
| `ml/notebooks/` | Kaggle notebooks: train, evaluate and publish; serve | Model trainer |
| `docs/` | Architecture, API format, server guide, model card | Both |

## Getting started

### 1. Start the model server (Kaggle)
1. Open `ml/notebooks/02_serve_on_kaggle.ipynb` on Kaggle with a **GPU** accelerator.
2. Add `API_KEY` (and `HF_TOKEN` if the model repo is private) under **Add-ons → Secrets**.
3. **Restart & Clear Cell Outputs**, then run the cells top to bottom.
4. Check that the output shows `Server is checking the API key: True` and copy the
   `https://….trycloudflare.com` URL. Leave the keep-alive cell running.

The URL changes every session. See [docs/running-the-server.md](docs/running-the-server.md).

### 2. Run the app (Windows + Android emulator)
Requirements: Node 20+, Android Studio with an emulator, and JDK 17.

```powershell
cd app
npm ci
copy src\config.example.ts src\config.ts   # then set API_URL and API_KEY

# terminal 1: emulator
& $env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe -avd <your_avd> -camera-back webcam0
# terminal 2: Metro
npx react-native start
# terminal 3: first time only, build and install (about 25 min)
npx react-native run-android
```

After the first install, open the app from the emulator. Code and config changes reload without
a rebuild. More detail and troubleshooting are in [app/README.md](app/README.md).

### 3. Check the connection without the app
```powershell
node app/scripts/test-predict.js "path\to\photo.jpg"
```
This prints the `/health` and `/predict` answers. A wrong or missing key gives `401`.

## The model

| | |
|---|---|
| Base model | MedGemma-4B (`unsloth/medgemma-4b-it-unsloth-bnb-4bit`) |
| Fine-tuning | LoRA adapter, Unsloth, 4-bit |
| Published at | Hugging Face `Anastasia10/jaundice-medgemma-lora` |
| Output | P(jaundice), turned into a label with a threshold tuned on the validation set |
| Results | See [docs/model-card.md](docs/model-card.md), updated after every training run |

The preprocessing code (`ml/data/preprocess/preprocess.py`) is uploaded with each model
version, so the server always uses the same preprocessing the model was trained with.

## Data
- Source: _dataset name, link and licence: fill in from `ml/data/raw/README.md`_
- Classes: `jaundice/`, `normal/`
- The original images are in `ml/data/raw/` and the preprocessed ones in
  `ml/data/preprocess/images/`. They are committed because this repo is **private**: keep it
  private, since git history would expose the photos even if they were deleted later.
- Training, validation and test sets should be split by baby, not by photo, so the same baby
  never appears in more than one set.

## Known limitations
- Tested mainly on dataset-style photos. On real-world internet photos it has rejected or
  missed clearly jaundiced babies (see the model card).
- Strongly yellow skin can fail the "enough skin" photo check.
- The server runs only while a Kaggle session is open. The tunnel URL changes each session, and
  the first scan after start-up takes about 30 seconds.
- Results across different skin tones have not been evaluated yet.

## Privacy and safety
- Photos are processed in memory on the server and never saved. The app does not store them.
- Dataset images are kept only in this private repo. No model weights, API keys or tokens are
  committed.
- The app shows a screening disclaimer and danger signs with every result.

## Contributing
1. Branch from `main`: `feature/…`, `fix/…` or `docs/…`.
2. Keep commits small, with messages in the imperative ("Add danger signs to result screen").
3. Open a pull request with what changed and how you tested it.
4. The other team member reviews it, then squash-merge it into `main`.
5. Never commit `app/src/config.ts`, model weights or keys.

## Team
| Name | Role |
|---|---|
| _name_ | App developer (React Native, integration) |
| _name_ | Model trainer (data, training, serving) |

Supervisor: _name_

## Acknowledgements
Google MedGemma, Unsloth, Hugging Face, Kaggle, and the dataset authors (_to fill in_).

## Licence
_To be decided with the supervisor._
