# Model card: JaundiceScreen classifier

Update this page after every training run.

## Model
| | |
|---|---|
| Hugging Face repo | `Anastasia10/jaundice-medgemma-lora` |
| Base model | `unsloth/medgemma-4b-it-unsloth-bnb-4bit` (MedGemma-4B, 4-bit) |
| Method | LoRA fine-tuning with Unsloth |
| Input | One photo, preprocessed to 896 × 896 by `ml/data/preprocess/preprocess.py` |
| Output | P(jaundice) from the first answer token ("Normal" vs "Jaundice") |
| Decision threshold | 0.0164 (tuned on the validation set) |
| Prompt | "Classify the provided newborn image into exactly one of these two classes: Normal or Jaundice. Reply with only the class name: Normal or Jaundice." |

## Intended use
Screening aid for parents and health workers: flag babies who should see a health worker.
**Not a diagnosis.** It must never replace a bilirubin test or a clinical examination.

## Results (current published version)
Taken from `inference_config.json` in the Hugging Face repo. Test set: 116 images.

| Metric | Value |
|---|---|
| Validation AUC (best epoch, 3 of 6) | 0.886 |
| Test AUC | 0.845 |
| Test sensitivity at the tuned threshold | 0.677 |
| Test specificity at the tuned threshold | 0.788 |
| Test precision at the tuned threshold | 0.539 |
| Test F1 / macro F1 at the tuned threshold | 0.600 / 0.714 |
| Baseline: colour features only, test AUC | 0.550 |
| Baseline: lighting features only, test AUC | 0.620 |

At the tuned threshold the model misses about 1 in 3 jaundice cases in the test set. For
screening, where a missed case is the worse error, the threshold choice should be revisited.

Validation AUC by epoch: 0.778, 0.859, 0.886, 0.850, 0.884, 0.879.

## Data
See [../ml/data/raw/README.md](../ml/data/raw/README.md). Mostly whole-baby NICU photos.
_Fill in: dataset source, class counts, how the train / validation / test split was made
(it should be by baby, not by photo)._

## Known failures (from app testing)
- **Real-world photos:** two clearly jaundiced babies from internet photos were handled wrongly.
  One was labelled Normal; the other, very yellow, was rejected as `not_enough_skin`.
- **Very yellow skin rejected by the photo check:** the skin colour rule accepts hues up to 19
  (OpenCV 0–179 scale); strongly yellow skin falls outside it.
- **Skin-coloured objects** (wood, beige walls) can pass the cheap photo check; the optional
  MedGemma check (`VLM_GATE=1`) is meant to catch these but is currently off.
- **Version history:** earlier versions gave the same label to every test photo (first all
  "Jaundice", later all "Normal"). Always check a new version on labelled photos before a demo.
- **Not yet evaluated:** performance across skin tones, lighting conditions and phone cameras.

## Next steps
- Evaluate on a held-out set of real-world photos, including severe cases.
- Report results by skin tone where the data allows.
- Revisit the skin hue limit in `preprocess_config.json` (`skin.h_max`) and re-test the gate.
- Add a model version string to the `/health` response.
