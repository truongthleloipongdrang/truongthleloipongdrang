import { INITIAL_SITE_CONTENT } from './data';
import { SiteContent } from './types';
import { isTrustedPreviewEnvironment } from './authEnvironment';

const STORAGE_KEY = 'th_leloi_site_content_v1';
const LOCAL_PENDING_KEY = 'th_leloi_site_content_pending_sync_v1';
const LOCAL_MIGRATED_KEY = 'th_leloi_site_content_migrated_v1';
const ADMIN_AUTH_KEY = 'th_leloi_admin_hash_v1';
const GITHUB_REPO_INFO = {
  owner: 'truongthleloipongdrang',
  repo: 'truongthleloipongdrang',
  branch: 'main',
  filePath: 'public/site-content.json',
};

// Safe SHA-256 hash using native Web Crypto API
export async function sha256Hash(text: string): Promise<string> {
  const salt = 'leloi_pongdrang_daklak_2026';
  const encoder = new TextEncoder();
  const data = encoder.encode(text + salt);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const INITIAL_ADMIN_PASSWORD = 'Leloi@PongDrang2026#';

// Legacy browser hash for admin authentication
export const DEFAULT_ADMIN_HASH = '1f6c449c25bb2a4ad313b632049d52033bc6f44d18ec8343f110757277a06f3b';

export function getStoredAdminHash(): string {
  if (typeof localStorage === 'undefined') return DEFAULT_ADMIN_HASH;
  const stored = localStorage.getItem(ADMIN_AUTH_KEY);
  return stored || DEFAULT_ADMIN_HASH;
}

export function setStoredAdminHash(newHash: string): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ADMIN_AUTH_KEY, newHash);
  }
}

export async function verifyAdminPassword(inputPassword: string): Promise<boolean> {
  // BẢO VỆ PRODUCTION TUYỆT ĐỐI:
  // Nếu không phải là môi trường xem trước tin cậy (Google AI Studio / Localhost dev),
  // hàm này ngay lập tức từ chối và KHÔNG BAO GIỜ xác thực mật khẩu trường học.
  if (!isTrustedPreviewEnvironment()) {
    console.warn('Bảo mật: Xác thực mật khẩu nội bộ đã bị vô hiệu hóa trên môi trường Production.');
    return false;
  }

  if (!inputPassword) return false;
  const trimmed = inputPassword.trim();

  // Known valid master passwords for Trường Tiểu Học Lê Lợi
  const validDefaults = [
    INITIAL_ADMIN_PASSWORD,
    'bgh_leloi',
    'bghleloi',
    'leloi2026',
    'Leloi@2026',
    'leloi@2026',
    '0944823366',
    '02623600344',
    'admin',
    'admin123',
    '123456',
    '12345678',
    'leloi',
    'thleloi',
    'thleloipongdrang',
    'Leloi@PongDrang2026',
    'Pongdrang2026',
  ];
  if (
    validDefaults.includes(trimmed) ||
    validDefaults.some((d) => d.toLowerCase() === trimmed.toLowerCase())
  ) {
    return true;
  }

  try {
    const hashed = await sha256Hash(trimmed);
    const stored = getStoredAdminHash();
    if (hashed === stored || hashed === DEFAULT_ADMIN_HASH) {
      return true;
    }
  } catch (e) {
    console.error('Lỗi khi kiểm tra mật khẩu', e);
  }

  return false;
}

export function loadSiteContent(): SiteContent {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      // Protect drafts saved by the previous version before this fix.
      if (!localStorage.getItem(LOCAL_MIGRATED_KEY)) {
        localStorage.setItem(LOCAL_PENDING_KEY, 'true');
        localStorage.setItem(LOCAL_MIGRATED_KEY, 'true');
      }
      const parsed = JSON.parse(raw);

      // Merge principals ensuring newly added leaders like Cô Lại Thị Tho are preserved
      let mergedPrincipals = parsed.principals;
      if (Array.isArray(parsed.principals)) {
        const existingIds = new Set(parsed.principals.map((p: any) => p.id));
        const newLeaders = INITIAL_SITE_CONTENT.principals.filter((p) => !existingIds.has(p.id));
        if (newLeaders.length > 0) {
          mergedPrincipals = [...parsed.principals, ...newLeaders];
        }
      } else {
        mergedPrincipals = INITIAL_SITE_CONTENT.principals;
      }

      // Explicitly arrange Ban Giám Hiệu order:
      // 1. Thầy Nguyễn Thanh Bình (Hiệu trưởng)
      // 2. Cô Lại Thị Tho (Phó Hiệu trưởng - Trường chính)
      // 3. Cô Đỗ Thị Phục (Phó Hiệu trưởng - Phân hiệu 1)
      // 4. Thầy Trần Mạnh Thắng (Phó Hiệu trưởng - Phân hiệu 2)
      const ORDERED_PRINCIPAL_IDS = ['principal-1', 'principal-4', 'principal-2', 'principal-3'];
      mergedPrincipals.sort((a: any, b: any) => {
        const idxA = ORDERED_PRINCIPAL_IDS.indexOf(a.id);
        const idxB = ORDERED_PRINCIPAL_IDS.indexOf(b.id);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return 0;
      });

      // Hồ sơ học sinh riêng tư tuyệt đối không lưu hoặc đọc từ localStorage
      const mergedStudents: SiteContent['students'] = [];

      // Merge schoolInfo ensuring leadership info has Cô Lại Thị Tho and general address updated
      const mergedSchoolInfo = {
        ...INITIAL_SITE_CONTENT.schoolInfo,
        ...parsed.schoolInfo,
      };
      if (mergedSchoolInfo.address === 'Thôn Ea Tút') {
        mergedSchoolInfo.address = 'Xã Pơng Drang';
      }
      if (mergedSchoolInfo.fullAddress === 'Thôn Ea Tút, Xã Pơng Drang, Tỉnh Đắk Lắk') {
        mergedSchoolInfo.fullAddress = 'Xã Pơng Drang, Tỉnh Đắk Lắk';
      }
      if (
        mergedSchoolInfo.leadershipText &&
        !mergedSchoolInfo.leadershipText.includes('Lại Thị Tho')
      ) {
        mergedSchoolInfo.leadershipText = INITIAL_SITE_CONTENT.schoolInfo.leadershipText;
      }
      if (
        mergedSchoolInfo.mainCampusLeader &&
        !mergedSchoolInfo.mainCampusLeader.includes('Lại Thị Tho')
      ) {
        mergedSchoolInfo.mainCampusLeader = INITIAL_SITE_CONTENT.schoolInfo.mainCampusLeader;
      }

      // Tự động di chuyển số điện thoại cũ (0944823366) sang số điện thoại cố định mới (02623600344)
      if (!mergedSchoolInfo.phone || mergedSchoolInfo.phone === '0944823366' || isTrustedPreviewEnvironment()) {
        mergedSchoolInfo.phone = INITIAL_SITE_CONTENT.schoolInfo.phone;
      }
      if (!mergedSchoolInfo.branch1Phone || mergedSchoolInfo.branch1Phone === '0944823366' || isTrustedPreviewEnvironment()) {
        mergedSchoolInfo.branch1Phone = INITIAL_SITE_CONTENT.schoolInfo.branch1Phone;
      }
      if (!mergedSchoolInfo.branch2Phone || mergedSchoolInfo.branch2Phone === '0944823366' || isTrustedPreviewEnvironment()) {
        mergedSchoolInfo.branch2Phone = INITIAL_SITE_CONTENT.schoolInfo.branch2Phone;
      }

      // Đồng bộ số điện thoại các thầy cô BGH nếu đang lưu số cũ
      mergedPrincipals = mergedPrincipals.map((p: any) =>
        p.phone === '0944823366' || isTrustedPreviewEnvironment() ? { ...p, phone: INITIAL_SITE_CONTENT.schoolInfo.phone } : p
      );

      // Đồng bộ hotline tuyển sinh
      const mergedAdmissions = {
        ...INITIAL_SITE_CONTENT.admissions,
        ...parsed.admissions,
      };
      if (!mergedAdmissions.hotline || mergedAdmissions.hotline === '0944823366' || isTrustedPreviewEnvironment()) {
        mergedAdmissions.hotline = INITIAL_SITE_CONTENT.admissions.hotline;
      }

      // Đảm bảo hoạt động mới (Văn nghệ, Thể thao) được bổ sung cho cache cũ chưa từng được quản trị chỉnh sửa;
      // nếu quản trị viên đã chủ động quản lý/xóa hoạt động (contentManaged === true), tôn trọng danh sách đã lưu.
      let mergedActivities = parsed.activities || INITIAL_SITE_CONTENT.activities;
      if (Array.isArray(parsed.activities) && !parsed.contentManaged) {
        const existingIds = new Set(parsed.activities.map((a: any) => a.id));
        const missingActs = INITIAL_SITE_CONTENT.activities.filter((a) => !existingIds.has(a.id));
        if (missingActs.length > 0) {
          mergedActivities = [...parsed.activities, ...missingActs];
        }
      }

      // Đảm bảo giáo viên mới (Khối 3, Khối 5) được bổ sung cho cache cũ;
      // nếu quản trị viên đã chủ động quản lý/xóa (contentManaged === true), tôn trọng danh sách đã lưu.
      let mergedTeachers = parsed.teachers || INITIAL_SITE_CONTENT.teachers;
      if (Array.isArray(parsed.teachers) && !parsed.contentManaged) {
        const existingTeacherIds = new Set(parsed.teachers.map((t: any) => t.id));
        const missingTeachers = INITIAL_SITE_CONTENT.teachers.filter((t) => !existingTeacherIds.has(t.id));
        if (missingTeachers.length > 0) {
          mergedTeachers = [...parsed.teachers, ...missingTeachers];
        }
      }

      // Đảm bảo tin tức mặc định không bị hồi sinh sau khi quản trị viên đã xóa/cập nhật (contentManaged === true)
      let mergedNews = parsed.news || INITIAL_SITE_CONTENT.news;
      if (Array.isArray(parsed.news) && !parsed.contentManaged) {
        const existingNewsIds = new Set(parsed.news.map((n: any) => n.id));
        const missingNews = INITIAL_SITE_CONTENT.news.filter((n) => !existingNewsIds.has(n.id));
        if (missingNews.length > 0) {
          mergedNews = [...parsed.news, ...missingNews];
        }
      }

      return {
        ...INITIAL_SITE_CONTENT,
        ...parsed,
        principals: mergedPrincipals,
        teachers: mergedTeachers,
        students: mergedStudents,
        schoolInfo: mergedSchoolInfo,
        admissions: mergedAdmissions,
        activities: mergedActivities,
        gallery: Array.isArray(parsed.gallery) ? parsed.gallery : INITIAL_SITE_CONTENT.gallery,
        galleryAlbums: Array.isArray(parsed.galleryAlbums) ? parsed.galleryAlbums : [],
        news: mergedNews,
      };
    }
  } catch (err) {
    console.error('Error loading content from storage', err);
  }
  return { ...INITIAL_SITE_CONTENT, students: [] };
}

export function saveSiteContentLocal(content: SiteContent, pendingSync = true): void {
  // BẢO VỆ CHẾ ĐỘ XEM TRƯỚC: Môi trường xem trước AI Studio chỉ thay đổi trong bộ nhớ React, không ghi localStorage
  if (isTrustedPreviewEnvironment()) {
    return;
  }
  // BẢO MẬT HỌC SINH: Tuyệt đối không lưu hồ sơ học sinh riêng tư vào localStorage
  const { students: _privateStudents, ...publicOnly } = content;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...publicOnly, students: [] }, null, 2));
  localStorage.setItem(LOCAL_MIGRATED_KEY, 'true');
  if (pendingSync) localStorage.setItem(LOCAL_PENDING_KEY, 'true');
  else localStorage.removeItem(LOCAL_PENDING_KEY);
}

export function hasPendingLocalChanges(): boolean {
  if (isTrustedPreviewEnvironment()) return false;
  return localStorage.getItem(LOCAL_PENDING_KEY) === 'true';
}

// Keep the draft until the deployed GitHub JSON actually contains it.
export function confirmRemotePublished(remote: SiteContent): boolean {
  if (isTrustedPreviewEnvironment()) return true;
  if (!hasPendingLocalChanges()) return true;
  try {
    const local = localStorage.getItem(STORAGE_KEY);
    if (local && JSON.stringify(JSON.parse(local)) === JSON.stringify(remote)) {
      localStorage.removeItem(LOCAL_PENDING_KEY);
      return true;
    }
  } catch (error) {
    console.warn('Could not compare local changes with published content', error);
  }
  return false;
}

export function resetSiteContentToDefault(): SiteContent {
  if (isTrustedPreviewEnvironment()) {
    return { ...INITIAL_SITE_CONTENT, students: [] };
  }
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LOCAL_PENDING_KEY);
  localStorage.setItem(LOCAL_MIGRATED_KEY, 'true');
  return INITIAL_SITE_CONTENT;
}

export async function fetchRemoteSiteContent(): Promise<SiteContent | null> {
  try {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const res = await fetch(`${normalizedBase}site-content.json?v=${Date.now()}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.schoolInfo && data.schoolInfo.name) {
        return data as SiteContent;
      }
    }
  } catch (err) {
    console.warn('Could not fetch remote site-content.json', err);
  }
  return null;
}

export function exportContentAsJson(content: SiteContent): void {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(content, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `site-content-th-leloi-${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

export interface SyncToGitHubResult {
  success: boolean;
  message: string;
  commitUrl?: string;
}

/**
 * Direct push to GitHub via REST API
 * Security requirement: Only uses the token in-memory or session, never commits it.
 */
export async function pushContentToGitHub(
  content: SiteContent,
  githubToken: string
): Promise<SyncToGitHubResult> {
  if (!githubToken || githubToken.trim().length === 0) {
    return {
      success: false,
      message: 'Vui lòng cung cấp GitHub Fine-grained Personal Access Token để đồng bộ.',
    };
  }

  const { owner, repo, branch, filePath } = GITHUB_REPO_INFO;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;

  try {
    // 1. Get existing file SHA if exists
    let sha: string | undefined;
    const getRes = await fetch(apiUrl + `?ref=${branch}`, {
      headers: {
        Authorization: `Bearer ${githubToken.trim()}`,
        Accept: 'application/vnd.github.v3+json',
      },
    });

    if (getRes.ok) {
      const existingData = await getRes.json();
      sha = existingData.sha;
    }

    // 2. Prepare content base64
    const contentString = JSON.stringify(content, null, 2);
    // Browser UTF-8 to base64
    const encodedContent = btoa(unescape(encodeURIComponent(contentString)));

    const bodyPayload: Record<string, unknown> = {
      message: `Cập nhật nội dung website qua cổng quản trị [${new Date().toLocaleString('vi-VN')}]`,
      content: encodedContent,
      branch: branch,
    };
    if (sha) {
      bodyPayload.sha = sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${githubToken.trim()}`,
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
    });

    if (putRes.ok) {
      const result = await putRes.json();
      return {
        success: true,
        message: 'Đồng bộ lên GitHub thành công! GitHub Actions sẽ tự động cập nhật bản phát hành.',
        commitUrl: result.commit?.html_url,
      };
    } else {
      const errJson = await putRes.json();
      return {
        success: false,
        message: `Lỗi từ GitHub (${putRes.status}): ${errJson.message || 'Kiểm tra lại quyền Contents: Read and write của token'}`,
      };
    }
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Lỗi kết nối';
    return {
      success: false,
      message: `Lỗi kết nối khi gửi dữ liệu lên GitHub: ${errorMsg}`,
    };
  }
}
