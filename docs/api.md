# API

Base URL: the Cloudflare tunnel URL printed by the serving notebook, e.g.
`https://xxxx.trycloudflare.com`. It changes every Kaggle session.

## `GET /health`
No key needed.
```json
{"status": "ok", "model": "Anastasia10/jaundice-medgemma-lora",
 "preprocessing": true, "cheap_gate": true, "vlm_gate": false}
```

## `POST /predict`
- Header: `X-API-Key: <key>` (required when the server has `API_KEY` set; it always should)
- Body: `multipart/form-data` with one field, `file`, containing the image (max 8 MB)

### Usable photo
```json
{"status": "ok", "label": "Jaundice"}
```
`label` is `"Jaundice"` or `"Normal"`. With `DEBUG_SCORES=1` on the server (testing only) the
answer also has `"p_jaundice"` and `"threshold"`.

### Photo not usable
```json
{"status": "rejected", "reason": "too_dark",
 "message": "This photo is too dark. Please take it in natural daylight, near a window."}
```
`reason` is one of `too_small`, `too_dark`, `too_bright`, `not_enough_skin`, `too_blurry`,
`not_baby_skin`. The app shows `message` as is under "Please take another photo".

### Errors
| Code | Body | Meaning |
|---|---|---|
| 401 | `{"detail": "Invalid API key"}` | Missing or wrong `X-API-Key` |
| 413 | `{"detail": "Image too large (max 8 MB)"}` | File too big |
| 400 | `{"detail": "Could not read that file as an image"}` | Not an image |
| 530 | Cloudflare error page | The tunnel is down: the Kaggle session has ended |

## Try it
```bash
curl -s https://xxxx.trycloudflare.com/health
curl -s -H "X-API-Key: <key>" -F "file=@photo.jpg" https://xxxx.trycloudflare.com/predict
```
Or `node app/scripts/test-predict.js photo.jpg`.
