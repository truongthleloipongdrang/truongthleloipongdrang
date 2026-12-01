import {
  onlineEnabled,
  loadOnlineContent,
  logoutOnline,
  saveOnlineContent,
  isFirebaseConfigured,
  isOnlineAuthenticated,
  getOnlineSession,
  hasPermission,
  loadPrivateStudents,
  savePrivateStudents,
} from './onlineStore';
import {
  completeGoogleRedirectIfAny,
  subscribeToFirebaseAuth,
  isVerifiedGoogleFirebaseUser,
  getCurrentAuthenticatedGoogleMember,
  buildMemberFromFirebaseUser,
  buildParentFromFirebaseUser,
  fetchParentChildrenResults,
  signOutFirebaseUser,
} from './firebaseAuthStore';
import { isTrustedPreviewEnvironment, MOCK_PREVIEW_STUDENTS, MOCK_PREVIEW_ADMISSIONS, MOCK_PREVIEW_FEEDBACK } from './authEnvironment';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  NavSection,
  SiteContent,
  EditableCardPayload,
  MemberUser,
  ParentUser,
  NewsItem,
  StudentRecord,
  StudentResultRecord,
  AdminTabKey,
  DataSyncStatus,
} from './types';
import { deduplicateStudents } from './studentExcelHelper';
import {
  loadSiteContent,
  saveSiteContentLocal,
  resetSiteContentToDefault,
  fetchRemoteSiteContent,
  confirmRemotePublished,
} from './siteContentSync';
import { updatePageSeo, updateArticleSeo } from './seo';
import {
  buildNewsSharePayload,
  loadShareManifest,
  parseDeepLinkFromLocation,
  ParsedDeepLinkTarget,
  ShareableArticlePayload,
} from './shareHelpers';

// Components
import { Navbar } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { HomeSection } from './components/HomeSection';
import { AboutSection } from './components/AboutSection';
import { StaffSection } from './components/StaffSection';
import { NewsSection } from './components/NewsSection';
import { ActivitiesSection } from './components/ActivitiesSection';
import { AdmissionsSection } from './components/AdmissionsSection';
import { StudentLookupSection } from './components/StudentLookupSection';
import { DocumentsSection } from './components/DocumentsSection';
import { GallerySection } from './components/GallerySection';
import { ContactSection } from './components/ContactSection';
import { SearchResultsSection } from './components/SearchResultsSection';
import { Footer } from './components/Footer';
import { cleanSearchQuery, SiteSearchResultItem } from './searchUtils';
import {
  getCanonicalActivityCategoryLabel,
  normalizeActivityCategorySlug,
} from './activityCategoryHelpers';
import {
  buildVideoAttachmentFromUrl,
  containsMultimediaMarker,
  convertPlainTextToBlocks,
  extractPlainTextFromArticle,
  parseArticleContentPayload,
  sanitizeDisplayText,
  serializeArticleContentPayload,
} from './videoHelpers';

// Modals
import { EditCardModal } from './components/EditCardModal';
import { AdminModal } from './components/AdminModal';
import type { InitialEditorialEditTarget } from './components/AdminEditorialContentManager';
import { MemberLoginModal } from './components/MemberLoginModal';
import { AdmissionsSummaryModal } from './components/AdmissionsSummaryModal';
import { TeacherContentModal } from './components/TeacherContentModal';
import { ShareArticleModal } from './components/ShareArticleModal';
import {
  GranularPublicBundle,
  MainSectionScopeKey,
  UserRoleRecord,
  canPerformScopeAction,
  hasAnyEditorialPermission,
  toGalleryItemFromFirestore,
} from './rbacTypes';
import {
  ActorResolutionOptions,
  classifyFirestoreError,
  deleteEditorialNewsItem,
  fetchCurrentUserRoleRecord,
  fetchPublishedGranularContent,
  saveEditorialNewsItem,
  saveEditorialActivityItem,
  saveEditorialGalleryItem,
  saveEditorialDocumentItem,
} from './rbacStore';
import { ShieldCheck, CheckCircle2, AlertTriangle, RefreshCw, X } from 'lucide-react';
import {
  getStoredRegistrations,
  ADMISSIONS_UPDATE_EVENT,
  initAdmissionsSync,
  syncAdmissionsWithFirestore,
} from './admissionsStorage';
import {
  getStoredFeedback,
  FEEDBACK_UPDATE_EVENT,
  NEW_FEEDBACK_NOTIFICATION_EVENT,
  initFeedbackSync,
  syncFeedbackWithFirestore,
} from './feedbackStorage';

function mergeGranularBundleOntoContent(
  base: SiteContent,
  bundle: GranularPublicBundle | null
): SiteContent {
  if (!bundle) return { ...base, students: [] };

  const mergeById = <T extends { id: string }>(incoming: T[], existing: T[]): T[] => {
    const incomingIds = new Set(incoming.map((item) => item.id));
    return [...incoming, ...existing.filter((item) => !incomingIds.has(item.id))];
  };

  const mergedNews =
    bundle.newsItems.length > 0 ? mergeById(bundle.newsItems, base.news) : base.news;

  const rawMergedActivities =
    bundle.activityItems.length > 0
      ? mergeById(bundle.activityItems, base.activities)
      : base.activities;

  const mergedActivities = rawMergedActivities.map((act) => {
    const normalizedCategory = normalizeActivityCategorySlug(act.category);
    const canonicalLabel = getCanonicalActivityCategoryLabel(normalizedCategory);
    const storedRaw = String(act.rawCategoryLabel || act.categoryLabel || '').trim();
    return {
      ...act,
      category: normalizedCategory,
      categoryLabel: canonicalLabel,
      ...(storedRaw && storedRaw !== canonicalLabel
        ? { rawCategoryLabel: storedRaw }
        : {}),
    };
  });

  const incomingPhotos = bundle.galleryItems
    .filter((g) => g.itemType === 'photo')
    .map(toGalleryItemFromFirestore);
  const mergedGallery =
    incomingPhotos.length > 0 ? mergeById(incomingPhotos, base.gallery) : base.gallery;

  const incomingAlbums: NonNullable<SiteContent['galleryAlbums']> = bundle.galleryItems
    .filter((g) => g.itemType === 'album')
    .map((g) => ({
      id: g.id,
      title: g.title,
      category: g.category,
      description: g.caption,
      date: g.date,
      coverImageUrl: g.imageUrl,
      photos: g.photos || [],
      ...(typeof g.order === 'number' ? { order: g.order } : {}),
      authorUid: g.authorUid,
      authorEmail: g.authorEmail,
    }));
  const mergedAlbums =
    incomingAlbums.length > 0
      ? mergeById(incomingAlbums, base.galleryAlbums || [])
      : base.galleryAlbums || [];

  const mergedDocuments =
    bundle.documentItems.length > 0
      ? mergeById(bundle.documentItems, base.documents)
      : base.documents;

  let nextSchoolInfo = { ...base.schoolInfo };
  let nextAdmissions = { ...base.admissions };
  let nextHistoryTitle = base.historyTitle;
  let nextHistory = base.history;
  let nextMission = base.mission;
  let nextVision = base.vision;

  for (const sec of bundle.sectionContents) {
    if (sec.status !== 'published' || !sec.payload) continue;
    const p = sec.payload as Record<string, any>;
    if (sec.sectionId === 'home') {
      if (typeof p.slogan === 'string' && p.slogan) nextSchoolInfo.slogan = p.slogan;
      if (typeof p.heroDescription === 'string' && p.heroDescription)
        nextSchoolInfo.heroDescription = p.heroDescription;
      if (typeof p.scheduleTitle === 'string' && p.scheduleTitle)
        nextSchoolInfo.scheduleTitle = p.scheduleTitle;
      if (typeof p.scheduleDescription === 'string' && p.scheduleDescription)
        nextSchoolInfo.scheduleDescription = p.scheduleDescription;
    } else if (sec.sectionId === 'about') {
      if (typeof p.historyTitle === 'string' && p.historyTitle) nextHistoryTitle = p.historyTitle;
      if (typeof p.history === 'string' && p.history) nextHistory = p.history;
      if (typeof p.mission === 'string' && p.mission) nextMission = p.mission;
      if (typeof p.vision === 'string' && p.vision) nextVision = p.vision;
    } else if (sec.sectionId === 'staff') {
      if (typeof p.leadershipText === 'string' && p.leadershipText)
        nextSchoolInfo.leadershipText = p.leadershipText;
      if (typeof p.mainCampusLeader === 'string' && p.mainCampusLeader)
        nextSchoolInfo.mainCampusLeader = p.mainCampusLeader;
    } else if (sec.sectionId === 'admissions') {
      if (typeof p.headerTitle === 'string' && p.headerTitle)
        nextAdmissions.headerTitle = p.headerTitle;
      if (typeof p.bannerDescription === 'string' && p.bannerDescription)
        nextAdmissions.bannerDescription = p.bannerDescription;
      if (typeof p.hotline === 'string' && p.hotline) nextAdmissions.hotline = p.hotline;
      if (typeof p.notes === 'string' && p.notes) nextAdmissions.notes = p.notes;
    } else if (sec.sectionId === 'contact') {
      if (typeof p.phone === 'string' && p.phone) nextSchoolInfo.phone = p.phone;
      if (typeof p.email === 'string' && p.email) nextSchoolInfo.email = p.email;
      if (typeof p.fullAddress === 'string' && p.fullAddress)
        nextSchoolInfo.fullAddress = p.fullAddress;
      if (typeof p.scheduleReceptionTime === 'string' && p.scheduleReceptionTime)
        nextSchoolInfo.scheduleReceptionTime = p.scheduleReceptionTime;
    } else if (sec.sectionId === 'other') {
      if (typeof p.docsTeaserTitle === 'string' && p.docsTeaserTitle)
        nextSchoolInfo.docsTeaserTitle = p.docsTeaserTitle;
      if (typeof p.docsTeaserDescription === 'string' && p.docsTeaserDescription)
        nextSchoolInfo.docsTeaserDescription = p.docsTeaserDescription;
    }
  }

  return {
    ...base,
    schoolInfo: nextSchoolInfo,
    admissions: nextAdmissions,
    historyTitle: nextHistoryTitle,
    history: nextHistory,
    mission: nextMission,
    vision: nextVision,
    news: mergedNews,
    activities: mergedActivities,
    gallery: mergedGallery,
    galleryAlbums: mergedAlbums,
    documents: mergedDocuments,
    students: [],
  };
}

const PREVIEW_MULTIMEDIA_SHOWCASE_ID = 'preview-multimedia-youtube-demo';

function buildPreviewMultimediaShowcaseNews(): NewsItem {
  const youtubeDemo = buildVideoAttachmentFromUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE', {
    id: 'vid-preview-yt-demo',
    title: 'Video minh họa hoạt động học tập & trải nghiệm đa phương tiện',
    caption: 'Video YouTube hiển thị trực tiếp, rõ nét, co giãn chuẩn trên máy tính và điện thoại.',
  });

  const blocks: NonNullable<NewsItem['blocks']> = [
    {
      id: 'blk-preview-1',
      type: 'paragraph',
      text: 'Sáng nay, **Trường Tiểu học Lê Lợi – Xã Pơng Drang, tỉnh Đắk Lắk** đã tổ chức chuyên đề trải nghiệm học tập kết hợp công nghệ số và truyền thông đa phương tiện dành cho toàn thể giáo viên và học sinh các khối lớp.',
    },
    {
      id: 'blk-preview-2',
      type: 'subheading',
      text: 'Điểm nhấn trong chương trình hoạt động',
    },
    {
      id: 'blk-preview-3',
      type: 'list',
      style: 'bullet',
      items: [
        'Học sinh hào hứng tham gia các góc trải nghiệm STEM, đọc sách và thực hành kỹ năng sống.',
        'Giáo viên trình bày bài giảng trực quan kết hợp hình ảnh sinh động và video minh họa ngay trên lớp.',
        'Phụ huynh dễ dàng theo dõi tin tức, hình ảnh và video hoạt động của nhà trường trên cả máy tính lẫn điện thoại.',
      ],
    },
    {
      id: 'blk-preview-4',
      type: 'image',
      imageUrl: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1000&q=80',
      caption: 'Không khí học tập sôi nổi, thân thiện của thầy và trò Trường Tiểu học Lê Lợi.',
      alt: 'Học sinh Trường Tiểu học Lê Lợi trong giờ học trải nghiệm',
    },
    ...(youtubeDemo.valid && youtubeDemo.video
      ? [
          {
            id: 'blk-preview-5',
            type: 'video' as const,
            video: youtubeDemo.video,
          },
        ]
      : []),
    {
      id: 'blk-preview-6',
      type: 'paragraph',
      text: 'Nhà trường trân trọng cảm ơn sự đồng hành của quý phụ huynh và tập thể sư phạm trong việc xây dựng *mái trường hạnh phúc, thân thiện và hiện đại* cho các em học sinh.',
    },
  ];

  // Đóng gói qua đúng quy trình mã hóa thực tế để kiểm chứng trực quan việc giải mã & hiển thị sạch
  const serializedContent = serializeArticleContentPayload({ blocks });

  return {
    id: PREVIEW_MULTIMEDIA_SHOWCASE_ID,
    title: 'Ngày hội Trải nghiệm Học tập & Truyền thông Đa phương tiện (Bài mẫu xem trước)',
    category: 'hoat-dong',
    categoryLabel: 'Sự Kiện & Video',
    summary:
      'Ghi nhận không khí học tập sôi nổi cùng hình ảnh minh họa và video YouTube nhúng trực tiếp giúp phụ huynh, học sinh theo dõi dễ dàng trên mọi thiết bị.',
    content: serializedContent,
    blocks,
    ...(youtubeDemo.valid && youtubeDemo.video ? { videos: [youtubeDemo.video] } : {}),
    date: '01/12/2026',
    author: 'Ban Truyền Thông Trường TH Lê Lợi',
    imageUrl: 'https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=1000&q=80',
    imageCaption: 'Khuôn viên xanh – sạch – đẹp của Trường Tiểu học Lê Lợi.',
    isFeatured: true,
    status: 'published',
  };
}

export default function App() {
  const [currentSection, setCurrentSection] = useState<NavSection>(() => {
    const initialDeepLink = parseDeepLinkFromLocation();
    return initialDeepLink ? initialDeepLink.section : 'home';
  });
  const [content, setContent] = useState<SiteContent>(() => {
    const initial = loadSiteContent();
    // Trong Google AI Studio Preview ONLY: chèn 1 bài mẫu đa phương tiện sạch (văn bản + ảnh + YouTube)
    // để người dùng kiểm chứng trực quan — tuyệt đối không ghi vào Firebase Production.
    const newsWithPreviewShowcase =
      isTrustedPreviewEnvironment() &&
      !initial.news.some((n) => n.id === PREVIEW_MULTIMEDIA_SHOWCASE_ID)
        ? [buildPreviewMultimediaShowcaseNews(), ...initial.news]
        : initial.news;
    // Tách biệt tuyệt đối dữ liệu công khai và dữ liệu học sinh riêng tư:
    // Người chưa đăng nhập không bao giờ có sẵn danh sách học sinh trong trạng thái công khai.
    return { ...initial, news: newsWithPreviewShowcase, students: [] };
  });
  const [selectedNews, setSelectedNews] = useState<NewsItem | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareableArticlePayload | null>(null);
  const [activeArticleSeo, setActiveArticleSeo] = useState<ShareableArticlePayload | null>(null);
  const [pendingDeepLink, setPendingDeepLink] = useState<ParsedDeepLinkTarget | null>(() =>
    parseDeepLinkFromLocation()
  );
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [pendingActivityId, setPendingActivityId] = useState<string | null>(null);
  const [pendingGalleryPhotoId, setPendingGalleryPhotoId] = useState<string | null>(null);
  const [pendingGalleryAlbumId, setPendingGalleryAlbumId] = useState<string | null>(null);
  const [pendingDocumentFocus, setPendingDocumentFocus] = useState<{
    id: string;
    title: string;
  } | null>(null);

  // Trạng thái dữ liệu học sinh riêng tư (chỉ nạp từ Firebase khi đã xác thực quyền quản trị)
  const [privateStudents, setPrivateStudents] = useState<StudentRecord[]>([]);
  const [privateStudentsLoading, setPrivateStudentsLoading] = useState<boolean>(false);
  const [privateStudentsLoaded, setPrivateStudentsLoaded] = useState<boolean>(false);
  const [privateStudentsError, setPrivateStudentsError] = useState<string | null>(null);
  const authSessionVersionRef = useRef<number>(0);

  // Authentication states
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isPreviewMode, setIsPreviewMode] = useState<boolean>(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState<boolean>(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTabKey>('school');

  // Admissions new registrations notification counter & summary modal
  const [isAdmissionsSummaryOpen, setIsAdmissionsSummaryOpen] = useState<boolean>(false);
  const [pendingRegistrationsCount, setPendingRegistrationsCount] = useState<number>(() => {
    if (isTrustedPreviewEnvironment()) {
      return MOCK_PREVIEW_ADMISSIONS.filter((r) => r.status === 'pending').length;
    }
    return getStoredRegistrations().filter((r) => r.status === 'pending').length;
  });

  useEffect(() => {
    const handleUpdate = () => {
      setPendingRegistrationsCount(
        getStoredRegistrations().filter((r) => r.status === 'pending').length
      );
    };
    window.addEventListener(ADMISSIONS_UPDATE_EVENT, handleUpdate);
    return () => window.removeEventListener(ADMISSIONS_UPDATE_EVENT, handleUpdate);
  }, []);

  // Feedback submissions notification counter & state
  const [feedbackList, setFeedbackList] = useState(() => {
    if (isTrustedPreviewEnvironment()) {
      return MOCK_PREVIEW_FEEDBACK;
    }
    return getStoredFeedback();
  });
  const pendingFeedbackCount = feedbackList.filter((f) => f.status === 'pending').length;

  useEffect(() => {
    const handleFeedbackUpdate = () => {
      setFeedbackList(getStoredFeedback());
    };
    window.addEventListener(FEEDBACK_UPDATE_EVENT, handleFeedbackUpdate);
    window.addEventListener(NEW_FEEDBACK_NOTIFICATION_EVENT, handleFeedbackUpdate);
    return () => {
      window.removeEventListener(FEEDBACK_UPDATE_EVENT, handleFeedbackUpdate);
      window.removeEventListener(NEW_FEEDBACK_NOTIFICATION_EVENT, handleFeedbackUpdate);
    };
  }, []);

  // Member & Parent Firebase Auth states (độc lập hoàn toàn với phiên Quản trị)
  const [currentMember, setCurrentMember] = useState<MemberUser | null>(null);
  const [currentParent, setCurrentParent] = useState<ParentUser | null>(null);
  const [parentChildren, setParentChildren] = useState<StudentResultRecord[]>([]);
  const [parentChildrenLoading, setParentChildrenLoading] = useState<boolean>(false);
  const [parentChildrenError, setParentChildrenError] = useState<string | null>(null);
  const [isMemberModalOpen, setIsMemberModalOpen] = useState<boolean>(false);
  const [memberLogList, setMemberLogList] = useState<MemberUser[]>([]);
  const firebaseUserVersionRef = useRef<number>(0);

  // RBAC role & Teacher direct-publishing workspace state
  const [currentUserRole, setCurrentUserRole] = useState<UserRoleRecord | null>(null);
  const [adminRoleRecord, setAdminRoleRecord] = useState<UserRoleRecord | null>(null);
  const [isTeacherWorkspaceOpen, setIsTeacherWorkspaceOpen] = useState<boolean>(false);
  const [teacherInitialSection, setTeacherInitialSection] = useState<MainSectionScopeKey | undefined>(
    undefined
  );
  const [granularBundle, setGranularBundle] = useState<GranularPublicBundle | null>(null);
  const [publicSyncStatus, setPublicSyncStatus] = useState<DataSyncStatus>(() =>
    !isTrustedPreviewEnvironment() && isFirebaseConfigured() ? 'loading' : 'loaded'
  );
  const [granularLoaded, setGranularLoaded] = useState<boolean>(
    () => isTrustedPreviewEnvironment() || !isFirebaseConfigured()
  );
  const [publicSyncError, setPublicSyncError] = useState<string | null>(null);
  const [pendingEditorialEditTarget, setPendingEditorialEditTarget] =
    useState<InitialEditorialEditTarget | null>(null);
  const lastPublicRefreshAtRef = useRef<number>(0);

  const refreshPublishedGranularContent = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      if (isTrustedPreviewEnvironment() || !isFirebaseConfigured()) {
        setGranularLoaded(true);
        return;
      }
      try {
        const bundle = await fetchPublishedGranularContent();
        setGranularBundle(bundle);
        setPublicSyncError(null);
        setPublicSyncStatus('loaded');
        lastPublicRefreshAtRef.current = Date.now();
      } catch (err) {
        const classified = classifyFirestoreError(err);
        console.warn('Không tải được nội dung phân quyền từ Firestore:', classified.message);
        // KHÔNG xóa granularBundle hiện có khi lỗi mạng / 403 / lỗi Firebase
        setPublicSyncStatus(
          classified.code === 'offline'
            ? 'offline'
            : classified.code === 'permission_denied'
            ? 'permission_denied'
            : 'firebase_error'
        );
        setPublicSyncError(classified.message);
        if (options?.throwOnError) {
          throw err;
        }
      } finally {
        setGranularLoaded(true);
      }
    },
    []
  );

  const effectivePublicContent = React.useMemo(
    () => mergeGranularBundleOntoContent(content, granularBundle),
    [content, granularBundle]
  );

  // Đồng bộ ngay bài viết tin tức đang mở xem chi tiết khi Quản trị viên / Giáo viên vừa chỉnh sửa
  useEffect(() => {
    setSelectedNews((prev) => {
      if (!prev) return null;
      const refreshed = effectivePublicContent.news.find((n) => n.id === prev.id);
      if (!refreshed) return prev;
      return JSON.stringify(refreshed) === JSON.stringify(prev) ? prev : refreshed;
    });
  }, [effectivePublicContent.news]);

  // Tải kết quả học tập CHỈ của con em phụ huynh đã liên kết trong /parentLinks/{uid}
  const loadLinkedParentChildren = useCallback(async (uid: string) => {
    const reqVer = firebaseUserVersionRef.current;
    setParentChildrenLoading(true);
    setParentChildrenError(null);
    try {
      const { children } = await fetchParentChildrenResults(uid);
      if (reqVer !== firebaseUserVersionRef.current) return;
      setParentChildren(children);
      setParentChildrenError(null);
    } catch (err: any) {
      if (reqVer !== firebaseUserVersionRef.current) return;
      setParentChildren([]);
      setParentChildrenError(
        err?.message || 'Không thể tải kết quả học tập của con em từ Firebase.'
      );
    } finally {
      if (reqVer === firebaseUserVersionRef.current) {
        setParentChildrenLoading(false);
      }
    }
  }, []);

  // Tự động khôi phục phiên Thành viên Google / Phụ huynh qua Firebase Auth chính thức khi tải lại trang
  useEffect(() => {
    if (isTrustedPreviewEnvironment()) return;

    void completeGoogleRedirectIfAny()
      .then((redirectedMember) => {
        if (redirectedMember) {
          setCurrentMember(redirectedMember);
          setMemberLogList((prev) => [
            redirectedMember,
            ...prev.filter((m) => m.email !== redirectedMember.email),
          ]);
        }
      })
      .catch((err) => {
        console.warn('Hoàn tất chuyển hướng Google Auth chưa thành công:', err);
      });

    const unsubscribe = subscribeToFirebaseAuth((fbUser) => {
      firebaseUserVersionRef.current += 1;
      const version = firebaseUserVersionRef.current;

      if (!fbUser) {
        setCurrentMember(null);
        setCurrentUserRole(null);
        setIsTeacherWorkspaceOpen(false);
        setCurrentParent(null);
        setParentChildren([]);
        setParentChildrenError(null);
        setParentChildrenLoading(false);
        return;
      }

      if (isVerifiedGoogleFirebaseUser(fbUser)) {
        const member = buildMemberFromFirebaseUser(fbUser);
        setCurrentMember(member);
        setMemberLogList((prev) => [
          member,
          ...prev.filter((m) => m.email !== member.email),
        ]);
        // Đọc vai trò & quyền chính thức từ /userRoles/{uid} (không tự nâng quyền ở frontend)
        void fetchCurrentUserRoleRecord(false)
          .then((roleRec) => {
            if (version !== firebaseUserVersionRef.current) return;
            setCurrentUserRole(roleRec);
          })
          .catch(() => {
            if (version !== firebaseUserVersionRef.current) return;
            setCurrentUserRole(null);
          });

        // Thành viên Google mặc định KHÔNG có quyền xem dữ liệu học sinh;
        // chỉ hiển thị kết quả con em nếu Quản trị viên đã chủ động liên kết UID này trong parentLinks/{uid}.
        setParentChildrenLoading(true);
        void fetchParentChildrenResults(fbUser.uid)
          .then(({ link, children }) => {
            if (version !== firebaseUserVersionRef.current) return;
            if (link && link.studentIds.length > 0) {
              setCurrentParent(buildParentFromFirebaseUser(fbUser, true));
              setParentChildren(children);
            } else {
              setCurrentParent(null);
              setParentChildren([]);
            }
            setParentChildrenError(null);
          })
          .catch(() => {
            if (version !== firebaseUserVersionRef.current) return;
            setCurrentParent(null);
            setParentChildren([]);
          })
          .finally(() => {
            if (version === firebaseUserVersionRef.current) {
              setParentChildrenLoading(false);
            }
          });
      } else {
        // Tài khoản Phụ huynh đăng nhập bằng Email / Mật khẩu
        setCurrentMember(null);
        setCurrentUserRole(null);
        setIsTeacherWorkspaceOpen(false);
        const parent = buildParentFromFirebaseUser(fbUser, true);
        setCurrentParent(parent);
        void loadLinkedParentChildren(fbUser.uid);
      }
    });

    return () => unsubscribe();
  }, [loadLinkedParentChildren]);

  // Universal Card Editor state
  const [editCardData, setEditCardData] = useState<EditableCardPayload | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const adminNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAdminNotice = useCallback(() => {
    if (adminNoticeTimerRef.current) {
      clearTimeout(adminNoticeTimerRef.current);
      adminNoticeTimerRef.current = null;
    }
    setAdminNotice(null);
  }, []);

  /**
   * Hiển thị thông báo quản trị có kiểm soát vòng đời:
   * - Khi `sticky: true` (ví dụ đang lưu lên Firebase), KHÔNG tự động ẩn trước khi thao tác kết thúc.
   * - Khi thao tác hoàn tất, hủy bộ hẹn giờ cũ trước khi đặt thời gian tự ẩn mới.
   */
  const showAdminNotice = useCallback(
    (message: string, options?: { sticky?: boolean; durationMs?: number }) => {
      if (adminNoticeTimerRef.current) {
        clearTimeout(adminNoticeTimerRef.current);
        adminNoticeTimerRef.current = null;
      }
      setAdminNotice(message);
      if (!options?.sticky) {
        const duration = options?.durationMs ?? (message.startsWith('❌') ? 7000 : 4500);
        adminNoticeTimerRef.current = setTimeout(() => {
          setAdminNotice(null);
          adminNoticeTimerRef.current = null;
        }, duration);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (adminNoticeTimerRef.current) {
        clearTimeout(adminNoticeTimerRef.current);
      }
    };
  }, []);

  // Hidden admin button toggle state (Ctrl + K)
  const [showAdminButton, setShowAdminButton] = useState<boolean>(false);

  // Hàm đăng xuất thống nhất cho Quản trị viên (dọn sạch cache dữ liệu nhạy cảm trên máy dùng chung)
  const handleAdminLogout = () => {
    logoutOnline();
    // Tăng phiên bản phiên làm việc để vô hiệu hóa mọi yêu cầu bất đồng bộ đang chạy (tránh dữ liệu cũ quay lại)
    authSessionVersionRef.current += 1;
    setIsAdmin(false);
    setAdminRoleRecord(null);
    setIsPreviewMode(false);
    setPrivateStudents([]);
    setPrivateStudentsLoaded(false);
    setPrivateStudentsLoading(false);
    setPrivateStudentsError(null);
    setShowAdminButton(false);
    setIsAdminModalOpen(false);
    setPendingEditorialEditTarget(null);
    setEditCardData(null);
    setIsEditModalOpen(false);
    // Dọn sạch bộ nhớ đệm nhạy cảm (tuyển sinh, góp ý) khi quản trị viên đăng xuất
    try {
      window.dispatchEvent(new Event('th_leloi_admin_logout'));
      localStorage.removeItem('th_leloi_admissions_registrations_v2');
      localStorage.removeItem('th_leloi_deleted_admission_ids');
      localStorage.removeItem('th_leloi_feedback_submissions');
      localStorage.removeItem('th_leloi_deleted_feedback_ids');
    } catch {}
    showAdminNotice('Đã đăng xuất an toàn khỏi chế độ quản trị.', { durationMs: 3500 });
  };

  // Đọc danh sách học sinh riêng tư từ Firebase (chỉ khi có phiên quản trị hợp lệ)
  const loadAdminPrivateStudents = useCallback(async (previewFlag: boolean): Promise<StudentRecord[]> => {
    const requestVersion = authSessionVersionRef.current;

    if (previewFlag && isTrustedPreviewEnvironment()) {
      const previewList = structuredClone(MOCK_PREVIEW_STUDENTS);
      if (requestVersion === authSessionVersionRef.current) {
        setPrivateStudents(previewList);
        setPrivateStudentsLoaded(true);
        setPrivateStudentsError(null);
        setPrivateStudentsLoading(false);
      }
      return previewList;
    }

    if (!isOnlineAuthenticated() || !hasPermission('admin')) {
      if (requestVersion === authSessionVersionRef.current) {
        setPrivateStudents([]);
        setPrivateStudentsLoaded(false);
        setPrivateStudentsLoading(false);
      }
      throw new Error('Phiên đăng nhập quản trị không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
    }

    setPrivateStudentsLoading(true);
    setPrivateStudentsError(null);
    try {
      const loaded = await loadPrivateStudents();
      // Chống race condition: nếu quản trị viên đã đăng xuất trước khi Firebase phản hồi, hủy cập nhật UI
      if (requestVersion !== authSessionVersionRef.current || !isOnlineAuthenticated()) {
        return [];
      }
      const normalized = (loaded || []).map((st) => ({
        ...st,
        campus: st.campus || 'Trường chính',
      }));
      setPrivateStudents(normalized);
      setPrivateStudentsLoaded(true);
      setPrivateStudentsError(null);
      return normalized;
    } catch (err: any) {
      if (requestVersion !== authSessionVersionRef.current) {
        return [];
      }
      const errMsg = err?.message || 'Không thể tải danh sách học sinh từ Firebase.';
      setPrivateStudentsError(errMsg);
      // Nếu token hết hạn và onlineStore đã thu hồi phiên, yêu cầu đăng nhập lại và xóa dữ liệu khỏi UI
      if (!isOnlineAuthenticated()) {
        setIsAdmin(false);
        setIsPreviewMode(false);
        setPrivateStudents([]);
        setPrivateStudentsLoaded(false);
      }
      throw new Error(errMsg);
    } finally {
      if (requestVersion === authSessionVersionRef.current) {
        setPrivateStudentsLoading(false);
      }
    }
  }, []);

  // Xác định chính xác phiên xác thực quản trị đang hoạt động (tránh nhầm lẫn token giữa Admin REST và thành viên Google SDK)
  const getActiveAdminActorOptions = useCallback((): ActorResolutionOptions => {
    if (isOnlineAuthenticated()) {
      const restSession = getOnlineSession();
      return {
        preferAdminRestSession: true,
        expectedUid: restSession?.uid || undefined,
      };
    }
    return {
      preferAdminRestSession: false,
      expectedUid: currentUserRole?.uid || adminRoleRecord?.uid || undefined,
    };
  }, [currentUserRole?.uid, adminRoleRecord?.uid]);

  // Kích hoạt phiên quản trị sau khi đăng nhập thành công và đồng bộ ngay danh sách học sinh riêng tư + vai trò RBAC
  const handleSyncPrivateStudentsAfterLogin = useCallback(
    async (previewFlag: boolean): Promise<StudentRecord[]> => {
      authSessionVersionRef.current += 1;
      setIsAdmin(true);
      setIsPreviewMode(previewFlag);
      if (!previewFlag) {
        void fetchCurrentUserRoleRecord(true)
          .then((rec) => setAdminRoleRecord(rec))
          .catch(() => {});
      }
      return loadAdminPrivateStudents(previewFlag);
    },
    [loadAdminPrivateStudents]
  );

  // Lưu danh sách học sinh riêng tư lên Firebase và đọc lại từ Firebase để đối chiếu xác nhận
  const handleSavePrivateStudents = useCallback(
    async (studentsToSave: StudentRecord[]): Promise<StudentRecord[]> => {
      if (!Array.isArray(studentsToSave) || studentsToSave.length === 0) {
        throw new Error('Không cho phép lưu hoặc ghi đè danh sách học sinh bằng danh sách rỗng.');
      }

      const validatedStudents = deduplicateStudents(studentsToSave);
      if (validatedStudents.length === 0) {
        throw new Error('Danh sách học sinh không có bản ghi hợp lệ để lưu.');
      }

      if (isPreviewMode && isTrustedPreviewEnvironment()) {
        setPrivateStudents(validatedStudents);
        setPrivateStudentsLoaded(true);
        setPrivateStudentsError(null);
        return validatedStudents;
      }

      if (!isOnlineAuthenticated() || !hasPermission('admin')) {
        setIsAdmin(false);
        setPrivateStudents([]);
        setPrivateStudentsLoaded(false);
        throw new Error('Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại để lưu dữ liệu.');
      }

      const requestVersion = authSessionVersionRef.current;
      await savePrivateStudents(validatedStudents);

      // Đọc lại từ Firebase để đối chiếu chắc chắn dữ liệu đã được lưu thành công
      const verified = await loadPrivateStudents();
      if (requestVersion !== authSessionVersionRef.current || !isOnlineAuthenticated()) {
        return [];
      }

      const normalizedVerified = (verified || []).map((st) => ({
        ...st,
        campus: st.campus || 'Trường chính',
      }));
      setPrivateStudents(normalizedVerified);
      setPrivateStudentsLoaded(true);
      setPrivateStudentsError(null);

      return normalizedVerified;
    },
    [isPreviewMode]
  );

  // Nếu có phiên quản trị Firebase hợp lệ sau khi khôi phục trạng thái, tự động nạp danh sách học sinh & vai trò RBAC
  useEffect(() => {
    if (isTrustedPreviewEnvironment()) return;
    if (isOnlineAuthenticated() && hasPermission('admin')) {
      if (!isAdmin) {
        setIsAdmin(true);
        setIsPreviewMode(false);
      }
      if (!adminRoleRecord) {
        void fetchCurrentUserRoleRecord(true)
          .then((rec) => setAdminRoleRecord(rec))
          .catch(() => {});
      }
      if (!privateStudentsLoaded && !privateStudentsLoading && !privateStudentsError) {
        void loadAdminPrivateStudents(false).catch(() => {});
      }
    }
  }, [
    isAdmin,
    adminRoleRecord,
    privateStudentsLoaded,
    privateStudentsLoading,
    privateStudentsError,
    loadAdminPrivateStudents,
  ]);

  // Nạp các mục nội dung đã xuất bản trực tiếp theo phân quyền (newsItems, activityItems, galleryItems, documentItems, sectionContents)
  useEffect(() => {
    void refreshPublishedGranularContent();
  }, [refreshPublishedGranularContent]);

  // Initialize admissions & feedback real-time sync with server & multi-tab
  // BẢO VỆ CHẾ ĐỘ XEM TRƯỚC: Môi trường xem trước AI Studio hoàn toàn không gọi sync hay polling với Firestore production
  useEffect(() => {
    if (isTrustedPreviewEnvironment()) {
      return;
    }
    initAdmissionsSync();
    initFeedbackSync();
  }, []);

  // Đồng bộ tức thì số hồ sơ tuyển sinh & ý kiến đóng góp ngay khi Quản trị viên đăng nhập (cập nhật ngay 2 nút thông báo trên đầu trang)
  useEffect(() => {
    if (isTrustedPreviewEnvironment() || isPreviewMode) return;
    if (!isAdmin) return;
    void syncAdmissionsWithFirestore(false).catch(() => {});
    void syncFeedbackWithFirestore(false).catch(() => {});
  }, [isAdmin, isPreviewMode]);

  // Nạp bảng ánh xạ trang chia sẻ tĩnh Open Graph (share-manifest.json) để nút Chia sẻ tự dùng URL ảnh riêng cho Zalo/Facebook
  useEffect(() => {
    void loadShareManifest();
  }, []);

  // SEO update on navigation or active shared/viewed article
  useEffect(() => {
    if (activeArticleSeo) {
      updateArticleSeo(activeArticleSeo, currentSection);
    } else {
      updatePageSeo(currentSection);
    }
  }, [activeArticleSeo, currentSection]);

  // Hàm tải nội dung công khai từ Cloud Firestore (hoặc JSON dự phòng khi chưa cấu hình Firebase)
  // - KHÔNG hồi sinh bài tin tức/hoạt động mặc định đã bị xóa trên Firebase Production
  // - KHÔNG xóa dữ liệu đang hiển thị khi gặp lỗi mạng / 403 / lỗi máy chủ
  const reloadLivePublicContent = useCallback(async () => {
    if (isTrustedPreviewEnvironment()) return;
    const usingFirebase = isFirebaseConfigured();
    try {
      const remoteData = usingFirebase
        ? await loadOnlineContent()
        : await fetchRemoteSiteContent();

      if (!remoteData || !remoteData.schoolInfo) {
        if (usingFirebase) {
          setPublicSyncStatus((prev) => (prev === 'loading' ? 'empty' : prev));
        }
        return;
      }
      if (!usingFirebase && !confirmRemotePublished(remoteData as SiteContent)) {
        return;
      }

      const remoteSchoolInfo = remoteData.schoolInfo;
      setContent((prev) => ({
        ...prev,
        ...remoteData,
        // Trên Firebase Production: danh sách news/activities từ siteData/publicContent là nguồn chuẩn,
        // tuyệt đối không tự trộn ngược lại bài mẫu `news-*` cũ từ localStorage/INITIAL_SITE_CONTENT.
        news: Array.isArray(remoteData.news) ? remoteData.news : prev.news,
        activities: Array.isArray(remoteData.activities) ? remoteData.activities : prev.activities,
        gallery: Array.isArray(remoteData.gallery) ? remoteData.gallery : prev.gallery,
        galleryAlbums: Array.isArray(remoteData.galleryAlbums)
          ? remoteData.galleryAlbums
          : prev.galleryAlbums || [],
        // Giữ tách biệt tuyệt đối: publicContent không bao giờ chứa hoặc ghi đè danh sách học sinh riêng tư
        students: [],
        schoolInfo: {
          ...prev.schoolInfo,
          ...remoteSchoolInfo,
          stats: {
            ...prev.schoolInfo.stats,
            ...(remoteSchoolInfo.stats || {}),
          },
        },
      }));
      setPublicSyncStatus('loaded');
      setPublicSyncError(null);
      lastPublicRefreshAtRef.current = Date.now();
    } catch (error) {
      const classified = classifyFirestoreError(error);
      console.error('Không tải được dữ liệu trực tuyến:', classified.message);
      setPublicSyncStatus(
        classified.code === 'offline'
          ? 'offline'
          : classified.code === 'permission_denied'
          ? 'permission_denied'
          : 'firebase_error'
      );
      setPublicSyncError(classified.message);
    }
  }, []);

  // Tải nội dung công khai khi mở website
  useEffect(() => {
    if (isTrustedPreviewEnvironment()) return;
    void reloadLivePublicContent();
  }, [reloadLivePublicContent]);

  // Đồng bộ nhẹ giữa các trình duyệt/tab khi người dùng quay lại tab (chống spam đọc Firestore, giãn cách >= 60 giây)
  useEffect(() => {
    if (isTrustedPreviewEnvironment() || !isFirebaseConfigured()) return;
    const handleVisibilityRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastPublicRefreshAtRef.current < 60000) return;
      void reloadLivePublicContent();
      void refreshPublishedGranularContent();
    };
    document.addEventListener('visibilitychange', handleVisibilityRefresh);
    return () => document.removeEventListener('visibilitychange', handleVisibilityRefresh);
  }, [reloadLivePublicContent, refreshPublishedGranularContent]);

  // Keyboard shortcut Ctrl+K or Cmd+K to toggle admin button visibility and modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowAdminButton((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const getSectionHashPath = useCallback((section: NavSection): string => {
    const hashMap: Record<NavSection, string> = {
      home: '',
      about: 'gioi-thieu',
      staff: 'ban-giam-hieu',
      news: 'tin-tuc',
      activities: 'hoat-dong',
      admissions: 'tuyen-sinh',
      'student-lookup': 'tra-cuu',
      documents: 'tai-lieu',
      gallery: 'thu-vien-anh',
      contact: 'lien-he',
      search: 'tim-kiem',
    };
    return hashMap[section] || '';
  }, []);

  // Đồng bộ địa chỉ trình duyệt (URL riêng cho từng bài viết) và thẻ SEO khi mở / đóng chi tiết bài đăng công khai
  const syncArticleUrlAndSeo = useCallback(
    (payload: ShareableArticlePayload | null, sectionOverride?: NavSection) => {
      const targetSection = sectionOverride || currentSection;
      setActiveArticleSeo(payload);
      if (typeof window === 'undefined') return;
      try {
        if (payload) {
          const nextUrl = `${window.location.pathname}?loai=${encodeURIComponent(
            payload.slug
          )}&id=${encodeURIComponent(payload.id)}`;
          window.history.replaceState(null, '', nextUrl);
        } else {
          const hashPath = getSectionHashPath(targetSection);
          const cleanUrl = hashPath
            ? `${window.location.pathname}#${hashPath}`
            : window.location.pathname;
          window.history.replaceState(null, '', cleanUrl);
        }
      } catch {
        // Bỏ qua trong môi trường sandbox hạn chế History API
      }
    },
    [currentSection, getSectionHashPath]
  );

  // Mở / đóng bài viết Tin tức kèm đồng bộ URL riêng & SEO
  const handleSelectNews = useCallback(
    (news: NewsItem | null, switchToNewsSection = false) => {
      setSelectedNews(news);
      if (news) {
        setDeepLinkNotice(null);
        if (switchToNewsSection) {
          setCurrentSection('news');
        }
        const payload = buildNewsSharePayload(news);
        syncArticleUrlAndSeo(payload, 'news');
      } else {
        syncArticleUrlAndSeo(null, switchToNewsSection ? 'news' : currentSection);
      }
    },
    [syncArticleUrlAndSeo, currentSection]
  );

  // Sync route from URL query/hash if user refreshes, navigates back/forward, or opens a shared deep link
  useEffect(() => {
    const syncRouteFromLocation = () => {
      const deepLink = parseDeepLinkFromLocation(window.location);
      if (deepLink) {
        setCurrentSection(deepLink.section);
        setPendingDeepLink(deepLink);
        setDeepLinkNotice(null);
        return;
      }

      const rawHash = window.location.hash.replace('#', '');
      const [hashPath, queryString] = rawHash.split('?');
      const validSections: Record<string, NavSection> = {
        'trang-chu': 'home',
        'gioi-thieu': 'about',
        'ban-giam-hieu': 'staff',
        'doi-ngu': 'staff',
        'tin-tuc': 'news',
        'hoat-dong': 'activities',
        'tuyen-sinh': 'admissions',
        'tra-cuu': 'student-lookup',
        'tai-lieu': 'documents',
        'thu-vien-anh': 'gallery',
        'lien-he': 'contact',
        'tim-kiem': 'search',
      };
      if (hashPath && validSections[hashPath]) {
        setCurrentSection(validSections[hashPath]);
        setSelectedNews(null);
        setActiveArticleSeo(null);
        if (hashPath === 'tim-kiem' && queryString) {
          const params = new URLSearchParams(queryString);
          const q = params.get('q');
          if (q !== null) {
            setGlobalSearchQuery(cleanSearchQuery(q));
          }
        }
      }
    };
    syncRouteFromLocation();
    window.addEventListener('hashchange', syncRouteFromLocation);
    window.addEventListener('popstate', syncRouteFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncRouteFromLocation);
      window.removeEventListener('popstate', syncRouteFromLocation);
    };
  }, []);

  // Tự động phân giải liên kết chia sẻ công khai (?loai=...&id=... hoặc #chuyen-muc?id=...)
  // Chỉ mở nội dung công khai (status !== 'draft'), tuyệt đối không lộ dữ liệu riêng tư hay hồ sơ học sinh
  useEffect(() => {
    if (!pendingDeepLink) return;

    const { type: contentType, id, section } = pendingDeepLink;
    if (currentSection !== section) {
      setCurrentSection(section);
    }

    if (contentType === 'news') {
      const found = effectivePublicContent.news.find(
        (n) => n.id === id && n.status !== 'draft'
      );
      if (found) {
        setSelectedNews(found);
        const payload = buildNewsSharePayload(found);
        syncArticleUrlAndSeo(payload, 'news');
        setPendingDeepLink(null);
        setDeepLinkNotice(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    } else if (contentType === 'activity') {
      const found = effectivePublicContent.activities.find(
        (a) => a.id === id && a.status !== 'draft'
      );
      if (found) {
        setPendingActivityId(found.id);
        setPendingDeepLink(null);
        setDeepLinkNotice(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    } else if (contentType === 'gallery-photo') {
      const found = effectivePublicContent.gallery.find(
        (g) => g.id === id && g.status !== 'draft'
      );
      if (found) {
        setPendingGalleryAlbumId(null);
        setPendingGalleryPhotoId(found.id);
        setPendingDeepLink(null);
        setDeepLinkNotice(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    } else if (contentType === 'gallery-album') {
      const found = (effectivePublicContent.galleryAlbums || []).find(
        (a) => a.id === id && a.status !== 'draft'
      );
      if (found) {
        setPendingGalleryPhotoId(null);
        setPendingGalleryAlbumId(found.id);
        setPendingDeepLink(null);
        setDeepLinkNotice(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    } else if (contentType === 'document') {
      const found = effectivePublicContent.documents.find(
        (d) => d.id === id && d.status !== 'draft'
      );
      if (found) {
        setPendingDocumentFocus({ id: found.id, title: '' });
        setPendingDeepLink(null);
        setDeepLinkNotice(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    // Chỉ thông báo không tìm thấy sau khi cả publicContent lẫn granular Firestore đã tải xong
    if (publicSyncStatus !== 'loading' && granularLoaded) {
      setPendingDeepLink(null);
      setDeepLinkNotice(
        'Bài viết hoặc nội dung bạn mở không tồn tại hoặc chưa được công khai trên Cổng thông tin nhà trường.'
      );
    }
  }, [
    pendingDeepLink,
    effectivePublicContent,
    publicSyncStatus,
    granularLoaded,
    currentSection,
    syncArticleUrlAndSeo,
  ]);

  // Update URL when section changes (clears stale article query parameters cleanly)
  const handleNavigate = (section: NavSection) => {
    setCurrentSection(section);
    setPendingDeepLink(null);
    setDeepLinkNotice(null);
    setSelectedNews(null);
    setActiveArticleSeo(null);
    const hashPath = getSectionHashPath(section);
    const cleanUrl = hashPath
      ? `${window.location.pathname}#${hashPath}`
      : window.location.pathname;
    try {
      window.history.pushState(null, '', cleanUrl);
    } catch {
      if (hashPath) {
        window.location.hash = hashPath;
      }
    }
  };

  const handleGlobalSearch = useCallback((rawQuery: string) => {
    const cleaned = cleanSearchQuery(rawQuery);
    setGlobalSearchQuery(cleaned);
    setCurrentSection('search');
    setSelectedNews(null);
    setActiveArticleSeo(null);
    setPendingDeepLink(null);
    setDeepLinkNotice(null);
    const nextHash = cleaned
      ? `tim-kiem?q=${encodeURIComponent(cleaned)}`
      : 'tim-kiem';
    try {
      window.history.pushState(null, '', `${window.location.pathname}#${nextHash}`);
    } catch {
      window.location.hash = nextHash;
    }
  }, []);

  const handleOpenSearchResult = useCallback(
    (result: SiteSearchResultItem) => {
      if (result.type === 'news' && result.newsItem) {
        handleSelectNews(result.newsItem, true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (result.type === 'activities' && result.activityItem) {
        setPendingActivityId(result.activityItem.id);
        handleNavigate('activities');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (result.type === 'gallery') {
        if (result.subType === 'album' && result.galleryAlbum) {
          setPendingGalleryPhotoId(null);
          setPendingGalleryAlbumId(result.galleryAlbum.id);
        } else if (result.galleryItem) {
          setPendingGalleryAlbumId(null);
          setPendingGalleryPhotoId(result.galleryItem.id);
        }
        handleNavigate('gallery');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (result.type === 'documents' && result.documentItem) {
        setPendingDocumentFocus({
          id: result.documentItem.id,
          title: '',
        });
        handleNavigate('documents');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [handleSelectNews]
  );

  // Open the card editor for ANY card — ưu tiên mở trình biên tập đa phương tiện đầy đủ nếu là bài đăng giáo viên trên Firestore
  const handleOpenEditCard = (payload: EditableCardPayload) => {
    if (!isPreviewMode && payload.itemId && granularBundle) {
      if (
        payload.sectionKey === 'news' &&
        granularBundle.newsItems.some((n) => n.id === payload.itemId)
      ) {
        setPendingEditorialEditTarget({ kind: 'news', id: payload.itemId });
        setAdminInitialTab('editorial_posts');
        setIsAdminModalOpen(true);
        return;
      }
      if (
        payload.sectionKey === 'activities' &&
        granularBundle.activityItems.some((a) => a.id === payload.itemId)
      ) {
        setPendingEditorialEditTarget({ kind: 'activities', id: payload.itemId });
        setAdminInitialTab('editorial_posts');
        setIsAdminModalOpen(true);
        return;
      }
      if (
        payload.sectionKey === 'gallery' &&
        granularBundle.galleryItems.some((g) => g.id === payload.itemId)
      ) {
        setPendingEditorialEditTarget({ kind: 'gallery', id: payload.itemId });
        setAdminInitialTab('editorial_posts');
        setIsAdminModalOpen(true);
        return;
      }
      if (
        payload.sectionKey === 'documents' &&
        granularBundle.documentItems.some((d) => d.id === payload.itemId)
      ) {
        setPendingEditorialEditTarget({ kind: 'documents', id: payload.itemId });
        setAdminInitialTab('editorial_posts');
        setIsAdminModalOpen(true);
        return;
      }
    }

    const sanitizedPayload: EditableCardPayload =
      (payload.sectionKey === 'news' || payload.sectionKey === 'activities') &&
      containsMultimediaMarker(payload.content)
        ? {
            ...payload,
            content: extractPlainTextFromArticle({ content: payload.content }),
          }
        : payload;

    setEditCardData(sanitizedPayload);
    setIsEditModalOpen(true);
  };

  // Save changes from Universal Card Editor
  const handleSaveCard = (updatedCard: EditableCardPayload) => {
    const nextContent = { ...content };

    switch (updatedCard.sectionKey) {
      case 'schoolInfo':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          name: updatedCard.title || nextContent.schoolInfo.name,
          slogan: updatedCard.subtitle || nextContent.schoolInfo.slogan,
          heroDescription: updatedCard.content || nextContent.schoolInfo.heroDescription,
          heroBadge: updatedCard.extraField1Value || nextContent.schoolInfo.heroBadge,
          fullAddress: updatedCard.extraField2Value || nextContent.schoolInfo.fullAddress,
          stats: {
            ...nextContent.schoolInfo.stats,
            standardLevel: updatedCard.extraField3Value || nextContent.schoolInfo.stats.standardLevel,
          },
          establishedYear: updatedCard.extraField4Value || nextContent.schoolInfo.establishedYear,
          phone: updatedCard.extraField5Value || nextContent.schoolInfo.phone,
          email: updatedCard.extraField6Value || nextContent.schoolInfo.email,
        };
        break;

      case 'schoolStats':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          statsAcademicYear: updatedCard.subtitle || nextContent.schoolInfo.statsAcademicYear,
          leadershipText: updatedCard.content || nextContent.schoolInfo.leadershipText,
          stats: {
            ...nextContent.schoolInfo.stats,
            studentsCount: updatedCard.extraField1Value
              ? parseInt(updatedCard.extraField1Value.replace(/\D/g, ''), 10) || nextContent.schoolInfo.stats.studentsCount
              : nextContent.schoolInfo.stats.studentsCount,
            teachersCount: updatedCard.extraField2Value
              ? parseInt(updatedCard.extraField2Value.replace(/\D/g, ''), 10) || nextContent.schoolInfo.stats.teachersCount
              : nextContent.schoolInfo.stats.teachersCount,
            classesCount: updatedCard.extraField3Value
              ? parseInt(updatedCard.extraField3Value.replace(/\D/g, ''), 10) || nextContent.schoolInfo.stats.classesCount
              : nextContent.schoolInfo.stats.classesCount,
            branchesCount: updatedCard.extraField4Value
              ? parseInt(updatedCard.extraField4Value.replace(/\D/g, ''), 10) || nextContent.schoolInfo.stats.branchesCount
              : nextContent.schoolInfo.stats.branchesCount,
          },
        };
        break;

      case 'mainCampus':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          mainCampusName: updatedCard.title || nextContent.schoolInfo.mainCampusName,
          mainCampusTag: updatedCard.subtitle || nextContent.schoolInfo.mainCampusTag,
          fullAddress: updatedCard.content || nextContent.schoolInfo.fullAddress,
          mainCampusLeader: updatedCard.extraField1Value || nextContent.schoolInfo.mainCampusLeader,
          phone: updatedCard.extraField2Value || nextContent.schoolInfo.phone,
          email: updatedCard.extraField3Value || nextContent.schoolInfo.email,
        };
        break;

      case 'branch1':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          branch1Name: updatedCard.title || nextContent.schoolInfo.branch1Name,
          branch1Tag: updatedCard.subtitle || nextContent.schoolInfo.branch1Tag,
          branch1Address: updatedCard.content || nextContent.schoolInfo.branch1Address,
          branch1Leader: updatedCard.extraField1Value || nextContent.schoolInfo.branch1Leader,
          branch1Phone: updatedCard.extraField2Value || nextContent.schoolInfo.branch1Phone,
          branch1Note: updatedCard.extraField3Value || nextContent.schoolInfo.branch1Note,
        };
        break;

      case 'branch2':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          branch2Name: updatedCard.title || nextContent.schoolInfo.branch2Name,
          branch2Tag: updatedCard.subtitle || nextContent.schoolInfo.branch2Tag,
          branch2Address: updatedCard.content || nextContent.schoolInfo.branch2Address,
          branch2Leader: updatedCard.extraField1Value || nextContent.schoolInfo.branch2Leader,
          branch2Phone: updatedCard.extraField2Value || nextContent.schoolInfo.branch2Phone,
          branch2Note: updatedCard.extraField3Value || nextContent.schoolInfo.branch2Note,
        };
        break;

      case 'schoolSchedule':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          scheduleTitle: updatedCard.title || nextContent.schoolInfo.scheduleTitle,
          scheduleTag: updatedCard.subtitle || nextContent.schoolInfo.scheduleTag,
          scheduleDescription: updatedCard.content || nextContent.schoolInfo.scheduleDescription,
          scheduleMorningTime: updatedCard.extraField1Value || nextContent.schoolInfo.scheduleMorningTime,
          scheduleAfternoonTime: updatedCard.extraField2Value || nextContent.schoolInfo.scheduleAfternoonTime,
          scheduleReceptionTime: updatedCard.extraField3Value || nextContent.schoolInfo.scheduleReceptionTime,
        };
        break;

      case 'scheduleMorning':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          scheduleMorningTitle: updatedCard.title || nextContent.schoolInfo.scheduleMorningTitle,
          scheduleMorningTime: updatedCard.content || nextContent.schoolInfo.scheduleMorningTime,
        };
        break;

      case 'scheduleAfternoon':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          scheduleAfternoonTitle: updatedCard.title || nextContent.schoolInfo.scheduleAfternoonTitle,
          scheduleAfternoonTime: updatedCard.content || nextContent.schoolInfo.scheduleAfternoonTime,
        };
        break;

      case 'scheduleReception':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          scheduleReceptionTitle: updatedCard.title || nextContent.schoolInfo.scheduleReceptionTitle,
          scheduleReceptionTime: updatedCard.content || nextContent.schoolInfo.scheduleReceptionTime,
        };
        break;

      case 'principals':
        if (updatedCard.itemId) {
          nextContent.principals = nextContent.principals.map((p) =>
            p.id === updatedCard.itemId
              ? {
                  ...p,
                  name: updatedCard.title,
                  title: updatedCard.subtitle || p.title,
                  bio: updatedCard.content,
                  avatar: updatedCard.imageUrl || p.avatar,
                  roleScope: updatedCard.extraField1Value || p.roleScope,
                  campus: updatedCard.extraField2Value || p.campus,
                  phone: updatedCard.extraField3Value !== undefined ? updatedCard.extraField3Value : p.phone,
                  email: updatedCard.extraField4Value !== undefined ? updatedCard.extraField4Value : p.email,
                }
              : p
          );
        }
        break;

      case 'teachers':
        if (updatedCard.itemId) {
          nextContent.teachers = nextContent.teachers.map((t) =>
            t.id === updatedCard.itemId
              ? {
                  ...t,
                  name: updatedCard.title,
                  role: updatedCard.subtitle || t.role,
                  bio: updatedCard.content,
                  avatar: updatedCard.imageUrl || t.avatar,
                  subjectOrGrade: updatedCard.extraField1Value || t.subjectOrGrade,
                  campus: (updatedCard.extraField2Value as any) || t.campus,
                  achievements:
                    updatedCard.extraField3Value !== undefined
                      ? updatedCard.extraField3Value
                          .split(',')
                          .map((s) => s.trim())
                          .filter((s) => s.length > 0)
                      : t.achievements,
                  qualification: updatedCard.extraField4Value || t.qualification,
                }
              : t
          );
        }
        break;

      case 'news':
        if (updatedCard.itemId) {
          const existingGranularNews = granularBundle?.newsItems.find(
            (n) => n.id === updatedCard.itemId
          );
          if (existingGranularNews && !isPreviewMode) {
            const nextExternalUrl =
              updatedCard.extraField3Value !== undefined
                ? updatedCard.extraField3Value.trim()
                : (updatedCard.externalUrl ?? existingGranularNews.externalUrl ?? '').trim();
            const nextSourceName =
              updatedCard.extraField4Value !== undefined
                ? updatedCard.extraField4Value.trim()
                : (updatedCard.sourceName ?? existingGranularNews.sourceName ?? '').trim();
            const cleanInputText = sanitizeDisplayText(updatedCard.content || '');
            const existingParsed = parseArticleContentPayload({
              content: existingGranularNews.content,
              blocks: existingGranularNews.blocks,
              videos: existingGranularNews.videos,
            });
            const nextSummaryBase =
              cleanInputText ||
              existingParsed.plainText ||
              sanitizeDisplayText(existingGranularNews.summary);
            showAdminNotice('⏳ Đang cập nhật trực tiếp bài viết giáo viên trên Cloud Firestore...', {
              sticky: true,
            });
            void saveEditorialNewsItem(
              {
                title: updatedCard.title || existingGranularNews.title,
                category: existingGranularNews.category,
                categoryLabel: updatedCard.subtitle || existingGranularNews.categoryLabel,
                summary:
                  nextSummaryBase.length > 180
                    ? `${nextSummaryBase.slice(0, 180)}...`
                    : nextSummaryBase,
                content: cleanInputText || existingParsed.plainText,
                blocks: existingParsed.blocks.length > 0 ? existingParsed.blocks : undefined,
                videos: existingParsed.videos.length > 0 ? existingParsed.videos : undefined,
                date: updatedCard.extraField1Value || existingGranularNews.date,
                author: updatedCard.extraField2Value || existingGranularNews.author,
                imageUrl: updatedCard.imageUrl || existingGranularNews.imageUrl,
                isFeatured:
                  updatedCard.isFeatured !== undefined
                    ? updatedCard.isFeatured
                    : existingGranularNews.isFeatured,
                isExternalLink: Boolean(nextExternalUrl),
                externalUrl: nextExternalUrl || undefined,
                sourceName: nextSourceName || undefined,
                status: existingGranularNews.status,
              },
              existingGranularNews,
              getActiveAdminActorOptions()
            )
              .then(async () => {
                await refreshPublishedGranularContent({ throwOnError: true });
                showAdminNotice(
                  `✅ Đã lưu và xác minh trực tiếp bài viết "${updatedCard.title}" trên Firestore (giữ nguyên ID & tác giả gốc).`
                );
              })
              .catch((e) =>
                showAdminNotice(`❌ CHƯA lưu bài viết giáo viên lên Firestore: ${e?.message || e}`)
              );
            return;
          }

          nextContent.news = nextContent.news.map((n) => {
            if (n.id !== updatedCard.itemId) return n;
            const cleanUpdatedText = sanitizeDisplayText(updatedCard.content || '');
            const existingParsed = parseArticleContentPayload({
              content: n.content,
              blocks: n.blocks,
              videos: n.videos,
            });
            const preservedMediaBlocks = existingParsed.blocks.filter(
              (b) => b.type === 'image' || b.type === 'video'
            );
            const hasExistingMedia =
              preservedMediaBlocks.length > 0 || existingParsed.videos.length > 0;

            let nextBlocks = n.blocks;
            let nextSerializedContent = cleanUpdatedText;
            if (hasExistingMedia) {
              const textBlocks = convertPlainTextToBlocks(cleanUpdatedText);
              const mergedBlocks = [...textBlocks, ...preservedMediaBlocks];
              nextBlocks = mergedBlocks;
              nextSerializedContent = serializeArticleContentPayload({
                plainContent: cleanUpdatedText,
                blocks: mergedBlocks,
                videos: existingParsed.videos,
              });
            } else {
              nextBlocks = undefined;
            }

            const cleanSummary =
              cleanUpdatedText.length > 150
                ? `${cleanUpdatedText.slice(0, 150)}...`
                : cleanUpdatedText;

            return {
              ...n,
              title: updatedCard.title,
              categoryLabel: updatedCard.subtitle || n.categoryLabel,
              content: nextSerializedContent,
              ...(nextBlocks ? { blocks: nextBlocks } : { blocks: undefined }),
              summary: cleanSummary,
              imageUrl: updatedCard.imageUrl || n.imageUrl,
              date: updatedCard.extraField1Value || n.date,
              author: updatedCard.extraField2Value || n.author,
              isFeatured:
                updatedCard.isFeatured !== undefined
                  ? updatedCard.isFeatured
                  : n.isFeatured,
              isExternalLink: Boolean(
                updatedCard.extraField3Value?.trim() ||
                  updatedCard.externalUrl ||
                  n.externalUrl
              ),
              externalUrl:
                updatedCard.extraField3Value !== undefined
                  ? updatedCard.extraField3Value.trim()
                  : (updatedCard.externalUrl || n.externalUrl),
              sourceName:
                updatedCard.extraField4Value !== undefined
                  ? updatedCard.extraField4Value.trim()
                  : (updatedCard.sourceName || n.sourceName),
            };
          });
        }
        break;

      case 'activities':
        if (updatedCard.itemId) {
          const existingGranularActivity = granularBundle?.activityItems.find(
            (a) => a.id === updatedCard.itemId
          );
          if (existingGranularActivity && !isPreviewMode) {
            const nextCategory = normalizeActivityCategorySlug(
              updatedCard.category || existingGranularActivity.category
            );
            const nextCategoryLabel = getCanonicalActivityCategoryLabel(nextCategory);
            showAdminNotice('⏳ Đang cập nhật trực tiếp hoạt động giáo viên trên Cloud Firestore...', {
              sticky: true,
            });
            void saveEditorialActivityItem(
              {
                title: updatedCard.title || existingGranularActivity.title,
                category: nextCategory,
                categoryLabel: nextCategoryLabel,
                date: updatedCard.extraField1Value || existingGranularActivity.date,
                description: updatedCard.content || existingGranularActivity.description,
                content: existingGranularActivity.content,
                blocks: existingGranularActivity.blocks,
                videos: existingGranularActivity.videos,
                imageUrl: updatedCard.imageUrl || existingGranularActivity.imageUrl,
                images: existingGranularActivity.images,
                videoUrl: existingGranularActivity.videoUrl,
                highlight:
                  updatedCard.highlight !== undefined
                    ? updatedCard.highlight
                    : existingGranularActivity.highlight,
                order: existingGranularActivity.order,
                status: existingGranularActivity.status,
              },
              existingGranularActivity,
              getActiveAdminActorOptions()
            )
              .then(async () => {
                await refreshPublishedGranularContent({ throwOnError: true });
                showAdminNotice(
                  `✅ Đã lưu và xác minh trực tiếp hoạt động "${updatedCard.title}" (${nextCategoryLabel}) trên Firestore (giữ nguyên ID & tác giả gốc).`
                );
              })
              .catch((e) =>
                showAdminNotice(`❌ CHƯA lưu hoạt động giáo viên lên Firestore: ${e?.message || e}`)
              );
            return;
          }

          nextContent.activities = nextContent.activities.map((a) => {
            if (a.id !== updatedCard.itemId) return a;
            const nextCategory = normalizeActivityCategorySlug(
              updatedCard.category || a.category
            );
            const nextCategoryLabel = getCanonicalActivityCategoryLabel(nextCategory);
            const { rawCategoryLabel: _clearedRaw, rawInvalidCategory: _clearedInvalid, ...rest } = a;
            return {
              ...rest,
              title: updatedCard.title,
              category: nextCategory,
              categoryLabel: nextCategoryLabel,
              description: updatedCard.content,
              imageUrl: updatedCard.imageUrl || a.imageUrl,
              date: updatedCard.extraField1Value || a.date,
              highlight:
                updatedCard.highlight !== undefined
                  ? updatedCard.highlight
                  : a.highlight,
            };
          });
        }
        break;

      case 'admissionsHeader':
        nextContent.admissions = {
          ...nextContent.admissions,
          headerTitle: updatedCard.title || nextContent.admissions.headerTitle,
          headerTag: updatedCard.subtitle || nextContent.admissions.headerTag,
          headerDescription: updatedCard.content || nextContent.admissions.headerDescription,
          academicYear: updatedCard.extraField1Value || nextContent.admissions.academicYear,
        };
        break;

      case 'admissionsHomeTeaser':
        {
          const oldYear = nextContent.admissions.academicYear;
          const oldTarget = nextContent.admissions.targetCount;

          const newYear = updatedCard.extraField1Value?.trim() || oldYear;
          const parsedCount = updatedCard.extraField2Value
            ? parseInt(updatedCard.extraField2Value.replace(/\D/g, ''), 10) || oldTarget
            : oldTarget;

          let newTag = updatedCard.subtitle?.trim() || nextContent.admissions.homeTeaserTag || `TUYỂN SINH NĂM HỌC ${newYear}`;
          if (newYear !== oldYear && newTag.includes(oldYear)) {
            newTag = newTag.replace(oldYear, newYear);
          }

          let newDesc = updatedCard.content?.trim() || nextContent.admissions.homeTeaserDescription || `Chỉ tiêu ${parsedCount} học sinh tại Trường chính và 2 Phân hiệu. Xem hướng dẫn thủ tục, hồ sơ và thời gian tiếp nhận.`;
          if (parsedCount !== oldTarget && newDesc.includes(`${oldTarget} học sinh`)) {
            newDesc = newDesc.replace(`${oldTarget} học sinh`, `${parsedCount} học sinh`);
          }

          nextContent.admissions = {
            ...nextContent.admissions,
            academicYear: newYear,
            targetCount: parsedCount,
            homeTeaserTitle: updatedCard.title || nextContent.admissions.homeTeaserTitle,
            homeTeaserTag: newTag,
            homeTeaserDescription: newDesc,
            homeTeaserButtonText: updatedCard.extraField3Value || nextContent.admissions.homeTeaserButtonText,
          };
        }
        break;

      case 'documentsHomeTeaser':
        nextContent.schoolInfo = {
          ...nextContent.schoolInfo,
          docsTeaserTitle: updatedCard.title || nextContent.schoolInfo.docsTeaserTitle,
          docsTeaserTag: updatedCard.subtitle || nextContent.schoolInfo.docsTeaserTag,
          docsTeaserDescription: updatedCard.content || nextContent.schoolInfo.docsTeaserDescription,
          docsTeaserButtonText: updatedCard.extraField1Value || nextContent.schoolInfo.docsTeaserButtonText,
        };
        break;

      case 'admissions':
      case 'admissionsBanner':
        nextContent.admissions = {
          ...nextContent.admissions,
          bannerTitle: updatedCard.title || nextContent.admissions.bannerTitle,
          bannerTag: updatedCard.subtitle || nextContent.admissions.bannerTag,
          bannerDescription: updatedCard.content || nextContent.admissions.bannerDescription,
          targetCount: updatedCard.extraField1Value
            ? parseInt(updatedCard.extraField1Value.replace(/\D/g, ''), 10) || nextContent.admissions.targetCount
            : nextContent.admissions.targetCount,
          hotline: updatedCard.extraField2Value || nextContent.admissions.hotline,
          academicYear: updatedCard.extraField3Value || nextContent.admissions.academicYear,
          notes: updatedCard.extraField4Value || nextContent.admissions.notes,
        };
        break;

      case 'admissionsEligibility':
        nextContent.admissions = {
          ...nextContent.admissions,
          eligibilityTitle: updatedCard.title || nextContent.admissions.eligibilityTitle,
          eligibility: updatedCard.content
            .split('\n')
            .map((s) => s.trim().replace(/^[✓•\-\*]\s*/, ''))
            .filter((s) => s.length > 0),
        };
        break;

      case 'admissionsRequiredDocs':
        nextContent.admissions = {
          ...nextContent.admissions,
          requiredDocsTitle: updatedCard.title || nextContent.admissions.requiredDocsTitle,
          requiredDocs: updatedCard.content
            .split('\n')
            .map((s) => s.trim().replace(/^(\d+[\.\)]|[•\-\*])\s*/, ''))
            .filter((s) => s.length > 0),
        };
        break;

      case 'admissionsScheduleHeader':
        nextContent.admissions = {
          ...nextContent.admissions,
          scheduleTitle: updatedCard.title || nextContent.admissions.scheduleTitle,
          scheduleTag: updatedCard.subtitle || nextContent.admissions.scheduleTag,
        };
        break;

      case 'admissionsScheduleStep':
        if (updatedCard.itemId) {
          const stepNum = parseInt(updatedCard.itemId, 10);
          nextContent.admissions = {
            ...nextContent.admissions,
            schedule: nextContent.admissions.schedule.map((step) =>
              step.step === stepNum
                ? {
                    ...step,
                    title: updatedCard.title,
                    time: updatedCard.extraField1Value || updatedCard.subtitle || step.time,
                    description: updatedCard.content,
                  }
                : step
            ),
          };
        }
        break;

      case 'admissionsConsultation':
        nextContent.admissions = {
          ...nextContent.admissions,
          consultationTitle: updatedCard.title || nextContent.admissions.consultationTitle,
          consultationTag: updatedCard.subtitle || nextContent.admissions.consultationTag,
          consultationDescription: updatedCard.content || nextContent.admissions.consultationDescription,
        };
        break;

      case 'students':
        if (updatedCard.itemId) {
          const updatedStudents = privateStudents.map((s) =>
            s.id === updatedCard.itemId
              ? {
                  ...s,
                  fullName: updatedCard.title,
                  teacherName: updatedCard.extraField1Value || s.teacherName,
                  awards: updatedCard.extraField2Value || s.awards,
                  campus: updatedCard.extraField3Value || s.campus,
                }
              : s
          );
          if (isPreviewMode) {
            setPrivateStudents(updatedStudents);
            showAdminNotice(`[Xem trước AI Studio]: Đã cập nhật hồ sơ "${updatedCard.title}" trong bộ nhớ tạm.`);
          } else {
            showAdminNotice('⏳ Đang lưu hồ sơ học sinh lên khu vực bảo mật Firebase...', { sticky: true });
            void handleSavePrivateStudents(updatedStudents)
              .then((verified) =>
                showAdminNotice(`✅ Đã lưu và đối chiếu ${verified.length} hồ sơ học sinh trên Firebase.`)
              )
              .catch((e) => showAdminNotice(`❌ CHƯA lưu hồ sơ học sinh lên Firebase: ${e.message}`));
          }
          return;
        }
        break;

      case 'documents':
        if (updatedCard.itemId) {
          const existingGranularDoc = granularBundle?.documentItems.find(
            (d) => d.id === updatedCard.itemId
          );
          if (existingGranularDoc && !isPreviewMode) {
            showAdminNotice('⏳ Đang cập nhật trực tiếp tài liệu giáo viên trên Cloud Firestore...', { sticky: true });
            void saveEditorialDocumentItem(
              {
                title: updatedCard.title || existingGranularDoc.title,
                category: existingGranularDoc.category,
                categoryLabel: updatedCard.subtitle || existingGranularDoc.categoryLabel,
                description: updatedCard.content || existingGranularDoc.description,
                downloadUrl:
                  updatedCard.extraField1Value !== undefined
                    ? updatedCard.extraField1Value
                    : existingGranularDoc.downloadUrl,
                fileSize: updatedCard.extraField2Value || existingGranularDoc.fileSize,
                fileType: updatedCard.extraField3Value || existingGranularDoc.fileType,
                uploadDate: existingGranularDoc.uploadDate,
                uploaderName: existingGranularDoc.uploaderName,
                status: existingGranularDoc.status,
              },
              existingGranularDoc,
              getActiveAdminActorOptions()
            )
              .then(async () => {
                await refreshPublishedGranularContent({ throwOnError: true });
                showAdminNotice(
                  `✅ Đã lưu và xác minh trực tiếp tài liệu "${updatedCard.title}" trên Firestore (giữ nguyên ID & tác giả gốc).`
                );
              })
              .catch((e) =>
                showAdminNotice(`❌ CHƯA lưu tài liệu giáo viên lên Firestore: ${e?.message || e}`)
              );
            return;
          }

          nextContent.documents = nextContent.documents.map((d) =>
            d.id === updatedCard.itemId
              ? {
                  ...d,
                  title: updatedCard.title,
                  categoryLabel: updatedCard.subtitle || d.categoryLabel,
                  description: updatedCard.content,
                  downloadUrl: updatedCard.extraField1Value !== undefined ? updatedCard.extraField1Value : d.downloadUrl,
                  fileSize: updatedCard.extraField2Value || d.fileSize,
                  fileType: updatedCard.extraField3Value || d.fileType,
                }
              : d
          );
        }
        break;

      case 'gallery':
        if (updatedCard.itemId) {
          const existingGranularGallery = granularBundle?.galleryItems.find(
            (g) => g.id === updatedCard.itemId
          );
          if (existingGranularGallery && !isPreviewMode) {
            showAdminNotice('⏳ Đang cập nhật trực tiếp ảnh/album giáo viên trên Cloud Firestore...', { sticky: true });
            void saveEditorialGalleryItem(
              {
                itemType: existingGranularGallery.itemType,
                title: updatedCard.title || existingGranularGallery.title,
                category: existingGranularGallery.category,
                date: updatedCard.extraField1Value || existingGranularGallery.date,
                imageUrl: updatedCard.imageUrl || existingGranularGallery.imageUrl,
                caption: updatedCard.content ?? existingGranularGallery.caption,
                photos: existingGranularGallery.photos,
                status: existingGranularGallery.status,
              },
              existingGranularGallery,
              getActiveAdminActorOptions()
            )
              .then(async () => {
                await refreshPublishedGranularContent({ throwOnError: true });
                showAdminNotice(
                  `✅ Đã lưu và xác minh trực tiếp "${updatedCard.title}" trong Thư viện ảnh trên Firestore.`
                );
              })
              .catch((e) =>
                showAdminNotice(`❌ CHƯA lưu thư viện ảnh lên Firestore: ${e?.message || e}`)
              );
            return;
          }

          nextContent.gallery = nextContent.gallery.map((g) =>
            g.id === updatedCard.itemId
              ? {
                  ...g,
                  title: updatedCard.title,
                  caption: updatedCard.content,
                  imageUrl: updatedCard.imageUrl || g.imageUrl,
                  date: updatedCard.extraField1Value || g.date,
                }
              : g
          );
        }
        break;

      case 'history':
        nextContent.historyTitle = updatedCard.title || nextContent.historyTitle;
        nextContent.historyTag = updatedCard.subtitle || nextContent.historyTag;
        nextContent.history = updatedCard.content;
        if (updatedCard.imageUrl) nextContent.historyImageUrl = updatedCard.imageUrl;
        if (updatedCard.imageCaption) nextContent.historyImageCaption = updatedCard.imageCaption;
        if (updatedCard.extraField1Value) nextContent.historyStat1Value = updatedCard.extraField1Value;
        if (updatedCard.extraField2Value) nextContent.historyStat1Label = updatedCard.extraField2Value;
        if (updatedCard.extraField3Value) nextContent.historyStat2Value = updatedCard.extraField3Value;
        if (updatedCard.extraField4Value) nextContent.historyStat2Label = updatedCard.extraField4Value;
        if (updatedCard.extraField5Value) nextContent.historyStat3Value = updatedCard.extraField5Value;
        if (updatedCard.extraField6Value) nextContent.historyStat3Label = updatedCard.extraField6Value;
        break;

      case 'mission':
        nextContent.missionTitle = updatedCard.title || nextContent.missionTitle;
        nextContent.mission = updatedCard.content;
        if (updatedCard.extraField1Value) nextContent.missionFooter = updatedCard.extraField1Value;
        break;

      case 'vision':
        nextContent.visionTitle = updatedCard.title || nextContent.visionTitle;
        nextContent.vision = updatedCard.content;
        if (updatedCard.extraField1Value) nextContent.visionFooter = updatedCard.extraField1Value;
        break;

      case 'coreValues':
        if (updatedCard.itemId !== undefined) {
          const index = parseInt(updatedCard.itemId, 10);
          if (!isNaN(index) && nextContent.coreValues[index]) {
            nextContent.coreValues = nextContent.coreValues.map((cv, i) =>
              i === index
                ? {
                    ...cv,
                    title: updatedCard.title,
                    desc: updatedCard.content,
                  }
                : cv
            );
          }
        }
        break;

      case 'facilities':
        if (updatedCard.itemId !== undefined) {
          const index = parseInt(updatedCard.itemId, 10);
          if (!isNaN(index) && nextContent.facilities[index]) {
            nextContent.facilities = nextContent.facilities.map((fac, i) =>
              i === index
                ? {
                    ...fac,
                    title: updatedCard.title,
                    campus: updatedCard.extraField1Value || fac.campus,
                    desc: updatedCard.content,
                    image: updatedCard.imageUrl || fac.image,
                  }
                : fac
            );
          }
        }
        break;

      default:
        break;
    }

    nextContent.contentManaged = true;
    nextContent.activities = nextContent.activities.map((act) => {
      if (!act || (!('rawCategoryLabel' in act) && !('rawInvalidCategory' in act))) return act;
      const { rawCategoryLabel: _r1, rawInvalidCategory: _r2, ...cleanAct } = act;
      return cleanAct;
    });

    if (isPreviewMode) {
      // Chế độ preview AI Studio: CHỈ thay đổi React state trong bộ nhớ, KHÔNG ghi localStorage hoặc Firestore production
      setContent(nextContent);
      showAdminNotice(
        `[Xem trước AI Studio]: Đã cập nhật thẻ "${updatedCard.title}" trong bộ nhớ tạm (không ghi localStorage / Firestore).`
      );
    } else if (isOnlineAuthenticated()) {
      showAdminNotice('⏳ Đang lưu và xác minh nội dung trên Firebase...', { sticky: true });
      void saveOnlineContent(nextContent)
        .then(async () => {
          const verified = await loadOnlineContent();
          if (!verified || !verified.schoolInfo) {
            throw new Error('Không đọc lại được siteData/publicContent sau khi lưu để xác minh.');
          }
          setContent(nextContent);
          saveSiteContentLocal(nextContent);
          showAdminNotice('✅ Đã lưu và xác minh nội dung công khai trên Firebase.');
        })
        .catch((e) => showAdminNotice(`❌ CHƯA lưu lên Firebase: ${e?.message || e}`));
    } else {
      setContent(nextContent);
      saveSiteContentLocal(nextContent);
      showAdminNotice(`Đã cập nhật thẻ: "${updatedCard.title}" trên trình duyệt.`);
    }
  };

  // Nhanh chóng bật/tắt ghim bài đăng nổi bật lên Trang Chủ (hỗ trợ cả bài giáo viên & bài publicContent, có xác minh Firestore)
  const handleToggleFeatureNews = (newsId: string) => {
    const existingGranularNews = granularBundle?.newsItems.find((n) => n.id === newsId);
    if (existingGranularNews && !isPreviewMode) {
      const nextFeatured = !existingGranularNews.isFeatured;
      showAdminNotice('⏳ Đang lưu thay đổi ghim bài giáo viên lên Cloud Firestore...', {
        sticky: true,
      });
      void saveEditorialNewsItem(
        {
          title: existingGranularNews.title,
          category: existingGranularNews.category,
          categoryLabel: existingGranularNews.categoryLabel,
          summary: existingGranularNews.summary,
          content: existingGranularNews.content,
          blocks: existingGranularNews.blocks,
          videos: existingGranularNews.videos,
          date: existingGranularNews.date,
          author: existingGranularNews.author,
          imageUrl: existingGranularNews.imageUrl,
          isFeatured: nextFeatured,
          isExternalLink: existingGranularNews.isExternalLink,
          externalUrl: existingGranularNews.externalUrl,
          sourceName: existingGranularNews.sourceName,
          status: existingGranularNews.status,
        },
        existingGranularNews,
        getActiveAdminActorOptions()
      )
        .then(async () => {
          await refreshPublishedGranularContent({ throwOnError: true });
          showAdminNotice(
            nextFeatured
              ? `✅ Đã ghim và xác minh "${existingGranularNews.title}" lên Trang Chủ (Firestore).`
              : `✅ Đã bỏ ghim và xác minh "${existingGranularNews.title}" khỏi Trang Chủ (Firestore).`
          );
        })
        .catch((e) => showAdminNotice(`❌ CHƯA lưu lên Firestore: ${e?.message || e}`));
      return;
    }

    const target = content.news.find((n) => n.id === newsId);
    if (!target) return;
    const nextFeatured = !target.isFeatured;
    const nextContent: SiteContent = {
      ...content,
      contentManaged: true,
      news: content.news.map((n) =>
        n.id === newsId ? { ...n, isFeatured: nextFeatured } : n
      ),
    };
    if (isPreviewMode) {
      setContent(nextContent);
      showAdminNotice(
        nextFeatured
          ? `[Xem trước] Đã ghim bài "${target.title}" lên Trang Chủ!`
          : `[Xem trước] Đã bỏ ghim bài "${target.title}" khỏi Trang Chủ.`
      );
    } else if (isOnlineAuthenticated()) {
      showAdminNotice('⏳ Đang lưu và xác minh trạng thái ghim lên Firebase...', { sticky: true });
      void saveOnlineContent(nextContent)
        .then(async () => {
          const verified = await loadOnlineContent();
          const verifiedItem = Array.isArray(verified?.news)
            ? verified.news.find((n: any) => n.id === newsId)
            : null;
          if (!verifiedItem || Boolean(verifiedItem.isFeatured) !== nextFeatured) {
            throw new Error('Không xác minh được trạng thái ghim sau khi đọc lại từ Firebase.');
          }
          setContent(nextContent);
          saveSiteContentLocal(nextContent);
          showAdminNotice(
            nextFeatured
              ? `✅ Đã ghim "${target.title}" lên Trang Chủ (đã xác minh Firebase).`
              : `✅ Đã bỏ ghim "${target.title}" khỏi Trang Chủ (đã xác minh Firebase).`
          );
        })
        .catch((e) => showAdminNotice(`❌ CHƯA lưu trạng thái ghim lên Firebase: ${e?.message || e}`));
    } else {
      setContent(nextContent);
      saveSiteContentLocal(nextContent);
      showAdminNotice(
        nextFeatured
          ? `Đã ghim nổi bật bài "${target.title}" lên đầu Trang Chủ!`
          : `Đã bỏ ghim bài "${target.title}" khỏi Trang Chủ.`
      );
    }
  };

  // Đăng tin bài mới hoặc chia sẻ link bài báo từ Internet
  const handleAddNews = async (newNews: Omit<NewsItem, 'id'>): Promise<boolean> => {
    const item: NewsItem = {
      id: `news-${Date.now()}`,
      title: newNews.title.trim(),
      category: newNews.category || 'tin-tuc',
      categoryLabel:
        newNews.categoryLabel || (newNews.isExternalLink ? 'Tin Báo Chí' : 'Tin Tức'),
      summary: newNews.summary.trim(),
      content: (newNews.content || newNews.summary || newNews.title).trim(),
      date: newNews.date?.trim() || new Date().toLocaleDateString('vi-VN'),
      author:
        newNews.author?.trim() ||
        (newNews.sourceName ? `Nguồn: ${newNews.sourceName.trim()}` : 'Ban Truyền Thông TH Lê Lợi'),
      imageUrl:
        newNews.imageUrl?.trim() ||
        'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=900&q=80',
      isFeatured: Boolean(newNews.isFeatured),
      isExternalLink: Boolean(newNews.isExternalLink || newNews.externalUrl),
      externalUrl: newNews.externalUrl?.trim() || undefined,
      sourceName:
        newNews.sourceName?.trim() ||
        (newNews.isExternalLink || newNews.externalUrl ? 'Báo chí / Internet' : undefined),
    };

    const nextContent: SiteContent = {
      ...content,
      contentManaged: true,
      news: [item, ...content.news],
    };

    if (isPreviewMode) {
      setContent(nextContent);
      showAdminNotice(
        item.isExternalLink
          ? `[Xem trước AI Studio] Đã đăng bài chia sẻ từ ${item.sourceName || 'Internet'}: "${item.title}"!`
          : `[Xem trước AI Studio] Đã đăng bài viết mới: "${item.title}"!`
      );
      return true;
    }

    if (!isOnlineAuthenticated()) {
      const errMsg =
        'Chưa đăng nhập Firebase Admin! Quý thầy cô vui lòng bấm nút "Quản trị" trên thanh menu để đăng nhập trước khi đăng bài lên website chính thức.';
      showAdminNotice(`⚠️ ${errMsg}`, { durationMs: 6500 });
      throw new Error(errMsg);
    }

    showAdminNotice('⏳ Đang lưu bài viết lên hệ thống Firebase Production...', { sticky: true });
    try {
      await saveOnlineContent(nextContent);
      // CHỈ KHI FIREBASE XÁC NHẬN ĐÃ LƯU THÀNH CÔNG:
      setContent(nextContent);
      saveSiteContentLocal(nextContent);
      showAdminNotice(
        item.isExternalLink
          ? `✅ Đã đăng và lưu trực tuyến thành công bài chia sẻ từ ${item.sourceName || 'Internet'} lên Firebase!`
          : `✅ Đã đăng và lưu trực tuyến thành công bài viết "${item.title}" lên Firebase!`
      );
      return true;
    } catch (err: any) {
      console.error('Lỗi khi lưu tin tức lên Firebase:', err);
      const errMsg = err?.message || 'Lỗi mạng khi kết nối tới Firebase';
      showAdminNotice(`❌ Chưa thể lưu lên Firebase: ${errMsg}`);
      throw new Error(errMsg);
    }
  };

  // Xóa tin tức (hỗ trợ đúng nguồn: newsItems của giáo viên HOẶC siteData/publicContent; chỉ báo thành công sau khi Firebase xác nhận)
  const handleDeleteNews = (newsId: string) => {
    const existingGranularNews = granularBundle?.newsItems.find((n) => n.id === newsId);
    if (existingGranularNews && !isPreviewMode) {
      showAdminNotice(`⏳ Đang xóa bài viết "${existingGranularNews.title}" trên Cloud Firestore...`, {
        sticky: true,
      });
      void deleteEditorialNewsItem(existingGranularNews, getActiveAdminActorOptions())
        .then(async () => {
          await refreshPublishedGranularContent({ throwOnError: true });
          setSelectedNews((prev) => (prev?.id === newsId ? null : prev));
          showAdminNotice(
            `✅ Đã xóa vĩnh viễn bài viết "${existingGranularNews.title}" khỏi Firestore.`
          );
        })
        .catch((err) => {
          showAdminNotice(`❌ CHƯA xóa được bài viết trên Firestore: ${err?.message || err}`);
        });
      return;
    }

    const target = content.news.find((n) => n.id === newsId);
    if (!target) return;
    const nextContent: SiteContent = {
      ...content,
      contentManaged: true,
      news: content.news.filter((n) => n.id !== newsId),
    };

    if (isPreviewMode) {
      setContent(nextContent);
      setSelectedNews((prev) => (prev?.id === newsId ? null : prev));
      showAdminNotice(`[Xem trước AI Studio] Đã xóa bài viết "${target.title}".`);
      return;
    }

    if (isOnlineAuthenticated()) {
      showAdminNotice(`⏳ Đang xóa và xác minh bài viết "${target.title}" trên Firebase...`, {
        sticky: true,
      });
      void saveOnlineContent(nextContent)
        .then(async () => {
          const verified = await loadOnlineContent();
          const stillExists = Array.isArray(verified?.news)
            ? verified.news.some((n: any) => n.id === newsId)
            : false;
          if (stillExists) {
            throw new Error('Bài viết vẫn còn tồn tại khi đọc lại từ Firebase.');
          }
          setContent(nextContent);
          saveSiteContentLocal(nextContent);
          setSelectedNews((prev) => (prev?.id === newsId ? null : prev));
          showAdminNotice(`✅ Đã xóa và xác minh bài viết "${target.title}" trên Firebase.`);
        })
        .catch((err) => {
          showAdminNotice(`❌ CHƯA xóa được bài viết trên Firebase: ${err?.message || err}`);
        });
      return;
    }

    setContent(nextContent);
    saveSiteContentLocal(nextContent);
    setSelectedNews((prev) => (prev?.id === newsId ? null : prev));
    showAdminNotice(`Đã xóa bài viết "${target.title}".`);
  };

  // Nhanh chóng bật/tắt làm nổi bật hoạt động trên Trang Chủ (hỗ trợ cả activityItems giáo viên & siteData/publicContent)
  const handleToggleHighlightActivity = (actId: string) => {
    const existingGranularAct = granularBundle?.activityItems.find((a) => a.id === actId);
    if (existingGranularAct && !isPreviewMode) {
      const nextHighlight = !existingGranularAct.highlight;
      const safeCategory = normalizeActivityCategorySlug(existingGranularAct.category);
      showAdminNotice('⏳ Đang lưu thay đổi nổi bật hoạt động lên Cloud Firestore...', {
        sticky: true,
      });
      void saveEditorialActivityItem(
        {
          title: existingGranularAct.title,
          category: safeCategory,
          categoryLabel: getCanonicalActivityCategoryLabel(safeCategory),
          date: existingGranularAct.date,
          description: existingGranularAct.description,
          content: existingGranularAct.content,
          blocks: existingGranularAct.blocks,
          videos: existingGranularAct.videos,
          imageUrl: existingGranularAct.imageUrl,
          images: existingGranularAct.images,
          videoUrl: existingGranularAct.videoUrl,
          highlight: nextHighlight,
          order: existingGranularAct.order,
          status: existingGranularAct.status,
        },
        existingGranularAct,
        getActiveAdminActorOptions()
      )
        .then(async () => {
          await refreshPublishedGranularContent({ throwOnError: true });
          showAdminNotice(
            nextHighlight
              ? `✅ Đã ghim nổi bật hoạt động "${existingGranularAct.title}" lên Trang Chủ (Firestore).`
              : `✅ Đã bỏ nổi bật hoạt động "${existingGranularAct.title}" (Firestore).`
          );
        })
        .catch((e) => showAdminNotice(`❌ CHƯA lưu lên Firestore: ${e?.message || e}`));
      return;
    }

    const target = content.activities.find((a) => a.id === actId);
    if (!target) return;
    const nextHighlight = !target.highlight;
    const nextContent: SiteContent = {
      ...content,
      contentManaged: true,
      activities: content.activities.map((a) =>
        a.id === actId ? { ...a, highlight: nextHighlight } : a
      ),
    };
    if (isPreviewMode) {
      setContent(nextContent);
      showAdminNotice(
        nextHighlight
          ? `[Xem trước] Đã đưa hoạt động "${target.title}" lên Trang Chủ!`
          : `[Xem trước] Đã bỏ nổi bật hoạt động "${target.title}".`
      );
    } else if (isOnlineAuthenticated()) {
      showAdminNotice('⏳ Đang lưu và xác minh trạng thái nổi bật lên Firebase...', {
        sticky: true,
      });
      void saveOnlineContent(nextContent)
        .then(async () => {
          const verified = await loadOnlineContent();
          const verifiedAct = Array.isArray(verified?.activities)
            ? verified.activities.find((a: any) => a.id === actId)
            : null;
          if (!verifiedAct || Boolean(verifiedAct.highlight) !== nextHighlight) {
            throw new Error('Không xác minh được trạng thái nổi bật khi đọc lại từ Firebase.');
          }
          setContent(nextContent);
          saveSiteContentLocal(nextContent);
          showAdminNotice(
            nextHighlight
              ? `✅ Đã đưa hoạt động "${target.title}" lên Trang Chủ (đã xác minh Firebase).`
              : `✅ Đã bỏ nổi bật hoạt động "${target.title}" (đã xác minh Firebase).`
          );
        })
        .catch((e) => showAdminNotice(`❌ CHƯA lưu lên Firebase: ${e?.message || e}`));
    } else {
      setContent(nextContent);
      saveSiteContentLocal(nextContent);
      showAdminNotice(
        nextHighlight
          ? `Đã làm nổi bật hoạt động "${target.title}" trên Trang Chủ!`
          : `Đã hủy nổi bật hoạt động "${target.title}".`
      );
    }
  };

  // Document download counter (chỉ tăng khi mở tài liệu có liên kết thật hợp lệ)
  const handleIncrementDownload = (docId: string) => {
    const updatedDocs = content.documents.map((d) =>
      d.id === docId ? { ...d, downloadCount: d.downloadCount + 1 } : d
    );
    const next = { ...content, documents: updatedDocs };
    setContent(next);
    if (!isPreviewMode) {
      saveSiteContentLocal(next);
    }
  };

  // Member Google login success (chỉ chấp nhận phiên Google đã được Firebase Authentication xác thực thật)
  const handleMemberLoginSuccess = (member: MemberUser) => {
    const verifiedFromFirebase = getCurrentAuthenticatedGoogleMember();
    const accepted = verifiedFromFirebase || (
      member.provider === 'google' && member.uid && member.email
        ? { ...member, role: 'Thành viên' as const }
        : null
    );
    if (!accepted) {
      showAdminNotice('Chỉ chấp nhận đăng nhập thành viên qua Google Sign-In chính thức của Firebase.');
      return;
    }
    setCurrentMember(accepted);
    setMemberLogList((prev) => [accepted, ...prev.filter((m) => m.email !== accepted.email)]);
    showAdminNotice(`Đã đăng nhập thành viên Google: ${accepted.email}`, { durationMs: 3500 });
  };

  // Parent Email/Password login success
  const handleParentLoginSuccess = (parent: ParentUser) => {
    setCurrentMember(null);
    setCurrentParent(parent);
    void loadLinkedParentChildren(parent.uid);
    showAdminNotice(`Đã đăng nhập tài khoản phụ huynh: ${parent.email}`, { durationMs: 3500 });
  };

  // Đăng xuất thật khỏi Firebase Auth cho cả Thành viên Google & Phụ huynh
  const handleFirebaseUserLogout = async () => {
    firebaseUserVersionRef.current += 1;
    try {
      await signOutFirebaseUser();
    } catch {
      // Vẫn xóa sạch trạng thái trên giao diện
    }
    setCurrentMember(null);
    setCurrentUserRole(null);
    setIsTeacherWorkspaceOpen(false);
    setCurrentParent(null);
    setParentChildren([]);
    setParentChildrenError(null);
    setParentChildrenLoading(false);
    showAdminNotice('Đã đăng xuất an toàn khỏi hệ thống.', { durationMs: 3000 });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f0fdf4] font-sans antialiased text-slate-800">
      {/* Admin Floating Banner Bar when logged in */}
      {isAdmin && (
        <aside
          aria-label="Thanh quản trị đang hoạt động"
          className={`sticky top-0 z-50 text-slate-950 px-4 py-2 text-xs font-bold shadow-md flex items-center justify-between ${
            isPreviewMode
              ? 'bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400 border-b border-amber-500'
              : 'bg-gradient-to-r from-amber-500 via-amber-600 to-amber-500'
          }`}
        >
          <div className="flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-slate-950" />
            <span>
              {isPreviewMode ? (
                <>
                  <span className="bg-slate-950 text-amber-300 px-1.5 py-0.5 rounded text-[10px] uppercase font-black mr-1">
                    Xem trước AI Studio
                  </span>
                  Bạn đang ở chế độ xem trước nội bộ với dữ liệu mẫu. Không kết nối Cloud Firestore Production. Bấm <strong>✏️ Sửa thẻ này</strong> để thử nghiệm giao diện.
                </>
              ) : (
                <>
                  <span className="bg-emerald-950 text-emerald-300 px-1.5 py-0.5 rounded text-[10px] uppercase font-black mr-1">
                    Firebase Admin
                  </span>
                  CHẾ ĐỘ QUẢN TRỊ FIREBASE ĐANG BẬT: Bạn có thể sửa trực tiếp bất kỳ thẻ nào trên trang bằng nút <strong>✏️ Sửa thẻ này</strong>.
                </>
              )}
            </span>
          </div>
          <div className="flex items-center space-x-2">
            {pendingRegistrationsCount > 0 && (
              <button
                onClick={() => {
                  setAdminInitialTab('admissions_registrations');
                  setIsAdminModalOpen(true);
                }}
                className="bg-red-600 hover:bg-red-700 text-white px-2.5 py-1 rounded-lg text-xs font-black animate-pulse flex items-center space-x-1 cursor-pointer shadow-sm"
                title="Bấm để xem danh sách phụ huynh đăng ký tuyển sinh mới"
              >
                <span>🔔 Có {pendingRegistrationsCount} đăng ký mới!</span>
              </button>
            )}
            {pendingFeedbackCount > 0 && (
              <button
                onClick={() => {
                  setAdminInitialTab('feedback');
                  setIsAdminModalOpen(true);
                }}
                className="bg-amber-400 hover:bg-amber-300 text-slate-950 px-2.5 py-1 rounded-lg text-xs font-black animate-pulse flex items-center space-x-1 cursor-pointer shadow-sm"
                title="Bấm để xem các ý kiến đóng góp & trao đổi mới từ phụ huynh"
              >
                <span>💬 Có {pendingFeedbackCount} ý kiến trao đổi mới!</span>
              </button>
            )}
            <button
              onClick={() => {
                setAdminInitialTab('school');
                setIsAdminModalOpen(true);
              }}
              className="bg-slate-950 text-white hover:bg-slate-800 px-3 py-1 rounded-lg text-xs cursor-pointer"
            >
              Bảng Điều Khiển
            </button>
            <button
              onClick={handleAdminLogout}
              className="bg-amber-700/30 hover:bg-amber-700/50 text-slate-950 px-2 py-1 rounded-lg text-xs cursor-pointer"
            >
              Thoát
            </button>
          </div>
        </aside>
      )}

      {/* Admin quick feedback notification (không tự ẩn trước khi thao tác kết thúc, cho phép đóng thủ công) */}
      {adminNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 max-w-md px-4 py-3 rounded-2xl shadow-2xl flex items-center space-x-2.5 text-xs font-bold animate-in slide-in-from-bottom duration-300 border ${
            adminNotice.startsWith('❌')
              ? 'bg-red-900 text-white border-red-400'
              : adminNotice.startsWith('⚠️')
              ? 'bg-amber-900 text-amber-50 border-amber-400'
              : 'bg-emerald-900 text-white border-emerald-500'
          }`}
        >
          {adminNotice.startsWith('❌') || adminNotice.startsWith('⚠️') ? (
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug">{adminNotice}</span>
          <button
            type="button"
            onClick={clearAdminNotice}
            aria-label="Đóng thông báo"
            className="ml-1 p-0.5 rounded-md hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Non-intrusive Firebase sync error banner (giữ nguyên dữ liệu hiện có, cho phép thử tải lại) */}
      {!isPreviewMode &&
        (publicSyncStatus === 'offline' ||
          publicSyncStatus === 'permission_denied' ||
          publicSyncStatus === 'firebase_error') &&
        publicSyncError && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2 text-xs">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-medium">
                  {publicSyncStatus === 'offline'
                    ? 'Đang mất kết nối mạng tới máy chủ dữ liệu — nội dung đã tải trước đó vẫn được giữ nguyên.'
                    : publicSyncError}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPublicSyncStatus('loading');
                  void reloadLivePublicContent();
                  void refreshPublishedGranularContent();
                }}
                className="inline-flex items-center gap-1 bg-amber-600 hover:bg-amber-700 text-white font-bold px-2.5 py-1 rounded-lg text-[11px] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Thử tải lại</span>
              </button>
            </div>
          </div>
        )}

      {/* Main Navbar */}
      <Navbar
        currentSection={currentSection}
        onNavigate={handleNavigate}
        schoolInfo={effectivePublicContent.schoolInfo}
        isAdmin={isAdmin}
        showAdminButton={showAdminButton}
        onOpenAdmin={() => setIsAdminModalOpen(true)}
        onOpenAdminAdmissions={() => {
          setAdminInitialTab('admissions_registrations');
          setIsAdminModalOpen(true);
        }}
        onOpenAdminFeedback={() => {
          setAdminInitialTab('feedback');
          setIsAdminModalOpen(true);
        }}
        onAdminLogout={handleAdminLogout}
        currentMember={currentMember}
        currentParent={currentParent}
        onOpenMemberLogin={() => setIsMemberModalOpen(true)}
        onMemberLogout={() => {
          void handleFirebaseUserLogout();
        }}
        onParentLogout={() => {
          void handleFirebaseUserLogout();
        }}
        onOpenAdmissionsSummary={() => setIsAdmissionsSummaryOpen(true)}
        currentUserRole={currentUserRole}
        onOpenTeacherWorkspace={() => {
          setTeacherInitialSection(undefined);
          setIsTeacherWorkspaceOpen(true);
        }}
        globalSearchQuery={globalSearchQuery}
        onGlobalSearch={handleGlobalSearch}
      />

      {/* Hero Banner (Always on Home) */}
      {currentSection === 'home' && (
        <HeroBanner
          schoolInfo={effectivePublicContent.schoolInfo}
          isAdmin={isAdmin}
          onEditCard={handleOpenEditCard}
          onNavigate={handleNavigate}
        />
      )}

      {/* Deep-link loading / polite not-found banner (không lộ thông tin nội bộ) */}
      {pendingDeepLink && (publicSyncStatus === 'loading' || !granularLoaded) && (
        <div className="bg-emerald-50 border-b border-emerald-200 text-emerald-900 px-4 py-2 text-xs">
          <div className="max-w-7xl mx-auto flex items-center gap-2 font-semibold">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
            <span>Đang tải đúng bài viết từ liên kết chia sẻ...</span>
          </div>
        </div>
      )}

      {deepLinkNotice && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2.5 text-xs">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{deepLinkNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeepLinkNotice(null)}
              aria-label="Đóng thông báo liên kết"
              className="p-1 rounded-md hover:bg-amber-200/60 text-amber-800 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Section Content */}
      <main className="flex-1">
        {currentSection === 'home' && (
          <HomeSection
            content={effectivePublicContent}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
            onNavigate={handleNavigate}
            onSelectNews={(news) => {
              handleSelectNews(news, true);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onToggleFeatureNews={handleToggleFeatureNews}
            onToggleHighlightActivity={handleToggleHighlightActivity}
            onShareArticle={setShareTarget}
            onActiveArticleChange={(payload) => syncArticleUrlAndSeo(payload, 'home')}
          />
        )}

        {currentSection === 'about' && (
          <AboutSection
            content={effectivePublicContent}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
          />
        )}

        {currentSection === 'staff' && (
          <StaffSection
            content={effectivePublicContent}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
          />
        )}

        {currentSection === 'news' && (
          <NewsSection
            newsList={effectivePublicContent.news}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
            selectedNews={selectedNews}
            onSelectNews={(news) => handleSelectNews(news, false)}
            onToggleFeatureNews={handleToggleFeatureNews}
            onAddNews={handleAddNews}
            onDeleteNews={handleDeleteNews}
            onShareArticle={setShareTarget}
          />
        )}

        {currentSection === 'activities' && (
          <ActivitiesSection
            activities={effectivePublicContent.activities}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
            onToggleHighlightActivity={handleToggleHighlightActivity}
            onOpenActivitiesManager={() => {
              setAdminInitialTab('activities');
              setIsAdminModalOpen(true);
            }}
            initialSelectedActivityId={pendingActivityId}
            onClearInitialActivity={() => setPendingActivityId(null)}
            onShareArticle={setShareTarget}
            onActiveArticleChange={(payload) => syncArticleUrlAndSeo(payload, 'activities')}
          />
        )}

        {currentSection === 'admissions' && (
          <AdmissionsSection
            admissions={effectivePublicContent.admissions}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
          />
        )}

        {currentSection === 'student-lookup' && (
          <StudentLookupSection
            students={isAdmin ? privateStudents : []}
            isAdmin={isAdmin}
            isLoading={privateStudentsLoading}
            loadError={privateStudentsError}
            onReloadStudents={() => {
              void loadAdminPrivateStudents(isPreviewMode).catch(() => {});
            }}
            onEditCard={handleOpenEditCard}
            onOpenAdmin={() => {
              setAdminInitialTab('students');
              setIsAdminModalOpen(true);
            }}
            onSavePrivateStudents={async (newStudents) => {
              const verified = await handleSavePrivateStudents(newStudents);
              showAdminNotice(
                isPreviewMode
                  ? `[Xem trước AI Studio]: Đã cập nhật ${verified.length} học sinh trong bộ nhớ tạm.`
                  : `✅ Đã lưu và đối chiếu thành công ${verified.length} hồ sơ học sinh trên Firebase.`
              );
              return verified;
            }}
            currentParent={currentParent}
            currentMember={currentMember}
            parentChildren={parentChildren}
            parentChildrenLoading={parentChildrenLoading}
            parentChildrenError={parentChildrenError}
            onParentLoginSuccess={handleParentLoginSuccess}
            onParentLogout={() => {
              void handleFirebaseUserLogout();
            }}
            onReloadParentChildren={() => {
              if (currentParent?.uid) {
                void loadLinkedParentChildren(currentParent.uid);
              }
            }}
          />
        )}

        {currentSection === 'documents' && (
          <DocumentsSection
            documents={effectivePublicContent.documents}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
            currentMember={currentMember}
            onOpenMemberLogin={() => setIsMemberModalOpen(true)}
            onIncrementDownload={handleIncrementDownload}
            canPublishDocuments={canPerformScopeAction(currentUserRole, 'documents', 'CREATE')}
            onOpenDocumentPublisher={() => {
              if (hasAnyEditorialPermission(currentUserRole) && currentUserRole) {
                setTeacherInitialSection('documents');
                setIsTeacherWorkspaceOpen(true);
              } else if (isAdmin) {
                setAdminInitialTab('documents');
                setIsAdminModalOpen(true);
              }
            }}
            initialSearchQuery={pendingDocumentFocus?.title || ''}
            highlightedDocId={pendingDocumentFocus?.id || null}
            onClearDocumentFocus={() => setPendingDocumentFocus(null)}
            onShareArticle={setShareTarget}
            onActiveArticleChange={(payload) => syncArticleUrlAndSeo(payload, 'documents')}
          />
        )}

        {currentSection === 'gallery' && (
          <GallerySection
            gallery={effectivePublicContent.gallery}
            galleryAlbums={effectivePublicContent.galleryAlbums || []}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
            onOpenGalleryManager={() => {
              setAdminInitialTab('gallery');
              setIsAdminModalOpen(true);
            }}
            initialLightboxItemId={pendingGalleryPhotoId}
            initialAlbumId={pendingGalleryAlbumId}
            onClearInitialGalleryTarget={() => {
              setPendingGalleryPhotoId(null);
              setPendingGalleryAlbumId(null);
            }}
            onShareArticle={setShareTarget}
            onActiveArticleChange={(payload) => syncArticleUrlAndSeo(payload, 'gallery')}
          />
        )}

        {currentSection === 'contact' && (
          <ContactSection
            schoolInfo={effectivePublicContent.schoolInfo}
            isAdmin={isAdmin}
            onEditCard={handleOpenEditCard}
          />
        )}

        {currentSection === 'search' && (
          <SearchResultsSection
            content={effectivePublicContent}
            query={globalSearchQuery}
            onQueryChange={(nextQ) => {
              setGlobalSearchQuery(nextQ);
              const cleaned = cleanSearchQuery(nextQ);
              const nextHash = cleaned
                ? `#tim-kiem?q=${encodeURIComponent(cleaned)}`
                : '#tim-kiem';
              window.history.replaceState(null, '', nextHash);
            }}
            onOpenResult={handleOpenSearchResult}
            onBackHome={() => {
              handleNavigate('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}
      </main>

      {/* Footer */}
      <Footer
        schoolInfo={effectivePublicContent.schoolInfo}
        onNavigate={handleNavigate}
        onOpenAdmin={() => setIsAdminModalOpen(true)}
        isAdmin={isAdmin}
        showAdminShield={showAdminButton}
      />

      {/* Universal Card Editor Modal */}
      <EditCardModal
        isOpen={isEditModalOpen}
        cardData={editCardData}
        onClose={() => setIsEditModalOpen(false)}
        onSave={handleSaveCard}
      />

      {/* Admin Dashboard & Login Modal (Triggered by Ctrl+K) */}
      <AdminModal
        isOpen={isAdminModalOpen}
        onClose={() => {
          setIsAdminModalOpen(false);
          setAdminInitialTab('school');
        }}
        isAdmin={isAdmin}
        onLoginSuccess={(isPreview = false) => {
          setIsAdmin(true);
          setIsPreviewMode(isPreview);
          if (!isPreview) {
            void fetchCurrentUserRoleRecord(true)
              .then((rec) => setAdminRoleRecord(rec))
              .catch(() => {});
          }
        }}
        onLogout={handleAdminLogout}
        content={content}
        privateStudents={isAdmin ? privateStudents : []}
        privateStudentsLoading={privateStudentsLoading}
        privateStudentsLoaded={privateStudentsLoaded}
        privateStudentsError={privateStudentsError}
        onSyncPrivateStudentsAfterLogin={handleSyncPrivateStudentsAfterLogin}
        onReloadPrivateStudents={() => loadAdminPrivateStudents(isPreviewMode)}
        onSavePrivateStudents={handleSavePrivateStudents}
        onSaveContent={(newContent, published = false) => {
          const publicOnlyContent: SiteContent = { ...newContent, students: [] };
          if (!isPreviewMode) {
            saveSiteContentLocal(publicOnlyContent, !published);
          }
          setContent(publicOnlyContent);
        }}
        onResetContent={() => {
          const def = isPreviewMode
            ? { ...resetSiteContentToDefault(), students: [] }
            : { ...resetSiteContentToDefault(), students: [] };
          setContent(def);
        }}
        memberLogList={memberLogList}
        initialTab={adminInitialTab}
        initialEditorialTarget={pendingEditorialEditTarget}
        onConsumeInitialEditorialTarget={() => setPendingEditorialEditTarget(null)}
        currentRoleRecord={adminRoleRecord || currentUserRole}
        granularBundle={granularBundle}
        onGranularContentMutated={() => refreshPublishedGranularContent({ throwOnError: true })}
        onOpenTeacherWorkspace={() => {
          setTeacherInitialSection(undefined);
          setIsTeacherWorkspaceOpen(true);
        }}
      />

      {/* Member Login Modal */}
      {(() => {
        type MemberLoginModalCompatProps = React.ComponentProps<typeof MemberLoginModal> & {
          currentUserRole?: UserRoleRecord | null;
          onOpenTeacherWorkspace?: () => void;
        };
        const MemberLoginModalCompat =
          MemberLoginModal as React.ComponentType<MemberLoginModalCompatProps>;
        return (
          <MemberLoginModalCompat
            isOpen={isMemberModalOpen}
            onClose={() => setIsMemberModalOpen(false)}
            currentMember={currentMember}
            currentUserRole={currentUserRole}
            onLoginSuccess={handleMemberLoginSuccess}
            onLogout={() => {
              void handleFirebaseUserLogout();
            }}
            onOpenParentLookup={() => {
              setIsMemberModalOpen(false);
              handleNavigate('student-lookup');
            }}
            onOpenTeacherWorkspace={() => {
              setTeacherInitialSection(undefined);
              setIsTeacherWorkspaceOpen(true);
            }}
          />
        );
      })()}

      {/* Teacher / Admin Direct-Publishing Content Workspace */}
      {(() => {
        const effectiveEditorialRole =
          currentUserRole && hasAnyEditorialPermission(currentUserRole)
            ? currentUserRole
            : isAdmin && adminRoleRecord && hasAnyEditorialPermission(adminRoleRecord)
            ? adminRoleRecord
            : null;
        if (!effectiveEditorialRole) return null;
        const useAdminRest = Boolean(
          (!currentUserRole || !hasAnyEditorialPermission(currentUserRole)) &&
            isOnlineAuthenticated()
        );
        return (
          <TeacherContentModal
            isOpen={isTeacherWorkspaceOpen}
            onClose={() => setIsTeacherWorkspaceOpen(false)}
            roleRecord={effectiveEditorialRole}
            currentMember={currentMember}
            siteContent={effectivePublicContent}
            initialSection={teacherInitialSection}
            preferAdminRestSession={useAdminRest}
            onContentMutated={() => refreshPublishedGranularContent({ throwOnError: true })}
          />
        );
      })()}

      {/* Admissions Consolidated Summary Modal */}
      <AdmissionsSummaryModal
        isOpen={isAdmissionsSummaryOpen}
        onClose={() => setIsAdmissionsSummaryOpen(false)}
        isAdmin={isAdmin}
      />

      {/* Public Article Social Sharing Modal */}
      <ShareArticleModal
        article={shareTarget}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
