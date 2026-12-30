#!/usr/bin/env python
"""Score newborn photos with the frozen-encoder ensemble.

  python predict_ensemble.py photo1.jpg photo2.jpg --bundle ensemble.joblib \
         --preprocess ml/data/preprocess/preprocess.py --config ml/data/preprocess/preprocess_config.json
Output: a jaundice score in 0-1 and whether it is above the screening threshold (refer for a blood bilirubin test).
Research prototype: not a medical device.
"""
import argparse, json, os, sys
import joblib, numpy as np, torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModel

ap = argparse.ArgumentParser()
ap.add_argument("photos", nargs="+")
ap.add_argument("--bundle", default="ensemble.joblib")
ap.add_argument("--preprocess", default="ml/data/preprocess/preprocess.py")
ap.add_argument("--config", default="ml/data/preprocess/preprocess_config.json")
ap.add_argument("--target", default="0.9", help="target sensitivity key stored in the bundle")
args = ap.parse_args()

sys.path.insert(0, os.path.dirname(os.path.abspath(args.preprocess)))
import preprocess as pp
cfg = pp.get_cfg({k: v for k, v in json.load(open(args.config, encoding="utf-8")).items() if k != "colour_normalisation"})
bundle = joblib.load(args.bundle)
dev = "cuda" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if dev == "cuda" else torch.float32

def load_photo(path):
    img = pp.preprocess(Image.open(path).convert("RGB"), cfg)       # same preprocessing as training
    img.thumbnail((448, 448))
    return img

@torch.inference_mode()
def embed(member, images, flip):
    proc = AutoImageProcessor.from_pretrained(member["hf_id"])
    model = AutoModel.from_pretrained(member["hf_id"]).to(dev, dtype).eval()
    def run(batch):
        px = proc(images=batch, return_tensors="pt")["pixel_values"].to(dev, dtype)
        if member["kind"] == "dino":
            h = model(pixel_values=px).last_hidden_state
            f = torch.cat([h[:, 0], h[:, 1:].mean(1)], dim=1)
        else:
            f = model.get_image_features(pixel_values=px)
            if not torch.is_tensor(f):
                f = f.pooler_output if getattr(f, "pooler_output", None) is not None else f.last_hidden_state[:, 0]
        return f.float().cpu().numpy()
    f = run(images)
    if flip:
        f = (f + run([im.transpose(Image.FLIP_LEFT_RIGHT) for im in images])) / 2
    return f

images = [load_photo(p) for p in args.photos]
probs = []
for name, member in bundle["members"].items():
    dec = member["model"].decision_function(embed(member, images, bundle["flip_tta"]))
    pl = member["platt"]
    probs.append(1.0 / (1.0 + np.exp(-(pl["coef"] * dec + pl["intercept"]))))
score = np.mean(probs, axis=0)
thr = bundle["thresholds"][args.target]
for p, s in zip(args.photos, score):
    print(json.dumps({"photo": p, "score": round(float(s), 3), "threshold": round(thr, 3), "refer_for_bilirubin_test": bool(s >= thr)}))
