const assert = require('assert');
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(entryRelPath) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, entryRelPath)],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', code);
  fn(require, mod, mod.exports);
  return mod.exports;
}

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

/**
 * Xác minh ranh giới bảo mật Firestore Rules tương thích cả 2 cấu trúc kho:
 * - Kho Private (AI Studio): có `firestore.rules` Production ở thư mục gốc -> kiểm tra đầy đủ Production rules.
 * - Kho Public (`truongthleloipongdrang/truongthleloipongdrang`): KHÔNG chứa `firestore.rules` Production
 *   (được giữ riêng tư tại kho Private & Firebase Console), chỉ có `tests/firestore.rules` phục vụ kiểm thử ->
 *   kiểm tra trung thực các quy tắc hiện có trong `tests/firestore.rules` + ranh giới client trong `src/`,
 *   KHÔNG giả định tương đương Production và ghi rõ giới hạn.
 * - Nếu THIẾU CẢ HAI tệp -> BẮT BUỘC FAIL, không bỏ qua âm thầm.
 */
function verifyFirestoreRulesBoundary(repoRoot) {
  const shareHelpersSrc = fs.readFileSync(path.join(repoRoot, 'src', 'shareHelpers.ts'), 'utf8');
  assert.strictEqual(
    /['"`](privateStudents|parentLinks|studentResults|admissions|feedback)['"`]/.test(shareHelpersSrc),
    false,
    'src/shareHelpers.ts tuyệt đối không được tham chiếu tới dữ liệu riêng tư'
  );

  const rootRulesPath = path.join(repoRoot, 'firestore.rules');
  const testFixtureRulesPath = path.join(repoRoot, 'tests', 'firestore.rules');

  if (fs.existsSync(rootRulesPath)) {
    const rulesSrc = fs.readFileSync(rootRulesPath, 'utf8');
    assert.match(
      rulesSrc,
      /match\s+\/siteData\/privateStudents\s*\{[\s\S]*?allow\s+get:\s*if\s+isAdmin\(\);[\s\S]*?allow\s+list:\s*if\s+false;/,
      'firestore.rules gốc giữ nguyên bảo vệ siteData/privateStudents (chỉ Admin, cấm list)'
    );
    assert.ok(
      rulesSrc.includes('match /parentLinks/{parentUid}') && rulesSrc.includes('match /studentResults/{studentId}'),
      'firestore.rules gốc giữ nguyên bảo vệ parentLinks và studentResults'
    );
    assert.match(
      rulesSrc,
      /match\s+\/\{document=\*\*\}\s*\{[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/,
      'firestore.rules gốc phải giữ nguyên default deny'
    );
    return { mode: 'production-root', rulesPath: rootRulesPath };
  }

  if (fs.existsSync(testFixtureRulesPath)) {
    const testRulesSrc = fs.readFileSync(testFixtureRulesPath, 'utf8');
    assert.match(
      testRulesSrc,
      /match\s+\/siteData\/privateStudents\s*\{[\s\S]*?allow\s+get:\s*if\s+isAdmin\(\);[\s\S]*?allow\s+list:\s*if\s+false;/,
      'tests/firestore.rules giữ nguyên bảo vệ siteData/privateStudents (chỉ Admin, cấm list)'
    );
    assert.match(
      testRulesSrc,
      /match\s+\/userRoles\/\{userId\}\s*\{[\s\S]*?allow\s+create,\s*update:\s*if\s+isSuperAdmin\(\)/,
      'tests/firestore.rules giữ nguyên khóa chống nâng quyền trên userRoles'
    );
    assert.match(
      testRulesSrc,
      /match\s+\/\{document=\*\*\}\s*\{[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/,
      'tests/firestore.rules phải giữ nguyên default deny'
    );

    // Xác minh bổ sung biên giới truy cập parentLinks & studentResults ở tầng mã nguồn client
    const fbAuthSrc = fs.readFileSync(path.join(repoRoot, 'src', 'firebaseAuthStore.ts'), 'utf8');
    assert.match(fbAuthSrc, /doc\(db,\s*'parentLinks',\s*parentUid\)/, 'Client chỉ đọc parentLinks theo đúng UID phụ huynh');
    assert.match(fbAuthSrc, /doc\(db,\s*'studentResults',\s*sid\)/, 'Client chỉ đọc từng hồ sơ studentResults được liên kết');
    assert.doesNotMatch(fbAuthSrc, /collection\(db,\s*'studentResults'\)/, 'Client không được list toàn bộ studentResults');

    return { mode: 'public-repo-test-fixture', rulesPath: testFixtureRulesPath };
  }

  assert.fail(
    `Không tìm thấy cả firestore.rules ở thư mục gốc lẫn tests/firestore.rules tại ${repoRoot}. ` +
      'Không được bỏ qua âm thầm bước kiểm tra bảo mật Firestore Rules.'
  );
}

const shareHelpers = loadTsModule('src/shareHelpers.ts');
const videoHelpers = loadTsModule('src/videoHelpers.ts');

const {
  SCHOOL_SHARE_SITE_NAME,
  buildArticleShareUrl,
  parseDeepLinkFromLocation,
  buildNewsSharePayload,
  buildActivitySharePayload,
  buildGalleryPhotoSharePayload,
  buildGalleryAlbumSharePayload,
  buildDocumentSharePayload,
  buildFacebookShareUrl,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  buildEmailShareUrl,
  triggerNativeWebShare,
  isPubliclyShareableStatus,
  sanitizeShareItemId,
} = shareHelpers;

const { buildVideoAttachmentFromUrl, serializeArticleContentPayload } = videoHelpers;

const PRODUCTION_BASE_URL =
  'https://truongthleloipongdrang.github.io/truongthleloipongdrang/';

let passed = 0;
let total = 0;

async function runTest(name, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log(`✅ [PASS ${total}] ${name}`);
  } catch (err) {
    console.error(`❌ [FAIL ${total}] ${name}`);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

function assertCleanShareText(text, label) {
  assert.strictEqual(
    text.includes('[[LL_MULTIMEDIA_V1'),
    false,
    `[${label}] Không được chứa mã [[LL_MULTIMEDIA_V1`
  );
  assert.strictEqual(
    /\{"v"\s*:\s*1\s*,\s*"(?:b|vid)"/.test(text),
    false,
    `[${label}] Không được chứa JSON thô`
  );
  assert.strictEqual(
    text.includes('\\n'),
    false,
    `[${label}] Không được chứa ký tự \\n thoát nghĩa thô`
  );
}

async function main() {
  console.log('=== KIỂM THỬ CHỨC NĂNG CHIA SẺ BÀI VIẾT & LIÊN KẾT SÂU (DEEP-LINKING) ===\n');

  // 1. Chia sẻ bài Tin tức lên Facebook
  await runTest('1. Chia sẻ bài Tin tức lên Facebook tạo đúng URL riêng và liên kết chia sẻ Facebook chính thức', () => {
    const sampleNews = {
      id: 'news-khai-giang-2026',
      title: 'Lễ Khai Giảng Năm Học Mới 2026 - 2027',
      category: 'tin-tuc',
      categoryLabel: 'Tin tức nổi bật',
      summary: 'Không khí hân hoan chào đón học sinh Trường Tiểu học Lê Lợi bước vào năm học mới.',
      content: 'Nội dung chi tiết Lễ Khai Giảng.',
      date: '05/09/2026',
      author: 'Ban Giám Hiệu',
      imageUrl: 'https://ik.imagekit.io/leloi/khai-giang.jpg',
      status: 'published',
    };

    const payload = buildNewsSharePayload(sampleNews, PRODUCTION_BASE_URL);
    assert.ok(payload, 'Bài tin tức công khai phải tạo được payload chia sẻ');
    assert.strictEqual(
      payload.url,
      `${PRODUCTION_BASE_URL}?loai=tin-tuc&id=news-khai-giang-2026`
    );
    assert.strictEqual(payload.slug, 'tin-tuc');
    assert.strictEqual(payload.type, 'news');

    const fbUrl = buildFacebookShareUrl(payload);
    assert.ok(
      fbUrl.startsWith('https://www.facebook.com/sharer/sharer.php?u='),
      'Phải dùng URL chính thức của Facebook Sharer'
    );
    assert.ok(
      fbUrl.includes(encodeURIComponent(payload.url)),
      'URL chia sẻ Facebook phải mang đúng liên kết riêng của bài viết'
    );
  });

  // 2. Chia sẻ bài Hoạt động trên tất cả các danh mục qua Zalo, Messenger, Telegram, WhatsApp, Email
  await runTest('2. Chia sẻ bài Hoạt động đầy đủ các danh mục (STEM, Văn nghệ, Thể thao, Đội TNTP, Ngoại khóa, Trải nghiệm, Chuyển đổi số) & không dùng endpoint lỗi thời', () => {
    const categories = [
      'hoc-tap',
      'van-nghe',
      'the-thao',
      'ngoai-khoa',
      'doi-thieu-nien',
      'trai-nghiem',
      'chuyen-doi-so',
    ];

    for (const cat of categories) {
      const act = {
        id: `act-${cat}-01`,
        title: `Hoạt động tiêu biểu nhóm ${cat}`,
        category: cat,
        categoryLabel: 'Hoạt động giáo dục',
        date: '20/11/2026',
        description: `Mô tả chi tiết hoạt động ${cat} của học sinh Trường Tiểu học Lê Lợi.`,
        imageUrl: 'https://ik.imagekit.io/leloi/activity.jpg',
        status: 'published',
      };
      const payload = buildActivitySharePayload(act, PRODUCTION_BASE_URL);
      assert.ok(payload, `Hoạt động thuộc danh mục ${cat} phải chia sẻ được`);
      assert.strictEqual(
        payload.url,
        `${PRODUCTION_BASE_URL}?loai=hoat-dong&id=act-${cat}-01`
      );

      const tgUrl = buildTelegramShareUrl(payload);
      const waUrl = buildWhatsAppShareUrl(payload);
      const mailUrl = buildEmailShareUrl(payload);

      assert.ok(tgUrl.startsWith('https://t.me/share/url?url='));
      assert.ok(waUrl.startsWith('https://api.whatsapp.com/send?text='));
      assert.ok(mailUrl.startsWith('mailto:?subject='));
      assert.ok(mailUrl.includes(encodeURIComponent(payload.url)));
    }

    const modalSrc = readSource('src/components/ShareArticleModal.tsx');
    assert.strictEqual(
      modalSrc.includes('sp.zalo.me') || modalSrc.includes('fb-messenger://'),
      false,
      'ShareArticleModal không được dùng endpoint Zalo/Messenger lỗi thời dễ lỗi'
    );
    assert.strictEqual(
      modalSrc.includes('window.open') || modalSrc.includes('window.alert'),
      false,
      'ShareArticleModal không được dùng window.open hoặc window.alert'
    );
    assert.ok(modalSrc.includes('Facebook') && modalSrc.includes('Zalo') && modalSrc.includes('Messenger'));
    assert.ok(modalSrc.includes('Telegram') && modalSrc.includes('WhatsApp') && modalSrc.includes('Email'));
    assert.ok(modalSrc.includes('Sao chép liên kết'));
    assert.ok(modalSrc.includes('Đã sao chép liên kết bài viết'));
  });

  // 3. Tạo & sao chép liên kết cho Thư viện ảnh (ảnh lẻ + album) và Kho tài liệu công khai
  await runTest('3. Tạo liên kết chuẩn cho Thư viện ảnh (ảnh/video lẻ, album ảnh) và Tài liệu công khai', () => {
    const photoPayload = buildGalleryPhotoSharePayload(
      {
        id: 'gal-photo-20-11',
        title: 'Khoảnh khắc tri ân thầy cô 20/11',
        caption: 'Học sinh tặng hoa chúc mừng ngày Nhà giáo Việt Nam.',
        category: 'su-kien',
        imageUrl: 'https://ik.imagekit.io/leloi/gal1.jpg',
        date: '20/11/2026',
        status: 'published',
      },
      PRODUCTION_BASE_URL
    );
    assert.ok(photoPayload);
    assert.strictEqual(
      photoPayload.url,
      `${PRODUCTION_BASE_URL}?loai=thu-vien-anh&id=gal-photo-20-11`
    );

    const albumPayload = buildGalleryAlbumSharePayload(
      {
        id: 'album-stem-2026',
        title: 'Album Ngày hội STEM cấp trường',
        category: 'hoc-tap',
        description: 'Tổng hợp 18 hình ảnh và video sản phẩm sáng tạo của học sinh.',
        date: '15/04/2026',
        coverImageUrl: 'https://ik.imagekit.io/leloi/stem-cover.jpg',
        photos: [],
        status: 'published',
      },
      PRODUCTION_BASE_URL
    );
    assert.ok(albumPayload);
    assert.strictEqual(
      albumPayload.url,
      `${PRODUCTION_BASE_URL}?loai=album-anh&id=album-stem-2026`
    );

    const docPayload = buildDocumentSharePayload(
      {
        id: 'doc-de-thi-toan-5',
        title: 'Đề ôn tập Toán lớp 5 học kỳ II',
        category: 'de-thi',
        categoryLabel: 'Đề thi & Đề kiểm tra',
        description: 'Bộ đề chuẩn chương trình GDPT 2018 có đáp án tham khảo.',
        fileUrl: 'https://drive.google.com/file/d/example',
        fileType: 'PDF',
        fileSize: '1.2 MB',
        uploadDate: '10/04/2026',
        uploaderName: 'Tổ Khối 5',
        downloads: 120,
        status: 'published',
      },
      PRODUCTION_BASE_URL
    );
    assert.ok(docPayload);
    assert.strictEqual(
      docPayload.url,
      `${PRODUCTION_BASE_URL}?loai=tai-lieu&id=doc-de-thi-toan-5`
    );
  });

  // 4. Mở liên kết trên trình duyệt mới (kể cả khi Facebook/Zalo gắn thêm fbclid, utm_source, zarsrc) và hash dự phòng
  await runTest('4. Phân giải chính xác deep-link trên trình duyệt mới (kèm fbclid/utm_source và tương thích ngược hash cũ)', () => {
    const fbLink = parseDeepLinkFromLocation({
      search: '?loai=tin-tuc&id=preview-multimedia-youtube-demo&fbclid=IwAR123456&utm_source=zalo',
      hash: '',
    });
    assert.deepStrictEqual(fbLink, {
      type: 'news',
      slug: 'tin-tuc',
      id: 'preview-multimedia-youtube-demo',
      section: 'news',
    });

    const actLink = parseDeepLinkFromLocation({
      search: '?loai=hoat-dong&id=act-van-nghe-01',
      hash: '',
    });
    assert.deepStrictEqual(actLink, {
      type: 'activity',
      slug: 'hoat-dong',
      id: 'act-van-nghe-01',
      section: 'activities',
    });

    const docLink = parseDeepLinkFromLocation({
      search: '?loai=tai-lieu&id=doc-de-thi-toan-5',
      hash: '',
    });
    assert.deepStrictEqual(docLink, {
      type: 'document',
      slug: 'tai-lieu',
      id: 'doc-de-thi-toan-5',
      section: 'documents',
    });

    // Tương thích ngược hash cũ (#tin-tuc?id=..., #thu-vien-anh?album=...)
    const legacyHashNews = parseDeepLinkFromLocation({
      search: '',
      hash: '#tin-tuc?id=news-legacy-01',
    });
    assert.deepStrictEqual(legacyHashNews, {
      type: 'news',
      slug: 'tin-tuc',
      id: 'news-legacy-01',
      section: 'news',
    });

    const legacyHashAlbum = parseDeepLinkFromLocation({
      search: '',
      hash: '#thu-vien-anh?album=album-stem-2026',
    });
    assert.deepStrictEqual(legacyHashAlbum, {
      type: 'gallery-album',
      slug: 'album-anh',
      id: 'album-stem-2026',
      section: 'gallery',
    });
  });

  // 5. Chia sẻ bằng Web Share API trên điện thoại (xử lý êm ái khi người dùng bấm Hủy / AbortError)
  await runTest('5. Web Share API trên điện thoại gọi navigator.share đúng chuẩn và xử lý êm ái khi người dùng hủy', async () => {
    const samplePayload = buildNewsSharePayload(
      {
        id: 'news-mobile-share',
        title: 'Thông báo lịch nghỉ lễ 30/4 - 1/5',
        category: 'thong-bao',
        categoryLabel: 'Thông báo',
        summary: 'Lịch nghỉ lễ chính thức của Trường Tiểu học Lê Lợi.',
        content: 'Chi tiết lịch nghỉ lễ.',
        date: '25/04/2026',
        author: 'Nhà trường',
        imageUrl: '',
        status: 'published',
      },
      PRODUCTION_BASE_URL
    );

    const originalNavigator = global.navigator;
    let capturedShareArgs = null;

    // 5a. Chia sẻ thành công
    Object.defineProperty(global, 'navigator', {
      value: {
        share: async (data) => {
          capturedShareArgs = data;
        },
      },
      configurable: true,
    });
    const okResult = await triggerNativeWebShare(samplePayload);
    assert.strictEqual(okResult, 'shared');
    assert.strictEqual(capturedShareArgs.url, samplePayload.url);
    assert.strictEqual(
      capturedShareArgs.title,
      `${samplePayload.title} – ${SCHOOL_SHARE_SITE_NAME}`
    );

    // 5b. Người dùng bấm Hủy trên hộp thoại hệ thống -> AbortError -> trả về 'cancelled', không báo lỗi
    Object.defineProperty(global, 'navigator', {
      value: {
        share: async () => {
          const err = new Error('User cancelled');
          err.name = 'AbortError';
          throw err;
        },
      },
      configurable: true,
    });
    const cancelResult = await triggerNativeWebShare(samplePayload);
    assert.strictEqual(cancelResult, 'cancelled');

    // Khôi phục navigator
    Object.defineProperty(global, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
  });

  // 6. Tải lại trang sau khi mở bài viết vẫn giữ đúng bài viết (round-trip URL sync)
  await runTest('6. Tải lại trang sau khi mở bài viết vẫn giữ đúng bài viết nhờ đồng bộ URL ?loai=...&id=...', () => {
    const roundTripCases = [
      ['news', 'preview-multimedia-youtube-demo'],
      ['activity', 'act-stem-2026'],
      ['gallery-photo', 'gal-01'],
      ['gallery-album', 'album-01'],
      ['document', 'doc-01'],
    ];

    for (const [type, id] of roundTripCases) {
      const shareUrl = buildArticleShareUrl(type, id, PRODUCTION_BASE_URL);
      const parsedUrl = new URL(shareUrl);
      const resolved = parseDeepLinkFromLocation({
        search: parsedUrl.search,
        hash: parsedUrl.hash,
      });
      assert.ok(resolved, `Round-trip cho ${type} phải phân giải thành công`);
      assert.strictEqual(resolved.type, type);
      assert.strictEqual(resolved.id, id);
    }

    const appSrc = readSource('src/App.tsx');
    assert.ok(appSrc.includes('syncArticleUrlAndSeo'), 'App.tsx phải có hàm đồng bộ URL và SEO');
    assert.ok(appSrc.includes('window.history.replaceState'), 'App.tsx phải cập nhật URL trình duyệt khi mở bài viết');
    assert.ok(appSrc.includes("window.addEventListener('popstate'"), 'App.tsx phải lắng nghe popstate');
    assert.ok(appSrc.includes('updateArticleSeo('), 'App.tsx phải gọi updateArticleSeo');
  });

  // 7. Bài viết đa phương tiện có video YouTube & mã LL_MULTIMEDIA_V1 không bao giờ làm rò mã kỹ thuật khi chia sẻ
  await runTest('7. Chia sẻ bài viết đa phương tiện (LL_MULTIMEDIA_V1 + video YouTube) luôn sạch tuyệt đối, không lộ mã kỹ thuật', () => {
    const yt = buildVideoAttachmentFromUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE', {
      id: 'vid-1',
      title: 'Video ngày hội đọc sách',
    });
    const serialized = serializeArticleContentPayload({
      blocks: [
        {
          id: 'b1',
          type: 'paragraph',
          text: 'Sáng ngày 21/4, học sinh toàn trường tham gia Ngày hội Đọc sách đầy sôi nổi.\\nCác em giới thiệu nhiều đầu sách hay.',
        },
        {
          id: 'b2',
          type: 'video',
          video: yt.video,
        },
      ],
    });

    assert.ok(serialized.includes('[[LL_MULTIMEDIA_V1:'), 'Dữ liệu đầu vào phải có marker thật để kiểm chứng');

    const multimediaNews = {
      id: 'news-multimedia-01',
      title: 'Ngày hội Đọc sách & Video hoạt động',
      category: 'hoat-dong',
      categoryLabel: 'Hoạt động',
      summary: serialized,
      content: serialized,
      date: '21/04/2026',
      author: 'Cô Nguyễn Thị Hoa',
      imageUrl: 'https://ik.imagekit.io/leloi/books.jpg',
      status: 'published',
    };

    const payload = buildNewsSharePayload(multimediaNews, PRODUCTION_BASE_URL);
    assert.ok(payload);
    assertCleanShareText(payload.title, 'News Share Title');
    assertCleanShareText(payload.description, 'News Share Description');
    assert.ok(payload.description.includes('Ngày hội Đọc sách'));

    assertCleanShareText(decodeURIComponent(buildTelegramShareUrl(payload)), 'Telegram URL');
    assertCleanShareText(decodeURIComponent(buildWhatsAppShareUrl(payload)), 'WhatsApp URL');
    assertCleanShareText(decodeURIComponent(buildEmailShareUrl(payload)), 'Email URL');
  });

  // 8. Bảo mật dữ liệu công khai vs bản nháp & dữ liệu riêng tư (19 học sinh, phụ huynh, quản trị)
  await runTest('8. Từ chối chia sẻ bản nháp (draft) và chặn tuyệt đối mọi deep-link hướng tới dữ liệu riêng tư/học sinh/quản trị', () => {
    assert.strictEqual(isPubliclyShareableStatus('draft'), false);
    assert.strictEqual(isPubliclyShareableStatus('published'), true);
    assert.strictEqual(isPubliclyShareableStatus(undefined), true);

    assert.strictEqual(
      buildNewsSharePayload({
        id: 'draft-news-1',
        title: 'Bản nháp nội bộ',
        category: 'tin-tuc',
        categoryLabel: 'Tin tức',
        summary: 'Chưa công khai',
        content: 'Nội dung nháp',
        date: '01/12/2026',
        author: 'GV',
        imageUrl: '',
        status: 'draft',
      }),
      null,
      'Bài viết ở trạng thái draft tuyệt đối không được tạo payload chia sẻ'
    );

    assert.strictEqual(
      buildDocumentSharePayload({
        id: 'draft-doc-1',
        title: 'Tài liệu nháp',
        category: 'van-ban',
        categoryLabel: 'Văn bản',
        description: 'Nội bộ',
        fileUrl: '',
        fileType: 'PDF',
        fileSize: '1MB',
        uploadDate: '01/12/2026',
        uploaderName: 'Admin',
        downloads: 0,
        status: 'draft',
      }),
      null
    );

    // Chặn các loại slug riêng tư / độc hại
    const forbiddenUrls = [
      '?loai=tra-cuu&id=HS001',
      '?loai=hoc-sinh&id=HS001',
      '?loai=student-lookup&id=1',
      '?loai=privateStudents&id=1',
      '?loai=parentLinks&id=uid123',
      '?loai=admin&id=school',
      '?loai=admissions&id=reg-1',
      '?loai=feedback&id=fb-1',
      '?loai=tin-tuc&id=<script>alert(1)</script>',
      '?loai=tin-tuc&id=../../etc/passwd',
    ];

    for (const search of forbiddenUrls) {
      assert.strictEqual(
        parseDeepLinkFromLocation({ search, hash: '' }),
        null,
        `Phải từ chối liên kết riêng tư hoặc không hợp lệ: ${search}`
      );
    }

    assert.strictEqual(sanitizeShareItemId('valid-id_2026.01'), 'valid-id_2026.01');
    assert.strictEqual(sanitizeShareItemId('bad<script>'), '');

    // Kiểm tra StudentLookupSection KHÔNG có nút chia sẻ công khai
    const studentLookupSrc = readSource('src/components/StudentLookupSection.tsx');
    assert.strictEqual(
      studentLookupSrc.includes('ShareArticleModal') || studentLookupSrc.includes('onShareArticle'),
      false,
      'StudentLookupSection tuyệt đối không được chứa nút chia sẻ công khai'
    );
  });

  // 9. Khách vãng lai (chưa đăng nhập) vẫn xem và chia sẻ được đầy đủ 6 phạm vi công khai
  await runTest('9. Tất cả 6 phạm vi công khai đều có nút chia sẻ hoạt động cho khách vãng lai không cần đăng nhập', () => {
    const scopeFiles = [
      { file: 'src/components/HomeSection.tsx', marker: 'onShareArticle' },
      { file: 'src/components/NewsSection.tsx', marker: 'onShareArticle' },
      { file: 'src/components/ActivitiesSection.tsx', marker: 'onShareArticle' },
      { file: 'src/components/GallerySection.tsx', marker: 'onShareArticle' },
      { file: 'src/components/DocumentsSection.tsx', marker: 'onShareArticle' },
    ];

    for (const { file, marker } of scopeFiles) {
      const src = readSource(file);
      assert.ok(src.includes(marker), `${file} phải hỗ trợ prop ${marker}`);
      assert.ok(src.includes('Chia sẻ'), `${file} phải có nhãn nút "Chia sẻ" rõ ràng`);
    }

    // DocumentsSection mở xem chi tiết tài liệu công khai được khi mở từ link chia sẻ mà không khóa màn hình đăng nhập
    const docsSrc = readSource('src/components/DocumentsSection.tsx');
    assert.ok(docsSrc.includes('selectedDoc'), 'DocumentsSection phải có modal xem chi tiết tài liệu công khai');
    assert.ok(docsSrc.includes('openDocumentDetail'), 'DocumentsSection phải mở đúng tài liệu từ deep-link');
  });

  // 10. Không ảnh hưởng chức năng hiện có (phân quyền RBAC, sửa bài, biên giới Firestore Rules, thông báo Tuyển sinh & Ý kiến)
  await runTest('10. Kiểm tra không hồi quy: RBAC, chỉnh sửa bài giáo viên, thông báo Tuyển sinh/Ý kiến và biên giới bảo mật Firestore Rules', () => {
    const appSrc = readSource('src/App.tsx');
    assert.ok(appSrc.includes('pendingEditorialEditTarget'), 'Giữ nguyên luồng Quản trị viên sửa bài giáo viên');
    assert.ok(appSrc.includes('TeacherContentModal'), 'Giữ nguyên phân hệ đăng bài giáo viên');
    assert.ok(appSrc.includes('AdmissionsSummaryModal'), 'Giữ nguyên thông báo Tuyển sinh');
    assert.ok(appSrc.includes('pendingFeedbackCount'), 'Giữ nguyên thông báo Ý kiến');

    const rulesAudit = verifyFirestoreRulesBoundary(ROOT);
    if (rulesAudit.mode === 'production-root') {
      console.log('   [Firestore Rules Audit] Chế độ: production-root (đã kiểm tra trực tiếp firestore.rules tại thư mục gốc).');
    } else {
      console.log(
        '   [Firestore Rules Audit] Chế độ: public-repo-test-fixture (kho công khai không chứa firestore.rules Production; ' +
          'đã kiểm tra tests/firestore.rules và biên giới client parentLinks/studentResults. ' +
          'Lưu ý: tests/firestore.rules KHÔNG thay thế Firestore Rules Production — rules Production được xác minh tại kho Private / Firebase Console).'
      );
    }

    assert.ok(
      SCHOOL_SHARE_SITE_NAME.includes('Trường Tiểu học Lê Lợi'),
      'Giữ nguyên tên thương hiệu Trường Tiểu học Lê Lợi'
    );
  });

  console.log(`\n=== KẾT QUẢ: ${passed}/${total} kịch bản kiểm thử chia sẻ & liên kết sâu ĐẠT ===`);
  if (passed !== total) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
