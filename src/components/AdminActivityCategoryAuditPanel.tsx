import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileSearch,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { ActivityItem } from '../types';
import type { FirestoreActivityItem, UserRoleRecord } from '../rbacTypes';
import {
  auditActivityCategories,
  CANONICAL_ACTIVITY_CATEGORIES,
  getCanonicalActivityCategoryLabel,
  type ActivityAuditInput,
  type ActivityCategoryAuditRow,
  type CanonicalActivityCategorySlug,
} from '../activityCategoryHelpers';
import { saveEditorialActivityItem, type ActorResolutionOptions } from '../rbacStore';
import { getOnlineSession, isOnlineAuthenticated } from '../onlineStore';

interface AdminActivityCategoryAuditPanelProps {
  isAdmin: boolean;
  isPreviewMode: boolean;
  currentRoleRecord?: UserRoleRecord | null;
  publicActivities: ActivityItem[];
  granularActivities: FirestoreActivityItem[];
  onApplyConfirmedPublicUpdates: (
    updates: Array<{
      id: string;
      category: CanonicalActivityCategorySlug;
      categoryLabel: string;
    }>
  ) => void;
  onGranularContentMutated?: () => Promise<void>;
}

export const AdminActivityCategoryAuditPanel: React.FC<
  AdminActivityCategoryAuditPanelProps
> = ({
  isAdmin,
  isPreviewMode,
  currentRoleRecord = null,
  publicActivities,
  granularActivities,
  onApplyConfirmedPublicUpdates,
  onGranularContentMutated,
}) => {
  if (!isAdmin) return null;

  const [expanded, setExpanded] = useState(false);
  const [showOnlyFlagged, setShowOnlyFlagged] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [targetCategoryByKey, setTargetCategoryByKey] = useState<
    Record<string, CanonicalActivityCategorySlug>
  >({});
  const [expandedContentKey, setExpandedContentKey] = useState<string | null>(null);
  const [confirmStepOpen, setConfirmStepOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [resultMsg, setResultMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const auditRows = useMemo<ActivityCategoryAuditRow[]>(() => {
    const inputs: ActivityAuditInput[] = [];
    const granularIdSet = new Set<string>();

    for (const item of granularActivities || []) {
      if (!item?.id) continue;
      granularIdSet.add(item.id);
      inputs.push({ item, source: 'activityItems' });
    }

    for (const item of publicActivities || []) {
      if (!item?.id) continue;
      if (granularIdSet.has(item.id)) continue;
      inputs.push({ item, source: 'publicContent' });
    }

    return auditActivityCategories(inputs);
  }, [granularActivities, publicActivities]);

  const flaggedRows = useMemo(
    () => auditRows.filter((r) => r.status !== 'consistent'),
    [auditRows]
  );

  const mismatchCount = useMemo(
    () =>
      auditRows.filter(
        (r) => r.status === 'mismatch_label' || r.status === 'invalid_category'
      ).length,
    [auditRows]
  );
  const suggestCount = useMemo(
    () => auditRows.filter((r) => r.status === 'suggest_change').length,
    [auditRows]
  );
  const reviewCount = useMemo(
    () => auditRows.filter((r) => r.status === 'needs_review').length,
    [auditRows]
  );

  const visibleRows = showOnlyFlagged ? flaggedRows : auditRows;

  const rowKey = (row: ActivityCategoryAuditRow) => `${row.source}:${row.id}`;

  const getChosenCategory = (
    row: ActivityCategoryAuditRow
  ): CanonicalActivityCategorySlug => {
    return targetCategoryByKey[rowKey(row)] || row.suggestedCategory;
  };

  const selectedPendingChanges = useMemo(() => {
    return auditRows
      .filter((row) => selectedIds[rowKey(row)])
      .map((row) => {
        const nextCategory = getChosenCategory(row);
        return {
          row,
          nextCategory,
          nextCategoryLabel: getCanonicalActivityCategoryLabel(nextCategory),
        };
      })
      .filter(
        (entry) =>
          entry.nextCategory !== entry.row.currentCategory ||
          entry.row.hasLabelMismatch
      );
  }, [auditRows, selectedIds, targetCategoryByKey]);

  const toggleSelectRow = (row: ActivityCategoryAuditRow) => {
    const key = rowKey(row);
    setSelectedIds((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
    setConfirmStepOpen(false);
  };

  const handleDownloadAuditReport = () => {
    const reportPayload = {
      generatedAt: new Date().toISOString(),
      school: 'Trường Tiểu học Lê Lợi - Xã Pơng Drang',
      summary: {
        totalAudited: auditRows.length,
        labelMismatches: mismatchCount,
        suggestedReclassifications: suggestCount,
        needsContentReview: reviewCount,
        consistent: auditRows.length - flaggedRows.length,
      },
      items: auditRows.map((row) => ({
        id: row.id,
        title: row.title,
        source: row.source,
        date: row.date,
        authorEmail: row.authorEmail || null,
        currentCategory: row.currentCategory,
        currentCategoryLabel: row.currentCategoryLabel,
        storedCategoryLabel: row.storedCategoryLabel,
        hasLabelMismatch: row.hasLabelMismatch,
        status: row.status,
        suggestedCategory: getChosenCategory(row),
        suggestedCategoryLabel: getCanonicalActivityCategoryLabel(
          getChosenCategory(row)
        ),
        needsManualContentReview: row.needsManualContentReview,
        reason: row.reason,
      })),
    };

    const blob = new Blob([JSON.stringify(reportPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-ra-soat-danh-muc-hoat-dong-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmApplySelected = async () => {
    if (selectedPendingChanges.length === 0 || applying) return;
    setApplying(true);
    setResultMsg(null);

    try {
      const publicUpdates: Array<{
        id: string;
        category: CanonicalActivityCategorySlug;
        categoryLabel: string;
      }> = [];
      const granularEntries = selectedPendingChanges.filter(
        (entry) => entry.row.source === 'activityItems'
      );

      for (const entry of selectedPendingChanges) {
        if (entry.row.source === 'publicContent') {
          publicUpdates.push({
            id: entry.row.id,
            category: entry.nextCategory,
            categoryLabel: entry.nextCategoryLabel,
          });
        }
      }

      const actorOptions: ActorResolutionOptions = {
        preferAdminRestSession:
          !isPreviewMode && isOnlineAuthenticated() && Boolean(getOnlineSession()?.idToken),
        expectedUid: currentRoleRecord?.uid || undefined,
      };

      let updatedGranularCount = 0;
      const granularErrors: string[] = [];

      if (granularEntries.length > 0) {
        if (isPreviewMode) {
          granularErrors.push(
            'Đang ở chế độ Xem trước nên không ghi trực tiếp vào collection activityItems trên Firebase.'
          );
        } else {
          for (const entry of granularEntries) {
            const originalDoc = granularActivities.find(
              (item) => item.id === entry.row.id
            );
            if (!originalDoc) continue;
            try {
              await saveEditorialActivityItem(
                {
                  title: originalDoc.title,
                  category: entry.nextCategory,
                  categoryLabel: entry.nextCategoryLabel,
                  date: originalDoc.date,
                  description: originalDoc.description,
                  content: originalDoc.content,
                  blocks: originalDoc.blocks,
                  videos: originalDoc.videos,
                  imageUrl: originalDoc.imageUrl,
                  images: originalDoc.images,
                  videoUrl: originalDoc.videoUrl,
                  highlight: originalDoc.highlight,
                  order: originalDoc.order,
                  status: originalDoc.status,
                },
                originalDoc,
                actorOptions
              );
              updatedGranularCount += 1;
            } catch (err: any) {
              granularErrors.push(
                `"${originalDoc.title}" (${originalDoc.id}): ${err?.message || err}`
              );
            }
          }
          if (updatedGranularCount > 0 && onGranularContentMutated) {
            await onGranularContentMutated();
          }
        }
      }

      if (publicUpdates.length > 0) {
        onApplyConfirmedPublicUpdates(publicUpdates);
      }

      setSelectedIds({});
      setConfirmStepOpen(false);

      const parts: string[] = [];
      if (updatedGranularCount > 0) {
        parts.push(
          `Đã cập nhật trực tiếp ${updatedGranularCount} bài trong Firestore (activityItems), giữ nguyên ID, tác giả gốc và createdAt.`
        );
      }
      if (publicUpdates.length > 0) {
        parts.push(
          `Đã cập nhật danh mục cho ${publicUpdates.length} bài trong bản nháp công khai (siteData/publicContent) — bấm "Lưu lên Firebase" để xuất bản.`
        );
      }

      if (granularErrors.length > 0) {
        setResultMsg({
          type: 'error',
          text: `${parts.join(' ')} Một số bài chưa lưu được: ${granularErrors.join(' | ')}`,
        });
      } else {
        setResultMsg({
          type: 'success',
          text:
            parts.join(' ') ||
            'Không có thay đổi nào cần cập nhật cho các bài đã chọn.',
        });
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
      {/* Collapsible Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-slate-50 to-emerald-50/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
            <FileSearch className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
                Rà soát &amp; Chuẩn hóa Danh mục Hoạt động
              </h4>
              {flaggedRows.length > 0 ? (
                <span className="text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full">
                  {flaggedRows.length} bài cần xem xét
                </span>
              ) : (
                <span className="text-[10px] font-extrabold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                  Tất cả {auditRows.length} bài đã khớp
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Chế độ chỉ đọc kiểm tra lệch <code className="bg-slate-100 px-1 rounded">category</code> /{' '}
              <code className="bg-slate-100 px-1 rounded">categoryLabel</code> và nội dung. Tuyệt đối không tự đổi dữ liệu Firebase khi Quản trị viên chưa xác nhận.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadAuditReport}
            className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[11px] font-bold px-2.5 py-1.5 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>Xuất báo cáo JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <span>{expanded ? 'Thu gọn' : 'Mở báo cáo đối soát'}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-4">
          {/* Summary Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Tổng bài rà soát</div>
              <div className="text-base font-black text-slate-900">{auditRows.length}</div>
            </div>
            <div className="bg-red-50/70 border border-red-200 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-red-700 uppercase">Lệch nhãn / mã</div>
              <div className="text-base font-black text-red-800">{mismatchCount}</div>
            </div>
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-amber-800 uppercase">Đề xuất đổi mục</div>
              <div className="text-base font-black text-amber-900">{suggestCount}</div>
            </div>
            <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-2.5">
              <div className="text-[10px] font-bold text-sky-800 uppercase">Cần đọc nội dung</div>
              <div className="text-base font-black text-sky-900">{reviewCount}</div>
            </div>
          </div>

          {resultMsg && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-start justify-between gap-2 border ${
                resultMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-red-50 text-red-900 border-red-200'
              }`}
            >
              <span className="flex items-start gap-1.5">
                {resultMsg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                )}
                <span>{resultMsg.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setResultMsg(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Filter & Selection Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setShowOnlyFlagged(true)}
                className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                  showOnlyFlagged
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Chỉ bài cần rà soát ({flaggedRows.length})
              </button>
              <button
                type="button"
                onClick={() => setShowOnlyFlagged(false)}
                className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                  !showOnlyFlagged
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Tất cả bài hoạt động ({auditRows.length})
              </button>
            </div>

            {selectedPendingChanges.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmStepOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-black text-white text-xs font-bold px-3.5 py-1.5 rounded-lg cursor-pointer shadow-xs"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  Xem xác nhận cập nhật ({selectedPendingChanges.length} bài đã chọn)
                </span>
              </button>
            )}
          </div>

          {/* Explicit Confirmation Box */}
          {confirmStepOpen && selectedPendingChanges.length > 0 && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h5 className="text-xs font-black text-amber-950 uppercase tracking-wide flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-amber-700" />
                    <span>Xác nhận cập nhật danh mục cho đúng {selectedPendingChanges.length} bài viết sau</span>
                  </h5>
                  <p className="text-[11px] text-amber-900 mt-0.5">
                    Chỉ cập nhật trường <code className="bg-amber-100 px-1 rounded">category</code> và{' '}
                    <code className="bg-amber-100 px-1 rounded">categoryLabel</code> chuẩn. Giữ nguyên ID, tác giả gốc, thời điểm tạo, ảnh/video; không xóa và không tạo bản sao.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmStepOpen(false)}
                  className="text-amber-700 hover:text-amber-950 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {selectedPendingChanges.map(({ row, nextCategory, nextCategoryLabel }) => (
                  <div
                    key={`confirm-${rowKey(row)}`}
                    className="bg-white border border-amber-200 rounded-xl px-3 py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{row.title}</div>
                      <div className="text-[10px] text-slate-500">
                        ID: <code className="bg-slate-100 px-1 rounded">{row.id}</code> • Nguồn:{' '}
                        <strong>
                          {row.source === 'activityItems'
                            ? 'Firestore activityItems'
                            : 'siteData/publicContent'}
                        </strong>
                      </div>
                    </div>
                    <div className="text-[11px] font-bold shrink-0 flex items-center gap-1.5">
                      <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                        {row.currentCategoryLabel}
                      </span>
                      <span className="text-amber-700">→</span>
                      <span className="bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded">
                        {nextCategoryLabel} ({nextCategory})
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setConfirmStepOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleConfirmApplySelected()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-extrabold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {applying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {applying
                      ? 'Đang cập nhật...'
                      : `Xác nhận cập nhật ${selectedPendingChanges.length} bài`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Audit Rows */}
          {visibleRows.length === 0 ? (
            <div className="text-center py-8 bg-emerald-50/50 border border-dashed border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
              <Sparkles className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="font-bold">
                Không phát hiện bài hoạt động nào bị lệch nhãn hoặc nghi ngờ sai danh mục.
              </p>
              <p className="text-emerald-700">
                Bạn có thể bấm &ldquo;Tất cả bài hoạt động&rdquo; để xem toàn bộ danh sách đối soát.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleRows.map((row) => {
                const key = rowKey(row);
                const chosenCat = getChosenCategory(row);
                const isSelected = Boolean(selectedIds[key]);
                const isPreviewOpen = expandedContentKey === key;

                return (
                  <div
                    key={key}
                    className={`border rounded-xl p-3 space-y-2 transition-colors ${
                      row.status === 'invalid_category' || row.status === 'mismatch_label'
                        ? 'bg-red-50/40 border-red-200'
                        : row.status === 'suggest_change'
                        ? 'bg-amber-50/40 border-amber-200'
                        : row.status === 'needs_review'
                        ? 'bg-sky-50/40 border-sky-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(row)}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-700 cursor-pointer shrink-0"
                          aria-label={`Chọn bài ${row.title}`}
                        />
                        <div className="min-w-0 space-y-1 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            {row.status === 'invalid_category' && (
                              <span className="bg-red-600 text-white font-extrabold px-2 py-0.5 rounded-full">
                                Danh mục không hợp lệ ({row.rawInvalidCategory || 'trống'})
                              </span>
                            )}
                            {row.status === 'mismatch_label' && (
                              <span className="bg-red-100 text-red-800 font-extrabold px-2 py-0.5 rounded-full">
                                Lệch category / categoryLabel
                              </span>
                            )}
                            {row.status === 'suggest_change' && (
                              <span className="bg-amber-100 text-amber-900 font-extrabold px-2 py-0.5 rounded-full">
                                Đề xuất phân loại lại
                              </span>
                            )}
                            {row.status === 'needs_review' && (
                              <span className="bg-sky-100 text-sky-900 font-extrabold px-2 py-0.5 rounded-full">
                                Cần đọc nội dung trước khi chốt
                              </span>
                            )}
                            {row.status === 'consistent' && (
                              <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                                Đã khớp
                              </span>
                            )}
                            <span className="bg-slate-100 text-slate-700 font-semibold px-2 py-0.5 rounded">
                              ID: {row.id}
                            </span>
                            <span className="bg-slate-100 text-slate-600 font-medium px-2 py-0.5 rounded">
                              {row.source === 'activityItems'
                                ? 'Firestore activityItems'
                                : 'siteData/publicContent'}
                            </span>
                            {row.authorEmail && (
                              <span className="text-slate-500">
                                Tác giả: <strong>{row.authorEmail}</strong>
                              </span>
                            )}
                          </div>

                          <div className="font-bold text-xs sm:text-sm text-slate-900">
                            {row.title}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
                            <span>
                              Hiện tại:{' '}
                              <strong className="text-slate-900">
                                {row.currentCategoryLabel}
                              </strong>{' '}
                              <code className="text-[10px] bg-slate-100 px-1 rounded">
                                {row.currentCategory}
                              </code>
                            </span>
                            {row.hasLabelMismatch && (
                              <span className="text-red-700 font-bold">
                                (Nhãn lưu cũ: &ldquo;{row.storedCategoryLabel}&rdquo;)
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            <strong>Lý do:</strong> {row.reason}
                          </p>
                        </div>
                      </div>

                      {/* Target category selector & content viewer */}
                      <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0 pl-6 lg:pl-0">
                        <div className="flex items-center gap-1.5">
                          <label className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                            Danh mục đề xuất:
                          </label>
                          <select
                            value={chosenCat}
                            onChange={(e) => {
                              const nextSlug = e.target
                                .value as CanonicalActivityCategorySlug;
                              setTargetCategoryByKey((prev) => ({
                                ...prev,
                                [key]: nextSlug,
                              }));
                              setSelectedIds((prev) => ({
                                ...prev,
                                [key]:
                                  nextSlug !== row.currentCategory ||
                                  row.hasLabelMismatch,
                              }));
                              setConfirmStepOpen(false);
                            }}
                            className="border border-slate-300 bg-white rounded-lg px-2.5 py-1.5 text-xs font-bold text-emerald-900"
                          >
                            {CANONICAL_ACTIVITY_CATEGORIES.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedContentKey((prev) =>
                              prev === key ? null : key
                            )
                          }
                          className="inline-flex items-center justify-center gap-1 text-[11px] font-bold text-slate-700 hover:text-emerald-800 bg-white border border-slate-200 hover:border-emerald-400 px-2.5 py-1 rounded-lg cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>
                            {isPreviewOpen ? 'Ẩn nội dung bài' : 'Xem nội dung bài'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {isPreviewOpen && (
                      <div className="ml-6 p-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-700 whitespace-pre-line max-h-56 overflow-y-auto space-y-1">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                          Nội dung bài viết để Quản trị viên đối chiếu trước khi xác nhận
                        </div>
                        <p className="leading-relaxed">
                          {row.contentPreview || '(Bài viết chưa có mô tả hoặc nội dung chi tiết.)'}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
