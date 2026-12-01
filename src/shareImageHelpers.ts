import type { ArticleBlock, GalleryAlbumPhoto, VideoAttachment } from './types';
import {
  DEFAULT_VIDEO_POSTER_URL,
  getAllVideosFromArticle,
  parseArticleContentPayload,
  parseVideoUrl,
} from './videoHelpers';

export const DEFAULT_SCHOOL_OG_IMAGE =
  'https://ik.imagekit.io/anhtruonghoc/HINH_ANH/Hoat_dong/t%E1%BA%ADp%20th%E1%BB%83%20th%E1%BA%A7y%20c%C3%B4%2023-24.jpg?updatedAt=1795918928708';

export type ResolvedSocialImageSource =
  | 'cover'
  | 'body'
  | 'video-thumbnail'
  | 'school-default';

export interface ResolvedSocialImage {
  url: string;
  rawUrl: string;
  source: ResolvedSocialImageSource;
  isImageKit: boolean;
  width?: number;
  height?: number;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}

const BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
]);

function isPrivateOrBlockedHost(hostname: string): boolean {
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
 * Kiểm tra xem URL có dấu hiệu là liên kết ký tạm thời / sắp hết hạn (ví dụ signed S3, link fbcdn có tham số oe= hết hạn) hay không.
 */
function isExpiringOrTemporaryUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  const params = parsed.searchParams;

  // AWS S3 / R2 / GCS signed URL tạm thời
  if (
    params.has('X-Amz-Signature') ||
    params.has('X-Amz-Expires') ||
    params.has('GoogleAccessId') ||
    (params.has('Signature') && params.has('Expires'))
  ) {
    return true;
  }

  // Link ảnh Facebook CDN tạm thời (hết hạn sau vài ngày)
  if (
    (host.endsWith('.fbcdn.net') || host.includes('scontent.')) &&
    (params.has('oe') || params.has('oh'))
  ) {
    return true;
  }

  // Link Zalo CDN tạm thời
  if (host.includes('zdn.vn') && params.has('expires')) {
    return true;
  }

  return false;
}

function isSchoolDefaultImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  return (
    trimmed === DEFAULT_SCHOOL_OG_IMAGE ||
    trimmed === DEFAULT_VIDEO_POSTER_URL ||
    trimmed.includes('photo-1580582932707-520aed937b7b')
  );
}

/**
 * Xác thực đường dẫn ảnh công khai hợp lệ cho Open Graph (Zalo, Facebook, Twitter):
 * - Bắt buộc HTTPS công khai, không cần đăng nhập
 * - Chặn đường dẫn cục bộ, javascript:, data:, blob:, liên kết tạm thời hết hạn
 */
export function isValidPublicShareImageUrl(
  rawUrl: string | undefined | null,
  options?: { allowSchoolDefault?: boolean }
): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (!options?.allowSchoolDefault && isSchoolDefaultImageUrl(trimmed)) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (!parsed.hostname || isPrivateOrBlockedHost(parsed.hostname)) return false;
  if (isExpiringOrTemporaryUrl(parsed)) return false;

  // Chặn trang HTML Drive thay vì ảnh trực tiếp
  const host = parsed.hostname.toLowerCase();
  if (host === 'drive.google.com' && parsed.pathname.includes('/file/d/')) {
    return false;
  }

  return true;
}

function inferImageMimeType(urlStr: string): 'image/jpeg' | 'image/png' | 'image/webp' | undefined {
  try {
    const parsed = new URL(urlStr);
    const tr = parsed.searchParams.get('tr') || '';
    if (/(?:^|,)f-jpg(?:,|$)/i.test(tr) || /(?:^|,)f-jpeg(?:,|$)/i.test(tr)) {
      return 'image/jpeg';
    }
    if (/(?:^|,)f-png(?:,|$)/i.test(tr)) {
      return 'image/png';
    }
    const lowerPath = parsed.pathname.toLowerCase();
    if (lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg')) return 'image/jpeg';
    if (lowerPath.endsWith('.png')) return 'image/png';
    if (lowerPath.endsWith('.webp')) return 'image/webp';
  } catch {
    // ignore
  }
  return undefined;
}

/**
 * Chuẩn hóa URL ảnh cho thẻ xem trước mạng xã hội (Zalo, Facebook):
 * - Giữ nguyên ảnh công khai hợp lệ, KHÔNG làm méo ảnh gốc.
 * - Với ảnh từ ImageKit.io chưa có tham số `tr`: áp dụng `w-1200,h-630,cm-pad_resize,bg-F0FDF4,f-jpg,q-85`
 *   để tạo ảnh ngang chuẩn 1.91:1 định dạng JPG sắc nét, giữ nguyên tỷ lệ gốc (không cắt mất chữ hay bìa sách).
 */
export function optimizeImageUrlForSocialPreview(rawUrl: string): {
  url: string;
  isImageKit: boolean;
  width?: number;
  height?: number;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
} {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isImageKit = host === 'ik.imagekit.io' || host.endsWith('.imagekit.io');

    if (isImageKit) {
      const hasPathTransform = /\/tr:[^/]+/i.test(parsed.pathname);
      const hasQueryTransform = parsed.searchParams.has('tr');

      if (!hasPathTransform && !hasQueryTransform) {
        parsed.searchParams.set('tr', 'w-1200,h-630,cm-pad_resize,bg-F0FDF4,f-jpg,q-85');
        return {
          url: parsed.toString(),
          isImageKit: true,
          width: 1200,
          height: 630,
          mimeType: 'image/jpeg',
        };
      }

      return {
        url: parsed.toString(),
        isImageKit: true,
        mimeType: inferImageMimeType(parsed.toString()) || 'image/jpeg',
      };
    }

    // YouTube thumbnail chuẩn 16:9 / 4:3
    if (host === 'img.youtube.com' || host === 'i.ytimg.com') {
      return {
        url: parsed.toString(),
        isImageKit: false,
        width: 480,
        height: 360,
        mimeType: 'image/jpeg',
      };
    }

    return {
      url: parsed.toString(),
      isImageKit: false,
      mimeType: inferImageMimeType(parsed.toString()),
    };
  } catch {
    return {
      url: trimmed,
      isImageKit: false,
    };
  }
}

/**
 * Trích xuất ảnh công khai hợp lệ đầu tiên nằm trong nội dung bài viết (blocks đa phương tiện, mảng images, hoặc album photos).
 */
export function extractFirstBodyImageUrl(input: {
  content?: string | null;
  description?: string | null;
  blocks?: ArticleBlock[] | null;
  images?: string[] | null;
  photos?: GalleryAlbumPhoto[] | null;
}): string | null {
  // 1. Kiểm tra trực tiếp mảng blocks
  const candidateBlocks: ArticleBlock[] = [];
  if (Array.isArray(input.blocks) && input.blocks.length > 0) {
    candidateBlocks.push(...input.blocks);
  }
  // Giải mã payload LL_MULTIMEDIA_V1 từ content / description nếu có
  for (const rawText of [input.content, input.description]) {
    if (typeof rawText === 'string' && rawText.trim()) {
      const parsed = parseArticleContentPayload({ content: rawText });
      if (parsed.blocks.length > 0) {
        candidateBlocks.push(...parsed.blocks);
      }
    }
  }

  for (const blk of candidateBlocks) {
    if (blk && blk.type === 'image' && isValidPublicShareImageUrl(blk.imageUrl)) {
      return blk.imageUrl.trim();
    }
  }

  // 2. Kiểm tra mảng images (ví dụ bài Hoạt động có nhiều ảnh)
  if (Array.isArray(input.images)) {
    for (const img of input.images) {
      if (isValidPublicShareImageUrl(img)) {
        return img.trim();
      }
    }
  }

  // 3. Kiểm tra mảng photos trong Album ảnh
  if (Array.isArray(input.photos)) {
    for (const photo of input.photos) {
      if (photo && isValidPublicShareImageUrl(photo.imageUrl)) {
        return photo.imageUrl.trim();
      }
    }
  }

  return null;
}

/**
 * Trích xuất ảnh thu nhỏ công khai hợp lệ của video trong bài (ưu tiên thumbnail YouTube/ImageKit thật, bỏ qua poster phòng học mặc định).
 */
export function extractFirstVideoThumbnailUrl(input: {
  content?: string | null;
  description?: string | null;
  blocks?: ArticleBlock[] | null;
  videos?: VideoAttachment[] | null;
  legacyVideoUrl?: string | null;
  singleVideo?: VideoAttachment | null;
  photos?: GalleryAlbumPhoto[] | null;
}): string | null {
  const candidates: string[] = [];

  if (input.singleVideo?.thumbnailUrl) {
    candidates.push(input.singleVideo.thumbnailUrl);
  }

  const allVideos = getAllVideosFromArticle({
    content: input.content || input.description || undefined,
    blocks: input.blocks || undefined,
    videos: input.videos || undefined,
    legacyVideoUrl: input.legacyVideoUrl || undefined,
  });

  for (const v of allVideos) {
    if (v.thumbnailUrl) {
      candidates.push(v.thumbnailUrl);
    }
    if (v.canonicalUrl || v.url) {
      const parsedVid = parseVideoUrl(v.canonicalUrl || v.url);
      if (parsedVid.valid && parsedVid.thumbnailUrl) {
        candidates.push(parsedVid.thumbnailUrl);
      }
    }
  }

  if (Array.isArray(input.photos)) {
    for (const p of input.photos) {
      if (p?.video?.thumbnailUrl) {
        candidates.push(p.video.thumbnailUrl);
      }
    }
  }

  for (const url of candidates) {
    if (isValidPublicShareImageUrl(url)) {
      return url.trim();
    }
  }

  return null;
}

export interface ResolveSocialImageInput {
  coverImageUrl?: string | null;
  content?: string | null;
  description?: string | null;
  blocks?: ArticleBlock[] | null;
  images?: string[] | null;
  photos?: GalleryAlbumPhoto[] | null;
  videos?: VideoAttachment[] | null;
  legacyVideoUrl?: string | null;
  singleVideo?: VideoAttachment | null;
}

/**
 * Lựa chọn ảnh xem trước mạng xã hội (Zalo, Facebook, Twitter) theo đúng 4 mức ưu tiên:
 * 1. Ảnh đại diện do người đăng lựa chọn.
 * 2. Ảnh đầu tiên trong nội dung bài viết / album.
 * 3. Ảnh thu nhỏ hợp lệ của video trong bài.
 * 4. Ảnh mặc định của trường (CHỈ khi bài hoàn toàn không có ảnh ở 3 mức trên).
 */
export function resolveArticleSocialImage(
  input: ResolveSocialImageInput
): ResolvedSocialImage {
  // Mức 1: Ảnh đại diện do người đăng lựa chọn
  if (isValidPublicShareImageUrl(input.coverImageUrl)) {
    const raw = input.coverImageUrl!.trim();
    const optimized = optimizeImageUrlForSocialPreview(raw);
    return {
      url: optimized.url,
      rawUrl: raw,
      source: 'cover',
      isImageKit: optimized.isImageKit,
      width: optimized.width,
      height: optimized.height,
      mimeType: optimized.mimeType,
    };
  }

  // Mức 2: Ảnh đầu tiên trong nội dung bài viết / danh sách ảnh / album
  const bodyImg = extractFirstBodyImageUrl({
    content: input.content,
    description: input.description,
    blocks: input.blocks,
    images: input.images,
    photos: input.photos,
  });
  if (bodyImg) {
    const optimized = optimizeImageUrlForSocialPreview(bodyImg);
    return {
      url: optimized.url,
      rawUrl: bodyImg,
      source: 'body',
      isImageKit: optimized.isImageKit,
      width: optimized.width,
      height: optimized.height,
      mimeType: optimized.mimeType,
    };
  }

  // Mức 3: Ảnh thu nhỏ hợp lệ của video trong bài
  const videoThumb = extractFirstVideoThumbnailUrl({
    content: input.content,
    description: input.description,
    blocks: input.blocks,
    videos: input.videos,
    legacyVideoUrl: input.legacyVideoUrl,
    singleVideo: input.singleVideo,
    photos: input.photos,
  });
  if (videoThumb) {
    const optimized = optimizeImageUrlForSocialPreview(videoThumb);
    return {
      url: optimized.url,
      rawUrl: videoThumb,
      source: 'video-thumbnail',
      isImageKit: optimized.isImageKit,
      width: optimized.width,
      height: optimized.height,
      mimeType: optimized.mimeType,
    };
  }

  // Mức 4: Chỉ dùng ảnh mặc định của trường khi bài hoàn toàn không có ảnh nào ở 3 mức trên
  return {
    url: DEFAULT_SCHOOL_OG_IMAGE,
    rawUrl: DEFAULT_SCHOOL_OG_IMAGE,
    source: 'school-default',
    isImageKit: true,
    width: 1280,
    height: 853,
    mimeType: 'image/jpeg',
  };
}
