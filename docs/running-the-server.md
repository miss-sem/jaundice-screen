# Running the server on Kaggle

The API runs inside `ml/notebooks/02_serve_on_kaggle.ipynb`. No retraining is needed: it loads the
published model from Hugging Face.

## One-time setup
1. Notebook **Settings → Accelerator**: choose a GPU.
2. **Add-ons → Secrets**: add `API_KEY` (any long random string, e.g. from
   `python -c "import secrets; print(secrets.token_urlsafe(32))"`) and, if the model repo is
   private, `HF_TOKEN`. Tick both for this notebook.
3. Put the same `API_KEY` in the app's `app/src/config.ts`.

## Every session
1. **⋮ → Restart & Clear Cell Outputs.** Never "Restart and run all" in the training notebook:
   that retrains.
2. Run the cells in order:
   1. setup (install packages, download `cloudflared`)
   2. **API key** cell (reads the secrets, below)
   3. `%%writefile server.py`
   4. launch cell (starts the server and the tunnel, prints the URL)
   5. keep-alive cell (leave it running while you test or demo)
3. Check the launch output:
   ```
   Server is checking the API key: True
   Local health check: {"status":"ok", ...}
   API URL: https://xxxx.trycloudflare.com
   ```
4. Put the URL in `app/src/config.ts` and reload the app (**R R** in the emulator).

### API key cell
```python
import os
from kaggle_secrets import UserSecretsClient

secrets = UserSecretsClient()
os.environ["API_KEY"] = secrets.get_secret("API_KEY")
# os.environ["HF_TOKEN"] = secrets.get_secret("HF_TOKEN")   # only if the model repo is private
# os.environ["DEBUG_SCORES"] = "1"                           # testing only: adds p_jaundice
# os.environ["VLM_GATE"] = "1"                               # extra "is this baby skin?" check
print("API key set:", bool(os.environ.get("API_KEY")))
```

### Launch cell (top part)
These checks stop the cell instead of silently starting a server that accepts anyone:
```python
import os, threading, subprocess, re, time, urllib.request, uvicorn

if not os.environ.get("API_KEY"):
    raise RuntimeError("API_KEY is not set: run the API key cell first, then this cell.")
try:
    urllib.request.urlopen("http://127.0.0.1:8000/health", timeout=2)
    raise RuntimeError("A server is already running in this notebook: use Restart & Clear Cell "
                       "Outputs, then run the API key cell and this cell again.")
except OSError:
    pass  # nothing on port 8000 yet, good

import server
from server import app
print("Server is checking the API key:", bool(server.API_KEY))
# ... then start uvicorn in a thread and cloudflared, as in the notebook
```

## Pitfalls we hit
| Symptom | Cause | Fix |
|---|---|---|
| Wrong / missing key still gets answers | `server.py` was imported before `API_KEY` was set; Python keeps that first copy | Restart & Clear, then run the key cell **before** the server cells |
| New URL, but changes have no effect | An older server from the same session is still on port 8000 | Restart & Clear |
| Cloudflare error 1033 / 530 | The tunnel process stopped | Rerun the launch cell (after a restart) and use the new URL |
| "Could not resolve host" | The Kaggle session ended (idle or time limit) | Restart the session; keep the tab open and the keep-alive cell running |
| First scan times out | Cold start: the first request takes about 30 s | Tap Try again; or warm up with `node app/scripts/test-predict.js` |

Stopping the keep-alive cell does **not** stop the server; only a restart or ending the session does.
