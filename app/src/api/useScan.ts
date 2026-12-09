// Tracks one jaundice check for the screens.
import { useCallback, useRef, useState } from 'react';
import { analyzeImage, type ScanResult } from './analyzeImage';

export type ScanStatus = 'idle' | 'loading' | 'done' | 'error';

export function useScan() {
  const [status, setStatus] = useState<ScanStatus>('idle');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped by every scan() and reset(), so an answer that arrives after the
  // user has moved on is ignored instead of pulling them back to a result.
  const runId = useRef(0);

  // Resolves with the result, or null if it failed or was cancelled
  const scan = useCallback(async (uri: string, mimeType?: string): Promise<ScanResult | null> => {
    const id = ++runId.current;
    setStatus('loading'); setError(null); setResult(null);
    try {
      const r = await analyzeImage(uri, mimeType);
      if (id !== runId.current) return null;
      setResult(r);
      setStatus('done');
      return r;
    } catch (e) {
      if (id !== runId.current) return null;
      setError(e instanceof Error ? e.message : 'Something went wrong');
      setStatus('error');
      return null;
    }
  }, []);

  const reset = useCallback(() => {
    runId.current++;
    setStatus('idle'); setResult(null); setError(null);
  }, []);

  return { status, result, error, scan, reset };
}
