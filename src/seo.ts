import { NavSection } from './types';
import { DEFAULT_SCHOOL_OG_IMAGE } from './shareImageHelpers';

const DEFAULT_ROOT_CANONICAL_URL = 'https://truongthleloipongdrang.github.io/';
const LEGACY_SUBPATH_PREFIX = 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/';

function normalizeTrailingSlash(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return DEFAULT_ROOT_CANONICAL_URL;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * Chuẩn hóa mọi URL về địa chỉ chính tắc chính thức https://truongthleloipongdrang.github.io/:
 * - Nếu URL thuộc thư mục cũ /truongthleloipongdrang/... -> ánh xạ đúng đường dẫn tương ứng sang địa chỉ gốc mới.
 * - Với trang chia sẻ tĩnh /share/<slug>/<id>/?v=... -> loại bỏ tham số phá cache `?v=` khỏi canonical/og:url.
 * - Tuyệt đối không trỏ tất cả bài viết về trang chủ.
 */
export function resolveCanonicalBaseUrl(): string {
  const configured =
    typeof __CANONICAL_SITE_URL__ !== 'undefined' && __CANONICAL_SITE_URL__
      ? normalizeTrailingSlash(__CANONICAL_SITE_URL__)
      : DEFAULT_ROOT_CANONICAL_URL;

  if (configured.toLowerCase().startsWith(LEGACY_SUBPATH_PREFIX)) {
    return DEFAULT_ROOT_CANONICAL_URL;
  }
  return configured;
}

export function resolveCanonicalArticleUrl(rawUrl: string): string {
  const canonicalBase = resolveCanonicalBaseUrl();
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return canonicalBase;

  try {
    const parsed = new URL(trimmed, canonicalBase);
    const isSchoolGithubHost = parsed.hostname.toLowerCase() === 'truongthleloipongdrang.github.io';

    if (isSchoolGithubHost) {
      let cleanPath = parsed.pathname.replace(/^\/truongthleloipongdrang(?=\/|$)/i, '') || '/';
      if (!cleanPath.startsWith('/')) {
        cleanPath = `/${cleanPath}`;
      }

      // Trang chia sẻ tĩnh /share/<slug>/<id>/ -> bỏ tham số phá cache ?v=... khỏi canonical & og:url
      if (/^\/share\/(tin-tuc|hoat-dong|thu-vien-anh|album-anh|tai-lieu)\/[^/]+\/?$/i.test(cleanPath)) {
        const normalizedSharePath = cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`;
        return `${canonicalBase}${normalizedSharePath.replace(/^\//, '')}`;
      }

      // Bài viết mở bằng query ?loai=<slug>&id=<id> -> giữ đúng 2 tham số định danh bài trên địa chỉ gốc mới
      const loai = parsed.searchParams.get('loai');
      const id = parsed.searchParams.get('id');
      if (loai && id) {
        return `${canonicalBase}?loai=${encodeURIComponent(loai)}&id=${encodeURIComponent(id)}`;
      }

      return `${canonicalBase}${cleanPath.replace(/^\//, '')}${parsed.search}`;
    }

    return parsed.toString();
  } catch {
    return canonicalBase;
  }
}

const CANONICAL_BASE_URL = resolveCanonicalBaseUrl();
const SITE_NAME = 'Trường Tiểu học Lê Lợi – Xã Pơng Drang';
const SHORT_SITE_NAME = 'Trường Tiểu học Lê Lợi';

const SECTION_SEO_TITLES: Record<NavSection, { title: string; desc: string }> = {
  home: {
    title: 'Trường Tiểu học Lê Lợi – Xã Pơng Drang, Đắk Lắk',
    desc: 'Cổng thông tin điện tử chính thức của Trường Tiểu học Lê Lợi, xã Pơng Drang, tỉnh Đắk Lắk. Cập nhật tin tức, hoạt động giáo dục, tuyển sinh, tài liệu và thông tin nhà trường.',
  },
  about: {
    title: 'Giới Thiệu Trường Tiểu học Lê Lợi – Xã Pơng Drang, Đắk Lắk',
    desc: 'Tìm hiểu lịch sử hình thành, sứ mệnh, tầm nhìn, giá trị cốt lõi và cơ sở vật chất gồm trường chính Thôn Ea Tút cùng 2 phân hiệu của Trường Tiểu học Lê Lợi.',
  },
  staff: {
    title: 'Ban Giám Hiệu & Đội Ngũ Giáo Viên | Trường Tiểu học Lê Lợi',
    desc: 'Thông tin Ban Giám hiệu và đội ngũ giáo viên các tổ chuyên môn, tổ văn phòng tại Trường Tiểu học Lê Lợi, xã Pơng Drang, tỉnh Đắk Lắk.',
  },
  news: {
    title: 'Tin Tức & Thông Báo | Trường Tiểu học Lê Lợi Pơng Drang',
    desc: 'Cập nhật tin tức giáo dục, thông báo học vụ, thời khóa biểu, lịch kiểm tra và sự kiện mới nhất của Trường Tiểu học Lê Lợi, xã Pơng Drang, Đắk Lắk.',
  },
  activities: {
    title: 'Hoạt Động Giáo Dục & STEM | Trường Tiểu học Lê Lợi',
    desc: 'Các hoạt động dạy học, giáo dục STEM, trải nghiệm học đường, phong trào Đội TNTP, văn nghệ, thể thao và chuyển đổi số tại Trường Tiểu học Lê Lợi.',
  },
  admissions: {
    title: 'Tuyển Sinh Lớp 1 | Trường Tiểu học Lê Lợi Pơng Drang',
    desc: 'Thông tin tuyển sinh lớp 1 Trường Tiểu học Lê Lợi, xã Pơng Drang, tỉnh Đắk Lắk: đối tượng, chỉ tiêu, hồ sơ, lịch tiếp nhận và hotline 02623600344.',
  },
  'student-lookup': {
    title: 'Tra Cứu Học Sinh | Trường Tiểu học Lê Lợi Pơng Drang',
    desc: 'Chuyên mục tra cứu thông tin và đánh giá rèn luyện học sinh Trường Tiểu học Lê Lợi theo quy định bảo mật quyền riêng tư cho phụ huynh và học sinh.',
  },
  documents: {
    title: 'Tài Liệu Chuyên Môn & Học Liệu | Trường Tiểu học Lê Lợi',
    desc: 'Kho tài liệu chuyên môn, kế hoạch bài dạy, thời khóa biểu, văn bản chỉ đạo và học liệu dùng chung của Trường Tiểu học Lê Lợi, xã Pơng Drang, Đắk Lắk.',
  },
  gallery: {
    title: 'Thư Viện Ảnh | Trường Tiểu học Lê Lợi Pơng Drang',
    desc: 'Hình ảnh hoạt động dạy học, trải nghiệm, sự kiện nhà trường và khuôn viên Trường Tiểu học Lê Lợi tại Thôn Ea Tút, xã Pơng Drang, tỉnh Đắk Lắk.',
  },
  contact: {
    title: 'Liên Hệ & Địa Chỉ | Trường Tiểu học Lê Lợi Pơng Drang',
    desc: 'Địa chỉ Trường Tiểu học Lê Lợi: Thôn Ea Tút, xã Pơng Drang, tỉnh Đắk Lắk. Số điện thoại: 02623600344. Email: truongthleloipongdrang@gmail.com.',
  },
  search: {
    title: 'Tìm Kiếm Thông Tin | Trường Tiểu học Lê Lợi Pơng Drang',
    desc: 'Tìm kiếm nhanh tin tức, thông báo, hoạt động giáo dục, thư viện ảnh và kho tài liệu công khai của Trường Tiểu học Lê Lợi, xã Pơng Drang, tỉnh Đắk Lắk.',
  },
};

const DEFAULT_OG_IMAGE = DEFAULT_SCHOOL_OG_IMAGE;

function setMetaContent(selector: string, content: string) {
  const el = document.querySelector(selector);
  if (el) {
    el.setAttribute('content', content);
  }
}

export function updatePageSeo(section: NavSection) {
  const seoInfo = SECTION_SEO_TITLES[section] || SECTION_SEO_TITLES.home;
  const pageCanonical = resolveCanonicalBaseUrl();
  document.title = seoInfo.title;

  setMetaContent('meta[name="description"]', seoInfo.desc);
  setMetaContent('meta[property="og:type"]', 'website');
  setMetaContent('meta[property="og:site_name"]', SITE_NAME);
  setMetaContent('meta[property="og:title"]', seoInfo.title);
  setMetaContent('meta[property="og:description"]', seoInfo.desc);
  setMetaContent('meta[property="og:url"]', pageCanonical);
  setMetaContent('meta[property="og:image"]', DEFAULT_OG_IMAGE);
  setMetaContent('meta[property="og:image:secure_url"]', DEFAULT_OG_IMAGE);
  setMetaContent('meta[name="twitter:title"]', seoInfo.title);
  setMetaContent('meta[name="twitter:description"]', seoInfo.desc);
  setMetaContent('meta[name="twitter:url"]', pageCanonical);
  setMetaContent('meta[name="twitter:image"]', DEFAULT_OG_IMAGE);

  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute('href', pageCanonical);
  }
}

export function updateArticleSeo(
  article: {
    title: string;
    description: string;
    imageUrl?: string;
    url: string;
  } | null,
  fallbackSection: NavSection
) {
  if (!article) {
    updatePageSeo(fallbackSection);
    return;
  }

  const fullTitle = `${article.title} | ${SHORT_SITE_NAME}`;
  const cleanDesc = article.description || SECTION_SEO_TITLES[fallbackSection]?.desc || SECTION_SEO_TITLES.home.desc;
  const image = article.imageUrl && /^https:\/\//i.test(article.imageUrl)
    ? article.imageUrl
    : DEFAULT_OG_IMAGE;
  const canonicalArticleUrl = resolveCanonicalArticleUrl(article.url);

  document.title = fullTitle;
  setMetaContent('meta[name="description"]', cleanDesc);
  setMetaContent('meta[property="og:type"]', 'article');
  setMetaContent('meta[property="og:site_name"]', SITE_NAME);
  setMetaContent('meta[property="og:title"]', fullTitle);
  setMetaContent('meta[property="og:description"]', cleanDesc);
  setMetaContent('meta[property="og:url"]', canonicalArticleUrl);
  setMetaContent('meta[property="og:image"]', image);
  setMetaContent('meta[property="og:image:secure_url"]', image);
  setMetaContent('meta[name="twitter:title"]', fullTitle);
  setMetaContent('meta[name="twitter:description"]', cleanDesc);
  setMetaContent('meta[name="twitter:url"]', canonicalArticleUrl);
  setMetaContent('meta[name="twitter:image"]', image);

  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute('href', canonicalArticleUrl);
  }
}

