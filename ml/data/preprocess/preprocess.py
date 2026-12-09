"""
preprocess.py: shared image preprocessing for JaundiceScreen (v2: skin-region cropping)
---------------------------------------------------------------------------------------
Used by (1) the preprocessing notebook, (2) the fine-tuning notebook and (3) the API server,
so training images and photos uploaded from the app go through exactly the same steps.

Why v2: the dataset photos are whole-baby NICU scenes (baby in any position or rotation, white
sheets, tubes, nappies, incubator walls), while the app asks parents for a close-up of bare skin.
Resizing the whole scene leaves the model to hunt for the skin by itself. v2 first finds the skin
and crops to it, so every training image is a consistently framed skin close-up.

Pipeline (each step can be switched off in the config):
  1. Fix phone-camera rotation (EXIF) and convert to 3-channel RGB.
  2. Find skin pixels (colour rules in YCrCb + HSV) on a small copy of the image.
  3. Crop to the skin (crop_mode):
       "skin_window" = a square window placed where skin is densest, window_frac of the frame
                       wide. Gives a tight, position-independent skin close-up. (default)
       "skin_box"    = square box around ALL the skin (whole body, tighter than the photo)
       "none"        = no cropping; the whole photo is padded/cropped to a square
     If too little skin is found, or the photo is already mostly skin, the whole photo is used.
  4. Resize to size x size (MedGemma's native input is 896 x 896).
  5. Optional reference white balance (illuminant estimated from white sheets, never from skin).
  6. Optional denoise, then lighting normalisation on the LUMINANCE channel only (LAB):
     gentle brightness gain, then CLAHE local contrast. Colour channels are untouched, so the
     yellow tint (the jaundice signal) is preserved.
  7. Optional mild sharpening.

Colour is never removed. Global gray-world white balance exists (white_balance) but is off by
default because on skin close-ups it can cancel the yellow cast we want to detect.
"""
import numpy as np
import cv2
from PIL import Image, ImageOps

DEFAULT_CFG = {
    "size": 896,
    # --- framing ---
    "crop_mode": "skin_window",      # "skin_window" | "skin_box" | "none"
    "window_frac": 0.60,             # skin_window: window side as a fraction of the shorter photo side
    "box_margin": 0.08,              # skin_box: extra margin around the skin
    "skin_min_frac": 0.03,           # less skin than this -> fall back to the whole photo
    "skin_fill_frac": 0.70,          # photo already this much skin -> no crop needed
    "skin_work_size": 320,           # skin detection runs on a copy with this long side
    "skin": {                        # colour rules (OpenCV scales: Cr/Cb 0-255, H 0-179, S/V 0-255)
        "cr": [143, 185], "cb": [77, 125], "s": [55, 200], "v_min": 45, "h_max": 19,
    },
    "resize_mode": "pad",            # how a NON-cropped photo becomes square: "pad" or "crop"
    "pad_color": [128, 128, 128],
    # --- colour / light ---
    "reference_white_balance": False,  # estimate light colour from white sheets (not skin)
    "wb_gain_range": [0.7, 1.4],
    "white_balance": False,          # gray-world; see warning above
    "denoise": False,                # light bilateral filter
    "luma_normalize": True,          # brightness gain on L channel only
    "luma_target": 140,              # target mean L (0-255 scale)
    "luma_tolerance": 20,            # photos already within +/- this of the target are left alone
    "luma_gain_range": [0.8, 1.3],
    "clahe": True,                   # local contrast on L channel only
    "clahe_clip": 1.5,
    "clahe_blend": 0.7,              # 1.0 = full CLAHE, 0.0 = none (gentler look)
    "clahe_grid": 8,
    "sharpen": False,
    # --- upload gate (used by the API only, never during training) ---
    "gate": {
        "min_side": 200,          # smaller photos are rejected
        "dark_max_L": 35,         # mean lightness below this = too dark
        "bright_min_L": 235,      # mean lightness above this = too bright
        "skin_min_frac": 0.08,    # less skin-coloured area than this = not a skin photo
        "blur_min": 12.0,         # variance of the Laplacian (at <=512 px); below this = too blurry
    },
}


def get_cfg(overrides=None):
    cfg = {k: (dict(v) if isinstance(v, dict) else v) for k, v in DEFAULT_CFG.items()}
    for k, v in (overrides or {}).items():
        if isinstance(v, dict) and isinstance(cfg.get(k), dict):
            cfg[k].update(v)
        else:
            cfg[k] = v
    if cfg["resize_mode"] not in ("pad", "crop"):
        raise ValueError("resize_mode must be 'pad' or 'crop'")
    if cfg["crop_mode"] not in ("skin_window", "skin_box", "none"):
        raise ValueError("crop_mode must be 'skin_window', 'skin_box' or 'none'")
    return cfg


# ------------------------------------------------------------------ loading / basic geometry
def load_rgb(src):
    """Open a path or file-like object, apply EXIF rotation, return an RGB PIL image."""
    img = Image.open(src)
    img = ImageOps.exif_transpose(img)
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        bg = Image.new("RGB", rgba.size, (255, 255, 255))
        bg.paste(rgba, mask=rgba.split()[-1])
        return bg
    return img.convert("RGB")


def center_crop_square(img):
    w, h = img.size
    s = min(w, h)
    left, top = (w - s) // 2, (h - s) // 2
    return img.crop((left, top, left + s, top + s))


def resize_long_side(img, size):
    w, h = img.size
    scale = size / max(w, h)
    new_size = (max(1, round(w * scale)), max(1, round(h * scale)))
    resample = Image.LANCZOS if scale < 1 else Image.BICUBIC
    return img.resize(new_size, resample)


# ------------------------------------------------------------------------- skin finding
def skin_mask(arr, cfg):
    """arr: uint8 RGB. Returns a bool mask (True = skin-coloured pixel)."""
    s = cfg["skin"]
    ycc = cv2.cvtColor(arr, cv2.COLOR_RGB2YCrCb)
    cr, cb = ycc[..., 1], ycc[..., 2]
    hsv = cv2.cvtColor(arr, cv2.COLOR_RGB2HSV)
    h, sat, val = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    m = (cr >= s["cr"][0]) & (cr <= s["cr"][1]) & (cb >= s["cb"][0]) & (cb <= s["cb"][1])
    m &= (sat >= s["s"][0]) & (sat <= s["s"][1]) & (val >= s["v_min"])
    m &= (h <= s["h_max"]) | (h >= 170)
    m = m.astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))    # drop speckle
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))   # fill small holes
    return m.astype(bool)


def densest_window(mask, side):
    """Top-left (x, y) of the side x side window containing the most skin pixels."""
    h, w = mask.shape
    side = int(max(1, min(side, h, w)))
    ii = cv2.integral(mask.astype(np.uint8))
    sums = (ii[side:, side:] - ii[:-side, side:] - ii[side:, :-side] + ii[:-side, :-side]).astype(np.float64)
    ys, xs = np.nonzero(mask)
    cy, cx = (ys.mean(), xs.mean()) if len(ys) else (h / 2, w / 2)
    gy, gx = np.mgrid[0:sums.shape[0], 0:sums.shape[1]]
    dist = np.hypot(gy + side / 2 - cy, gx + side / 2 - cx)
    score = sums - 1e-3 * dist            # tiny pull towards the centre of the skin mass breaks ties
    y, x = np.unravel_index(np.argmax(score), score.shape)
    return int(x), int(y), side


def _square_box_around(x0, y0, x1, y1, margin, w, h):
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    side = max(x1 - x0, y1 - y0) * (1 + 2 * margin)
    side = min(side, w, h)
    left = min(max(cx - side / 2, 0), w - side)
    top = min(max(cy - side / 2, 0), h - side)
    return int(round(left)), int(round(top)), int(round(left + side)), int(round(top + side))


def smart_crop(img, cfg):
    """Crop to the skin. Returns (cropped PIL image, info dict)."""
    W, H = img.size
    info = {"crop_mode": cfg["crop_mode"], "skin_found": False, "skin_frac": 0.0,
            "box": (0, 0, W, H), "mask": None, "small_size": None, "reason": ""}
    if cfg["crop_mode"] == "none":
        info["reason"] = "crop_mode none"
        return img, info

    scale = min(1.0, cfg["skin_work_size"] / max(W, H))
    small = img.resize((max(1, round(W * scale)), max(1, round(H * scale))), Image.BILINEAR) if scale < 1 else img
    arr = np.array(small)
    m = skin_mask(arr, cfg)
    sh, sw = m.shape
    info.update(mask=m, small_size=(sw, sh), skin_frac=float(m.mean()))

    if info["skin_frac"] < cfg["skin_min_frac"]:
        info["reason"] = "too little skin found; used the whole photo"
        return img, info
    if info["skin_frac"] >= cfg["skin_fill_frac"]:
        info["skin_found"] = True
        info["reason"] = "photo is already mostly skin; no crop"
        return img, info

    if cfg["crop_mode"] == "skin_window":
        side = int(round(cfg["window_frac"] * min(sh, sw)))
        x, y, side = densest_window(m, side)
        x0, y0, x1, y1 = x, y, x + side, y + side
    else:  # skin_box: square around every sizeable skin region
        num, lab, stats, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
        total = float(m.sum())
        keep = [i for i in range(1, num) if stats[i, cv2.CC_STAT_AREA] >= 0.08 * total]
        ys, xs = np.nonzero(np.isin(lab, keep))
        x0, y0, x1, y1 = _square_box_around(xs.min(), ys.min(), xs.max() + 1, ys.max() + 1,
                                            cfg["box_margin"], sw, sh)

    fx, fy = W / sw, H / sh
    box = (int(round(x0 * fx)), int(round(y0 * fy)), int(round(x1 * fx)), int(round(y1 * fy)))
    info.update(skin_found=True, box=box, small_box=(x0, y0, x1, y1), reason="cropped to skin")
    return img.crop(box), info


# ------------------------------------------------------------------- colour and enhancement
def reference_white_gains(arr, skin, cfg):
    """Light colour estimated from bright, unsaturated, NON-skin pixels (white sheets). None if no reference."""
    hsv = cv2.cvtColor(arr, cv2.COLOR_RGB2HSV)
    ref = (hsv[..., 2] > 170) & (hsv[..., 2] < 250) & (hsv[..., 1] < 70) & (~skin)
    if ref.mean() < 0.02:
        return None
    means = arr[ref].astype(np.float64).mean(axis=0)
    gains = means.mean() / np.maximum(means, 1.0)
    return np.clip(gains, *cfg["wb_gain_range"])


def gray_world(arr):
    a = arr.astype(np.float32)
    means = a.reshape(-1, 3).mean(axis=0)
    gain = means.mean() / np.maximum(means, 1e-6)
    return np.clip(a * gain, 0, 255).astype(np.uint8)


def enhance(arr, cfg):
    """arr: uint8 RGB array. Returns enhanced uint8 RGB array."""
    out = arr
    if cfg["white_balance"]:
        out = gray_world(out)
    if cfg["denoise"]:
        out = cv2.bilateralFilter(out, 5, 25, 25)
    lab = cv2.cvtColor(out, cv2.COLOR_RGB2LAB)
    L = lab[..., 0]
    if cfg["luma_normalize"]:
        mean_L = float(L.mean())
        if abs(mean_L - cfg["luma_target"]) > cfg["luma_tolerance"]:
            lo, hi = cfg["luma_gain_range"]
            gain = float(np.clip(cfg["luma_target"] / max(mean_L, 1.0), lo, hi))
            L = np.clip(L.astype(np.float32) * gain, 0, 255).astype(np.uint8)
    if cfg["clahe"]:
        g = int(cfg["clahe_grid"])
        eq = cv2.createCLAHE(clipLimit=float(cfg["clahe_clip"]), tileGridSize=(g, g)).apply(L)
        b = float(cfg["clahe_blend"])
        L = np.clip(b * eq.astype(np.float32) + (1 - b) * L.astype(np.float32), 0, 255).astype(np.uint8)
    lab[..., 0] = L
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    if cfg["sharpen"]:
        blur = cv2.GaussianBlur(out, (0, 0), 1.2)
        out = cv2.addWeighted(out, 1.4, blur, -0.4, 0)
    return out


def colour_stats(img, mask=None):
    """Mean L, a*, b* (a*/b* centred on 0; b* > 0 = yellower). If a bool mask is given, only those pixels count."""
    arr = np.array(img.convert("RGB"))
    lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB).astype(np.float64)
    if mask is not None:
        if mask.shape != lab.shape[:2]:
            mask = cv2.resize(mask.astype(np.uint8), (lab.shape[1], lab.shape[0]), interpolation=cv2.INTER_NEAREST).astype(bool)
        if mask.sum() < 50:
            return {"L": float("nan"), "a": float("nan"), "b": float("nan")}
        lab = lab[mask]
    else:
        lab = lab.reshape(-1, 3)
    return {"L": float(lab[:, 0].mean()), "a": float(lab[:, 1].mean() - 128), "b": float(lab[:, 2].mean() - 128)}


def background_tint(img, mask, cfg=None):
    """b* of bright, unsaturated NON-skin pixels (sheets): shows the colour of the room light. NaN if none."""
    arr = np.array(img.convert("RGB"))
    hsv = cv2.cvtColor(arr, cv2.COLOR_RGB2HSV)
    if mask is None or mask.shape != arr.shape[:2]:
        mask = np.zeros(arr.shape[:2], bool) if mask is None else cv2.resize(
            mask.astype(np.uint8), (arr.shape[1], arr.shape[0]), interpolation=cv2.INTER_NEAREST).astype(bool)
    ref = (hsv[..., 2] > 170) & (hsv[..., 2] < 250) & (hsv[..., 1] < 70) & (~mask)
    if ref.mean() < 0.02:
        return float("nan")
    lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB)
    return float(lab[..., 2][ref].astype(np.float64).mean() - 128)


# -------------------------------------------------------------------------- main pipeline
def preprocess_debug(img, cfg=None):
    """Full pipeline. Returns a dict: final (square PIL), content (before padding), info (crop details)."""
    cfg = get_cfg(cfg)
    size = int(cfg["size"])
    img = img.convert("RGB")
    cropped, info = smart_crop(img, cfg)

    # light colour from white sheets, estimated on the WHOLE photo before cropping
    gains = None
    if cfg["reference_white_balance"] and info["mask"] is not None:
        scale = info["small_size"][0] / img.width
        small = img.resize(info["small_size"], Image.BILINEAR)
        gains = reference_white_gains(np.array(small), info["mask"], cfg)
    info["wb_gains"] = None if gains is None else [round(float(g), 3) for g in gains]

    if cropped.width == cropped.height:
        work = cropped.resize((size, size), Image.LANCZOS if cropped.width > size else Image.BICUBIC)
    else:
        work = cropped
        if cfg["resize_mode"] == "crop":
            work = center_crop_square(work)
        work = resize_long_side(work, size)

    arr = np.array(work)
    if gains is not None:
        arr = np.clip(arr.astype(np.float32) * gains, 0, 255).astype(np.uint8)
    content = Image.fromarray(enhance(arr, cfg))

    if content.size == (size, size):
        final = content
    else:
        final = Image.new("RGB", (size, size), tuple(cfg["pad_color"]))
        final.paste(content, ((size - content.width) // 2, (size - content.height) // 2))
    return {"final": final, "content": content, "info": info}


def preprocess_full(img, cfg=None):
    """Returns (final_square_image, content_before_padding), both PIL RGB."""
    r = preprocess_debug(img, cfg)
    return r["final"], r["content"]


def preprocess(img, cfg=None):
    """The one call used at inference time: PIL image in, model-ready PIL image out."""
    return preprocess_debug(img, cfg)["final"]


# ----------------------------------------------------------------------------- upload gate
GATE_MESSAGES = {
    "too_small": "This photo is too small. Please take it with the normal camera setting.",
    "too_dark": "This photo is too dark. Please take it in natural daylight, near a window.",
    "too_bright": "This photo is too bright. Please avoid flash and direct glare.",
    "not_enough_skin": "We could not find enough of your baby's skin in this photo. "
                       "Please take a clear close-up of your baby's bare skin in natural light.",
    "too_blurry": "This photo is blurry. Hold the phone steady and tap the screen to focus, then try again.",
    "not_baby_skin": "This does not look like a photo of a newborn baby's skin. "
                     "Please take a close-up photo of your baby's bare skin.",
}


def gate_result(reason, metrics):
    """A rejection (reason is a key of GATE_MESSAGES) or, with reason=None, an acceptance."""
    return {"ok": reason is None, "reason": reason,
            "message": None if reason is None else GATE_MESSAGES[reason], "metrics": metrics}


def check_image(img, cfg=None):
    """
    Cheap checks on an uploaded photo BEFORE it reaches the model: size, brightness, skin colour, blur.
    The classifier always answers Normal or Jaundice, so something has to reject wrong photos first.
    Cannot tell skin from skin-coloured objects (a wooden table, a beige wall); the API's optional
    MedGemma yes/no check covers those.
    """
    cfg = get_cfg(cfg)
    g = cfg["gate"]
    img = img.convert("RGB")
    W, H = img.size
    metrics = {"width": W, "height": H}
    if min(W, H) < g["min_side"]:
        return gate_result("too_small", metrics)

    s = min(1.0, 512 / max(W, H))
    small = img.resize((max(1, round(W * s)), max(1, round(H * s))), Image.BILINEAR) if s < 1 else img
    arr = np.array(small)
    lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB)
    mean_L = float(lab[..., 0].mean())
    lap = float(cv2.Laplacian(lab[..., 0], cv2.CV_64F).var())   # sharpness measured on the lightness channel

    ws = min(1.0, cfg["skin_work_size"] / max(W, H))
    work = img.resize((max(1, round(W * ws)), max(1, round(H * ws))), Image.BILINEAR) if ws < 1 else img
    skin_frac = float(skin_mask(np.array(work), cfg).mean())
    metrics.update(mean_L=round(mean_L, 1), blur_var=round(lap, 1), skin_frac=round(skin_frac, 3))

    # order matters: a blank or non-skin photo should not be told it is "blurry"
    if mean_L < g["dark_max_L"]:
        return gate_result("too_dark", metrics)
    if mean_L > g["bright_min_L"]:
        return gate_result("too_bright", metrics)
    if skin_frac < g["skin_min_frac"]:
        return gate_result("not_enough_skin", metrics)
    if lap < g["blur_min"]:
        return gate_result("too_blurry", metrics)
    return gate_result(None, metrics)
