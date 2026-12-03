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

function extractMeta(html, attrName, attrValue) {
  const pattern = new RegExp(
    `<meta\\s+[^>]*${attrName}=["']${attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const m = html.match(pattern);
  return m ? m[1] : null;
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

    // TEST 3: Kiểm tra HTML tĩnh thực tế trả về cho 3 bài viết khác nhau (không chạy JS)
    await runTest('3. Kiểm tra trực tiếp HTML tĩnh sinh ra cho 3 bài khác nhau: mỗi bài có og:title, og:image, og:description, og:url hoàn toàn riêng biệt', () => {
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
        ogTitle: extractMeta(item.html, 'property', 'og:title'),
        ogDescription: extractMeta(item.html, 'property', 'og:description'),
        ogImage: extractMeta(item.html, 'property', 'og:image'),
        ogUrl: extractMeta(item.html, 'property', 'og:url'),
        ogType: extractMeta(item.html, 'property', 'og:type'),
        twImage: extractMeta(item.html, 'name', 'twitter:image'),
      }));

      // Cả 3 ảnh, 3 tiêu đề, 3 URL phải khác nhau 100% và KHÔNG cái nào dùng ảnh phòng học chung!
      const uniqueImages = new Set(metas.map((m) => m.ogImage));
      const uniqueTitles = new Set(metas.map((m) => m.ogTitle));
      const uniqueUrls = new Set(metas.map((m) => m.ogUrl));

      assert.strictEqual(uniqueImages.size, 3, '3 bài phải có 3 og:image hoàn toàn khác nhau');
      assert.strictEqual(uniqueTitles.size, 3, '3 bài phải có 3 og:title hoàn toàn khác nhau');
      assert.strictEqual(uniqueUrls.size, 3, '3 bài phải có 3 og:url hoàn toàn khác nhau');

      for (const m of metas) {
        assert.ok(m.ogTitle && !m.ogTitle.startsWith('Trường Tiểu học Lê Lợi – Pơng Drang'));
        assert.strictEqual(
          m.ogImage.includes('photo-1580582932707-520aed937b7b'),
          false,
          `[${m.label}] KHÔNG được hiện ảnh phòng học mặc định`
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
    await runTest('6. Kiểm tra dist/404.html chuyển hướng an toàn và kiểm tra bản build thật dist/share/ sau npm run build', () => {
      const html404 = fs.readFileSync(path.join(tmpDist, '404.html'), 'utf8');
      assert.ok(html404.includes('window.location.replace'));
      assert.ok(html404.includes('share\\/(tin-tuc|hoat-dong|thu-vien-anh|album-anh|tai-lieu)'));

      // Kiểm tra sản phẩm thật trong dist/ (do Vite build tạo ra)
      const realDistManifestPath = path.join(ROOT, 'dist', 'share-manifest.json');
      assert.ok(fs.existsSync(realDistManifestPath), 'Bản build dist/ bắt buộc phải có dist/share-manifest.json');
      const realManifest = JSON.parse(fs.readFileSync(realDistManifestPath, 'utf8'));
      assert.ok(realManifest.count >= 10, `dist/share-manifest.json phải có ít nhất 10 bài công khai (hiện có ${realManifest.count})`);
      const keys = Object.keys(realManifest.entries);
      const sampleKeys = keys.slice(0, 3);
      const sampleImages = new Set();
      console.log(`\n   --- XÁC NHẬN TỪ BẢN BUILD THỰC TẾ dist/ (${realManifest.count} trang tĩnh, nguồn: ${realManifest.source}) ---`);
      for (const key of sampleKeys) {
        const entry = realManifest.entries[key];
        const htmlFile = path.join(ROOT, 'dist', entry.path, 'index.html');
        assert.ok(fs.existsSync(htmlFile), `Thiếu tệp HTML tĩnh: ${htmlFile}`);
        const rawHtml = fs.readFileSync(htmlFile, 'utf8');
        const ogImg = extractMeta(rawHtml, 'property', 'og:image');
        const ogTit = extractMeta(rawHtml, 'property', 'og:title');
        const ogUrl = extractMeta(rawHtml, 'property', 'og:url');
        const ogDesc = extractMeta(rawHtml, 'property', 'og:description');
        assert.ok(ogImg && ogImg.startsWith('https://'));
        assert.ok(ogTit && ogTit.length > 5);
        assert.strictEqual(ogImg.includes('photo-1580582932707-520aed937b7b'), false, `${key} không được dùng ảnh phòng học mặc định`);
        sampleImages.add(ogImg);
        console.log(`   [${key}]`);
        console.log(`     og:url   = ${ogUrl}`);
        console.log(`     og:title = ${ogTit}`);
        console.log(`     og:image = ${ogImg}`);
        console.log(`     og:desc  = ${ogDesc}`);
      }
      assert.strictEqual(sampleImages.size, 3, '3 bài mẫu thật trong dist/share/ phải có 3 og:image hoàn toàn khác nhau');
      console.log('');
    });

    // TEST 7: Kiểm tra workflow GitHub Actions refresh-share-pages.yml và không sửa firestore.rules
    await runTest('7. Kiểm tra cấu hình GitHub Actions (.github/workflows/refresh-share-pages.yml) và giữ nguyên bảo mật', () => {
      const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/refresh-share-pages.yml'), 'utf8');
      assert.ok(wf.includes('workflow_dispatch'), 'Phải có nút chạy thủ công workflow_dispatch');
      assert.ok(wf.includes('schedule:'), 'Phải có lịch tự động đồng bộ');
      assert.ok(wf.includes('VITE_FIREBASE_PROJECT_ID'), 'Phải truyền VITE_FIREBASE_PROJECT_ID khi build');
      assert.ok(wf.includes('dist/share-manifest.json'), 'Phải kiểm tra dist/share-manifest.json trước khi deploy');

      const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
      assert.ok(rules.includes('privateStudents') && rules.includes('parentLinks'));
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
