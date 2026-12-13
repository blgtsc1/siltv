export interface WebMoviePlaybackInfo {
  mode: 'direct' | 'embed';
  embedUrl: string;
  directUrl?: string;
  providerLabel: string;
}

export function extractUrlFromInput(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';

  const iframeSrcMatch = trimmed.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  let extracted = iframeSrcMatch ? (iframeSrcMatch[1] || iframeSrcMatch[2] || iframeSrcMatch[3] || '').trim() : trimmed;
  extracted = extracted.replace(/&amp;/gi, '&');

  if (extracted.startsWith('//')) {
    extracted = `https:${extracted}`;
  }
  return extracted;
}

export function isValidHttpUrl(rawUrl: string): boolean {
  const extracted = extractUrlFromInput(rawUrl);
  if (!extracted) return false;
  try {
    const parsed = new URL(extracted);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeTrailerHref(raw?: string): string | null {
  if (!raw) return null;
  const extracted = extractUrlFromInput(raw);
  if (!extracted) return null;
  if (/^https?:\/\//i.test(extracted)) {
    return isValidHttpUrl(extracted) ? extracted : null;
  }
  if (/^[a-zA-Z0-9_-]{6,20}$/.test(extracted)) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(extracted)}`;
  }
  return null;
}

const DIRECT_MEDIA_RE = /\.(m3u8|mp4|mkv|webm|mov|m4v|ts|avi|ogv|flv)(\?.*|#.*)?$/i;
const KNOWN_EMBED_HOST_RE =
  /(?:vidsrc|streamtape|filemoon|dood|voe\.sx|mixdrop|upstream|vidplay|filelions|lulustream|supervideo|streamwish|vidcloud|(?:vk\.com|vk\.ru|vkvideo\.ru)\/video_ext|ok\.ru\/videoembed|rumble\.com\/embed|odysee\.com\/\$|rutube\.ru\/play\/embed|streamable\.com\/e\/)/i;

export function detectWebMoviePlayback(rawUrl: string): WebMoviePlaybackInfo {
  const wasIframeTag = /<iframe\b/i.test(rawUrl || '');
  const trimmed = extractUrlFromInput(rawUrl);

  if (!isValidHttpUrl(trimmed)) {
    return { mode: 'direct', embedUrl: trimmed, providerLabel: 'Stream direct' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { mode: 'direct', embedUrl: trimmed, providerLabel: 'Stream direct' };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // YouTube
  if (
    host === 'youtu.be' ||
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'www.youtube-nocookie.com'
  ) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (
      pathname.startsWith('/embed/') ||
      pathname.startsWith('/shorts/') ||
      pathname.startsWith('/live/')
    ) {
      videoId = pathname.split('/')[2] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }
    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        mode: 'direct',
        embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`,
        directUrl: `/api/yt-stream/${encodeURIComponent(videoId)}.m3u8`,
        providerLabel: 'YouTube (VPS Direct)',
      };
    }
  }

  // VK Video (vk.ru, vk.com, vkvideo.ru)
  if (
    host === 'vk.com' ||
    host === 'www.vk.com' ||
    host === 'm.vk.com' ||
    host === 'vk.ru' ||
    host === 'www.vk.ru' ||
    host === 'm.vk.ru' ||
    host === 'vkvideo.ru' ||
    host === 'www.vkvideo.ru'
  ) {
    if (pathname.includes('/video_ext.php')) {
      return {
        mode: 'embed',
        embedUrl: trimmed,
        providerLabel: 'VK Video',
      };
    }
    const vkMatch = pathname.match(/\/video(-?\d+)_(\d+)/);
    if (vkMatch?.[1] && vkMatch?.[2]) {
      return {
        mode: 'embed',
        embedUrl: `https://vk.com/video_ext.php?oid=${vkMatch[1]}&id=${vkMatch[2]}&hd=2`,
        providerLabel: 'VK Video',
      };
    }
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    const match = pathname.match(/\/(?:video\/)?(\d{5,15})/);
    if (match?.[1]) {
      return {
        mode: 'embed',
        embedUrl: `https://player.vimeo.com/video/${match[1]}?autoplay=1`,
        providerLabel: 'Vimeo',
      };
    }
  }

  // Google Drive
  if (host === 'drive.google.com') {
    const fileMatch = pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam || '';
    if (fileId) {
      return {
        mode: 'embed',
        embedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
        providerLabel: 'Google Drive',
      };
    }
  }

  // Dailymotion
  if (host.includes('dailymotion.com') || host === 'dai.ly') {
    const dmMatch =
      host === 'dai.ly'
        ? pathname.match(/^\/([a-zA-Z0-9]+)/)
        : pathname.match(/\/(?:embed\/)?video\/([a-zA-Z0-9]+)/);
    if (dmMatch?.[1]) {
      return {
        mode: 'embed',
        embedUrl: `https://www.dailymotion.com/embed/video/${dmMatch[1]}`,
        providerLabel: 'Dailymotion',
      };
    }
  }

  // OK.ru
  if (host === 'ok.ru' || host === 'www.ok.ru' || host === 'm.ok.ru') {
    const okMatch = pathname.match(/\/(?:video|videoembed)\/(\d+)/);
    if (okMatch?.[1]) {
      return {
        mode: 'embed',
        embedUrl: `https://ok.ru/videoembed/${okMatch[1]}`,
        providerLabel: 'OK.ru',
      };
    }
  }

  // Rutube
  if (host === 'rutube.ru' || host === 'www.rutube.ru') {
    const rtMatch = pathname.match(/\/(?:video|play\/embed)\/([a-zA-Z0-9]+)/);
    if (rtMatch?.[1]) {
      return {
        mode: 'embed',
        embedUrl: `https://rutube.ru/play/embed/${rtMatch[1]}`,
        providerLabel: 'Rutube',
      };
    }
  }

  // Streamable
  if (host === 'streamable.com' || host === 'www.streamable.com') {
    const stMatch = pathname.match(/^\/(?:e\/)?([a-zA-Z0-9]+)/);
    if (stMatch?.[1]) {
      return {
        mode: 'embed',
        embedUrl: `https://streamable.com/e/${stMatch[1]}`,
        providerLabel: 'Streamable',
      };
    }
  }

  // Direct video/HLS stream files
  if (!wasIframeTag && (DIRECT_MEDIA_RE.test(trimmed) || /\/movie\/\d+/i.test(pathname))) {
    return {
      mode: 'direct',
      embedUrl: trimmed,
      providerLabel: /\.m3u8(\?|$)/i.test(trimmed) ? 'Stream HLS' : 'Video direct',
    };
  }

  // Known embed/iframe hosts, pasted <iframe> tags, or explicit embed URLs
  if (
    wasIframeTag ||
    KNOWN_EMBED_HOST_RE.test(trimmed) ||
    /\/(embed|e|iframe|player|video_ext\.php)\b/i.test(pathname) ||
    /\.html?(\?|$)/i.test(pathname)
  ) {
    return {
      mode: 'embed',
      embedUrl: trimmed,
      providerLabel: 'Player Web (Embed)',
    };
  }

  return {
    mode: 'direct',
    embedUrl: trimmed,
    providerLabel: 'Stream direct',
  };
}
