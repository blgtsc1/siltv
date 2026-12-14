import type { ChannelItem } from '@/types/siltv';

export type StreamFormat = 'hls' | 'mpegts' | 'native' | 'unsupported';

export function detectStreamFormat(url: string): StreamFormat {
  const lower = url.toLowerCase().trim();
  if (lower.startsWith('rtmp://') || lower.startsWith('rtmps://') || lower.startsWith('rtsp://')) {
    return 'unsupported';
  }
  if (/\.m3u8(\?|$)/i.test(lower) || lower.includes('/hls/') || lower.includes('format=m3u8')) {
    return 'hls';
  }
  if (/\.ts(\?|$)/i.test(lower) || /\/live\/[^/]+\/[^/]+\/\d+(\?|$)/i.test(lower)) {
    return 'mpegts';
  }
  if (/\.(mp4|webm|m4v|mov|ogg)(\?|$)/i.test(lower)) {
    return 'native';
  }
  // Default to HLS for IPTV URLs without extension if they aren't direct TS
  return 'hls';
}

const PROXIED_HOSTS_KEY = 'siltv_proxied_hosts_v1';

function loadProxiedHosts(): Set<string> {
  try {
    if (typeof sessionStorage === 'undefined') return new Set<string>();
    const raw = sessionStorage.getItem(PROXIED_HOSTS_KEY);
    if (!raw) return new Set<string>();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set<string>(parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 200));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set<string>();
}

const proxiedHosts = loadProxiedHosts();

function extractHostKey(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    return u.host.toLowerCase();
  } catch {
    return null;
  }
}

export function markHostNeedsProxy(rawUrl: string): void {
  const host = extractHostKey(rawUrl);
  if (!host || proxiedHosts.has(host)) return;
  if (proxiedHosts.size >= 200) {
    const first = proxiedHosts.values().next().value;
    if (first) proxiedHosts.delete(first);
  }
  proxiedHosts.add(host);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(PROXIED_HOSTS_KEY, JSON.stringify(Array.from(proxiedHosts)));
    }
  } catch {
    // Ignore storage errors
  }
}

export function hostNeedsProxy(rawUrl: string): boolean {
  const host = extractHostKey(rawUrl);
  return Boolean(host && proxiedHosts.has(host));
}

export function shouldUseProxy(
  url: string,
  proxyMode: 'auto' | 'always' | 'never',
  proxyEnabledGlobal = true
): boolean {
  if (!proxyEnabledGlobal) return false;
  if (!url || url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) return false;
  if (proxyMode === 'never') return false;
  if (proxyMode === 'always') return true;
  // Auto mode: on HTTPS page, any http:// stream MUST be proxied to avoid mixed content
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && url.startsWith('http://')) {
    return true;
  }
  // If this IPTV host already required proxy earlier in this session, go straight through proxy
  if (hostNeedsProxy(url)) {
    return true;
  }
  return false;
}

export function buildProxyUrl(targetUrl: string, authToken?: string | null): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (authToken) {
    params.set('st', authToken);
  }
  return `/api/proxy?${params.toString()}`;
}

export function resolvePlaybackUrl(
  rawUrl: string,
  proxyMode: 'auto' | 'always' | 'never',
  authToken?: string | null,
  proxyEnabledGlobal = true
): string {
  if (shouldUseProxy(rawUrl, proxyMode, proxyEnabledGlobal)) {
    return buildProxyUrl(rawUrl, authToken);
  }
  return rawUrl;
}

export function buildVlcUrl(rawUrl: string): string {
  return `vlc://${rawUrl}`;
}

export function buildCatchupUrl(
  channel: ChannelItem,
  programStartMs: number,
  programEndMs: number
): string | null {
  const startSec = Math.floor(programStartMs / 1000);
  const endSec = Math.floor(programEndMs / 1000);
  const durationSec = Math.max(60, endSec - startSec);
  const durationMin = Math.max(1, Math.round(durationSec / 60));

  if (channel.catchupSource) {
    const startDate = new Date(programStartMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    const yyyy = startDate.getUTCFullYear();
    const mm = pad(startDate.getUTCMonth() + 1);
    const dd = pad(startDate.getUTCDate());
    const hh = pad(startDate.getUTCHours());
    const min = pad(startDate.getUTCMinutes());

    let tpl = channel.catchupSource;
    if (!/^https?:\/\//i.test(tpl) && channel.url) {
      try {
        const base = new URL(channel.url);
        tpl = new URL(tpl, base).toString();
      } catch {
        // leave as is
      }
    }
    return tpl
      .replace(/\{utc\}/g, String(startSec))
      .replace(/\{lutc\}/g, String(Math.floor(Date.now() / 1000)))
      .replace(/\{start\}/g, String(startSec))
      .replace(/\{end\}/g, String(endSec))
      .replace(/\{duration\}/g, String(durationSec))
      .replace(/\$\{start\}/g, String(startSec))
      .replace(/\$\{duration\}/g, String(durationSec))
      .replace(/\{Y\}/g, String(yyyy))
      .replace(/\{m\}/g, mm)
      .replace(/\{d\}/g, dd)
      .replace(/\{H\}/g, hh)
      .replace(/\{M\}/g, min);
  }

  // Xtream timeshift pattern if streamId + xtream base URL detected
  if (channel.streamId && channel.url) {
    try {
      const u = new URL(channel.url);
      const parts = u.pathname.split('/').filter(Boolean);
      // Expecting /live/user/pass/streamId.ts or /user/pass/streamId
      if (parts.length >= 3) {
        const pass = parts[parts.length - 2];
        const user = parts[parts.length - 3];
        const d = new Date(programStartMs);
        const pad = (n: number) => String(n).padStart(2, '0');
        const formatted = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}:${pad(d.getUTCHours())}-${pad(d.getUTCMinutes())}`;
        return `${u.origin}/timeshift/${user}/${pass}/${durationMin}/${formatted}/${channel.streamId}.m3u8`;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function srtToVtt(srtText: string): string {
  const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const converted = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [user, domain] = email.split('@');
  if (!domain) return email;
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}***@${domain}`;
}
