// Quick connection check from the terminal: sends one image to the API and prints the JSON.
//
//   node scripts/test-predict.js <image.jpg> [apiUrl] [apiKey]
//
// apiUrl / apiKey default to the values in src/config.ts. The emulator address
// 10.0.2.2 is swapped for localhost, since this runs on the laptop itself.
const fs = require('fs');
const path = require('path');

async function main() {
  const [imagePath, urlArg, keyArg] = process.argv.slice(2);
  if (!imagePath) {
    console.error('Usage: node scripts/test-predict.js <image.jpg> [apiUrl] [apiKey]');
    process.exit(1);
  }

  const config = fs.readFileSync(path.join(__dirname, '..', 'src', 'config.ts'), 'utf8');
  const fromConfig = name => (config.match(new RegExp(`${name}\\s*=\\s*'([^']*)'`)) || [])[1] || '';
  const apiUrl = (urlArg || fromConfig('API_URL')).replace(/\/$/, '').replace('10.0.2.2', 'localhost');
  const apiKey = keyArg ?? fromConfig('API_KEY');
  const headers = apiKey ? { 'X-API-Key': apiKey } : {};

  console.log(`API:   ${apiUrl}`);
  console.log(`Key:   ${apiKey ? 'set' : 'none'}`);

  const health = await fetch(`${apiUrl}/health`, { signal: AbortSignal.timeout(10_000) });
  console.log(`GET /health    -> ${health.status}`, await health.json());

  const body = new FormData();
  body.append('file', new Blob([fs.readFileSync(imagePath)], { type: 'image/jpeg' }), path.basename(imagePath));
  const started = Date.now();
  const res = await fetch(`${apiUrl}/predict`, { method: 'POST', body, headers, signal: AbortSignal.timeout(60_000) });
  console.log(`POST /predict  -> ${res.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`, await res.json());
}

main().catch(e => {
  console.error('Failed:', e.cause?.code || e.name, e.message);
  process.exit(1);
});
