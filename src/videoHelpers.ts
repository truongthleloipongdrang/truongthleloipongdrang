import type {
  ArticleBlock,
  GalleryAlbumPhoto,
  VideoAspectRatio,
  VideoAttachment,
  VideoPlatform,
} from './types';
import { validateHttpsImageUrl } from './mediaHelpers';

export const DEFAULT_VIDEO_POSTER_URL =
  'https://ik.imagekit.io/anhtruonghoc/HINH_ANH/Hoat_dong/t%E1%BA%ADp%20th%E1%BB%83%20th%E1%BA%A7y%20c%C3%B4%2023-24.jpg?updatedAt=1795918928708';

export const VIDEO_PLATFORM_LABELS: Record<VideoPlatform, string> = {
  youtube: 'YouTube',
  youtube_shorts: 'YouTube Shorts',
  tiktok: 'TikTok',
  facebook_video: 'Facebook Video',
  facebook_reels: 'Facebook Reels',
  vimeo: 'Vimeo',
  google_drive: 'Google Drive Video',
};

export interface ParsedVideoResult {
  valid: boolean;
  isEmpty?: boolean;
  platform?: VideoPlatform;
  platformLabel?: string;
  aspectRatio?: VideoAspectRatio;
  videoId?: string;
  canonicalUrl?: string;
  embedUrl?: string;
  thumbnailUrl?: string;
  embeddable?: boolean;
  fallbackReason?: string;
  error?: string;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const NUMERIC_ID_REGEX = /^\d{5,30}$/;
const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;

const BLOCKED_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

function isPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(lower)) return true;
  if (lower.endsWith('.local') || lower.endsWith('.internal')) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(lower)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(lower)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(lower)) return true;
  return false;
}

/**
 * Kiểm tra an toàn và phân tích URL video đa nền tảng.
 * Chỉ chấp nhận HTTPS từ danh sách tên miền chính thức:
 * - YouTube & YouTube Shorts (youtube.com, youtu.be, youtube-nocookie.com)
 * - TikTok (tiktok.com, m.tiktok.com, vm.tiktok.com, vt.tiktok.com)
 * - Facebook Video & Facebook Reels (facebook.com, m.facebook.com, web.facebook.com, fb.watch)
 * - Vimeo (vimeo.com, player.vimeo.com)
 * - Google Drive Video Preview (drive.google.com)
 *
 * Chặn tuyệt đối HTML/iframe tự chèn, javascript:, data:, vbscript:, file:, http://, IP nội bộ.
 */
export function parseVideoUrl(rawUrl: string | undefined | null): ParsedVideoResult {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: true, isEmpty: true };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { valid: false, error: 'Đường dẫn video quá dài (tối đa 2048 ký tự).' };
  }

  // Chặn người dùng dán trực tiếp mã HTML / iframe / script
  if (/[<>]/.test(trimmed) || /<\s*(iframe|script|object|embed|svg)/i.test(trimmed)) {
    return {
      valid: false,
      error:
        'Không chấp nhận mã HTML hoặc thẻ <iframe>. Vui lòng chỉ dán đường dẫn URL video bắt đầu bằng https://.',
    };
  }

  const compactLower = trimmed.replace(/\s+/g, '').toLowerCase();
  if (
    compactLower.startsWith('javascript:') ||
    compactLower.startsWith('data:') ||
    compactLower.startsWith('vbscript:') ||
    compactLower.startsWith('file:') ||
    compactLower.startsWith('blob:')
  ) {
    return {
      valid: false,
      error: 'Liên kết không an toàn bị từ chối. Chỉ chấp nhận đường dẫn video HTTPS chính thức.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error:
        'Đường dẫn video không đúng định dạng URL. Vui lòng dán đầy đủ liên kết bắt đầu bằng https://.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Chỉ chấp nhận đường dẫn video bảo mật bắt đầu bằng https:// (không chấp nhận http://).',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.') || isPrivateHost(host)) {
    return {
      valid: false,
      error: 'Tên miền video không hợp lệ hoặc thuộc địa chỉ mạng nội bộ.',
    };
  }

  const pathParts = parsed.pathname.split('/').filter(Boolean);

  // 1. YOUTUBE & YOUTUBE SHORTS
  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com' ||
    host === 'www.youtube-nocookie.com'
  ) {
    let videoId = '';
    let isShorts = false;

    if (host === 'youtu.be') {
      videoId = pathParts[0] || '';
    } else if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else if (pathParts.length >= 2 && pathParts[0] === 'shorts') {
      videoId = pathParts[1] || '';
      isShorts = true;
    } else if (pathParts.length >= 2 && ['embed', 'live', 'v'].includes(pathParts[0])) {
      videoId = pathParts[1] || '';
    }

    if (!YOUTUBE_ID_REGEX.test(videoId)) {
      return {
        valid: false,
        error:
          'Không tìm thấy mã video YouTube hợp lệ. Vui lòng dán liên kết đầy đủ dạng youtube.com/watch?v=... hoặc youtube.com/shorts/...',
      };
    }

    const platform: VideoPlatform = isShorts ? 'youtube_shorts' : 'youtube';
    const canonicalUrl = isShorts
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;

    return {
      valid: true,
      isEmpty: false,
      platform,
      platformLabel: VIDEO_PLATFORM_LABELS[platform],
      aspectRatio: isShorts ? '9:16' : '16:9',
      videoId,
      canonicalUrl,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      embeddable: true,
    };
  }

  // 2. TIKTOK
  if (
    host === 'tiktok.com' ||
    host === 'www.tiktok.com' ||
    host === 'm.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com'
  ) {
    let videoId = '';

    // https://www.tiktok.com/@user/video/7123456789012345678
    const videoIdx = pathParts.findIndex((p) => p === 'video');
    if (videoIdx >= 0 && pathParts[videoIdx + 1]) {
      videoId = pathParts[videoIdx + 1].replace(/\.html$/i, '');
    } else if (pathParts[0] === 'v' && pathParts[1]) {
      // https://m.tiktok.com/v/7123456789012345678.html
      videoId = pathParts[1].replace(/\.html$/i, '');
    } else if (pathParts[0] === 'embed' && pathParts[1] === 'v2' && pathParts[2]) {
      videoId = pathParts[2];
    }

    if (NUMERIC_ID_REGEX.test(videoId)) {
      const canonicalUrl = parsed.origin.includes('tiktok.com')
        ? `https://www.tiktok.com${parsed.pathname}`
        : trimmed;
      return {
        valid: true,
        isEmpty: false,
        platform: 'tiktok',
        platformLabel: VIDEO_PLATFORM_LABELS.tiktok,
        aspectRatio: '9:16',
        videoId,
        canonicalUrl,
        embedUrl: `https://www.tiktok.com/embed/v2/${videoId}`,
        embeddable: true,
      };
    }

    // Short redirect links: vm.tiktok.com/..., vt.tiktok.com/..., tiktok.com/t/...
    if (
      host === 'vm.tiktok.com' ||
      host === 'vt.tiktok.com' ||
      (pathParts[0] === 't' && pathParts[1])
    ) {
      return {
        valid: true,
        isEmpty: false,
        platform: 'tiktok',
        platformLabel: VIDEO_PLATFORM_LABELS.tiktok,
        aspectRatio: '9:16',
        canonicalUrl: parsed.toString(),
        embeddable: false,
        fallbackReason:
          'Liên kết rút gọn TikTok không chứa mã video trực tiếp để nhúng khung phát. Người đọc vẫn có thể bấm nút để xem trực tiếp trên TikTok (hoặc bạn hãy dán liên kết đầy đủ dạng tiktok.com/@ten/video/...).',
      };
    }

    return {
      valid: false,
      error:
        'Liên kết TikTok chưa phải liên kết video hợp lệ. Vui lòng dán liên kết dạng https://www.tiktok.com/@ten/video/1234567890...',
    };
  }

  // 3. FACEBOOK VIDEO & FACEBOOK REELS
  if (
    host === 'facebook.com' ||
    host === 'www.facebook.com' ||
    host === 'm.facebook.com' ||
    host === 'web.facebook.com' ||
    host === 'fb.watch'
  ) {
    if (host === 'fb.watch') {
      if (!pathParts[0] || pathParts[0].length < 4) {
        return {
          valid: false,
          error: 'Liên kết fb.watch không hợp lệ. Vui lòng kiểm tra lại đường dẫn video Facebook.',
        };
      }
      return {
        valid: true,
        isEmpty: false,
        platform: 'facebook_video',
        platformLabel: VIDEO_PLATFORM_LABELS.facebook_video,
        aspectRatio: '16:9',
        canonicalUrl: parsed.toString(),
        embeddable: false,
        fallbackReason:
          'Liên kết rút gọn fb.watch có thể bị Facebook hạn chế nhúng trực tiếp. Nhấn nút bên dưới để mở xem trực tiếp trên Facebook hoặc dán liên kết đầy đủ facebook.com/.../videos/...',
      };
    }

    const isReelPath =
      pathParts[0] === 'reel' ||
      pathParts[0] === 'reels' ||
      (pathParts[0] === 'share' && pathParts[1] === 'r');

    const isVideoPath =
      isReelPath ||
      pathParts[0] === 'watch' ||
      pathParts.includes('videos') ||
      parsed.pathname === '/video.php' ||
      (pathParts[0] === 'share' && pathParts[1] === 'v');

    if (!isVideoPath) {
      return {
        valid: false,
        error:
          'Liên kết Facebook không phải đường dẫn Video hoặc Reels. Vui lòng dán liên kết dạng facebook.com/watch/?v=..., facebook.com/.../videos/... hoặc facebook.com/reel/...',
      };
    }

    // Normalize mobile/web subdomain to www.facebook.com for the official plugin
    const normalizedFbUrl = new URL(parsed.toString());
    normalizedFbUrl.hostname = 'www.facebook.com';
    const canonicalUrl = normalizedFbUrl.toString();

    const isShareLink = pathParts[0] === 'share';
    const platform: VideoPlatform = isReelPath ? 'facebook_reels' : 'facebook_video';
    const aspectRatio: VideoAspectRatio = isReelPath ? '9:16' : '16:9';

    if (isShareLink) {
      return {
        valid: true,
        isEmpty: false,
        platform,
        platformLabel: VIDEO_PLATFORM_LABELS[platform],
        aspectRatio,
        canonicalUrl,
        embeddable: false,
        fallbackReason:
          'Liên kết chia sẻ rút gọn của Facebook (facebook.com/share/...) thường yêu cầu mở trực tiếp trên Facebook. Nhấn nút bên dưới để xem trên nền tảng gốc.',
      };
    }

    const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
      canonicalUrl
    )}&show_text=false&t=0`;

    return {
      valid: true,
      isEmpty: false,
      platform,
      platformLabel: VIDEO_PLATFORM_LABELS[platform],
      aspectRatio,
      canonicalUrl,
      embedUrl,
      embeddable: true,
    };
  }

  // 4. VIMEO
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    const candidate =
      host === 'player.vimeo.com' && pathParts[0] === 'video' ? pathParts[1] : pathParts[0];
    if (!candidate || !NUMERIC_ID_REGEX.test(candidate)) {
      return {
        valid: false,
        error: 'Liên kết Vimeo không hợp lệ. Vui lòng dán liên kết dạng https://vimeo.com/123456789.',
      };
    }
    return {
      valid: true,
      isEmpty: false,
      platform: 'vimeo',
      platformLabel: VIDEO_PLATFORM_LABELS.vimeo,
      aspectRatio: '16:9',
      videoId: candidate,
      canonicalUrl: `https://vimeo.com/${candidate}`,
      embedUrl: `https://player.vimeo.com/video/${candidate}?dnt=1`,
      embeddable: true,
    };
  }

  // 5. GOOGLE DRIVE VIDEO PREVIEW
  if (host === 'drive.google.com') {
    let fileId = '';
    if (pathParts[0] === 'file' && pathParts[1] === 'd' && pathParts[2]) {
      fileId = pathParts[2];
    } else if (parsed.searchParams.get('id')) {
      fileId = parsed.searchParams.get('id') || '';
    }
    if (!DRIVE_ID_REGEX.test(fileId)) {
      return {
        valid: false,
        error:
          'Liên kết Google Drive không hợp lệ. Vui lòng dán liên kết chia sẻ dạng https://drive.google.com/file/d/.../view.',
      };
    }
    return {
      valid: true,
      isEmpty: false,
      platform: 'google_drive',
      platformLabel: VIDEO_PLATFORM_LABELS.google_drive,
      aspectRatio: '16:9',
      videoId: fileId,
      canonicalUrl: `https://drive.google.com/file/d/${fileId}/view`,
      embedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
      embeddable: true,
    };
  }

  return {
    valid: false,
    error:
      'Nền tảng video chưa được hỗ trợ. Hiện hệ thống hỗ trợ: YouTube, YouTube Shorts, TikTok, Facebook Video, Facebook Reels, Vimeo và Google Drive.',
  };
}

/**
 * Tạo đối tượng VideoAttachment chuẩn hóa từ URL người dùng dán.
 */
export function buildVideoAttachmentFromUrl(
  rawUrl: string,
  options?: {
    id?: string;
    title?: string;
    caption?: string;
    thumbnailUrl?: string;
    order?: number;
  }
): { valid: boolean; video?: VideoAttachment; error?: string } {
  const parsed = parseVideoUrl(rawUrl);
  if (!parsed.valid || parsed.isEmpty || !parsed.platform || !parsed.canonicalUrl) {
    return {
      valid: false,
      error: parsed.error || 'Vui lòng dán đường dẫn video HTTPS hợp lệ.',
    };
  }

  let safeThumb = parsed.thumbnailUrl;
  if (options?.thumbnailUrl?.trim()) {
    const chk = validateHttpsImageUrl(options.thumbnailUrl);
    if (chk.valid && chk.normalizedUrl) {
      safeThumb = chk.normalizedUrl;
    }
  }

  const video: VideoAttachment = {
    id: options?.id || `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    url: rawUrl.trim(),
    canonicalUrl: parsed.canonicalUrl,
    embedUrl: parsed.embedUrl,
    platform: parsed.platform,
    platformLabel: parsed.platformLabel || VIDEO_PLATFORM_LABELS[parsed.platform],
    aspectRatio: parsed.aspectRatio || '16:9',
    ...(safeThumb ? { thumbnailUrl: safeThumb } : {}),
    ...(options?.title?.trim() ? { title: options.title.trim().slice(0, 200) } : {}),
    ...(options?.caption?.trim() ? { caption: options.caption.trim().slice(0, 500) } : {}),
    embeddable: Boolean(parsed.embeddable && parsed.embedUrl),
    ...(parsed.fallbackReason ? { fallbackReason: parsed.fallbackReason } : {}),
    ...(typeof options?.order === 'number' ? { order: options.order } : {}),
  };

  return { valid: true, video };
}

/**
 * Kiểm tra lại đối tượng VideoAttachment đã lưu (đảm bảo an toàn trước khi render).
 */
export function sanitizeStoredVideoAttachment(raw: unknown): VideoAttachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawUrl =
    typeof obj.url === 'string' && obj.url.trim()
      ? obj.url
      : typeof obj.canonicalUrl === 'string'
      ? obj.canonicalUrl
      : '';
  if (!rawUrl) return null;

  const built = buildVideoAttachmentFromUrl(rawUrl, {
    id: typeof obj.id === 'string' && obj.id ? obj.id : undefined,
    title: typeof obj.title === 'string' ? obj.title : undefined,
    caption: typeof obj.caption === 'string' ? obj.caption : undefined,
    thumbnailUrl: typeof obj.thumbnailUrl === 'string' ? obj.thumbnailUrl : undefined,
    order: typeof obj.order === 'number' ? obj.order : undefined,
  });

  if (!built.valid || !built.video) return null;

  // Nếu bản ghi chủ động đánh dấu embeddable = false (ví dụ video bị tắt nhúng), giữ nguyên trạng thái fallback
  if (obj.embeddable === false) {
    built.video.embeddable = false;
    if (typeof obj.fallbackReason === 'string' && obj.fallbackReason.trim()) {
      built.video.fallbackReason = obj.fallbackReason.trim().slice(0, 400);
    }
  }
  return built.video;
}

/* ============================================================================
 * SAFE INLINE RICH-TEXT PARSER (NO RAW HTML / NO dangerouslySetInnerHTML)
 * ============================================================================ */

export type SafeInlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'link'; text: string; href: string };

export function validateSafeHttpsLink(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048 || /[<>]/.test(trimmed)) return null;
  const lower = trimmed.replace(/\s+/g, '').toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.') || isPrivateHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Phân tích định dạng chữ an toàn trong đoạn văn:
 * - **chữ in đậm**
 * - *chữ in nghiêng*
 * - [nhãn liên kết](https://...)
 * Tuyệt đối không render HTML thô hay script.
 */
export function parseSafeInlineTokens(input: string): SafeInlineToken[] {
  if (!input) return [];
  const tokens: SafeInlineToken[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s\n]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: input.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**') && raw.length > 4) {
      tokens.push({ type: 'bold', text: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*') && raw.length > 2) {
      tokens.push({ type: 'italic', text: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const closeBracket = raw.indexOf('](');
      const label = raw.slice(1, closeBracket);
      const hrefRaw = raw.slice(closeBracket + 2, -1);
      const safeHref = validateSafeHttpsLink(hrefRaw);
      if (safeHref && label.trim()) {
        tokens.push({ type: 'link', text: label, href: safeHref });
      } else {
        // Không an toàn -> render thuần văn bản (không tạo thẻ <a>)
        tokens.push({ type: 'text', text: label || raw });
      }
    } else {
      tokens.push({ type: 'text', text: raw });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: 'text', text: input.slice(lastIndex) });
  }

  return tokens;
}

/* ============================================================================
 * BACKWARD-COMPATIBLE MULTIMEDIA ARTICLE PAYLOAD CODEC FOR FIRESTORE
 * ============================================================================ */

const MULTIMEDIA_MARKER_PREFIX = '[[LL_MULTIMEDIA_V1:';
const MULTIMEDIA_MARKER_SUFFIX = ']]';
const RAW_MULTIMEDIA_JSON_PATTERN = /\{"v"\s*:\s*1\s*,\s*"(?:b|vid)"\s*:\s*\[/;

export interface ParsedArticlePayload {
  plainText: string;
  blocks: ArticleBlock[];
  videos: VideoAttachment[];
  hasStructuredContent: boolean;
}

/**
 * Kiểm tra chuỗi có chứa mã kỹ thuật đóng gói đa phương tiện nội bộ hay không.
 */
export function containsMultimediaMarker(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return raw.includes(MULTIMEDIA_MARKER_PREFIX) || RAW_MULTIMEDIA_JSON_PATTERN.test(raw);
}

/**
 * Chuẩn hóa ký tự xuống dòng dễ đọc và dọn sạch các mảnh đánh dấu kỹ thuật sót lại.
 */
export function normalizeReadableLineBreaks(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Chuyển các chuỗi \n hoặc \r\n bị thoát hai lần từ JSON thành xuống dòng thực
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '  ');

  // Loại bỏ ký tự đóng marker sót lại ở đầu/cuối nếu chuỗi bị cắt trước đây
  text = text.replace(/\[\[LL_MULTIMEDIA_V1:/g, '');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

function normalizeComparableText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Trích xuất đối tượng JSON cân bằng dấu ngoặc nhọn bắt đầu tại `startIdx` (kể cả khi nội dung có `]]` hoặc bị cắt cụt).
 */
function extractBalancedJsonObject(
  source: string,
  startIdx: number
): { jsonText: string; endIdx: number; complete: boolean } | null {
  if (startIdx < 0 || startIdx >= source.length || source[startIdx] !== '{') {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return {
          jsonText: source.slice(startIdx, i + 1),
          endIdx: i + 1,
          complete: true,
        };
      }
    }
  }

  return {
    jsonText: source.slice(startIdx),
    endIdx: source.length,
    complete: false,
  };
}

function decodeJsonStringFragment(rawInner: string): string {
  if (!rawInner) return '';
  // Bỏ dấu gạch chéo lẻ ở cuối nếu chuỗi bị cắt cụt giữa ký tự escape
  let safeInner = rawInner;
  let trailingSlashes = 0;
  for (let i = safeInner.length - 1; i >= 0 && safeInner[i] === '\\'; i -= 1) {
    trailingSlashes += 1;
  }
  if (trailingSlashes % 2 === 1) {
    safeInner = safeInner.slice(0, -1);
  }
  try {
    const decoded = JSON.parse(`"${safeInner}"`);
    if (typeof decoded === 'string') return decoded;
  } catch {
    // Fallback giải mã thủ công các escape JSON phổ biến
  }
  return safeInner
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '  ')
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')
    .replace(/\\\\/g, '\\');
}

/**
 * Khôi phục an toàn các khối văn bản, hình ảnh và video từ một chuỗi `LL_MULTIMEDIA_V1` bị cắt cụt hoặc hỏng JSON.
 * Đảm bảo KHÔNG BAO GIỜ phát sinh chuỗi JSON thô hay thẻ kỹ thuật ra màn hình người đọc.
 */
function recoverFromCorruptedMultimediaPayload(
  rawFragment: string,
  depth: number
): { blocks: ArticleBlock[]; videos: VideoAttachment[] } {
  const recoveredBlocks: ArticleBlock[] = [];
  const recoveredVideos: VideoAttachment[] = [];
  const seenVideoCanonical = new Set<string>();
  const seenImageUrls = new Set<string>();
  const seenTextKeys = new Set<string>();

  if (!rawFragment || depth > 5) {
    return { blocks: [], videos: [] };
  }

  const pushUniqueBlock = (blk: ArticleBlock) => {
    if (blk.type === 'video') {
      if (seenVideoCanonical.has(blk.video.canonicalUrl)) return;
      seenVideoCanonical.add(blk.video.canonicalUrl);
      recoveredBlocks.push(blk);
      return;
    }
    if (blk.type === 'image') {
      if (seenImageUrls.has(blk.imageUrl)) return;
      seenImageUrls.add(blk.imageUrl);
      recoveredBlocks.push(blk);
      return;
    }
    if (blk.type === 'paragraph' || blk.type === 'subheading') {
      const key = `${blk.type}:${normalizeComparableText(blk.text)}`;
      if (!key || seenTextKeys.has(key)) return;
      seenTextKeys.add(key);
      recoveredBlocks.push(blk);
      return;
    }
    recoveredBlocks.push(blk);
  };

  // Bước 1: Quét tất cả các đối tượng block hoàn chỉnh bên trong chuỗi bị cắt cụt
  const blockObjStartRegex = /\{\s*"(?:id|type)"\s*:/g;
  let match: RegExpExecArray | null;
  let lastParsedEnd = 0;

  while ((match = blockObjStartRegex.exec(rawFragment)) !== null) {
    if (match.index < lastParsedEnd) continue;
    const extracted = extractBalancedJsonObject(rawFragment, match.index);
    if (!extracted) continue;
    if (extracted.complete) {
      try {
        const obj = JSON.parse(extracted.jsonText);
        const sanitized = sanitizeArticleBlocksInternal([obj], depth + 1);
        for (const blk of sanitized.blocks) {
          pushUniqueBlock(blk);
        }
        for (const vid of sanitized.videos) {
          if (!seenVideoCanonical.has(vid.canonicalUrl)) {
            seenVideoCanonical.add(vid.canonicalUrl);
            recoveredVideos.push(vid);
          }
        }
        lastParsedEnd = extracted.endIdx;
        blockObjStartRegex.lastIndex = extracted.endIdx;
        continue;
      } catch {
        // Tiếp tục sang bước khôi phục từng trường bên dưới
      }
    }
  }

  // Bước 2: Khôi phục đoạn văn/tiêu đề bị cắt dở (thiếu dấu ngoặc đóng cuối chuỗi)
  const partialTextRegex = /"type"\s*:\s*"(paragraph|subheading)"[^{}]*?"text"\s*:\s*"((?:\\.|[^"\\])*)/g;
  let textMatch: RegExpExecArray | null;
  let partialIdx = 0;
  while ((textMatch = partialTextRegex.exec(rawFragment)) !== null) {
    const blockType = textMatch[1] === 'subheading' ? 'subheading' : 'paragraph';
    const rawText = decodeJsonStringFragment(textMatch[2] || '');
    if (!rawText.trim()) continue;
    if (containsMultimediaMarker(rawText) && depth < 5) {
      const nested = unwrapMultimediaString(rawText, depth + 1);
      for (const blk of nested.blocks) pushUniqueBlock(blk);
      for (const vid of nested.videos) {
        if (!seenVideoCanonical.has(vid.canonicalUrl)) {
          seenVideoCanonical.add(vid.canonicalUrl);
          recoveredVideos.push(vid);
        }
      }
      if (nested.blocks.length === 0 && nested.plainText) {
        pushUniqueBlock({
          id: `blk-rec-txt-${partialIdx++}`,
          type: blockType,
          text: nested.plainText,
        });
      }
    } else {
      const clean = normalizeReadableLineBreaks(rawText);
      if (clean) {
        pushUniqueBlock({
          id: `blk-rec-txt-${partialIdx++}`,
          type: blockType,
          text: clean,
        });
      }
    }
  }

  // Bước 3: Khôi phục ảnh HTTPS hợp lệ bị cắt dở
  const partialImgRegex = /"imageUrl"\s*:\s*"((?:\\.|[^"\\])+)"/g;
  let imgMatch: RegExpExecArray | null;
  let imgIdx = 0;
  while ((imgMatch = partialImgRegex.exec(rawFragment)) !== null) {
    const url = decodeJsonStringFragment(imgMatch[1] || '');
    const chk = validateHttpsImageUrl(url);
    if (chk.valid && chk.normalizedUrl && !seenImageUrls.has(chk.normalizedUrl)) {
      pushUniqueBlock({
        id: `blk-rec-img-${imgIdx++}`,
        type: 'image',
        imageUrl: chk.normalizedUrl,
      });
    }
  }

  // Bước 4: Khôi phục mọi liên kết video hợp lệ thuộc danh sách nền tảng được phép (YouTube, Shorts, TikTok, Facebook, Vimeo, Google Drive)
  const urlCandidatesRegex = /"(?:originalUrl|canonicalUrl|embedUrl)"\s*:\s*"((?:\\.|[^"\\])+)"/g;
  let urlMatch: RegExpExecArray | null;
  let vidIdx = 0;
  while ((urlMatch = urlCandidatesRegex.exec(rawFragment)) !== null) {
    const candidate = decodeJsonStringFragment(urlMatch[1] || '');
    const built = buildVideoAttachmentFromUrl(candidate, { id: `vid-rec-${vidIdx++}` });
    if (built.valid && built.video && !seenVideoCanonical.has(built.video.canonicalUrl)) {
      pushUniqueBlock({
        id: `blk-rec-vid-${vidIdx}`,
        type: 'video',
        video: built.video,
      });
    }
  }

  return { blocks: recoveredBlocks, videos: recoveredVideos };
}

function deduplicateBlocks(blocks: ArticleBlock[]): ArticleBlock[] {
  const result: ArticleBlock[] = [];
  const seenVideoUrls = new Set<string>();

  for (const blk of blocks) {
    if (blk.type === 'video') {
      if (seenVideoUrls.has(blk.video.canonicalUrl)) continue;
      seenVideoUrls.add(blk.video.canonicalUrl);
      result.push(blk);
      continue;
    }

    const prev = result[result.length - 1];
    if (
      prev &&
      prev.type === blk.type &&
      (blk.type === 'paragraph' || blk.type === 'subheading') &&
      prev.type === blk.type &&
      normalizeComparableText(prev.text) === normalizeComparableText(blk.text)
    ) {
      continue;
    }

    result.push(blk);
  }
  return result;
}

function sanitizeArticleBlocksInternal(
  rawBlocks: unknown,
  depth = 0
): { blocks: ArticleBlock[]; videos: VideoAttachment[] } {
  if (!Array.isArray(rawBlocks) || depth > 5) return { blocks: [], videos: [] };
  const result: ArticleBlock[] = [];
  const extraVideos: VideoAttachment[] = [];

  for (let idx = 0; idx < rawBlocks.length; idx += 1) {
    const item = rawBlocks[idx];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id ? obj.id : `blk-${idx}-${Date.now()}`;

    if (
      (obj.type === 'paragraph' || obj.type === 'subheading') &&
      typeof obj.text === 'string' &&
      obj.text.trim()
    ) {
      if (containsMultimediaMarker(obj.text) && depth < 5) {
        const unwrapped = unwrapMultimediaString(obj.text, depth + 1);
        if (unwrapped.blocks.length > 0) {
          result.push(...unwrapped.blocks);
        } else if (unwrapped.plainText) {
          result.push({
            id,
            type: obj.type,
            text: unwrapped.plainText,
          });
        }
        if (unwrapped.videos.length > 0) {
          extraVideos.push(...unwrapped.videos);
        }
      } else {
        const cleanText = normalizeReadableLineBreaks(obj.text);
        if (cleanText) {
          result.push({ id, type: obj.type, text: cleanText });
        }
      }
    } else if (obj.type === 'list' && Array.isArray(obj.items)) {
      const cleanItems = obj.items
        .map((s) => (typeof s === 'string' ? sanitizeDisplayText(s) : ''))
        .filter(Boolean);
      if (cleanItems.length > 0) {
        result.push({
          id,
          type: 'list',
          style: obj.style === 'numbered' ? 'numbered' : 'bullet',
          items: cleanItems,
        });
      }
    } else if (obj.type === 'image' && typeof obj.imageUrl === 'string') {
      const imgCheck = validateHttpsImageUrl(obj.imageUrl);
      if (imgCheck.valid && imgCheck.normalizedUrl) {
        const cleanCaption =
          typeof obj.caption === 'string' ? sanitizeDisplayText(obj.caption) : '';
        const cleanAlt = typeof obj.alt === 'string' ? sanitizeDisplayText(obj.alt) : '';
        result.push({
          id,
          type: 'image',
          imageUrl: imgCheck.normalizedUrl,
          caption: cleanCaption || undefined,
          alt: cleanAlt || undefined,
        });
      }
    } else if (obj.type === 'video' && obj.video) {
      const safeVid = sanitizeStoredVideoAttachment(obj.video);
      if (safeVid) {
        const cleanedVid: VideoAttachment = {
          ...safeVid,
          title: safeVid.title ? sanitizeDisplayText(safeVid.title) || undefined : undefined,
          caption: safeVid.caption ? sanitizeDisplayText(safeVid.caption) || undefined : undefined,
        };
        result.push({ id, type: 'video', video: cleanedVid });
      }
    }
  }

  return {
    blocks: deduplicateBlocks(result),
    videos: extraVideos,
  };
}

/**
 * Tách và giải mã đệ quy mọi thẻ `[[LL_MULTIMEDIA_V1:...]]` (kể cả lồng nhiều lớp, lặp nhiều marker,
 * JSON nguyên khối không có tiền tố, hoặc chuỗi bị cắt cụt) thành khối nội dung sạch.
 */
function unwrapMultimediaString(
  rawText: string | undefined | null,
  depth = 0
): { plainText: string; blocks: ArticleBlock[]; videos: VideoAttachment[] } {
  if (!rawText || typeof rawText !== 'string') {
    return { plainText: '', blocks: [], videos: [] };
  }
  if (depth > 5) {
    return {
      plainText: normalizeReadableLineBreaks(rawText),
      blocks: [],
      videos: [],
    };
  }

  const outerSegments: string[] = [];
  const decodedBlocks: ArticleBlock[] = [];
  const decodedVideos: VideoAttachment[] = [];

  let cursor = 0;
  let foundAnyMarker = false;

  while (cursor < rawText.length) {
    const markerIdx = rawText.indexOf(MULTIMEDIA_MARKER_PREFIX, cursor);
    const remaining = rawText.slice(cursor);
    const rawJsonMatch = RAW_MULTIMEDIA_JSON_PATTERN.exec(remaining);
    const rawJsonIdx = rawJsonMatch ? cursor + rawJsonMatch.index : -1;

    let nextKind: 'marker' | 'raw_json' | null = null;
    let nextPos = -1;

    if (markerIdx >= 0 && (rawJsonIdx === -1 || markerIdx <= rawJsonIdx)) {
      nextKind = 'marker';
      nextPos = markerIdx;
    } else if (rawJsonIdx >= 0) {
      nextKind = 'raw_json';
      nextPos = rawJsonIdx;
    }

    if (!nextKind || nextPos < 0) {
      outerSegments.push(rawText.slice(cursor));
      break;
    }

    foundAnyMarker = true;
    if (nextPos > cursor) {
      outerSegments.push(rawText.slice(cursor, nextPos));
    }

    const jsonStart =
      nextKind === 'marker' ? nextPos + MULTIMEDIA_MARKER_PREFIX.length : nextPos;
    const extracted = extractBalancedJsonObject(rawText, jsonStart);

    if (extracted && extracted.complete) {
      let parsedOk = false;
      try {
        const parsed = JSON.parse(extracted.jsonText) as { b?: unknown; vid?: unknown };
        if (parsed && typeof parsed === 'object') {
          parsedOk = true;
          if (Array.isArray(parsed.b)) {
            const sanitized = sanitizeArticleBlocksInternal(parsed.b, depth + 1);
            decodedBlocks.push(...sanitized.blocks);
            decodedVideos.push(...sanitized.videos);
          }
          if (Array.isArray(parsed.vid)) {
            for (const rawVid of parsed.vid) {
              const safeVid = sanitizeStoredVideoAttachment(rawVid);
              if (safeVid) {
                decodedVideos.push({
                  ...safeVid,
                  title: safeVid.title ? sanitizeDisplayText(safeVid.title) || undefined : undefined,
                  caption: safeVid.caption
                    ? sanitizeDisplayText(safeVid.caption) || undefined
                    : undefined,
                });
              }
            }
          }
        }
      } catch {
        parsedOk = false;
      }

      if (!parsedOk) {
        const recovered = recoverFromCorruptedMultimediaPayload(extracted.jsonText, depth + 1);
        decodedBlocks.push(...recovered.blocks);
        decodedVideos.push(...recovered.videos);
      }

      cursor = extracted.endIdx;
      if (rawText.startsWith(MULTIMEDIA_MARKER_SUFFIX, cursor)) {
        cursor += MULTIMEDIA_MARKER_SUFFIX.length;
      }
    } else {
      // Payload bị cắt cụt hoặc thiếu dấu `}` / `]]` -> khôi phục sạch phần còn lại và dừng quét
      const corruptedSlice = rawText.slice(jsonStart);
      const recovered = recoverFromCorruptedMultimediaPayload(corruptedSlice, depth + 1);
      decodedBlocks.push(...recovered.blocks);
      decodedVideos.push(...recovered.videos);
      cursor = rawText.length;
    }
  }

  const cleanedOuterText = normalizeReadableLineBreaks(
    (foundAnyMarker
      ? outerSegments.map((seg) => seg.replace(/^\s*\]\]\s*/, '').replace(/\s*\]\]\s*$/, ''))
      : outerSegments
    ).join('\n\n')
  );

  const uniqueVideos: VideoAttachment[] = [];
  const seenVidUrls = new Set<string>();
  for (const v of decodedVideos) {
    if (!seenVidUrls.has(v.canonicalUrl)) {
      seenVidUrls.add(v.canonicalUrl);
      uniqueVideos.push(v);
    }
  }

  const dedupedDecodedBlocks = deduplicateBlocks(decodedBlocks);

  // Loại bỏ bản sao văn bản thuần bên ngoài nếu đã tồn tại trong các khối đa phương tiện đã giải mã
  let finalBlocks = dedupedDecodedBlocks;
  if (foundAnyMarker && cleanedOuterText && dedupedDecodedBlocks.length > 0) {
    const decodedReadableNorm = normalizeComparableText(
      blocksToReadablePlainText(dedupedDecodedBlocks, uniqueVideos)
    );
    const uniqueOuterParagraphs: ArticleBlock[] = [];
    const outerParas = cleanedOuterText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (let i = 0; i < outerParas.length; i += 1) {
      const p = outerParas[i];
      const pNorm = normalizeComparableText(p);
      if (!pNorm) continue;
      const isDuplicateOfDecoded =
        decodedReadableNorm.includes(pNorm) ||
        (pNorm.length >= 24 && decodedReadableNorm.startsWith(pNorm.slice(0, 24)));
      if (!isDuplicateOfDecoded) {
        uniqueOuterParagraphs.push({
          id: `blk-outer-${i}-${depth}`,
          type: 'paragraph',
          text: p,
        });
      }
    }

    if (uniqueOuterParagraphs.length > 0) {
      finalBlocks = deduplicateBlocks([...uniqueOuterParagraphs, ...dedupedDecodedBlocks]);
    }
  }

  const finalPlainText =
    finalBlocks.length > 0
      ? blocksToReadablePlainText(finalBlocks, uniqueVideos)
      : cleanedOuterText;

  return {
    plainText: normalizeReadableLineBreaks(finalPlainText),
    blocks: finalBlocks,
    videos: uniqueVideos,
  };
}

export function sanitizeArticleBlocks(rawBlocks: unknown): ArticleBlock[] {
  return sanitizeArticleBlocksInternal(rawBlocks, 0).blocks;
}

/**
 * Làm sạch chuỗi hiển thị (tóm tắt, mô tả, chú thích, trích đoạn tìm kiếm) để tuyệt đối không bao giờ
 * lộ mã kỹ thuật `[[LL_MULTIMEDIA_V1:...]]`, JSON thô hoặc ký tự `\n` thoát nghĩa ra giao diện.
 */
export function sanitizeDisplayText(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  if (!containsMultimediaMarker(raw)) {
    return normalizeReadableLineBreaks(raw);
  }
  const unwrapped = unwrapMultimediaString(raw, 0);
  if (unwrapped.plainText) {
    return unwrapped.plainText;
  }
  if (unwrapped.blocks.length > 0) {
    return normalizeReadableLineBreaks(
      blocksToReadablePlainText(unwrapped.blocks, unwrapped.videos)
    );
  }
  return '';
}

/**
 * Chuyển văn bản thuần cũ thành danh sách khối đoạn văn để biên tập trực quan.
 */
export function convertPlainTextToBlocks(rawText: string): ArticleBlock[] {
  if (!rawText) return [];
  if (containsMultimediaMarker(rawText)) {
    const unwrapped = unwrapMultimediaString(rawText, 0);
    if (unwrapped.blocks.length > 0) {
      return unwrapped.blocks;
    }
    rawText = unwrapped.plainText;
  }
  const clean = normalizeReadableLineBreaks(rawText);
  if (!clean) return [];
  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paragraphs.map((text, idx) => ({
    id: `blk-init-${idx}-${Date.now()}`,
    type: 'paragraph' as const,
    text,
  }));
}

export function stripMultimediaMarker(rawContent: string | undefined | null): string {
  return sanitizeDisplayText(rawContent);
}

/**
 * Chuyển danh sách khối bài viết thành văn bản thuần dễ đọc (dùng cho tìm kiếm và tương thích ngược).
 */
export function blocksToReadablePlainText(
  blocks: ArticleBlock[],
  extraVideos: VideoAttachment[] = []
): string {
  const parts: string[] = [];
  for (const blk of blocks) {
    if (blk.type === 'subheading' || blk.type === 'paragraph') {
      parts.push(
        blk.text
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      );
    } else if (blk.type === 'list') {
      parts.push(
        blk.items
          .map((item, i) => (blk.style === 'numbered' ? `${i + 1}. ${item}` : `• ${item}`))
          .join('\n')
      );
    } else if (blk.type === 'image' && blk.caption) {
      parts.push(blk.caption);
    } else if (blk.type === 'video' && (blk.video.title || blk.video.caption)) {
      parts.push([blk.video.title, blk.video.caption].filter(Boolean).join(' - '));
    }
  }
  for (const v of extraVideos) {
    if (v.title || v.caption) {
      parts.push([v.title, v.caption].filter(Boolean).join(' - '));
    }
  }
  return parts.filter(Boolean).join('\n\n').trim();
}

/**
 * Đóng gói nội dung đa phương tiện (blocks + videos) tương thích 100% với trường `content` (<= 30.000 ký tự)
 * của Firestore hiện hành mà KHÔNG cần thay đổi firestore.rules.
 * Đảm bảo tính lũy đẳng (không bao giờ lồng/mã hóa kép `LL_MULTIMEDIA_V1` khi chỉnh sửa & lưu lại nhiều lần).
 */
export function serializeArticleContentPayload(params: {
  plainContent?: string;
  blocks?: ArticleBlock[];
  videos?: VideoAttachment[];
  maxLength?: number;
}): string {
  const maxLength = params.maxLength ?? 29800;

  // Giải mã & làm sạch trước mọi nguồn đầu vào để chống mã hóa kép tuyệt đối
  const sanitizedFromBlocks = sanitizeArticleBlocksInternal(params.blocks, 0);
  const unwrappedFromPlain =
    params.plainContent && containsMultimediaMarker(params.plainContent)
      ? unwrapMultimediaString(params.plainContent, 0)
      : null;

  const cleanBlocks =
    sanitizedFromBlocks.blocks.length > 0
      ? sanitizedFromBlocks.blocks
      : unwrappedFromPlain?.blocks || [];

  const mergedVideoCandidates: VideoAttachment[] = [
    ...(params.videos || [])
      .map(sanitizeStoredVideoAttachment)
      .filter((v): v is VideoAttachment => v !== null),
    ...sanitizedFromBlocks.videos,
    ...(unwrappedFromPlain?.videos || []),
  ];

  const blockVideoUrls = new Set(
    cleanBlocks
      .filter((b): b is Extract<ArticleBlock, { type: 'video' }> => b.type === 'video')
      .map((b) => b.video.canonicalUrl)
  );
  const cleanVideos: VideoAttachment[] = [];
  const seenExtraVideos = new Set<string>();
  for (const v of mergedVideoCandidates) {
    if (blockVideoUrls.has(v.canonicalUrl) || seenExtraVideos.has(v.canonicalUrl)) continue;
    seenExtraVideos.add(v.canonicalUrl);
    cleanVideos.push(v);
  }

  const hasRichStructure =
    cleanBlocks.some((b) => b.type !== 'paragraph') ||
    cleanBlocks.some((b) => b.type === 'paragraph' && /(\*\*|\*|\[.+\]\(.+\))/.test(b.text)) ||
    cleanVideos.length > 0;

  const fallbackPlain = sanitizeDisplayText(params.plainContent || '');
  const readable =
    cleanBlocks.length > 0
      ? blocksToReadablePlainText(cleanBlocks, cleanVideos)
      : fallbackPlain;

  // Bài viết chỉ có văn bản thuần (1 hoặc nhiều đoạn văn, không ảnh/video/định dạng đặc biệt):
  // lưu nguyên dạng văn bản thuần sạch đẹp, không cần thẻ đóng gói kỹ thuật.
  if (!hasRichStructure) {
    return (readable || fallbackPlain).slice(0, maxLength);
  }

  const compactPayload = JSON.stringify({
    v: 1,
    ...(cleanBlocks.length > 0 ? { b: cleanBlocks } : {}),
    ...(cleanVideos.length > 0 ? { vid: cleanVideos } : {}),
  });

  const marker = `${MULTIMEDIA_MARKER_PREFIX}${compactPayload}${MULTIMEDIA_MARKER_SUFFIX}`;
  if (marker.length >= maxLength - 20) {
    throw new Error(
      'Nội dung bài viết đa phương tiện quá dài so với giới hạn lưu trữ 30.000 ký tự. Vui lòng rút gọn bớt văn bản hoặc chia thành nhiều bài viết.'
    );
  }

  const availablePlain = Math.max(0, maxLength - marker.length - 2);
  const truncatedPlain = readable.slice(0, availablePlain).trim();
  return truncatedPlain ? `${truncatedPlain}\n\n${marker}` : marker;
}

/**
 * Đọc lại bài viết đa phương tiện (hỗ trợ đồng thời: bài viết cũ chỉ có text/videoUrl,
 * bài viết có blocks/videos trực tiếp từ publicContent, bài viết đóng gói trong Firestore `content`,
 * và tự động khôi phục các bài viết từng bị mã hóa kép hoặc cắt cụt JSON).
 */
export function parseArticleContentPayload(params: {
  content?: string | null;
  blocks?: ArticleBlock[];
  videos?: VideoAttachment[];
  legacyVideoUrl?: string;
  videoUrl?: string;
}): ParsedArticlePayload {
  const rawContent = params.content || '';
  const sanitizedFromInputBlocks = sanitizeArticleBlocksInternal(params.blocks, 0);
  const unwrappedFromContent = unwrapMultimediaString(rawContent, 0);

  const decodedBlocks: ArticleBlock[] =
    sanitizedFromInputBlocks.blocks.length > 0
      ? sanitizedFromInputBlocks.blocks
      : unwrappedFromContent.blocks;

  const contentBlockVideos = unwrappedFromContent.blocks
    .filter((b): b is Extract<ArticleBlock, { type: 'video' }> => b.type === 'video')
    .map((b) => b.video);

  const candidateVideos: VideoAttachment[] = [
    ...(params.videos || [])
      .map(sanitizeStoredVideoAttachment)
      .filter((v): v is VideoAttachment => v !== null),
    ...sanitizedFromInputBlocks.videos,
    ...unwrappedFromContent.videos,
    ...contentBlockVideos,
  ];

  const seenVideoUrls = new Set<string>();
  let decodedVideos: VideoAttachment[] = [];
  for (const v of candidateVideos) {
    if (!seenVideoUrls.has(v.canonicalUrl)) {
      seenVideoUrls.add(v.canonicalUrl);
      decodedVideos.push(v);
    }
  }

  // Tương thích ngược với trường legacy `videoUrl` (YouTube / đa nền tảng)
  const fallbackVideoUrl = (params.legacyVideoUrl || params.videoUrl || '').trim();
  if (fallbackVideoUrl) {
    const legacyParsed = buildVideoAttachmentFromUrl(fallbackVideoUrl, {
      id: 'vid-legacy-primary',
    });
    if (legacyParsed.valid && legacyParsed.video) {
      const allCanonical = new Set<string>([
        ...decodedVideos.map((v) => v.canonicalUrl),
        ...decodedBlocks
          .filter((b): b is Extract<ArticleBlock, { type: 'video' }> => b.type === 'video')
          .map((b) => b.video.canonicalUrl),
      ]);
      if (!allCanonical.has(legacyParsed.video.canonicalUrl)) {
        decodedVideos = [legacyParsed.video, ...decodedVideos];
      }
    }
  }

  const plainText =
    decodedBlocks.length > 0
      ? normalizeReadableLineBreaks(blocksToReadablePlainText(decodedBlocks, decodedVideos))
      : unwrappedFromContent.plainText;

  return {
    plainText: plainText.trim(),
    blocks: decodedBlocks,
    videos: decodedVideos,
    hasStructuredContent: decodedBlocks.length > 0 || decodedVideos.length > 0,
  };
}

/**
 * Lấy toàn bộ danh sách video có trong bài viết (cả trong blocks lẫn mảng videos bổ sung).
 */
export function getAllVideosFromArticle(params: {
  content?: string | null;
  blocks?: ArticleBlock[];
  videos?: VideoAttachment[];
  legacyVideoUrl?: string;
  videoUrl?: string;
}): VideoAttachment[] {
  const parsed = parseArticleContentPayload(params);
  const list: VideoAttachment[] = [];
  const seen = new Set<string>();

  for (const blk of parsed.blocks) {
    if (blk.type === 'video' && !seen.has(blk.video.canonicalUrl)) {
      seen.add(blk.video.canonicalUrl);
      list.push(blk.video);
    }
  }
  for (const v of parsed.videos) {
    if (!seen.has(v.canonicalUrl)) {
      seen.add(v.canonicalUrl);
      list.push(v);
    }
  }
  return list;
}

/**
 * Trích xuất văn bản thuần sạch sẽ phục vụ tìm kiếm tiếng Việt & trích đoạn (loại bỏ hoàn toàn marker nội bộ).
 */
export function extractPlainTextFromArticle(params: {
  content?: string | null;
  blocks?: ArticleBlock[];
  videos?: VideoAttachment[];
}): string {
  const parsed = parseArticleContentPayload(params);
  if (parsed.blocks.length > 0) {
    const fromBlocks = normalizeReadableLineBreaks(
      blocksToReadablePlainText(parsed.blocks, parsed.videos)
    );
    if (fromBlocks) return fromBlocks;
  }
  const videoTexts = parsed.videos
    .map((v) => [v.title, v.caption, v.platformLabel].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ');
  return normalizeReadableLineBreaks([parsed.plainText, videoTexts].filter(Boolean).join(' '));
}

/**
 * Chọn URL ảnh đại diện HTTPS an toàn cho bài viết/hoạt động/thư viện chỉ có video.
 */
export function resolveSafePosterForVideos(
  explicitImageUrl: string | undefined | null,
  videos: VideoAttachment[]
): string {
  if (explicitImageUrl?.trim()) {
    const chk = validateHttpsImageUrl(explicitImageUrl);
    if (chk.valid && chk.normalizedUrl) return chk.normalizedUrl;
  }
  for (const v of videos) {
    if (v.thumbnailUrl) {
      const chk = validateHttpsImageUrl(v.thumbnailUrl);
      if (chk.valid && chk.normalizedUrl) return chk.normalizedUrl;
    }
  }
  return DEFAULT_VIDEO_POSTER_URL;
}

/* ============================================================================
 * GALLERY VIDEO & MIXED ALBUM CODEC FOR FIRESTORE `galleryItems`
 * ============================================================================ */

export interface GalleryVideoEnvelope {
  __llGalleryVideoV1: true;
  mediaType: 'video';
  video: VideoAttachment;
}

export function serializeGalleryVideoMeta(video: VideoAttachment): string {
  const env: GalleryVideoEnvelope = {
    __llGalleryVideoV1: true,
    mediaType: 'video',
    video,
  };
  return JSON.stringify(env);
}

export function parseGalleryPhotosJsonField(rawJson: unknown): {
  standaloneVideo?: VideoAttachment;
  photos?: GalleryAlbumPhoto[];
} {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return {};
  try {
    const parsed = JSON.parse(rawJson);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).__llGalleryVideoV1 === true
    ) {
      const safeVid = sanitizeStoredVideoAttachment((parsed as Record<string, unknown>).video);
      return safeVid ? { standaloneVideo: safeVid } : {};
    }
    if (Array.isArray(parsed)) {
      const cleanPhotos: GalleryAlbumPhoto[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const safeVid = obj.video
          ? sanitizeStoredVideoAttachment(obj.video)
          : typeof obj.videoUrl === 'string' && obj.videoUrl.trim()
          ? buildVideoAttachmentFromUrl(obj.videoUrl, {
              title: typeof obj.title === 'string' ? obj.title : undefined,
              caption: typeof obj.caption === 'string' ? obj.caption : undefined,
            }).video || null
          : null;

        if (obj.mediaType === 'video' || safeVid) {
          if (!safeVid) continue;
          const poster = resolveSafePosterForVideos(
            typeof obj.imageUrl === 'string' ? obj.imageUrl : '',
            [safeVid]
          );
          cleanPhotos.push({
            id: typeof obj.id === 'string' && obj.id ? obj.id : `ap-${Date.now()}-${cleanPhotos.length}`,
            mediaType: 'video',
            imageUrl: poster,
            videoUrl: safeVid.canonicalUrl,
            video: safeVid,
            title: typeof obj.title === 'string' ? obj.title : safeVid.title,
            caption: typeof obj.caption === 'string' ? obj.caption : safeVid.caption,
            date: typeof obj.date === 'string' ? obj.date : undefined,
            order: typeof obj.order === 'number' ? obj.order : undefined,
          });
        } else if (typeof obj.imageUrl === 'string') {
          const imgCheck = validateHttpsImageUrl(obj.imageUrl);
          if (imgCheck.valid && imgCheck.normalizedUrl) {
            cleanPhotos.push({
              id: typeof obj.id === 'string' && obj.id ? obj.id : `ap-${Date.now()}-${cleanPhotos.length}`,
              mediaType: 'image',
              imageUrl: imgCheck.normalizedUrl,
              title: typeof obj.title === 'string' ? obj.title : undefined,
              caption: typeof obj.caption === 'string' ? obj.caption : undefined,
              date: typeof obj.date === 'string' ? obj.date : undefined,
              order: typeof obj.order === 'number' ? obj.order : undefined,
            });
          }
        }
      }
      return { photos: cleanPhotos };
    }
  } catch {
    return {};
  }
  return {};
}
