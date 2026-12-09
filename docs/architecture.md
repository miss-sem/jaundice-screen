# Architecture

```
┌──────────────┐  HTTPS   ┌───────────────────┐        ┌──────────────────────────────────────┐
│ Mobile app   │ ───────▶ │ Cloudflare quick  │ ─────▶ │ Kaggle notebook (GPU)                │
│ React Native │ ◀─────── │ tunnel            │ ◀───── │ FastAPI server.py                    │
└──────────────┘  JSON    │ *.trycloudflare…  │        │  1. API key check                    │
                          └───────────────────┘        │  2. check_image() photo checks       │
                                                       │  3. preprocess() → 896 × 896         │
                                                       │  4. MedGemma-4B + LoRA → P(jaundice) │
                                                       │  5. P ≥ threshold → "Jaundice"       │
                                                       └──────────────┬───────────────────────┘
                                                                      │ downloads at start-up
                                                       ┌──────────────▼───────────────────────┐
                                                       │ Hugging Face model repo              │
                                                       │ Anastasia10/jaundice-medgemma-lora   │
                                                       │ adapter, inference_config.json,      │
                                                       │ preprocess.py, preprocess_config.json│
                                                       └──────────────────────────────────────┘
```

## Pieces
| Piece | Where | Notes |
|---|---|---|
| App | `app/` | Uploads the photo (about 1024 px) as multipart form data with an `X-API-Key` header; 60 s timeout |
| Server | `ml/notebooks/02_serve_on_kaggle.ipynb` | Written to `server.py` by a `%%writefile` cell, run with uvicorn in a background thread |
| Tunnel | same notebook | `cloudflared tunnel --url http://127.0.0.1:8000`; new random URL each run |
| Model | Hugging Face | Unsloth 4-bit MedGemma-4B base + LoRA adapter, one-token answer "Normal" / "Jaundice" |
| Preprocessing | `ml/data/preprocess/` | Master copy in git; uploaded to Hugging Face with each model version |

## Why it is built this way
- **The same preprocessing for training and serving.** The preprocessing files travel with the model on
  Hugging Face, so a model version can never be served with different preprocessing.
- **Photo checks before the model.** The classifier always picks one of two labels, so wrong
  photos (dark, blurry, not skin) must be rejected first.
- **Kaggle + tunnel** gives a free GPU for a prototype. The trade-off is that the server only runs
  while the notebook session is open and the URL changes every session.

## Moving off Kaggle later
For a stable demo, host the same `server.py` on a serverless GPU provider (or a rented GPU) with
a fixed URL; the app then only needs one `API_URL`. Nothing in the app has to change.
