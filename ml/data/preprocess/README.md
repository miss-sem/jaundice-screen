# Preprocessing

`preprocess.py` turns any photo (dataset image or app upload) into the 896 × 896 image the model
expects, and decides whether an uploaded photo is usable at all. Settings are in
`preprocess_config.json`. This is the **master copy**: the training notebook uploads both files to
Hugging Face with each model version, and the server downloads them from there.

`images/` holds the preprocessed output in the same `jaundice/` and `normal/` layout as `../raw/`,
committed to this private repo along with `manifest.csv` and `dataset_info.json`.

## Pipeline (`preprocess(img, cfg)`)
1. Fix phone rotation (EXIF) and convert to RGB.
2. Find skin pixels with colour rules (YCrCb + HSV) on a small copy.
3. Crop to the skin (`crop_mode`: `skin_window`, `skin_box` or `none`). If there is too little
   skin, or the photo is already mostly skin, the whole photo is used.
4. Resize to 896 × 896 (padding with grey if needed).
5. Optional white balance from the white sheets (never from skin).
6. Optional denoise, then lighting fixes on the **brightness channel only** (gain + CLAHE).
   Colour is untouched, so the yellow tint that signals jaundice is preserved.

## Upload checks (`check_image(img, cfg)`, server only)
Run before the model, because the classifier always answers Normal or Jaundice, even for a car.

| Reason | Rule (from `gate` in the config) | Message shown in the app |
|---|---|---|
| `too_small` | shorter side < 200 px | "This photo is too small…" |
| `too_dark` | mean lightness < 35 | "This photo is too dark…" |
| `too_bright` | mean lightness > 235 | "This photo is too bright…" |
| `not_enough_skin` | skin-coloured area < 8% | "We could not find enough of your baby's skin…" |
| `too_blurry` | Laplacian variance < 12 | "This photo is blurry…" |

Known weakness: the skin rule only accepts hues up to 19 (OpenCV 0–179 scale), so **strongly
yellow skin can be rejected as `not_enough_skin`**. It also cannot tell skin from skin-coloured
objects (a wooden table); the server's optional MedGemma check (`VLM_GATE=1`) is meant for that.

## Using it
```python
import json
from data.preprocess.preprocess import load_rgb, preprocess, check_image

cfg = json.load(open("data/preprocess/preprocess_config.json"))
img = load_rgb("data/raw/jaundice/example.jpg")
print(check_image(img, cfg))        # {'ok': True, 'reason': None, ...}
preprocess(img, cfg).save("data/preprocess/images/jaundice/example.jpg")
```
Run from the `ml/` folder. Needs `numpy`, `opencv-python` and `pillow`.
