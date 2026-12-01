export type CanonicalActivityCategorySlug =
  | 'day-hoc'
  | 'ngoai-khoa'
  | 'doi-tntp'
  | 'van-nghe'
  | 'the-thao'
  | 'trai-nghiem'
  | 'chuyen-doi-so';

export interface CanonicalActivityCategoryDef {
  id: CanonicalActivityCategorySlug;
  label: string;
}

/**
 * Nguồn chuẩn duy nhất (Single Source of Truth) cho 7 danh mục Hoạt động của trường.
 * Tách thành module độc lập không phụ thuộc ngược vào mediaHelpers/videoHelpers để tránh lỗi vòng lặp import ESM.
 */
export const CANONICAL_ACTIVITY_CATEGORIES: readonly CanonicalActivityCategoryDef[] = [
  { id: 'day-hoc', label: 'Dạy học & STEM' },
  { id: 'ngoai-khoa', label: 'Ngoại khóa' },
  { id: 'doi-tntp', label: 'Phong trào Đội' },
  { id: 'van-nghe', label: 'Văn nghệ' },
  { id: 'the-thao', label: 'Thể thao' },
  { id: 'trai-nghiem', label: 'Trải nghiệm' },
  { id: 'chuyen-doi-so', label: 'Chuyển đổi số' },
] as const;

export const VALID_ACTIVITY_SLUG_SET = new Set<string>(
  CANONICAL_ACTIVITY_CATEGORIES.map((c) => c.id)
);

export const CANONICAL_LABEL_BY_SLUG: Record<CanonicalActivityCategorySlug, string> = {
  'day-hoc': 'Dạy học & STEM',
  'ngoai-khoa': 'Ngoại khóa',
  'doi-tntp': 'Phong trào Đội',
  'van-nghe': 'Văn nghệ',
  'the-thao': 'Thể thao',
  'trai-nghiem': 'Trải nghiệm',
  'chuyen-doi-so': 'Chuyển đổi số',
};

export function normalizeVietnameseFold(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();
}

export const SLUG_OR_LABEL_ALIASES: Record<string, CanonicalActivityCategorySlug> = {
  'day-hoc': 'day-hoc',
  'day hoc': 'day-hoc',
  'day hoc stem': 'day-hoc',
  'day hoc va stem': 'day-hoc',
  'hoat dong day hoc': 'day-hoc',
  'stem': 'day-hoc',
  'ngoai-khoa': 'ngoai-khoa',
  'ngoai khoa': 'ngoai-khoa',
  'hoat dong ngoai khoa': 'ngoai-khoa',
  'doi-tntp': 'doi-tntp',
  'doi tntp': 'doi-tntp',
  'phong-trao-doi': 'doi-tntp',
  'phong trao doi': 'doi-tntp',
  'doi thieu nien tien phong': 'doi-tntp',
  'lien doi': 'doi-tntp',
  'cong tac doi': 'doi-tntp',
  'van-nghe': 'van-nghe',
  'van nghe': 'van-nghe',
  'hoat dong van nghe': 'van-nghe',
  'the-thao': 'the-thao',
  'the thao': 'the-thao',
  'hoat dong the thao': 'the-thao',
  'trai-nghiem': 'trai-nghiem',
  'trai nghiem': 'trai-nghiem',
  'hoat dong trai nghiem': 'trai-nghiem',
  'chuyen-doi-so': 'chuyen-doi-so',
  'chuyen doi so': 'chuyen-doi-so',
  'cong nghe thong tin': 'chuyen-doi-so',
};

export function isValidActivityCategorySlug(
  value: string | undefined | null
): value is CanonicalActivityCategorySlug {
  return typeof value === 'string' && VALID_ACTIVITY_SLUG_SET.has(value.trim());
}

/**
 * Thử chuẩn hóa mã danh mục về đúng 1 trong 7 slug hợp lệ.
 * Trả về `null` nếu giá trị trống hoặc không xác định — KHÔNG ép âm thầm về 'day-hoc'.
 */
export function tryNormalizeActivityCategorySlug(
  rawCategory: string | undefined | null
): CanonicalActivityCategorySlug | null {
  if (typeof rawCategory !== 'string') return null;
  const trimmed = rawCategory.trim();
  if (!trimmed) return null;
  if (VALID_ACTIVITY_SLUG_SET.has(trimmed)) {
    return trimmed as CanonicalActivityCategorySlug;
  }
  const lower = trimmed.toLowerCase();
  if (VALID_ACTIVITY_SLUG_SET.has(lower)) {
    return lower as CanonicalActivityCategorySlug;
  }
  const folded = normalizeVietnameseFold(trimmed);
  if (folded && SLUG_OR_LABEL_ALIASES[folded]) {
    return SLUG_OR_LABEL_ALIASES[folded];
  }
  return null;
}

/**
 * Chuẩn hóa mã danh mục hoạt động về đúng 1 trong 7 slug hợp lệ.
 * Chỉ dùng fallback khi cần giá trị mặc định cho form chọn mới.
 */
export function normalizeActivityCategorySlug(
  rawCategory: string | undefined | null,
  fallback: CanonicalActivityCategorySlug = 'day-hoc'
): CanonicalActivityCategorySlug {
  return tryNormalizeActivityCategorySlug(rawCategory) ?? fallback;
}

/**
 * Suy ra slug danh mục mà một chuỗi nhãn (categoryLabel) đang biểu thị, hoặc null nếu không khớp.
 */
export function resolveCategorySlugFromLabel(
  rawLabel: string | undefined | null
): CanonicalActivityCategorySlug | null {
  if (typeof rawLabel !== 'string' || !rawLabel.trim()) return null;
  const trimmed = rawLabel.trim();
  if (VALID_ACTIVITY_SLUG_SET.has(trimmed)) return trimmed as CanonicalActivityCategorySlug;
  const folded = normalizeVietnameseFold(trimmed);
  if (!folded) return null;
  if (SLUG_OR_LABEL_ALIASES[folded]) {
    return SLUG_OR_LABEL_ALIASES[folded];
  }
  if (folded.includes('phong trao doi') || folded.includes('doi tntp') || folded.includes('lien doi')) {
    return 'doi-tntp';
  }
  if (folded.includes('van nghe')) return 'van-nghe';
  if (folded.includes('the thao')) return 'the-thao';
  if (folded.includes('trai nghiem')) return 'trai-nghiem';
  if (folded.includes('ngoai khoa')) return 'ngoai-khoa';
  if (folded.includes('chuyen doi so')) return 'chuyen-doi-so';
  if (folded.includes('day hoc') || folded.includes('stem')) return 'day-hoc';
  return null;
}

/**
 * Trả về nhãn chuẩn tiếng Việt duy nhất từ slug danh mục hoạt động.
 * Đảm bảo nhãn trên thẻ, modal chi tiết, kết quả tìm kiếm và nút lọc luôn khớp 100%.
 */
export function getCanonicalActivityCategoryLabel(
  rawCategory: string | undefined | null
): string {
  const slug = normalizeActivityCategorySlug(rawCategory);
  return CANONICAL_LABEL_BY_SLUG[slug];
}
