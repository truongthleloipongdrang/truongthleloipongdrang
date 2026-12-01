import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  BookOpen,
  Music,
  Flag,
  Compass,
  Monitor,
  Calendar,
  Edit,
  Trophy,
  X,
  ChevronRight,
  Maximize2,
  MapPin,
  School,
  Images,
  Video,
  Settings2,
  Search,
  Share2,
} from 'lucide-react';
import { ActivityItem, EditableCardPayload } from '../types';
import {
  getCanonicalActivityCategoryLabel,
  normalizeActivityCategorySlug,
  tryNormalizeActivityCategorySlug,
} from '../activityCategoryHelpers';
import { matchesVietnameseSearch } from '../searchUtils';
import {
  containsMultimediaMarker,
  extractPlainTextFromArticle,
  getAllVideosFromArticle,
  sanitizeDisplayText,
} from '../videoHelpers';
import { buildActivitySharePayload, ShareableArticlePayload } from '../shareHelpers';
import { RichArticleRenderer } from './RichArticleRenderer';

interface ActivitiesSectionProps {
  activities: ActivityItem[];
  isAdmin: boolean;
  onEditCard: (payload: EditableCardPayload) => void;
  onToggleHighlightActivity?: (actId: string) => void;
  onOpenActivitiesManager?: () => void;
  initialSelectedActivityId?: string | null;
  onClearInitialActivity?: () => void;
  onShareArticle?: (payload: ShareableArticlePayload) => void;
  onActiveArticleChange?: (payload: ShareableArticlePayload | null) => void;
}

export const ActivitiesSection: React.FC<ActivitiesSectionProps> = ({
  activities,
  isAdmin,
  onEditCard,
  onToggleHighlightActivity,
  onOpenActivitiesManager,
  initialSelectedActivityId = null,
  onClearInitialActivity,
  onShareArticle,
  onActiveArticleChange,
}) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedActivity, setSelectedActivity] = useState<ActivityItem | null>(null);
  const [activeModalImage, setActiveModalImage] = useState<string>('');

  useEffect(() => {
    if (!initialSelectedActivityId) return;
    const target = activities.find((a) => a.id === initialSelectedActivityId);
    if (target) {
      setSelectedActivity(target);
      setActiveModalImage(target.imageUrl);
      onClearInitialActivity?.();
    }
  }, [initialSelectedActivityId, activities, onClearInitialActivity]);

  // Giữ modal chi tiết đồng bộ ngay khi Quản trị viên chỉnh sửa hoặc đổi trạng thái nổi bật
  useEffect(() => {
    setSelectedActivity((prev) => {
      if (!prev) return null;
      const refreshed = activities.find((a) => a.id === prev.id);
      if (!refreshed) return null;
      return JSON.stringify(refreshed) === JSON.stringify(prev) ? prev : refreshed;
    });
  }, [activities]);

  // Close modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedActivity(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const openActivityDetail = (act: ActivityItem) => {
    setSelectedActivity(act);
    setActiveModalImage(act.imageUrl);
    const sharePayload = buildActivitySharePayload(act);
    if (sharePayload) {
      onActiveArticleChange?.(sharePayload);
    }
  };

  const closeActivityDetail = () => {
    setSelectedActivity(null);
    onActiveArticleChange?.(null);
  };

  const categories = [
    { id: 'all', label: 'Tất Cả' },
    { id: 'day-hoc', label: 'Dạy học & STEM', icon: BookOpen },
    { id: 'ngoai-khoa', label: 'Ngoại khóa', icon: Compass },
    { id: 'doi-tntp', label: 'Phong trào Đội', icon: Flag },
    { id: 'van-nghe', label: 'Văn nghệ', icon: Music },
    { id: 'the-thao', label: 'Thể thao', icon: Trophy },
    { id: 'trai-nghiem', label: 'Trải nghiệm', icon: Sparkles },
    { id: 'chuyen-doi-so', label: 'Chuyển đổi số', icon: Monitor },
  ];

  const filtered = activities.filter((a) => {
    const validSlug = a.rawInvalidCategory ? null : tryNormalizeActivityCategorySlug(a.category);
    const canonicalLabel = validSlug
      ? getCanonicalActivityCategoryLabel(validSlug)
      : a.categoryLabel || `Danh mục không xác định (${a.rawInvalidCategory || a.category || 'trống'})`;
    // Không bao giờ gộp âm thầm danh mục không hợp lệ vào bộ lọc "Dạy học & STEM"
    const matchesCat =
      filterCategory === 'all' || (validSlug !== null && validSlug === filterCategory);
    const searchableBody = extractPlainTextFromArticle({
      content: a.content,
      blocks: a.blocks,
      videos: a.videos,
    });
    const matchesQuery = matchesVietnameseSearch(searchTerm, [
      a.title,
      a.description,
      searchableBody,
      canonicalLabel,
      validSlug || String(a.category || ''),
      a.date,
    ]);
    return matchesCat && matchesQuery;
  });

  const selectedGalleryImages = selectedActivity
    ? Array.from(
        new Set([
          selectedActivity.imageUrl,
          ...(Array.isArray(selectedActivity.images) ? selectedActivity.images : []),
        ].filter(Boolean))
      )
    : [];

  const selectedVideos = selectedActivity
    ? getAllVideosFromArticle({
        content: selectedActivity.content,
        blocks: selectedActivity.blocks,
        videos: selectedActivity.videos,
        legacyVideoUrl: selectedActivity.videoUrl,
      })
    : [];

  return (
    <div className="space-y-10 py-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
      {/* 1. Header */}
      <div className="text-center max-w-3xl mx-auto space-y-3">
        <span className="text-xs uppercase font-extrabold tracking-widest text-emerald-700 bg-emerald-100/80 px-3 py-1 rounded-full">
          PHONG TRÀO THI ĐUA
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900">
          Hoạt Động Giáo Dục & Trải Nghiệm Học Đường
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          Đổi mới phương pháp dạy học, phát triển kỹ năng toàn diện, lan tỏa văn
          hóa bản sắc Tây Nguyên và tiên phong chuyển đổi số học đường.
        </p>

        {isAdmin && onOpenActivitiesManager && (
          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenActivitiesManager}
              className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-xs cursor-pointer transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Quản Lý Hoạt Động (Thêm / Sửa / Xóa)</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Search & Category Filter Tabs */}
      <div className="space-y-4">
        <div className="max-w-md mx-auto relative">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm hoạt động văn nghệ, STEM, ngoại khóa, thể thao..."
            className="w-full bg-white border border-slate-300 focus:border-emerald-600 rounded-full pl-10 pr-9 py-2.5 text-xs text-slate-900 shadow-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Xóa từ khóa tìm hoạt động"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Lọc danh mục hoạt động"
          className="flex items-center justify-start md:justify-center md:flex-wrap gap-2 overflow-x-auto pb-1.5 -mx-1 px-1 sm:mx-0 sm:px-0 text-xs font-bold"
        >
          {categories.map((cat) => {
            const Icon = cat.icon;
            const isActive = filterCategory === cat.id;
            const count =
              cat.id === 'all'
                ? activities.length
                : activities.filter(
                    (a) => normalizeActivityCategorySlug(a.category) === cat.id
                  ).length;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setFilterCategory(cat.id)}
                className={`inline-flex items-center space-x-1.5 px-3.5 sm:px-4 py-2 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                <span>{cat.label}</span>
                <span
                  className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Activities Grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 bg-white border border-slate-200 rounded-3xl text-slate-600 text-sm space-y-3 px-6">
          <p className="font-medium">
            {searchTerm.trim()
              ? `Không tìm thấy hoạt động nào phù hợp với từ khóa "${searchTerm.trim()}".`
              : 'Chưa có hoạt động nào trong danh mục này.'}
          </p>
          {(searchTerm.trim() || filterCategory !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setFilterCategory('all');
              }}
              className="inline-flex items-center bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs px-4 py-2 rounded-xl cursor-pointer transition-colors"
            >
              Xem tất cả hoạt động
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((act) => {
            const extraPhotosCount = Array.isArray(act.images) ? act.images.length : 0;
            const actVideos = getAllVideosFromArticle({
              content: act.content,
              blocks: act.blocks,
              videos: act.videos,
              legacyVideoUrl: act.videoUrl,
            });
            const videoCount = actVideos.length;
            const hasVideo = videoCount > 0;

            return (
              <div
                key={act.id}
                onClick={() => openActivityDetail(act)}
                className={`relative group bg-white border rounded-3xl overflow-hidden shadow-xs hover:shadow-xl hover:-translate-y-0.5 transition-all flex flex-col justify-between cursor-pointer ${
                  act.highlight
                    ? 'border-amber-400 ring-2 ring-amber-300/50'
                    : 'border-slate-200 hover:border-emerald-500'
                }`}
              >
                {isAdmin && (
                  <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleHighlightActivity?.(act.id);
                      }}
                      className={`font-black px-2.5 py-0.5 rounded-full text-[10px] shadow flex items-center space-x-1 transition-all cursor-pointer ${
                        act.highlight
                          ? 'bg-amber-400 text-slate-950 ring-1 ring-amber-200'
                          : 'bg-white/95 text-slate-800 hover:bg-emerald-50'
                      }`}
                      title={
                        act.highlight
                          ? 'Hủy nổi bật hoạt động trên Trang Chủ'
                          : 'Làm nổi bật hoạt động trên Trang Chủ'
                      }
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{act.highlight ? 'Đang nổi bật' : 'Nổi bật'}</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const normalizedCat = normalizeActivityCategorySlug(act.category);
                        onEditCard({
                          sectionKey: 'activities',
                          itemId: act.id,
                          title: act.title,
                          subtitle: getCanonicalActivityCategoryLabel(normalizedCat),
                          content: sanitizeDisplayText(act.description),
                          imageUrl: act.imageUrl,
                          category: normalizedCat,
                          highlight: act.highlight,
                          extraField1Label: 'Lịch hoạt động',
                          extraField1Value: act.date,
                        });
                      }}
                      className="bg-slate-900 hover:bg-black text-white font-bold px-2.5 py-0.5 rounded-full text-[10px] shadow flex items-center space-x-1 cursor-pointer"
                    >
                      <Edit className="w-3 h-3" />
                      <span>Sửa</span>
                    </button>
                  </div>
                )}

                <div>
                  <div className="h-52 overflow-hidden relative">
                    <img
                      src={act.imageUrl}
                      alt={act.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    {/* Overlay hover badge */}
                    <div className="absolute inset-0 bg-slate-950/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                      <span className="bg-slate-900/85 text-white text-[11px] font-bold px-3 py-1.5 rounded-full backdrop-blur-xs flex items-center gap-1.5 shadow-md">
                        <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Phóng to xem đầy đủ</span>
                      </span>
                    </div>

                    {act.highlight && (
                      <span className="absolute top-3 left-3 bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-black text-[10px] px-2.5 py-0.5 rounded-full shadow-md flex items-center gap-1 z-10">
                        <Sparkles className="w-3 h-3" />
                        <span>TIÊU ĐIỂM TRANG CHỦ</span>
                      </span>
                    )}
                    <span className="absolute bottom-2.5 left-2.5 bg-emerald-900/90 text-white text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md backdrop-blur-xs">
                      {getCanonicalActivityCategoryLabel(act.category)}
                    </span>

                    {(extraPhotosCount > 0 || hasVideo) && (
                      <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1">
                        {extraPhotosCount > 0 && (
                          <span className="bg-slate-900/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 backdrop-blur-xs">
                            <Images className="w-3 h-3 text-emerald-300" />
                            <span>+{extraPhotosCount}</span>
                          </span>
                        )}
                        {hasVideo && (
                          <span className="bg-red-600/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 backdrop-blur-xs">
                            <Video className="w-3 h-3" />
                            <span>{videoCount > 1 ? `${videoCount} Video` : 'Video'}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-6 space-y-3">
                    <div className="flex items-center text-xs text-slate-400">
                      <Calendar className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                      <span>{act.date}</span>
                    </div>
                    <h3 className="font-bold text-lg text-slate-900 group-hover:text-emerald-700 transition-colors leading-snug">
                      {act.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {sanitizeDisplayText(act.description)}
                    </p>
                  </div>
                </div>

                <div className="p-6 pt-0">
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className="text-slate-500 flex items-center gap-1 min-w-0 truncate">
                      <School className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">Trường TH Lê Lợi</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {onShareArticle && buildActivitySharePayload(act) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const payload = buildActivitySharePayload(act);
                            if (payload) onShareArticle(payload);
                          }}
                          title="Chia sẻ hoạt động này"
                          aria-label={`Chia sẻ ${act.title}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 transition-colors cursor-pointer"
                        >
                          <Share2 className="w-3 h-3" />
                          <span>Chia sẻ</span>
                        </button>
                      )}
                      <span className="inline-flex items-center space-x-1 text-emerald-700 font-bold group-hover:text-emerald-900 transition-colors">
                        <span>Xem chi tiết</span>
                        <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 4. Reader Modal for Enlarge Activity Details View */}
      {selectedActivity && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200"
          onClick={closeActivityDetail}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Image Header */}
            <div className="relative h-64 sm:h-80 overflow-hidden shrink-0 bg-slate-900">
              <img
                src={activeModalImage || selectedActivity.imageUrl}
                alt={selectedActivity.title}
                className="w-full h-full object-cover"
              />
              <button
                onClick={closeActivityDetail}
                className="absolute top-4 right-4 bg-slate-900/70 hover:bg-slate-900 text-white p-2 rounded-full transition-colors cursor-pointer shadow-lg z-10"
                title="Đóng cửa sổ"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="absolute bottom-4 left-4 flex flex-wrap items-center gap-2">
                <span className="bg-emerald-800 text-white text-xs font-bold px-3 py-1.5 rounded-xl shadow-md">
                  {getCanonicalActivityCategoryLabel(selectedActivity.category)}
                </span>
                {selectedActivity.highlight && (
                  <span className="bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 text-xs font-black px-3 py-1.5 rounded-xl shadow-md flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Tiêu Điểm Trang Chủ</span>
                  </span>
                )}
              </div>
            </div>

            {/* Modal Content Body */}
            <div className="p-6 sm:p-8 overflow-y-auto space-y-5">
              {/* Thumbnail switcher when activity has multiple images */}
              {selectedGalleryImages.length > 1 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Images className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Thư viện hình ảnh hoạt động ({selectedGalleryImages.length} ảnh)</span>
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {selectedGalleryImages.map((imgUrl, idx) => (
                      <button
                        key={`${imgUrl}-${idx}`}
                        type="button"
                        onClick={() => setActiveModalImage(imgUrl)}
                        className={`w-20 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                          (activeModalImage || selectedActivity.imageUrl) === imgUrl
                            ? 'border-emerald-600 ring-2 ring-emerald-200'
                            : 'border-slate-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={imgUrl}
                          alt={`${selectedActivity.title} - Ảnh ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center text-xs text-slate-500 gap-3 pb-2 border-b border-slate-100">
                <span className="flex items-center text-emerald-700 font-bold">
                  <Calendar className="w-4 h-4 mr-1.5 text-emerald-600" />
                  Ngày tổ chức: {selectedActivity.date}
                </span>
                <span>•</span>
                <span className="flex items-center text-slate-600">
                  <MapPin className="w-3.5 h-3.5 mr-1 text-slate-400" />
                  Trường Tiểu Học Lê Lợi - Xã Pơng Drang
                </span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight">
                {selectedActivity.title}
              </h2>

              {(() => {
                const cleanDesc = sanitizeDisplayText(selectedActivity.description);
                const rawBody =
                  selectedActivity.content ||
                  (containsMultimediaMarker(selectedActivity.description)
                    ? selectedActivity.description
                    : '');
                const shouldRenderBody =
                  Boolean(
                    rawBody &&
                      (containsMultimediaMarker(rawBody) ||
                        sanitizeDisplayText(rawBody) !== cleanDesc)
                  ) ||
                  Boolean(selectedActivity.blocks && selectedActivity.blocks.length > 0) ||
                  selectedVideos.length > 0;

                return (
                  <>
                    {cleanDesc && (
                      <div className="bg-emerald-50/80 border-l-4 border-emerald-600 p-4 sm:p-5 rounded-r-2xl space-y-1">
                        <div className="text-[11px] uppercase font-black text-emerald-800 tracking-wider flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                          <span>Nội dung & Mục tiêu hoạt động</span>
                        </div>
                        <p className="text-sm font-semibold text-slate-700 leading-relaxed whitespace-pre-line">
                          {cleanDesc}
                        </p>
                      </div>
                    )}

                    {/* Rich multimedia body (paragraphs, images, multi-platform videos — supports photo-only, video-only, and mixed) */}
                    {shouldRenderBody && (
                      <div className="pt-1">
                        <RichArticleRenderer
                          content={rawBody}
                          blocks={selectedActivity.blocks}
                          videos={selectedActivity.videos}
                          legacyVideoUrl={selectedActivity.videoUrl}
                        />
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Informative metadata cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80">
                  <div className="text-[11px] font-bold text-slate-500">Đối tượng tham gia</div>
                  <div className="text-xs font-black text-slate-800 mt-1">Học sinh & Giáo viên trường</div>
                </div>
                <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80">
                  <div className="text-[11px] font-bold text-slate-500">Địa bàn triển khai</div>
                  <div className="text-xs font-black text-slate-800 mt-1">Trường chính & các phân hiệu</div>
                </div>
                <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80">
                  <div className="text-[11px] font-bold text-slate-500">Đơn vị chủ trì</div>
                  <div className="text-xs font-black text-slate-800 mt-1">Ban Giám Hiệu & Tổng Phụ Trách</div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 border-t border-slate-100 px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                {onShareArticle && buildActivitySharePayload(selectedActivity) && (
                  <button
                    type="button"
                    onClick={() => {
                      const payload = buildActivitySharePayload(selectedActivity);
                      if (payload) onShareArticle(payload);
                    }}
                    className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-extrabold px-3.5 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Chia sẻ bài viết</span>
                  </button>
                )}
                {isAdmin && (
                  <button
                    onClick={() => {
                      const act = selectedActivity;
                      closeActivityDetail();
                      const normalizedCat = normalizeActivityCategorySlug(act.category);
                      onEditCard({
                        sectionKey: 'activities',
                        itemId: act.id,
                        title: act.title,
                        subtitle: getCanonicalActivityCategoryLabel(normalizedCat),
                        content: sanitizeDisplayText(act.description),
                        imageUrl: act.imageUrl,
                        category: normalizedCat,
                        highlight: act.highlight,
                        extraField1Label: 'Lịch hoạt động',
                        extraField1Value: act.date,
                      });
                    }}
                    className="bg-slate-900 hover:bg-black text-white font-bold px-3 py-2 rounded-xl flex items-center space-x-1 cursor-pointer transition-colors shadow-xs"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Sửa hoạt động này</span>
                  </button>
                )}
              </div>
              <button
                onClick={closeActivityDetail}
                className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-5 py-2 rounded-xl cursor-pointer transition-colors shadow-xs"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

