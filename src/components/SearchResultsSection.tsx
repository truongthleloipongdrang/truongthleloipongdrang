import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Newspaper,
  Sparkles,
  Image as ImageIcon,
  FileText,
  Calendar,
  User,
  ChevronRight,
  X,
  Layers,
  FolderOpen,
  FileType,
  ArrowLeft,
} from 'lucide-react';
import { SiteContent } from '../types';
import {
  cleanSearchQuery,
  SearchFilterType,
  searchPublicSiteContent,
  SiteSearchResultItem,
} from '../searchUtils';

interface SearchResultsSectionProps {
  content: Pick<SiteContent, 'news' | 'activities' | 'gallery' | 'galleryAlbums' | 'documents'>;
  query: string;
  onQueryChange: (nextQuery: string) => void;
  onOpenResult: (result: SiteSearchResultItem) => void;
  onBackHome: () => void;
}

const SUGGESTED_KEYWORDS = [
  'Văn nghệ',
  'STEM',
  'Thông báo',
  'Kế hoạch giáo dục',
  'Tài liệu',
  'Ngoại khóa',
  'Phong trào Đội',
];

const TYPE_BADGE_META: Record<
  Exclude<SearchFilterType, 'all'>,
  { label: string; bgClass: string; icon: React.FC<{ className?: string }> }
> = {
  news: {
    label: 'Tin tức',
    bgClass: 'bg-emerald-700 text-white',
    icon: Newspaper,
  },
  activities: {
    label: 'Hoạt động',
    bgClass: 'bg-amber-500 text-slate-950',
    icon: Sparkles,
  },
  gallery: {
    label: 'Thư viện ảnh',
    bgClass: 'bg-teal-700 text-white',
    icon: ImageIcon,
  },
  documents: {
    label: 'Tài liệu',
    bgClass: 'bg-sky-700 text-white',
    icon: FileText,
  },
};

export const SearchResultsSection: React.FC<SearchResultsSectionProps> = ({
  content,
  query,
  onQueryChange,
  onOpenResult,
  onBackHome,
}) => {
  const [inputValue, setInputValue] = useState(query);
  const [debouncedQuery, setDebouncedQuery] = useState(cleanSearchQuery(query));
  const [activeFilter, setActiveFilter] = useState<SearchFilterType>('all');

  // Đồng bộ khi người dùng tìm mới từ thanh Navbar
  useEffect(() => {
    setInputValue(query);
    setDebouncedQuery(cleanSearchQuery(query));
    setActiveFilter('all');
  }, [query]);

  // Debounce 150ms trên dữ liệu công khai đã tải (không gửi truy vấn Firestore liên tục)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(cleanSearchQuery(inputValue));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [inputValue]);

  const allMatches = useMemo(
    () => searchPublicSiteContent(content, debouncedQuery, 'all'),
    [content, debouncedQuery]
  );

  const counts = useMemo(() => {
    const next = { all: allMatches.length, news: 0, activities: 0, gallery: 0, documents: 0 };
    for (const item of allMatches) {
      next[item.type] += 1;
    }
    return next;
  }, [allMatches]);

  const filteredMatches = useMemo(() => {
    if (activeFilter === 'all') return allMatches;
    return allMatches.filter((item) => item.type === activeFilter);
  }, [allMatches, activeFilter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanSearchQuery(inputValue);
    setDebouncedQuery(cleaned);
    onQueryChange(cleaned);
  };

  const handleQuickKeyword = (kw: string) => {
    setInputValue(kw);
    setDebouncedQuery(kw);
    setActiveFilter('all');
    onQueryChange(kw);
  };

  const filterTabs: Array<{
    id: SearchFilterType;
    label: string;
    count: number;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'all', label: 'Tất cả', count: counts.all, icon: Layers },
    { id: 'news', label: 'Tin tức', count: counts.news, icon: Newspaper },
    { id: 'activities', label: 'Hoạt động', count: counts.activities, icon: Sparkles },
    { id: 'gallery', label: 'Thư viện ảnh', count: counts.gallery, icon: ImageIcon },
    { id: 'documents', label: 'Tài liệu', count: counts.documents, icon: FileText },
  ];

  return (
    <div className="space-y-8 py-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
      {/* 1. Search Banner Header */}
      <div className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-widest text-amber-300 bg-white/10 border border-white/15 px-3 py-1 rounded-full">
              <Search className="w-3.5 h-3.5" />
              <span>TÌM KIẾM TOÀN WEBSITE</span>
            </span>
            <h1 className="text-2xl sm:text-3xl font-black mt-2 leading-tight">
              Kết Quả Tìm Kiếm Nội Dung Công Khai
            </h1>
            <p className="text-xs sm:text-sm text-emerald-200 mt-1">
              Tìm đồng thời trong Tin tức, Thông báo, Hoạt động giáo dục, Thư viện ảnh và Kho tài liệu (hỗ trợ tiếng Việt có dấu &amp; không dấu).
            </p>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Về Trang Chủ</span>
          </button>
        </div>

        {/* Interactive Search Input */}
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Nhập từ khóa cần tìm (VD: văn nghệ, STEM, kế hoạch giáo dục, thông báo...)"
              aria-label="Từ khóa tìm kiếm toàn website"
              className="w-full bg-white text-slate-900 placeholder:text-slate-400 rounded-2xl pl-11 pr-10 py-3 text-sm font-semibold shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
            {inputValue && (
              <button
                type="button"
                onClick={() => {
                  setInputValue('');
                  setDebouncedQuery('');
                  onQueryChange('');
                }}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black px-6 py-3 rounded-2xl text-sm shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <Search className="w-4 h-4" />
            <span>Tìm Kiếm</span>
          </button>
        </form>

        {/* Quick suggestions */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-emerald-200 font-semibold">Gợi ý nhanh:</span>
          {SUGGESTED_KEYWORDS.map((kw) => (
            <button
              key={kw}
              type="button"
              onClick={() => handleQuickKeyword(kw)}
              className="bg-white/10 hover:bg-amber-400 hover:text-slate-950 text-emerald-100 border border-white/15 px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer"
            >
              {kw}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Summary & Category Filter Tabs */}
      {debouncedQuery ? (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-emerald-200 pb-4">
            <div className="text-sm text-slate-700">
              Từ khóa:{' '}
              <strong className="text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                "{debouncedQuery}"
              </strong>{' '}
              — Tìm thấy{' '}
              <strong className="text-emerald-800 text-base">{counts.all}</strong> kết quả công khai
              {activeFilter !== 'all' && (
                <span className="text-slate-500">
                  {' '}
                  (đang hiển thị <strong>{filteredMatches.length}</strong> mục)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {filterTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      isActive
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Results Grid or Empty State */}
          {filteredMatches.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center space-y-4 shadow-xs">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                <Search className="w-7 h-7" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="text-lg font-extrabold text-slate-900">
                  Không tìm thấy kết quả phù hợp
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Không có tin tức, hoạt động, hình ảnh hay tài liệu công khai nào khớp với từ khóa{' '}
                  <strong>"{debouncedQuery}"</strong>
                  {activeFilter !== 'all' ? ' trong mục đang lọc' : ''}. Hãy thử từ khóa ngắn hơn hoặc chuyển sang bộ lọc <strong>Tất cả</strong>.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {activeFilter !== 'all' && counts.all > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveFilter('all')}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer"
                  >
                    Xem tất cả {counts.all} kết quả
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setInputValue('');
                    setDebouncedQuery('');
                    onQueryChange('');
                  }}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-4 py-2 rounded-xl cursor-pointer"
                >
                  Xóa từ khóa
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredMatches.map((item) => {
                const badge = TYPE_BADGE_META[item.type];
                const BadgeIcon = badge.icon;

                return (
                  <article
                    key={item.uidKey}
                    onClick={() => onOpenResult(item)}
                    className="group bg-white border border-slate-200 hover:border-emerald-500 rounded-2xl overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col justify-between cursor-pointer"
                  >
                    <div>
                      {/* Thumbnail or Document Visual Header */}
                      {item.imageUrl ? (
                        <div className="h-44 overflow-hidden relative bg-slate-100">
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow ${badge.bgClass}`}
                            >
                              <BadgeIcon className="w-3 h-3" />
                              <span>{badge.label}</span>
                            </span>
                            {item.subType === 'album' && typeof item.photoCount === 'number' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-slate-900/80 text-white px-2 py-0.5 rounded-full backdrop-blur-xs">
                                <FolderOpen className="w-3 h-3 text-amber-300" />
                                <span>{item.photoCount} ảnh</span>
                              </span>
                            )}
                          </div>
                          <span className="absolute bottom-2 left-2 bg-slate-900/80 text-white text-[10px] font-bold px-2.5 py-0.5 rounded-md backdrop-blur-xs">
                            {item.categoryLabel}
                          </span>
                        </div>
                      ) : (
                        <div className="bg-gradient-to-r from-emerald-50 via-sky-50 to-teal-50 border-b border-slate-100 px-5 py-4 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-10 h-10 rounded-xl bg-sky-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="space-y-0.5">
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${badge.bgClass}`}
                              >
                                <BadgeIcon className="w-3 h-3" />
                                <span>{badge.label}</span>
                              </span>
                              <div className="text-[11px] font-bold text-emerald-800">
                                {item.categoryLabel}
                              </div>
                            </div>
                          </div>
                          {item.fileType && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-white border border-slate-200 text-slate-700 px-2 py-1 rounded-lg shrink-0">
                              <FileType className="w-3 h-3 text-emerald-600" />
                              <span>{item.fileType}</span>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Card Body */}
                      <div className="p-5 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                          {item.date && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{item.date}</span>
                            </span>
                          )}
                          {item.authorLabel && (
                            <>
                              {item.date && <span>•</span>}
                              <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                                <User className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span className="truncate">{item.authorLabel}</span>
                              </span>
                            </>
                          )}
                          {item.fileSize && (
                            <>
                              <span>•</span>
                              <span className="font-semibold text-slate-600">{item.fileSize}</span>
                            </>
                          )}
                        </div>

                        <h2 className="font-bold text-base text-slate-900 group-hover:text-emerald-700 transition-colors leading-snug line-clamp-2">
                          {item.title}
                        </h2>

                        {item.description && (
                          <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Card Footer */}
                    <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-[11px] text-slate-400 font-medium">
                        {item.categoryLabel}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenResult(item);
                        }}
                        className="inline-flex items-center gap-1 font-extrabold text-emerald-700 group-hover:text-emerald-900 cursor-pointer"
                      >
                        <span>{item.type === 'documents' ? 'Mở trong Kho tài liệu' : 'Xem chi tiết'}</span>
                        <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center space-y-3 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
            <Search className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Nhập từ khóa để tìm kiếm trên toàn website
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
            Bạn có thể tìm theo tiêu đề, mô tả, nội dung bài viết, danh mục (Văn nghệ, STEM, Ngoại khóa, Phong trào Đội, Thể thao, Trải nghiệm...), tên tài liệu hoặc tác giả đăng bài.
          </p>
        </div>
      )}
    </div>
  );
};
