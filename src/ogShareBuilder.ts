import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  ActivityItem,
  DocumentItem,
  GalleryAlbum,
  GalleryItem,
  NewsItem,
  SiteContent,
} from './types';
import { getCanonicalActivityCategoryLabel } from './activityCategoryConstants';
import {
  buildVideoAttachmentFromUrl,
  extractPlainTextFromArticle,
  parseGalleryPhotosJsonField,
  sanitizeDisplayText,
} from './videoHelpers';
import {
  DEFAULT_SCHOOL_OG_IMAGE,
  resolveArticleSocialImage,
  type ResolvedSocialImageSource,
} from './shareImageHelpers';

export const SCHOOL_SITE_NAME = 'Trường Tiểu học Lê Lợi – Xã Pơng Drang';
export const SCHOOL_SHORT_NAME = 'Trường Tiểu học Lê Lợi';
export const SCHOOL_FULL_SITE_NAME = 'Trường Tiểu học Lê Lợi – Xã Pơng Drang, Đắk Lắk';
export const SCHOOL_ROOT_BASE_URL = 'https://truongthleloipongdrang.github.io/';
export const SCHOOL_LEGACY_SUBPATH_BASE_URL =
  'https://truongthleloipongdrang.github.io/truongthleloipongdrang/';
export const SCHOOL_GITHUB_PAGES_BASE_URL = SCHOOL_ROOT_BASE_URL;

export type StaticShareSlug =
  | 'tin-tuc'
  | 'hoat-dong'
  | 'thu-vien-anh'
  | 'album-anh'
  | 'tai-lieu';

export interface StaticSharePageRecord {
  slug: StaticShareSlug;
  id: string;
  title: string;
  description: string;
  ogType: 'article' | 'website';
  categoryLabel: string;
  date?: string;
  imageUrl: string;
  rawImageUrl: string;
  imageSource: ResolvedSocialImageSource;
  imageWidth?: number;
  imageHeight?: number;
  imageMimeType?: string;
  ogVersion: string;
  sharePath: string; // e.g. "share/tin-tuc/news-1/"
  shareUrl: string;  // e.g. "https://.../share/tin-tuc/news-1/"
  appTargetRelativeUrl: string; // e.g. "../../../?loai=tin-tuc&id=news-1"
}

export interface FirestoreSourceFetchStatus {
  source: string;
  status: 'ok' | 'empty' | 'error';
  count: number;
  error?: string;
}

export interface FirestoreFetchDiagnostics {
  attempted: boolean;
  projectId?: string;
  complete: boolean;
  succeededSources: FirestoreSourceFetchStatus[];
  failedSources: FirestoreSourceFetchStatus[];
}

export interface ShareManifestEntry {
  v: string;
  path: string;
  imageSource: ResolvedSocialImageSource;
}

export interface ShareManifestPayload {
  version: 1;
  generatedAt: string;
  source: 'firestore' | 'local-fallback' | 'merged';
  firestoreStatus: 'verified-complete' | 'partial-error' | 'skipped-local';
  verifiedSources: string[];
  failedSources: string[];
  baseUrl: string;
  count: number;
  entries: Record<string, ShareManifestEntry>;
}

export interface PublicShareDataSources {
  baseContent: Partial<SiteContent>;
  granularNews?: NewsItem[];
  granularActivities?: ActivityItem[];
  granularGalleryPhotos?: GalleryItem[];
  granularGalleryAlbums?: GalleryAlbum[];
  granularDocuments?: DocumentItem[];
}

/* ============================================================================
 * STRICT SECURITY & HTML ESCAPING UTILITIES
 * ============================================================================ */

function sanitizeIdForFilePath(rawId: unknown): string {
  if (typeof rawId !== 'string') return '';
  const trimmed = rawId.trim();
  if (!trimmed || trimmed.length > 160) return '';
  if (/[<>"'`\\/\s\r\n\t]/.test(trimmed) || trimmed.includes('..')) return '';
  return trimmed;
}

function isPublishedStatus(status: unknown): boolean {
  if (status === undefined || status === null || status === '') return true;
  return String(status).trim().toLowerCase() !== 'draft';
}

export function escapeHtmlAttr(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function normalizeBaseUrlWithSlash(baseUrl?: string): string {
  const raw = (baseUrl || SCHOOL_GITHUB_PAGES_BASE_URL).trim();
  const stripped = raw.split('?')[0].split('#')[0].replace(/\/index\.html$/i, '');
  return stripped.endsWith('/') ? stripped : `${stripped}/`;
}

function buildCleanShareExcerpt(
  primary?: string | null,
  fallback?: string | null,
  maxLen = 200
): string {
  const cleaned = sanitizeDisplayText(primary || '') || sanitizeDisplayText(fallback || '');
  const singleLine = cleaned.replace(/\s+/g, ' ').trim();
  if (!singleLine) {
    return `${SCHOOL_FULL_SITE_NAME}. Cổng thông tin điện tử chính thức nhà trường.`;
  }
  return singleLine.length > maxLen
    ? `${singleLine.slice(0, maxLen - 3).trimEnd()}...`
    : singleLine;
}

export function computeOgVersionHash(parts: {
  title: string;
  description: string;
  imageUrl: string;
}): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${parts.title}\n${parts.description}\n${parts.imageUrl}`, 'utf8')
    .digest('hex');
  return digest.slice(0, 8);
}

/* ============================================================================
 * COLLECT PUBLIC SHAREABLE RECORDS (STRICTLY PUBLIC ONLY — ZERO STUDENT DATA)
 * ============================================================================ */

function mergePublicListsById<T extends { id?: string }>(
  primary: T[] | undefined,
  secondary: T[] | undefined
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const list of [primary || [], secondary || []]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const id = sanitizeIdForFilePath(item?.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(item);
    }
  }
  return out;
}

export function collectPublicShareRecords(
  sources: PublicShareDataSources,
  baseUrl = SCHOOL_GITHUB_PAGES_BASE_URL
): StaticSharePageRecord[] {
  const normalizedBase = normalizeBaseUrlWithSlash(baseUrl);
  const records: StaticSharePageRecord[] = [];
  const dedupeKeys = new Set<string>();

  const pushRecord = (rec: Omit<StaticSharePageRecord, 'ogVersion' | 'sharePath' | 'shareUrl' | 'appTargetRelativeUrl'>) => {
    const safeId = sanitizeIdForFilePath(rec.id);
    if (!safeId) return;
    const key = `${rec.slug}/${safeId}`;
    if (dedupeKeys.has(key)) return;
    dedupeKeys.add(key);

    const encodedId = encodeURIComponent(safeId);
    const sharePath = `share/${rec.slug}/${encodedId}/`;
    const shareUrl = `${normalizedBase}${sharePath}`;
    const appTargetRelativeUrl = `../../../?loai=${encodeURIComponent(rec.slug)}&id=${encodedId}`;
    const ogVersion = computeOgVersionHash({
      title: rec.title,
      description: rec.description,
      imageUrl: rec.imageUrl,
    });

    records.push({
      ...rec,
      id: safeId,
      ogVersion,
      sharePath,
      shareUrl,
      appTargetRelativeUrl,
    });
  };

  // 1. Tin tức & Thông báo
  const allNews = mergePublicListsById(sources.granularNews, sources.baseContent.news);
  for (const news of allNews) {
    if (!news || !isPublishedStatus(news.status)) continue;
    const safeId = sanitizeIdForFilePath(news.id);
    if (!safeId) continue;

    const title = sanitizeDisplayText(news.title) || 'Tin tức Trường Tiểu học Lê Lợi';
    const plainBody = extractPlainTextFromArticle({
      content: news.content,
      blocks: news.blocks,
      videos: news.videos,
    });
    const description = buildCleanShareExcerpt(news.summary, plainBody);
    const resolvedImg = resolveArticleSocialImage({
      coverImageUrl: news.imageUrl,
      content: news.content,
      description: news.summary,
      blocks: news.blocks,
      videos: news.videos,
    });

    pushRecord({
      slug: 'tin-tuc',
      id: safeId,
      title,
      description,
      ogType: 'article',
      categoryLabel: sanitizeDisplayText(news.categoryLabel) || 'Tin Tức & Thông Báo',
      date: news.date,
      imageUrl: resolvedImg.url,
      rawImageUrl: resolvedImg.rawUrl,
      imageSource: resolvedImg.source,
      imageWidth: resolvedImg.width,
      imageHeight: resolvedImg.height,
      imageMimeType: resolvedImg.mimeType,
    });
  }

  // 2. Hoạt động giáo dục (tất cả 7 danh mục: Dạy học & STEM, Ngoại khóa, Phong trào Đội, Văn nghệ, Thể thao, Trải nghiệm, Chuyển đổi số)
  const allActivities = mergePublicListsById(
    sources.granularActivities,
    sources.baseContent.activities
  );
  for (const act of allActivities) {
    if (!act || !isPublishedStatus(act.status)) continue;
    const safeId = sanitizeIdForFilePath(act.id);
    if (!safeId) continue;

    const title = sanitizeDisplayText(act.title) || 'Hoạt động giáo dục Trường Tiểu học Lê Lợi';
    const plainBody = extractPlainTextFromArticle({
      content: act.content,
      blocks: act.blocks,
      videos: act.videos,
    });
    const description = buildCleanShareExcerpt(act.description, plainBody);
    const resolvedImg = resolveArticleSocialImage({
      coverImageUrl: act.imageUrl,
      content: act.content,
      description: act.description,
      blocks: act.blocks,
      images: act.images,
      videos: act.videos,
      legacyVideoUrl: act.videoUrl,
    });

    pushRecord({
      slug: 'hoat-dong',
      id: safeId,
      title,
      description,
      ogType: 'article',
      categoryLabel: getCanonicalActivityCategoryLabel(act.category),
      date: act.date,
      imageUrl: resolvedImg.url,
      rawImageUrl: resolvedImg.rawUrl,
      imageSource: resolvedImg.source,
      imageWidth: resolvedImg.width,
      imageHeight: resolvedImg.height,
      imageMimeType: resolvedImg.mimeType,
    });
  }

  // 3. Thư viện ảnh (ảnh/video lẻ)
  const allPhotos = mergePublicListsById(
    sources.granularGalleryPhotos,
    sources.baseContent.gallery
  );
  for (const photo of allPhotos) {
    if (!photo || !isPublishedStatus(photo.status)) continue;
    const safeId = sanitizeIdForFilePath(photo.id);
    if (!safeId) continue;

    const title = sanitizeDisplayText(photo.title) || 'Thư viện ảnh Trường Tiểu học Lê Lợi';
    const description = buildCleanShareExcerpt(
      photo.caption,
      photo.video?.caption || 'Hình ảnh & video hoạt động của Trường Tiểu học Lê Lợi.'
    );
    const resolvedImg = resolveArticleSocialImage({
      coverImageUrl: photo.imageUrl,
      singleVideo: photo.video,
      legacyVideoUrl: photo.videoUrl,
    });

    pushRecord({
      slug: 'thu-vien-anh',
      id: safeId,
      title,
      description,
      ogType: 'website',
      categoryLabel: photo.mediaType === 'video' ? 'Thư Viện Video' : 'Thư Viện Ảnh',
      date: photo.date,
      imageUrl: resolvedImg.url,
      rawImageUrl: resolvedImg.rawUrl,
      imageSource: resolvedImg.source,
      imageWidth: resolvedImg.width,
      imageHeight: resolvedImg.height,
      imageMimeType: resolvedImg.mimeType,
    });
  }

  // 4. Thư viện ảnh (Album ảnh & video)
  const allAlbums = mergePublicListsById(
    sources.granularGalleryAlbums,
    sources.baseContent.galleryAlbums
  );
  for (const album of allAlbums) {
    if (!album || !isPublishedStatus(album.status)) continue;
    const safeId = sanitizeIdForFilePath(album.id);
    if (!safeId) continue;

    const title = sanitizeDisplayText(album.title) || 'Album ảnh Trường Tiểu học Lê Lợi';
    const photoCount = Array.isArray(album.photos) ? album.photos.length : 0;
    const description = buildCleanShareExcerpt(
      album.description,
      `Album gồm ${photoCount} hình ảnh và video hoạt động của Trường Tiểu học Lê Lợi.`
    );
    const resolvedImg = resolveArticleSocialImage({
      coverImageUrl: album.coverImageUrl,
      photos: album.photos,
    });

    pushRecord({
      slug: 'album-anh',
      id: safeId,
      title,
      description,
      ogType: 'website',
      categoryLabel: 'Album Thư Viện Ảnh',
      date: album.date,
      imageUrl: resolvedImg.url,
      rawImageUrl: resolvedImg.rawUrl,
      imageSource: resolvedImg.source,
      imageWidth: resolvedImg.width,
      imageHeight: resolvedImg.height,
      imageMimeType: resolvedImg.mimeType,
    });
  }

  // 5. Kho tài liệu công khai
  const allDocs = mergePublicListsById(
    sources.granularDocuments,
    sources.baseContent.documents
  );
  for (const doc of allDocs) {
    if (!doc || !isPublishedStatus(doc.status)) continue;
    const safeId = sanitizeIdForFilePath(doc.id);
    if (!safeId) continue;

    const title = sanitizeDisplayText(doc.title) || 'Tài liệu công khai Trường Tiểu học Lê Lợi';
    const description = buildCleanShareExcerpt(
      doc.description,
      `Tài liệu chuyên môn (${doc.fileType || 'Học liệu'}) được chia sẻ công khai từ Trường Tiểu học Lê Lợi.`
    );
    const resolvedImg = resolveArticleSocialImage({
      coverImageUrl: undefined,
    });

    pushRecord({
      slug: 'tai-lieu',
      id: safeId,
      title,
      description,
      ogType: 'article',
      categoryLabel: sanitizeDisplayText(doc.categoryLabel) || 'Kho Tài Liệu Công Khai',
      date: doc.uploadDate,
      imageUrl: resolvedImg.url,
      rawImageUrl: resolvedImg.rawUrl,
      imageSource: resolvedImg.source,
      imageWidth: resolvedImg.width,
      imageHeight: resolvedImg.height,
      imageMimeType: resolvedImg.mimeType,
    });
  }

  return records;
}

/* ============================================================================
 * STATIC PER-ARTICLE OPEN GRAPH HTML RENDERER (ZALO & FACEBOOK CRAWLER READY)
 * ============================================================================ */

/**
 * Tạo trang HTML chia sẻ tĩnh riêng cho từng bài viết công khai:
 * - Chứa đầy đủ thẻ Open Graph & Twitter Card riêng ngay trong mã HTML (không cần JS).
 * - `og:url` và `canonical` trỏ về CHÍNH trang chia sẻ (tránh Facebook quay lại đọc index.html gốc).
 * - KHÔNG dùng `<meta http-equiv="refresh">` (tránh Zalo Bot chuyển hướng sang index.html gốc).
 * - Khi người thật mở trên máy tính/điện thoại, script chuyển thẳng tới bài viết đầy đủ trong <10ms.
 */
export function renderSharePageHtml(record: StaticSharePageRecord): string {
  const safeTitle = escapeHtmlAttr(record.title);
  const safeFullTitle = escapeHtmlText(`${record.title} | ${SCHOOL_SHORT_NAME}`);
  const safeDesc = escapeHtmlAttr(record.description);
  const safeDescText = escapeHtmlText(record.description);
  const safeCategory = escapeHtmlText(record.categoryLabel);
  const safeImage = escapeHtmlAttr(record.imageUrl || DEFAULT_SCHOOL_OG_IMAGE);
  const safeShareUrl = escapeHtmlAttr(record.shareUrl);
  const safeTargetHref = escapeHtmlAttr(record.appTargetRelativeUrl);
  const safeTargetJs = JSON.stringify(record.appTargetRelativeUrl);

  const imageExtraMeta = [
    `<meta property="og:image:secure_url" content="${safeImage}" />`,
    record.imageMimeType
      ? `<meta property="og:image:type" content="${escapeHtmlAttr(record.imageMimeType)}" />`
      : '',
    record.imageWidth
      ? `<meta property="og:image:width" content="${record.imageWidth}" />`
      : '',
    record.imageHeight
      ? `<meta property="og:image:height" content="${record.imageHeight}" />`
      : '',
    `<meta property="og:image:alt" content="${safeTitle}" />`,
  ]
    .filter(Boolean)
    .join('\n    ');

  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeFullTitle}</title>
    <meta name="description" content="${safeDesc}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="theme-color" content="#065f46" />
    <link rel="icon" type="image/svg+xml" href="../../../favicon.svg" sizes="any" />
    <link rel="icon" type="image/png" sizes="96x96" href="../../../favicon-96x96.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="../../../apple-touch-icon.png" />
    <link rel="canonical" href="${safeShareUrl}" />

    <!-- Open Graph / Zalo / Facebook -->
    <meta property="og:type" content="${escapeHtmlAttr(record.ogType)}" />
    <meta property="og:site_name" content="${escapeHtmlAttr(SCHOOL_SITE_NAME)}" />
    <meta property="og:locale" content="vi_VN" />
    <meta property="og:url" content="${safeShareUrl}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:image" content="${safeImage}" />
    ${imageExtraMeta}

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:url" content="${safeShareUrl}" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImage}" />
    <meta name="twitter:image:alt" content="${safeTitle}" />

    <style>
      body {
        margin: 0;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f0fdf4;
        color: #0f172a;
        display: flex;
        min-height: 100vh;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .card {
        max-width: 560px;
        width: 100%;
        background: #ffffff;
        border: 1px solid #d1fae5;
        border-radius: 20px;
        overflow: hidden;
        box-shadow: 0 12px 32px rgba(6, 95, 70, 0.12);
      }
      .cover {
        width: 100%;
        max-height: 295px;
        object-fit: cover;
        display: block;
        background: #ecfdf5;
      }
      .body {
        padding: 20px 22px 24px;
      }
      .badge {
        display: inline-block;
        font-size: 11px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #065f46;
        background: #d1fae5;
        padding: 4px 10px;
        border-radius: 999px;
      }
      h1 {
        margin: 12px 0 8px;
        font-size: 20px;
        line-height: 1.35;
        color: #0f172a;
      }
      p {
        margin: 0 0 18px;
        font-size: 14px;
        line-height: 1.6;
        color: #475569;
      }
      .btn {
        display: inline-block;
        background: #047857;
        color: #ffffff;
        text-decoration: none;
        font-weight: 700;
        font-size: 14px;
        padding: 11px 18px;
        border-radius: 12px;
      }
      .school {
        margin-top: 14px;
        font-size: 12px;
        color: #64748b;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <img class="cover" src="${safeImage}" alt="${safeTitle}" />
      <div class="body">
        <span class="badge">${safeCategory}</span>
        <h1>${escapeHtmlText(record.title)}</h1>
        <p>${safeDescText}</p>
        <a class="btn" href="${safeTargetHref}">Đọc bài viết đầy đủ</a>
        <div class="school">${escapeHtmlText(SCHOOL_FULL_SITE_NAME)}</div>
      </div>
    </main>
    <script>
      (function () {
        var target = ${safeTargetJs};
        try {
          window.location.replace(target);
        } catch (e) {
          window.location.href = target;
        }
      })();
    </script>
  </body>
</html>
`;
}

/**
 * Tạo trang 404.html thông minh cho GitHub Pages (hỗ trợ cả địa chỉ gốc '/' lẫn thư mục cũ '/truongthleloipongdrang/'):
 * - Chuyển hướng an toàn liên kết /share/<slug>/<id>/ mới đăng (chưa kịp build) về đúng bài viết (?loai=<slug>&id=<id>).
 * - Duy trì nguyên vẹn query string (?loai=...&id=...), hash (#tin-tuc, #hoat-dong, #thu-vien-anh, #tra-cuu) và đường dẫn cũ /truongthleloipongdrang/...
 * - Có khóa chống vòng lặp chuyển hướng tuyệt đối.
 */
export function renderGitHubPages404Html(basePath = '/'): string {
  const normalizedBasePath = basePath.startsWith('/')
    ? basePath.endsWith('/')
      ? basePath
      : `${basePath}/`
    : '/';

  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Đang mở bài viết | ${escapeHtmlText(SCHOOL_SITE_NAME)}</title>
    <meta name="robots" content="noindex" />
    <link rel="icon" type="image/svg+xml" href="${normalizedBasePath}favicon.svg" sizes="any" />
  </head>
  <body style="font-family:system-ui,sans-serif;background:#f0fdf4;color:#065f46;padding:32px;text-align:center;">
    <p>Đang chuyển tới nội dung bài viết trên Cổng thông tin ${escapeHtmlText(SCHOOL_SITE_NAME)}...</p>
    <p><a href="${normalizedBasePath}" style="color:#047857;font-weight:700;">Bấm vào đây nếu trình duyệt không tự chuyển hướng</a></p>
    <script>
      (function () {
        var basePath = ${JSON.stringify(normalizedBasePath)};
        var pathname = window.location.pathname || '/';
        var search = window.location.search || '';
        var hash = window.location.hash || '';

        function safeRedirect(target) {
          var current = pathname + search + hash;
          if (!target || target === current) return;
          try {
            window.location.replace(target);
          } catch (e) {
            window.location.href = target;
          }
        }

        // 1. Liên kết trang Open Graph tĩnh (/share/<slug>/<id>/ hoặc /truongthleloipongdrang/share/<slug>/<id>/)
        var shareMatch = pathname.match(/(?:^|\\/)share\\/(tin-tuc|hoat-dong|thu-vien-anh|album-anh|tai-lieu)\\/([^/?#]+)\\/?$/i);
        if (shareMatch && shareMatch[1] && shareMatch[2]) {
          var slug = encodeURIComponent(shareMatch[1].toLowerCase());
          var rawId = shareMatch[2];
          try { rawId = decodeURIComponent(rawId); } catch (e) {}
          var id = encodeURIComponent(rawId);
          var extraParams = '';
          if (search && search.length > 1) {
            try {
              var sp = new URLSearchParams(search);
              sp.delete('loai');
              sp.delete('id');
              var rest = sp.toString();
              if (rest) extraParams = '&' + rest;
            } catch (e) {}
          }
          safeRedirect(basePath + '?loai=' + slug + '&id=' + id + extraParams + hash);
          return;
        }

        // 2. Đường dẫn thư mục cũ /truongthleloipongdrang/... rơi vào 404 tại trang gốc '/'
        if (basePath === '/' && /^\\/truongthleloipongdrang(?:\\/|$)/i.test(pathname)) {
          var stripped = pathname.replace(/^\\/truongthleloipongdrang/i, '') || '/';
          var sectionFromLegacy = stripped.replace(/^\\/+|\\/+$/g, '').toLowerCase();
          var allowedSections = ['trang-chu','gioi-thieu','ban-giam-hieu','doi-ngu','tin-tuc','hoat-dong','tuyen-sinh','tra-cuu','tai-lieu','thu-vien-anh','lien-he','tim-kiem'];
          if (sectionFromLegacy && allowedSections.indexOf(sectionFromLegacy) !== -1 && !hash) {
            safeRedirect('/' + search + '#' + sectionFromLegacy);
            return;
          }
          safeRedirect('/' + search + hash);
          return;
        }

        // 3. Đường dẫn chuyên mục trực tiếp không có dấu # (ví dụ /tin-tuc, /hoat-dong, /tra-cuu)
        var relPath = pathname.indexOf(basePath) === 0 ? pathname.slice(basePath.length) : pathname.replace(/^\\/+/, '');
        var cleanSeg = relPath.replace(/^\\/+|\\/+$/g, '').toLowerCase();
        var knownSections = ['trang-chu','gioi-thieu','ban-giam-hieu','doi-ngu','tin-tuc','hoat-dong','tuyen-sinh','tra-cuu','tai-lieu','thu-vien-anh','lien-he','tim-kiem'];
        if (cleanSeg && knownSections.indexOf(cleanSeg) !== -1 && !hash) {
          safeRedirect(basePath + search + '#' + cleanSeg);
          return;
        }

        // 4. Dự phòng an toàn: về đúng basePath kèm nguyên query & hash (tránh mất ?loai=...&id=...)
        if (pathname !== basePath) {
          safeRedirect(basePath + search + hash);
        }
      })();
    </script>
  </body>
</html>
`;
}

/* ============================================================================
 * READ-ONLY PUBLIC FIRESTORE REST FETCHER FOR BUILD-TIME OG GENERATION
 * (CHỈ ĐỌC DỮ LIỆU CÔNG KHAI: siteData/publicContent & status=='published')
 * (TUYỆT ĐỐI KHÔNG BAO GIỜ ĐỌC privateStudents / studentResults / parentLinks)
 * ============================================================================ */

function fromFsValue(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    return Array.isArray(v.arrayValue?.values)
      ? v.arrayValue.values.map((item: any) => fromFsValue(item))
      : [];
  }
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    const fields = v.mapValue?.fields || {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(doc: any): Record<string, any> {
  const out: Record<string, any> = {};
  const fields = doc?.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  if (typeof doc?.name === 'string') {
    const parts = doc.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function queryPublishedPublicCollection(
  projectId: string,
  collectionName: 'newsItems' | 'activityItems' | 'galleryItems' | 'documentItems',
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, any>[]> {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents`;
  const queryUrl = `${baseUrl}:runQuery`;
  const collected: Record<string, any>[] = [];
  let lastDocName: string | null = null;
  const pageSize = 200;

  for (let page = 0; page < 15; page += 1) {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: collectionName }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'published' },
        },
      },
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: pageSize,
    };

    if (lastDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: lastDocName }],
        before: false,
      };
    }

    const res = await fetchJsonWithTimeout(
      queryUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery }),
      },
      15000,
      fetchImpl
    );

    if (!res.ok) {
      throw new Error(`Firestore ${collectionName} HTTP ${res.status}`);
    }

    const rows = (await res.json()) as any[];
    if (!Array.isArray(rows)) {
      throw new Error(`Firestore ${collectionName} phản hồi định dạng không hợp lệ`);
    }
    const pageDocs = rows.filter((r) => r && r.document);
    for (const row of pageDocs) {
      collected.push(fromFsDoc(row.document));
    }

    if (pageDocs.length < pageSize) break;
    const nextCursor = pageDocs[pageDocs.length - 1]?.document?.name;
    if (!nextCursor || nextCursor === lastDocName) break;
    lastDocName = nextCursor;
  }

  return collected;
}

export async function fetchPublicFirestoreDataWithDiagnostics(
  projectId: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  sources: PublicShareDataSources | null;
  diagnostics: FirestoreFetchDiagnostics;
}> {
  const cleanProjectId = String(projectId || '').trim();
  if (!cleanProjectId) {
    return {
      sources: null,
      diagnostics: {
        attempted: false,
        complete: false,
        succeededSources: [],
        failedSources: [
          {
            source: 'firebase:config',
            status: 'error',
            count: 0,
            error: 'Thiếu VITE_FIREBASE_PROJECT_ID',
          },
        ],
      },
    };
  }

  const docBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cleanProjectId
  )}/databases/(default)/documents`;

  const succeededSources: FirestoreSourceFetchStatus[] = [];
  const failedSources: FirestoreSourceFetchStatus[] = [];

  // 1. Đọc CHỈ tài liệu công khai siteData/publicContent (tuyệt đối không đọc privateStudents)
  let publicContent: Partial<SiteContent> = {};
  let hasRemotePublicContent = false;

  try {
    const res = await fetchJsonWithTimeout(
      `${docBase}/siteData/publicContent`,
      { method: 'GET' },
      15000,
      fetchImpl
    );
    if (res.status === 404) {
      // Tài liệu thực sự chưa tồn tại trên Firestore (khác với lỗi mạng/500/403)
      succeededSources.push({
        source: 'firestore:siteData/publicContent',
        status: 'empty',
        count: 0,
      });
    } else if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    } else {
      const json = (await res.json()) as any;
      const rawPayload = json?.fields?.payload?.stringValue;
      if (!rawPayload) {
        succeededSources.push({
          source: 'firestore:siteData/publicContent',
          status: 'empty',
          count: 0,
        });
      } else {
        const parsed = JSON.parse(rawPayload);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Payload siteData/publicContent không phải JSON object hợp lệ');
        }
        // Lớp bảo vệ kép: loại bỏ hoàn toàn trường students
        const { students: _omitStudents, ...safePublic } = parsed;
        void _omitStudents;
        publicContent = safePublic;
        hasRemotePublicContent = true;
        succeededSources.push({
          source: 'firestore:siteData/publicContent',
          status: 'ok',
          count: 1,
        });
      }
    }
  } catch (err) {
    failedSources.push({
      source: 'firestore:siteData/publicContent',
      status: 'error',
      count: 0,
      error: (err as Error)?.message || String(err),
    });
  }

  // 2. Đọc 4 collection bài đăng công khai (status == 'published') — KHÔNG âm thầm biến lỗi thành mảng rỗng
  const collectionNames = [
    'newsItems',
    'activityItems',
    'galleryItems',
    'documentItems',
  ] as const;

  const collectionResults = await Promise.all(
    collectionNames.map(async (col) => {
      try {
        const docs = await queryPublishedPublicCollection(cleanProjectId, col, fetchImpl);
        succeededSources.push({
          source: `firestore:${col}`,
          status: docs.length > 0 ? 'ok' : 'empty',
          count: docs.length,
        });
        return { col, ok: true as const, docs };
      } catch (err) {
        failedSources.push({
          source: `firestore:${col}`,
          status: 'error',
          count: 0,
          error: (err as Error)?.message || String(err),
        });
        return { col, ok: false as const, docs: [] as Record<string, any>[] };
      }
    })
  );

  const diagnostics: FirestoreFetchDiagnostics = {
    attempted: true,
    projectId: cleanProjectId,
    complete: failedSources.length === 0,
    succeededSources,
    failedSources,
  };

  const newsRaw = collectionResults.find((r) => r.col === 'newsItems')?.docs || [];
  const actRaw = collectionResults.find((r) => r.col === 'activityItems')?.docs || [];
  const galRaw = collectionResults.find((r) => r.col === 'galleryItems')?.docs || [];
  const docRaw = collectionResults.find((r) => r.col === 'documentItems')?.docs || [];

  const hasRemoteAny =
    hasRemotePublicContent ||
    newsRaw.length > 0 ||
    actRaw.length > 0 ||
    galRaw.length > 0 ||
    docRaw.length > 0;

  if (!diagnostics.complete && !hasRemoteAny) {
    return { sources: null, diagnostics };
  }

  const granularNews: NewsItem[] = newsRaw.map((d) => ({
    id: String(d.id || ''),
    title: String(d.title || ''),
    category: (d.category || 'tin-tuc') as NewsItem['category'],
    categoryLabel: String(d.categoryLabel || 'Tin tức'),
    summary: String(d.summary || ''),
    content: String(d.content || ''),
    date: String(d.date || ''),
    author: String(d.author || ''),
    imageUrl: String(d.imageUrl || ''),
    status: (d.status || 'published') as NewsItem['status'],
  }));

  const granularActivities: ActivityItem[] = actRaw.map((d) => ({
    id: String(d.id || ''),
    title: String(d.title || ''),
    category: String(d.category || 'day-hoc'),
    categoryLabel: String(d.categoryLabel || ''),
    date: String(d.date || ''),
    description: String(d.description || ''),
    content: typeof d.content === 'string' ? d.content : undefined,
    imageUrl: String(d.imageUrl || ''),
    images: Array.isArray(d.images) ? d.images.map(String) : undefined,
    videoUrl: typeof d.videoUrl === 'string' ? d.videoUrl : undefined,
    status: (d.status || 'published') as ActivityItem['status'],
  }));

  const granularGalleryPhotos: GalleryItem[] = [];
  const granularGalleryAlbums: GalleryAlbum[] = [];

  for (const d of galRaw) {
    const itemType = String(d.itemType || 'photo');
    const parsedGalleryField = parseGalleryPhotosJsonField(
      typeof d.photosJson === 'string'
        ? d.photosJson
        : typeof d.videoMetaJson === 'string'
        ? d.videoMetaJson
        : undefined
    );
    if (itemType === 'album') {
      const photos = Array.isArray(d.photos)
        ? d.photos
        : parsedGalleryField.photos || [];
      granularGalleryAlbums.push({
        id: String(d.id || ''),
        title: String(d.title || ''),
        category: (d.category || 'hoat-dong') as GalleryAlbum['category'],
        description: String(d.caption || d.description || ''),
        date: String(d.date || ''),
        coverImageUrl: String(d.imageUrl || d.coverImageUrl || photos[0]?.imageUrl || ''),
        photos,
        status: (d.status || 'published') as GalleryAlbum['status'],
      });
    } else {
      const parsedVideo =
        parsedGalleryField.standaloneVideo ||
        (typeof d.videoUrl === 'string' && d.videoUrl.trim()
          ? buildVideoAttachmentFromUrl(d.videoUrl).video
          : undefined);
      granularGalleryPhotos.push({
        id: String(d.id || ''),
        title: String(d.title || ''),
        caption: String(d.caption || ''),
        category: (d.category || 'hoat-dong') as GalleryItem['category'],
        imageUrl: String(d.imageUrl || ''),
        date: String(d.date || ''),
        mediaType: parsedVideo ? 'video' : 'image',
        video: parsedVideo || undefined,
        videoUrl: typeof d.videoUrl === 'string' ? d.videoUrl : parsedVideo?.canonicalUrl,
        status: (d.status || 'published') as GalleryItem['status'],
      });
    }
  }

  const granularDocuments: DocumentItem[] = docRaw.map((d) => ({
    id: String(d.id || ''),
    title: String(d.title || ''),
    category: (d.category || 'van-ban') as DocumentItem['category'],
    categoryLabel: String(d.categoryLabel || 'Tài liệu công khai'),
    description: String(d.description || ''),
    fileType: String(d.fileType || 'PDF'),
    fileSize: String(d.fileSize || ''),
    uploadDate: String(d.uploadDate || ''),
    uploaderName: String(d.uploaderName || ''),
    uploaderEmail: String(d.uploaderEmail || ''),
    downloadCount: Number(d.downloadCount ?? d.downloads ?? 0),
    downloadUrl: String(d.downloadUrl || ''),
    status: (d.status || 'published') as DocumentItem['status'],
  }));

  return {
    sources: {
      baseContent: publicContent,
      granularNews,
      granularActivities,
      granularGalleryPhotos,
      granularGalleryAlbums,
      granularDocuments,
    },
    diagnostics,
  };
}

export async function fetchPublicFirestoreDataForOgBuild(
  projectId: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublicShareDataSources | null> {
  const { sources, diagnostics } = await fetchPublicFirestoreDataWithDiagnostics(
    projectId,
    fetchImpl
  );
  if (!diagnostics.complete) {
    return null;
  }
  return sources;
}

/* ============================================================================
 * BUILD-TIME GENERATOR: WRITE dist/share/<slug>/<id>/index.html + manifest + 404
 * ============================================================================ */

export interface GenerateStaticSharePagesOptions {
  distDir: string;
  publicContentJsonPath?: string;
  baseUrl?: string;
  basePath?: string;
  firebaseProjectId?: string;
  skipRemoteFirestore?: boolean;
  /**
   * Bắt buộc xác minh đầy đủ toàn bộ nguồn Firestore công khai (dùng cho Production GitHub Pages).
   * Nếu Firebase mất kết nối hoặc bất kỳ collection nào truy vấn lỗi -> ném Error rõ ràng
   * và TUYỆT ĐỐI KHÔNG ghi đè dist/share hoặc dist/share-manifest.json.
   */
  requireCompleteRemoteFirestore?: boolean;
  explicitSources?: PublicShareDataSources;
  customFetch?: typeof fetch;
}

export interface GenerateStaticSharePagesResult {
  source: ShareManifestPayload['source'];
  firestoreStatus: ShareManifestPayload['firestoreStatus'];
  diagnostics: FirestoreFetchDiagnostics;
  count: number;
  manifestPath: string;
  records: StaticSharePageRecord[];
}

export async function generateStaticSharePagesToDist(
  options: GenerateStaticSharePagesOptions
): Promise<GenerateStaticSharePagesResult> {
  const {
    distDir,
    publicContentJsonPath,
    baseUrl = SCHOOL_ROOT_BASE_URL,
    basePath = '/',
    firebaseProjectId,
    skipRemoteFirestore = false,
    requireCompleteRemoteFirestore = false,
    explicitSources,
    customFetch = fetch,
  } = options;

  let localBaseContent: Partial<SiteContent> = {};
  if (publicContentJsonPath && fs.existsSync(publicContentJsonPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(publicContentJsonPath, 'utf8'));
      const { students: _omit, ...safeLocal } = raw || {};
      void _omit;
      localBaseContent = safeLocal;
    } catch (err) {
      console.warn('[OG Share Builder] Không đọc được site-content.json cục bộ:', (err as Error)?.message || err);
    }
  }

  let finalSources: PublicShareDataSources = explicitSources || {
    baseContent: localBaseContent,
  };
  let sourceKind: ShareManifestPayload['source'] = explicitSources
    ? 'merged'
    : 'local-fallback';
  let firestoreStatus: ShareManifestPayload['firestoreStatus'] = 'skipped-local';
  let diagnostics: FirestoreFetchDiagnostics = {
    attempted: false,
    complete: false,
    succeededSources: [],
    failedSources: [],
  };

  if (!explicitSources && !skipRemoteFirestore) {
    if (!firebaseProjectId) {
      if (requireCompleteRemoteFirestore) {
        throw new Error(
          '[OG Share Builder] Thiếu VITE_FIREBASE_PROJECT_ID trong bản build Production yêu cầu xác minh Firestore. Hủy tạo Open Graph để tránh ghi đè bằng dữ liệu cục bộ.'
        );
      }
    } else {
      const remoteResult = await fetchPublicFirestoreDataWithDiagnostics(
        firebaseProjectId,
        customFetch
      );
      diagnostics = remoteResult.diagnostics;

      if (!diagnostics.complete) {
        const failedSummary = diagnostics.failedSources
          .map((f) => `${f.source} (${f.error || 'unknown error'})`)
          .join('; ');
        firestoreStatus = 'partial-error';

        if (requireCompleteRemoteFirestore) {
          throw new Error(
            `[OG Share Builder] Truy vấn Firebase Firestore thất bại/không đầy đủ — KHÔNG ghi đè trang Open Graph hiện có. Nguồn lỗi: ${failedSummary}`
          );
        }

        console.warn(
          `[OG Share Builder] Cảnh báo: truy vấn Firestore không đầy đủ (${failedSummary}). Chuyển về local-fallback trong môi trường cục bộ.`
        );
      } else if (remoteResult.sources) {
        firestoreStatus = 'verified-complete';
        const remoteBase = remoteResult.sources.baseContent || {};
        const usedLocalFallbackArray =
          !Array.isArray(remoteBase.news) ||
          !Array.isArray(remoteBase.activities) ||
          !Array.isArray(remoteBase.gallery) ||
          !Array.isArray(remoteBase.galleryAlbums) ||
          !Array.isArray(remoteBase.documents);

        const hasGranularData =
          (remoteResult.sources.granularNews?.length || 0) > 0 ||
          (remoteResult.sources.granularActivities?.length || 0) > 0 ||
          (remoteResult.sources.granularGalleryPhotos?.length || 0) > 0 ||
          (remoteResult.sources.granularGalleryAlbums?.length || 0) > 0 ||
          (remoteResult.sources.granularDocuments?.length || 0) > 0;

        // Nếu Firestore hoàn chỉnh: dùng đúng dữ liệu công khai trên Firestore (không tự động trộn bài mẫu cục bộ nếu Firestore đã có dữ liệu thật)
        const mergedBase: Partial<SiteContent> = {
          ...remoteBase,
          news: Array.isArray(remoteBase.news)
            ? remoteBase.news
            : hasGranularData
              ? []
              : localBaseContent.news || [],
          activities: Array.isArray(remoteBase.activities)
            ? remoteBase.activities
            : hasGranularData
              ? []
              : localBaseContent.activities || [],
          gallery: Array.isArray(remoteBase.gallery)
            ? remoteBase.gallery
            : hasGranularData
              ? []
              : localBaseContent.gallery || [],
          galleryAlbums: Array.isArray(remoteBase.galleryAlbums)
            ? remoteBase.galleryAlbums
            : hasGranularData
              ? []
              : localBaseContent.galleryAlbums || [],
          documents: Array.isArray(remoteBase.documents)
            ? remoteBase.documents
            : hasGranularData
              ? []
              : localBaseContent.documents || [],
          students: [],
        };

        finalSources = {
          ...remoteResult.sources,
          baseContent: mergedBase,
        };
        sourceKind = !hasGranularData && usedLocalFallbackArray ? 'merged' : 'firestore';
      }
    }
  }

  const records = collectPublicShareRecords(finalSources, baseUrl);
  if (requireCompleteRemoteFirestore && records.length === 0) {
    throw new Error(
      '[OG Share Builder] Không thu thập được bài viết công khai nào từ Firestore. Dừng xuất bản để tránh ghi đè trang Open Graph đang hoạt động.'
    );
  }

  const shareRoot = path.join(distDir, 'share');
  fs.rmSync(shareRoot, { recursive: true, force: true });
  fs.mkdirSync(shareRoot, { recursive: true });

  const entries: Record<string, ShareManifestEntry> = {};

  for (const record of records) {
    const pageDir = path.join(distDir, record.sharePath);
    fs.mkdirSync(pageDir, { recursive: true });
    fs.writeFileSync(path.join(pageDir, 'index.html'), renderSharePageHtml(record), 'utf8');
    entries[`${record.slug}/${record.id}`] = {
      v: record.ogVersion,
      path: record.sharePath,
      imageSource: record.imageSource,
    };
  }

  const manifest: ShareManifestPayload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: sourceKind,
    firestoreStatus,
    verifiedSources: diagnostics.succeededSources.map(
      (s) => `${s.source}:${s.status}(${s.count})`
    ),
    failedSources: diagnostics.failedSources.map(
      (f) => `${f.source}:${f.error || 'error'}`
    ),
    baseUrl: normalizeBaseUrlWithSlash(baseUrl),
    count: records.length,
    entries,
  };

  const manifestPath = path.join(distDir, 'share-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  // Tạo trang 404.html thông minh cho GitHub Pages (chuyển hướng an toàn nếu mở link /share/ mới chưa kịp build)
  const fallback404Path = path.join(distDir, '404.html');
  fs.writeFileSync(fallback404Path, renderGitHubPages404Html(basePath), 'utf8');

  return {
    source: sourceKind,
    firestoreStatus,
    diagnostics,
    count: records.length,
    manifestPath,
    records,
  };
}
