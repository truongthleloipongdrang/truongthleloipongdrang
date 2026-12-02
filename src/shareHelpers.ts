import type {
  ActivityItem,
  DocumentItem,
  GalleryAlbum,
  GalleryItem,
  NavSection,
  NewsItem,
} from './types';
import { getCanonicalActivityCategoryLabel } from './activityCategoryConstants';
import { extractPlainTextFromArticle, sanitizeDisplayText } from './videoHelpers';
import {
  resolveArticleSocialImage,
  type ResolvedSocialImageSource,
} from './shareImageHelpers';

export const SCHOOL_SHARE_SITE_NAME = 'Trường Tiểu học Lê Lợi – Xã Pơng Drang, Đắk Lắk';
export const SCHOOL_CANONICAL_BASE_URL =
  'https://truongthleloipongdrang.github.io/truongthleloipongdrang/';

export type PublicShareContentType =
  | 'news'
  | 'activity'
  | 'gallery-photo'
  | 'gallery-album'
  | 'document';

export type PublicShareUrlSlug =
  | 'tin-tuc'
  | 'hoat-dong'
  | 'thu-vien-anh'
  | 'album-anh'
  | 'tai-lieu';

export interface ParsedDeepLinkTarget {
  type: PublicShareContentType;
  slug: PublicShareUrlSlug;
  id: string;
  section: NavSection;
}

export interface ShareableArticlePayload {
  type: PublicShareContentType;
  slug: PublicShareUrlSlug;
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  imageSource?: ResolvedSocialImageSource;
  hasStaticOgPage?: boolean;
  categoryLabel?: string;
  date?: string;
  url: string;
}

export interface ShareManifestEntryLite {
  v: string;
  path?: string;
  imageSource?: ResolvedSocialImageSource;
}

let loadedShareManifestEntries: Record<string, ShareManifestEntryLite> | null = null;
let shareManifestFetchPromise: Promise<Record<string, ShareManifestEntryLite>> | null = null;

/**
 * Tải nhẹ tệp `share-manifest.json` sinh lúc build GitHub Pages (hoặc phục vụ động trên AI Studio Preview).
 * Không bao giờ ném lỗi nếu tệp chưa tồn tại — tự động dự phòng mượt sang URL `?loai=...&id=...`.
 */
export async function loadShareManifest(
  explicitManifestUrl?: string
): Promise<Record<string, ShareManifestEntryLite>> {
  if (loadedShareManifestEntries) return loadedShareManifestEntries;
  if (shareManifestFetchPromise) return shareManifestFetchPromise;
  if (typeof fetch !== 'function') {
    loadedShareManifestEntries = {};
    return loadedShareManifestEntries;
  }

  shareManifestFetchPromise = (async () => {
    try {
      const targetUrl =
        explicitManifestUrl ||
        (typeof window !== 'undefined' && window.location
          ? `${normalizeBaseUrlWithTrailingSlash(
              `${window.location.origin}${window.location.pathname}`
            )}share-manifest.json`
          : './share-manifest.json');

      const res = await fetch(targetUrl, { cache: 'no-cache' });
      if (!res.ok) {
        loadedShareManifestEntries = {};
        return loadedShareManifestEntries;
      }
      const data = await res.json();
      if (data && typeof data === 'object' && data.entries && typeof data.entries === 'object') {
        loadedShareManifestEntries = data.entries as Record<string, ShareManifestEntryLite>;
      } else {
        loadedShareManifestEntries = {};
      }
      return loadedShareManifestEntries;
    } catch {
      loadedShareManifestEntries = {};
      return loadedShareManifestEntries;
    } finally {
      shareManifestFetchPromise = null;
    }
  })();

  return shareManifestFetchPromise;
}

export function setShareManifestEntriesForTesting(
  entries: Record<string, ShareManifestEntryLite> | null
): void {
  loadedShareManifestEntries = entries;
  shareManifestFetchPromise = null;
}

export function getShareManifestEntry(
  type: PublicShareContentType,
  rawId: string
): ShareManifestEntryLite | null {
  if (!loadedShareManifestEntries) return null;
  const safeId = sanitizeShareItemId(rawId);
  const slug = TYPE_TO_SLUG[type];
  if (!safeId || !slug) return null;
  return loadedShareManifestEntries[`${slug}/${safeId}`] || null;
}

export function hasStaticSharePage(
  type: PublicShareContentType,
  rawId: string
): boolean {
  return Boolean(getShareManifestEntry(type, rawId));
}

function normalizeBaseUrlWithTrailingSlash(rawUrl: string): string {
  const clean = rawUrl.split('?')[0].split('#')[0].replace(/\/index\.html$/i, '');
  // Nếu đang ở trong trang /share/<slug>/<id>/, lùi về thư mục gốc của website
  const withoutShare = clean.replace(
    /\/share\/(tin-tuc|hoat-dong|thu-vien-anh|album-anh|tai-lieu)\/[^/]+\/?$/i,
    ''
  );
  return withoutShare.endsWith('/') ? withoutShare : `${withoutShare}/`;
}

const TYPE_TO_SLUG: Record<PublicShareContentType, PublicShareUrlSlug> = {
  news: 'tin-tuc',
  activity: 'hoat-dong',
  'gallery-photo': 'thu-vien-anh',
  'gallery-album': 'album-anh',
  document: 'tai-lieu',
};

const SLUG_TO_TYPE: Record<string, PublicShareContentType> = {
  'tin-tuc': 'news',
  news: 'news',
  'hoat-dong': 'activity',
  activity: 'activity',
  activities: 'activity',
  'thu-vien-anh': 'gallery-photo',
  'gallery-photo': 'gallery-photo',
  'album-anh': 'gallery-album',
  'gallery-album': 'gallery-album',
  'tai-lieu': 'document',
  document: 'document',
  documents: 'document',
};

const TYPE_TO_SECTION: Record<PublicShareContentType, NavSection> = {
  news: 'news',
  activity: 'activities',
  'gallery-photo': 'gallery',
  'gallery-album': 'gallery',
  document: 'documents',
};

/**
 * Kiểm tra bản ghi có được phép chia sẻ công khai hay không (chặn tuyệt đối bản nháp).
 */
export function isPubliclyShareableStatus(status?: string | null): boolean {
  if (!status) return true;
  return String(status).trim().toLowerCase() !== 'draft';
}

/**
 * Xác thực mã bài viết an toàn để ghép vào URL (chặn ký tự điều khiển / HTML injection).
 */
export function sanitizeShareItemId(rawId: string | undefined | null): string {
  if (!rawId || typeof rawId !== 'string') return '';
  const trimmed = rawId.trim();
  if (!trimmed || trimmed.length > 160) return '';
  if (/[<>"'`\\/\s\r\n\t]/.test(trimmed) || trimmed.includes('..')) return '';
  return trimmed;
}

/**
 * Xác định URL gốc đang chạy (GitHub Pages hoặc Google AI Studio Preview) để đường dẫn chia sẻ hoạt động ngay.
 */
export function resolveCurrentBaseUrl(explicitBaseUrl?: string): string {
  if (explicitBaseUrl && explicitBaseUrl.trim()) {
    return explicitBaseUrl.trim();
  }
  if (typeof window !== 'undefined' && window.location) {
    const { origin, pathname } = window.location;
    if (origin && origin !== 'null' && /^https?:\/\//i.test(origin)) {
      return `${origin}${pathname || '/'}`;
    }
  }
  return SCHOOL_CANONICAL_BASE_URL;
}

/**
 * Tạo đường dẫn riêng duy nhất, ổn định cho từng bài đăng công khai trên GitHub Pages:
 * - Khi bài đã có trang HTML tĩnh riêng (`share/<slug>/<id>/index.html` trong `share-manifest.json`):
 *   trả về `.../share/<slug>/<id>/?v=<ogVersion>` để Zalo/Facebook đọc ĐÚNG ảnh, tiêu đề, mô tả riêng của bài (không cần JS)
 *   và tự xóa cache cũ khi bài thay đổi ảnh đại diện.
 * - Khi bài vừa mới đăng trước lần build kế tiếp: dự phòng an toàn về `...?loai=<slug>&id=<id>` (luôn HTTP 200, không bao giờ 404).
 */
export function buildArticleShareUrl(
  type: PublicShareContentType,
  rawId: string,
  explicitBaseUrl?: string
): string {
  const safeId = sanitizeShareItemId(rawId);
  const slug = TYPE_TO_SLUG[type];
  const base = resolveCurrentBaseUrl(explicitBaseUrl);
  if (!safeId || !slug) return base;
  const normalizedBase = normalizeBaseUrlWithTrailingSlash(base);

  const manifestEntry = getShareManifestEntry(type, safeId);
  if (manifestEntry) {
    const versionSuffix = manifestEntry.v
      ? `?v=${encodeURIComponent(manifestEntry.v)}`
      : '';
    return `${normalizedBase}share/${slug}/${encodeURIComponent(safeId)}/${versionSuffix}`;
  }

  return `${normalizedBase}?loai=${encodeURIComponent(slug)}&id=${encodeURIComponent(safeId)}`;
}

/**
 * Đọc đường dẫn riêng của một bài viết công khai từ URL hiện tại
 * (hỗ trợ cả `?loai=...&id=...`, đường dẫn tĩnh `/share/<slug>/<id>/`, lẫn `#<chuyen-muc>?id=...`).
 * Từ chối tuyệt đối mọi loại nội dung không nằm trong danh sách 5 nhóm công khai (bảo vệ học sinh/phụ huynh/quản trị).
 */
export function parseDeepLinkFromLocation(locationLike?: {
  pathname?: string;
  search?: string;
  hash?: string;
}): ParsedDeepLinkTarget | null {
  const loc =
    locationLike ||
    (typeof window !== 'undefined'
      ? {
          pathname: window.location.pathname,
          search: window.location.search,
          hash: window.location.hash,
        }
      : { pathname: '', search: '', hash: '' });

  // 1. Ưu tiên đọc từ query string chuẩn (?loai=...&id=...) — bền vững với Facebook/Zalo/fbclid
  if (loc.search) {
    try {
      const params = new URLSearchParams(loc.search);
      const rawType = (params.get('loai') || params.get('bai') || params.get('type') || '')
        .trim()
        .toLowerCase();
      const rawId = params.get('id') || '';
      const mappedType = SLUG_TO_TYPE[rawType];
      const safeId = sanitizeShareItemId(rawId);
      if (mappedType && safeId) {
        return {
          type: mappedType,
          slug: TYPE_TO_SLUG[mappedType],
          id: safeId,
          section: TYPE_TO_SECTION[mappedType],
        };
      }
    } catch {
      // Bỏ qua query lỗi cú pháp
    }
  }

  // 2. Hỗ trợ đường dẫn trang chia sẻ tĩnh (/share/<slug>/<id>/) nếu SPA nhận trực tiếp
  if (loc.pathname) {
    const match = loc.pathname.match(
      /\/share\/(tin-tuc|hoat-dong|thu-vien-anh|album-anh|tai-lieu)\/([^/?#]+)\/?$/i
    );
    if (match && match[1] && match[2]) {
      const mappedType = SLUG_TO_TYPE[match[1].toLowerCase()];
      let decodedId = match[2];
      try {
        decodedId = decodeURIComponent(match[2]);
      } catch {
        // giữ nguyên nếu decode lỗi
      }
      const safeId = sanitizeShareItemId(decodedId);
      if (mappedType && safeId) {
        return {
          type: mappedType,
          slug: TYPE_TO_SLUG[mappedType],
          id: safeId,
          section: TYPE_TO_SECTION[mappedType],
        };
      }
    }
  }

  // 3. Tương thích ngược với định dạng hash (#tin-tuc?id=..., #hoat-dong?id=..., #thu-vien-anh?id=..., #thu-vien-anh?album=...)
  if (loc.hash) {
    const cleanHash = loc.hash.replace(/^#/, '');
    const [hashPathRaw, hashQuery = ''] = cleanHash.split('?');
    const hashPath = (hashPathRaw || '').trim().toLowerCase();
    if (hashQuery) {
      try {
        const params = new URLSearchParams(hashQuery);
        const albumParam = sanitizeShareItemId(params.get('album'));
        const idParam = sanitizeShareItemId(params.get('id'));

        if (hashPath === 'thu-vien-anh' && albumParam) {
          return {
            type: 'gallery-album',
            slug: 'album-anh',
            id: albumParam,
            section: 'gallery',
          };
        }

        const mappedType = SLUG_TO_TYPE[hashPath];
        if (mappedType && idParam) {
          return {
            type: mappedType,
            slug: TYPE_TO_SLUG[mappedType],
            id: idParam,
            section: TYPE_TO_SECTION[mappedType],
          };
        }
      } catch {
        // Bỏ qua hash query lỗi cú pháp
      }
    }
  }

  return null;
}

function buildCleanExcerpt(primary?: string | null, fallback?: string | null, maxLen = 190): string {
  const cleaned = sanitizeDisplayText(primary || '') || sanitizeDisplayText(fallback || '');
  const singleLine = cleaned.replace(/\s+/g, ' ').trim();
  if (!singleLine) return SCHOOL_SHARE_SITE_NAME;
  return singleLine.length > maxLen ? `${singleLine.slice(0, maxLen - 3).trimEnd()}...` : singleLine;
}

export function buildNewsSharePayload(
  news: NewsItem,
  explicitBaseUrl?: string
): ShareableArticlePayload | null {
  if (!news || !isPubliclyShareableStatus(news.status)) return null;
  const safeId = sanitizeShareItemId(news.id);
  if (!safeId) return null;

  const cleanTitle = sanitizeDisplayText(news.title) || 'Tin tức Trường Tiểu học Lê Lợi';
  const plainBody = extractPlainTextFromArticle({
    content: news.content,
    blocks: news.blocks,
    videos: news.videos,
  });
  const description = buildCleanExcerpt(news.summary, plainBody);
  const resolvedImg = resolveArticleSocialImage({
    coverImageUrl: news.imageUrl,
    content: news.content,
    description: news.summary,
    blocks: news.blocks,
    videos: news.videos,
  });

  return {
    type: 'news',
    slug: 'tin-tuc',
    id: safeId,
    title: cleanTitle,
    description,
    imageUrl: resolvedImg.url,
    imageSource: resolvedImg.source,
    hasStaticOgPage: hasStaticSharePage('news', safeId),
    categoryLabel: news.categoryLabel || 'Tin Tức & Thông Báo',
    date: news.date || undefined,
    url: buildArticleShareUrl('news', safeId, explicitBaseUrl),
  };
}

export function buildActivitySharePayload(
  activity: ActivityItem,
  explicitBaseUrl?: string
): ShareableArticlePayload | null {
  if (!activity || !isPubliclyShareableStatus(activity.status)) return null;
  const safeId = sanitizeShareItemId(activity.id);
  if (!safeId) return null;

  const cleanTitle = sanitizeDisplayText(activity.title) || 'Hoạt động giáo dục Trường Tiểu học Lê Lợi';
  const plainBody = extractPlainTextFromArticle({
    content: activity.content,
    blocks: activity.blocks,
    videos: activity.videos,
  });
  const description = buildCleanExcerpt(activity.description, plainBody);
  const resolvedImg = resolveArticleSocialImage({
    coverImageUrl: activity.imageUrl,
    content: activity.content,
    description: activity.description,
    blocks: activity.blocks,
    images: activity.images,
    videos: activity.videos,
    legacyVideoUrl: activity.videoUrl,
  });

  return {
    type: 'activity',
    slug: 'hoat-dong',
    id: safeId,
    title: cleanTitle,
    description,
    imageUrl: resolvedImg.url,
    imageSource: resolvedImg.source,
    hasStaticOgPage: hasStaticSharePage('activity', safeId),
    categoryLabel: getCanonicalActivityCategoryLabel(activity.category),
    date: activity.date || undefined,
    url: buildArticleShareUrl('activity', safeId, explicitBaseUrl),
  };
}

export function buildGalleryPhotoSharePayload(
  item: GalleryItem,
  explicitBaseUrl?: string
): ShareableArticlePayload | null {
  if (!item || !isPubliclyShareableStatus(item.status)) return null;
  const safeId = sanitizeShareItemId(item.id);
  if (!safeId) return null;

  const cleanTitle = sanitizeDisplayText(item.title) || 'Thư viện ảnh Trường Tiểu học Lê Lợi';
  const description = buildCleanExcerpt(
    item.caption,
    item.video?.caption || 'Hình ảnh & video hoạt động tại Trường Tiểu học Lê Lợi.'
  );
  const resolvedImg = resolveArticleSocialImage({
    coverImageUrl: item.imageUrl,
    singleVideo: item.video,
    legacyVideoUrl: item.videoUrl,
  });

  return {
    type: 'gallery-photo',
    slug: 'thu-vien-anh',
    id: safeId,
    title: cleanTitle,
    description,
    imageUrl: resolvedImg.url,
    imageSource: resolvedImg.source,
    hasStaticOgPage: hasStaticSharePage('gallery-photo', safeId),
    categoryLabel: item.mediaType === 'video' ? 'Thư Viện Video' : 'Thư Viện Ảnh',
    date: item.date || undefined,
    url: buildArticleShareUrl('gallery-photo', safeId, explicitBaseUrl),
  };
}

export function buildGalleryAlbumSharePayload(
  album: GalleryAlbum,
  explicitBaseUrl?: string
): ShareableArticlePayload | null {
  if (!album || !isPubliclyShareableStatus(album.status)) return null;
  const safeId = sanitizeShareItemId(album.id);
  if (!safeId) return null;

  const cleanTitle = sanitizeDisplayText(album.title) || 'Album ảnh Trường Tiểu học Lê Lợi';
  const photoCount = album.photos?.length || 0;
  const description = buildCleanExcerpt(
    album.description,
    `Album gồm ${photoCount} hình ảnh và video hoạt động của Trường Tiểu học Lê Lợi.`
  );
  const resolvedImg = resolveArticleSocialImage({
    coverImageUrl: album.coverImageUrl,
    photos: album.photos,
  });

  return {
    type: 'gallery-album',
    slug: 'album-anh',
    id: safeId,
    title: cleanTitle,
    description,
    imageUrl: resolvedImg.url,
    imageSource: resolvedImg.source,
    hasStaticOgPage: hasStaticSharePage('gallery-album', safeId),
    categoryLabel: 'Album Thư Viện Ảnh',
    date: album.date || undefined,
    url: buildArticleShareUrl('gallery-album', safeId, explicitBaseUrl),
  };
}

export function buildDocumentSharePayload(
  doc: DocumentItem,
  explicitBaseUrl?: string
): ShareableArticlePayload | null {
  if (!doc || !isPubliclyShareableStatus(doc.status)) return null;
  const safeId = sanitizeShareItemId(doc.id);
  if (!safeId) return null;

  const cleanTitle = sanitizeDisplayText(doc.title) || 'Tài liệu công khai Trường Tiểu học Lê Lợi';
  const description = buildCleanExcerpt(
    doc.description,
    `Tài liệu chuyên môn (${doc.fileType || 'Học liệu'}) được chia sẻ từ Trường Tiểu học Lê Lợi.`
  );
  const resolvedImg = resolveArticleSocialImage({
    coverImageUrl: undefined,
  });

  return {
    type: 'document',
    slug: 'tai-lieu',
    id: safeId,
    title: cleanTitle,
    description,
    imageUrl: resolvedImg.url,
    imageSource: resolvedImg.source,
    hasStaticOgPage: hasStaticSharePage('document', safeId),
    categoryLabel: doc.categoryLabel || 'Kho Tài Liệu Công Khai',
    date: doc.uploadDate || undefined,
    url: buildArticleShareUrl('document', safeId, explicitBaseUrl),
  };
}

/* ============================================================================
 * SOCIAL PLATFORM SHARE LINKS & DEVICE SHARE / CLIPBOARD HELPERS
 * ============================================================================ */

export function buildFormattedShareHeadline(payload: ShareableArticlePayload): string {
  return `${sanitizeDisplayText(payload.title)} – ${SCHOOL_SHARE_SITE_NAME}`;
}

export function buildFormattedShareMessage(payload: ShareableArticlePayload): string {
  const headline = buildFormattedShareHeadline(payload);
  const desc = sanitizeDisplayText(payload.description);
  return desc && desc !== SCHOOL_SHARE_SITE_NAME
    ? `${headline}\n${desc}\n${payload.url}`
    : `${headline}\n${payload.url}`;
}

/** Facebook Official Web Share Dialog (luôn được Facebook hỗ trợ) */
export function buildFacebookShareUrl(payload: ShareableArticlePayload): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(payload.url)}`;
}

/** Telegram Official Share URL */
export function buildTelegramShareUrl(payload: ShareableArticlePayload): string {
  const text = buildFormattedShareHeadline(payload);
  return `https://t.me/share/url?url=${encodeURIComponent(payload.url)}&text=${encodeURIComponent(text)}`;
}

/** WhatsApp Official Click-to-Chat Share URL */
export function buildWhatsAppShareUrl(payload: ShareableArticlePayload): string {
  const text = buildFormattedShareMessage(payload);
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

/** Email mailto: chuẩn */
export function buildEmailShareUrl(payload: ShareableArticlePayload): string {
  const subject = buildFormattedShareHeadline(payload);
  const body = `${sanitizeDisplayText(payload.title)}\n\n${sanitizeDisplayText(payload.description)}\n\nXem chi tiết bài viết tại:\n${payload.url}\n\n— ${SCHOOL_SHARE_SITE_NAME}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function isWebShareApiSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * Kích hoạt bảng chia sẻ mặc định của điện thoại (Web Share API).
 * Tự động xử lý êm ái trường hợp người dùng bấm hủy (`AbortError`) mà không báo lỗi.
 */
export async function triggerNativeWebShare(
  payload: ShareableArticlePayload
): Promise<'shared' | 'cancelled' | 'unsupported' | 'failed'> {
  if (!isWebShareApiSupported()) {
    return 'unsupported';
  }
  try {
    await navigator.share({
      title: buildFormattedShareHeadline(payload),
      text: sanitizeDisplayText(payload.description),
      url: payload.url,
    });
    return 'shared';
  } catch (err: unknown) {
    const errName =
      err && typeof err === 'object' && 'name' in err
        ? String((err as { name?: unknown }).name)
        : '';
    if (errName === 'AbortError' || errName === 'NotAllowedError') {
      return 'cancelled';
    }
    return 'failed';
  }
}

/**
 * Sao chép liên kết bài viết vào bộ nhớ tạm (hỗ trợ cả Clipboard API lẫn cơ chế dự phòng trên iframe/di động cũ).
 */
export async function copyShareUrlToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback phía dưới nếu trình duyệt/iframe chặn Clipboard API
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return Boolean(ok);
    } catch {
      return false;
    }
  }
  return false;
}
