import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Newspaper,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ACTIVITY_SUB_SCOPES,
  ActivityCategorySlug,
  EditablePublicSectionId,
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
  fetchEditorialWorkspaceBundle,
  saveEditorialActivityItem,
  saveEditorialDocumentItem,
  saveEditorialGalleryItem,
  saveEditorialNewsItem,
  saveEditorialSectionContent,
} from '../rbacStore';
import { getOnlineSession, isOnlineAuthenticated } from '../onlineStore';
import { GalleryAlbumPhoto } from '../types';
import { ALLOWED_DOCUMENT_FILE_TYPES } from '../urlValidation';
import { ImageUrlPreview } from './ImageUrlPreview';

export type EditorialSectionFilter =
  | 'all'
  | 'news'
  | 'activities'
  | 'gallery'
  | 'documents'
  | 'sections';

interface AdminEditorialContentManagerProps {
  isAdmin: boolean;
  isPreviewMode?: boolean;
  currentRoleRecord?: UserRoleRecord | null;
  initialSectionFilter?: EditorialSectionFilter;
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

export const AdminEditorialContentManager: React.FC<AdminEditorialContentManagerProps> = ({
  isAdmin,
  isPreviewMode = false,
  currentRoleRecord = null,
  initialSectionFilter = 'all',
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
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(null);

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
    setBanner(null);
    try {
      const data = await fetchEditorialWorkspaceBundle(true, actorOptions);
      setBundle(data);
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Không thể tải danh sách bài viết giáo viên từ Cloud Firestore.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isPreviewMode, actorOptions]);

  useEffect(() => {
    if (isAdmin && !isPreviewMode) {
      void loadAllEditorialPosts();
    }
  }, [isAdmin, isPreviewMode, loadAllEditorialPosts]);

  // =================== EDIT FORM STATE ===================
  // News fields
  const [newsTitle, setNewsTitle] = useState('');
  const [newsCategory, setNewsCategory] = useState<FirestoreNewsItem['category']>('tin-tuc');
  const [newsSummary, setNewsSummary] = useState('');
  const [newsContent, setNewsContent] = useState('');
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
  const [actImageUrl, setActImageUrl] = useState('');
  const [actExtraImagesText, setActExtraImagesText] = useState('');
  const [actVideoUrl, setActVideoUrl] = useState('');
  const [actHighlight, setActHighlight] = useState(false);

  // Gallery fields
  const [galTitle, setGalTitle] = useState('');
  const [galCategory, setGalCategory] = useState('hoat-dong');
  const [galDate, setGalDate] = useState('');
  const [galImageUrl, setGalImageUrl] = useState('');
  const [galCaption, setGalCaption] = useState('');
  const [galAlbumPhotos, setGalAlbumPhotos] = useState<GalleryAlbumPhoto[]>([]);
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

  const openEditor = (target: EditingTarget) => {
    setBanner(null);
    setConfirmDeleteKey(null);
    setEditingTarget(target);
    setEditStatus(target.item.status);

    if (target.kind === 'news') {
      const it = target.item;
      setNewsTitle(it.title);
      setNewsCategory(it.category);
      setNewsSummary(it.summary);
      setNewsContent(it.content);
      setNewsImageUrl(it.imageUrl);
      setNewsDate(it.date);
      setNewsAuthor(it.author);
      setNewsExternalUrl(it.externalUrl || '');
      setNewsSourceName(it.sourceName || '');
      setNewsFeatured(Boolean(it.isFeatured));
    } else if (target.kind === 'activities') {
      const it = target.item;
      setActTitle(it.title);
      setActCategory(it.category);
      setActDate(it.date);
      setActDesc(it.description);
      setActContent(it.content || '');
      setActImageUrl(it.imageUrl);
      setActExtraImagesText((it.images || []).join('\n'));
      setActVideoUrl(it.videoUrl || '');
      setActHighlight(Boolean(it.highlight));
    } else if (target.kind === 'gallery') {
      const it = target.item;
      setGalTitle(it.title);
      setGalCategory(it.category);
      setGalDate(it.date);
      setGalImageUrl(it.imageUrl);
      setGalCaption(it.caption);
      setGalAlbumPhotos(it.photos ? [...it.photos] : []);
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

  const handleAddAlbumPhoto = () => {
    const url = newAlbumPhotoUrl.trim();
    if (!url) return;
    setGalAlbumPhotos((prev) => [
      ...prev,
      {
        id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        imageUrl: url,
        caption: newAlbumPhotoCaption.trim() || undefined,
      },
    ]);
    if (!galImageUrl.trim()) {
      setGalImageUrl(url);
    }
    setNewAlbumPhotoUrl('');
    setNewAlbumPhotoCaption('');
  };

  const handleSaveEdit = async () => {
    if (!editingTarget) return;
    setSaving(true);
    setBanner(null);
    try {
      if (editingTarget.kind === 'news') {
        const catMeta = NEWS_CATEGORIES.find((c) => c.id === newsCategory);
        await saveEditorialNewsItem(
          {
            title: newsTitle,
            category: newsCategory,
            categoryLabel: catMeta?.label || 'Tin Tức Nhà Trường',
            summary: newsSummary,
            content: newsContent,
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
      } else if (editingTarget.kind === 'activities') {
        const subDef = ACTIVITY_SUB_SCOPES.find((s) => s.categorySlug === actCategory);
        const extraImages = actExtraImagesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        await saveEditorialActivityItem(
          {
            title: actTitle,
            category: actCategory,
            categoryLabel: subDef?.label || 'Hoạt động',
            date: actDate,
            description: actDesc,
            content: actContent,
            imageUrl: actImageUrl,
            images: extraImages,
            videoUrl: actVideoUrl.trim() || undefined,
            highlight: actHighlight,
            status: editStatus,
          },
          editingTarget.item,
          actorOptions
        );
      } else if (editingTarget.kind === 'gallery') {
        await saveEditorialGalleryItem(
          {
            itemType: editingTarget.item.itemType,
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
      } else if (editingTarget.kind === 'documents') {
        const catMeta = DOC_CATEGORIES.find((c) => c.id === docCategory);
        await saveEditorialDocumentItem(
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
      }

      const savedTitle =
        editingTarget.kind === 'news'
          ? newsTitle
          : editingTarget.kind === 'activities'
          ? actTitle
          : editingTarget.kind === 'gallery'
          ? galTitle
          : editingTarget.kind === 'documents'
          ? docTitle
          : `Mục ${editingTarget.item.sectionId}`;

      setEditingTarget(null);
      await loadAllEditorialPosts();
      await onGranularContentMutated();
      setBanner({
        type: 'success',
        text: `Đã cập nhật trực tiếp bản ghi gốc "${savedTitle}" trên Firestore (giữ nguyên ID & tác giả gốc, đã ghi Nhật ký biên tập và đồng bộ ngay ra website).`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Không thể lưu chỉnh sửa lên Cloud Firestore.',
      });
    } finally {
      setSaving(false);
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
        if (curId === delId) setEditingTarget(null);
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
      updatedByEmail?: string;
      updatedAt: string;
      status: PublishStatus;
      target: EditingTarget;
    };

    const rows: RowItem[] = [];

    if (sectionFilter === 'all' || sectionFilter === 'news') {
      for (const item of bundle.newsItems) {
        rows.push({
          key: `news:${item.id}`,
          kind: 'news',
          collectionName: 'newsItems',
          badgeLabel: 'Tin tức',
          categoryLabel: item.categoryLabel || item.category,
          id: item.id,
          title: item.title,
          excerpt: item.summary || item.content.slice(0, 140),
          imageUrl: item.imageUrl,
          dateLabel: item.date,
          authorDisplay: item.author || item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          status: item.status,
          target: { kind: 'news', item },
        });
      }
    }

    if (sectionFilter === 'all' || sectionFilter === 'activities') {
      for (const item of bundle.activityItems) {
        rows.push({
          key: `activities:${item.id}`,
          kind: 'activities',
          collectionName: 'activityItems',
          badgeLabel: 'Hoạt động',
          categoryLabel: item.categoryLabel || item.category,
          id: item.id,
          title: item.title,
          excerpt: item.description,
          imageUrl: item.imageUrl,
          dateLabel: item.date,
          authorDisplay: item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          status: item.status,
          target: { kind: 'activities', item },
        });
      }
    }

    if (sectionFilter === 'all' || sectionFilter === 'gallery') {
      for (const item of bundle.galleryItems) {
        rows.push({
          key: `gallery:${item.id}`,
          kind: 'gallery',
          collectionName: 'galleryItems',
          badgeLabel: item.itemType === 'album' ? 'Album ảnh' : 'Thư viện ảnh',
          categoryLabel:
            GALLERY_CATEGORIES.find((c) => c.id === item.category)?.label || item.category,
          id: item.id,
          title: item.title,
          excerpt:
            item.itemType === 'album'
              ? `${item.photos?.length || 0} ảnh • ${item.caption || 'Không có mô tả'}`
              : item.caption || 'Ảnh thư viện',
          imageUrl: item.imageUrl,
          dateLabel: item.date,
          authorDisplay: item.authorEmail,
          authorEmail: item.authorEmail,
          authorUid: item.authorUid,
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          status: item.status,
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
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          status: item.status,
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
          updatedByEmail: item.updatedByEmail,
          updatedAt: item.updatedAt,
          status: item.status,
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
  }, [bundle, sectionFilter, statusFilter, normalizedQuery]);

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
            Chỉnh sửa trực tiếp bản ghi gốc trên Cloud Firestore của mọi giáo viên (bao gồm bài công khai &amp; bản nháp). Luôn giữ nguyên ID bài viết và tác giả gốc, không tạo bản sao trùng lặp.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAllEditorialPosts()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold px-3 py-2 rounded-xl cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Tải lại từ Firebase</span>
        </button>
      </div>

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

      {/* Active Editor Drawer / Form */}
      {editingTarget && (
        <div className="bg-emerald-50/50 border-2 border-emerald-300 rounded-2xl p-4 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-emerald-200 pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-black uppercase bg-emerald-700 text-white px-2 py-0.5 rounded-full">
                  Chỉnh sửa trực tiếp bản ghi gốc
                </span>
                <span className="text-[11px] font-mono bg-white border border-emerald-200 text-emerald-900 px-2 py-0.5 rounded-md">
                  {editingTarget.kind === 'news'
                    ? `newsItems/${editingTarget.item.id}`
                    : editingTarget.kind === 'activities'
                    ? `activityItems/${editingTarget.item.id}`
                    : editingTarget.kind === 'gallery'
                    ? `galleryItems/${editingTarget.item.id}`
                    : editingTarget.kind === 'documents'
                    ? `documentItems/${editingTarget.item.id}`
                    : `sectionContents/${editingTarget.item.sectionId}`}
                </span>
              </div>
              <div className="text-xs text-emerald-950 flex flex-wrap items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>
                  Tác giả gốc (được bảo toàn):{' '}
                  <strong>{editingTarget.item.authorEmail || 'Không rõ'}</strong>
                  <span className="text-[10px] font-mono text-slate-500 ml-1">
                    (UID: {editingTarget.item.authorUid})
                  </span>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditingTarget(null)}
              className="text-slate-500 hover:text-slate-800 p-1 rounded-lg hover:bg-white cursor-pointer"
              title="Đóng khung chỉnh sửa"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 1. NEWS EDITOR */}
          {editingTarget.kind === 'news' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Tiêu đề bài viết *</label>
                <input
                  type="text"
                  value={newsTitle}
                  onChange={(e) => setNewsTitle(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Chuyên mục</label>
                <select
                  value={newsCategory}
                  onChange={(e) => setNewsCategory(e.target.value as FirestoreNewsItem['category'])}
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
                <label className="block text-xs font-bold text-slate-700 mb-1">Ngày đăng hiển thị</label>
                <input
                  type="text"
                  value={newsDate}
                  onChange={(e) => setNewsDate(e.target.value)}
                  placeholder="VD: 15/10/2026"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tên tác giả hiển thị</label>
                <input
                  type="text"
                  value={newsAuthor}
                  onChange={(e) => setNewsAuthor(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái xuất bản</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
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
                  placeholder="https://ik.imagekit.io/..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
                <ImageUrlPreview url={newsImageUrl} aspectClass="h-40" compact />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Tóm tắt ngắn</label>
                <textarea
                  rows={2}
                  value={newsSummary}
                  onChange={(e) => setNewsSummary(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Nội dung chi tiết *</label>
                <textarea
                  rows={6}
                  value={newsContent}
                  onChange={(e) => setNewsContent(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white leading-relaxed"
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
                  placeholder="https://..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tên nguồn báo (tùy chọn)</label>
                <input
                  type="text"
                  value={newsSourceName}
                  onChange={(e) => setNewsSourceName(e.target.value)}
                  placeholder="Báo Đắk Lắk, GD&TĐ..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newsFeatured}
                    onChange={(e) => setNewsFeatured(e.target.checked)}
                    className="rounded text-amber-600"
                  />
                  <span>Ghim nổi bật lên Trang Chủ</span>
                </label>
              </div>
            </div>
          )}

          {/* 2. ACTIVITY EDITOR */}
          {editingTarget.kind === 'activities' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Tiêu đề hoạt động *</label>
                <input
                  type="text"
                  value={actTitle}
                  onChange={(e) => setActTitle(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Danh mục hoạt động</label>
                <select
                  value={actCategory}
                  onChange={(e) => setActCategory(e.target.value as ActivityCategorySlug)}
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
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái xuất bản</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                >
                  <option value="published">Công khai trên website</option>
                  <option value="draft">Bản nháp (ẩn khỏi trang công khai)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Link video YouTube (tùy chọn)
                </label>
                <input
                  type="url"
                  value={actVideoUrl}
                  onChange={(e) => setActVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  URL ảnh bìa ImageKit.io (https://...) *
                </label>
                <input
                  type="url"
                  value={actImageUrl}
                  onChange={(e) => setActImageUrl(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
                <ImageUrlPreview url={actImageUrl} aspectClass="h-40" compact />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Mô tả ngắn *</label>
                <textarea
                  rows={2}
                  value={actDesc}
                  onChange={(e) => setActDesc(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Nội dung chi tiết</label>
                <textarea
                  rows={5}
                  value={actContent}
                  onChange={(e) => setActContent(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white leading-relaxed"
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
                  placeholder="https://ik.imagekit.io/..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={actHighlight}
                    onChange={(e) => setActHighlight(e.target.checked)}
                    className="rounded text-amber-600"
                  />
                  <span>Đánh dấu hoạt động nổi bật</span>
                </label>
              </div>
            </div>
          )}

          {/* 3. GALLERY EDITOR */}
          {editingTarget.kind === 'gallery' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tiêu đề {editingTarget.item.itemType === 'album' ? 'Album ảnh' : 'Hình ảnh'} *
                </label>
                <input
                  type="text"
                  value={galTitle}
                  onChange={(e) => setGalTitle(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Danh mục thư viện</label>
                <select
                  value={galCategory}
                  onChange={(e) => setGalCategory(e.target.value)}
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
                <label className="block text-xs font-bold text-slate-700 mb-1">Ngày chụp / Ngày đăng</label>
                <input
                  type="text"
                  value={galDate}
                  onChange={(e) => setGalDate(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái xuất bản</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                >
                  <option value="published">Công khai trên website</option>
                  <option value="draft">Bản nháp (ẩn khỏi trang công khai)</option>
                </select>
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  URL ảnh đại diện ImageKit.io (https://...) *
                </label>
                <input
                  type="url"
                  value={galImageUrl}
                  onChange={(e) => setGalImageUrl(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
                <ImageUrlPreview url={galImageUrl} aspectClass="h-40" compact />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Mô tả / Chú thích</label>
                <textarea
                  rows={3}
                  value={galCaption}
                  onChange={(e) => setGalCaption(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              {editingTarget.item.itemType === 'album' && (
                <div className="sm:col-span-2 bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
                  <div className="text-xs font-bold text-slate-800">
                    Danh sách ảnh trong Album ({galAlbumPhotos.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="url"
                      value={newAlbumPhotoUrl}
                      onChange={(e) => setNewAlbumPhotoUrl(e.target.value)}
                      placeholder="URL ảnh ImageKit HTTPS..."
                      className="sm:col-span-2 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newAlbumPhotoCaption}
                        onChange={(e) => setNewAlbumPhotoCaption(e.target.value)}
                        placeholder="Chú thích..."
                        className="flex-1 min-w-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddAlbumPhoto}
                        className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-2.5 py-1.5 rounded-lg shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {galAlbumPhotos.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {galAlbumPhotos.map((p, idx) => (
                        <div key={p.id || idx} className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                          <img src={p.imageUrl} alt={p.caption || ''} className="w-full h-20 object-cover" />
                          <div className="p-1.5 flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setGalImageUrl(p.imageUrl)}
                              className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                            >
                              Đặt bìa
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setGalAlbumPhotos((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                            >
                              Xóa
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 4. DOCUMENT EDITOR */}
          {editingTarget.kind === 'documents' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">Tên tài liệu *</label>
                <input
                  type="text"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Đường dẫn tải / xem tài liệu (https://...) *
                </label>
                <input
                  type="url"
                  value={docUrl}
                  onChange={(e) => setDocUrl(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Chuyên mục</label>
                <select
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value as FirestoreDocumentRecord['category'])}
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
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ngày đăng</label>
                <input
                  type="text"
                  value={docUploadDate}
                  onChange={(e) => setDocUploadDate(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Người đăng hiển thị</label>
                <input
                  type="text"
                  value={docUploaderName}
                  onChange={(e) => setDocUploaderName(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-semibold"
                >
                  <option value="published">Công khai trên website</option>
                  <option value="draft">Bản nháp (ẩn)</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">Mô tả tài liệu *</label>
                <textarea
                  rows={3}
                  value={docDesc}
                  onChange={(e) => setDocDesc(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                />
              </div>
            </div>
          )}

          {/* 5. SECTION CONTENT EDITOR */}
          {editingTarget.kind === 'sections' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái xuất bản</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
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

          {/* Save / Cancel buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-emerald-200">
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditingTarget(null)}
              className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveEdit()}
              className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold px-4 py-2 rounded-xl shadow cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Đang lưu lên Firestore...' : 'Lưu Thay Đổi Trực Tiếp'}</span>
            </button>
          </div>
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
                      Tác giả gốc: <strong className="text-slate-700">{row.authorEmail || row.authorDisplay}</strong>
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

              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => openEditor(row.target)}
                  className="inline-flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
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
                      onClick={() => setConfirmDeleteKey(null)}
                      className="bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold px-2.5 py-1.5 rounded-xl cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteKey(row.key)}
                    className="inline-flex items-center gap-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold px-2.5 py-1.5 rounded-xl cursor-pointer"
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
    </div>
  );
};
