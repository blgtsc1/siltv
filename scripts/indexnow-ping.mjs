import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HOST = (process.env.INDEXNOW_HOST || 'siltv.eu')
  .replace(/^https?:\/\//i, '')
  .replace(/\/+$/, '');
const KEY_FILE = path.join(process.cwd(), 'data', 'indexnow-key.txt');

function resolveIndexNowKey() {
  const fromEnv = String(process.env.INDEXNOW_KEY || '').trim();
  if (/^[a-zA-Z0-9-]{8,128}$/.test(fromEnv)) return fromEnv;
  if (fs.existsSync(KEY_FILE)) {
    const fromFile = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[a-zA-Z0-9-]{8,128}$/.test(fromFile)) return fromFile;
  }
  return '';
}

export async function pingIndexNow(urls = []) {
  const key = resolveIndexNowKey();
  if (!key) {
    console.warn('Lipsește INDEXNOW_KEY (env) sau data/indexnow-key.txt.');
    return false;
  }

  const cleanUrls = [
    ...new Set(
      urls.filter((u) => typeof u === 'string' && u.startsWith(`https://${HOST}/`))
    ),
  ].slice(0, 100);

  if (cleanUrls.length === 0) {
    console.warn('Nu există URL-uri valide pentru IndexNow.');
    return false;
  }

  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: HOST,
        key,
        keyLocation: `https://${HOST}/${key}.txt`,
        urlList: cleanUrls,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text().catch(() => '');
    console.log(
      `IndexNow ping (${cleanUrls.length} URL-uri pentru ${HOST}) -> HTTP ${res.status}${text ? ` | ${text.slice(0, 120)}` : ''}`
    );
    return res.ok;
  } catch (err) {
    console.warn('Eroare IndexNow:', err?.message || err);
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cliUrls = process.argv.slice(2).filter((u) => u.startsWith('http'));
  if (cliUrls.length > 0) {
    const ok = await pingIndexNow(cliUrls);
    process.exit(ok ? 0 : 1);
  } else {
    const res = await fetch(`https://${HOST}/sitemap.xml`, {
      signal: AbortSignal.timeout(15000),
    });
    const xml = await res.text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((m) => m[1].trim());
    urls.push(`https://${HOST}/llms.txt`, `https://${HOST}/rss.xml`);
    const ok = await pingIndexNow(urls);
    process.exit(ok ? 0 : 1);
  }
}
