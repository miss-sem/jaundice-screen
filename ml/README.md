# ml: data, preprocessing, training and serving

Everything on the model side of JaundiceScreen. Training and serving run as notebooks on
**Kaggle with a GPU** (Unsloth 4-bit needs an NVIDIA GPU).

```
ml/
├── data/
│   ├── raw/          # original dataset images: jaundice/ and normal/ (downloaded, not committed)
│   └── preprocess/   # preprocess.py + preprocess_config.json, and images/ for the processed output
└── notebooks/
    ├── 01_train_evaluate_publish.ipynb   # preprocess, fine-tune, evaluate, push to Hugging Face
    └── 02_serve_on_kaggle.ipynb          # start the API and the Cloudflare tunnel
```

## The flow
1. **Get the data:** download the dataset into `data/raw/jaundice/` and `data/raw/normal/`
   (see [data/raw/README.md](data/raw/README.md)).
2. **Preprocess:** `data/preprocess/preprocess.py` crops each photo to the skin, resizes it to
   896 × 896 and normalises the lighting without touching colour. Output goes to
   `data/preprocess/images/` (see [data/preprocess/README.md](data/preprocess/README.md)).
3. **Train, evaluate and publish:** `01_train_evaluate_publish.ipynb` fine-tunes MedGemma-4B with a
   LoRA adapter, picks the best epoch on validation AUC, tunes the decision threshold, reports test
   metrics, and pushes to Hugging Face (`Anastasia10/jaundice-medgemma-lora`):
   - the LoRA adapter
   - `inference_config.json` (labels, prompt, threshold, metrics)
   - `preprocess.py` and `preprocess_config.json` from this folder
4. **Serve:** `02_serve_on_kaggle.ipynb` downloads the adapter and preprocessing from Hugging Face
   and starts the API. See [../docs/running-the-server.md](../docs/running-the-server.md).

## Rules
- `data/preprocess/preprocess.py` is the **only** copy of the preprocessing code. Change it here,
  retrain, and publish: the server picks up the new version from Hugging Face automatically.
- The same preprocessing must be used for training and serving. Never copy it into a notebook.
- Update [../docs/model-card.md](../docs/model-card.md) after every training run.
- Secrets (`API_KEY`, `HF_TOKEN`) come from Kaggle **Add-ons → Secrets**, never from notebook text.
- Clear notebook outputs that show photos before committing (**Edit → Clear All Outputs**).
