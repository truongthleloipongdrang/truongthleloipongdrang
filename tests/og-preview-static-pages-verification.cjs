const assert = require('assert');
const fs = require('fs');
const os = require('os');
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

const ogBuilder = loadTsModule('src/ogShareBuilder.ts');
const shareHelpers = loadTsModule('src/shareHelpers.ts');
const shareImageHelpers = loadTsModule('src/shareImageHelpers.ts');
const videoHelpers = loadTsModule('src/videoHelpers.ts');

const {
  generateStaticSharePagesToDist,
  SCHOOL_GITHUB_PAGES_BASE_URL,
} = ogBuilder;

const {
  buildArticleShareUrl,
  parseDeepLinkFromLocation,
  setShareManifestEntriesForTesting,
  buildNewsSharePayload,
} = shareHelpers;

const {
  DEFAULT_SCHOOL_OG_IMAGE,
  isValidPublicShareImageUrl,
  optimizeImageUrlForSocialPreview,
  resolveArticleSocialImage,
} = shareImageHelpers;

const { buildVideoAttachmentFromUrl, serializeArticleContentPayload } = videoHelpers;

function decodeHtmlEntities(raw) {
  if (typeof raw !== 'string') return raw;
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractMeta(html, attrName, attrValue) {
  const pattern = new RegExp(
    `<meta\\s+[^>]*${attrName}=["']${attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const m = html.match(pattern);
  return m ? m[1] : null;
}

function extractMetaDecoded(html, attrName, attrValue) {
  const raw = extractMeta(html, attrName, attrValue);
  return raw === null ? null : decodeHtmlEntities(raw);
}

function normalizeBaseUrlWithSlash(baseUrl) {
  const raw = String(baseUrl || SCHOOL_GITHUB_PAGES_BASE_URL).trim();
  const stripped = raw.split('?')[0].split('#')[0].replace(/\/index\.html$/i, '');
  return stripped.endsWith('/') ? stripped : `${stripped}/`;
}

/**
 * Xác minh ranh giới bảo mật Firestore Rules tương thích cả 2 cấu trúc kho:
 * - Kho Private (AI Studio): có `firestore.rules` Production ở thư mục gốc -> kiểm tra đầy đủ Production rules.
 * - Kho Public (`truongthleloipongdrang/truongthleloipongdrang`): KHÔNG chứa `firestore.rules` Production
 *   (cố ý giữ riêng tư ngoài kho công khai), chỉ có mẫu kiểm thử `tests/firestore.rules` -> kiểm tra trung thực
 *   mẫu kiểm thử hiện có + kiểm tra biên giới truy vấn công khai của `src/ogShareBuilder.ts`, và ghi rõ giới hạn.
 * - Nếu THIẾU CẢ HAI tệp -> BẮT BUỘC FAIL, tuyệt đối không bỏ qua âm thầm.
 */
function verifyFirestoreRulesBoundary(repoRoot) {
  const ogBuilderPath = path.join(repoRoot, 'src', 'ogShareBuilder.ts');
  assert.ok(fs.existsSync(ogBuilderPath), `Thiếu tệp nguồn ${ogBuilderPath} để kiểm tra biên giới truy vấn công khai`);
  const ogBuilderSrc = fs.readFileSync(ogBuilderPath, 'utf8');
  assert.ok(
    ogBuilderSrc.includes('/siteData/publicContent'),
    'src/ogShareBuilder.ts phải chỉ định rõ nguồn công khai /siteData/publicContent'
  );
  assert.strictEqual(
    ogBuilderSrc.includes('/siteData/privateStudents'),
    false,
    'src/ogShareBuilder.ts tuyệt đối không được truy vấn /siteData/privateStudents'
  );
  assert.strictEqual(
    /['"`](privateStudents|studentResults|parentLinks|admissions|feedback|memberProfiles|userRoles)['"`]/.test(
      ogBuilderSrc
    ),
    false,
    'src/ogShareBuilder.ts tuyệt đối không được gọi tới các collection/tài liệu riêng tư'
  );

  const rootRulesPath = path.join(repoRoot, 'firestore.rules');
  const testFixtureRulesPath = path.join(repoRoot, 'tests', 'firestore.rules');

  if (fs.existsSync(rootRulesPath)) {
    const rules = fs.readFileSync(rootRulesPath, 'utf8');
    assert.match(
      rules,
      /match\s+\/siteData\/privateStudents\s*\{[\s\S]*?allow\s+get:\s*if\s+isAdmin\(\);[\s\S]*?allow\s+list:\s*if\s+false;/,
      'firestore.rules gốc phải khóa siteData/privateStudents chỉ cho Admin (cấm list)'
    );
    assert.ok(
      rules.includes('match /studentResults/{studentId}') && rules.includes('match /parentLinks/{parentUid}'),
      'firestore.rules gốc phải giữ nguyên quy tắc bảo vệ studentResults và parentLinks'
    );
    assert.match(
      rules,
      /match\s+\/\{document=\*\*\}\s*\{[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/,
      'firestore.rules gốc phải giữ nguyên default deny ở cuối tệp'
    );
    return {
      mode: 'production-root',
      rulesPath: rootRulesPath,
    };
  }

  if (fs.existsSync(testFixtureRulesPath)) {
    const testRules = fs.readFileSync(testFixtureRulesPath, 'utf8');
    assert.match(
      testRules,
      /match\s+\/siteData\/privateStudents\s*\{[\s\S]*?allow\s+get:\s*if\s+isAdmin\(\);[\s\S]*?allow\s+list:\s*if\s+false;/,
      'tests/firestore.rules phải giữ nguyên bảo vệ siteData/privateStudents (chỉ Admin, cấm list)'
    );
    assert.match(
      testRules,
      /match\s+\/userRoles\/\{userId\}\s*\{[\s\S]*?allow\s+create,\s*update:\s*if\s+isSuperAdmin\(\)/,
      'tests/firestore.rules phải giữ nguyên chống tự nâng quyền trên userRoles'
    );
    assert.match(
      testRules,
      /match\s+\/\{document=\*\*\}\s*\{[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/,
      'tests/firestore.rules phải giữ nguyên default deny cho mọi đường dẫn còn lại'
    );
    return {
      mode: 'public-repo-test-fixture',
      rulesPath: testFixtureRulesPath,
    };
  }

  assert.fail(
    `Không tìm thấy cả firestore.rules ở thư mục gốc lẫn tests/firestore.rules tại ${repoRoot}. ` +
      'Không được bỏ qua âm thầm bước kiểm tra biên giới bảo mật Firestore Rules.'
  );
}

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

async function main() {
  console.log('=== KIỂM THỬ ẢNH XEM TRƯỚC OPEN GRAPH RIÊNG CHO ZALO & FACEBOOK ===\n');

  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'leloi-og-test-'));

  try {
    // Chuẩn bị 3 bài viết khác nhau với 3 nguồn ảnh đại diện khác nhau + 1 tài liệu công khai + 1 bản nháp + 1 học sinh riêng tư
    const ytDemo = buildVideoAttachmentFromUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE', {
      id: 'vid-stem-1',
      title: 'Video thực hành STEM lớp 4',
    });

    const article1Book = {
      id: 'news-gioi-thieu-sach-thang-10',
      title: 'Giới thiệu sách tháng 10: Truyện cổ tích "Lọ nước thần"',
      category: 'tin-tuc',
      categoryLabel: 'Thư viện & Đọc sách',
      summary:
        'Thư viện Trường Tiểu học Lê Lợi trân trọng giới thiệu cuốn truyện tranh giàu tính nhân văn "Lọ nước thần" dành cho học sinh toàn trường trong tháng 10.',
      content: 'Nội dung giới thiệu cuốn sách Lọ nước thần.',
      date: '15/10/2026',
      author: 'Cô Nguyễn Thị Lan - Thư viện',
      imageUrl: 'https://ik.imagekit.io/leloischool/sach-thang-10/lo-nuoc-than.webp?updatedAt=1760512000',
      status: 'published',
    };

    const article2BodyImageOnly = {
      id: 'act-van-nghe-20-11-2026',
      title: 'Hội diễn Văn nghệ Chào mừng Ngày Nhà giáo Việt Nam 20/11',
      category: 'van-nghe',
      categoryLabel: 'Văn nghệ',
      date: '20/11/2026',
      description: 'Các tiết mục múa hát tri ân thầy cô đầy cảm xúc của học sinh 5 khối lớp.',
      content: serializeArticleContentPayload({
        blocks: [
          {
            id: 'b1',
            type: 'paragraph',
            text: 'Sân trường rộn ràng sắc hoa và lời ca tiếng hát kính tặng quý thầy cô nhân ngày 20/11.',
          },
          {
            id: 'b2',
            type: 'image',
            imageUrl: 'https://ik.imagekit.io/leloischool/su-kien/van-nghe-20-11.png',
            caption: 'Tiết mục tốp ca lớp 5A',
          },
        ],
      }),
      imageUrl: '', // Không chọn ảnh đại diện -> phải lấy ảnh đầu tiên trong thân bài!
      status: 'published',
    };

    const article3VideoThumbOnly = {
      id: 'act-stem-video-2026',
      title: 'Ngày hội STEM Sáng tạo & Video thực hành mô hình lọc nước',
      category: 'day-hoc',
      categoryLabel: 'Dạy học & STEM',
      date: '25/11/2026',
      description: 'Học sinh khối 4-5 tự tay chế tạo mô hình lọc nước sạch từ vật liệu tái chế.',
      content: serializeArticleContentPayload({
        blocks: [
          {
            id: 'b1',
            type: 'paragraph',
            text: 'Mời quý phụ huynh xem video ghi lại quy trình chế tạo mô hình STEM của các em học sinh.',
          },
          {
            id: 'b2',
            type: 'video',
            video: ytDemo.video,
          },
        ],
      }),
      imageUrl: DEFAULT_SCHOOL_OG_IMAGE, // Cố tình gắn ảnh phòng học mặc định -> ưu tiên bỏ qua để lấy thumbnail YouTube thật!
      status: 'published',
    };

    const publicDocNoImage = {
      id: 'doc-lich-thi-hk1-2026',
      title: 'Thông báo Lịch kiểm tra định kỳ Học kỳ I năm học 2026 - 2027',
      category: 'thong-bao',
      categoryLabel: 'Văn bản & Lịch thi',
      description: 'Lịch kiểm tra các môn Toán, Tiếng Việt, Tiếng Anh, Tin học cho các khối lớp 1 đến 5.',
      fileType: 'PDF',
      fileSize: '850 KB',
      uploadDate: '01/12/2026',
      uploaderName: 'Ban Chuyên Môn',
      downloads: 42,
      downloadUrl: 'https://drive.google.com/file/d/example-public-doc/view',
      status: 'published',
    };

    const draftSecretNews = {
      id: 'news-draft-chua-cong-bo',
      title: 'Bản nháp nội bộ chưa công khai',
      category: 'tin-tuc',
      categoryLabel: 'Nháp',
      summary: 'Không được xuất bản ra trang chia sẻ tĩnh.',
      content: 'Nội dung nội bộ.',
      date: '01/12/2026',
      author: 'Admin',
      imageUrl: 'https://ik.imagekit.io/leloischool/draft.jpg',
      status: 'draft',
    };

    const result = await generateStaticSharePagesToDist({
      distDir: tmpDist,
      baseUrl: SCHOOL_GITHUB_PAGES_BASE_URL,
      basePath: '/truongthleloipongdrang/',
      skipRemoteFirestore: true,
      explicitSources: {
        baseContent: {
          news: [article1Book, draftSecretNews],
          activities: [article2BodyImageOnly, article3VideoThumbOnly],
          gallery: [],
          galleryAlbums: [],
          documents: [publicDocNoImage],
          students: [
            {
              id: 'HS-PRIVATE-001',
              studentCode: 'HS001',
              fullName: 'Nguyễn Văn Bảo Mật',
              className: '5A',
              campus: 'Trường chính',
              academicYear: '2026 - 2027',
              mathScore: 10,
              vietnameseScore: 10,
              englishScore: 10,
              conduct: 'Tốt',
              teacherComment: 'Dữ liệu học sinh tuyệt mật',
            },
          ],
        },
      },
    });

    // TEST 1: Kiểm tra quy tắc 4 mức ưu tiên chọn ảnh & ImageKit 1.91:1 JPG
    await runTest('1. Quy tắc 4 mức ưu tiên chọn ảnh (Cover -> Ảnh thân bài -> Thumbnail Video -> Ảnh mặc định trường) & chuẩn hóa ImageKit 1.91:1 JPG', () => {
      const r1 = result.records.find((r) => r.id === article1Book.id);
      const r2 = result.records.find((r) => r.id === article2BodyImageOnly.id);
      const r3 = result.records.find((r) => r.id === article3VideoThumbOnly.id);
      const r4 = result.records.find((r) => r.id === publicDocNoImage.id);

      assert.ok(r1 && r2 && r3 && r4, 'Phải sinh đủ 4 bản ghi công khai');
      assert.strictEqual(r1.imageSource, 'cover');
      assert.ok(r1.imageUrl.includes('ik.imagekit.io/leloischool/sach-thang-10/lo-nuoc-than.webp'));
      assert.ok(r1.imageUrl.includes('updatedAt=1760512000'), 'Phải giữ nguyên tham số updatedAt của ImageKit');
      assert.ok(
        r1.imageUrl.includes('tr=w-1200%2Ch-630%2Ccm-pad_resize%2Cbg-F0FDF4%2Cf-jpg%2Cq-85'),
        'Phải tối ưu ảnh ImageKit sang khung 1200x630 cm-pad_resize JPG không méo ảnh'
      );

      assert.strictEqual(r2.imageSource, 'body', 'Bài không có cover phải lấy ảnh đầu tiên trong thân bài');
      assert.ok(r2.imageUrl.includes('van-nghe-20-11.png'));

      assert.strictEqual(r3.imageSource, 'video-thumbnail', 'Bài chỉ có video phải lấy ảnh thumbnail YouTube thật');
      assert.strictEqual(r3.imageUrl, 'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg');

      assert.strictEqual(r4.imageSource, 'school-default', 'Chỉ dùng ảnh mặc định khi bài hoàn toàn không có ảnh');
      assert.strictEqual(r4.imageUrl, DEFAULT_SCHOOL_OG_IMAGE);
    });

    // TEST 2: Chặn URL ảnh không an toàn hoặc liên kết tạm thời sắp hết hạn
    await runTest('2. Xác thực ảnh công khai: chấp nhận ImageKit/YouTube HTTPS, chặn http://, localhost, link ký tạm thời hết hạn', () => {
      assert.strictEqual(
        isValidPublicShareImageUrl('https://ik.imagekit.io/leloischool/sach.jpg'),
        true
      );
      assert.strictEqual(
        isValidPublicShareImageUrl('http://ik.imagekit.io/leloischool/sach.jpg'),
        false,
        'Phải chặn HTTP không bảo mật'
      );
      assert.strictEqual(
        isValidPublicShareImageUrl('https://scontent.fsgn5-1.fna.fbcdn.net/v/t39.jpg?oe=65001234&oh=abc'),
        false,
        'Phải chặn link Facebook CDN tạm thời sắp hết hạn'
      );
      assert.strictEqual(
        isValidPublicShareImageUrl('https://bucket.s3.amazonaws.com/a.jpg?X-Amz-Signature=123&X-Amz-Expires=300'),
        false,
        'Phải chặn link S3 signed URL tạm thời'
      );
      assert.strictEqual(
        isValidPublicShareImageUrl('https://localhost:3000/img.jpg'),
        false,
        'Phải chặn localhost'
      );
      assert.strictEqual(
        isValidPublicShareImageUrl(DEFAULT_SCHOOL_OG_IMAGE),
        false,
        'Không coi ảnh phòng học mặc định là ảnh đại diện riêng của bài'
      );

      const opt = optimizeImageUrlForSocialPreview('https://ik.imagekit.io/demo/tr:w-800/existing.jpg');
      assert.strictEqual(
        opt.url,
        'https://ik.imagekit.io/demo/tr:w-800/existing.jpg',
        'Giữ nguyên transform ImageKit đã được tác giả cài đặt sẵn'
      );
    });

    // TEST 3: Kiểm tra HTML tĩnh thực tế cho cả 2 tình huống:
    // (3A) 3 bài có 3 nguồn ảnh khác nhau -> bắt buộc sinh 3 og:image khác nhau hoàn toàn.
    // (3B) Các bài dùng chung 1 ảnh minh họa hoặc cùng ảnh mặc định nhà trường -> cho phép trùng og:image
    //      theo đúng dữ liệu nguồn nhưng vẫn bắt buộc og:title, og:description, og:url riêng biệt.
    await runTest('3. Kiểm tra HTML tĩnh cho bài viết khác ảnh (3 og:image độc lập) và bài dùng chung ảnh / ảnh mặc định trường', async () => {
      const html1 = fs.readFileSync(
        path.join(tmpDist, 'share/tin-tuc', article1Book.id, 'index.html'),
        'utf8'
      );
      const html2 = fs.readFileSync(
        path.join(tmpDist, 'share/hoat-dong', article2BodyImageOnly.id, 'index.html'),
        'utf8'
      );
      const html3 = fs.readFileSync(
        path.join(tmpDist, 'share/hoat-dong', article3VideoThumbOnly.id, 'index.html'),
        'utf8'
      );

      const metas = [
        { label: 'Bài 1 (Giới thiệu sách tháng 10)', html: html1, expectedTitle: article1Book.title, expectedSlug: 'tin-tuc', id: article1Book.id },
        { label: 'Bài 2 (Văn nghệ 20/11 - ảnh thân bài)', html: html2, expectedTitle: article2BodyImageOnly.title, expectedSlug: 'hoat-dong', id: article2BodyImageOnly.id },
        { label: 'Bài 3 (STEM - thumbnail YouTube)', html: html3, expectedTitle: article3VideoThumbOnly.title, expectedSlug: 'hoat-dong', id: article3VideoThumbOnly.id },
      ].map((item) => ({
        ...item,
        ogTitle: extractMetaDecoded(item.html, 'property', 'og:title'),
        ogDescription: extractMetaDecoded(item.html, 'property', 'og:description'),
        ogImage: extractMetaDecoded(item.html, 'property', 'og:image'),
        ogUrl: extractMetaDecoded(item.html, 'property', 'og:url'),
        ogType: extractMetaDecoded(item.html, 'property', 'og:type'),
        twImage: extractMetaDecoded(item.html, 'name', 'twitter:image'),
      }));

      // (3A) Cả 3 ảnh, 3 tiêu đề, 3 URL phải khác nhau 100% và khớp đúng nguồn dữ liệu từng bài!
      const uniqueImages = new Set(metas.map((m) => m.ogImage));
      const uniqueTitles = new Set(metas.map((m) => m.ogTitle));
      const uniqueUrls = new Set(metas.map((m) => m.ogUrl));

      assert.strictEqual(uniqueImages.size, 3, '3 bài giả lập có 3 ảnh nguồn khác nhau PHẢI sinh ra 3 og:image khác nhau');
      assert.strictEqual(uniqueTitles.size, 3, '3 bài phải có 3 og:title hoàn toàn khác nhau');
      assert.strictEqual(uniqueUrls.size, 3, '3 bài phải có 3 og:url hoàn toàn khác nhau');

      for (const m of metas) {
        assert.strictEqual(m.ogTitle, m.expectedTitle, `[${m.label}] og:title phải khớp đúng tiêu đề nguồn`);
        assert.ok(m.ogTitle && !m.ogTitle.startsWith('Trường Tiểu học Lê Lợi – Pơng Drang'));
        assert.strictEqual(
          m.ogImage.includes('photo-1580582932707-520aed937b7b'),
          false,
          `[${m.label}] KHÔNG được hiện ảnh phòng học Unsplash cũ`
        );
        assert.strictEqual(m.ogImage, m.twImage, `[${m.label}] twitter:image phải khớp og:image`);
        assert.strictEqual(
          m.ogUrl,
          `${SCHOOL_GITHUB_PAGES_BASE_URL}share/${m.expectedSlug}/${m.id}/`,
          `[${m.label}] og:url phải trỏ về chính trang chia sẻ tĩnh để Facebook không quay lại index.html gốc`
        );
        assert.strictEqual(
          /http-equiv=["']refresh["']/i.test(m.html),
          false,
          `[${m.label}] KHÔNG được dùng meta refresh để tránh Zalo Bot chuyển hướng về trang chủ`
        );
        assert.strictEqual(
          m.ogDescription.includes('LL_MULTIMEDIA_V1'),
          false,
          `[${m.label}] og:description không được lộ mã LL_MULTIMEDIA_V1`
        );
        assert.ok(
          m.html.includes(`window.location.replace(target)`),
          `[${m.label}] Phải tự chuyển hướng người dùng thật tới đúng bài viết`
        );
        assert.ok(
          m.html.includes(`../../../?loai=${m.expectedSlug}&id=${m.id}`),
          `[${m.label}] Đường dẫn đích phải mở đúng bài viết trên ứng dụng React`
        );
      }

      // (3B) Kiểm thử bài viết dùng chung ảnh minh họa & bài viết cùng dùng ảnh mặc định của nhà trường
      const sharedCoverUrl = 'https://ik.imagekit.io/leloischool/su-kien/hoi-thi-chung-2026.jpg';
      const sharedArticleA = {
        id: 'news-dung-chung-anh-1',
        title: 'Thông báo Lịch thi Olympic Tiếng Anh khối 4 năm học 2026 - 2027',
        category: 'tin-tuc',
        categoryLabel: 'Thông báo',
        summary: 'Lịch thi chi tiết và danh sách phòng thi môn Tiếng Anh cho học sinh khối 4.',
        content: 'Nội dung lịch thi khối 4.',
        date: '05/12/2026',
        author: 'Ban Chuyên môn',
        imageUrl: sharedCoverUrl,
        status: 'published',
      };
      const sharedArticleB = {
        id: 'news-dung-chung-anh-2',
        title: 'Thông báo Lịch thi Olympic Tiếng Anh khối 5 năm học 2026 - 2027',
        category: 'tin-tuc',
        categoryLabel: 'Thông báo',
        summary: 'Lịch thi chi tiết và danh sách phòng thi môn Tiếng Anh cho học sinh khối 5.',
        content: 'Nội dung lịch thi khối 5.',
        date: '05/12/2026',
        author: 'Ban Chuyên môn',
        imageUrl: sharedCoverUrl,
        status: 'published',
      };
      const defaultImageDocA = {
        id: 'doc-thong-bao-khong-anh-1',
        title: 'Kế hoạch nghỉ Tết Dương lịch năm 2027',
        category: 'thong-bao',
        categoryLabel: 'Văn bản',
        description: 'Thông báo thời gian nghỉ lễ và lịch học bù của toàn trường.',
        fileType: 'PDF',
        fileSize: '320 KB',
        uploadDate: '10/12/2026',
        uploaderName: 'Văn thư',
        downloads: 5,
        downloadUrl: 'https://drive.google.com/file/d/example-doc-a/view',
        status: 'published',
      };
      const defaultImageDocB = {
        id: 'doc-thong-bao-khong-anh-2',
        title: 'Nội quy bán trú và quy định đón trả học sinh học kỳ II',
        category: 'thong-bao',
        categoryLabel: 'Văn bản',
        description: 'Hướng dẫn phụ huynh thời gian đưa đón và phối hợp quản lý học sinh.',
        fileType: 'PDF',
        fileSize: '410 KB',
        uploadDate: '11/12/2026',
        uploaderName: 'Ban Giám hiệu',
        downloads: 9,
        downloadUrl: 'https://drive.google.com/file/d/example-doc-b/view',
        status: 'published',
      };

      const tmpDistShared = fs.mkdtempSync(path.join(os.tmpdir(), 'leloi-og-shared-img-'));
      try {
        const sharedRes = await generateStaticSharePagesToDist({
          distDir: tmpDistShared,
          baseUrl: SCHOOL_GITHUB_PAGES_BASE_URL,
          skipRemoteFirestore: true,
          explicitSources: {
            baseContent: {
              news: [article1Book, sharedArticleA, sharedArticleB],
              documents: [defaultImageDocA, defaultImageDocB],
            },
          },
        });

        const readMetaFor = (slug, id) => {
          const raw = fs.readFileSync(path.join(tmpDistShared, 'share', slug, id, 'index.html'), 'utf8');
          return {
            ogTitle: extractMetaDecoded(raw, 'property', 'og:title'),
            ogDescription: extractMetaDecoded(raw, 'property', 'og:description'),
            ogImage: extractMetaDecoded(raw, 'property', 'og:image'),
            ogUrl: extractMetaDecoded(raw, 'property', 'og:url'),
          };
        };

        const mSharedA = readMetaFor('tin-tuc', sharedArticleA.id);
        const mSharedB = readMetaFor('tin-tuc', sharedArticleB.id);
        const mDefaultA = readMetaFor('tai-lieu', defaultImageDocA.id);
        const mDefaultB = readMetaFor('tai-lieu', defaultImageDocB.id);
        const mDistinct = readMetaFor('tin-tuc', article1Book.id);

        // 2 bài dùng chung ảnh minh họa: cho phép trùng og:image nhưng tiêu đề, mô tả, URL phải riêng biệt
        assert.strictEqual(mSharedA.ogImage, mSharedB.ogImage, '2 bài dùng chung ảnh nguồn phải sinh cùng og:image tối ưu');
        assert.ok(mSharedA.ogImage.includes('hoi-thi-chung-2026.jpg'), 'og:image phải khớp ảnh nguồn dùng chung');
        assert.notStrictEqual(mSharedA.ogTitle, mSharedB.ogTitle);
        assert.notStrictEqual(mSharedA.ogDescription, mSharedB.ogDescription);
        assert.notStrictEqual(mSharedA.ogUrl, mSharedB.ogUrl);

        // 2 tài liệu không có ảnh: cùng dùng ảnh mặc định của nhà trường, tiêu đề/mô tả/URL vẫn riêng biệt
        assert.strictEqual(mDefaultA.ogImage, DEFAULT_SCHOOL_OG_IMAGE);
        assert.strictEqual(mDefaultB.ogImage, DEFAULT_SCHOOL_OG_IMAGE);
        assert.notStrictEqual(mDefaultA.ogTitle, mDefaultB.ogTitle);
        assert.notStrictEqual(mDefaultA.ogDescription, mDefaultB.ogDescription);
        assert.notStrictEqual(mDefaultA.ogUrl, mDefaultB.ogUrl);

        // Bài có ảnh riêng vẫn phải khác nhóm dùng chung ảnh và khác ảnh mặc định nhà trường
        const expectedUnique = new Set(sharedRes.records.map((r) => r.imageUrl));
        const actualUnique = new Set([
          mDistinct.ogImage,
          mSharedA.ogImage,
          mSharedB.ogImage,
          mDefaultA.ogImage,
          mDefaultB.ogImage,
        ]);
        assert.strictEqual(expectedUnique.size, 3, '5 bài gồm 3 nhóm ảnh nguồn (ảnh sách riêng, ảnh sự kiện dùng chung, ảnh mặc định trường)');
        assert.strictEqual(
          actualUnique.size,
          expectedUnique.size,
          'Số lượng og:image duy nhất sinh ra phải khớp chính xác dữ liệu nguồn (không bị gộp nhầm ảnh khác nhau)'
        );
      } finally {
        fs.rmSync(tmpDistShared, { recursive: true, force: true });
      }

      console.log('\n   --- BẢNG SO SÁNH METADATA HTML TĨNH CỦA 3 BÀI KHÁC NHAU ---');
      for (const m of metas) {
        console.log(`   * ${m.label}`);
        console.log(`     og:url         = ${m.ogUrl}`);
        console.log(`     og:title       = ${m.ogTitle}`);
        console.log(`     og:image       = ${m.ogImage}`);
        console.log(`     og:description = ${m.ogDescription}`);
      }
      console.log('');
    });

    // TEST 4: Bản nháp & Dữ liệu 19 học sinh tuyệt đối KHÔNG được tạo trang chia sẻ công khai
    await runTest('4. Bảo mật tuyệt đối: KHÔNG tạo trang chia sẻ cho bản nháp (draft) hoặc dữ liệu học sinh riêng tư', () => {
      assert.strictEqual(
        fs.existsSync(path.join(tmpDist, 'share/tin-tuc', draftSecretNews.id, 'index.html')),
        false,
        'Bản nháp không được tạo trang chia sẻ tĩnh'
      );
      const manifestRaw = fs.readFileSync(path.join(tmpDist, 'share-manifest.json'), 'utf8');
      assert.strictEqual(manifestRaw.includes('HS-PRIVATE-001'), false);
      assert.strictEqual(manifestRaw.includes('Nguyễn Văn Bảo Mật'), false);
      assert.strictEqual(manifestRaw.includes(draftSecretNews.id), false);
    });

    // TEST 5: Cập nhật ảnh đại diện sinh ra mã phiên bản ?v=<hash> mới để phá cache Zalo/Facebook
    await runTest('5. Khi thay đổi ảnh đại diện bài viết, mã phiên bản ?v=<hash> thay đổi tự động để xóa cache Zalo/Facebook', async () => {
      const manifest1 = JSON.parse(fs.readFileSync(path.join(tmpDist, 'share-manifest.json'), 'utf8'));
      const oldV = manifest1.entries[`tin-tuc/${article1Book.id}`].v;

      // Mô phỏng giáo viên đổi ảnh đại diện mới trên ImageKit
      const updatedArticle1 = {
        ...article1Book,
        imageUrl: 'https://ik.imagekit.io/leloischool/sach-thang-10/lo-nuoc-than-bia-moi.jpg',
      };
      const tmpDist2 = fs.mkdtempSync(path.join(os.tmpdir(), 'leloi-og-test-v2-'));
      try {
        await generateStaticSharePagesToDist({
          distDir: tmpDist2,
          baseUrl: SCHOOL_GITHUB_PAGES_BASE_URL,
          skipRemoteFirestore: true,
          explicitSources: { baseContent: { news: [updatedArticle1] } },
        });
        const manifest2 = JSON.parse(fs.readFileSync(path.join(tmpDist2, 'share-manifest.json'), 'utf8'));
        const newV = manifest2.entries[`tin-tuc/${article1Book.id}`].v;
        assert.notStrictEqual(oldV, newV, 'Đổi ảnh đại diện phải sinh ra ?v=<hash> mới để phá cache MXH');

        // Kiểm tra buildArticleShareUrl tự động gắn ?v=<newV> khi manifest đã nạp
        setShareManifestEntriesForTesting(manifest2.entries);
        const payload = buildNewsSharePayload(updatedArticle1, SCHOOL_GITHUB_PAGES_BASE_URL);
        assert.strictEqual(
          payload.url,
          `${SCHOOL_GITHUB_PAGES_BASE_URL}share/tin-tuc/${article1Book.id}/?v=${newV}`
        );
        assert.strictEqual(payload.hasStaticOgPage, true);

        // Kiểm tra bài mới đăng chưa có trong manifest -> dự phòng an toàn về ?loai=...&id=...
        const brandNewUrl = buildArticleShareUrl('news', 'news-moi-dang-5-giay-truoc', SCHOOL_GITHUB_PAGES_BASE_URL);
        assert.strictEqual(
          brandNewUrl,
          `${SCHOOL_GITHUB_PAGES_BASE_URL}?loai=tin-tuc&id=news-moi-dang-5-giay-truoc`
        );

        // Kiểm tra parseDeepLinkFromLocation nhận cả đường dẫn /share/<slug>/<id>/
        const parsedSharePath = parseDeepLinkFromLocation({
          pathname: `/truongthleloipongdrang/share/tin-tuc/${article1Book.id}/`,
          search: `?v=${newV}`,
          hash: '',
        });
        assert.deepStrictEqual(parsedSharePath, {
          type: 'news',
          slug: 'tin-tuc',
          id: article1Book.id,
          section: 'news',
        });
      } finally {
        setShareManifestEntriesForTesting(null);
        fs.rmSync(tmpDist2, { recursive: true, force: true });
      }
    });

    // TEST 6: Kiểm tra trang 404.html chuyển hướng an toàn & bản build thực tế dist/
    await runTest('6. Kiểm tra dist/404.html chuyển hướng an toàn và đối chiếu chính xác metadata bản build thật dist/share/', () => {
      const html404 = fs.readFileSync(path.join(tmpDist, '404.html'), 'utf8');
      assert.ok(html404.includes('window.location.replace'));
      assert.ok(html404.includes('share\\/(tin-tuc|hoat-dong|thu-vien-anh|album-anh|tai-lieu)'));

      // Kiểm tra sản phẩm thật trong dist/ (do Vite build tạo ra)
      const realDistManifestPath = path.join(ROOT, 'dist', 'share-manifest.json');
      assert.ok(fs.existsSync(realDistManifestPath), 'Bản build dist/ bắt buộc phải có dist/share-manifest.json');
      const realManifest = JSON.parse(fs.readFileSync(realDistManifestPath, 'utf8'));
      const minExpectedCount = realManifest.source === 'local-fallback' ? 10 : 1;
      assert.ok(
        realManifest.count >= minExpectedCount,
        `dist/share-manifest.json phải có ít nhất ${minExpectedCount} bài công khai (hiện có ${realManifest.count})`
      );

      const keys = Object.keys(realManifest.entries);
      assert.strictEqual(
        keys.length,
        realManifest.count,
        `Số lượng khóa trong dist/share-manifest.json (${keys.length}) phải khớp trường count (${realManifest.count})`
      );

      const normalizedBaseUrl = normalizeBaseUrlWithSlash(realManifest.baseUrl);

      // Khi nguồn là local-fallback, tính lại chính xác dữ liệu kỳ vọng từ public/site-content.json
      let expectedByKey = null;
      if (realManifest.source === 'local-fallback') {
        const localJsonPath = path.join(ROOT, 'public', 'site-content.json');
        assert.ok(fs.existsSync(localJsonPath), 'Thiếu public/site-content.json để đối chiếu bản build local-fallback');
        const localSiteContent = JSON.parse(fs.readFileSync(localJsonPath, 'utf8'));
        const expectedRecords = ogBuilder.collectPublicShareRecords(
          { baseContent: localSiteContent },
          normalizedBaseUrl
        );
        expectedByKey = new Map(expectedRecords.map((rec) => [`${rec.slug}/${rec.id}`, rec]));
      }

      // Kiểm tra toàn bộ bài viết trong dist/share/ khi <= 200 bài (hoặc tối đa 200 bài mẫu)
      const inspectKeys = keys.slice(0, 200);
      const uniqueUrls = new Set();
      const actualImages = new Set();
      const expectedImages = new Set();
      const imageSourceCounts = {};
      const sampleLogKeys = new Set(keys.slice(0, 3));

      console.log(`\n   --- XÁC NHẬN TỪ BẢN BUILD THỰC TẾ dist/ (${realManifest.count} trang tĩnh, nguồn: ${realManifest.source}) ---`);

      for (const key of inspectKeys) {
        const entry = realManifest.entries[key];
        assert.ok(entry && entry.path && entry.v, `Mục manifest không hợp lệ cho ${key}`);

        const htmlFile = path.join(ROOT, 'dist', entry.path, 'index.html');
        assert.ok(fs.existsSync(htmlFile), `Thiếu tệp HTML tĩnh: ${htmlFile}`);
        const rawHtml = fs.readFileSync(htmlFile, 'utf8');

        const ogImg = extractMetaDecoded(rawHtml, 'property', 'og:image');
        const twImg = extractMetaDecoded(rawHtml, 'name', 'twitter:image');
        const ogTit = extractMetaDecoded(rawHtml, 'property', 'og:title');
        const ogUrl = extractMetaDecoded(rawHtml, 'property', 'og:url');
        const ogDesc = extractMetaDecoded(rawHtml, 'property', 'og:description');

        assert.ok(ogImg && ogImg.startsWith('https://'), `[${key}] og:image phải là URL HTTPS hợp lệ`);
        assert.strictEqual(ogImg, twImg, `[${key}] twitter:image phải khớp chính xác og:image`);
        assert.strictEqual(
          ogImg.includes('photo-1580582932707-520aed937b7b'),
          false,
          `[${key}] không được dùng ảnh phòng học Unsplash cũ`
        );
        assert.ok(ogTit && ogTit.length > 5, `[${key}] og:title không được trống hoặc quá ngắn`);
        assert.ok(ogDesc && ogDesc.length > 5, `[${key}] og:description không được trống`);
        assert.strictEqual(
          ogDesc.includes('LL_MULTIMEDIA_V1'),
          false,
          `[${key}] og:description không được lộ mã LL_MULTIMEDIA_V1`
        );

        const expectedShareUrl = `${normalizedBaseUrl}${entry.path}`;
        assert.strictEqual(ogUrl, expectedShareUrl, `[${key}] og:url phải khớp chính xác trang chia sẻ tĩnh`);
        assert.ok(
          rawHtml.includes(`<link rel="canonical" href="${expectedShareUrl}" />`),
          `[${key}] canonical phải khớp chính xác bài viết ${expectedShareUrl} (không trỏ về trang chủ hay địa chỉ cũ)`
        );
        assert.strictEqual(uniqueUrls.has(ogUrl), false, `[${key}] og:url bị trùng lặp: ${ogUrl}`);
        uniqueUrls.add(ogUrl);

        // Xác minh nhất quán với imageSource trong manifest (cho phép trùng ảnh khi dùng chung ảnh hoặc school-default)
        if (entry.imageSource === 'school-default') {
          assert.strictEqual(
            ogImg,
            DEFAULT_SCHOOL_OG_IMAGE,
            `[${key}] imageSource=school-default bắt buộc dùng ảnh mặc định chính thức của nhà trường`
          );
        } else {
          assert.notStrictEqual(
            ogImg,
            DEFAULT_SCHOOL_OG_IMAGE,
            `[${key}] imageSource=${entry.imageSource} không được rơi ngược về ảnh mặc định của nhà trường`
          );
        }

        // Xác minh hàm băm phiên bản v khớp chính xác bộ (og:title, og:description, og:image) của từng bài
        const computedVersion = ogBuilder.computeOgVersionHash({
          title: ogTit,
          description: ogDesc,
          imageUrl: ogImg,
        });
        assert.strictEqual(
          computedVersion,
          entry.v,
          `[${key}] Mã phiên bản v (${entry.v}) không khớp metadata thực tế trong HTML (${computedVersion})`
        );

        // Khi có dữ liệu nguồn cục bộ (local-fallback), đối chiếu từng trường với dữ liệu nguồn
        if (expectedByKey) {
          const expectedRec = expectedByKey.get(key);
          assert.ok(expectedRec, `[${key}] Có trong dist/share-manifest.json nhưng không khớp dữ liệu nguồn public/site-content.json`);
          assert.strictEqual(ogTit, expectedRec.title, `[${key}] og:title không khớp dữ liệu nguồn`);
          assert.strictEqual(ogDesc, expectedRec.description, `[${key}] og:description không khớp dữ liệu nguồn`);
          assert.strictEqual(ogUrl, expectedRec.shareUrl, `[${key}] og:url không khớp dữ liệu nguồn`);
          assert.strictEqual(
            ogImg,
            expectedRec.imageUrl,
            `[${key}] og:image thực tế (${ogImg}) không khớp ảnh giải quyết từ dữ liệu nguồn (${expectedRec.imageUrl})`
          );
          expectedImages.add(expectedRec.imageUrl);
        }

        actualImages.add(ogImg);
        const srcKey = entry.imageSource || 'unknown';
        imageSourceCounts[srcKey] = (imageSourceCounts[srcKey] || 0) + 1;

        if (sampleLogKeys.has(key)) {
          console.log(`   [${key}] (imageSource=${srcKey})`);
          console.log(`     og:url   = ${ogUrl}`);
          console.log(`     og:title = ${ogTit}`);
          console.log(`     og:image = ${ogImg}`);
          console.log(`     og:desc  = ${ogDesc}`);
        }
      }

      if (expectedByKey) {
        // Nếu dữ liệu nguồn có K ảnh khác nhau thì đầu ra dist/share/ PHẢI giữ nguyên đủ K ảnh khác nhau
        assert.strictEqual(
          actualImages.size,
          expectedImages.size,
          `Dữ liệu nguồn có ${expectedImages.size} ảnh khác nhau nhưng dist/share/ chỉ sinh ra ${actualImages.size} og:image khác nhau`
        );
      }

      console.log(
        `   Thống kê phân bổ nguồn ảnh (${inspectKeys.length} bài đã đối chiếu, ${actualImages.size} og:image duy nhất): ${JSON.stringify(imageSourceCounts)}`
      );
      console.log('');
    });

    // TEST 7: Kiểm tra workflow GitHub Actions refresh-share-pages.yml và biên giới bảo mật Firestore Rules
    await runTest('7. Kiểm tra cấu hình GitHub Actions (.github/workflows/refresh-share-pages.yml) và biên giới bảo mật Firestore Rules', () => {
      const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/refresh-share-pages.yml'), 'utf8');
      assert.ok(wf.includes('workflow_dispatch'), 'Phải có nút chạy thủ công workflow_dispatch');
      assert.ok(wf.includes('schedule:'), 'Phải có lịch tự động đồng bộ');
      assert.ok(wf.includes('VITE_FIREBASE_PROJECT_ID'), 'Phải truyền VITE_FIREBASE_PROJECT_ID khi build');
      assert.ok(wf.includes('dist/share-manifest.json'), 'Phải kiểm tra dist/share-manifest.json trước khi deploy');

      const rulesAudit = verifyFirestoreRulesBoundary(ROOT);
      if (rulesAudit.mode === 'production-root') {
        console.log('   [Firestore Rules Audit] Chế độ: production-root (đã kiểm tra trực tiếp firestore.rules tại thư mục gốc).');
      } else {
        console.log(
          '   [Firestore Rules Audit] Chế độ: public-repo-test-fixture (kho công khai cố ý không chứa firestore.rules Production; ' +
            'đã kiểm tra mẫu tests/firestore.rules và biên giới chỉ đọc công khai của src/ogShareBuilder.ts. ' +
            'Lưu ý: tests/firestore.rules KHÔNG thay thế Firestore Rules Production — rules Production vẫn được quản lý và xác minh ở kho Private / Firebase Console).'
        );
      }
    });

    // TEST 8: Chống XSS / HTML injection trong tiêu đề & mô tả trang chia sẻ tĩnh
    await runTest('8. Thoát nghĩa HTML nghiêm ngặt (chống XSS) cho tiêu đề & mô tả có dấu ngoặc kép/thẻ script', () => {
      const resolved = resolveArticleSocialImage({
        coverImageUrl: 'https://ik.imagekit.io/leloi/anh-sach.jpg',
      });
      assert.strictEqual(resolved.source, 'cover');

      const xssHtml = ogBuilder.renderSharePageHtml({
        slug: 'tin-tuc',
        id: 'news-xss-test',
        title: 'Sách "Lọ nước thần" <script>alert(1)</script>',
        description: 'Mô tả có "ngoặc kép" & thẻ <img src=x onerror=alert(1)>',
        ogType: 'article',
        categoryLabel: 'Tin tức',
        imageUrl: resolved.url,
        rawImageUrl: resolved.rawUrl,
        imageSource: 'cover',
        ogVersion: 'abcd1234',
        sharePath: 'share/tin-tuc/news-xss-test/',
        shareUrl: `${SCHOOL_GITHUB_PAGES_BASE_URL}share/tin-tuc/news-xss-test/`,
        appTargetRelativeUrl: '../../../?loai=tin-tuc&id=news-xss-test',
      });

      assert.strictEqual(xssHtml.includes('<script>alert(1)</script>'), false, 'Không được chèn thẻ <script> thô');
      assert.strictEqual(xssHtml.includes('<img src=x onerror=alert(1)>'), false, 'Không được chèn thẻ <img> thô');
      assert.ok(xssHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    });

    console.log(`\n=== KẾT QUẢ: ${passed}/${total} kịch bản kiểm thử ảnh xem trước Open Graph ĐẠT 100% ===`);
    if (passed !== total) {
      process.exit(1);
    }
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
