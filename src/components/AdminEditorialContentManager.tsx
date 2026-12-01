import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Newspaper,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  Video,
  Play,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react';
import {
  ACTIVITY_SUB_SCOPES,
  ActivityCategorySlug,
  FirestoreActivityItem,
  FirestoreDocumentRecord,
  FirestoreGalleryRecord,
  FirestoreNewsItem,
  FirestoreSectionContentRecord,
  GranularPublicBundle,
  MAIN_SECTION_SCOPES,
  PublishStatus,
  UserRoleRecord,
} from '../rbacTypes';
import {
  ActorResolutionOptions,
  deleteEditorialActivityItem,
  deleteEditorialDocumentItem,
  deleteEditorialGalleryItem,
  deleteEditorialNewsItem,
  deleteEditorialSectionContent,
  detectDuplicateEditorialIds,
  fetchEditorialWorkspaceBundle,
  saveEditorialActivityItem,
  saveEditorialDocumentItem,
  saveEditorialGalleryItem,
  saveEditorialNewsItem,
  saveEditorialSectionContent,
} from '../rbacStore';
import { getOnlineSession, isOnlineAuthenticated } from '../onlineStore';
import { ArticleBlock, GalleryAlbumPhoto, SiteContent } from '../types';
import { ALLOWED_DOCUMENT_FILE_TYPES, validateDocumentUrl } from '../urlValidation';
import { validateHttpsImageUrl } from '../mediaHelpers';
import {
  detectCategoryLabelMismatch,
  getCanonicalActivityCategoryLabel,
  normalizeActivityCategorySlug,
} from '../activityCategoryHelpers';
import { ImageUrlPreview } from './ImageUrlPreview';
import { MultimediaArticleEditor } from './MultimediaArticleEditor';
import { ResponsiveVideoPlayer } from './ResponsiveVideoPlayer';
import {
  buildVideoAttachmentFromUrl,
  convertPlainTextToBlocks,
  extractPlainTextFromArticle,
  getAllVideosFromArticle,
  parseArticleContentPayload,
  parseVideoUrl,
  resolveSafePosterForVideos,
} from '../videoHelpers';

export type EditorialSectionFilter =
  | 'all'
  | 'news'
  | 'activities'
  | 'gallery'
  | 'documents'
  | 'sections';

export interface InitialEditorialEditTarget {
  kind: 'news' | 'activities' | 'gallery' | 'documents';
  id: string;
}

interface AdminEditorialContentManagerProps {
  isAdmin: boolean;
  isPreviewMode?: boolean;
  currentRoleRecord?: UserRoleRecord | null;
  initialSectionFilter?: EditorialSectionFilter;
  initialEditTarget?: InitialEditorialEditTarget | null;
  onConsumeInitialEditTarget?: () => void;
  legacyContent?: SiteContent;
  onGranularContentMutated: () => Promise<void>;
}

const NEWS_CATEGORIES: { id: FirestoreNewsItem['category']; label: string }[] = [
  { id: 'tin-tuc', label: 'Tin Tức Nhà Trường' },
  { id: 'thong-bao', label: 'Thông Báo Quan Trọng' },
  { id: 'hoat-dong', label: 'Hoạt Động Nổi Bật' },
  { id: 'chuyen-doi-so', label: 'Chuyển Đổi Số' },
];

const DOC_CATEGORIES: { id: FirestoreDocumentRecord['category']; label: string }[] = [
  { id: 'giao-an', label: 'Giáo Án & Phân Phối' },
  { id: 'de-thi', label: 'Đề Thi & Đáp Án' },
  { id: 'van-ban', label: 'Thông Tư & Văn Bản' },
  { id: 'tap-huan', label: 'Tập Huấn GDPT 2018' },
  { id: 'stem', label: 'Bài Giảng STEM' },
  { id: 'hoc-sinh', label: 'Học Sinh Ôn Luyện' },
  { id: 'chuyen-de', label: 'Chuyên Đề Bồi Dưỡng' },
  { id: 'ke-hoach', label: 'Kế Hoạch Giáo Dục' },
];

const GALLERY_CATEGORIES = [
  { id: 'hoat-dong', label: 'Hoạt động nhà trường' },
  { id: 'van-nghe', label: 'Văn nghệ & Ngày lễ' },
  { id: 'the-thao', label: 'Thể thao & Hội khỏe' },
  { id: 'co-so-vat-chat', label: 'Cơ sở vật chất' },
  { id: 'stem-trai-nghiem', label: 'STEM & Trải nghiệm' },
  { id: 'doi-tntp', label: 'Công tác Đội' },
];

type EditingTarget =
  | { kind: 'news'; item: FirestoreNewsItem }
  | { kind: 'activities'; item: FirestoreActivityItem }
  | { kind: 'gallery'; item: FirestoreGalleryRecord }
  | { kind: 'documents'; item: FirestoreDocumentRecord }
  | { kind: 'sections'; item: FirestoreSectionContentRecord };

function formatShortIso(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getEditingTargetMeta(target: EditingTarget): {
  collectionName: string;
  docId: string;
  originalTitle: string;
  categoryLabel: string;
} {
  if (target.kind === 'news') {
    return {
      collectionName: 'newsItems',
      docId: target.item.id,
      originalTitle: target.item.title,
      categoryLabel: `Tin tức • ${target.item.categoryLabel || target.item.category}`,
    };
  }
  if (target.kind === 'activities') {
    return {
      collectionName: 'activityItems',
      docId: target.item.id,
      originalTitle: target.item.title,
      categoryLabel: `Hoạt động • ${target.item.categoryLabel || target.item.category}`,
    };
  }
  if (target.kind === 'gallery') {
    const catLabel =
      GALLERY_CATEGORIES.find((c) => c.id === target.item.category)?.label || target.item.category;
    const isStandaloneVid =
      target.item.itemType === 'photo' &&
      (target.item.mediaType === 'video' || Boolean(target.item.video || target.item.videoUrl));
    return {
      collectionName: 'galleryItems',
      docId: target.item.id,
      originalTitle: target.item.title,
      categoryLabel: `${
        target.item.itemType === 'album'
          ? 'Album ảnh & video'
          : isStandaloneVid
          ? 'Video thư viện'
          : 'Thư viện ảnh'
      } • ${catLabel}`,
    };
  }
  if (target.kind === 'documents') {
    return {
      collectionName: 'documentItems',
      docId: target.item.id,
      originalTitle: target.item.title,
      categoryLabel: `Kho tài liệu • ${target.item.categoryLabel || target.item.category}`,
    };
  }
  const secDef = MAIN_SECTION_SCOPES.find((s) => s.key === target.item.sectionId);
  return {
    collectionName: 'sectionContents',
    docId: target.item.sectionId,
    originalTitle: `Nội dung biên tập: ${secDef?.label || target.item.sectionId}`,
    categoryLabel: `Mục công khai • ${secDef?.label || target.item.sectionId}`,
  };
}

export const AdminEditorialContentManager: React.FC<AdminEditorialContentManagerProps> = ({
  isAdmin,
  isPreviewMode = false,
  currentRoleRecord = null,
  initialSectionFilter = 'all',
  initialEditTarget = null,
  onConsumeInitialEditTarget,
  legacyContent,
  onGranularContentMutated,
}) => {
  const [sectionFilter, setSectionFilter] = useState<EditorialSectionFilter>(initialSectionFilter);
  const [statusFilter, setStatusFilter] = useState<'all' | PublishStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bundle, setBundle] = useState<GranularPublicBundle>({
    newsItems: [],
    activityItems: [],
    galleryItems: [],
    documentItems: [],
    sectionContents: [],
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [quickPinKey, setQuickPinKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(null);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);

  // Sync section filter if caller switches shortcut tab
  useEffect(() => {
    setSectionFilter(initialSectionFilter);
  }, [initialSectionFilter]);

  const actorOptions = useMemo<ActorResolutionOptions>(() => {
    if (isOnlineAuthenticated()) {
      const restSession = getOnlineSession();
      return {
        preferAdminRestSession: true,
        expectedUid: restSession?.uid || undefined,
      };
    }
    return {
      preferAdminRestSession: false,
      expectedUid: currentRoleRecord?.uid || undefined,
    };
  }, [currentRoleRecord?.uid]);

  const loadAllEditorialPosts = useCallback(async () => {
    if (!isAdmin || isPreviewMode) return;
    setLoading(true);
    try {
      const data = await fetchEditorialWorkspaceBundle(true, actorOptions);
      setBundle(data);
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Không thể tải danh sách bài viết giáo viên từ Cloud Firestore.',
      });
      throw err;
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isPreviewMode, actorOptions]);

  useEffect(() => {
    if (isAdmin && !isPreviewMode) {
      void loadAllEditorialPosts().catch(() => {
        // Banner error already shown inside loadAllEditorialPosts
      });
    }
  }, [isAdmin, isPreviewMode, loadAllEditorialPosts]);

  // =================== EDIT FORM STATE ===================
  // News fields
  const [newsTitle, setNewsTitle] = useState('');
  const [newsCategory, setNewsCategory] = useState<FirestoreNewsItem['category']>('tin-tuc');
  const [newsSummary, setNewsSummary] = useState('');
  const [newsContent, setNewsContent] = useState('');
  const [newsBlocks, setNewsBlocks] = useState<ArticleBlock[]>([]);
  const [newsImageUrl, setNewsImageUrl] = useState('');
  const [newsDate, setNewsDate] = useState('');
  const [newsAuthor, setNewsAuthor] = useState('');
  const [newsExternalUrl, setNewsExternalUrl] = useState('');
  const [newsSourceName, setNewsSourceName] = useState('');
  const [newsFeatured, setNewsFeatured] = useState(false);

  // Activity fields
  const [actTitle, setActTitle] = useState('');
  const [actCategory, setActCategory] = useState<ActivityCategorySlug>('day-hoc');
  const [actDate, setActDate] = useState('');
  const [actDesc, setActDesc] = useState('');
  const [actContent, setActContent] = useState('');
  const [actBlocks, setActBlocks] = useState<ArticleBlock[]>([]);
  const [actImageUrl, setActImageUrl] = useState('');
  const [actExtraImagesText, setActExtraImagesText] = useState('');
  const [actVideoUrl, setActVideoUrl] = useState('');
  const [actHighlight, setActHighlight] = useState(false);

  // Gallery fields
  const [galTitle, setGalTitle] = useState('');
  const [galCategory, setGalCategory] = useState('hoat-dong');
  const [galDate, setGalDate] = useState('');
  const [galMediaType, setGalMediaType] = useState<'image' | 'video'>('image');
  const [galVideoUrl, setGalVideoUrl] = useState('');
  const [galImageUrl, setGalImageUrl] = useState('');
  const [galCaption, setGalCaption] = useState('');
  const [galAlbumPhotos, setGalAlbumPhotos] = useState<GalleryAlbumPhoto[]>([]);
  const [newAlbumItemType, setNewAlbumItemType] = useState<'image' | 'video'>('image');
  const [newAlbumPhotoUrl, setNewAlbumPhotoUrl] = useState('');
  const [newAlbumPhotoCaption, setNewAlbumPhotoCaption] = useState('');

  // Document fields
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<FirestoreDocumentRecord['category']>('giao-an');
  const [docDesc, setDocDesc] = useState('');
  const [docFileType, setDocFileType] = useState('PDF');
  const [docFileSize, setDocFileSize] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [docUploadDate, setDocUploadDate] = useState('');
  const [docUploaderName, setDocUploaderName] = useState('');

  // Section content fields (editable key-value pairs)
  const [secEntries, setSecEntries] = useState<{ key: string; value: string }[]>([]);

  // Shared publish status
  const [editStatus, setEditStatus] = useState<PublishStatus>('published');

  const closeEditorModal = useCallback(() => {
    if (saving) return;
    setEditingTarget(null);
    setModalError(null);
  }, [saving]);

  // Escape key closes the Portal Modal (disabled while saving) without leaking to outer modals
  useEffect(() => {
    if (!editingTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!saving) {
          setEditingTarget(null);
          setModalError(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [editingTarget, saving]);

  const openEditor = (target: EditingTarget) => {
    setBanner(null);
    setModalError(null);
    setConfirmDeleteKey(null);
    setEditingTarget(target);
    setEditStatus(target.item.status);

    if (target.kind === 'news') {
      const it = target.item;
      const parsed = parseArticleContentPayload({
        content: it.content,
        blocks: it.blocks,
        videos: it.videos,
      });
      const initialBlocks =
        it.blocks && it.blocks.length > 0
          ? it.blocks
          : parsed.blocks && parsed.blocks.length > 0
          ? parsed.blocks
          : convertPlainTextToBlocks(parsed.plainText || it.content);
      setNewsTitle(it.title);
      setNewsCategory(it.category);
      setNewsSummary(it.summary);
      setNewsContent(parsed.plainText || '');
      setNewsBlocks(
        initialBlocks.length > 0
          ? initialBlocks
          : [{ id: `blk-en-${Date.now()}`, type: 'paragraph', text: '' }]
      );
      setNewsImageUrl(it.imageUrl);
      setNewsDate(it.date);
      setNewsAuthor(it.author);
      setNewsExternalUrl(it.externalUrl || '');
      setNewsSourceName(it.sourceName || '');
      setNewsFeatured(Boolean(it.isFeatured));
    } else if (target.kind === 'activities') {
      const it = target.item;
      const parsed = parseArticleContentPayload({
        content: it.content || '',
        blocks: it.blocks,
        videos: it.videos,
        legacyVideoUrl: it.videoUrl,
      });
      const initialBlocks =
        it.blocks && it.blocks.length > 0
          ? it.blocks
          : parsed.blocks && parsed.blocks.length > 0
          ? parsed.blocks
          : convertPlainTextToBlocks(parsed.plainText || it.content || '');
      setActTitle(it.title);
      setActCategory(normalizeActivityCategorySlug(it.category));
      setActDate(it.date);
      setActDesc(it.description);
      setActContent(parsed.plainText || '');
      setActBlocks(
        initialBlocks.length > 0
          ? initialBlocks
          : [{ id: `blk-ea-${Date.now()}`, type: 'paragraph', text: '' }]
      );
      setActImageUrl(it.imageUrl);
      setActExtraImagesText((it.images || []).join('\n'));
      setActVideoUrl(it.videoUrl || '');
      setActHighlight(Boolean(it.highlight));
    } else if (target.kind === 'gallery') {
      const it = target.item;
      const isVid =
        it.itemType === 'photo' && (it.mediaType === 'video' || Boolean(it.video || it.videoUrl));
      setGalTitle(it.title);
      setGalCategory(it.category);
      setGalDate(it.date);
      setGalMediaType(isVid ? 'video' : 'image');
      setGalVideoUrl(it.videoUrl || it.video?.url || it.video?.canonicalUrl || '');
      setGalImageUrl(it.imageUrl);
      setGalCaption(it.caption);
      setGalAlbumPhotos(it.photos ? [...it.photos] : []);
      setNewAlbumItemType('image');
      setNewAlbumPhotoUrl('');
      setNewAlbumPhotoCaption('');
    } else if (target.kind === 'documents') {
      const it = target.item;
      setDocTitle(it.title);
      setDocCategory(it.category);
      setDocDesc(it.description);
      setDocFileType(it.fileType);
      setDocFileSize(it.fileSize);
      setDocUrl(it.downloadUrl);
      setDocUploadDate(it.uploadDate);
      setDocUploaderName(it.uploaderName);
    } else if (target.kind === 'sections') {
      const payload = target.item.payload || {};
      setSecEntries(
        Object.entries(payload).map(([key, val]) => ({
          key,
          value: typeof val === 'string' ? val : JSON.stringify(val),
        }))
      );
    }
  };

  // Khi quản trị viên bấm "Chỉnh sửa" từ thẻ công khai của một bài giáo viên,
  // tự động mở ngay trình biên tập đa phương tiện đầy đủ cho đúng bản ghi đó.
  useEffect(() => {
    if (!initialEditTarget || !bundle) return;
    if (initialEditTarget.kind === 'news') {
      const found = bundle.newsItems.find((x) => x.id === initialEditTarget.id);
      if (found) {
        setSectionFilter('news');
        openEditor({ kind: 'news', item: found });
        onConsumeInitialEditTarget?.();
      }
    } else if (initialEditTarget.kind === 'activities') {
      const found = bundle.activityItems.find((x) => x.id === initialEditTarget.id);
      if (found) {
        setSectionFilter('activities');
        openEditor({ kind: 'activities', item: found });
        onConsumeInitialEditTarget?.();
      }
    } else if (initialEditTarget.kind === 'gallery') {
      const found = bundle.galleryItems.find((x) => x.id === initialEditTarget.id);
      if (found) {
        setSectionFilter('gallery');
        openEditor({ kind: 'gallery', item: found });
        onConsumeInitialEditTarget?.();
      }
    } else if (initialEditTarget.kind === 'documents') {
      const found = bundle.documentItems.find((x) => x.id === initialEditTarget.id);
      if (found) {
        setSectionFilter('documents');
        openEditor({ kind: 'documents', item: found });
        onConsumeInitialEditTarget?.();
      }
    }
  }, [initialEditTarget, bundle, onConsumeInitialEditTarget]);

  const handleAddAlbumPhoto = () => {
    const url = newAlbumPhotoUrl.trim();
    if (!url) return;

    if (newAlbumItemType === 'video') {
      const built = buildVideoAttachmentFromUrl(url, {
        title: newAlbumPhotoCaption.trim() || undefined,
        caption: newAlbumPhotoCaption.trim() || undefined,
      });
      if (!built.valid || !built.video) {
        setModalError(`Liên kết video thêm vào album không hợp lệ: ${built.error}`);
        return;
      }
      setModalError(null);
      const poster = resolveSafePosterForVideos('', [built.video]);
      setGalAlbumPhotos((prev) => [
        ...prev,
        {
          id: `av-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          mediaType: 'video',
          imageUrl: poster,
          videoUrl: built.video!.canonicalUrl,
          video: built.video,
          title: newAlbumPhotoCaption.trim() || `Video ${built.video!.platformLabel}`,
          caption: newAlbumPhotoCaption.trim() || undefined,
        },
      ]);
      if (!galImageUrl.trim()) {
        setGalImageUrl(poster);
      }
      setNewAlbumPhotoUrl('');
      setNewAlbumPhotoCaption('');
      return;
    }

    const check = validateHttpsImageUrl(url);
    if (!check.valid) {
      setModalError(`URL ảnh thêm vào album không hợp lệ: ${check.error || 'Chỉ chấp nhận đường dẫn https://'}`);
      return;
    }
    setModalError(null);
    const safeUrl = check.normalizedUrl || url;
    setGalAlbumPhotos((prev) => [
      ...prev,
      {
        id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'image',
        imageUrl: safeUrl,
        caption: newAlbumPhotoCaption.trim() || undefined,
      },
    ]);
    if (!galImageUrl.trim()) {
      setGalImageUrl(safeUrl);
    }
    setNewAlbumPhotoUrl('');
    setNewAlbumPhotoCaption('');
  };

  const moveAlbumPhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= galAlbumPhotos.length) return;
    setGalAlbumPhotos((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const validateCurrentModalForm = (): string | null => {
    if (!editingTarget) return 'Không xác định được bài viết cần chỉnh sửa.';
    if (editingTarget.kind === 'news') {
      if (!newsTitle.trim()) return 'Vui lòng nhập tiêu đề bài viết.';
      const hasBody =
        newsBlocks.some((b) => {
          if (b.type === 'paragraph' || b.type === 'subheading') return b.text.trim().length > 0;
          if (b.type === 'list') return b.items.some((x) => x.trim().length > 0);
          if (b.type === 'image') return Boolean(b.imageUrl.trim());
          if (b.type === 'video') return Boolean(b.video);
          return false;
        }) || newsContent.trim().length > 0;
      if (!hasBody) return 'Vui lòng nhập nội dung chi tiết (đoạn văn, hình ảnh hoặc video).';
      const hasAnyVideo = getAllVideosFromArticle({ blocks: newsBlocks }).length > 0;
      if (newsImageUrl.trim() || !hasAnyVideo) {
        const imgCheck = validateHttpsImageUrl(newsImageUrl);
        if (!imgCheck.valid) return `URL ảnh bìa không hợp lệ: ${imgCheck.error}`;
      }
      if (newsExternalUrl.trim()) {
        const extCheck = validateDocumentUrl(newsExternalUrl.trim());
        if (!extCheck.valid) return `Link bài báo gốc không hợp lệ: ${extCheck.error}`;
      }
      return null;
    }
    if (editingTarget.kind === 'activities') {
      if (!actTitle.trim()) return 'Vui lòng nhập tiêu đề hoạt động.';
      if (!actDesc.trim()) return 'Vui lòng nhập mô tả ngắn cho hoạt động.';
      if (actVideoUrl.trim()) {
        const vidCheck = parseVideoUrl(actVideoUrl.trim());
        if (!vidCheck.valid) return `Liên kết video không hợp lệ: ${vidCheck.error}`;
      }
      const hasAnyVideo =
        Boolean(actVideoUrl.trim()) || getAllVideosFromArticle({ blocks: actBlocks }).length > 0;
      if (actImageUrl.trim() || !hasAnyVideo) {
        const imgCheck = validateHttpsImageUrl(actImageUrl);
        if (!imgCheck.valid) return `URL ảnh bìa hoạt động không hợp lệ: ${imgCheck.error}`;
      }
      const extraLines = actExtraImagesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const line of extraLines) {
        const lineCheck = validateHttpsImageUrl(line);
        if (!lineCheck.valid) {
          return `Ảnh phụ không hợp lệ (${line.slice(0, 60)}): ${lineCheck.error}`;
        }
      }
      return null;
    }
    if (editingTarget.kind === 'gallery') {
      if (!galTitle.trim()) {
        return `Vui lòng nhập tiêu đề ${editingTarget.item.itemType === 'album' ? 'Album' : galMediaType === 'video' ? 'Video' : 'Hình ảnh'}.`;
      }
      if (editingTarget.item.itemType === 'photo' && galMediaType === 'video') {
        const vidCheck = parseVideoUrl(galVideoUrl.trim());
        if (!vidCheck.valid) return `Liên kết video không hợp lệ: ${vidCheck.error}`;
        if (galImageUrl.trim()) {
          const imgCheck = validateHttpsImageUrl(galImageUrl);
          if (!imgCheck.valid) return `URL ảnh đại diện video không hợp lệ: ${imgCheck.error}`;
        }
        return null;
      }
      const imgCheck = validateHttpsImageUrl(galImageUrl);
      if (!imgCheck.valid) return `URL ảnh đại diện không hợp lệ: ${imgCheck.error}`;
      if (editingTarget.item.itemType === 'album') {
        if (galAlbumPhotos.length === 0) {
          return 'Album cần có ít nhất 1 ảnh hoặc video hợp lệ bên trong.';
        }
        for (const p of galAlbumPhotos) {
          if (p.mediaType === 'video' || p.video || p.videoUrl) {
            const vCheck = parseVideoUrl(p.videoUrl || p.video?.url || p.video?.canonicalUrl || '');
            if (!vCheck.valid) return `Một video trong album không hợp lệ: ${vCheck.error}`;
          } else {
            const pCheck = validateHttpsImageUrl(p.imageUrl);
            if (!pCheck.valid) {
              return `Một ảnh trong album có URL không hợp lệ (${p.imageUrl.slice(0, 60)}): ${pCheck.error}`;
            }
          }
        }
      }
      return null;
    }
    if (editingTarget.kind === 'documents') {
      if (!docTitle.trim()) return 'Vui lòng nhập tên tài liệu.';
      if (!docDesc.trim()) return 'Vui lòng nhập mô tả tài liệu.';
      const urlCheck = validateDocumentUrl(docUrl);
      if (!urlCheck.valid) return `Đường dẫn tài liệu không hợp lệ: ${urlCheck.error}`;
      return null;
    }
    if (editingTarget.kind === 'sections') {
      const hasAny = secEntries.some((entry) => entry.key.trim().length > 0 && entry.value.trim().length > 0);
      if (!hasAny) return 'Vui lòng nhập ít nhất một nội dung cho mục công khai này.';
      return null;
    }
    return null;
  };

  const handleSaveEdit = async () => {
    if (!editingTarget || saving) return;

    const validationError = validateCurrentModalForm();
    if (validationError) {
      setModalError(validationError);
      modalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSaving(true);
    setModalError(null);
    setBanner(null);

    try {
      const targetMeta = getEditingTargetMeta(editingTarget);
      let savedTitle = targetMeta.originalTitle;

      if (editingTarget.kind === 'news') {
        const catMeta = NEWS_CATEGORIES.find((c) => c.id === newsCategory);
        const cleanPlain = extractPlainTextFromArticle({
          content: newsContent,
          blocks: newsBlocks,
        });
        const verifiedDoc = await saveEditorialNewsItem(
          {
            title: newsTitle,
            category: newsCategory,
            categoryLabel: catMeta?.label || 'Tin Tức Nhà Trường',
            summary: newsSummary,
            content: cleanPlain,
            blocks: newsBlocks,
            date: newsDate,
            author: newsAuthor,
            imageUrl: newsImageUrl,
            isFeatured: newsFeatured,
            isExternalLink: Boolean(newsExternalUrl.trim()),
            externalUrl: newsExternalUrl.trim() || undefined,
            sourceName: newsSourceName.trim() || undefined,
            status: editStatus,
          },
          editingTarget.item,
          actorOptions
        );
        savedTitle = verifiedDoc.title;
      } else if (editingTarget.kind === 'activities') {
        const normalizedActCategory = normalizeActivityCategorySlug(actCategory);
        const canonicalActLabel = getCanonicalActivityCategoryLabel(normalizedActCategory);
        const extraImages = actExtraImagesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        const cleanPlain = extractPlainTextFromArticle({
          content: actContent,
          blocks: actBlocks,
        });
        const verifiedDoc = await saveEditorialActivityItem(
          {
            title: actTitle,
            category: normalizedActCategory,
            categoryLabel: canonicalActLabel,
            date: actDate,
            description: actDesc,
            content: cleanPlain,
            blocks: actBlocks,
            imageUrl: actImageUrl,
            images: extraImages,
            videoUrl: actVideoUrl.trim() || undefined,
            highlight: actHighlight,
            status: editStatus,
          },
          editingTarget.item,
          actorOptions
        );
        savedTitle = verifiedDoc.title;
      } else if (editingTarget.kind === 'gallery') {
        const verifiedDoc = await saveEditorialGalleryItem(
          {
            itemType: editingTarget.item.itemType,
            mediaType: editingTarget.item.itemType === 'photo' ? galMediaType : undefined,
            videoUrl:
              editingTarget.item.itemType === 'photo' && galMediaType === 'video'
                ? galVideoUrl.trim()
                : undefined,
            title: galTitle,
            category: galCategory,
            date: galDate,
            imageUrl: galImageUrl,
            caption: galCaption,
            photos: editingTarget.item.itemType === 'album' ? galAlbumPhotos : undefined,
            status: editStatus,
          },
          editingTarget.item,
          actorOptions
        );
        savedTitle = verifiedDoc.title;
      } else if (editingTarget.kind === 'documents') {
        const catMeta = DOC_CATEGORIES.find((c) => c.id === docCategory);
        const verifiedDoc = await saveEditorialDocumentItem(
          {
            title: docTitle,
            category: docCategory,
            categoryLabel: catMeta?.label || 'Giáo Án & Phân Phối',
            description: docDesc,
            fileType: docFileType,
            fileSize: docFileSize,
            downloadUrl: docUrl,
            uploadDate: docUploadDate,
            uploaderName: docUploaderName,
            status: editStatus,
          },
          editingTarget.item,
          actorOptions
        );
        savedTitle = verifiedDoc.title;
      } else if (editingTarget.kind === 'sections') {
        const nextPayload: Record<string, unknown> = {};
        for (const entry of secEntries) {
          if (entry.key.trim()) {
            nextPayload[entry.key.trim()] = entry.value.trim();
          }
        }
        await saveEditorialSectionContent(
          editingTarget.item.sectionId,
          nextPayload,
          editStatus,
          editingTarget.item,
          actorOptions
        );
        savedTitle = `Mục ${editingTarget.item.sectionId}`;
      }

      // Đọc lại toàn bộ danh sách từ Cloud Firestore & đồng bộ ngay giao diện website công khai
      // Chỉ đóng Modal và báo thành công SAU KHI cả xác minh Firestore và tải lại state đều thành công
      await loadAllEditorialPosts();
      await onGranularContentMutated();

      setEditingTarget(null);
      setModalError(null);
      setBanner({
        type: 'success',
        text: `Đã lưu thành công và xác minh trực tiếp bản ghi gốc "${savedTitle}" (${targetMeta.collectionName}/${targetMeta.docId}) trên Cloud Firestore. Tác giả gốc được giữ nguyên và website công khai đã cập nhật ngay.`,
      });
    } catch (err: any) {
      // Giữ nguyên Modal mở và bảo toàn toàn bộ dữ liệu người dùng vừa nhập để tránh mất công biên tập
      const errorMsg =
        err?.message ||
        'Không thể lưu chỉnh sửa lên Cloud Firestore. Vui lòng kiểm tra kết nối mạng và quyền quản trị.';
      setModalError(errorMsg);
      modalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleHighlight = async (target: EditingTarget) => {
    if (saving || quickPinKey) return;
    if (target.kind !== 'news' && target.kind !== 'activities') return;
    const key = `${target.kind}:${target.item.id}`;
    setQuickPinKey(key);
    setBanner(null);
    try {
      if (target.kind === 'news') {
        const nextFeatured = !target.item.isFeatured;
        await saveEditorialNewsItem(
          {
            title: target.item.title,
            category: target.item.category,
            categoryLabel: target.item.categoryLabel,
            summary: target.item.summary,
            content: target.item.content,
            date: target.item.date,
            author: target.item.author,
            imageUrl: target.item.imageUrl,
            isFeatured: nextFeatured,
            isExternalLink: target.item.isExternalLink,
            externalUrl: target.item.externalUrl,
            sourceName: target.item.sourceName,
            status: target.item.status,
          },
          target.item,
          actorOptions
        );
        await loadAllEditorialPosts();
        await onGranularContentMutated();
        setBanner({
          type: 'success',
          text: nextFeatured
            ? `Đã ghim nổi bật tin "${target.item.title}" và xác minh trên Cloud Firestore.`
            : `Đã bỏ ghim nổi bật tin "${target.item.title}" và xác minh trên Cloud Firestore.`,
        });
      } else {
        const nextHighlight = !target.item.highlight;
        await saveEditorialActivityItem(
          {
            title: target.item.title,
            category: target.item.category,
            categoryLabel: target.item.categoryLabel,
            date: target.item.date,
            description: target.item.description,
            content: target.item.content,
            imageUrl: target.item.imageUrl,
            images: target.item.images,
            videoUrl: target.item.videoUrl,
            highlight: nextHighlight,
            status: target.item.status,
          },
          target.item,
          actorOptions
        );
        await loadAllEditorialPosts();
        await onGranularContentMutated();
        setBanner({
          type: 'success',
          text: nextHighlight
            ? `Đã đánh dấu nổi bật hoạt động "${target.item.title}" và xác minh trên Cloud Firestore.`
            : `Đã bỏ đánh dấu nổi bật hoạt động "${target.item.title}" và xác minh trên Cloud Firestore.`,
        });
      }
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Không thể cập nhật trạng thái ghim nổi bật trên Cloud Firestore.',
      });
    } finally {
      setQuickPinKey(null);
    }
  };

  const handleDeleteTarget = async (target: EditingTarget) => {
    setSaving(true);
    setBanner(null);
    try {
      let label = '';
      if (target.kind === 'news') {
        label = target.item.title;
        await deleteEditorialNewsItem(target.item, actorOptions);
      } else if (target.kind === 'activities') {
        label = target.item.title;
        await deleteEditorialActivityItem(target.item, actorOptions);
      } else if (target.kind === 'gallery') {
        label = target.item.title;
        await deleteEditorialGalleryItem(target.item, actorOptions);
      } else if (target.kind === 'documents') {
        label = target.item.title;
        await deleteEditorialDocumentItem(target.item, actorOptions);
      } else if (target.kind === 'sections') {
        label = `Mục ${target.item.sectionId}`;
        await deleteEditorialSectionContent(target.item.sectionId, actorOptions);
      }
      setConfirmDeleteKey(null);
      if (editingTarget && editingTarget.kind === target.kind) {
        const curId = editingTarget.kind === 'sections' ? editingTarget.item.sectionId : editingTarget.item.id;
        const delId = target.kind === 'sections' ? target.item.sectionId : target.item.id;
        if (curId === delId) {
          setEditingTarget(null);
          setModalError(null);
        }
      }
      await loadAllEditorialPosts();
      await onGranularContentMutated();
      setBanner({
        type: 'success',
        text: `Đã xóa "${label}" khỏi Firestore và cập nhật ngay lên website công khai.`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Không thể xóa bản ghi khỏi Cloud Firestore.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Non-destructive duplicate ID detection between legacy siteData/publicContent and granular Firestore collections
  const duplicateConflicts = useMemo(
    () => detectDuplicateEditorialIds(legacyContent, bundle),
    [legacyContent, bundle]
  );

  const duplicateConflictSet = useMemo(
    () => new Set(duplicateConflicts.map((c) => `${c.collectionName}/${c.id}`)),
    [duplicateConflicts]
  );

  // Unified filtered rows
  const counts = {
    news: bundle.newsItems.length,
    activities: bundle.activityItems.length,
    gallery: bundle.galleryItems.length,
    documents: bundle.documentItems.length,
    sections: bundle.sectionContents.length,
    all:
      bundle.newsItems.length +
      bundle.activityItems.length +
      bundle.galleryItems.length +
      bundle.documentItems.length +
      bundle.sectionContents.length,
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const unifiedRows = useMemo(() => {
    type RowItem = {
      key: string;
      kind: Exclude<EditorialSectionFilter, 'all'>;
      collectionName: string;
      badgeLabel: string;
      categoryLabel: string;
      id: string;
      title: string;
      excerpt: string;
      imageUrl?: string;
      externalLink?: string;
      dateLabel: string;
      authorDisplay: string;
      authorEmail: string;
      authorUid: string;
      createdAt: string;
      updatedByEmail?: string;
      updatedAt: string;
      lastLogId?: string;
      isPinned?: boolean;
      status: PublishStatus;
      hasLegacyDuplicate: boolean;
      target: EditingTarget;
    };

    const rows: RowItem[] = [];

    if (sectionFilter === 'all' || sectionFilter === 'news') {
      for (const item of bundle.newsItems) {
        const videoCount = getAllVideosFromArticle(item).length;
        const cleanExcerpt =
          item.summary || extractPlainTextFromArticle(item).slice(0, 140);
        rows.push({
          key: `news:${item.id}`,
          kind: 'news',
          collectionName: 'newsItems',
          badgeLabel: videoCount > 0 ? `Tin tức (${videoCount} Video)` : 'Tin tức',
          categoryLabel: item.categoryLabel || item.category,
          id: item.id,
          title: item.title,
          excerpt: cleanExcerpt,
          imageUrl: item.imageUrl,
          dateLabel: item.date,
          authorDisplay: item.author || item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          createdAt: item.createdAt,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          lastLogId: item.lastLogId,
          isPinned: Boolean(item.isFeatured),
          status: item.status,
          hasLegacyDuplicate: duplicateConflictSet.has(`newsItems/${item.id}`),
          target: { kind: 'news', item },
        });
      }
    }

    if (sectionFilter === 'all' || sectionFilter === 'activities') {
      for (const item of bundle.activityItems) {
        const videoCount = getAllVideosFromArticle(item).length;
        const mismatch = detectCategoryLabelMismatch(item);
        const canonicalCatLabel = getCanonicalActivityCategoryLabel(item.category);
        rows.push({
          key: `activities:${item.id}`,
          kind: 'activities',
          collectionName: 'activityItems',
          badgeLabel: videoCount > 0 ? `Hoạt động (${videoCount} Video)` : 'Hoạt động',
          categoryLabel: mismatch.hasMismatch
            ? `${canonicalCatLabel} (lệch nhãn cũ: ${mismatch.storedLabel})`
            : canonicalCatLabel,
          id: item.id,
          title: item.title,
          excerpt: item.description,
          imageUrl: item.imageUrl,
          dateLabel: item.date,
          authorDisplay: item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          createdAt: item.createdAt,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          lastLogId: item.lastLogId,
          isPinned: Boolean(item.highlight),
          status: item.status,
          hasLegacyDuplicate: duplicateConflictSet.has(`activityItems/${item.id}`),
          target: { kind: 'activities', item },
        });
      }
    }

    if (sectionFilter === 'all' || sectionFilter === 'gallery') {
      for (const item of bundle.galleryItems) {
        const isStandaloneVid =
          item.itemType === 'photo' && (item.mediaType === 'video' || Boolean(item.video || item.videoUrl));
        const albumVideos =
          item.itemType === 'album'
            ? (item.photos || []).filter((p) => p.mediaType === 'video' || Boolean(p.video || p.videoUrl)).length
            : 0;
        rows.push({
          key: `gallery:${item.id}`,
          kind: 'gallery',
          collectionName: 'galleryItems',
          badgeLabel:
            item.itemType === 'album'
              ? albumVideos > 0
                ? 'Album ảnh & video'
                : 'Album ảnh'
              : isStandaloneVid
              ? `Video (${item.video?.platformLabel || 'Đa nền tảng'})`
              : 'Thư viện ảnh',
          categoryLabel:
            GALLERY_CATEGORIES.find((c) => c.id === item.category)?.label || item.category,
          id: item.id,
          title: item.title,
          excerpt:
            item.itemType === 'album'
              ? `${item.photos?.length || 0} mục${albumVideos > 0 ? ` (${albumVideos} video)` : ''} • ${item.caption || 'Không có mô tả'}`
              : isStandaloneVid
              ? `${item.video?.platformLabel || 'Video'} • ${item.caption || item.videoUrl || ''}`
              : item.caption || 'Ảnh thư viện',
          imageUrl: item.imageUrl,
          dateLabel: item.date,
          authorDisplay: item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          createdAt: item.createdAt,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          lastLogId: item.lastLogId,
          status: item.status,
          hasLegacyDuplicate: duplicateConflictSet.has(`galleryItems/${item.id}`),
          target: { kind: 'gallery', item },
        });
      }
    }

    if (sectionFilter === 'all' || sectionFilter === 'documents') {
      for (const item of bundle.documentItems) {
        rows.push({
          key: `documents:${item.id}`,
          kind: 'documents',
          collectionName: 'documentItems',
          badgeLabel: 'Kho tài liệu',
          categoryLabel: `${item.categoryLabel} (${item.fileType})`,
          id: item.id,
          title: item.title,
          excerpt: item.description,
          externalLink: item.downloadUrl,
          dateLabel: item.uploadDate,
          authorDisplay: item.uploaderName || item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          createdAt: item.createdAt,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          lastLogId: item.lastLogId,
          status: item.status,
          hasLegacyDuplicate: duplicateConflictSet.has(`documentItems/${item.id}`),
          target: { kind: 'documents', item },
        });
      }
    }

    if (sectionFilter === 'all' || sectionFilter === 'sections') {
      for (const item of bundle.sectionContents) {
        const secDef = MAIN_SECTION_SCOPES.find((s) => s.key === item.sectionId);
        const previewText = Object.entries(item.payload || {})
          .map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`)
          .join(' • ');
        rows.push({
          key: `sections:${item.sectionId}`,
          kind: 'sections',
          collectionName: 'sectionContents',
          badgeLabel: 'Mục công khai',
          categoryLabel: secDef?.label || item.sectionId,
          id: item.sectionId,
          title: `Nội dung biên tập: ${secDef?.label || item.sectionId}`,
          excerpt: previewText || 'Không có trường dữ liệu',
          dateLabel: formatShortIso(item.updatedAt),
          authorDisplay: item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          createdAt: item.createdAt,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          lastLogId: item.lastLogId,
          status: item.status,
          hasLegacyDuplicate: false,
          target: { kind: 'sections', item },
        });
      }
    }

    return rows
      .filter((row) => (statusFilter === 'all' ? true : row.status === statusFilter))
      .filter((row) => {
        if (!normalizedQuery) return true;
        return (
          row.title.toLowerCase().includes(normalizedQuery) ||
          row.id.toLowerCase().includes(normalizedQuery) ||
          row.authorEmail.toLowerCase().includes(normalizedQuery) ||
          row.authorDisplay.toLowerCase().includes(normalizedQuery) ||
          row.categoryLabel.toLowerCase().includes(normalizedQuery) ||
          row.collectionName.toLowerCase().includes(normalizedQuery)
        );
      })
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [bundle, sectionFilter, statusFilter, normalizedQuery, duplicateConflictSet]);

  // Inline live URL validation hints inside the Modal
  const liveImageCheck = useMemo(() => {
    if (!editingTarget) return null;
    if (editingTarget.kind === 'news') return validateHttpsImageUrl(newsImageUrl);
    if (editingTarget.kind === 'activities') return validateHttpsImageUrl(actImageUrl);
    if (editingTarget.kind === 'gallery') return validateHttpsImageUrl(galImageUrl);
    return null;
  }, [editingTarget, newsImageUrl, actImageUrl, galImageUrl]);

  const liveDocUrlCheck = useMemo(() => {
    if (!editingTarget || editingTarget.kind !== 'documents') return null;
    return validateDocumentUrl(docUrl);
  }, [editingTarget, docUrl]);

  const liveActVideoCheck = useMemo(() => {
    if (!editingTarget || editingTarget.kind !== 'activities' || !actVideoUrl.trim()) return null;
    return parseVideoUrl(actVideoUrl.trim());
  }, [editingTarget, actVideoUrl]);

  if (isPreviewMode) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-xs text-amber-900 space-y-2">
        <div className="font-extrabold text-sm flex items-center gap-2 text-amber-950">
          <AlertCircle className="w-4 h-4 text-amber-700" />
          <span>Chế độ Xem Trước (AI Studio)</span>
        </div>
        <p className="leading-relaxed">
          Quản trị bài đăng giáo viên kết nối trực tiếp 5 collection Cloud Firestore (
          <code className="bg-amber-100 px-1 rounded">newsItems</code>,{' '}
          <code className="bg-amber-100 px-1 rounded">activityItems</code>,{' '}
          <code className="bg-amber-100 px-1 rounded">galleryItems</code>,{' '}
          <code className="bg-amber-100 px-1 rounded">documentItems</code>,{' '}
          <code className="bg-amber-100 px-1 rounded">sectionContents</code>). Vui lòng đăng nhập Firebase Authentication trên website chính để chỉnh sửa bài đăng giáo viên.
        </p>
      </div>
    );
  }

  // =================== PORTAL MODAL EDITOR ===================
  const renderEditPortalModal = () => {
    if (!editingTarget || typeof document === 'undefined') return null;
    const meta = getEditingTargetMeta(editingTarget);
    const hasLegacyDup = duplicateConflictSet.has(`${meta.collectionName}/${meta.docId}`);

    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="editorial-edit-modal-title"
        className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-xs"
      >
        <div className="bg-white rounded-2xl shadow-2xl border border-emerald-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
          {/* Sticky Modal Header */}
          <div className="bg-emerald-950 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-400 shrink-0" />
                <h2
                  id="editorial-edit-modal-title"
                  className="text-sm sm:text-base font-black tracking-wide uppercase truncate"
                >
                  CHỈNH SỬA BÀI ĐĂNG GIÁO VIÊN
                </h2>
              </div>
              <p className="text-[11px] text-emerald-200 truncate mt-0.5">
                Cập nhật trực tiếp bản ghi gốc trên Cloud Firestore &amp; xác minh đối chiếu sau khi lưu
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={closeEditorModal}
              aria-label="Đóng cửa sổ chỉnh sửa"
              title={saving ? 'Đang lưu, vui lòng đợi...' : 'Đóng (Esc)'}
              className="p-1.5 rounded-xl bg-emerald-900/80 hover:bg-emerald-800 text-emerald-100 hover:text-white cursor-pointer disabled:opacity-40 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Modal Body */}
          <div
            ref={modalBodyRef}
            className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 bg-slate-50/40"
          >
            {/* Error Banner INSIDE Modal (never closes modal or clears user edits) */}
            {modalError && (
              <div
                role="alert"
                className="bg-red-50 border-2 border-red-300 rounded-xl p-3 text-xs text-red-900 flex items-start gap-2 shadow-2xs"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-0.5">
                  <div className="font-extrabold text-red-950">
                    Chưa lưu được thay đổi lên Cloud Firestore
                  </div>
                  <p className="leading-relaxed">{modalError}</p>
                  <p className="text-[11px] text-red-700">
                    Nội dung bạn vừa chỉnh sửa vẫn được giữ nguyên trong biểu mẫu để bạn kiểm tra và thử lưu lại.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalError(null)}
                  className="text-red-400 hover:text-red-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Metadata Header Summary */}
            <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-emerald-950 text-sm leading-snug">
                  {meta.originalTitle}
                </div>
                <span
                  className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                    editingTarget.item.status === 'published'
                      ? 'bg-sky-100 text-sky-900 border border-sky-200'
                      : 'bg-amber-100 text-amber-950 border border-amber-300'
                  }`}
                >
                  {editingTarget.item.status === 'published' ? 'Đang công khai' : 'Bản nháp'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-700 pt-1 border-t border-emerald-200/70">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-500">Mã bản ghi:</span>
                  <code className="font-mono bg-white border border-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded">
                    {meta.collectionName}/{meta.docId}
                  </code>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-500">Danh mục:</span>
                  <span className="font-semibold text-slate-900">{meta.categoryLabel}</span>
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-2">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>
                    Tác giả gốc (được bảo toàn):{' '}
                    <strong className="text-emerald-950">
                      {editingTarget.item.authorEmail || 'Không rõ'}
                    </strong>
                    <span className="text-[10px] font-mono text-slate-500 ml-1">
                      (UID: {editingTarget.item.authorUid || '—'})
                    </span>
                    {editingTarget.item.createdAt && (
                      <span className="text-[10px] text-slate-500 ml-1.5">
                        • Đăng lúc {formatShortIso(editingTarget.item.createdAt)}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-2">
                  <History className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>
                    Người chỉnh sửa gần nhất:{' '}
                    {editingTarget.item.updatedByEmail ? (
                      <>
                        <strong className="text-slate-900">{editingTarget.item.updatedByEmail}</strong>
                        {editingTarget.item.updatedAt && (
                          <span className="text-slate-500 ml-1">
                            ({formatShortIso(editingTarget.item.updatedAt)})
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-500 italic">Chưa có chỉnh sửa sau khi đăng</span>
                    )}
                    {editingTarget.item.lastLogId && (
                      <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                        [Log: {editingTarget.item.lastLogId}]
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {hasLegacyDup && (
                <div className="bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5 text-[11px] text-amber-950 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Lưu ý: ID <code className="font-mono font-bold">{meta.docId}</code> cũng tồn tại trong dữ liệu cũ{' '}
                    <code className="font-mono">siteData/publicContent</code>. Website ưu tiên hiển thị bản ghi tại{' '}
                    <code className="font-mono">{meta.collectionName}/{meta.docId}</code>. Chỉnh sửa tại đây sẽ cập nhật đúng nguồn hiển thị mà không xóa bản ghi cũ.
                  </span>
                </div>
              )}
            </div>

            {/* 1. NEWS EDITOR */}
            {editingTarget.kind === 'news' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-slate-200 rounded-xl p-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tiêu đề bài viết *
                  </label>
                  <input
                    type="text"
                    value={newsTitle}
                    onChange={(e) => setNewsTitle(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Chuyên mục</label>
                  <select
                    value={newsCategory}
                    onChange={(e) => setNewsCategory(e.target.value as FirestoreNewsItem['category'])}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {NEWS_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ngày đăng hiển thị
                  </label>
                  <input
                    type="text"
                    value={newsDate}
                    onChange={(e) => setNewsDate(e.target.value)}
                    disabled={saving}
                    placeholder="VD: 15/10/2026"
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tên tác giả hiển thị
                  </label>
                  <input
                    type="text"
                    value={newsAuthor}
                    onChange={(e) => setNewsAuthor(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Trạng thái xuất bản
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  >
                    <option value="published">Công khai trên website</option>
                    <option value="draft">Bản nháp (ẩn khỏi trang công khai)</option>
                  </select>
                </div>

                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    URL ảnh bìa ImageKit.io (https://...) *
                  </label>
                  <input
                    type="url"
                    value={newsImageUrl}
                    onChange={(e) => setNewsImageUrl(e.target.value)}
                    disabled={saving}
                    placeholder="https://ik.imagekit.io/..."
                    className={`w-full border rounded-xl px-3 py-2 text-xs font-mono bg-white ${
                      liveImageCheck && !liveImageCheck.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {liveImageCheck && !liveImageCheck.valid && (
                    <p className="text-[11px] font-semibold text-red-700">{liveImageCheck.error}</p>
                  )}
                  <ImageUrlPreview url={newsImageUrl} aspectClass="h-44" compact />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tóm tắt ngắn</label>
                  <textarea
                    rows={2}
                    value={newsSummary}
                    onChange={(e) => setNewsSummary(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Nội dung chi tiết đa phương tiện (Văn bản, Hình ảnh ImageKit, Video đa nền tảng) *
                  </label>
                  <MultimediaArticleEditor
                    blocks={newsBlocks}
                    onChangeBlocks={setNewsBlocks}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Link bài báo gốc (tùy chọn)
                  </label>
                  <input
                    type="url"
                    value={newsExternalUrl}
                    onChange={(e) => setNewsExternalUrl(e.target.value)}
                    disabled={saving}
                    placeholder="https://..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tên nguồn báo (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={newsSourceName}
                    onChange={(e) => setNewsSourceName(e.target.value)}
                    disabled={saving}
                    placeholder="Báo Đắk Lắk, GD&TĐ..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div className="sm:col-span-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newsFeatured}
                      onChange={(e) => setNewsFeatured(e.target.checked)}
                      disabled={saving}
                      className="rounded text-amber-600"
                    />
                    <span>Ghim nổi bật lên Trang Chủ</span>
                  </label>
                </div>
              </div>
            )}

            {/* 2. ACTIVITY EDITOR */}
            {editingTarget.kind === 'activities' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-slate-200 rounded-xl p-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tiêu đề hoạt động *
                  </label>
                  <input
                    type="text"
                    value={actTitle}
                    onChange={(e) => setActTitle(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Danh mục hoạt động
                  </label>
                  <select
                    value={actCategory}
                    onChange={(e) => setActCategory(e.target.value as ActivityCategorySlug)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {ACTIVITY_SUB_SCOPES.map((s) => (
                      <option key={s.key} value={s.categorySlug}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ngày tổ chức</label>
                  <input
                    type="text"
                    value={actDate}
                    onChange={(e) => setActDate(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Trạng thái xuất bản
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  >
                    <option value="published">Công khai trên website</option>
                    <option value="draft">Bản nháp (ẩn khỏi trang công khai)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Video nổi bật đa nền tảng (tùy chọn — YouTube, Shorts, TikTok, Facebook, Vimeo, Drive)
                  </label>
                  <input
                    type="url"
                    value={actVideoUrl}
                    onChange={(e) => setActVideoUrl(e.target.value)}
                    disabled={saving}
                    placeholder="Dán URL video HTTPS..."
                    className={`w-full border rounded-xl px-3 py-2 text-xs font-mono bg-white ${
                      liveActVideoCheck && !liveActVideoCheck.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {liveActVideoCheck && !liveActVideoCheck.valid && (
                    <p className="text-[11px] font-semibold text-red-700 mt-1">
                      {liveActVideoCheck.error}
                    </p>
                  )}
                  {liveActVideoCheck?.valid && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1">
                      ✓ Đã nhận diện: {liveActVideoCheck.platformLabel} ({liveActVideoCheck.aspectRatio})
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    URL ảnh bìa ImageKit.io (https://... — có thể bỏ trống nếu có video)
                  </label>
                  <input
                    type="url"
                    value={actImageUrl}
                    onChange={(e) => setActImageUrl(e.target.value)}
                    disabled={saving}
                    className={`w-full border rounded-xl px-3 py-2 text-xs font-mono bg-white ${
                      actImageUrl.trim() && liveImageCheck && !liveImageCheck.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {actImageUrl.trim() && liveImageCheck && !liveImageCheck.valid && (
                    <p className="text-[11px] font-semibold text-red-700">{liveImageCheck.error}</p>
                  )}
                  <ImageUrlPreview url={actImageUrl} aspectClass="h-44" compact />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Mô tả ngắn *</label>
                  <textarea
                    rows={2}
                    value={actDesc}
                    onChange={(e) => setActDesc(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Nội dung chi tiết đa phương tiện (Ảnh ImageKit, Video đa nền tảng, Văn bản)
                  </label>
                  <MultimediaArticleEditor
                    blocks={actBlocks}
                    onChangeBlocks={setActBlocks}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Danh sách URL ảnh phụ (mỗi dòng 1 link ImageKit HTTPS)
                  </label>
                  <textarea
                    rows={3}
                    value={actExtraImagesText}
                    onChange={(e) => setActExtraImagesText(e.target.value)}
                    disabled={saving}
                    placeholder="https://ik.imagekit.io/..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                  />
                </div>

                <div className="sm:col-span-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={actHighlight}
                      onChange={(e) => setActHighlight(e.target.checked)}
                      disabled={saving}
                      className="rounded text-amber-600"
                    />
                    <span>Đánh dấu hoạt động nổi bật</span>
                  </label>
                </div>
              </div>
            )}

            {/* 3. GALLERY EDITOR */}
            {editingTarget.kind === 'gallery' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-slate-200 rounded-xl p-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tiêu đề {editingTarget.item.itemType === 'album' ? 'Album ảnh' : 'Hình ảnh'} *
                  </label>
                  <input
                    type="text"
                    value={galTitle}
                    onChange={(e) => setGalTitle(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Danh mục thư viện
                  </label>
                  <select
                    value={galCategory}
                    onChange={(e) => setGalCategory(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {GALLERY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ngày chụp / Ngày đăng
                  </label>
                  <input
                    type="text"
                    value={galDate}
                    onChange={(e) => setGalDate(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Trạng thái xuất bản
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  >
                    <option value="published">Công khai trên website</option>
                    <option value="draft">Bản nháp (ẩn khỏi trang công khai)</option>
                  </select>
                </div>

                {editingTarget.item.itemType === 'photo' && (
                  <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                    <span className="text-xs font-bold text-slate-700">Loại nội dung:</span>
                    <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-xs font-bold">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setGalMediaType('image')}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                          galMediaType === 'image' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Ảnh đơn
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setGalMediaType('video')}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                          galMediaType === 'video' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Video đơn
                      </button>
                    </div>
                  </div>
                )}

                {editingTarget.item.itemType === 'photo' && galMediaType === 'video' && (
                  <div className="sm:col-span-2 space-y-2 bg-rose-50/40 border border-rose-200 rounded-xl p-3">
                    <label className="block text-xs font-bold text-rose-900">
                      Đường dẫn Video đa nền tảng (YouTube, Shorts, TikTok, Facebook, Vimeo, Google Drive) *
                    </label>
                    <input
                      type="url"
                      value={galVideoUrl}
                      onChange={(e) => setGalVideoUrl(e.target.value)}
                      disabled={saving}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                    />
                    {galVideoUrl.trim() && (() => {
                      const built = buildVideoAttachmentFromUrl(galVideoUrl.trim(), {
                        title: galTitle || undefined,
                        thumbnailUrl: galImageUrl.trim() || undefined,
                      });
                      if (!built.valid || !built.video) {
                        return <p className="text-[11px] font-semibold text-red-700">{built.error}</p>;
                      }
                      return (
                        <div className="space-y-2">
                          <div className="text-[11px] font-bold text-emerald-700">
                            ✓ Nhận diện: {built.video.platformLabel} • {built.video.aspectRatio}
                          </div>
                          <ResponsiveVideoPlayer video={built.video} eager hideCaption />
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    URL ảnh đại diện ImageKit.io (https://...{galMediaType === 'video' ? ' — tùy chọn cho video' : ' *'})
                  </label>
                  <input
                    type="url"
                    value={galImageUrl}
                    onChange={(e) => setGalImageUrl(e.target.value)}
                    disabled={saving}
                    className={`w-full border rounded-xl px-3 py-2 text-xs font-mono bg-white ${
                      galImageUrl.trim() && liveImageCheck && !liveImageCheck.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {galImageUrl.trim() && liveImageCheck && !liveImageCheck.valid && (
                    <p className="text-[11px] font-semibold text-red-700">{liveImageCheck.error}</p>
                  )}
                  {galImageUrl.trim() && <ImageUrlPreview url={galImageUrl} aspectClass="h-44" compact />}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Chú thích / Mô tả
                  </label>
                  <textarea
                    rows={3}
                    value={galCaption}
                    onChange={(e) => setGalCaption(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                {editingTarget.item.itemType === 'album' && (
                  <div className="sm:col-span-2 space-y-2 border-t border-slate-200 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-extrabold text-emerald-950">
                        Ảnh &amp; Video trong Album ({galAlbumPhotos.length} mục)
                      </div>
                      <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setNewAlbumItemType('image')}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${
                            newAlbumItemType === 'image' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600'
                          }`}
                        >
                          + Ảnh ImageKit
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewAlbumItemType('video')}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${
                            newAlbumItemType === 'video' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-600'
                          }`}
                        >
                          + Video Đa Nền Tảng
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="url"
                        value={newAlbumPhotoUrl}
                        onChange={(e) => setNewAlbumPhotoUrl(e.target.value)}
                        disabled={saving}
                        placeholder={
                          newAlbumItemType === 'video'
                            ? 'Dán URL YouTube / Shorts / TikTok / Facebook / Vimeo / Drive...'
                            : 'Dán URL ImageKit.io (https://ik.imagekit.io/...)'
                        }
                        className="sm:col-span-6 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono bg-white"
                      />
                      <input
                        type="text"
                        value={newAlbumPhotoCaption}
                        onChange={(e) => setNewAlbumPhotoCaption(e.target.value)}
                        disabled={saving}
                        placeholder="Chú thích (tùy chọn)"
                        className="sm:col-span-4 border border-slate-300 rounded-xl px-3 py-1.5 text-xs bg-white"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleAddAlbumPhoto}
                        className="sm:col-span-2 inline-flex items-center justify-center gap-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-2.5 py-1.5 rounded-xl cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm</span>
                      </button>
                    </div>
                    {galAlbumPhotos.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                        {galAlbumPhotos.map((photo, idx) => {
                          const isVid = photo.mediaType === 'video' || Boolean(photo.video || photo.videoUrl);
                          return (
                            <div
                              key={photo.id || idx}
                              className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2"
                            >
                              <div className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-slate-200">
                                <img
                                  src={photo.imageUrl}
                                  alt={photo.caption || `Mục ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                {isVid && (
                                  <span className="absolute inset-0 bg-slate-900/45 flex items-center justify-center">
                                    <Play className="w-4 h-4 text-white fill-white" />
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-semibold text-slate-800 truncate flex items-center gap-1">
                                  {isVid && (
                                    <span className="bg-rose-100 text-rose-800 text-[9px] font-bold px-1.5 py-0.2 rounded">
                                      {photo.video?.platformLabel || 'Video'}
                                    </span>
                                  )}
                                  <span className="truncate">{photo.caption || photo.title || `Mục #${idx + 1}`}</span>
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 truncate">
                                  {isVid ? photo.videoUrl || photo.video?.canonicalUrl : photo.imageUrl}
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-1 shrink-0">
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={saving || idx === 0}
                                    onClick={() => moveAlbumPhoto(idx, -1)}
                                    className="p-0.5 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-30 cursor-pointer"
                                    title="Lên"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving || idx === galAlbumPhotos.length - 1}
                                    onClick={() => moveAlbumPhoto(idx, 1)}
                                    className="p-0.5 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-30 cursor-pointer"
                                    title="Xuống"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                                {!isVid && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => setGalImageUrl(photo.imageUrl)}
                                    className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer disabled:opacity-50"
                                  >
                                    Đặt bìa
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    setGalAlbumPhotos((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer disabled:opacity-50"
                                >
                                  Xóa
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 4. DOCUMENT EDITOR */}
            {editingTarget.kind === 'documents' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white border border-slate-200 rounded-xl p-4">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tên tài liệu *</label>
                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Đường dẫn tải / xem tài liệu (https://...) *
                  </label>
                  <input
                    type="url"
                    value={docUrl}
                    onChange={(e) => setDocUrl(e.target.value)}
                    disabled={saving}
                    className={`w-full border rounded-xl px-3 py-2 text-xs font-mono bg-white ${
                      liveDocUrlCheck && !liveDocUrlCheck.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {liveDocUrlCheck && !liveDocUrlCheck.valid && (
                    <p className="text-[11px] font-semibold text-red-700">{liveDocUrlCheck.error}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Chuyên mục</label>
                  <select
                    value={docCategory}
                    onChange={(e) =>
                      setDocCategory(e.target.value as FirestoreDocumentRecord['category'])
                    }
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {DOC_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Định dạng tệp</label>
                  <select
                    value={docFileType}
                    onChange={(e) => setDocFileType(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {ALLOWED_DOCUMENT_FILE_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {ft}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Dung lượng</label>
                  <input
                    type="text"
                    value={docFileSize}
                    onChange={(e) => setDocFileSize(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ngày đăng</label>
                  <input
                    type="text"
                    value={docUploadDate}
                    onChange={(e) => setDocUploadDate(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Người đăng hiển thị
                  </label>
                  <input
                    type="text"
                    value={docUploaderName}
                    onChange={(e) => setDocUploaderName(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  >
                    <option value="published">Công khai trên website</option>
                    <option value="draft">Bản nháp (ẩn)</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mô tả tài liệu *
                  </label>
                  <textarea
                    rows={3}
                    value={docDesc}
                    onChange={(e) => setDocDesc(e.target.value)}
                    disabled={saving}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                </div>
              </div>
            )}

            {/* 5. SECTION CONTENT EDITOR */}
            {editingTarget.kind === 'sections' && (
              <div className="space-y-3 bg-white border border-slate-200 rounded-xl p-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Trạng thái xuất bản
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                    disabled={saving}
                    className="w-full sm:w-64 border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                  >
                    <option value="published">Công khai trên website</option>
                    <option value="draft">Bản nháp (ẩn)</option>
                  </select>
                </div>
                {secEntries.map((entry, idx) => (
                  <div key={entry.key}>
                    <label className="block text-xs font-bold text-slate-700 mb-1 font-mono">
                      {entry.key}
                    </label>
                    <textarea
                      rows={3}
                      value={entry.value}
                      disabled={saving}
                      onChange={(e) =>
                        setSecEntries((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, value: e.target.value } : row))
                        )
                      }
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sticky Modal Footer */}
          <div className="bg-slate-100 border-t border-slate-200 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Hệ thống tự động đọc lại từ Firestore để xác minh trước khi báo thành công.</span>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={saving}
                onClick={closeEditorModal}
                className="bg-white hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-bold px-4 py-2 rounded-xl cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveEdit()}
                className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold px-4 py-2 rounded-xl shadow cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{saving ? 'Đang lưu...' : 'Lưu Thay Đổi Trực Tiếp'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-700" />
            <span>Quản Lý Bài Đăng Giáo Viên &amp; Nội Dung Phân Quyền ({counts.all})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Chỉnh sửa trực tiếp bản ghi gốc trên Cloud Firestore của mọi giáo viên (bao gồm bài công khai &amp; bản nháp). Luôn giữ nguyên ID bài viết và tác giả gốc, đối chiếu lại sau khi lưu và không tạo bản sao trùng lặp.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setBanner(null);
            void loadAllEditorialPosts().catch(() => {});
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold px-3 py-2 rounded-xl cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Tải lại từ Firebase</span>
        </button>
      </div>

      {/* Non-destructive Duplicate ID Warning Banner (read-only report, NEVER auto-deletes) */}
      {duplicateConflicts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs text-amber-950 space-y-1.5">
          <div className="font-extrabold flex items-center gap-1.5 text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Phát hiện {duplicateConflicts.length} bài viết trùng ID giữa dữ liệu cũ (siteData/publicContent) và dữ liệu giáo viên:
            </span>
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
            {duplicateConflicts.map((c) => (
              <li key={`${c.collectionName}/${c.id}`}>
                <code className="font-mono bg-amber-100 px-1 rounded">
                  {c.collectionName}/{c.id}
                </code>{' '}
                — <strong>{c.granularTitle}</strong> (Tác giả: {c.authorEmail || 'không rõ'})
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-amber-800">
            Hệ thống KHÔNG tự động xóa dữ liệu cũ. Khi cần sửa các bài viết trên, hãy bấm nút <strong>Chỉnh sửa</strong> ngay tại mục này để cập nhật đúng bản ghi đang hiển thị trên website.
          </p>
        </div>
      )}

      {/* Feedback banner */}
      {banner && (
        <div
          className={`rounded-xl p-3 text-xs font-semibold flex items-start gap-2 border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 leading-relaxed">{banner.text}</div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `Tất cả (${counts.all})`, icon: Layers },
              { id: 'news', label: `Tin tức (${counts.news})`, icon: Newspaper },
              { id: 'activities', label: `Hoạt động (${counts.activities})`, icon: Sparkles },
              { id: 'gallery', label: `Thư viện ảnh (${counts.gallery})`, icon: ImageIcon },
              { id: 'documents', label: `Kho tài liệu (${counts.documents})`, icon: BookOpen },
              { id: 'sections', label: `Mục công khai (${counts.sections})`, icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  sectionFilter === tab.id
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tiêu đề, email giáo viên, chuyên mục hoặc mã bài viết..."
              className="w-full bg-white border border-slate-300 rounded-xl pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | PublishStatus)}
            className="bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="published">Đang công khai</option>
            <option value="draft">Bản nháp</option>
          </select>
        </div>
      </div>

      {/* Posts List */}
      {loading ? (
        <div className="py-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-700" />
          <span>Đang tải toàn bộ bài đăng giáo viên từ Cloud Firestore...</span>
        </div>
      ) : unifiedRows.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
          Không tìm thấy bài viết nào khớp với bộ lọc hiện tại.
        </div>
      ) : (
        <div className="space-y-2.5">
          {unifiedRows.map((row) => (
            <div
              key={row.key}
              className="border border-slate-200 rounded-2xl p-3.5 bg-white flex flex-col sm:flex-row gap-3 justify-between hover:border-emerald-300 transition-colors"
            >
              <div className="flex gap-3 min-w-0">
                {row.imageUrl && (
                  <img
                    src={row.imageUrl}
                    alt={row.title}
                    className="w-20 h-16 rounded-xl object-cover shrink-0 border border-slate-200 bg-slate-100"
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
                      {row.badgeLabel}
                    </span>
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
                      {row.categoryLabel}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        row.status === 'published'
                          ? 'bg-sky-50 text-sky-800'
                          : 'bg-amber-100 text-amber-950'
                      }`}
                    >
                      {row.status === 'published' ? 'Công khai' : 'Bản nháp'}
                    </span>
                    {row.isPinned && (
                      <span className="text-[10px] font-extrabold bg-amber-100 text-amber-950 border border-amber-300 px-2 py-0.5 rounded-full">
                        ★ Nổi bật
                      </span>
                    )}
                    {row.hasLegacyDuplicate && (
                      <span
                        title="Trùng ID với siteData/publicContent — chỉnh sửa tại đây sẽ cập nhật bản ghi gốc đang hiển thị"
                        className="text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full"
                      >
                        Trùng ID dữ liệu cũ
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-slate-400">
                      {row.collectionName}/{row.id}
                    </span>
                  </div>

                  <h4 className="font-bold text-sm text-slate-900 leading-snug">{row.title}</h4>

                  {row.excerpt && (
                    <p className="text-xs text-slate-600 line-clamp-2">{row.excerpt}</p>
                  )}

                  {row.externalLink && (
                    <a
                      href={row.externalLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 hover:underline break-all"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span>{row.externalLink}</span>
                    </a>
                  )}

                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{row.dateLabel}</span>
                    <span>•</span>
                    <span>
                      Tác giả gốc:{' '}
                      <strong className="text-slate-700">
                        {row.authorEmail || row.authorDisplay}
                      </strong>
                    </span>
                    {row.updatedByEmail && (
                      <>
                        <span>•</span>
                        <span className="text-emerald-800">
                          Sửa lần cuối bởi: <strong>{row.updatedByEmail}</strong>
                          {row.updatedAt ? ` (${formatShortIso(row.updatedAt)})` : ''}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end sm:self-center">
                {(row.kind === 'news' || row.kind === 'activities') && (
                  <button
                    type="button"
                    disabled={saving || quickPinKey === row.key}
                    onClick={() => void handleQuickToggleHighlight(row.target)}
                    title={row.isPinned ? 'Bỏ ghim nổi bật' : 'Ghim nổi bật'}
                    className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-xl border cursor-pointer disabled:opacity-50 ${
                      row.isPinned
                        ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-300'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {quickPinKey === row.key ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Star
                        className={`w-3.5 h-3.5 ${
                          row.isPinned ? 'fill-amber-500 text-amber-600' : 'text-slate-400'
                        }`}
                      />
                    )}
                    <span className="hidden md:inline">{row.isPinned ? 'Đang ghim' : 'Ghim'}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => openEditor(row.target)}
                  className="inline-flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Chỉnh sửa</span>
                </button>

                {confirmDeleteKey === row.key ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleDeleteTarget(row.target)}
                      className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-2.5 py-1.5 rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      Xác nhận xóa
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmDeleteKey(null)}
                      className="bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold px-2.5 py-1.5 rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmDeleteKey(row.key)}
                    className="inline-flex items-center gap-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold px-2.5 py-1.5 rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Centered Portal Edit Modal */}
      {renderEditPortalModal()}
    </div>
  );
};
