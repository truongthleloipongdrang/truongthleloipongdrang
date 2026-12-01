import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  ExternalLink,
  AlertCircle,
  Loader2,
  Film,
  Video as VideoIcon,
} from 'lucide-react';
import type { VideoAttachment } from '../types';
import {
  DEFAULT_VIDEO_POSTER_URL,
  VIDEO_PLATFORM_LABELS,
  sanitizeStoredVideoAttachment,
} from '../videoHelpers';

interface ResponsiveVideoPlayerProps {
  video: VideoAttachment;
  /** Nếu true (trong modal xem trước / biên tập), tải ngay khung nhúng khi hiển thị */
  eager?: boolean;
  /** Ẩn dòng chú thích bên dưới (khi cha tự hiển thị chú thích riêng) */
  hideCaption?: boolean;
  /** Chế độ thu gọn cho trình xem modal có chiều cao giới hạn */
  compact?: boolean;
  className?: string;
}

const PLATFORM_ACCENT: Record<VideoAttachment['platform'], string> = {
  youtube: 'bg-red-600 text-white',
  youtube_shorts: 'bg-red-600 text-white',
  tiktok: 'bg-slate-900 text-white',
  facebook_video: 'bg-blue-600 text-white',
  facebook_reels: 'bg-blue-600 text-white',
  vimeo: 'bg-sky-600 text-white',
  google_drive: 'bg-emerald-700 text-white',
};

export const ResponsiveVideoPlayer: React.FC<ResponsiveVideoPlayerProps> = ({
  video,
  eager = false,
  hideCaption = false,
  compact = false,
  className = '',
}) => {
  const safeVideo = sanitizeStoredVideoAttachment(video);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inViewport, setInViewport] = useState<boolean>(eager);
  const [iframeLoaded, setIframeLoaded] = useState<boolean>(false);
  const [iframeFailed, setIframeFailed] = useState<boolean>(false);

  useEffect(() => {
    setIframeLoaded(false);
    setIframeFailed(false);
  }, [safeVideo?.embedUrl, safeVideo?.canonicalUrl]);

  useEffect(() => {
    if (eager || inViewport) return;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      setInViewport(true);
      return;
    }
    const node = containerRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '180px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, inViewport]);

  if (!safeVideo) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-center gap-2">
        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
        <span>Đường dẫn video không hợp lệ hoặc đã bị vô hiệu hóa vì lý do bảo mật.</span>
      </div>
    );
  }

  const isVertical = safeVideo.aspectRatio === '9:16';
  const canEmbed = Boolean(safeVideo.embeddable && safeVideo.embedUrl && !iframeFailed);
  const platformName =
    safeVideo.platformLabel || VIDEO_PLATFORM_LABELS[safeVideo.platform] || 'Video';
  const posterUrl = safeVideo.thumbnailUrl || DEFAULT_VIDEO_POSTER_URL;

  const frameWrapperClass = isVertical
    ? compact
      ? 'w-full max-w-[270px] sm:max-w-[300px] mx-auto aspect-[9/16]'
      : 'w-full max-w-[320px] sm:max-w-[360px] mx-auto aspect-[9/16]'
    : 'w-full aspect-video';

  return (
    <figure
      ref={containerRef}
      className={`my-4 w-full max-w-full overflow-hidden ${className}`}
    >
      <div
        className={`${
          isVertical
            ? 'bg-slate-950/95 rounded-2xl p-3 sm:p-4 border border-slate-200 shadow-xs'
            : ''
        }`}
      >
        <div
          className={`relative ${frameWrapperClass} rounded-2xl overflow-hidden bg-slate-950 border border-slate-200/80 shadow-sm`}
        >
          {canEmbed ? (
            <>
              {!inViewport ? (
                <button
                  type="button"
                  onClick={() => setInViewport(true)}
                  className="w-full h-full relative group flex flex-col items-center justify-center text-white cursor-pointer"
                  aria-label={`Tải khung phát video ${safeVideo.title || platformName}`}
                >
                  <img
                    src={posterUrl}
                    alt={safeVideo.title || safeVideo.caption || platformName}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-103 transition-transform duration-300"
                  />
                  <div className="relative z-10 w-14 h-14 rounded-full bg-emerald-700/95 group-hover:bg-emerald-600 text-white flex items-center justify-center shadow-xl ring-4 ring-white/25 transition-transform group-hover:scale-105">
                    <Play className="w-6 h-6 fill-white ml-0.5" />
                  </div>
                  <span className="relative z-10 mt-3 text-xs font-bold bg-slate-950/80 px-3 py-1 rounded-full">
                    Nhấn để phát video ({platformName})
                  </span>
                </button>
              ) : (
                <>
                  {!iframeLoaded && (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-900 text-slate-200 gap-2 pointer-events-none">
                      <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                      <span className="text-xs font-semibold">
                        Đang tải trình phát {platformName}...
                      </span>
                    </div>
                  )}
                  <iframe
                    src={safeVideo.embedUrl}
                    title={safeVideo.title || safeVideo.caption || `Video ${platformName}`}
                    loading="lazy"
                    className="w-full h-full border-0"
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                    onLoad={() => setIframeLoaded(true)}
                    onError={() => setIframeFailed(true)}
                  />
                </>
              )}
            </>
          ) : (
            /* Fallback card when embedding is restricted or unsupported by short URL */
            <div className="w-full h-full relative flex flex-col items-center justify-center p-5 text-center text-white">
              <img
                src={posterUrl}
                alt={safeVideo.title || platformName}
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover opacity-35"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-slate-950/40" />
              <div className="relative z-10 max-w-sm space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-xs border border-white/20 flex items-center justify-center mx-auto">
                  <Film className="w-6 h-6 text-amber-300" />
                </div>
                <div className="space-y-1">
                  <span
                    className={`inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-md ${
                      PLATFORM_ACCENT[safeVideo.platform]
                    }`}
                  >
                    {platformName}
                  </span>
                  {safeVideo.title && (
                    <h4 className="text-sm font-bold text-white line-clamp-2 pt-1">
                      {safeVideo.title}
                    </h4>
                  )}
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {safeVideo.fallbackReason ||
                      'Video này có thể đang bị giới hạn nhúng trực tiếp bởi nền tảng gốc. Bạn có thể mở xem trực tiếp bên dưới.'}
                  </p>
                </div>
                <a
                  href={safeVideo.canonicalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold px-4 py-2.5 rounded-xl shadow-lg transition-colors"
                >
                  <span>Xem video trên nền tảng gốc</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer metadata bar: Platform label + Caption + Always-available direct link fallback */}
      {!hideCaption && (
        <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                PLATFORM_ACCENT[safeVideo.platform]
              }`}
            >
              <VideoIcon className="w-3 h-3" />
              <span>{platformName}</span>
            </span>
            {(safeVideo.caption || safeVideo.title) && (
              <span className="italic text-slate-600 leading-snug break-words">
                {safeVideo.caption || safeVideo.title}
              </span>
            )}
          </div>

          <a
            href={safeVideo.canonicalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 hover:underline shrink-0"
          >
            <span>Xem video trên nền tảng gốc</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </figcaption>
      )}
    </figure>
  );
};
