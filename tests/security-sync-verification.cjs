const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function loadTsModule(entryRelPath, extraDefines = {}) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(root, entryRelPath)],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    define: {
      'import.meta.env.PROD': 'true',
      'import.meta.env.DEV': 'false',
      'import.meta.env.VITE_FIREBASE_API_KEY': '"test-api-key"',
      'import.meta.env.VITE_FIREBASE_PROJECT_ID': '"test-project-id"',
      'import.meta.env.VITE_FIREBASE_ADMIN_EMAIL': '"truongthleloipongdrang@gmail.com"',
      'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': '"test-project-id.firebaseapp.com"',
      __IS_PRODUCTION_BUILD__: 'true',
      ...extraDefines,
    },
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', code);
  fn(require, mod, mod.exports, entryRelPath, path.dirname(path.join(root, entryRelPath)));
  return mod.exports;
}

async function runAll() {
  let passed = 0;
  const check = (name, fn) => {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  };
  const checkAsync = async (name, fn) => {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  };

  console.log('=== KIỂM THỬ BẢO MẬT & ĐỒNG BỘ WEBSITE TRƯỜNG TIỂU HỌC LÊ LỢI ===\n');

  // 1. URL & Document Submission Validation
  console.log('[1] Kiểm thử URL tài liệu & chặn liên kết nguy hiểm / tạo tệp giả');
  const urlMod = loadTsModule('src/urlValidation.ts');

  check('Chấp nhận link Google Drive HTTPS hợp lệ', () => {
    const r = urlMod.validateDocumentUrl('https://drive.google.com/file/d/1AbCdEfGh/view');
    assert.equal(r.valid, true);
    assert.equal(r.host, 'drive.google.com');
  });

  check('Từ chối đường dẫn rỗng hoặc "#" với thông báo chưa có tệp đính kèm', () => {
    const r1 = urlMod.validateDocumentUrl('');
    const r2 = urlMod.validateDocumentUrl('#');
    assert.equal(r1.valid, false);
    assert.equal(r2.valid, false);
    assert.match(r1.error, /chưa có tệp đính kèm/i);
  });

  check('Chặn tuyệt đối javascript:, data:, vbscript:, file:, localhost', () => {
    for (const bad of [
      'javascript:alert(1)',
      '  JaVaScRiPt:alert(document.cookie)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'http://localhost:3000/secret',
      'http://127.0.0.1/admin',
      'http://192.168.1.1/router',
      'not-a-valid-url',
    ]) {
      const r = urlMod.validateDocumentUrl(bad);
      assert.equal(r.valid, false, `Phải chặn URL nguy hiểm: ${bad}`);
    }
  });

  check('Validate đầu vào đóng góp học liệu bắt buộc URL hợp lệ & tiêu đề/mô tả đủ độ dài', () => {
    const bad = urlMod.validateDocumentSubmissionInput({
      title: 'Ngắn',
      category: 'giao-an',
      description: 'abc',
      fileType: 'PDF',
      fileSize: '1 MB',
      downloadUrl: 'javascript:alert(1)',
    });
    assert.equal(bad.valid, false);

    const good = urlMod.validateDocumentSubmissionInput({
      title: 'Giáo án Toán lớp 3 bộ Kết nối tri thức',
      category: 'giao-an',
      description: 'Giáo án chuẩn theo Thông tư 27 dùng cho học kỳ II.',
      fileType: 'PDF',
      fileSize: '2.1 MB',
      downloadUrl: 'https://drive.google.com/file/d/123456789/view',
    });
    assert.equal(good.valid, true);
    assert.equal(good.cleaned.categoryLabel, 'Giáo Án & Phân Phối');
  });

  check('DocumentsSection.tsx đã xóa hoàn toàn cơ chế tạo file .txt giả (Blob) và cơ chế chờ duyệt (Pending Approval)', () => {
    const docsSrc = read('src/components/DocumentsSection.tsx');
    assert.doesNotMatch(docsSrc, /new Blob\(/);
    assert.doesNotMatch(docsSrc, /createObjectURL/);
    assert.doesNotMatch(docsSrc, /submitDocumentForReview/);
    assert.doesNotMatch(docsSrc, /Gửi Quản Trị Viên Duyệt/);
    assert.match(docsSrc, /Tài liệu chưa có tệp đính kèm/);
    assert.match(docsSrc, /Đăng Tài Liệu Trực Tiếp/);
  });

  // 2. Real Google Auth & MemberLoginModal (Chứng minh không thể đăng nhập bằng email @gmail.com giả)
  console.log('\n[2] Kiểm thử Đăng nhập Thành viên bằng Google thật & chặn đăng nhập email @gmail.com giả');
  check('MemberLoginModal đã xóa hoàn toàn form nhập email @gmail.com, họ tên và chọn vai trò', () => {
    const modalSrc = read('src/components/MemberLoginModal.tsx');
    assert.match(modalSrc, /signInMemberWithGoogle/);
    assert.match(modalSrc, /Đăng nhập bằng Google/);
    assert.doesNotMatch(modalSrc, /<form[\s>]/i, 'Không được còn biểu mẫu nhập email/họ tên giả');
    assert.doesNotMatch(modalSrc, /<input[\s>]/i, 'Không được còn ô input tự nhập email hoặc họ tên');
    assert.doesNotMatch(modalSrc, /<select[\s>]/i, 'Không được còn ô chọn vai trò Giáo viên/Phụ huynh/Admin');
    assert.doesNotMatch(modalSrc, /endsWith\(['"]@gmail\.com['"]\)/i, 'Không được cho đăng nhập chỉ bằng kiểm tra đuôi @gmail.com');
  });

  check('Runtime proof: nhập email @gmail.com giả hoặc thiếu GoogleAuthProvider bị từ chối hoàn toàn', () => {
    const fbAuthMod = loadTsModule('src/firebaseAuthStore.ts');

    // Trường hợp 1: Nhập tay chuỗi email @gmail.com không có UID và không qua GoogleAuthProvider
    const fakeTypedEmailUser = {
      uid: '',
      email: 'giamao@gmail.com',
      displayName: 'Tự Khai Báo Admin',
      photoURL: 'https://evil.example/a.png',
      providerData: [],
    };
    assert.equal(fbAuthMod.isVerifiedGoogleFirebaseUser(fakeTypedEmailUser), false);
    assert.throws(
      () => fbAuthMod.buildMemberFromFirebaseUser(fakeTypedEmailUser),
      /không hợp lệ/i,
      'Phải từ chối đối tượng nhập email @gmail.com giả không có xác thực Google'
    );

    // Trường hợp 2: Có UID và email @gmail.com nhưng không phải provider google.com
    const nonGoogleProviderUser = {
      uid: 'spoof-uid-123',
      email: 'giamao2@gmail.com',
      displayName: 'Giả mạo Giáo viên',
      providerData: [{ providerId: 'password' }],
    };
    assert.equal(fbAuthMod.isVerifiedGoogleFirebaseUser(nonGoogleProviderUser), false);
    assert.throws(
      () => fbAuthMod.buildMemberFromFirebaseUser(nonGoogleProviderUser),
      /không hợp lệ/i,
      'Phải từ chối tài khoản không có GoogleAuthProvider'
    );

    // Trường hợp 3: Người dùng Google hợp lệ từ Firebase — lấy đúng UID/email/tên/ảnh từ Firebase & khóa cứng role = "Thành viên"
    const verifiedGoogleUser = {
      uid: 'google-uid-real-999',
      email: 'thanhvien.that@gmail.com',
      displayName: 'Nguyễn Văn Thật',
      photoURL: 'https://lh3.googleusercontent.com/a/avatar-real',
      providerData: [{ providerId: 'google.com' }],
      // Giả lập cố tình chèn vai trò quản trị vào object
      role: 'super_admin',
    };
    assert.equal(fbAuthMod.isVerifiedGoogleFirebaseUser(verifiedGoogleUser), true);
    const member = fbAuthMod.buildMemberFromFirebaseUser(verifiedGoogleUser);
    assert.equal(member.uid, 'google-uid-real-999');
    assert.equal(member.email, 'thanhvien.that@gmail.com');
    assert.equal(member.name, 'Nguyễn Văn Thật');
    assert.equal(member.photoURL, 'https://lh3.googleusercontent.com/a/avatar-real');
    assert.equal(member.provider, 'google');
    assert.equal(member.role, 'Thành viên', 'Bắt buộc khóa vai trò thành viên cơ bản, không cho nâng quyền');
  });

  check('firebaseAuthStore sử dụng GoogleAuthProvider, popup + redirect fallback, xác thực chặt và official persistence', () => {
    const authSrc = read('src/firebaseAuthStore.ts');
    assert.match(authSrc, /GoogleAuthProvider/);
    assert.match(authSrc, /signInWithPopup/);
    assert.match(authSrc, /signInWithRedirect/);
    assert.match(authSrc, /getRedirectResult/);
    assert.match(authSrc, /isVerifiedGoogleFirebaseUser/);
    assert.match(authSrc, /getCurrentAuthenticatedGoogleMember/);
    assert.match(authSrc, /browserLocalPersistence/);
    assert.match(authSrc, /browserSessionPersistence/);
    assert.match(authSrc, /onAuthStateChanged/);
    assert.match(authSrc, /sendPasswordResetEmail/);
    assert.match(authSrc, /signOut/);
    // Kiểm tra phụ huynh chỉ đọc parentLinks/{uid} và từng doc studentResults/{sid} — KHÔNG list toàn bộ
    assert.match(authSrc, /doc\(db,\s*'parentLinks',\s*parentUid\)/);
    assert.match(authSrc, /doc\(db,\s*'studentResults',\s*sid\)/);
    assert.doesNotMatch(authSrc, /collection\(db,\s*'studentResults'\)/);
    assert.doesNotMatch(authSrc, /privateStudents/);
  });

  await checkAsync('Runtime proof: tài khoản Google bình thường KHÔNG THỂ đọc 19 học sinh riêng tư hay dữ liệu học sinh', async () => {
    globalThis.window = {
      location: { hostname: 'truongthleloipongdrang.github.io' },
      addEventListener: () => {},
    };
    globalThis.localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };

    const onlineStoreFresh = loadTsModule('src/onlineStore.ts');
    onlineStoreFresh.logoutOnline();

    // Tài khoản Google bình thường không có phiên Admin => loadPrivateStudents PHẢI bị chặn
    await assert.rejects(
      async () => onlineStoreFresh.loadPrivateStudents(),
      /Từ chối truy cập|Chỉ Quản trị viên/i,
      'Tài khoản Google thông thường tuyệt đối không được đọc siteData/privateStudents'
    );

    // Tài khoản Google bình thường không có quyền sửa danh sách học sinh
    await assert.rejects(
      async () => onlineStoreFresh.savePrivateStudents([{ id: '1', studentCode: 'THLL-101', fullName: 'Test' }]),
      /Từ chối truy cập|Chỉ Quản trị viên/i
    );

    // Tài khoản Google bình thường không được gọi fetchParentLinksForAdmin
    await assert.rejects(
      async () => onlineStoreFresh.fetchParentLinksForAdmin(),
      /Từ chối truy cập|Chỉ Quản trị viên/i
    );
  });

  // 3. Parent Login UI, Navbar Logout & Privacy Isolation
  console.log('\n[3] Kiểm thử Đăng nhập Phụ huynh, Navbar Đăng xuất thật & bảo vệ quyền riêng tư học sinh');
  check('StudentLookupSection có đầy đủ form ĐĂNG NHẬP PHỤ HUYNH, duy trì phiên, quên mật khẩu và đăng xuất', () => {
    const lookupSrc = read('src/components/StudentLookupSection.tsx');
    assert.match(lookupSrc, /ĐĂNG NHẬP PHỤ HUYNH/);
    assert.match(lookupSrc, /Duy trì đăng nhập trên thiết bị cá nhân/);
    assert.match(lookupSrc, /Quên mật khẩu\?/);
    assert.match(lookupSrc, /signInParentWithEmailPassword/);
    assert.match(lookupSrc, /sendParentPasswordReset/);
    assert.match(lookupSrc, /Đăng Xuất/);
    assert.match(lookupSrc, /isGoogleMemberWithoutLink/);
    assert.match(lookupSrc, /studentCode/);
    assert.match(lookupSrc, /academicEvaluation/);
    assert.match(lookupSrc, /conductEvaluation/);
    assert.match(lookupSrc, /teacherComment/);
  });

  check('App.tsx & Navbar.tsx xác thực Google từ Firebase, đăng xuất thật và không lộ 19 học sinh khi chưa là Admin', () => {
    const appSrc = read('src/App.tsx');
    const navSrc = read('src/components/Navbar.tsx');
    assert.match(appSrc, /students=\{isAdmin \? privateStudents : \[\]\}/);
    assert.match(appSrc, /subscribeToFirebaseAuth/);
    assert.match(appSrc, /isVerifiedGoogleFirebaseUser/);
    assert.match(appSrc, /getCurrentAuthenticatedGoogleMember/);
    assert.match(appSrc, /handleFirebaseUserLogout/);
    assert.match(appSrc, /signOutFirebaseUser/);
    assert.match(appSrc, /setParentChildren\(\[\]\)/);
    assert.match(appSrc, /setCurrentParent\(null\)/);
    assert.match(appSrc, /setCurrentMember\(null\)/);
    assert.match(navSrc, /currentMember\.photoURL/);
    assert.match(navSrc, /onMemberLogout/);
    assert.match(navSrc, /onParentLogout/);
  });

  // 4. Firestore Security Rules Verification (hỗ trợ cả kho Private và kho Public, tuyệt đối không bỏ qua âm thầm)
  console.log('\n[4] Kiểm thử cấu trúc & chính sách Firestore Security Rules');
  const rootRulesPath = path.join(root, 'firestore.rules');
  const testFixtureRulesPath = path.join(root, 'tests', 'firestore.rules');

  if (fs.existsSync(rootRulesPath)) {
    console.log('  [Firestore Rules Audit] Chế độ: production-root (kiểm tra đầy đủ firestore.rules Production tại thư mục gốc)');
    const rules = fs.readFileSync(rootRulesPath, 'utf8');

    check('Giữ nguyên rules bảo vệ siteData/publicContent, siteData/privateStudents (chỉ Admin) và bắt buộc email_verified == true cho email quản trị', () => {
      assert.match(rules, /function hasVerifiedEmail\(\) \{[\s\S]*request\.auth\.token\.email_verified == true;/);
      assert.match(rules, /function isOfficialAdmin\(\) \{[\s\S]*hasVerifiedEmail\(\)[\s\S]*truongthleloipongdrang@gmail\.com/);
      assert.match(rules, /match \/siteData\/publicContent \{[\s\S]*allow get: if true;/);
      assert.match(rules, /match \/siteData\/privateStudents \{[\s\S]*allow get: if isAdmin\(\);[\s\S]*allow list: if false;/);
    });

    check('studentResults/{studentId}: cấm phụ huynh/khách/thành viên list, chỉ cho get nếu nằm trong parentLinks/{uid}', () => {
      assert.match(rules, /function isLinkedParentOf\(studentId\)/);
      assert.match(rules, /function isValidStudentResult\(data, studentId\)/);
      assert.match(rules, /match \/studentResults\/\{studentId\} \{[\s\S]*allow get: if isValidId\(studentId\) && \(isAdmin\(\) \|\| isLinkedParentOf\(studentId\)\);[\s\S]*allow list: if isAdmin\(\);/);
      assert.match(rules, /match \/studentResults\/\{studentId\} \{[\s\S]*allow create, update: if isAdmin\(\)[\s\S]*isValidStudentResult\(request\.resource\.data, studentId\);/);
      assert.match(rules, /match \/studentResults\/\{studentId\} \{[\s\S]*allow delete: if isAdmin\(\) && isValidId\(studentId\);/);
    });

    check('parentLinks/{parentUid}: phụ huynh chỉ get bản ghi của chính mình, cấm tự tạo/sửa/xóa hoặc list', () => {
      assert.match(rules, /function isValidParentLink\(data, parentUid\)/);
      assert.match(rules, /match \/parentLinks\/\{parentUid\} \{[\s\S]*allow get: if isValidId\(parentUid\) && \(isAdmin\(\) \|\| \(isAuthenticated\(\) && request\.auth\.uid == parentUid\)\);/);
      assert.match(rules, /match \/parentLinks\/\{parentUid\} \{[\s\S]*allow list: if isAdmin\(\);/);
      assert.match(rules, /match \/parentLinks\/\{parentUid\} \{[\s\S]*allow create, update: if isAdmin\(\)[\s\S]*isValidParentLink\(request\.resource\.data, parentUid\);/);
      assert.match(rules, /match \/parentLinks\/\{parentUid\} \{[\s\S]*allow delete: if isAdmin\(\) && isValidId\(parentUid\);/);
    });

    check('memberProfiles/{uid}: thành viên chỉ ghi hồ sơ chính mình với role cố định là "member" (chống nâng quyền)', () => {
      assert.match(rules, /match \/memberProfiles\/\{uid\} \{[\s\S]*request\.resource\.data\.role == 'member'/);
      assert.match(rules, /match \/memberProfiles\/\{uid\} \{[\s\S]*request\.resource\.data\.email == request\.auth\.token\.email/);
    });

    check('documentSubmissions đã khóa tạo/sửa mới (xóa hàng chờ duyệt) và bổ sung RBAC trực tiếp cho newsItems/activityItems/galleryItems/documentItems/sectionContents + editorialLogs bất biến', () => {
      assert.match(rules, /match \/documentSubmissions\/\{submissionId\} \{[\s\S]*allow create, update: if false;/);
      assert.match(rules, /match \/newsItems\/\{itemId\}/);
      assert.match(rules, /match \/activityItems\/\{itemId\}/);
      assert.match(rules, /match \/galleryItems\/\{itemId\}/);
      assert.match(rules, /match \/documentItems\/\{itemId\}/);
      assert.match(rules, /match \/sectionContents\/\{sectionId\}/);
      assert.match(rules, /match \/roleInvitations\/\{inviteId\}/);
      assert.match(rules, /match \/editorialLogs\/\{logId\} \{[\s\S]*allow update, delete: if false;/);
    });

    check('Giữ nguyên default deny cho tất cả đường dẫn khác và hạn chế list userRoles cho SuperAdmin', () => {
      assert.match(rules, /allow list: if isSuperAdmin\(\);/);
      assert.match(rules, /match \/\{document=\*\*\} \{[\s\S]*allow read, write: if false;/);
    });
  } else if (fs.existsSync(testFixtureRulesPath)) {
    console.log(
      '  [Firestore Rules Audit] Chế độ: public-repo-test-fixture (kho công khai cố ý không chứa firestore.rules Production; ' +
        'kiểm tra trung thực tests/firestore.rules + biên giới bảo mật client. ' +
        'LƯU Ý GIỚI HẠN: tests/firestore.rules KHÔNG tương đương toàn bộ Firestore Rules Production — ' +
        'các quy tắc Production đầy đủ cho studentResults, parentLinks, memberProfiles, editorialLogs, hasVerifiedEmail được xác minh tại kho Private & Firebase Console).'
    );
    const testRules = fs.readFileSync(testFixtureRulesPath, 'utf8');

    check('[Fixture tests/firestore.rules] Bảo vệ siteData/publicContent (công khai chỉ get) và siteData/privateStudents (chỉ Admin, cấm list & delete)', () => {
      assert.match(testRules, /match \/siteData\/publicContent \{[\s\S]*allow get: if true;[\s\S]*allow list: if false;[\s\S]*allow delete: if false;/);
      assert.match(testRules, /match \/siteData\/privateStudents \{[\s\S]*allow get: if isAdmin\(\);[\s\S]*allow list: if false;[\s\S]*allow delete: if false;/);
    });

    check('[Fixture tests/firestore.rules] Bảo vệ quyền riêng tư admissions/{id} và feedback/{id} (khách không được đọc/list, tạo mới bắt buộc status=="pending")', () => {
      assert.match(testRules, /match \/admissions\/\{admissionId\} \{[\s\S]*allow get, list: if isViewer\(\);[\s\S]*request\.resource\.data\.status == 'pending'/);
      assert.match(testRules, /match \/feedback\/\{feedbackId\} \{[\s\S]*allow get, list: if isViewer\(\);[\s\S]*request\.resource\.data\.status == 'pending'/);
    });

    check('[Fixture tests/firestore.rules] Khóa chống tự nâng quyền userRoles/{userId} (chỉ SuperAdmin) và giữ nguyên default deny', () => {
      assert.match(testRules, /match \/userRoles\/\{userId\} \{[\s\S]*allow list: if isSuperAdmin\(\);[\s\S]*allow create, update: if isSuperAdmin\(\)/);
      assert.match(testRules, /match \/\{document=\*\*\} \{[\s\S]*allow read, write: if false;/);
    });

    check('[Biên giới mã nguồn kho Public] RBAC trực tiếp (newsItems/activityItems/galleryItems/documentItems/roleInvitations/editorialLogs) và kiểm soát truy cập client nguyên vẹn', () => {
      const rbacSrc = read('src/rbacStore.ts');
      assert.match(rbacSrc, /'newsItems'/);
      assert.match(rbacSrc, /'activityItems'/);
      assert.match(rbacSrc, /'galleryItems'/);
      assert.match(rbacSrc, /'documentItems'/);
      assert.match(rbacSrc, /'roleInvitations'/);
      assert.match(rbacSrc, /'editorialLogs'/);
      assert.match(rbacSrc, /'memberProfiles'/);
      assert.doesNotMatch(rbacSrc, /documentSubmissions/, 'Không còn hàng chờ duyệt documentSubmissions trong luồng RBAC');
    });
  } else {
    assert.fail(
      `Không tìm thấy cả firestore.rules ở thư mục gốc lẫn tests/firestore.rules tại ${root}. ` +
        'Không được bỏ qua âm thầm phần kiểm thử Firestore Security Rules.'
    );
  }

  // 5. Idempotent 19-Student Migration Simulation (Mocked Firestore REST)
  console.log('\n[5] Mô phỏng bảo toàn 19 học sinh & di chuyển lặp lại không trùng lặp sang studentResults');
  await checkAsync('Di chuyển 19 học sinh sang studentResults chạy 2 lần liên tiếp tạo đúng 19 bản ghi (0 trùng lặp) và không đụng privateStudents', async () => {
    // Thiết lập môi trường production giả lập
    globalThis.window = {
      location: { hostname: 'truongthleloipongdrang.github.io' },
      addEventListener: () => {},
    };
    globalThis.localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };

    const studentResultsStore = new Map();
    const privateStudentsDoc = {
      students: Array.from({ length: 19 }, (_, idx) => ({
        id: `st-${idx + 1}`,
        studentCode: `THLL-${String(101 + idx)}`,
        fullName: `Học sinh mẫu ${idx + 1}`,
        className: `${(idx % 5) + 1}A`,
        campus: idx < 12 ? 'Trường chính' : idx < 16 ? 'Phân hiệu 1' : 'Phân hiệu 2',
        academicYear: '2026 - 2027',
        academicEvaluation: 'Hoàn thành tốt',
        conductEvaluation: 'Tốt',
        teacherName: 'Cô Nguyễn Thị Hoa',
        awards: 'Cháu ngoan Bác Hồ',
      })),
    };
    let privateStudentsModified = false;

    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr.includes('accounts:signInWithPassword')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            idToken: 'header.' + Buffer.from(JSON.stringify({ role: 'admin' })).toString('base64') + '.sig',
            refreshToken: 'mock-refresh',
            expiresIn: '3600',
            localId: 'admin-uid-1',
            email: 'truongthleloipongdrang@gmail.com',
          }),
        };
      }
      if (urlStr.includes('/siteData/privateStudents')) {
        if (init.method && init.method !== 'GET') {
          privateStudentsModified = true;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            fields: { payload: { stringValue: JSON.stringify(privateStudentsDoc) } },
          }),
        };
      }
      if (urlStr.includes('/documents/studentResults/')) {
        const docId = decodeURIComponent(urlStr.split('/documents/studentResults/')[1].split('?')[0]);
        if (init.method === 'PATCH') {
          const parsedBody = JSON.parse(init.body);
          studentResultsStore.set(docId, {
            name: `projects/test-project-id/databases/(default)/documents/studentResults/${docId}`,
            fields: parsedBody.fields,
          });
          return { ok: true, status: 200, json: async () => studentResultsStore.get(docId) };
        }
      }
      if (urlStr.includes('/documents/studentResults?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ documents: Array.from(studentResultsStore.values()) }),
        };
      }
      return { ok: false, status: 404, json: async () => ({ error: { message: 'NOT_FOUND' } }) };
    };

    const onlineStore = loadTsModule('src/onlineStore.ts');
    await onlineStore.loginOnline('truongthleloipongdrang@gmail.com', 'mock-password');

    const loaded19 = await onlineStore.loadPrivateStudents();
    assert.equal(loaded19.length, 19, 'Phải đọc đủ 19 học sinh từ siteData/privateStudents');

    // Chạy di chuyển có kiểm soát lần 1 trực tiếp từ siteData/privateStudents
    const run1 = await onlineStore.migratePrivateStudentsToStudentResults();
    assert.equal(run1.totalInput, 19);
    assert.equal(run1.syncedCount, 19);
    assert.equal(run1.verifiedCount, 19);
    assert.equal(run1.verifiedMatchedCount, 19);
    assert.equal(run1.missingVerifiedIds.length, 0);
    assert.equal(run1.originalCountBefore, 19);
    assert.equal(run1.originalCountAfter, 19);
    assert.equal(run1.originalIntact, true);
    assert.equal(run1.failedItems.length, 0);
    assert.equal(studentResultsStore.size, 19);

    // Chạy di chuyển lần 2 (kiểm chứng idempotent — 0 bản ghi trùng lặp)
    const run2 = await onlineStore.migratePrivateStudentsToStudentResults();
    assert.equal(run2.syncedCount, 19);
    assert.equal(run2.verifiedCount, 19);
    assert.equal(run2.verifiedMatchedCount, 19);
    assert.equal(run2.originalIntact, true);
    assert.equal(studentResultsStore.size, 19, 'Chạy lại di chuyển tuyệt đối không tạo bản ghi trùng');
    assert.equal(privateStudentsModified, false, 'Không được sửa hay xóa dữ liệu gốc siteData/privateStudents');

    // Kiểm chứng App.tsx KHÔNG tự động ghi ngầm sang studentResults khi chưa chạy quy trình chuyển đổi
    const appSrcCheck = read('src/App.tsx');
    assert.doesNotMatch(appSrcCheck, /syncStudentsToStudentResults/, 'App.tsx không được tự động ghi ngầm sang studentResults');

    onlineStore.logoutOnline();
  });

  console.log(`\n=== HOÀN TẤT: ${passed}/${passed} BÀI KIỂM THỬ ĐẠT CHUẨN ===`);
}

runAll().catch((err) => {
  console.error('THẤT BẠI:', err);
  process.exit(1);
});
