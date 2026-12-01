import type { ActivityItem } from './types';
import { extractPlainTextFromArticle } from './videoHelpers';
import {
  CANONICAL_ACTIVITY_CATEGORIES,
  CANONICAL_LABEL_BY_SLUG,
  VALID_ACTIVITY_SLUG_SET,
  SLUG_OR_LABEL_ALIASES,
  normalizeVietnameseFold,
  isValidActivityCategorySlug,
  tryNormalizeActivityCategorySlug,
  normalizeActivityCategorySlug,
  resolveCategorySlugFromLabel,
  getCanonicalActivityCategoryLabel,
  type CanonicalActivityCategorySlug,
  type CanonicalActivityCategoryDef,
} from './activityCategoryConstants';

export {
  CANONICAL_ACTIVITY_CATEGORIES,
  normalizeVietnameseFold,
  isValidActivityCategorySlug,
  tryNormalizeActivityCategorySlug,
  normalizeActivityCategorySlug,
  resolveCategorySlugFromLabel,
  getCanonicalActivityCategoryLabel,
};
export type { CanonicalActivityCategorySlug, CanonicalActivityCategoryDef };

const VALID_SLUG_SET = VALID_ACTIVITY_SLUG_SET;
void VALID_SLUG_SET;
void SLUG_OR_LABEL_ALIASES;
void CANONICAL_LABEL_BY_SLUG;

export interface ActivityCategoryMismatchInfo {
  hasMismatch: boolean;
  hasInvalidCategory: boolean;
  rawInvalidCategory?: string;
  normalizedCategory: CanonicalActivityCategorySlug;
  canonicalLabel: string;
  storedLabel: string;
  labelImpliedCategory: CanonicalActivityCategorySlug | null;
}

/**
 * Phát hiện tình trạng lệch giữa trường `category` và `categoryLabel` đang lưu trong dữ liệu,
 * cũng như phát hiện mã `category` không hợp lệ/không xác định (không ép âm thầm về STEM).
 */
export function detectCategoryLabelMismatch(
  act: Pick<ActivityItem, 'category' | 'categoryLabel' | 'rawCategoryLabel' | 'rawInvalidCategory'>
): ActivityCategoryMismatchInfo {
  const explicitInvalid =
    typeof act.rawInvalidCategory === 'string' && act.rawInvalidCategory.trim()
      ? act.rawInvalidCategory.trim()
      : undefined;
  const parsedSlug = explicitInvalid ? null : tryNormalizeActivityCategorySlug(act.category);
  const hasInvalidCategory = Boolean(explicitInvalid || !parsedSlug);
  const rawInvalidCategory =
    explicitInvalid || (!parsedSlug ? String(act.category ?? '').trim() || '(trống)' : undefined);
  const normalizedCategory = parsedSlug || 'day-hoc';
  const canonicalLabel = hasInvalidCategory
    ? `Danh mục không xác định (${rawInvalidCategory})`
    : CANONICAL_LABEL_BY_SLUG[normalizedCategory];
  const storedLabel = String(act.rawCategoryLabel || act.categoryLabel || '').trim();
  const labelImpliedCategory = resolveCategorySlugFromLabel(storedLabel);
  const hasMismatch = Boolean(
    !hasInvalidCategory && labelImpliedCategory && labelImpliedCategory !== normalizedCategory
  );

  return {
    hasMismatch,
    hasInvalidCategory,
    rawInvalidCategory,
    normalizedCategory,
    canonicalLabel,
    storedLabel,
    labelImpliedCategory,
  };
}

export type ActivityAuditSource = 'activityItems' | 'publicContent';

export type ActivityAuditStatus =
  | 'invalid_category'
  | 'mismatch_label'
  | 'suggest_change'
  | 'needs_review'
  | 'consistent';

export interface ActivityAuditInput {
  item: ActivityItem;
  source: ActivityAuditSource;
}

export interface ActivityCategoryAuditRow {
  id: string;
  title: string;
  source: ActivityAuditSource;
  date: string;
  authorEmail?: string;
  currentCategory: CanonicalActivityCategorySlug;
  currentCategoryLabel: string;
  storedCategoryLabel: string;
  hasLabelMismatch: boolean;
  hasInvalidCategory?: boolean;
  rawInvalidCategory?: string;
  status: ActivityAuditStatus;
  suggestedCategory: CanonicalActivityCategorySlug;
  suggestedCategoryLabel: string;
  candidateCategories: CanonicalActivityCategorySlug[];
  needsManualContentReview: boolean;
  reason: string;
  contentPreview: string;
  item: ActivityItem;
}

interface KeywordRule {
  phrase: string;
  weight: number;
  label: string;
}

const CATEGORY_SIGNAL_RULES: Record<CanonicalActivityCategorySlug, KeywordRule[]> = {
  'doi-tntp': [
    { phrase: 'cong trinh mang non', weight: 10, label: 'công trình Măng Non' },
    { phrase: '5 dieu bac ho day', weight: 10, label: '5 điều Bác Hồ dạy' },
    { phrase: 'nam dieu bac ho day', weight: 10, label: '5 điều Bác Hồ dạy' },
    { phrase: 'sinh hoat duoi co', weight: 9, label: 'sinh hoạt dưới cờ' },
    { phrase: 'lien doi', weight: 8, label: 'Liên đội' },
    { phrase: 'phong trao doi', weight: 9, label: 'phong trào Đội' },
    { phrase: 'doi tntp', weight: 9, label: 'Đội TNTP' },
    { phrase: 'doi thieu nien tien phong', weight: 9, label: 'Đội Thiếu niên Tiền phong' },
    { phrase: 'sao nhi dong', weight: 8, label: 'Sao Nhi đồng' },
    { phrase: 'nghin viec tot', weight: 8, label: 'Nghìn việc tốt' },
    { phrase: 'ke hoach nho', weight: 8, label: 'Kế hoạch nhỏ' },
    { phrase: 'nuoi heo dat', weight: 7, label: 'Nuôi heo đất' },
    { phrase: 'ket nap doi', weight: 9, label: 'kết nạp Đội' },
    { phrase: 'dai hoi lien doi', weight: 9, label: 'Đại hội Liên đội' },
    { phrase: 'tong phu trach doi', weight: 7, label: 'Tổng phụ trách Đội' },
    { phrase: 'chi doi', weight: 6, label: 'Chi đội' },
    { phrase: 'mang non', weight: 6, label: 'Măng Non' },
    { phrase: 'chao co', weight: 5, label: 'chào cờ' },
    { phrase: 'khan quang do', weight: 7, label: 'khăn quàng đỏ' },
  ],
  'van-nghe': [
    { phrase: 'hoi dien van nghe', weight: 10, label: 'hội diễn văn nghệ' },
    { phrase: 'van nghe', weight: 8, label: 'văn nghệ' },
    { phrase: 'mua hat', weight: 8, label: 'múa hát' },
    { phrase: 'giai dieu tuoi tho', weight: 9, label: 'Giai điệu tuổi thơ' },
    { phrase: 'tieng hat', weight: 7, label: 'tiếng hát' },
    { phrase: 'tiet muc', weight: 7, label: 'tiết mục biểu diễn' },
    { phrase: 'hop xuong', weight: 7, label: 'hợp xướng' },
    { phrase: 'bieu dien', weight: 5, label: 'biểu diễn' },
    { phrase: 'ca mua', weight: 7, label: 'ca múa' },
    { phrase: 'am nhac', weight: 5, label: 'âm nhạc' },
    { phrase: 'dong dien', weight: 6, label: 'đồng diễn' },
    { phrase: 'flashmob', weight: 6, label: 'flashmob' },
  ],
  'day-hoc': [
    { phrase: 'day hoc', weight: 8, label: 'dạy học' },
    { phrase: 'tich hop stem', weight: 10, label: 'tích hợp STEM' },
    { phrase: 'stem', weight: 8, label: 'STEM' },
    { phrase: 'do choi hoc tap', weight: 7, label: 'đồ chơi học tập' },
    { phrase: 'thi nghiem', weight: 7, label: 'thí nghiệm' },
    { phrase: 'thao giang', weight: 8, label: 'thao giảng' },
    { phrase: 'hoi giang', weight: 8, label: 'hội giảng' },
    { phrase: 'giao vien day gioi', weight: 8, label: 'giáo viên dạy giỏi' },
    { phrase: 'chuyen de chuyen mon', weight: 8, label: 'chuyên đề chuyên môn' },
    { phrase: 'mo hinh khoa hoc', weight: 8, label: 'mô hình khoa học' },
  ],
  'the-thao': [
    { phrase: 'hoi khoe phu dong', weight: 10, label: 'Hội khỏe Phù Đổng' },
    { phrase: 'giai bong da', weight: 9, label: 'giải bóng đá' },
    { phrase: 'bong da', weight: 8, label: 'bóng đá' },
    { phrase: 'the thao', weight: 9, label: 'thể thao' },
    { phrase: 'co vua', weight: 7, label: 'cờ vua' },
    { phrase: 'keo co', weight: 7, label: 'kéo co' },
    { phrase: 'dien kinh', weight: 7, label: 'điền kinh' },
    { phrase: 'cau long', weight: 7, label: 'cầu lông' },
    { phrase: 'boi loi', weight: 7, label: 'bơi lội' },
  ],
  'trai-nghiem': [
    { phrase: 'hoat dong trai nghiem', weight: 9, label: 'hoạt động trải nghiệm' },
    { phrase: 'tiet hoc thien nhien', weight: 8, label: 'tiết học thiên nhiên' },
    { phrase: 'vuon cay thuoc nam', weight: 8, label: 'vườn cây thuốc nam' },
    { phrase: 'trai nghiem', weight: 6, label: 'trải nghiệm' },
    { phrase: 'tham quan', weight: 6, label: 'tham quan' },
    { phrase: 'ky nang song', weight: 7, label: 'kỹ năng sống' },
    { phrase: 'da ngoai', weight: 7, label: 'dã ngoại' },
  ],
  'chuyen-doi-so': [
    { phrase: 'chuyen doi so', weight: 10, label: 'chuyển đổi số' },
    { phrase: 'tin hoc so hoa', weight: 9, label: 'tin học số hóa' },
    { phrase: 'lap trinh', weight: 8, label: 'lập trình' },
    { phrase: 'phong may tinh', weight: 8, label: 'phòng máy tính' },
    { phrase: 'hoc lieu so', weight: 8, label: 'học liệu số' },
    { phrase: 'ky nang so', weight: 8, label: 'kỹ năng số' },
    { phrase: 'scratch', weight: 7, label: 'Scratch' },
  ],
  'ngoai-khoa': [
    { phrase: 'ngoai khoa', weight: 8, label: 'ngoại khóa' },
    { phrase: 'clb cong chieng', weight: 9, label: 'CLB Cồng chiêng' },
    { phrase: 'cau lac bo', weight: 7, label: 'câu lạc bộ' },
    { phrase: 'giao luu van hoa', weight: 7, label: 'giao lưu văn hóa' },
    { phrase: 'ngay hoi doc sach', weight: 7, label: 'ngày hội đọc sách' },
  ],
};

function scoreCategorySignals(
  foldedTitle: string,
  foldedBody: string
): Record<CanonicalActivityCategorySlug, { score: number; matchedLabels: string[] }> {
  const result = {} as Record<
    CanonicalActivityCategorySlug,
    { score: number; matchedLabels: string[] }
  >;

  for (const cat of CANONICAL_ACTIVITY_CATEGORIES) {
    let score = 0;
    const matchedLabels: string[] = [];
    for (const rule of CATEGORY_SIGNAL_RULES[cat.id]) {
      const inTitle = foldedTitle.includes(rule.phrase);
      const inBody = foldedBody.includes(rule.phrase);
      if (inTitle || inBody) {
        score += inTitle ? rule.weight * 2 : rule.weight;
        if (!matchedLabels.includes(rule.label)) {
          matchedLabels.push(rule.label);
        }
      }
    }
    result[cat.id] = { score, matchedLabels };
  }

  return result;
}

function isTeachersDayPost(foldedFull: string): boolean {
  return (
    foldedFull.includes('20/11') ||
    foldedFull.includes('20 11') ||
    foldedFull.includes('nha giao viet nam') ||
    foldedFull.includes('ngay nha giao')
  );
}

/**
 * Rà soát chỉ đọc (READ-ONLY) toàn bộ bài đăng Hoạt động để phát hiện:
 * 1. Lệch giữa trường `category` và `categoryLabel` đang lưu.
 * 2. Bài đăng có nội dung nghi ngờ đặt nhầm danh mục (ví dụ: Công trình Măng Non, 5 điều Bác Hồ dạy đang ở Dạy học & STEM).
 * 3. Bài đăng chào mừng 20/11 cần kiểm tra nội dung để phân biệt Văn nghệ hay Phong trào Đội.
 *
 * Hàm này KHÔNG BAO GIỜ tự sửa dữ liệu Firestore hay dữ liệu đầu vào.
 */
export function auditActivityCategories(
  inputs: ActivityAuditInput[]
): ActivityCategoryAuditRow[] {
  const rows: ActivityCategoryAuditRow[] = [];

  for (const { item, source } of inputs) {
    if (!item || !item.id) continue;

    const mismatch = detectCategoryLabelMismatch(item);
    const currentCategory = mismatch.normalizedCategory;
    const currentCategoryLabel = mismatch.canonicalLabel;
    const storedCategoryLabel = mismatch.storedLabel || currentCategoryLabel;

    const plainBody = extractPlainTextFromArticle({
      content: item.content,
      blocks: item.blocks,
      videos: item.videos,
    });
    const fullContentPreview = [item.description, plainBody]
      .map((s) => String(s || '').trim())
      .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx)
      .join('\n\n');

    const foldedTitle = normalizeVietnameseFold(item.title);
    const foldedBody = normalizeVietnameseFold(fullContentPreview);
    const foldedFull = `${foldedTitle} ${foldedBody}`.trim();

    const scores = scoreCategorySignals(foldedTitle, foldedBody);
    const ranked = [...CANONICAL_ACTIVITY_CATEGORIES]
      .map((c) => ({
        slug: c.id,
        label: c.label,
        score: scores[c.id].score,
        matchedLabels: scores[c.id].matchedLabels,
      }))
      .sort((a, b) => b.score - a.score);

    const topSignal = ranked[0];
    const currentSignal = scores[currentCategory];

    const teachersDay = isTeachersDayPost(foldedFull);
    const vanNgheScore = scores['van-nghe'].score;
    const doiScore = scores['doi-tntp'].score;

    // 0. Trường hợp danh mục gốc không hợp lệ / không xác định (không tự ý coi là Dạy học & STEM)
    if (mismatch.hasInvalidCategory) {
      const suggestedSlug: CanonicalActivityCategorySlug =
        mismatch.labelImpliedCategory ||
        (topSignal && topSignal.score > 0 ? topSignal.slug : 'ngoai-khoa');
      const suggestedLabel = CANONICAL_LABEL_BY_SLUG[suggestedSlug];
      const candidates = Array.from(
        new Set<CanonicalActivityCategorySlug>([
          suggestedSlug,
          ...(topSignal && topSignal.score > 0 ? [topSignal.slug] : []),
          ...(teachersDay ? (['van-nghe', 'doi-tntp'] as CanonicalActivityCategorySlug[]) : []),
        ])
      );

      rows.push({
        id: item.id,
        title: item.title,
        source,
        date: item.date || '',
        authorEmail: item.authorEmail,
        currentCategory,
        currentCategoryLabel,
        storedCategoryLabel,
        hasLabelMismatch: true,
        hasInvalidCategory: true,
        rawInvalidCategory: mismatch.rawInvalidCategory,
        status: 'invalid_category',
        suggestedCategory: suggestedSlug,
        suggestedCategoryLabel: suggestedLabel,
        candidateCategories: candidates,
        needsManualContentReview: true,
        reason: `Danh mục đang lưu ("${mismatch.rawInvalidCategory || 'trống'}") không nằm trong 7 danh mục chuẩn. Hệ thống không tự ý ép về "Dạy học & STEM" — đề xuất chọn đúng danh mục "${suggestedLabel}" sau khi kiểm tra nội dung.`,
        contentPreview: fullContentPreview,
        item,
      });
      continue;
    }

    if (mismatch.hasMismatch && mismatch.labelImpliedCategory) {
      const implied = mismatch.labelImpliedCategory;
      const impliedLabel = CANONICAL_LABEL_BY_SLUG[implied];
      const reasons: string[] = [
        `Đang lệch dữ liệu: mã danh mục là "${currentCategory}" (${currentCategoryLabel}) nhưng nhãn đang lưu là "${storedCategoryLabel}" (${impliedLabel}).`,
      ];
      if (scores[implied].matchedLabels.length > 0) {
        reasons.push(
          `Nội dung có từ khóa phù hợp ${impliedLabel}: ${scores[implied].matchedLabels.slice(0, 3).join(', ')}.`
        );
      }
      const candidates: CanonicalActivityCategorySlug[] = teachersDay
        ? Array.from(new Set([implied, 'van-nghe', 'doi-tntp']))
        : [implied, currentCategory];

      rows.push({
        id: item.id,
        title: item.title,
        source,
        date: item.date || '',
        authorEmail: item.authorEmail,
        currentCategory,
        currentCategoryLabel,
        storedCategoryLabel,
        hasLabelMismatch: true,
        status: 'mismatch_label',
        suggestedCategory: implied,
        suggestedCategoryLabel: impliedLabel,
        candidateCategories: candidates,
        needsManualContentReview: teachersDay && vanNgheScore > 0 && doiScore > 0,
        reason: reasons.join(' '),
        contentPreview: fullContentPreview,
        item,
      });
      continue;
    }

    if (teachersDay) {
      // Nếu rõ ràng có dấu hiệu Văn nghệ vượt trội và không trộn mạnh với phong trào Đội
      if (vanNgheScore >= 12 && vanNgheScore >= doiScore + 6) {
        if (currentCategory !== 'van-nghe') {
          rows.push({
            id: item.id,
            title: item.title,
            source,
            date: item.date || '',
            authorEmail: item.authorEmail,
            currentCategory,
            currentCategoryLabel,
            storedCategoryLabel,
            hasLabelMismatch: false,
            status: 'suggest_change',
            suggestedCategory: 'van-nghe',
            suggestedCategoryLabel: CANONICAL_LABEL_BY_SLUG['van-nghe'],
            candidateCategories: ['van-nghe', 'doi-tntp'],
            needsManualContentReview: true,
            reason: `Bài chào mừng 20/11 có nội dung thiên về biểu diễn văn nghệ (${scores['van-nghe'].matchedLabels.slice(0, 3).join(', ')}). Đề xuất xem lại để chuyển sang "Văn nghệ" hoặc xác nhận "Phong trào Đội".`,
            contentPreview: fullContentPreview,
            item,
          });
          continue;
        }
      } else if (doiScore >= 12 && doiScore >= vanNgheScore + 6) {
        if (currentCategory !== 'doi-tntp') {
          rows.push({
            id: item.id,
            title: item.title,
            source,
            date: item.date || '',
            authorEmail: item.authorEmail,
            currentCategory,
            currentCategoryLabel,
            storedCategoryLabel,
            hasLabelMismatch: false,
            status: 'suggest_change',
            suggestedCategory: 'doi-tntp',
            suggestedCategoryLabel: CANONICAL_LABEL_BY_SLUG['doi-tntp'],
            candidateCategories: ['doi-tntp', 'van-nghe'],
            needsManualContentReview: true,
            reason: `Bài chào mừng 20/11 có nội dung thiên về hoạt động Liên đội (${scores['doi-tntp'].matchedLabels.slice(0, 3).join(', ')}). Đề xuất xem lại để chuyển sang "Phong trào Đội" hoặc giữ "Văn nghệ".`,
            contentPreview: fullContentPreview,
            item,
          });
          continue;
        }
      } else if (currentCategory !== 'van-nghe' && currentCategory !== 'doi-tntp') {
        rows.push({
          id: item.id,
          title: item.title,
          source,
          date: item.date || '',
          authorEmail: item.authorEmail,
          currentCategory,
          currentCategoryLabel,
          storedCategoryLabel,
          hasLabelMismatch: false,
          status: 'needs_review',
          suggestedCategory: vanNgheScore >= doiScore ? 'van-nghe' : 'doi-tntp',
          suggestedCategoryLabel:
            vanNgheScore >= doiScore
              ? CANONICAL_LABEL_BY_SLUG['van-nghe']
              : CANONICAL_LABEL_BY_SLUG['doi-tntp'],
          candidateCategories: ['van-nghe', 'doi-tntp'],
          needsManualContentReview: true,
          reason: `Bài chào mừng ngày Nhà giáo Việt Nam 20/11 hiện đang nằm ở "${currentCategoryLabel}". Cần đọc nội dung chi tiết trước khi chọn "Văn nghệ" hay "Phong trào Đội".`,
          contentPreview: fullContentPreview,
          item,
        });
        continue;
      } else if (vanNgheScore > 0 && doiScore > 0) {
        rows.push({
          id: item.id,
          title: item.title,
          source,
          date: item.date || '',
          authorEmail: item.authorEmail,
          currentCategory,
          currentCategoryLabel,
          storedCategoryLabel,
          hasLabelMismatch: false,
          status: 'needs_review',
          suggestedCategory: currentCategory,
          suggestedCategoryLabel: currentCategoryLabel,
          candidateCategories: ['van-nghe', 'doi-tntp'],
          needsManualContentReview: true,
          reason: `Bài 20/11 vừa có yếu tố Văn nghệ (${scores['van-nghe'].matchedLabels.slice(0, 2).join(', ')}) vừa có yếu tố Đội (${scores['doi-tntp'].matchedLabels.slice(0, 2).join(', ')}). Cần quản trị viên kiểm tra nội dung để chốt danh mục chính.`,
          contentPreview: fullContentPreview,
          item,
        });
        continue;
      }
    }

    // 2. Phát hiện nội dung có dấu hiệu mạnh thuộc danh mục khác
    if (
      topSignal &&
      topSignal.slug !== currentCategory &&
      topSignal.score >= 12 &&
      topSignal.score >= currentSignal.score + 8
    ) {
      rows.push({
        id: item.id,
        title: item.title,
        source,
        date: item.date || '',
        authorEmail: item.authorEmail,
        currentCategory,
        currentCategoryLabel,
        storedCategoryLabel,
        hasLabelMismatch: false,
        status: 'suggest_change',
        suggestedCategory: topSignal.slug,
        suggestedCategoryLabel: topSignal.label,
        candidateCategories: [topSignal.slug, currentCategory],
        needsManualContentReview: false,
        reason: `Nội dung chứa từ khóa đặc trưng của "${topSignal.label}" (${topSignal.matchedLabels.slice(0, 4).join(', ')}), trong khi bài đang đặt ở "${currentCategoryLabel}".`,
        contentPreview: fullContentPreview,
        item,
      });
      continue;
    }

    // 3. Bài đăng đã khớp danh mục & nhãn
    rows.push({
      id: item.id,
      title: item.title,
      source,
      date: item.date || '',
      authorEmail: item.authorEmail,
      currentCategory,
      currentCategoryLabel,
      storedCategoryLabel,
      hasLabelMismatch: false,
      status: 'consistent',
      suggestedCategory: currentCategory,
      suggestedCategoryLabel: currentCategoryLabel,
      candidateCategories: [currentCategory],
      needsManualContentReview: false,
      reason: 'Danh mục và nhãn hiển thị đã khớp nhau, phù hợp nội dung bài viết.',
      contentPreview: fullContentPreview,
      item,
    });
  }

  // Sắp xếp ưu tiên: danh mục không hợp lệ -> lệch nhãn -> đề xuất đổi -> cần đọc nội dung -> đã khớp
  const priority: Record<ActivityAuditStatus, number> = {
    invalid_category: 0,
    mismatch_label: 1,
    suggest_change: 2,
    needs_review: 3,
    consistent: 4,
  };
  return rows.sort((a, b) => priority[a.status] - priority[b.status]);
}
