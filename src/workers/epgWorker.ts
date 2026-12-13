import { parseXmltvString } from '@/lib/xmltv';

self.onmessage = (ev: MessageEvent<{ xml: string }>) => {
  try {
    const result = parseXmltvString(ev.data.xml);
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : 'Eroare la parsarea XMLTV.',
    });
  }
};
