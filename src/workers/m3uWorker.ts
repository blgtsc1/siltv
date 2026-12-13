import { parseM3uText } from '@/lib/m3uParser';

self.onmessage = (ev: MessageEvent<{ rawText: string; sourceId: string }>) => {
  try {
    const { rawText, sourceId } = ev.data;
    const result = parseM3uText(rawText, sourceId, (percent) => {
      self.postMessage({ type: 'progress', percent });
    });
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : 'Eroare necunoscută la parsare M3U.',
    });
  }
};
