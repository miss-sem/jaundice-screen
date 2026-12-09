// Copy this file to src/config.ts and fill it in. config.ts is git-ignored.
// Saving config.ts reloads the app straight away – no rebuild needed.
//
// API_URL
//   The Cloudflare tunnel URL printed by ml/notebooks/02_serve_on_kaggle.ipynb,
//   e.g. 'https://xxxx.trycloudflare.com'. It changes every Kaggle session.
//
// API_KEY
//   Must match the API_KEY secret set in Kaggle (Add-ons -> Secrets).
//   Never commit the real value: this file is the template, config.ts holds the real one.
//   Anything in the app can be read by whoever has the app, so this only keeps
//   casual strangers out – it is not real security.

export const API_URL = 'https://your-api-url-here';
export const API_KEY = '';
