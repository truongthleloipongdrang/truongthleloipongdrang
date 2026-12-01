import {
  ActivityItem,
  DocumentItem,
  GalleryAlbum,
  GalleryItem,
  NewsItem,
  SiteContent,
} from './types';
import { getActivityCategoryLabel, getGalleryCategoryLabel } from './mediaHelpers';
import {
  getCanonicalActivityCategoryLabel,
  normalizeActivityCategorySlug,
} from './activityCategoryHelpers';
import { extractPlainTextFromArticle, sanitizeDisplayText } from './videoHelpers';

export type SearchResultType = 'news' | 'activities' | 'gallery' | 'documents';

export type SearchFilterType = 'all' | SearchResultType;

export interface SiteSearchResultItem {
  uidKey: string;
  type: SearchResultType;
  subType?: 'photo' | 'album';
  id: string;
  title: string;
  description: string;
  categoryLabel: string;
  date: string;
  imageUrl?: string;
  authorLabel?: string;
  fileType?: string;
  fileSize?: string;
  photoCount?: number;
  score: number;
  newsItem?: NewsItem;
  activityItem?: ActivityItem;
  galleryItem?: GalleryItem;
  galleryAlbum?: GalleryAlbum;
  documentItem?: DocumentItem;
}

const ACTIVITY_CATEGORY_KEYWORDS: Record<string, string> = {
  'day-hoc': 'dạy học stem khoa học công nghệ bài giảng',
  'ngoai-khoa': 'ngoại khóa kỹ năng sống câu lạc bộ',
  'doi-tntp': 'phong trào đội thiếu niên tiền phong hồ chí minh liên đội',
  'van-nghe': 'văn nghệ ca múa hát hội diễn lễ hội',
  'the-thao': 'thể thao hội khỏe phù đổng bóng đá điền kinh',
  'trai-nghiem': 'trải nghiệm thực tế tham quan hướng nghiệp',
  'chuyen-doi-so': 'chuyển đổi số công nghệ thông tin học liệu số',
};

const NEWS_CATEGORY_KEYWORDS: Record<string, string> = {
  'thong-bao': 'thông báo lịch công tác kế hoạch nhà trường',
  'tin-tuc': 'tin tức bản tin giáo dục nhà trường',
  'hoat-dong': 'hoạt động sự kiện nổi bật phong trào',
  'chuyen-doi-so': 'chuyển đổi số công nghệ thông tin',
};

const DOCUMENT_CATEGORY_KEYWORDS: Record<string, string> = {
  'giao-an': 'giáo án phân phối chương trình kế hoạch bài dạy',
  'de-thi': 'đề thi đáp án đề kiểm tra ôn tập',
  'van-ban': 'thông tư văn bản công văn chỉ đạo quyết định',
  'tap-huan': 'tập huấn gdpt 2018 chương trình giáo dục phổ thông',
  stem: 'bài giảng stem giáo dục stem khoa học',
  'hoc-sinh': 'học sinh ôn luyện bài tập tự học',
  'chuyen-de': 'chuyên đề bồi dưỡng nghiệp vụ sinh hoạt chuyên môn',
  'ke-hoach': 'kế hoạch giáo dục kế hoạch năm học lịch công tác',
};

const EXTRA_GALLERY_CATEGORY_LABELS: Record<string, string> = {
  'hoat-dong': 'Hoạt động học đường',
  'co-so-vat-chat': 'Cơ sở vật chất',
  'su-kien': 'Sự kiện & Lễ hội',
  'van-nghe': 'Văn nghệ & Ngày lễ',
  'the-thao': 'Thể thao & Hội khỏe',
  'stem-trai-nghiem': 'STEM & Trải nghiệm',
  'doi-tntp': 'Công tác Đội',
};

/**
 * Chuẩn hóa chuỗi tiếng Việt để tìm kiếm không phân biệt hoa/thường, có dấu/không dấu và bỏ khoảng trắng thừa.
 * Ví dụ: "  Văn   nghệ  " -> "van nghe", "Kế hoạch Đắk Lắk" -> "ke hoach dak lak".
 */
export function normalizeVietnameseText(input: string | undefined | null): string {
  if (!input) return '';
  return String(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Làm sạch khoảng trắng thừa để hiển thị lại từ khóa người dùng nhập.
 */
export function cleanSearchQuery(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw).trim().replace(/\s+/g, ' ');
}

/**
 * Kiểm tra xem một đối tượng (danh sách trường text công khai) có khớp từ khóa tiếng Việt có dấu hoặc không dấu hay không.
 * - Hỗ trợ tìm chính xác cụm từ lẫn tìm theo từng từ (AND tất cả các từ khóa).
 * - Tự động bỏ khoảng trắng thừa, không phân biệt hoa/thường.
 */
export function matchesVietnameseSearch(
  query: string | undefined | null,
  fields: Array<string | undefined | null>
): boolean {
  const normalizedQuery = normalizeVietnameseText(query);
  if (!normalizedQuery) return true;

  const combined = normalizeVietnameseText(fields.filter(Boolean).join(' '));
  if (!combined) return false;

  if (combined.includes(normalizedQuery)) return true;

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((token) => combined.includes(token));
}

function scoreFieldsAgainstQuery(
  normalizedQuery: string,
  tokens: string[],
  weightedFields: Array<{ text: string | undefined | null; weight: number }>
): number {
  if (!normalizedQuery) return 0;

  let totalScore = 0;
  let combinedAll = '';

  for (const field of weightedFields) {
    const norm = normalizeVietnameseText(field.text);
    if (!norm) continue;
    combinedAll += (combinedAll ? ' ' : '') + norm;

    if (norm === normalizedQuery) {
      totalScore += field.weight * 4;
    } else if (norm.startsWith(normalizedQuery)) {
      totalScore += field.weight * 3;
    } else if (norm.includes(normalizedQuery)) {
      totalScore += field.weight * 2;
    } else {
      let matchedTokens = 0;
      for (const t of tokens) {
        if (norm.includes(t)) matchedTokens += 1;
      }
      if (matchedTokens > 0) {
        totalScore += Math.round((field.weight * matchedTokens) / tokens.length);
      }
    }
  }

  // Bắt buộc tất cả từ khóa đều phải xuất hiện trong ít nhất một trường công khai
  const allMatch =
    combinedAll.includes(normalizedQuery) || tokens.every((t) => combinedAll.includes(t));
  return allMatch ? Math.max(1, totalScore) : 0;
}

/**
 * Trích đoạn ngắn quanh vị trí khớp từ khóa trong nội dung dài để hiển thị rõ ngữ cảnh tìm thấy.
 */
function buildMatchedExcerpt(
  primaryDesc: string,
  longContent: string | undefined,
  normalizedQuery: string
): string {
  const cleanPrimary = sanitizeDisplayText(primaryDesc || '');
  const cleanLong = sanitizeDisplayText(longContent || '');

  if (cleanPrimary && normalizeVietnameseText(cleanPrimary).includes(normalizedQuery)) {
    return cleanPrimary.length > 220 ? `${cleanPrimary.slice(0, 217)}...` : cleanPrimary;
  }

  if (cleanLong) {
    const normLong = normalizeVietnameseText(cleanLong);
    const firstToken = normalizedQuery.split(' ')[0] || '';
    const idx = normLong.indexOf(normalizedQuery) >= 0
      ? normLong.indexOf(normalizedQuery)
      : firstToken
      ? normLong.indexOf(firstToken)
      : -1;

    if (idx >= 0) {
      // Ước lượng vị trí tương ứng trên chuỗi gốc (gần tương đương vì chỉ bỏ dấu ghép)
      const ratio = normLong.length > 0 ? idx / normLong.length : 0;
      const approxPos = Math.floor(ratio * cleanLong.length);
      const start = Math.max(0, approxPos - 60);
      const end = Math.min(cleanLong.length, start + 220);
      const snippet = cleanLong.slice(start, end).trim();
      return `${start > 0 ? '...' : ''}${snippet}${end < cleanLong.length ? '...' : ''}`;
    }
  }

  const fallback = cleanPrimary || cleanLong;
  return fallback.length > 220 ? `${fallback.slice(0, 217)}...` : fallback;
}

export function resolveGalleryCategoryLabel(category: string): string {
  return EXTRA_GALLERY_CATEGORY_LABELS[category] || getGalleryCategoryLabel(category);
}

/**
 * Tìm kiếm toàn website CHỈ trên dữ liệu công khai đã xuất bản:
 * - Tin tức & Thông báo (news + newsItems đã xuất bản)
 * - Hoạt động giáo dục (activities + activityItems đã xuất bản: Dạy học & STEM, Ngoại khóa, Đội TNTP, Văn nghệ, Thể thao, Trải nghiệm, Chuyển đổi số)
 * - Thư viện ảnh & Album ảnh (gallery + galleryAlbums + galleryItems đã xuất bản)
 * - Kho tài liệu (documents + documentItems đã xuất bản)
 *
 * BẢO MẬT QUYỀN RIÊNG TƯ:
 * - Tuyệt đối KHÔNG tìm kiếm dữ liệu học sinh (students, privateStudents, studentResults),
 *   liên kết phụ huynh (parentLinks), tài khoản cá nhân, email nội bộ hoặc bản nháp (status === 'draft').
 * - Tự động chống trùng lặp theo cặp (type/subType, id).
 */
export function searchPublicSiteContent(
  publicContent: Pick<SiteContent, 'news' | 'activities' | 'gallery' | 'galleryAlbums' | 'documents'>,
  rawQuery: string,
  filter: SearchFilterType = 'all'
): SiteSearchResultItem[] {
  const normalizedQuery = normalizeVietnameseText(rawQuery);
  if (!normalizedQuery) return [];

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  const results: SiteSearchResultItem[] = [];
  const seenKeys = new Set<string>();

  // 1. TIN TỨC & THÔNG BÁO (chỉ bản đã công khai)
  if (filter === 'all' || filter === 'news') {
    for (const item of publicContent.news || []) {
      if (!item || !item.id || item.status === 'draft') continue;
      const uidKey = `news:${item.id}`;
      if (seenKeys.has(uidKey)) continue;

      const searchableBody = extractPlainTextFromArticle({
        content: item.content,
        blocks: item.blocks,
        videos: item.videos,
      });

      const cleanSummary = sanitizeDisplayText(item.summary);
      const score = scoreFieldsAgainstQuery(normalizedQuery, tokens, [
        { text: item.title, weight: 30 },
        { text: item.categoryLabel, weight: 18 },
        { text: NEWS_CATEGORY_KEYWORDS[item.category] || item.category, weight: 12 },
        { text: cleanSummary, weight: 16 },
        { text: searchableBody, weight: 10 },
        { text: item.author, weight: 14 },
        { text: item.sourceName, weight: 12 },
        { text: item.date, weight: 4 },
      ]);

      if (score > 0) {
        seenKeys.add(uidKey);
        results.push({
          uidKey,
          type: 'news',
          id: item.id,
          title: item.title,
          description: buildMatchedExcerpt(cleanSummary, searchableBody, normalizedQuery),
          categoryLabel: item.categoryLabel || 'Tin Tức',
          date: item.date || '',
          imageUrl: item.imageUrl || undefined,
          authorLabel: item.author || item.sourceName || undefined,
          score,
          newsItem: item,
        });
      }
    }
  }

  // 2. HOẠT ĐỘNG GIÁO DỤC (STEM, Văn nghệ, Ngoại khóa, Đội TNTP, Thể thao, Trải nghiệm, Chuyển đổi số)
  if (filter === 'all' || filter === 'activities') {
    for (const item of publicContent.activities || []) {
      if (!item || !item.id || item.status === 'draft') continue;
      const uidKey = `activities:${item.id}`;
      if (seenKeys.has(uidKey)) continue;

      const normalizedCategory = normalizeActivityCategorySlug(item.category);
      const resolvedCatLabel = getCanonicalActivityCategoryLabel(normalizedCategory);
      const searchableBody = extractPlainTextFromArticle({
        content: item.content,
        blocks: item.blocks,
        videos: item.videos,
      });
      const cleanDescription = sanitizeDisplayText(item.description);
      const score = scoreFieldsAgainstQuery(normalizedQuery, tokens, [
        { text: item.title, weight: 30 },
        { text: resolvedCatLabel, weight: 20 },
        { text: ACTIVITY_CATEGORY_KEYWORDS[normalizedCategory] || normalizedCategory, weight: 14 },
        { text: 'hoạt động giáo dục', weight: 6 },
        { text: cleanDescription, weight: 16 },
        { text: searchableBody, weight: 10 },
        { text: item.date, weight: 4 },
      ]);

      if (score > 0) {
        seenKeys.add(uidKey);
        results.push({
          uidKey,
          type: 'activities',
          id: item.id,
          title: item.title,
          description: buildMatchedExcerpt(cleanDescription, searchableBody, normalizedQuery),
          categoryLabel: resolvedCatLabel,
          date: item.date || '',
          imageUrl: item.imageUrl || undefined,
          score,
          activityItem: {
            ...item,
            category: normalizedCategory,
            categoryLabel: resolvedCatLabel,
          },
        });
      }
    }
  }

  // 3. THƯ VIỆN ẢNH (Album ảnh + Ảnh đơn đã công khai)
  if (filter === 'all' || filter === 'gallery') {
    for (const album of publicContent.galleryAlbums || []) {
      if (!album || !album.id || album.status === 'draft') continue;
      const uidKey = `gallery-album:${album.id}`;
      if (seenKeys.has(uidKey)) continue;

      const catLabel = resolveGalleryCategoryLabel(album.category);
      const photoTexts = (album.photos || [])
        .map((p) => `${p.title || ''} ${p.caption || ''}`)
        .join(' ');

      const score = scoreFieldsAgainstQuery(normalizedQuery, tokens, [
        { text: album.title, weight: 28 },
        { text: catLabel, weight: 18 },
        { text: album.category, weight: 12 },
        { text: 'thư viện ảnh album hình ảnh', weight: 8 },
        { text: album.description, weight: 15 },
        { text: photoTexts, weight: 10 },
        { text: album.date, weight: 4 },
      ]);

      if (score > 0) {
        seenKeys.add(uidKey);
        results.push({
          uidKey,
          type: 'gallery',
          subType: 'album',
          id: album.id,
          title: album.title,
          description: buildMatchedExcerpt(
            album.description || `Album gồm ${album.photos?.length || 0} hình ảnh.`,
            photoTexts,
            normalizedQuery
          ),
          categoryLabel: `Album • ${catLabel}`,
          date: album.date || '',
          imageUrl: album.coverImageUrl || album.photos?.[0]?.imageUrl || undefined,
          photoCount: album.photos?.length || 0,
          score,
          galleryAlbum: album,
        });
      }
    }

    for (const photo of publicContent.gallery || []) {
      if (!photo || !photo.id || photo.status === 'draft') continue;
      const uidKey = `gallery-photo:${photo.id}`;
      if (seenKeys.has(uidKey)) continue;

      const catLabel = resolveGalleryCategoryLabel(photo.category);
      const isVideoItem = photo.mediaType === 'video' || Boolean(photo.video || photo.videoUrl);
      const score = scoreFieldsAgainstQuery(normalizedQuery, tokens, [
        { text: photo.title, weight: 28 },
        { text: catLabel, weight: 18 },
        { text: photo.category, weight: 12 },
        { text: isVideoItem ? 'thư viện ảnh video clip phim' : 'thư viện ảnh hình ảnh', weight: 8 },
        { text: photo.video?.platformLabel, weight: 10 },
        { text: photo.caption, weight: 15 },
        { text: photo.date, weight: 4 },
      ]);

      if (score > 0) {
        seenKeys.add(uidKey);
        results.push({
          uidKey,
          type: 'gallery',
          subType: 'photo',
          id: photo.id,
          title: photo.title,
          description: buildMatchedExcerpt(photo.caption, photo.video?.caption, normalizedQuery),
          categoryLabel: isVideoItem ? `Video • ${catLabel}` : catLabel,
          date: photo.date || '',
          imageUrl: photo.imageUrl || photo.video?.thumbnailUrl || undefined,
          score,
          galleryItem: photo,
        });
      }
    }
  }

  // 4. KHO TÀI LIỆU (chỉ tài liệu công khai, tuyệt đối không tìm uploaderEmail riêng tư)
  if (filter === 'all' || filter === 'documents') {
    for (const doc of publicContent.documents || []) {
      if (!doc || !doc.id || doc.status === 'draft') continue;
      const uidKey = `documents:${doc.id}`;
      if (seenKeys.has(uidKey)) continue;

      const score = scoreFieldsAgainstQuery(normalizedQuery, tokens, [
        { text: doc.title, weight: 30 },
        { text: doc.categoryLabel, weight: 20 },
        { text: DOCUMENT_CATEGORY_KEYWORDS[doc.category] || doc.category, weight: 14 },
        { text: 'tài liệu học liệu kho tài liệu', weight: 8 },
        { text: doc.description, weight: 16 },
        { text: doc.uploaderName, weight: 14 },
        { text: doc.fileType, weight: 8 },
        { text: doc.uploadDate, weight: 4 },
      ]);

      if (score > 0) {
        seenKeys.add(uidKey);
        results.push({
          uidKey,
          type: 'documents',
          id: doc.id,
          title: doc.title,
          description: buildMatchedExcerpt(doc.description, undefined, normalizedQuery),
          categoryLabel: doc.categoryLabel || 'Tài Liệu',
          date: doc.uploadDate || '',
          authorLabel: doc.uploaderName || undefined,
          fileType: doc.fileType,
          fileSize: doc.fileSize,
          score,
          documentItem: doc,
        });
      }
    }
  }

  return results.sort((a, b) => b.score - a.score);
}
