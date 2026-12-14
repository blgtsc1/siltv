import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Hls from 'hls.js';
import type MpegtsNamespace from 'mpegts.js';

let mpegtsLoader: Promise<typeof MpegtsNamespace> | null = null;
function loadMpegts(): Promise<typeof MpegtsNamespace> {
  if (!mpegtsLoader) {
    mpegtsLoader = import('mpegts.js').then((mod) => mod.default || (mod as unknown as typeof MpegtsNamespace));
  }
  return mpegtsLoader;
}
import {
  AlertTriangle,
  Ban,
  Captions,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Phone,
  PictureInPicture2,
  Play,
  RefreshCw,
  Settings2,
  SkipForward,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { PaymentGateModal } from '@/components/PaymentGateModal';
import {
  buildProxyUrl,
  buildVlcUrl,
  detectStreamFormat,
  markHostNeedsProxy,
  resolvePlaybackUrl,
  srtToVtt,
} from '@/lib/hlsHelper';

import { reportAnalyticsEvent } from '@/lib/analyticsReporter';
import { parseChannelDisplay } from '@/lib/channelDisplay';

export interface AlternativeChannelOption {
  id: string;
  name: string;
  logo?: string;
  onSelect: () => void;
}

interface ParsedSubCue {
  start: number;
  end: number;
  text: string;
}

function decodeSubtitleBuffer(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  // Handle UTF-16LE / UTF-16BE BOMs if present
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
  }
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    return new TextDecoder('windows-1250').decode(bytes);
  } catch {
    return utf8;
  }
}

function parseSubTimeSec(ts: string): number {
  const clean = ts.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return 0;
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/\{\\[^}]*\}/g, '') // Strip ASS/SSA override tags like {\an8}
    .replace(/<[^>]+>/g, '') // Strip HTML/VTT tags like <i>, <c>
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

const CUE_TIMING_RE =
  /^(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})/;

function parseVttOrSrtCues(raw: string): ParsedSubCue[] {
  const norm = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = norm.split('\n');
  const cues: ParsedSubCue[] = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }
    // Skip WEBVTT header, NOTE, STYLE, REGION blocks
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(trimmed)) {
      i++;
      while (i < lines.length && lines[i].trim() !== '') i++;
      continue;
    }

    const timingMatch = trimmed.match(CUE_TIMING_RE);
    if (!timingMatch) {
      i++;
      continue;
    }

    const start = parseSubTimeSec(timingMatch[1]);
    const end = parseSubTimeSec(timingMatch[2]);
    i++;
    const textLines: string[] = [];
    while (i < lines.length) {
      const nextTrimmed = lines[i].trim();
      if (nextTrimmed === '') break;
      if (CUE_TIMING_RE.test(nextTrimmed)) break;
      // If a numeric SRT index immediately precedes the next timing line (missing blank line)
      if (/^\d+$/.test(nextTrimmed) && i + 1 < lines.length && CUE_TIMING_RE.test(lines[i + 1].trim())) {
        break;
      }
      textLines.push(lines[i]);
      i++;
    }
    const text = cleanCueText(textLines.join('\n'));
    if (text && Number.isFinite(start) && Number.isFinite(end) && end > start) {
      cues.push({ start, end, text });
    }
  }

  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return cues;
}

function getActiveCuesText(cues: ParsedSubCue[], timeSec: number): string {
  const len = cues.length;
  if (len === 0) return '';
  // Find last cue with cue.start <= timeSec
  let lo = 0;
  let hi = len - 1;
  let upper = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].start <= timeSec) {
      upper = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (upper < 0) return '';
  // Scan backward slightly to catch overlapping cues (capped to last 25s window)
  const active: string[] = [];
  for (let idx = upper; idx >= 0; idx--) {
    const c = cues[idx];
    if (timeSec - c.start > 30 && c.end < timeSec) break;
    if (timeSec >= c.start && timeSec <= c.end) {
      active.push(c.text);
    }
  }
  if (active.length === 0) return '';
  if (active.length === 1) return active[0];
  return active.reverse().join('\n');
}

export interface VideoPlayerProps {
  src: string;
  title: string;
  channelId?: string;
  channelLogo?: string;
  group?: string;
  mediaType?: 'live' | 'movie' | 'series';
  channelNumber?: number;
  isLive?: boolean;
  poster?: string;
  subtitleUrl?: string;
  subtitleLookupUrl?: string;
  initialPosition?: number;
  alternativeChannels?: AlternativeChannelOption[];
  onProgress?: (positionSec: number, durationSec: number) => void;
  onEnded?: () => void;
  onNextChannel?: () => void;
  onPrevChannel?: () => void;
  onStreamStatus?: (status: 'online' | 'offline', reason?: string) => void;
  className?: string;
}

type AspectMode = 'contain' | 'cover' | 'fill' | '4:3';

function getEmbedPlayerUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (/^iframe:/i.test(trimmed)) {
    const manual = trimmed.replace(/^iframe:/i, "").trim();
    return /^https?:\/\//i.test(manual) ? manual : null;
  }
  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      const id = u.pathname.split("/").filter(Boolean)[0] || "";
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
      }
    }

    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      let id = "";
      if (u.pathname === "/watch") {
        id = u.searchParams.get("v") || "";
      } else if (/^\/(embed|shorts|live)\//.test(u.pathname)) {
        id = u.pathname.split("/")[2] || "";
      }
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
      }
    }

    if (host === "ok.ru" || host === "odnoklassniki.ru") {
      const m = u.pathname.match(/^\/(?:videoembed|video)\/(\d+)/);
      if (m) return `https://ok.ru/videoembed/${m[1]}?autoplay=1`;
    }

    if (host === "vimeo.com" || host === "player.vimeo.com") {
      const m = u.pathname.match(/\/(?:video\/)?(\d+)/);
      if (m) return `https://player.vimeo.com/video/${m[1]}?autoplay=1`;
    }

    if (host === "dailymotion.com" || host === "dai.ly") {
      const m = u.pathname.match(/\/(?:embed\/)?(?:video\/)?([a-zA-Z0-9]+)/);
      if (m) return `https://www.dailymotion.com/embed/video/${m[1]}?autoplay=1`;
    }

    return null;
  } catch {
    return null;
  }
}

const VideoPlayerInner: React.FC<VideoPlayerProps> = ({
  src,
  title,
  channelId,
  channelLogo: _channelLogo,
  group,
  mediaType,
  channelNumber,
  isLive = false,
  poster,
  subtitleUrl,
  subtitleLookupUrl,
  initialPosition = 0,
  alternativeChannels,
  onProgress,
  onEnded,
  onNextChannel,
  onStreamStatus,
  className = '',
}) => {
  const embedUrl = useMemo(() => getEmbedPlayerUrl(src), [src]);
  const {
    firebaseUser,
    guestName,
    preferences,
    accessMode,
    hasFullAccess,
    isSuspended,
    getIdToken,
    logClientError,
  } = useAuth();
  const { features, paymentsConfig, t } = useAppConfig();

  const previewLimitSeconds = Math.max(5, Math.min(300, Number(paymentsConfig.previewSeconds || 20)));
  const isPreviewLimited =
    !hasFullAccess &&
    !isSuspended &&
    (accessMode === 'guest_preview' || accessMode === 'registered_preview');

  const activeChannelKey = `${channelId || ''}::${src}`;

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<MpegtsNamespace.Player | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const lastTapRef = useRef<number>(0);
  const isProxiedRef = useRef(false);
  const autoProxiedRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const onFailureRef = useRef<(msg: string) => void>(() => {});
  const tearingDownRef = useRef(false);
  const activeChannelKeyRef = useRef(activeChannelKey);
  activeChannelKeyRef.current = activeChannelKey;
  const onStreamStatusRef = useRef(onStreamStatus);
  onStreamStatusRef.current = onStreamStatus;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const initialPositionRef = useRef(initialPosition);
  initialPositionRef.current = initialPosition;
  const authTokenRef = useRef<string | null>(null);
  const lastReportedTimeSecRef = useRef(-1);
  const lastMoveRevealRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [introLogoPhase, setIntroLogoPhase] = useState<'visible' | 'fading' | 'hidden'>('hidden');
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [forceProxyForKey, setForceProxyForKey] = useState<string | null>(null);
  const [activeProxied, setActiveProxied] = useState(false);
  const [retryState, setRetryState] = useState<{ key: string; tick: number }>({ key: '', tick: 0 });
  const [errorState, setErrorState] = useState<{
    unsupported?: boolean;
    message: string;
  } | null>(null);

  const [qualities, setQualities] = useState<Array<{ index: number; label: string }>>([]);
  const [activeQuality, setActiveQuality] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<Array<{ index: number; label: string }>>([]);
  const [activeAudio, setActiveAudio] = useState<number>(0);
  const [subtitleTracks, setSubtitleTracks] = useState<Array<{ index: number; label: string }>>([]);
  const [activeSubtitle, setActiveSubtitle] = useState<number>(-1);
  const [customSubUrl, setCustomSubUrl] = useState<string | null>(null);
  const [customSubName, setCustomSubName] = useState<string>('');
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState(0);
  const [subtitleTrackBlobUrl, setSubtitleTrackBlobUrl] = useState<string | null>(null);
  const [subtitleStatusMsg, setSubtitleStatusMsg] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectMode>('contain');
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const [showDetails, setShowDetails] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [previewRemaining, setPreviewRemaining] = useState<number>(previewLimitSeconds);
  const [previewExpired, setPreviewExpired] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [streamDetails, setStreamDetails] = useState<{
    resolution: string;
    bitrate: string;
    codec: string;
    format: string;
  }>({ resolution: '-', bitrate: '-', codec: '-', format: '-' });

  const forceProxy = forceProxyForKey === activeChannelKey;
  const activeRetryTick = retryState.key === activeChannelKey ? retryState.tick : 0;

  const controlsVisibleRef = useRef(controlsVisible);
  controlsVisibleRef.current = controlsVisible;
  const showSettingsMenuRef = useRef(showSettingsMenu);
  showSettingsMenuRef.current = showSettingsMenu;
  const showQualityMenuRef = useRef(showQualityMenu);
  showQualityMenuRef.current = showQualityMenu;

  const parsedTitle = useMemo(() => parseChannelDisplay(title), [title]);
  const displayTitle = parsedTitle.cleanName || title;

  const activeQualityLabel =
    activeQuality >= 0
      ? qualities.find((q) => q.index === activeQuality)?.label || 'Auto'
      : qualities.length > 0
      ? 'Auto'
      : parsedTitle.qualityBadge || 'Auto';

  const formatTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) return '00:00';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const revealControls = useCallback(() => {
    if (!controlsVisibleRef.current) {
      setControlsVisible(true);
      const v = videoRef.current;
      if (v && !isLive) {
        setCurrentTime(v.currentTime || 0);
        if (Number.isFinite(v.duration)) setDuration(v.duration);
      }
    }
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!showSettingsMenuRef.current && !showQualityMenuRef.current) {
        setControlsVisible(false);
      }
    }, 3000);
  }, [isLive]);

  const handleContainerMouseMove = useCallback(() => {
    const now = Date.now();
    if (controlsVisibleRef.current && now - lastMoveRevealRef.current < 350) {
      return;
    }
    lastMoveRevealRef.current = now;
    revealControls();
  }, [revealControls]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  // Keep Firebase ID token fresh during long (>1h) playback sessions
  useEffect(() => {
    if (!firebaseUser) {
      authTokenRef.current = null;
      return;
    }
    let cancelled = false;
    const refresh = () => {
      getIdToken()
        .then((tok) => {
          if (!cancelled) authTokenRef.current = tok;
        })
        .catch(() => {});
    };
    refresh();
    const id = window.setInterval(refresh, 45 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [firebaseUser, getIdToken]);

  // Show OSD and reset preview timer whenever channel/title changes (independent of menus!)
  useEffect(() => {
    revealControls();
    autoProxiedRef.current = false;
    reconnectAttemptRef.current = 0;
    lastReportedTimeSecRef.current = -1;
    setActiveProxied(false);
    setUserPaused(false);
    setCurrentTime(0);
    setDuration(0);
    setShowQualityMenu(false);
    setShowSettingsMenu(false);
    setErrorState(null);
    setPreviewRemaining(previewLimitSeconds);
    setPreviewExpired(false);
    setCustomSubUrl(null);
    setCustomSubName('');
    setSubtitleTrackBlobUrl(null);
    setSubtitlesEnabled(true);
    setSubtitleOffsetSec(0);
    setSubtitleStatusMsg(null);
  }, [src, title, channelId, previewLimitSeconds, revealControls]);

  // Clear preview lock immediately if admin activates user in real time
  useEffect(() => {
    if (hasFullAccess) {
      setPreviewExpired(false);
      setPaymentModalOpen(false);
    }
  }, [hasFullAccess]);

  // Show SilviuTv brand logo overlay for 5 seconds every time a channel/stream is entered
  useEffect(() => {
    if (!src) {
      setIntroLogoPhase('hidden');
      return;
    }
    setIntroLogoPhase('visible');
    const fadeTimer = window.setTimeout(() => {
      setIntroLogoPhase('fading');
    }, 700);
    const hideTimer = window.setTimeout(() => {
      setIntroLogoPhase('hidden');
    }, 1000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [src, channelId]);

  // Screen Wake Lock while playing
  useEffect(() => {
    if (!playing || !('wakeLock' in navigator)) return;
    let active = true;
    navigator.wakeLock
      .request('screen')
      .then((sentinel) => {
        if (active) wakeLockRef.current = sentinel;
        else sentinel.release().catch(() => {});
      })
      .catch(() => {});
    return () => {
      active = false;
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [playing]);

  // Sleep Timer
  useEffect(() => {
    if (!sleepMinutes) return;
    const id = window.setTimeout(() => {
      videoRef.current?.pause();
      setSleepMinutes(0);
    }, sleepMinutes * 60_000);
    return () => window.clearTimeout(id);
  }, [sleepMinutes]);

  // Cleanup player instances helper
  const destroyPlayers = useCallback(() => {
    tearingDownRef.current = true;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.pause();
        mpegtsRef.current.unload();
        mpegtsRef.current.detachMediaElement();
        mpegtsRef.current.destroy();
      } catch {
        // ignore cleanup error
      }
      mpegtsRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      if (videoRef.current.hasAttribute('src')) {
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
    }
    window.setTimeout(() => {
      tearingDownRef.current = false;
    }, 0);
  }, []);

  // Enforce 20-second preview countdown while playing
  useEffect(() => {
    if (isSuspended) {
      destroyPlayers();
      setPlaying(false);
      return;
    }
    if (!isPreviewLimited || previewExpired || !src || errorState) return;
    if (!playing) return;

    const timer = window.setInterval(() => {
      setPreviewRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setPreviewExpired(true);
          setPlaying(false);
          destroyPlayers();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isSuspended, isPreviewLimited, previewExpired, playing, src, errorState, destroyPlayers]);

  // Main Playback Engine Setup
  useEffect(() => {
    if (embedUrl) {
      destroyPlayers();
      setErrorState(null);
      setBuffering(false);
      setPlaying(!isSuspended && !previewExpired);
      if (!isSuspended && !previewExpired) {
        onStreamStatusRef.current?.("online");
      }
      return;
    }
    const video = videoRef.current;
    if (!video || !src) return;
    if (isSuspended || previewExpired) {
      destroyPlayers();
      setBuffering(false);
      setPlaying(false);
      return;
    }

    let cancelled = false;
    const boundChannelKey = `${channelId || ''}::${src}`;
    const reportBoundStatus = (status: 'online' | 'offline', reason?: string) => {
      if (cancelled || activeChannelKeyRef.current !== boundChannelKey) return;
      onStreamStatusRef.current?.(status, reason);
    };

    destroyPlayers();
    tearingDownRef.current = false;
    setErrorState(null);
    setBuffering(true);
    setQualities([]);
    setAudioTracks([]);
    setSubtitleTracks([]);

    const format = detectStreamFormat(src);
    if (format === 'unsupported') {
      setBuffering(false);
      setErrorState({
        unsupported: true,
        message: 'Acest protocol (RTMP / DRM) nu poate fi redat direct în browser.',
      });
      reportBoundStatus('offline', 'Protocol nesuportat');
      return;
    }

    const scheduleReconnect = (errMsg: string) => {
      if (cancelled) return;
      // Automatic fallback through /api/proxy whenever a direct stream fails
      if (!isProxiedRef.current && !autoProxiedRef.current && features.proxy !== false) {
        autoProxiedRef.current = true;
        reconnectAttemptRef.current = 0;
        markHostNeedsProxy(src);
        setForceProxyForKey(boundChannelKey);
        return;
      }

      const delays = [600, 2000, 4000];
      const attempt = reconnectAttemptRef.current;
      if (attempt < delays.length) {
        const delay = delays[attempt];
        reconnectTimerRef.current = window.setTimeout(() => {
          if (!cancelled) {
            reconnectAttemptRef.current = attempt + 1;
            setRetryState((prev) => ({
              key: boundChannelKey,
              tick: prev.key === boundChannelKey ? prev.tick + 1 : 1,
            }));
          }
        }, delay);
      } else {
        setBuffering(false);
        setErrorState({ message: errMsg });
        reportBoundStatus('offline', errMsg);
        logClientError('playback', errMsg, title).catch(() => {});
      }
    };
    onFailureRef.current = scheduleReconnect;

    (async () => {
      const token = firebaseUser ? authTokenRef.current || (await getIdToken()) : null;
      if (token) authTokenRef.current = token;
      if (cancelled) return;
      const effectiveMode = forceProxy ? 'always' : preferences.proxyMode || 'auto';
      const resolvedUrl = resolvePlaybackUrl(src, effectiveMode, token, features.proxy);
      const isProxied = resolvedUrl.includes('/api/proxy');
      isProxiedRef.current = isProxied;
      setActiveProxied(isProxied);

      if (format === 'hls') {
        if (Hls.isSupported()) {
          const isVod = !isLive;
          const startPos = isVod && initialPositionRef.current > 5 ? initialPositionRef.current : -1;
          let mediaRecoveryAttempts = 0;
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            startFragPrefetch: true,
            capLevelToPlayerSize: true,
            capLevelOnFPSDrop: true,
            startPosition: startPos,
            maxBufferLength: isVod ? 30 : 18,
            maxMaxBufferLength: isVod ? 60 : 36,
            backBufferLength: isVod ? 20 : 10,
            maxBufferHole: 0.5,
            highBufferWatchdogPeriod: 2,
            nudgeMaxRetry: 5,
            liveSyncDurationCount: 3,
            liveMaxLatencyDurationCount: 8,
            manifestLoadingTimeOut: isProxied ? (isVod ? 20000 : 10000) : isVod ? 10000 : 5000,
            manifestLoadingMaxRetry: isProxied ? (isVod ? 3 : 2) : 0,
            manifestLoadingRetryDelay: isVod ? 750 : 350,
            levelLoadingTimeOut: isProxied ? (isVod ? 20000 : 10000) : isVod ? 10000 : 5000,
            levelLoadingMaxRetry: isProxied ? (isVod ? 3 : 2) : 0,
            fragLoadingTimeOut: isVod ? 25000 : 12000,
            fragLoadingMaxRetry: isVod ? 4 : 3,
            xhrSetup: (xhr) => {
              const liveToken = authTokenRef.current;
              if (isProxied && liveToken) {
                xhr.setRequestHeader('Authorization', `Bearer ${liveToken}`);
              }
            },
          });
          hlsRef.current = hls;
          hls.loadSource(resolvedUrl);
          hls.attachMedia(video);

          hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
            if (cancelled) return;
            reconnectAttemptRef.current = 0;
            reportBoundStatus('online');
            const lvls = (data.levels || []).map((l, idx) => ({
              index: idx,
              label: l.height ? `${l.height}p` : `${Math.round((l.bitrate || 0) / 1000)} kbps`,
            }));
            setQualities(lvls);
            setActiveQuality(-1);
            if (!isLive && initialPositionRef.current > 5) {
              video.currentTime = initialPositionRef.current;
            }
            video.play().catch(() => {
              setBuffering(false);
            });
          });

          hls.on(Hls.Events.LEVEL_SWITCHED, (_ev, data) => {
            const lvl = hls.levels[data.level];
            if (lvl) {
              setStreamDetails({
                resolution: lvl.width && lvl.height ? `${lvl.width}x${lvl.height}` : '-',
                bitrate: lvl.bitrate ? `${Math.round(lvl.bitrate / 1000)} kbps` : '-',
                codec: [lvl.videoCodec, lvl.audioCodec].filter(Boolean).join(', ') || '-',
                format: 'HLS',
              });
            }
          });

          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_ev, data) => {
            setAudioTracks(
              (data.audioTracks || []).map((a, idx) => ({
                index: idx,
                label: a.name || a.lang || `Audio ${idx + 1}`,
              }))
            );
          });

          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_ev, data) => {
            const tracks = data.subtitleTracks || [];
            setSubtitleTracks(
              tracks.map((s, idx) => ({
                index: idx,
                label: s.name || s.lang || `Subtitrare ${idx + 1}`,
              }))
            );
            if (!isLive && tracks.length > 0) {
              const preferredIdx = tracks.findIndex(
                (s) => s.default || /^ro\b|român/i.test(`${s.lang || ''} ${s.name || ''}`)
              );
              const pick = preferredIdx >= 0 ? preferredIdx : src.includes('/api/yt-stream/') ? 0 : -1;
              if (pick >= 0) {
                hls.subtitleTrack = pick;
                hls.subtitleDisplay = true;
                setActiveSubtitle(pick);
              }
            }
          });

          hls.on(Hls.Events.ERROR, (_ev, data) => {
            // Instant proxy switch on direct CORS / network-0 failure (don't wait for retries)
            if (
              !isProxiedRef.current &&
              !autoProxiedRef.current &&
              features.proxy !== false &&
              data.type === Hls.ErrorTypes.NETWORK_ERROR &&
              (data.response?.code === 0 || !data.response?.code) &&
              (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
                data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
                data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR)
            ) {
              scheduleReconnect(t('player.errorMessage'));
              return;
            }
            if (!data.fatal) return;
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryAttempts < 2) {
              mediaRecoveryAttempts += 1;
              if (mediaRecoveryAttempts === 2) {
                hls.swapAudioCodec();
              }
              hls.recoverMediaError();
              return;
            }
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              scheduleReconnect(t('player.errorMessage'));
              return;
            }
            scheduleReconnect(t('player.errorMessage'));
          });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = resolvedUrl;
          video.play().catch(() => {});
        } else {
          setErrorState({ message: 'Browserul nu suportă redarea HLS.' });
        }
      } else if (format === 'mpegts') {
        try {
          const mpegts = await loadMpegts();
          if (cancelled) return;
          if (mpegts.getFeatureList().mseLivePlayback) {
            const player = mpegts.createPlayer(
              {
                type: 'mpegts',
                isLive,
                url: resolvedUrl,
              },
              {
                enableWorker: true,
                enableStashBuffer: true,
                stashInitialSize: 128 * 1024,
                autoCleanupSourceBuffer: true,
                autoCleanupMaxBackwardDuration: 20,
                autoCleanupMinBackwardDuration: 10,
                liveBufferLatencyChasing: isLive,
                liveBufferLatencyMaxLatency: 5,
                liveBufferLatencyMinRemain: 1.5,
                liveBufferLatencyChasingOnPaused: false,
              }
            );
            mpegtsRef.current = player;
            player.attachMediaElement(video);
            player.load();
            const playRes = player.play();
            if (playRes && typeof playRes.catch === 'function') {
              playRes.catch(() => {
                setBuffering(false);
              });
            }
            setStreamDetails({ resolution: '-', bitrate: '-', codec: 'MPEG-TS', format: 'MPEG-TS' });
            player.on(mpegts.Events.ERROR, () => {
              scheduleReconnect(t('player.errorMessage'));
            });
          } else {
            video.src = resolvedUrl;
            video.play().catch(() => {});
          }
        } catch {
          if (!cancelled) {
            scheduleReconnect(t('player.errorMessage'));
          }
        }
      } else {
        video.src = resolvedUrl;
        if (!isLive && initialPositionRef.current > 5) {
          video.currentTime = initialPositionRef.current;
        }
        setStreamDetails({ resolution: '-', bitrate: '-', codec: 'HTML5 Natív', format: 'MP4/WebM' });
        video.play().catch(() => {});
      }
    })();

    return () => {
      cancelled = true;
      destroyPlayers();
    };
  }, [src, channelId, forceProxy, activeRetryTick, preferences.proxyMode, features.proxy, isSuspended, previewExpired, isLive, embedUrl, destroyPlayers]);

  // Save VOD progress every 10s (uses ref so parent re-renders never reset the interval)
  useEffect(() => {
    if (isLive) return;
    const interval = window.setInterval(() => {
      const cb = onProgressRef.current;
      const v = videoRef.current;
      if (cb && v && !v.paused && v.duration > 0) {
        cb(v.currentTime, v.duration);
      }
    }, 10000);
    return () => window.clearInterval(interval);
  }, [isLive]);

  // Live playback heartbeat so Admin Monitoring sees immediately what each visitor watches and for how long
  const isActivelyWatching = Boolean(title && src && !errorState && !userPaused);
  useEffect(() => {
    if (!isActivelyWatching) return;
    const resolvedType: 'live' | 'movie' | 'series' = mediaType || (isLive ? 'live' : 'movie');
    let cancelled = false;

    const sendWatchPing = async (isPlayingNow: boolean, keepalive = false) => {
      const token = firebaseUser ? await getIdToken() : null;
      if (cancelled && !keepalive) return;
      await reportAnalyticsEvent({
        path: window.location.pathname || (isLive ? '/live' : '/movies'),
        guestName,
        token,
        isHeartbeat: true,
        keepalive,
        watching: {
          title,
          mediaType: resolvedType,
          channelId: channelId || '',
          group: group || '',
          playing: isPlayingNow,
        },
      });
    };

    sendWatchPing(true);
    const timer = window.setInterval(() => {
      sendWatchPing(true);
    }, 10_000);
    const onPageHide = () => {
      sendWatchPing(false, true);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onPageHide);
      sendWatchPing(false, true);
    };
  }, [isActivelyWatching, title, src, mediaType, isLive, channelId, group, firebaseUser, guestName, getIdToken]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      setUserPaused(false);
      v.play().catch(() => {});
    } else {
      setUserPaused(true);
      v.pause();
    }
    revealControls();
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    revealControls();
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
    revealControls();
  };

  const togglePip = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      // ignore
    }
  };




  const [overlayCues, setOverlayCues] = useState<ParsedSubCue[]>([]);
  const [activeOverlayText, setActiveOverlayText] = useState('');
  const lastOverlayTextRef = useRef('');
  const subtitlesEnabledRef = useRef(subtitlesEnabled);
  subtitlesEnabledRef.current = subtitlesEnabled;
  const subtitleOffsetRef = useRef(subtitleOffsetSec);
  subtitleOffsetRef.current = subtitleOffsetSec;

  // Cleanup native track blob URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (subtitleTrackBlobUrl) URL.revokeObjectURL(subtitleTrackBlobUrl);
    };
  }, [subtitleTrackBlobUrl]);

  useEffect(() => {
    // If user uploaded a custom file directly in player settings, overlayCues is already populated
    if (customSubUrl) return;
    let aborted = false;
    const loadSub = async () => {
      let activeUrl = (subtitleUrl || '').trim();
      // Skip subtitle lookup HTTP call for Live TV streams (subtitles are bound to VOD movies/series)
      if (!activeUrl && src && !isLive) {
        try {
          const qs = new URLSearchParams({
            movieId: channelId || '',
            url: src,
          });
          if (subtitleLookupUrl && subtitleLookupUrl !== src) {
            qs.set('altUrl', subtitleLookupUrl);
          }
          const lr = await fetch(`/api/subtitles/lookup?${qs.toString()}`);
          if (lr.ok) {
            const ld = await lr.json();
            if (ld?.url) activeUrl = String(ld.url).trim();
          }
        } catch {
          // Ignore optional subtitle lookup failure
        }
      }
      if (aborted) return;
      if (!activeUrl) {
        setOverlayCues([]);
        setSubtitleTrackBlobUrl(null);
        setSubtitleStatusMsg(null);
        if (lastOverlayTextRef.current !== '') {
          lastOverlayTextRef.current = '';
          setActiveOverlayText('');
        }
        return;
      }

      const fetchSubText = async (urlToFetch: string): Promise<string> => {
        try {
          const r = await fetch(urlToFetch);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const buf = await r.arrayBuffer();
          return decodeSubtitleBuffer(buf);
        } catch (directErr) {
          // Automatic CORS/mixed-content fallback through /api/proxy for external subtitle URLs
          if (/^https?:\/\//i.test(urlToFetch) && features.proxy !== false) {
            const token = firebaseUser ? authTokenRef.current || (await getIdToken()) : null;
            const proxied = buildProxyUrl(urlToFetch, token);
            const pr = await fetch(proxied, {
              headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            });
            if (!pr.ok) throw new Error('Proxy HTTP ' + pr.status);
            const buf = await pr.arrayBuffer();
            return decodeSubtitleBuffer(buf);
          }
          throw directErr;
        }
      };

      try {
        const txt = await fetchSubText(activeUrl);
        if (aborted) return;
        const parsed = parseVttOrSrtCues(txt);
        setOverlayCues(parsed);
        setSubtitlesEnabled(true);
        setSubtitleStatusMsg(
          parsed.length > 0
            ? `Subtitrare activă (${parsed.length} replici)`
            : 'Fișierul de subtitrare nu conține replici valide.'
        );
        if (parsed.length > 0) {
          const vttText = txt.trimStart().startsWith('WEBVTT') ? txt : srtToVtt(txt);
          const blobUrl = URL.createObjectURL(new Blob([vttText], { type: 'text/vtt;charset=utf-8' }));
          setSubtitleTrackBlobUrl(blobUrl);
        } else {
          setSubtitleTrackBlobUrl(null);
        }
      } catch (err) {
        console.warn('Subtitle load error:', activeUrl, err);
        if (!aborted) {
          setOverlayCues([]);
          setSubtitleTrackBlobUrl(null);
          setSubtitleStatusMsg('Nu s-a putut încărca fișierul de subtitrare.');
        }
      }
    };
    loadSub();
    return () => {
      aborted = true;
    };
  }, [customSubUrl, subtitleUrl, subtitleLookupUrl, channelId, src, isLive, features.proxy, firebaseUser, getIdToken]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || overlayCues.length === 0 || !subtitlesEnabled) {
      if (lastOverlayTextRef.current !== '') {
        lastOverlayTextRef.current = '';
        setActiveOverlayText('');
      }
      return;
    }
    const syncCue = () => {
      if (!subtitlesEnabledRef.current) {
        if (lastOverlayTextRef.current !== '') {
          lastOverlayTextRef.current = '';
          setActiveOverlayText('');
        }
        return;
      }
      const t = (v.currentTime || 0) + subtitleOffsetRef.current;
      const nextText = getActiveCuesText(overlayCues, t);
      if (nextText !== lastOverlayTextRef.current) {
        lastOverlayTextRef.current = nextText;
        setActiveOverlayText(nextText);
      }
    };
    syncCue();
    v.addEventListener('timeupdate', syncCue);
    v.addEventListener('seeked', syncCue);
    // Use native <track> ONLY during iOS Safari native video fullscreen where HTML overlays are hidden
    const onWebkitFsBegin = () => {
      for (let i = 0; i < v.textTracks.length; i++) {
        if (v.textTracks[i].label === 'SilTV Sub') {
          v.textTracks[i].mode = subtitlesEnabledRef.current ? 'showing' : 'disabled';
        }
      }
    };
    const onWebkitFsEnd = () => {
      for (let i = 0; i < v.textTracks.length; i++) {
        if (v.textTracks[i].label === 'SilTV Sub') {
          v.textTracks[i].mode = 'hidden';
        }
      }
    };
    v.addEventListener('webkitbeginfullscreen', onWebkitFsBegin as EventListener);
    v.addEventListener('webkitendfullscreen', onWebkitFsEnd as EventListener);
    return () => {
      v.removeEventListener('timeupdate', syncCue);
      v.removeEventListener('seeked', syncCue);
      v.removeEventListener('webkitbeginfullscreen', onWebkitFsBegin as EventListener);
      v.removeEventListener('webkitendfullscreen', onWebkitFsEnd as EventListener);
    };
  }, [overlayCues, subtitlesEnabled, subtitleOffsetSec, embedUrl]);

  const handleSubtitleUpload = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const text = decodeSubtitleBuffer(buf);
      const parsed = parseVttOrSrtCues(text);
      const vtt = text.trimStart().startsWith('WEBVTT') ? text : srtToVtt(text);
      const blobUrl = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt;charset=utf-8' }));
      setCustomSubUrl(`custom:${Date.now()}`);
      setSubtitleTrackBlobUrl(blobUrl);
      setCustomSubName(file.name);
      setOverlayCues(parsed);
      setSubtitlesEnabled(true);
      setSubtitleOffsetSec(0);
      setSubtitleStatusMsg(
        parsed.length > 0
          ? `${file.name} (${parsed.length} replici)`
          : 'Fișierul nu conține replici .srt / .vtt valide.'
      );
      if (hlsRef.current && activeSubtitle >= 0) {
        hlsRef.current.subtitleDisplay = false;
        hlsRef.current.subtitleTrack = -1;
        setActiveSubtitle(-1);
      }
    } catch (err) {
      console.warn('Subtitle upload parse error:', err);
      setSubtitleStatusMsg('Eroare la citirea fișierului de subtitrare.');
    }
  };

  const hasLoadedOverlaySub = overlayCues.length > 0;
  const hasAnySubActive =
    (hasLoadedOverlaySub && subtitlesEnabled) ||
    (!hasLoadedOverlaySub && activeSubtitle >= 0);

  // Player keyboard shortcuts (F, M, Space, Left/Right seek or volume, I info)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT'
      ) {
        return;
      }
      const v = videoRef.current;
      if (!v) return;
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShowDetails((s) => !s);
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') {
        if (!isLive && v.duration) {
          v.currentTime = Math.min(v.duration, v.currentTime + 10);
        } else {
          v.volume = Math.min(1, v.volume + 0.1);
          setVolume(v.volume);
        }
        revealControls();
      } else if (e.key === 'ArrowLeft') {
        if (!isLive && v.duration) {
          v.currentTime = Math.max(0, v.currentTime - 10);
        } else {
          v.volume = Math.max(0, v.volume - 0.1);
          setVolume(v.volume);
        }
        revealControls();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLive]);

  const objectFitClass =
    aspectMode === 'cover'
      ? 'object-cover'
      : aspectMode === 'fill'
      ? 'object-fill'
      : 'object-contain';

  return (
    <div
      ref={containerRef}
      onMouseMove={handleContainerMouseMove}
      onTouchEnd={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, input, select, a, label')) {
          revealControls();
          return;
        }
        const now = Date.now();
        if (now - lastTapRef.current < 280) {
          toggleFullscreen();
        }
        lastTapRef.current = now;
        revealControls();
      }}
      className={`relative w-full aspect-video bg-[radial-gradient(ellipse_at_center,_#182542_0%,_#0b0f19_72%,_#070a12_100%)] rounded-2xl overflow-hidden border border-[#1c2538] select-none group ${className}`}
    >
      {embedUrl ? (
        !isSuspended && !previewExpired && (
          <iframe
            src={embedUrl}
            title={title}
            className="relative z-10 w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        )
      ) : (
      <>
      <video
        ref={videoRef}
        poster={poster}
        playsInline
        onPlay={() => {
          setPlaying(true);
          setUserPaused(false);
        }}
        onPlaying={() => {
          if (tearingDownRef.current) return;
          setPlaying(true);
          setBuffering(false);
          reconnectAttemptRef.current = 0;
          onStreamStatusRef.current?.('online');
        }}
        onCanPlay={() => setBuffering(false)}
        onWaiting={() => setBuffering(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={() => {
          if (isLive) return;
          const v = videoRef.current;
          if (v && Number.isFinite(v.duration)) setDuration(v.duration);
        }}
        onDurationChange={() => {
          if (isLive) return;
          const v = videoRef.current;
          if (v && Number.isFinite(v.duration)) setDuration(v.duration);
        }}
        onSeeked={() => {
          if (isLive) return;
          const v = videoRef.current;
          if (v) {
            lastReportedTimeSecRef.current = Math.floor(v.currentTime);
            setCurrentTime(v.currentTime);
          }
        }}
        onTimeUpdate={() => {
          // Live TV doesn't display seekbar/elapsed time; skip 4Hz React re-renders completely
          if (isLive || !controlsVisibleRef.current) return;
          const v = videoRef.current;
          if (!v) return;
          const sec = Math.floor(v.currentTime);
          if (sec !== lastReportedTimeSecRef.current) {
            lastReportedTimeSecRef.current = sec;
            setCurrentTime(v.currentTime);
          }
          if (Number.isFinite(v.duration) && Math.abs(v.duration - duration) >= 1) {
            setDuration(v.duration);
          }
        }}
        onEnded={() => onEndedRef.current?.()}
        onError={() => {
          if (tearingDownRef.current) return;
          if (!videoRef.current?.getAttribute('src') && !hlsRef.current && !mpegtsRef.current) return;
          if (!errorState) {
            onFailureRef.current(t('player.errorMessage'));
          }
        }}
        className={`relative z-10 w-full h-full ${objectFitClass} ${
          aspectMode === '4:3' ? 'aspect-[4/3] mx-auto' : ''
        }`}
      >
        {subtitleTrackBlobUrl && (
          <track
            kind="subtitles"
            label="SilTV Sub"
            srcLang="ro"
            src={subtitleTrackBlobUrl}
          />
        )}
      </video>
      {subtitlesEnabled && activeOverlayText && (
        <div className="pointer-events-none absolute inset-x-4 bottom-16 sm:bottom-20 z-30 flex justify-center px-2">
          <div className="max-w-[88%] rounded-lg bg-black/80 px-4 py-1.5 text-center text-white text-sm sm:text-lg md:text-xl font-semibold leading-snug whitespace-pre-line shadow-[0_2px_12px_rgba(0,0,0,0.85)]">
            {activeOverlayText}
          </div>
        </div>
      )}
      </>
      )}

      {/* SilviuTv channel intro brand logo overlay */}
      {introLogoPhase !== 'hidden' && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 z-20 flex items-center justify-center pointer-events-none transition-all duration-300 ease-out ${
            introLogoPhase === 'visible' ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
          }`}
        >
          <div className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-[#0b0f19]/92 border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.55)] flex flex-col items-center gap-1">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#3b82f6] shadow-[0_0_8px_#3b82f6]" />
              <span className="text-sm sm:text-base font-bold tracking-[0.18em] text-white drop-shadow-[0_2px_8px_rgba(59,130,246,0.5)] pl-[0.18em]">
                SilviuTv
              </span>
            </div>
            <div className="h-[1.5px] w-12 sm:w-16 rounded-full bg-gradient-to-r from-transparent via-[#3b82f6] to-transparent opacity-90" />
          </div>
        </div>
      )}

      {/* Discreet circular buffering indicator over last video frame (no black screen) */}
      {buffering && introLogoPhase === 'hidden' && !errorState && !previewExpired && !isSuspended && (
        <div
          role="status"
          aria-label="Se încarcă redarea"
          className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none"
        >
          <div className="w-11 h-11 rounded-full bg-[#0b0f19]/85 border border-white/15 flex items-center justify-center shadow-lg">
            <Loader2 className="w-5 h-5 animate-spin text-[#6ea1ff]" />
          </div>
        </div>
      )}

      {/* 20s Preview Live Countdown Pill (non-intrusive top-right) */}
      {isPreviewLimited && !previewExpired && !isSuspended && (
        <div className="absolute top-3 right-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#090C12]/92 border border-[#38BDF8]/40 text-xs text-white shadow-lg">
          <Clock className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
          <span className="tabular-nums font-semibold">
            Test gratuit: {previewRemaining}s
          </span>
          {accessMode === 'guest_preview' ? (
            <Link
              to="/auth/register"
              className="ml-1 px-2 py-0.5 rounded-md bg-[#38BDF8] text-[#090C12] font-bold hover:brightness-110 transition"
            >
              Cont nou
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setPaymentModalOpen(true)}
              className="ml-1 px-2 py-0.5 rounded-md bg-[#38BDF8] text-[#090C12] font-bold hover:brightness-110 transition"
            >
              Activează
            </button>
          )}
        </div>
      )}

      {/* Suspended Account Gate */}
      {isSuspended && (
        <div className="absolute inset-0 z-40 bg-[#090C12]/95 backdrop-blur-md flex items-center justify-center p-5 text-center">
          <div className="max-w-md space-y-3.5">
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto">
              <Ban className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white">Cont suspendat</h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Accesul la redare este suspendat momentan de administrator. Pentru detalii sau reactivare, contactează echipa SilTV.
            </p>
            <div className="pt-1 flex justify-center">
              <Link
                to="/contact"
                className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2"
              >
                <Phone className="w-4 h-4" />
                Contactează suportul
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* 20-Second Preview Expired Gate */}
      {!isSuspended && previewExpired && (
        <div className="absolute inset-0 z-40 bg-[#090C12]/95 backdrop-blur-md flex items-center justify-center p-5 text-center">
          <div className="max-w-md space-y-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[#38BDF8] flex items-center justify-center mx-auto">
              {accessMode === 'guest_preview' ? (
                <Lock className="w-6 h-6" />
              ) : (
                <CreditCard className="w-6 h-6" />
              )}
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-white">
              Testul de {previewLimitSeconds} secunde s-a încheiat
            </h3>
            {accessMode === 'guest_preview' ? (
              <>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Pentru a continua vizionarea, înregistrează-te rapid cu contul tău{' '}
                  <span className="text-white font-semibold">Google (Gmail)</span> sau cu{' '}
                  <span className="text-white font-semibold">Email și Parolă</span>.
                </p>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  <Link
                    to="/auth/register"
                    className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2 hover:brightness-110 transition"
                  >
                    <UserPlus className="w-4 h-4" />
                    Înregistrează-te (Gmail / Email)
                  </Link>
                  <Link
                    to="/auth/login"
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium inline-flex items-center"
                  >
                    Autentificare
                  </Link>
                </div>
              </>
            ) : (
              <>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Ai contul creat, dar accesul complet necesită activare. Alege o metodă de plată (Stripe, PayPal etc.) pentru vizionare nelimitată.
                </p>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentModalOpen(true)}
                    className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2 hover:brightness-110 transition"
                  >
                    <CreditCard className="w-4 h-4" />
                    Plătește și activează contul
                  </button>
                  <Link
                    to="/plans"
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium inline-flex items-center"
                  >
                    Vezi toate planurile
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {!embedUrl && (
        <>
      {/* Top OSD (Channel number, clean name, LIVE badge & quality) */}
      <div
        className={`absolute inset-x-0 top-0 z-20 p-3.5 sm:p-4 bg-gradient-to-b from-[#0b0f19]/85 via-[#0b0f19]/40 to-transparent flex items-start justify-between transition-opacity duration-200 pointer-events-none ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {channelNumber !== undefined && (
            <span className="px-2 py-0.5 rounded bg-white/15 text-xs font-mono tabular-nums text-white shrink-0">
              {String(channelNumber).padStart(2, '0')}
            </span>
          )}
          <span className="text-sm sm:text-base font-semibold text-white truncate">
            {displayTitle}
          </span>
          {isLive && (
            <span className="px-2 py-0.5 rounded text-xs font-bold tracking-wide bg-[#dc2626] text-white shrink-0">
              LIVE
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-white/90 shrink-0">
          {activeProxied && (
            <span className="px-2 py-0.5 rounded bg-[#3b82f6]/85 text-white text-xs font-medium">
              Proxy
            </span>
          )}
          {streamDetails.resolution !== '-' && (
            <span className="px-2 py-0.5 rounded bg-[#0b0f19]/65 border border-white/15 tabular-nums text-xs">
              {streamDetails.resolution}
            </span>
          )}
        </div>
      </div>

      {/* Stream Technical Details Overlay */}
      {showDetails && (
        <div className="absolute top-14 right-4 z-30 w-64 bg-[#121a2b]/95 border border-[#1c2538] rounded-xl p-3.5 text-xs text-[#eef2f9] space-y-1.5 shadow-xl">
          <div className="flex items-center justify-between font-semibold mb-1">
            <span>Detalii stream</span>
            <button
              type="button"
              onClick={() => setShowDetails(false)}
              className="min-h-[32px] px-2 text-[#9aa7bd] hover:text-white rounded-md"
            >
              Închide
            </button>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9aa7bd]">Format:</span>
            <span className="tabular-nums">{streamDetails.format}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9aa7bd]">Rezoluție:</span>
            <span className="tabular-nums">{streamDetails.resolution}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9aa7bd]">Bitrate:</span>
            <span className="tabular-nums">{streamDetails.bitrate}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9aa7bd]">Codec:</span>
            <span className="truncate max-w-[140px]">{streamDetails.codec}</span>
          </div>
        </div>
      )}

      {/* Playback Error Overlay with Retry + 2 Alternative Channels */}
      {errorState && (
        <div className="absolute inset-0 z-30 bg-[#0b0f19]/92 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-6 text-center overflow-y-auto">
          <div className="w-full max-w-md space-y-3.5">
            <div className="space-y-1.5">
              <div className="w-10 h-10 rounded-full bg-[#3a2c12] text-[#f3c76b] flex items-center justify-center mx-auto">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-[#eef2f9]">
                Nu putem încărca {displayTitle}
              </h3>
              <p className="text-xs sm:text-sm text-[#9aa7bd] leading-relaxed">
                {errorState.unsupported
                  ? errorState.message
                  : 'Streamul nu răspunde momentan sau sursa este temporar indisponibilă.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {errorState.unsupported ? (
                <>
                  <a
                    href={buildVlcUrl(src)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs sm:text-sm font-medium transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Deschide în player extern
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(src);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 2000);
                    }}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#121a2b] border border-[#1c2538] hover:border-[#3b82f6] text-xs sm:text-sm text-[#eef2f9] transition-colors"
                  >
                    <Copy className="w-4 h-4" />
                    {copiedUrl ? 'URL copiat' : 'Copiază URL'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      reconnectAttemptRef.current = 0;
                      setRetryState((prev) => ({
                        key: activeChannelKey,
                        tick: prev.key === activeChannelKey ? prev.tick + 1 : 1,
                      }));
                    }}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs sm:text-sm font-medium transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Reîncearcă
                  </button>
                  {!activeProxied && features.proxy !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        markHostNeedsProxy(src);
                        setForceProxyForKey(activeChannelKey);
                        reconnectAttemptRef.current = 0;
                        setRetryState((prev) => ({
                          key: activeChannelKey,
                          tick: prev.key === activeChannelKey ? prev.tick + 1 : 1,
                        }));
                      }}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#121a2b] border border-[#1c2538] hover:border-[#3b82f6] text-xs sm:text-sm text-[#eef2f9] transition-colors"
                    >
                      Încearcă prin proxy
                    </button>
                  )}
                  {(!alternativeChannels || alternativeChannels.length === 0) && onNextChannel && (
                    <button
                      type="button"
                      onClick={onNextChannel}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#121a2b] border border-[#1c2538] hover:border-[#3b82f6] text-xs sm:text-sm text-[#eef2f9] transition-colors"
                    >
                      <SkipForward className="w-4 h-4" />
                      Canalul următor
                    </button>
                  )}
                </>
              )}
            </div>

            {alternativeChannels && alternativeChannels.length > 0 && (
              <div className="pt-2 border-t border-[#1c2538] space-y-2">
                <p className="text-xs text-[#9aa7bd]">Canale alternative disponibile:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {alternativeChannels.slice(0, 2).map((alt) => {
                    const altParsed = parseChannelDisplay(alt.name);
                    return (
                      <button
                        key={alt.id}
                        type="button"
                        onClick={alt.onSelect}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-[#121a2b] border border-[#1c2538] hover:border-[#3b82f6] flex items-center gap-2.5 text-left transform-gpu transition-[transform,border-color] duration-200 ease-out hover:scale-[1.02] motion-reduce:hover:scale-100 motion-reduce:transition-none"
                      >
                        <div className="w-8 h-8 rounded-lg bg-[#e8edf5] p-1 flex items-center justify-center shrink-0 overflow-hidden">
                          {alt.logo ? (
                            <img
                              src={alt.logo}
                              alt=""
                              referrerPolicy="strict-origin-when-cross-origin"
                              className="max-w-full max-h-full object-contain"
                            />
                          ) : (
                            <span className="text-xs font-bold text-[#121a2b]">
                              {altParsed.cleanName.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-medium text-[#eef2f9] truncate">
                          {altParsed.cleanName}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Controls */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 px-2.5 py-2 sm:px-4 sm:py-3 bg-gradient-to-t from-[#0b0f19]/90 via-[#0b0f19]/55 to-transparent transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Seekbar */}
        {!isLive && duration > 0 && (
          <input
            type="range"
            min={0}
            max={duration}
            value={currentTime}
            onChange={(e) => {
              const nextVal = Number(e.target.value);
              const v = videoRef.current;
              if (v) v.currentTime = nextVal;
              lastReportedTimeSecRef.current = Math.floor(nextVal);
              setCurrentTime(nextVal);
            }}
            aria-label="Poziție redare"
            style={{ accentColor: '#3b82f6' }}
            className="w-full h-1.5 mb-2 cursor-pointer"
          />
        )}

        <div className="flex items-center justify-between gap-1 sm:gap-3">
          <div className="flex items-center gap-0.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pauză' : 'Redare'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white hover:bg-white/15 active:bg-white/20"
            >
              {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Sunet pornit' : 'Mut'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white hover:bg-white/15 active:bg-white/20"
              >
                {muted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (videoRef.current) {
                    videoRef.current.volume = val;
                    videoRef.current.muted = val === 0;
                    setMuted(val === 0);
                  }
                }}
                aria-label="Volum"
                style={{ accentColor: '#3b82f6' }}
                className="hidden sm:block w-20 h-1 cursor-pointer"
              />
            </div>

            {!isLive && (
              <span className="text-xs text-white/90 tabular-nums truncate">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 relative shrink-0">
            {/* Visible Subtitles (CC) Toggle Button for VOD or when subtitles exist */}
            {(!isLive || hasLoadedOverlaySub || subtitleTracks.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  if (hasLoadedOverlaySub) {
                    setSubtitlesEnabled((prev) => !prev);
                  } else if (subtitleTracks.length > 0) {
                    const nextIdx = activeSubtitle >= 0 ? -1 : 0;
                    setActiveSubtitle(nextIdx);
                    if (hlsRef.current) {
                      hlsRef.current.subtitleTrack = nextIdx;
                      hlsRef.current.subtitleDisplay = nextIdx >= 0;
                    }
                  } else {
                    setShowQualityMenu(false);
                    setShowSettingsMenu(true);
                  }
                  revealControls();
                }}
                aria-label={hasAnySubActive ? 'Oprește subtitrarea' : 'Pornește subtitrarea'}
                title={
                  hasLoadedOverlaySub
                    ? subtitlesEnabled
                      ? 'Subtitrare activă (apasă pentru oprire)'
                      : 'Subtitrare oprită (apasă pentru pornire)'
                    : subtitleTracks.length > 0
                    ? 'Comută subtitrarea'
                    : 'Încarcă subtitrare (.srt / .vtt)'
                }
                className={`min-w-[44px] min-h-[44px] px-2 flex items-center justify-center rounded-lg transition-colors ${
                  hasAnySubActive
                    ? 'bg-[#3b82f6] text-white'
                    : 'text-white hover:bg-white/15 active:bg-white/20'
                }`}
              >
                <Captions className="w-5 h-5" />
              </button>
            )}

            {/* Visible Quality Selector Button (min 44px) */}
            <button
              type="button"
              onClick={() => {
                setShowSettingsMenu(false);
                setShowQualityMenu((q) => !q);
              }}
              aria-label={`Calitate video: ${activeQualityLabel}`}
              aria-expanded={showQualityMenu}
              className={`min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center rounded-lg text-xs font-semibold transition-colors ${
                showQualityMenu
                  ? 'bg-[#3b82f6] text-white'
                  : 'text-white hover:bg-white/15 active:bg-white/20'
              }`}
            >
              {activeQualityLabel}
            </button>

            {/* Visible Picture-in-Picture Button (min 44px) */}
            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={togglePip}
                aria-label="Imagine în imagine"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white hover:bg-white/15 active:bg-white/20"
              >
                <PictureInPicture2 className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowDetails((s) => !s)}
              aria-label="Detalii stream"
              className="hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-lg text-white hover:bg-white/15 active:bg-white/20"
            >
              <Info className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowQualityMenu(false);
                setShowSettingsMenu((s) => !s);
              }}
              aria-label="Setări player"
              aria-expanded={showSettingsMenu}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white hover:bg-white/15 active:bg-white/20"
            >
              <Settings2 className="w-5 h-5" />
            </button>

            {/* Visible Fullscreen Button (min 44px) */}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Ieși din ecran complet' : 'Ecran complet'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white hover:bg-white/15 active:bg-white/20"
            >
              {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>

            {/* Quick Quality Popover */}
            {showQualityMenu && (
              <div className="absolute right-0 bottom-12 z-30 w-52 max-w-[calc(100vw-2rem)] bg-[#121a2b] border border-[#1c2538] rounded-xl p-2 text-xs text-[#eef2f9] space-y-1 shadow-xl">
                <div className="px-2 py-1 text-xs font-semibold text-[#9aa7bd]">Calitate video</div>
                {qualities.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveQuality(-1);
                        if (hlsRef.current) hlsRef.current.currentLevel = -1;
                        setShowQualityMenu(false);
                      }}
                      className={`w-full min-h-[40px] px-2.5 rounded-lg text-left flex items-center justify-between transition-colors ${
                        activeQuality === -1
                          ? 'bg-[#3b82f6] text-white font-semibold'
                          : 'hover:bg-white/5 text-[#eef2f9]'
                      }`}
                    >
                      <span>Auto</span>
                      {streamDetails.resolution !== '-' && activeQuality === -1 && (
                        <span className="text-xs opacity-85 tabular-nums">{streamDetails.resolution}</span>
                      )}
                    </button>
                    {qualities.map((q) => (
                      <button
                        key={q.index}
                        type="button"
                        onClick={() => {
                          setActiveQuality(q.index);
                          if (hlsRef.current) hlsRef.current.currentLevel = q.index;
                          setShowQualityMenu(false);
                        }}
                        className={`w-full min-h-[40px] px-2.5 rounded-lg text-left transition-colors ${
                          activeQuality === q.index
                            ? 'bg-[#3b82f6] text-white font-semibold'
                            : 'hover:bg-white/5 text-[#eef2f9]'
                        }`}
                      >
                        {q.label}
                      </button>
                    ))}
                  </>
                ) : (
                  <div className="px-2.5 py-2 text-xs text-[#9aa7bd] leading-relaxed">
                    Stream cu o singură calitate
                    {streamDetails.resolution !== '-' ? ` (${streamDetails.resolution})` : ''}.
                  </div>
                )}
              </div>
            )}

            {/* Player Settings Popover */}
            {showSettingsMenu && (
              <div className="absolute right-0 bottom-12 z-30 w-64 max-w-[calc(100vw-2rem)] max-h-[58vh] overflow-y-auto bg-[#121a2b] border border-[#1c2538] rounded-xl p-3 text-xs text-[#eef2f9] space-y-3 shadow-xl">
                {qualities.length > 0 && (
                  <div>
                    <label className="block text-[#9aa7bd] mb-1">Calitate</label>
                    <select
                      value={activeQuality}
                      onChange={(e) => {
                        const lvl = Number(e.target.value);
                        setActiveQuality(lvl);
                        if (hlsRef.current) hlsRef.current.currentLevel = lvl;
                      }}
                      className="w-full h-10 px-2 rounded-lg bg-[#0b0f19] border border-[#1c2538] text-xs"
                    >
                      <option value={-1}>Auto</option>
                      {qualities.map((q) => (
                        <option key={q.index} value={q.index}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {audioTracks.length > 0 && (
                  <div>
                    <label className="block text-[#9aa7bd] mb-1">Pistă audio</label>
                    <select
                      value={activeAudio}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setActiveAudio(idx);
                        if (hlsRef.current) hlsRef.current.audioTrack = idx;
                      }}
                      className="w-full h-10 px-2 rounded-lg bg-[#0b0f19] border border-[#1c2538] text-xs"
                    >
                      {audioTracks.map((a) => (
                        <option key={a.index} value={a.index}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[#9aa7bd] mb-1">Raport aspect</label>
                  <select
                    value={aspectMode}
                    onChange={(e) => setAspectMode(e.target.value as AspectMode)}
                    className="w-full h-10 px-2 rounded-lg bg-[#0b0f19] border border-[#1c2538] text-xs"
                  >
                    <option value="contain">Auto</option>
                    <option value="cover">16:9</option>
                    <option value="4:3">4:3</option>
                    <option value="fill">Umple</option>
                  </select>
                </div>

                {!isLive && (
                  <div>
                    <label className="block text-[#9aa7bd] mb-1">Viteză redare</label>
                    <select
                      value={playbackRate}
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        setPlaybackRate(r);
                        if (videoRef.current) videoRef.current.playbackRate = r;
                      }}
                      className="w-full h-10 px-2 rounded-lg bg-[#0b0f19] border border-[#1c2538] text-xs"
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                        <option key={r} value={r}>
                          {r}x
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="flex items-center gap-1.5 text-[#9aa7bd] mb-1">
                    <Moon className="w-3.5 h-3.5" />
                    Sleep timer
                  </label>
                  <select
                    value={sleepMinutes}
                    onChange={(e) => setSleepMinutes(Number(e.target.value))}
                    className="w-full h-10 px-2 rounded-lg bg-[#0b0f19] border border-[#1c2538] text-xs"
                  >
                    <option value={0}>Oprit</option>
                    <option value={15}>15 minute</option>
                    <option value={30}>30 minute</option>
                    <option value={60}>60 minute</option>
                    <option value={90}>90 minute</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[#9aa7bd]">
                      <Captions className="w-3.5 h-3.5" />
                      Subtitrări (.srt / .vtt)
                    </label>
                    {hasLoadedOverlaySub && (
                      <button
                        type="button"
                        onClick={() => setSubtitlesEnabled((v) => !v)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                          subtitlesEnabled
                            ? 'bg-[#3b82f6] text-white'
                            : 'bg-white/10 text-[#9aa7bd]'
                        }`}
                      >
                        {subtitlesEnabled ? 'Pornite' : 'Oprite'}
                      </button>
                    )}
                  </div>
                  {subtitleStatusMsg && (
                    <div className="text-[11px] text-emerald-300/90 leading-snug break-words">
                      {subtitleStatusMsg}
                    </div>
                  )}
                  {hasLoadedOverlaySub && (
                    <div className="flex items-center justify-between gap-1.5 bg-[#0b0f19] border border-[#1c2538] rounded-lg px-2 py-1.5">
                      <span className="text-[11px] text-[#9aa7bd]">Sincronizare:</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSubtitleOffsetSec((s) => Math.round((s - 0.5) * 10) / 10)}
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white text-[11px] font-mono"
                        >
                          -0.5s
                        </button>
                        <span className="text-[11px] font-mono tabular-nums min-w-[38px] text-center text-white">
                          {subtitleOffsetSec > 0 ? `+${subtitleOffsetSec}s` : `${subtitleOffsetSec}s`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSubtitleOffsetSec((s) => Math.round((s + 0.5) * 10) / 10)}
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white text-[11px] font-mono"
                        >
                          +0.5s
                        </button>
                      </div>
                    </div>
                  )}
                  {subtitleTracks.length > 0 && (
                    <select
                      value={activeSubtitle}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setActiveSubtitle(idx);
                        if (hlsRef.current) {
                          hlsRef.current.subtitleTrack = idx;
                          hlsRef.current.subtitleDisplay = idx >= 0;
                        }
                      }}
                      className="w-full h-10 px-2 rounded-lg bg-[#0b0f19] border border-[#1c2538] text-xs"
                    >
                      <option value={-1}>Fără subtitrare HLS</option>
                      {subtitleTracks.map((s) => (
                        <option key={s.index} value={s.index}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <label className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#3b82f6]/15 hover:bg-[#3b82f6]/25 border border-[#3b82f6]/40 text-[#93c5fd] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                    <Captions className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {customSubName ? `Schimbă (${customSubName})` : 'Încarcă fișier .srt / .vtt'}
                    </span>
                    <input
                      type="file"
                      accept=".srt,.vtt,text/vtt,application/x-subrip,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSubtitleUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {customSubUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomSubUrl(null);
                        setCustomSubName('');
                        setSubtitleTrackBlobUrl(null);
                        setOverlayCues([]);
                        setSubtitleOffsetSec(0);
                        setSubtitleStatusMsg(null);
                      }}
                      className="w-full py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-medium"
                    >
                      Elimină subtitrarea încărcată
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
        </>
      )}
      {paymentModalOpen && (
        <PaymentGateModal
          open={paymentModalOpen}
          onClose={() => setPaymentModalOpen(false)}
        />
      )}
    </div>
  );
};

export const VideoPlayer = memo(VideoPlayerInner);
