import React, { useState, useEffect } from 'react';
import {
  Image as ImageIcon,
  X,
  FolderOpen,
  Layers,
  ChevronLeft,
  ChevronRight,
  Settings2,
  Search,
  Play,
  Video as VideoIcon,
  Film,
  Share2,
} from 'lucide-react';
import { GalleryAlbum, GalleryAlbumPhoto, GalleryItem, EditableCardPayload, VideoAttachment } from '../types';
import { matchesVietnameseSearch, resolveGalleryCategoryLabel } from '../searchUtils';
import { buildVideoAttachmentFromUrl, sanitizeStoredVideoAttachment } from '../videoHelpers';
import {
  buildGalleryAlbumSharePayload,
  buildGalleryPhotoSharePayload,
  ShareableArticlePayload,
} from '../shareHelpers';
import { ResponsiveVideoPlayer } from './ResponsiveVideoPlayer';

interface GallerySectionProps {
  gallery: GalleryItem[];
  galleryAlbums?: GalleryAlbum[];
  isAdmin: boolean;
  onEditCard: (payload: EditableCardPayload) => void;
  onOpenGalleryManager?: () => void;
  initialLightboxItemId?: string | null;
  initialAlbumId?: string | null;
  onClearInitialGalleryTarget?: () => void;
  onShareArticle?: (payload: ShareableArticlePayload) => void;
  onActiveArticleChange?: (payload: ShareableArticlePayload | null) => void;
}

type MediaFilterTab = 'all' | 'image' | 'video' | 'album';

function resolveGalleryItemVideo(item: GalleryItem | GalleryAlbumPhoto): VideoAttachment | null {
  if (item.video) {
    const safe = sanitizeStoredVideoAttachment(item.video);
    if (safe) return safe;
  }
  if (item.videoUrl) {
    const built = buildVideoAttachmentFromUrl(item.videoUrl, {
      title: item.title,
      caption: item.caption,
      thumbnailUrl: item.imageUrl,
    });
    if (built.valid && built.video) return built.video;
  }
  return null;
}

function isVideoGalleryItem(item: GalleryItem | GalleryAlbumPhoto): boolean {
  return item.mediaType === 'video' || Boolean(resolveGalleryItemVideo(item));
}

export const GallerySection: React.FC<GallerySectionProps> = ({
  gallery,
  galleryAlbums = [],
  isAdmin,
  onEditCard,
  onOpenGalleryManager,
  initialLightboxItemId = null,
  initialAlbumId = null,
  onClearInitialGalleryTarget,
  onShareArticle,
  onActiveArticleChange,
}) => {
  const [mediaFilter, setMediaFilter] = useState<MediaFilterTab>('all');
  const [filter, setFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [lightboxItem, setLightboxItem] = useState<GalleryItem | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<{
    album: GalleryAlbum;
    photoIndex: number;
  } | null>(null);

  const openLightbox = (item: GalleryItem) => {
    setLightboxItem(item);
    const payload = buildGalleryPhotoSharePayload(item);
    if (payload) onActiveArticleChange?.(payload);
  };

  const closeLightbox = () => {
    setLightboxItem(null);
    onActiveArticleChange?.(null);
  };

  const openAlbumViewer = (album: GalleryAlbum, photoIndex = 0) => {
    setSelectedAlbum({ album, photoIndex });
    const payload = buildGalleryAlbumSharePayload(album);
    if (payload) onActiveArticleChange?.(payload);
  };

  const closeAlbumViewer = () => {
    setSelectedAlbum(null);
    onActiveArticleChange?.(null);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxItem) closeLightbox();
        if (selectedAlbum) closeAlbumViewer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxItem, selectedAlbum]);

  useEffect(() => {
    if (initialLightboxItemId) {
      const targetPhoto = gallery.find((g) => g.id === initialLightboxItemId);
      if (targetPhoto) {
        openLightbox(targetPhoto);
        onClearInitialGalleryTarget?.();
      }
      return;
    }
    if (initialAlbumId) {
      const targetAlbum = galleryAlbums.find((a) => a.id === initialAlbumId);
      if (targetAlbum) {
        openAlbumViewer(targetAlbum, 0);
        onClearInitialGalleryTarget?.();
      }
    }
  }, [initialLightboxItemId, initialAlbumId, gallery, galleryAlbums, onClearInitialGalleryTarget]);

  const categories = [
    { id: 'all', label: 'Tất Cả Danh Mục' },
    { id: 'hoat-dong', label: 'Hoạt Động Học Đường' },
    { id: 'co-so-vat-chat', label: 'Cơ Sở Vật Chất' },
    { id: 'su-kien', label: 'Sự Kiện & Lễ Hội' },
    { id: 'van-nghe', label: 'Văn Nghệ' },
    { id: 'the-thao', label: 'Thể Thao' },
    { id: 'stem-trai-nghiem', label: 'STEM & Trải Nghiệm' },
    { id: 'doi-tntp', label: 'Phong Trào Đội' },
  ];

  const allCategoryFilteredItems = gallery.filter((g) => {
    const matchesCat = filter === 'all' || g.category === filter;
    const vid = resolveGalleryItemVideo(g);
    const matchesQuery = matchesVietnameseSearch(searchTerm, [
      g.title,
      g.caption,
      g.category,
      resolveGalleryCategoryLabel(g.category),
      g.date,
      vid?.platformLabel,
      vid ? 'video clip' : 'hình ảnh',
    ]);
    return matchesCat && matchesQuery;
  });

  const filteredPhotosAndVideos = allCategoryFilteredItems.filter((g) => {
    const isVid = isVideoGalleryItem(g);
    if (mediaFilter === 'image') return !isVid;
    if (mediaFilter === 'video') return isVid;
    if (mediaFilter === 'album') return false;
    return true;
  });

  const filteredAlbums =
    mediaFilter === 'image' || mediaFilter === 'video'
      ? []
      : galleryAlbums.filter((a) => {
          const matchesCat = filter === 'all' || a.category === filter;
          const photoTexts = Array.isArray(a.photos)
            ? a.photos.flatMap((p) => [p.title, p.caption, p.video?.platformLabel])
            : [];
          const matchesQuery = matchesVietnameseSearch(searchTerm, [
            a.title,
            a.description,
            a.category,
            resolveGalleryCategoryLabel(a.category),
            a.date,
            ...photoTexts,
          ]);
          return matchesCat && matchesQuery;
        });

  const photoCountTotal = gallery.filter((g) => !isVideoGalleryItem(g)).length;
  const videoCountTotal = gallery.filter((g) => isVideoGalleryItem(g)).length;

  const currentLightboxIndex = lightboxItem
    ? filteredPhotosAndVideos.findIndex((item) => item.id === lightboxItem.id)
    : -1;

  const lightboxVideo = lightboxItem ? resolveGalleryItemVideo(lightboxItem) : null;

  return (
    <div className="space-y-10 py-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
      {/* 1. Header */}
      <div className="text-center max-w-3xl mx-auto space-y-3">
        <span className="text-xs uppercase font-extrabold tracking-widest text-emerald-700 bg-emerald-100/80 px-3 py-1 rounded-full">
          KHOẢNH KHẮC LÊ LỢI
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 flex items-center justify-center gap-2">
          <ImageIcon className="w-8 h-8 text-emerald-700" />
          Thư Viện Ảnh &amp; Video Nhà Trường
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          Ghi lại những khoảnh khắc rạng rỡ của thầy và trò qua hình ảnh, video đa nền tảng
          và các bộ album sự kiện theo năm tháng.
        </p>

        {isAdmin && onOpenGalleryManager && (
          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenGalleryManager}
              className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-xs cursor-pointer transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Quản Lý Thư Viện Ảnh, Video &amp; Album</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Media Type Tabs + Search + Category Filters */}
      <div className="space-y-4">
        {/* Media Type Tabs: Tất cả / Hình ảnh / Video / Album */}
        <div className="flex items-center justify-center flex-wrap gap-2">
          {(
            [
              {
                id: 'all',
                label: 'Tất cả',
                count: gallery.length + galleryAlbums.length,
                icon: Layers,
              },
              {
                id: 'image',
                label: 'Hình ảnh',
                count: photoCountTotal,
                icon: ImageIcon,
              },
              {
                id: 'video',
                label: 'Video',
                count: videoCountTotal,
                icon: VideoIcon,
              },
              {
                id: 'album',
                label: 'Album',
                count: galleryAlbums.length,
                icon: FolderOpen,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mediaFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMediaFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-800 text-white border-emerald-800 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/60'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-300' : 'text-emerald-700'}`} />
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="max-w-md mx-auto relative">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm hình ảnh, video, album văn nghệ, sự kiện..."
            className="w-full bg-white border border-slate-300 focus:border-emerald-600 rounded-full pl-10 pr-9 py-2.5 text-xs text-slate-900 shadow-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Xóa từ khóa tìm thư viện"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-start md:justify-center space-x-2 overflow-x-auto pb-1 text-xs font-bold">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilter(c.id)}
              className={`px-3.5 py-1.5 rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                filter === c.id
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2B. Albums Section (Photo & Mixed Photo+Video Albums) */}
      {filteredAlbums.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-emerald-700" />
              <span>Album Ảnh &amp; Video Sự Kiện ({filteredAlbums.length})</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredAlbums.map((album) => {
              const items = Array.isArray(album.photos) ? album.photos : [];
              const albumVideosCount = items.filter((p) => isVideoGalleryItem(p)).length;
              const albumImagesCount = items.length - albumVideosCount;
              const countLabel =
                albumVideosCount > 0 && albumImagesCount > 0
                  ? `${albumImagesCount} ảnh • ${albumVideosCount} video`
                  : albumVideosCount > 0
                  ? `${albumVideosCount} video`
                  : `${items.length} ảnh`;

              return (
                <div
                  key={album.id}
                  onClick={() => openAlbumViewer(album, 0)}
                  className="group bg-white border border-slate-200 hover:border-emerald-400 rounded-2xl overflow-hidden shadow-xs hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between"
                >
                  <div className="h-56 overflow-hidden relative bg-slate-100">
                    <img
                      src={album.coverImageUrl || album.photos[0]?.imageUrl}
                      alt={album.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute top-3 left-3 bg-emerald-900/90 text-white text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1 backdrop-blur-xs shadow">
                      <Layers className="w-3.5 h-3.5 text-emerald-300" />
                      <span>{countLabel}</span>
                    </span>
                    {albumVideosCount > 0 && (
                      <span className="absolute top-3 right-3 bg-red-600/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow">
                        <VideoIcon className="w-3 h-3" />
                        <span>Có Video</span>
                      </span>
                    )}
                    <div className="absolute inset-0 bg-slate-950/20 group-hover:bg-slate-950/40 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                      <span className="text-white text-xs font-bold bg-slate-900/80 px-3 py-1.5 rounded-full">
                        Mở album
                      </span>
                    </div>
                  </div>

                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-emerald-800">
                        {resolveGalleryCategoryLabel(album.category)}
                      </span>
                      <span>{album.date}</span>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 group-hover:text-emerald-700 transition-colors line-clamp-1">
                      {album.title}
                    </h3>
                    {album.description && (
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {album.description}
                      </p>
                    )}
                    {onShareArticle && buildGalleryAlbumSharePayload(album) && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const payload = buildGalleryAlbumSharePayload(album);
                            if (payload) onShareArticle(payload);
                          }}
                          title="Chia sẻ album này"
                          aria-label={`Chia sẻ album ${album.title}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 transition-colors cursor-pointer"
                        >
                          <Share2 className="w-3 h-3" />
                          <span>Chia sẻ</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Standalone Photos & Videos Grid */}
      <div className="space-y-4">
        {filteredAlbums.length > 0 && filteredPhotosAndVideos.length > 0 && (
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
            {mediaFilter === 'video' ? (
              <Film className="w-5 h-5 text-red-600" />
            ) : (
              <ImageIcon className="w-5 h-5 text-emerald-700" />
            )}
            <span>
              {mediaFilter === 'video'
                ? `Video Nhà Trường (${filteredPhotosAndVideos.length})`
                : `Hình Ảnh & Video Nổi Bật (${filteredPhotosAndVideos.length})`}
            </span>
          </h2>
        )}

        {filteredPhotosAndVideos.length === 0 && filteredAlbums.length === 0 ? (
          <div className="text-center py-12 bg-white border border-slate-200 rounded-3xl text-slate-600 text-sm space-y-3 px-6">
            <p className="font-medium">
              {searchTerm.trim()
                ? `Không tìm thấy hình ảnh, video hoặc album nào phù hợp với từ khóa "${searchTerm.trim()}".`
                : 'Chưa có nội dung nào trong bộ lọc này.'}
            </p>
            {(searchTerm.trim() || filter !== 'all' || mediaFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setFilter('all');
                  setMediaFilter('all');
                }}
                className="inline-flex items-center bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs px-4 py-2 rounded-xl cursor-pointer transition-colors"
              >
                Xem toàn bộ thư viện
              </button>
            )}
          </div>
        ) : (
          filteredPhotosAndVideos.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredPhotosAndVideos.map((item) => {
                const videoMeta = resolveGalleryItemVideo(item);
                const isVid = Boolean(videoMeta);
                return (
                  <div
                    key={item.id}
                    className="relative group bg-white border border-slate-200 hover:border-emerald-400 rounded-2xl overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col justify-between"
                  >
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          onEditCard({
                            sectionKey: 'gallery',
                            itemId: item.id,
                            title: item.title,
                            content: item.caption,
                            imageUrl: item.imageUrl,
                            category: item.category,
                            extraField1Label: 'Thời gian',
                            extraField1Value: item.date,
                          })
                        }
                        className="absolute top-2.5 right-2.5 z-10 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold px-2 py-0.5 rounded-full text-[10px] shadow cursor-pointer"
                      >
                        Sửa thẻ này
                      </button>
                    )}

                    <div
                      onClick={() => openLightbox(item)}
                      className="h-60 overflow-hidden relative cursor-pointer bg-slate-900"
                    >
                      <img
                        src={item.imageUrl || videoMeta?.thumbnailUrl}
                        alt={item.title}
                        loading="lazy"
                        className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
                          isVid ? 'opacity-85' : ''
                        }`}
                      />
                      {isVid && videoMeta && (
                        <>
                          <span className="absolute top-2.5 left-2.5 bg-red-600/95 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-full flex items-center gap-1 shadow">
                            <VideoIcon className="w-3 h-3" />
                            <span>{videoMeta.platformLabel}</span>
                          </span>
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-14 h-14 rounded-full bg-emerald-700/90 group-hover:bg-emerald-600 text-white flex items-center justify-center shadow-xl ring-4 ring-white/30 transition-transform group-hover:scale-110">
                              <Play className="w-6 h-6 fill-white ml-0.5" />
                            </div>
                          </div>
                        </>
                      )}
                      {!isVid && (
                        <div className="absolute inset-0 bg-slate-950/20 group-hover:bg-slate-950/40 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                          <span className="text-white text-xs font-bold bg-slate-900/75 px-3 py-1.5 rounded-full">
                            Phóng to ảnh
                          </span>
                        </div>
                      )}
                    </div>

                    <div
                      onClick={() => openLightbox(item)}
                      className="p-4 space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-semibold text-emerald-800">
                          {resolveGalleryCategoryLabel(item.category)}
                        </span>
                        <span>{item.date}</span>
                      </div>
                      <h4 className="font-bold text-sm text-slate-900 line-clamp-1 group-hover:text-emerald-800 transition-colors">
                        {item.title}
                      </h4>
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {item.caption}
                      </p>
                      {onShareArticle && buildGalleryPhotoSharePayload(item) && (
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const payload = buildGalleryPhotoSharePayload(item);
                              if (payload) onShareArticle(payload);
                            }}
                            title="Chia sẻ hình ảnh / video này"
                            aria-label={`Chia sẻ ${item.title}`}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 transition-colors cursor-pointer"
                          >
                            <Share2 className="w-3 h-3" />
                            <span>Chia sẻ</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

      {/* 4. Lightbox / Video Player Modal for Standalone Photo or Video */}
      {lightboxItem && (
        <div
          onClick={closeLightbox}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="relative bg-slate-950 flex items-center justify-center overflow-y-auto shrink-0">
              {lightboxVideo ? (
                <div className="w-full p-4 sm:p-6">
                  <ResponsiveVideoPlayer video={lightboxVideo} eager compact />
                </div>
              ) : (
                <div className="max-h-[68vh] w-full flex items-center justify-center overflow-hidden">
                  <img
                    src={lightboxItem.imageUrl}
                    alt={lightboxItem.title}
                    className="max-h-[68vh] w-auto object-contain mx-auto"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={closeLightbox}
                aria-label="Đóng trình xem"
                className="absolute top-3 right-3 z-20 bg-slate-900/85 hover:bg-slate-900 text-white p-2 rounded-full cursor-pointer shadow-lg"
              >
                <X className="w-5 h-5" />
              </button>

              {filteredPhotosAndVideos.length > 1 && currentLightboxIndex >= 0 && (
                <>
                  <button
                    type="button"
                    aria-label="Mục trước"
                    onClick={() =>
                      openLightbox(
                        filteredPhotosAndVideos[
                          (currentLightboxIndex - 1 + filteredPhotosAndVideos.length) %
                            filteredPhotosAndVideos.length
                        ]
                      )
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-20 bg-slate-900/80 hover:bg-slate-900 text-white p-2 rounded-full cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Mục tiếp theo"
                    onClick={() =>
                      openLightbox(
                        filteredPhotosAndVideos[
                          (currentLightboxIndex + 1) % filteredPhotosAndVideos.length
                        ]
                      )
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-20 bg-slate-900/80 hover:bg-slate-900 text-white p-2 rounded-full cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-bold text-slate-900">{lightboxItem.title}</h3>
                  {lightboxItem.caption && (
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      {lightboxItem.caption}
                    </p>
                  )}
                </div>
                {onShareArticle && buildGalleryPhotoSharePayload(lightboxItem) && (
                  <button
                    type="button"
                    onClick={() => {
                      const payload = buildGalleryPhotoSharePayload(lightboxItem);
                      if (payload) onShareArticle(payload);
                    }}
                    className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold px-3.5 py-2 rounded-xl text-xs transition-colors shadow-xs shrink-0 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Chia sẻ bài viết</span>
                  </button>
                )}
              </div>
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-400 flex flex-wrap justify-between gap-2">
                <span>Trường Tiểu Học Lê Lợi - Xã Pơng Drang, Đắk Lắk</span>
                <span>Thời gian: {lightboxItem.date}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. Mixed Photo & Video Album Viewer Modal */}
      {selectedAlbum && (
        <div
          onClick={closeAlbumViewer}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            {(() => {
              const items = selectedAlbum.album.photos || [];
              const current = items[selectedAlbum.photoIndex];
              const currentVideo = current ? resolveGalleryItemVideo(current) : null;
              const activeSrc = current?.imageUrl || selectedAlbum.album.coverImageUrl;

              return (
                <>
                  <div className="relative bg-slate-950 flex items-center justify-center overflow-hidden shrink-0 min-h-[260px] max-h-[58vh]">
                    {currentVideo ? (
                      <div className="w-full p-4 sm:p-5 overflow-y-auto max-h-[58vh]">
                        <ResponsiveVideoPlayer video={currentVideo} eager compact />
                      </div>
                    ) : (
                      <img
                        src={activeSrc}
                        alt={current?.title || selectedAlbum.album.title}
                        className="max-h-[56vh] max-w-full object-contain"
                      />
                    )}
                    <button
                      type="button"
                      onClick={closeAlbumViewer}
                      aria-label="Đóng album"
                      className="absolute top-3 right-3 z-20 bg-slate-900/80 hover:bg-slate-900 text-white p-2 rounded-full cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>

                    {items.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="Mục trước trong album"
                          onClick={() =>
                            setSelectedAlbum({
                              ...selectedAlbum,
                              photoIndex:
                                (selectedAlbum.photoIndex - 1 + items.length) % items.length,
                            })
                          }
                          className="absolute left-3 top-1/2 -translate-y-1/2 z-20 bg-slate-900/75 hover:bg-slate-900 text-white p-2 rounded-full cursor-pointer"
                        >
                          <ChevronLeft className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Mục tiếp theo trong album"
                          onClick={() =>
                            setSelectedAlbum({
                              ...selectedAlbum,
                              photoIndex: (selectedAlbum.photoIndex + 1) % items.length,
                            })
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 z-20 bg-slate-900/75 hover:bg-slate-900 text-white p-2 rounded-full cursor-pointer"
                        >
                          <ChevronRight className="w-5 h-5" />
                        </button>
                      </>
                    )}
                  </div>

                  <div className="p-5 overflow-y-auto space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-bold text-emerald-700 uppercase">
                          {resolveGalleryCategoryLabel(selectedAlbum.album.category)} •{' '}
                          {selectedAlbum.album.date}
                        </span>
                        <h3 className="text-lg font-black text-slate-900">
                          {selectedAlbum.album.title}
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onShareArticle && buildGalleryAlbumSharePayload(selectedAlbum.album) && (
                          <button
                            type="button"
                            onClick={() => {
                              const payload = buildGalleryAlbumSharePayload(selectedAlbum.album);
                              if (payload) onShareArticle(payload);
                            }}
                            className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs transition-colors shadow-xs cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Chia sẻ bài viết</span>
                          </button>
                        )}
                        <span className="text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full">
                          {currentVideo ? 'Video' : 'Ảnh'} {selectedAlbum.photoIndex + 1} /{' '}
                          {Math.max(1, items.length)}
                        </span>
                      </div>
                    </div>

                    {(current?.title || current?.caption || selectedAlbum.album.description) && (
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {current?.caption || current?.title || selectedAlbum.album.description}
                      </p>
                    )}

                    {items.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1">
                        {items.map((entry, idx) => {
                          const entryIsVideo = isVideoGalleryItem(entry);
                          return (
                            <button
                              key={entry.id || idx}
                              type="button"
                              onClick={() =>
                                setSelectedAlbum({ ...selectedAlbum, photoIndex: idx })
                              }
                              className={`relative w-20 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all bg-slate-900 ${
                                idx === selectedAlbum.photoIndex
                                  ? 'border-emerald-600 ring-2 ring-emerald-200'
                                  : 'border-slate-200 opacity-75 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={entry.imageUrl}
                                alt={entry.title || `Mục ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              {entryIsVideo && (
                                <span className="absolute inset-0 bg-slate-950/35 flex items-center justify-center">
                                  <Play className="w-4 h-4 text-white fill-white" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
