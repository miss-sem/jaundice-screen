// Sends a photo to the JaundiceScreen API (the server started by
// ml/notebooks/02_serve_on_kaggle.ipynb) and returns the model's answer.
// Photos are uploaded by file uri (the camera/picker already limit them to ~1024 px).
// API format: docs/api.md
import { API_KEY, API_URL } from '../config';

// The server answers in one of two shapes:
//   ok       -> { status: 'ok', label }   (p_jaundice/threshold only when the server runs with DEBUG_SCORES=1)
//   rejected -> { status: 'rejected', reason, message }  (photo not usable: too dark, blurry, not skin...)
export type ScanOk = { status: 'ok'; label: 'Normal' | 'Jaundice'; p_jaundice?: number; threshold?: number };
export type ScanRejected = { status: 'rejected'; reason: string; message: string };
export type ScanResult = ScanOk | ScanRejected;

export type Health = { status: string; model: string; threshold: number };

const TIMEOUT_MS = 60_000; // the first request after the GPU server wakes up can be slow
const base = () => API_URL.replace(/\/$/, '');
const authHeaders = (): Record<string, string> => (API_KEY ? { 'X-API-Key': API_KEY } : {});

async function request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${base()}${path}`, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new Error('The check took too long. The server may still be waking up – please try again.');
    }
    throw new Error("Couldn't reach the server. Check your internet connection, or the server address may be out of date.");
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeImage(uri: string, mimeType = 'image/jpeg'): Promise<ScanResult> {
  const body = new FormData();
  // React Native's FormData accepts { uri, name, type } for files
  body.append('file', { uri, name: 'photo.jpg', type: mimeType } as unknown as Blob);

  const res = await request('/predict', { method: 'POST', body, headers: authHeaders() }, TIMEOUT_MS);
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.detail ?? `Server error (${res.status})`);
  }
  return parseResult(await res.json());
}

function parseResult(json: any): ScanResult {
  if (json?.status === 'rejected') {
    return {
      status: 'rejected',
      reason: String(json.reason ?? 'unknown'),
      message: typeof json.message === 'string' && json.message
        ? json.message
        : "This photo can't be checked. Please take a clearer photo of the skin.",
    };
  }
  // Older servers answered without "status"; treat a valid label as ok
  if ((json?.status === 'ok' || json?.status === undefined) && (json.label === 'Normal' || json.label === 'Jaundice')) {
    return {
      status: 'ok',
      label: json.label,
      p_jaundice: typeof json.p_jaundice === 'number' ? json.p_jaundice : undefined,
      threshold: typeof json.threshold === 'number' ? json.threshold : undefined,
    };
  }
  throw new Error('The server sent an unexpected answer.');
}

export async function checkHealth(): Promise<Health> {
  const res = await request('/health', { method: 'GET' }, 10_000);
  if (!res.ok) throw new Error(`Server error (${res.status})`);
  return (await res.json()) as Health;
}

