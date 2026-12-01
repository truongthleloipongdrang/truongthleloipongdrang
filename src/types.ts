export type NavSection =
  | 'home'
  | 'about'
  | 'staff'
  | 'news'
  | 'activities'
  | 'admissions'
  | 'student-lookup'
  | 'documents'
  | 'gallery'
  | 'contact'
  | 'search';

export interface SchoolInfo {
  name: string;
  shortName: string;
  address: string;
  village: string;
  commune: string;
  province: string;
  fullAddress: string;
  phone: string;
  email: string;
  slogan: string;
  establishedYear: string;
  heroBadge?: string;
  heroDescription?: string;
  statsAcademicYear?: string;
  leadershipText?: string;
  stats: {
    studentsCount: number;
    teachersCount: number;
    classesCount: number;
    branchesCount: number;
    standardLevel: string;
  };

  // Main campus details
  mainCampusTag?: string;
  mainCampusName?: string;
  mainCampusLeader?: string;

  // Branch 1 details
  branch1Tag?: string;
  branch1Name?: string;
  branch1Leader?: string;
  branch1Address?: string;
  branch1Phone?: string;
  branch1Note?: string;

  // Branch 2 details
  branch2Tag?: string;
  branch2Name?: string;
  branch2Leader?: string;
  branch2Address?: string;
  branch2Phone?: string;
  branch2Note?: string;

  // Working & Reception schedule (Image 1)
  scheduleTag?: string;
  scheduleTitle?: string;
  scheduleDescription?: string;
  scheduleMorningTitle?: string;
  scheduleMorningTime?: string;
  scheduleAfternoonTitle?: string;
  scheduleAfternoonTime?: string;
  scheduleReceptionTitle?: string;
  scheduleReceptionTime?: string;

  // Documents teaser on Home
  docsTeaserTag?: string;
  docsTeaserTitle?: string;
  docsTeaserDescription?: string;
  docsTeaserButtonText?: string;
}

export interface PrincipalLeader {
  id: string;
  name: string;
  title: string;
  roleScope: string;
  campus: string;
  phone?: string;
  email?: string;
  bio: string;
  avatar: string;
}

export interface Teacher {
  id: string;
  name: string;
  role: string;
  subjectOrGrade: string;
  campus: 'Trường chính' | 'Phân hiệu 1' | 'Phân hiệu 2' | 'Toàn trường' | 'Khối 1' | 'Khối 2' | 'Khối 3' | 'Khối 4' | 'Khối 5' | string;
  bio: string;
  avatar: string;
  qualification: string;
  achievements?: string[];
}

export type VideoPlatform =
  | 'youtube'
  | 'youtube_shorts'
  | 'tiktok'
  | 'facebook_video'
  | 'facebook_reels'
  | 'vimeo'
  | 'google_drive';

export type VideoAspectRatio = '16:9' | '9:16' | '1:1' | '4:3';

export interface VideoAttachment {
  id: string;
  url: string;
  canonicalUrl: string;
  embedUrl?: string;
  platform: VideoPlatform;
  platformLabel: string;
  aspectRatio: VideoAspectRatio;
  thumbnailUrl?: string;
  title?: string;
  caption?: string;
  embeddable: boolean;
  fallbackReason?: string;
  order?: number;
}

export type ArticleBlock =
  | {
      id: string;
      type: 'paragraph';
      text: string;
    }
  | {
      id: string;
      type: 'subheading';
      text: string;
    }
  | {
      id: string;
      type: 'list';
      style: 'bullet' | 'numbered';
      items: string[];
    }
  | {
      id: string;
      type: 'image';
      imageUrl: string;
      caption?: string;
      alt?: string;
    }
  | {
      id: string;
      type: 'video';
      video: VideoAttachment;
    };

export interface NewsItem {
  id: string;
  title: string;
  category: 'thong-bao' | 'tin-tuc' | 'hoat-dong' | 'chuyen-doi-so';
  categoryLabel: string;
  summary: string;
  content: string;
  date: string;
  author: string;
  imageUrl: string;
  imageCaption?: string;
  blocks?: ArticleBlock[];
  videos?: VideoAttachment[];
  isFeatured?: boolean;
  isExternalLink?: boolean;
  externalUrl?: string;
  sourceName?: string;
  authorUid?: string;
  authorEmail?: string;
  status?: 'published' | 'draft';
}

export interface ActivityItem {
  id: string;
  title: string;
  category:
    | 'day-hoc'
    | 'ngoai-khoa'
    | 'doi-tntp'
    | 'van-nghe'
    | 'the-thao'
    | 'trai-nghiem'
    | 'chuyen-doi-so'
    | string;
  categoryLabel: string;
  /** Nhãn categoryLabel gốc lưu trong Firestore/JSON nếu khác nhãn chuẩn (chỉ dùng để rà soát lệch nhãn, không ghi đè hiển thị công khai). */
  rawCategoryLabel?: string;
  /** Lưu mã danh mục gốc nếu không thuộc 7 danh mục chuẩn, tránh ép âm thầm về Dạy học & STEM. */
  rawInvalidCategory?: string;
  date: string;
  description: string;
  content?: string;
  blocks?: ArticleBlock[];
  imageUrl: string;
  images?: string[];
  videoUrl?: string;
  videos?: VideoAttachment[];
  highlight?: boolean;
  order?: number;
  authorUid?: string;
  authorEmail?: string;
  status?: 'published' | 'draft';
}

export type DataSyncStatus =
  | 'loading'
  | 'loaded'
  | 'empty'
  | 'offline'
  | 'permission_denied'
  | 'firebase_error';

export interface AdmissionStep {
  step: number;
  title: string;
  time: string;
  description: string;
}

export interface AdmissionsData {
  academicYear: string;
  targetCount: number;
  headerTag?: string;
  headerTitle?: string;
  headerDescription?: string;
  bannerTag?: string;
  bannerTitle?: string;
  bannerDescription?: string;
  eligibilityTitle?: string;
  eligibility: string[];
  requiredDocsTitle?: string;
  requiredDocs: string[];
  scheduleTitle?: string;
  scheduleTag?: string;
  schedule: AdmissionStep[];
  hotline: string;
  notes: string;
  consultationTag?: string;
  consultationTitle?: string;
  consultationDescription?: string;

  // Home teaser banner
  homeTeaserTag?: string;
  homeTeaserTitle?: string;
  homeTeaserDescription?: string;
  homeTeaserButtonText?: string;
}

export type UserRole = 'super_admin' | 'admin' | 'editor' | 'viewer';

export interface AdmissionRegistration {
  id: string;
  parentName: string;
  phone: string;
  childName: string;
  birthYear: string;
  campusChoice: string;
  note: string;
  submittedAt: string;
  status: 'pending' | 'contacted';
  createdAt?: string;
  updatedAt?: string;
}

export interface FeedbackSubmission {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  message: string;
  submittedAt: string;
  status: 'pending' | 'read' | 'resolved';
  createdAt?: string;
  updatedAt?: string;
}

export const STUDENT_CAMPUS_OPTIONS = [
  'Trường chính',
  'Phân hiệu 1',
  'Phân hiệu 2',
] as const;

export type StudentCampus = typeof STUDENT_CAMPUS_OPTIONS[number];

export interface StudentRecord {
  id: string;
  studentCode: string; // Mã học sinh công khai an toàn, ví dụ: THLL-101
  fullName: string; // Họ tên học sinh
  className: string; // Lớp (1A, 2B,...)
  campus?: StudentCampus | string; // Điểm trường: Trường chính, Phân hiệu 1, Phân hiệu 2
  academicYear: string;
  semester?: string; // Học kỳ I / Học kỳ II / Cả năm
  academicEvaluation: 'Hoàn thành xuất sắc' | 'Hoàn thành tốt' | 'Hoàn thành' | 'Cần cố gắng';
  conductEvaluation: 'Tốt' | 'Đạt' | 'Cần rèn luyện thêm';
  teacherName: string;
  awards: string;
  teacherComment?: string; // Nhận xét giáo viên
  // Tuyệt đối không lưu CCCD, ngày sinh đầy đủ, địa chỉ chi tiết công khai
}

export interface StudentResultRecord {
  studentId: string;
  studentCode: string;
  fullName: string;
  className: string;
  campus: string;
  teacherName: string;
  academicEvaluation: StudentRecord['academicEvaluation'];
  conductEvaluation: StudentRecord['conductEvaluation'];
  awards: string;
  teacherComment?: string;
  academicYear: string;
  semester: string;
  updatedAt: string;
}

export interface ParentUser {
  uid: string;
  email: string;
  displayName: string;
  provider: 'password' | 'google';
  rememberSession: boolean;
  loginAt: string;
}

export interface ParentLinkRecord {
  parentUid: string;
  parentEmail: string;
  parentName?: string;
  studentIds: string[];
  studentCodes: string[];
  updatedAt: string;
  updatedBy?: string;
}

export type GalleryCategory = 'hoat-dong' | 'co-so-vat-chat' | 'su-kien' | string;

export interface GalleryItem {
  id: string;
  title: string;
  category: GalleryCategory;
  imageUrl: string;
  caption: string;
  date: string;
  mediaType?: 'image' | 'video';
  videoUrl?: string;
  video?: VideoAttachment;
  order?: number;
  authorUid?: string;
  authorEmail?: string;
  status?: 'published' | 'draft';
}

export interface GalleryAlbumPhoto {
  id: string;
  imageUrl: string;
  mediaType?: 'image' | 'video';
  videoUrl?: string;
  video?: VideoAttachment;
  title?: string;
  caption?: string;
  date?: string;
  order?: number;
}

export interface GalleryAlbum {
  id: string;
  title: string;
  category: GalleryCategory;
  description: string;
  date: string;
  coverImageUrl: string;
  photos: GalleryAlbumPhoto[];
  order?: number;
  authorUid?: string;
  authorEmail?: string;
  status?: 'published' | 'draft';
}

export type AdminTabKey =
  | 'school'
  | 'staff'
  | 'news'
  | 'activities'
  | 'gallery'
  | 'students'
  | 'documents'
  | 'editorial_posts'
  | 'accounts_permissions'
  | 'editorial_logs'
  | 'members'
  | 'admissions_registrations'
  | 'feedback'
  | 'password'
  | 'sync';

export interface DocumentItem {
  id: string;
  title: string;
  category:
    | 'giao-an'
    | 'de-thi'
    | 'van-ban'
    | 'tap-huan'
    | 'stem'
    | 'hoc-sinh'
    | 'chuyen-de'
    | 'ke-hoach';
  categoryLabel: string;
  fileSize: string;
  fileType: string;
  uploadDate: string;
  uploaderName: string;
  uploaderEmail: string;
  downloadCount: number;
  description: string;
  downloadUrl: string;
  authorUid?: string;
  authorEmail?: string;
  status?: 'published' | 'draft';
}

export interface DocumentSubmission {
  id: string;
  title: string;
  category: DocumentItem['category'];
  categoryLabel: string;
  description: string;
  fileType: string;
  fileSize: string;
  downloadUrl: string;
  submittedByUid: string;
  submittedByEmail: string;
  submittedByName: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface MemberUser {
  id: string;
  uid?: string;
  email: string;
  name: string;
  role: 'Thành viên' | 'Giáo viên' | 'Phụ huynh' | 'Học sinh' | 'Cán bộ' | string;
  photoURL?: string;
  provider?: 'google' | 'password';
  loginAt: string;
}

export interface SiteContent {
  schoolInfo: SchoolInfo;
  principals: PrincipalLeader[];
  teachers: Teacher[];
  news: NewsItem[];
  activities: ActivityItem[];
  admissions: AdmissionsData;
  students: StudentRecord[];
  gallery: GalleryItem[];
  galleryAlbums?: GalleryAlbum[];
  contentManaged?: boolean;
  documents: DocumentItem[];
  history: string;
  historyTitle?: string;
  historyTag?: string;
  historyImageUrl?: string;
  historyImageCaption?: string;
  historyStat1Value?: string;
  historyStat1Label?: string;
  historyStat2Value?: string;
  historyStat2Label?: string;
  historyStat3Value?: string;
  historyStat3Label?: string;
  mission: string;
  missionTitle?: string;
  missionFooter?: string;
  vision: string;
  visionTitle?: string;
  visionFooter?: string;
  coreValues: { title: string; desc: string; icon: string }[];
  facilities: { title: string; desc: string; campus: string; image: string }[];
  contactMessage: string;
}

export interface EditableCardPayload {
  sectionKey: string;
  itemId?: string;
  title: string;
  subtitle?: string;
  content: string;
  imageUrl?: string;
  imageCaption?: string;
  category?: string;
  isFeatured?: boolean;
  highlight?: boolean;
  isExternalLink?: boolean;
  externalUrl?: string;
  sourceName?: string;
  extraField1Label?: string;
  extraField1Value?: string;
  extraField2Label?: string;
  extraField2Value?: string;
  extraField3Label?: string;
  extraField3Value?: string;
  extraField4Label?: string;
  extraField4Value?: string;
  extraField5Label?: string;
  extraField5Value?: string;
  extraField6Label?: string;
  extraField6Value?: string;
}
