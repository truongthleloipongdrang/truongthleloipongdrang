const assert = require('assert');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let total = 0;

function test(name, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log(`✅ [PASS ${total}] ${name}`);
  } catch (err) {
    console.error(`❌ [FAIL ${total}] ${name}`);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

function loadTsModule(relPath, extraGlobals = {}) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, relPath)],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function(
    'require',
    'module',
    'exports',
    ...Object.keys(extraGlobals),
    code
  );
  fn(require, mod, mod.exports, ...Object.values(extraGlobals));
  return mod.exports;
}

function getMeta(html, attr, key) {
  const re = new RegExp(
    `<meta\\s+[^>]*${attr}=["']${key}["'][^>]*content=["']([^"']*)["']`,
    'i'
  );
  const m = html.match(re);
  return m ? m[1] : null;
}

function simulate404Redirect(html404, urlStr) {
  const scriptMatch = html404.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, '404.html phải chứa script chuyển hướng');
  const parsed = new URL(urlStr);
  let redirectedTo = null;
  const sandbox = {
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    window: {
      location: {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
        replace(target) {
          redirectedTo = target;
        },
        set href(target) {
          redirectedTo = target;
        },
      },
    },
  };
  vm.runInNewContext(scriptMatch[1], sandbox);
  return redirectedTo;
}

console.log('=== KIỂM THỬ CHUYỂN WEBSITE VỀ ĐỊA CHỈ GỐC & TƯƠNG THÍCH 2 BASE PATH ===\n');

const rootDist = path.join(ROOT, 'dist-verify-root');
const legacyDist = path.join(ROOT, 'dist-verify-legacy');

try {
  // Build thực tế đích 1: GitHub Pages ĐỊA CHỈ GỐC (/)
  execSync('npx vite build', {
    cwd: ROOT,
    stdio: 'pipe',
    env: {
      ...process.env,
      VITE_DEPLOY_TARGET: 'github-pages-root',
      VITE_BASE_PATH: '/',
      VITE_PUBLIC_SITE_URL: 'https://truongthleloipongdrang.github.io/',
      VITE_OUT_DIR: 'dist-verify-root',
      SKIP_REMOTE_OG_FETCH: 'true',
    },
  });

  // Build thực tế đích 2: GitHub Pages THƯ MỤC CŨ (/truongthleloipongdrang/)
  execSync('npx vite build', {
    cwd: ROOT,
    stdio: 'pipe',
    env: {
      ...process.env,
      VITE_DEPLOY_TARGET: 'github-pages-legacy',
      VITE_BASE_PATH: '/truongthleloipongdrang/',
      VITE_PUBLIC_SITE_URL: 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/',
      VITE_OUT_DIR: 'dist-verify-legacy',
      SKIP_REMOTE_OG_FETCH: 'true',
    },
  });

  const ROOT_URL = 'https://truongthleloipongdrang.github.io/';
  const LEGACY_URL = 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/';
  const SCHOOL_IMG =
    'https://ik.imagekit.io/anhtruonghoc/HINH_ANH/Hoat_dong/t%E1%BA%ADp%20th%E1%BB%83%20th%E1%BA%A7y%20c%C3%B4%2023-24.jpg?updatedAt=1795918928708';

  test('1. Bản build ĐỊA CHỈ GỐC (/) dùng đúng base "/" cho JS/CSS, đầy đủ favicon, .nojekyll, Google Verify, SEO & WebSite JSON-LD', () => {
    const html = fs.readFileSync(path.join(rootDist, 'index.html'), 'utf8');
    assert.ok(html.includes('/assets/'), 'Phải nạp tài nguyên từ /assets/');
    assert.strictEqual(html.includes('/truongthleloipongdrang/assets/'), false, 'Không được lẫn base path cũ');
    assert.ok(html.includes(`<link rel="canonical" href="${ROOT_URL}" />`));
    assert.strictEqual(getMeta(html, 'property', 'og:url'), ROOT_URL);
    assert.strictEqual(getMeta(html, 'property', 'og:site_name'), 'Trường Tiểu học Lê Lợi – Xã Pơng Drang');
    assert.strictEqual(getMeta(html, 'property', 'og:title'), 'Trường Tiểu học Lê Lợi – Xã Pơng Drang, Đắk Lắk');
    assert.strictEqual(getMeta(html, 'property', 'og:image'), SCHOOL_IMG);
    assert.strictEqual(getMeta(html, 'name', 'twitter:image'), SCHOOL_IMG);
    assert.strictEqual(html.includes('photo-1580582932707-520aed937b7b'), false, 'Không còn ảnh Unsplash cũ');

    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
    assert.ok(ldMatch);
    const ld = JSON.parse(ldMatch[1]);
    const ws = ld['@graph'].find((n) => n['@type'] === 'WebSite');
    const sc = ld['@graph'].find((n) => n['@type'] === 'School');
    assert.strictEqual(ws.url, ROOT_URL);
    assert.strictEqual(ws.name, 'Trường Tiểu học Lê Lợi – Xã Pơng Drang');
    assert.strictEqual(ws.alternateName, 'Trường Tiểu học Lê Lợi');
    assert.strictEqual(sc.url, ROOT_URL);
    assert.strictEqual(sc.logo.url, `${ROOT_URL}favicon-192x192.png`);

    for (const f of [
      '.nojekyll',
      'favicon.svg',
      'favicon-96x96.png',
      'favicon-192x192.png',
      'apple-touch-icon.png',
      'manifest.webmanifest',
      'sitemap.xml',
      'robots.txt',
      '404.html',
      'share-manifest.json',
      'google0e237b742541a6c7.html',
    ]) {
      assert.ok(fs.existsSync(path.join(rootDist, f)), `Thiếu tệp ${f} trong bản build gốc`);
    }

    assert.ok(html.includes('href="/favicon.svg"'), 'Bản gốc phải chuẩn hóa href="/favicon.svg"');
    assert.ok(html.includes('href="/favicon-96x96.png"'), 'Bản gốc phải chuẩn hóa href="/favicon-96x96.png"');
    assert.ok(html.includes('href="/favicon-192x192.png"'), 'Bản gốc phải chuẩn hóa href="/favicon-192x192.png"');
    assert.ok(html.includes('href="/apple-touch-icon.png"'), 'Bản gốc phải chuẩn hóa href="/apple-touch-icon.png"');
    assert.ok(html.includes('href="/manifest.webmanifest"'), 'Bản gốc phải chuẩn hóa href="/manifest.webmanifest"');

    const rootWebManifest = JSON.parse(fs.readFileSync(path.join(rootDist, 'manifest.webmanifest'), 'utf8'));
    assert.strictEqual(rootWebManifest.id, ROOT_URL);
    assert.strictEqual(rootWebManifest.start_url, '/');
    assert.strictEqual(rootWebManifest.scope, '/');
    assert.ok(
      Array.isArray(rootWebManifest.icons) &&
        rootWebManifest.icons.every((ic) => typeof ic.src === 'string' && ic.src.startsWith('/')),
      'Mọi icon trong manifest.webmanifest bản gốc phải bắt đầu bằng "/"'
    );

    const sitemap = fs.readFileSync(path.join(rootDist, 'sitemap.xml'), 'utf8');
    const robots = fs.readFileSync(path.join(rootDist, 'robots.txt'), 'utf8');
    assert.ok(sitemap.includes(`<loc>${ROOT_URL}</loc>`));
    assert.ok(robots.includes(`Sitemap: ${ROOT_URL}sitemap.xml`));
  });

  test('2. Bản build THƯ MỤC CŨ (/truongthleloipongdrang/) vẫn hoạt động độc lập, không bị vỡ tài nguyên hay URL', () => {
    const html = fs.readFileSync(path.join(legacyDist, 'index.html'), 'utf8');
    assert.ok(html.includes('/truongthleloipongdrang/assets/'), 'Bản cũ phải dùng /truongthleloipongdrang/assets/');
    assert.ok(html.includes(`<link rel="canonical" href="${LEGACY_URL}" />`));
    assert.strictEqual(getMeta(html, 'property', 'og:url'), LEGACY_URL);
    assert.strictEqual(getMeta(html, 'property', 'og:image'), SCHOOL_IMG);

    const sitemap = fs.readFileSync(path.join(legacyDist, 'sitemap.xml'), 'utf8');
    const robots = fs.readFileSync(path.join(legacyDist, 'robots.txt'), 'utf8');
    assert.ok(sitemap.includes(`<loc>${LEGACY_URL}</loc>`));
    assert.ok(robots.includes(`Sitemap: ${LEGACY_URL}sitemap.xml`));

    const manifest = JSON.parse(fs.readFileSync(path.join(legacyDist, 'share-manifest.json'), 'utf8'));
    assert.strictEqual(manifest.baseUrl, LEGACY_URL);
    assert.ok(manifest.count >= 10);
  });

  test('3. Trang Open Graph từng bài trên bản GỐC và bản CŨ đều có URL, tiêu đề, mô tả, ảnh riêng biệt & mở đúng bài', () => {
    const rootManifest = JSON.parse(fs.readFileSync(path.join(rootDist, 'share-manifest.json'), 'utf8'));
    assert.strictEqual(rootManifest.baseUrl, ROOT_URL);
    assert.ok(rootManifest.count >= 10);

    const rootNews1 = fs.readFileSync(path.join(rootDist, 'share/tin-tuc/news-1/index.html'), 'utf8');
    const rootNews2 = fs.readFileSync(path.join(rootDist, 'share/tin-tuc/news-2/index.html'), 'utf8');
    const rootDoc1 = fs.readFileSync(path.join(rootDist, 'share/tai-lieu/doc-1/index.html'), 'utf8');
    const legacyNews1 = fs.readFileSync(path.join(legacyDist, 'share/tin-tuc/news-1/index.html'), 'utf8');

    assert.strictEqual(getMeta(rootNews1, 'property', 'og:url'), `${ROOT_URL}share/tin-tuc/news-1/`);
    assert.strictEqual(getMeta(legacyNews1, 'property', 'og:url'), `${LEGACY_URL}share/tin-tuc/news-1/`);
    assert.notStrictEqual(
      getMeta(rootNews1, 'property', 'og:image'),
      getMeta(rootNews2, 'property', 'og:image'),
      '2 bài khác nhau phải có ảnh xem trước riêng biệt'
    );
    assert.notStrictEqual(getMeta(rootNews1, 'property', 'og:image'), SCHOOL_IMG);
    assert.strictEqual(
      getMeta(rootDoc1, 'property', 'og:image'),
      SCHOOL_IMG,
      'Tài liệu không có ảnh phải dùng ảnh thật của nhà trường làm dự phòng'
    );
    assert.ok(rootNews1.includes('../../../?loai=tin-tuc&id=news-1'), 'Link chuyển hướng tương đối hoạt động ở cả gốc và thư mục cũ');
  });

  test('4. Kiểm thử 404.html thông minh: bảo toàn đầy đủ đường dẫn cũ, query (?loai&id), hash (#tin-tuc, #tra-cuu), /share/ và chống vòng lặp', () => {
    const root404 = fs.readFileSync(path.join(rootDist, '404.html'), 'utf8');
    const legacy404 = fs.readFileSync(path.join(legacyDist, '404.html'), 'utf8');

    // Đường dẫn cũ có query loai & id rơi vào 404 tại trang gốc -> bảo toàn nguyên query
    assert.strictEqual(
      simulate404Redirect(root404, 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/?loai=hoat-dong&id=act-1796109221163-3v0jl4'),
      '/?loai=hoat-dong&id=act-1796109221163-3v0jl4'
    );
    // Đường dẫn cũ có hash chuyên mục -> bảo toàn hash
    assert.strictEqual(
      simulate404Redirect(root404, 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/#tra-cuu'),
      '/#tra-cuu'
    );
    // Đường dẫn Open Graph cũ rơi vào 404 -> mở thẳng bài viết kèm tham số ?v=...
    assert.strictEqual(
      simulate404Redirect(root404, 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/share/hoat-dong/act-new-999/?v=abcd1234'),
      '/?loai=hoat-dong&id=act-new-999&v=abcd1234'
    );
    // Đường dẫn Open Graph mới chưa kịp build -> mở thẳng bài viết
    assert.strictEqual(
      simulate404Redirect(root404, 'https://truongthleloipongdrang.github.io/share/tin-tuc/news-new-1/'),
      '/?loai=tin-tuc&id=news-new-1'
    );
    // Bản 404 ở thư mục cũ cũng giữ đúng basePath /truongthleloipongdrang/
    assert.strictEqual(
      simulate404Redirect(legacy404, 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/share/hoat-dong/act-new-999/'),
      '/truongthleloipongdrang/?loai=hoat-dong&id=act-new-999'
    );
    // Chống vòng lặp chuyển hướng tuyệt đối tại trang gốc '/'
    assert.strictEqual(
      simulate404Redirect(root404, 'https://truongthleloipongdrang.github.io/'),
      null
    );
  });

  test('5. Kiểm thử parseDeepLinkFromLocation & chia sẻ ưu tiên địa chỉ gốc (không chia sẻ /share/ 404)', () => {
    const shareHelpers = loadTsModule('src/shareHelpers.ts');

    // Tất cả đường dẫn cũ và mới đều phân giải chính xác cùng ID và chuyên mục
    const oldQuery = shareHelpers.parseDeepLinkFromLocation({
      pathname: '/truongthleloipongdrang/',
      search: '?loai=hoat-dong&id=act-1796109221163-3v0jl4',
      hash: '',
    });
    assert.deepStrictEqual(oldQuery, {
      type: 'activity',
      slug: 'hoat-dong',
      id: 'act-1796109221163-3v0jl4',
      section: 'activities',
    });

    const rootQuery = shareHelpers.parseDeepLinkFromLocation({
      pathname: '/',
      search: '?loai=hoat-dong&id=act-1796109221163-3v0jl4&fbclid=xyz',
      hash: '',
    });
    assert.deepStrictEqual(rootQuery, oldQuery);

    const oldSharePath = shareHelpers.parseDeepLinkFromLocation({
      pathname: '/truongthleloipongdrang/share/hoat-dong/act-1796109221163-3v0jl4/',
      search: '?v=12345678',
      hash: '',
    });
    assert.deepStrictEqual(oldSharePath, oldQuery);

    const rootSharePath = shareHelpers.parseDeepLinkFromLocation({
      pathname: '/share/hoat-dong/act-1796109221163-3v0jl4/',
      search: '',
      hash: '',
    });
    assert.deepStrictEqual(rootSharePath, oldQuery);

    // Khi root manifest đã xuất bản: bài có trong manifest dùng /share/..., bài mới chưa có dùng ?loai=...&id=... (không bao giờ 404)
    shareHelpers.setShareManifestEntriesForTesting(
      { 'hoat-dong/act-1': { v: 'a1b2c3d4', path: 'share/hoat-dong/act-1/' } },
      ROOT_URL
    );
    assert.strictEqual(
      shareHelpers.buildArticleShareUrl('activity', 'act-1'),
      `${ROOT_URL}share/hoat-dong/act-1/?v=a1b2c3d4`
    );
    assert.strictEqual(
      shareHelpers.buildArticleShareUrl('activity', 'act-brand-new-not-built'),
      `${ROOT_URL}?loai=hoat-dong&id=act-brand-new-not-built`
    );
  });

  test('6. Bảo mật môi trường: Cả địa chỉ gốc lẫn cũ trên github.io chỉ dùng Firebase Auth; Google AI Studio Preview vẫn giữ mật khẩu xem trước', () => {
    const authOnGithubRoot = loadTsModule('src/authEnvironment.ts', {
      __IS_GITHUB_PAGES_BUILD__: true,
      __ALLOW_PREVIEW_MODE__: false,
      window: { location: { hostname: 'truongthleloipongdrang.github.io', pathname: '/' } },
    });
    assert.strictEqual(authOnGithubRoot.isTrustedPreviewEnvironment(), false);

    const authOnGithubLegacy = loadTsModule('src/authEnvironment.ts', {
      __IS_GITHUB_PAGES_BUILD__: true,
      __ALLOW_PREVIEW_MODE__: false,
      window: { location: { hostname: 'truongthleloipongdrang.github.io', pathname: '/truongthleloipongdrang/' } },
    });
    assert.strictEqual(authOnGithubLegacy.isTrustedPreviewEnvironment(), false);

    const authOnAiStudio = loadTsModule('src/authEnvironment.ts', {
      __IS_GITHUB_PAGES_BUILD__: false,
      __ALLOW_PREVIEW_MODE__: true,
      window: { location: { hostname: 'ais-dev-demo.asia-southeast1.run.app', pathname: '/' } },
    });
    assert.strictEqual(authOnAiStudio.isTrustedPreviewEnvironment(), true);
  });

  test('7. Kiểm tra workflow deploy-root-site.yml an toàn: khóa repo, cổng kiểm duyệt, secret PAT riêng, không ghi đè lỗi & giữ lịch sử Git', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-root-site.yml'), 'utf8');
    assert.ok(wf.includes("CURRENT_REPO\" = \"truongthleloipongdrang/truongthleloipongdrang\""));
    assert.ok(wf.includes('npx tsc --noEmit'));
    assert.ok(wf.includes('VITE_DEPLOY_TARGET: github-pages-root'));
    assert.ok(wf.includes('VITE_DEPLOY_TARGET: github-pages-legacy'));
    assert.ok(wf.includes('secrets.ROOT_PAGES_DEPLOY_TOKEN'));
    assert.ok(wf.includes('truongthleloipongdrang/truongthleloipongdrang.github.io'));
    assert.ok(wf.includes('dry_run'));
    assert.strictEqual(/git\s+push\s+.*--force/i.test(wf), false, 'Không dùng git push --force để giữ lịch sử khôi phục 1 bước');
    assert.strictEqual(/enablement\s*:\s*true/i.test(wf), false, 'Không tự ý bật Pages trên kho khác');
    assert.ok(wf.includes('scripts/audit-legacy-urls.cjs'), 'Workflow phải gắn đúng script rà soát chỉ-đọc đường dẫn cũ');
    assert.ok(wf.includes('audit_legacy_urls'), 'Workflow phải có tùy chọn audit_legacy_urls');
    assert.ok(wf.includes('verify_legacy_compat'), 'Workflow phải có tùy chọn verify_legacy_compat cho giai đoạn chuyển tiếp');
    assert.ok(wf.includes('ROOT_DEPLOY_ENABLED'), 'Workflow phải có công tắc khóa triển khai vars.ROOT_DEPLOY_ENABLED');
    assert.ok(/dry_run:\s*\n(?:\s+.*\n){0,4}\s+default:\s*true/.test(wf), 'dry_run khi chạy thủ công phải mặc định là true');
  });

  test('8. Không có dữ liệu tuyển sinh, ý kiến liên hệ riêng tư hay ảnh chat AI Studio trong dist của cả 2 bản build', () => {
    const forbidden = [
      'admissions.json',
      'feedback.json',
      'privateStudents.json',
      'assets/aistudio',
      '.env',
      '.env.local',
      '.env.production',
    ];
    for (const distPath of [rootDist, legacyDist]) {
      for (const rel of forbidden) {
        assert.strictEqual(
          fs.existsSync(path.join(distPath, rel)),
          false,
          `Tuyệt đối không được chứa ${rel} trong ${path.basename(distPath)}`
        );
      }
      const scPath = path.join(distPath, 'site-content.json');
      if (fs.existsSync(scPath)) {
        const sc = JSON.parse(fs.readFileSync(scPath, 'utf8'));
        assert.deepStrictEqual(sc.students || [], [], 'site-content.json trong dist không được chứa danh sách học sinh');
        assert.ok(sc.admissions && typeof sc.admissions === 'object', 'Phải giữ nguyên cấu hình giới thiệu tuyển sinh công khai');
      }
    }
  });

  test('9. Cổng khóa ROOT_DEPLOY_ENABLED & dry_run: push/schedule không thể vượt cổng khi chưa bật ROOT_DEPLOY_ENABLED=true và dry_run không ghi repo gốc', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-root-site.yml'), 'utf8');
    const gateMatch = wf.match(/id:\s*publish_gate[\s\S]*?run:\s*\|\n([\s\S]*?)\n\s*- name:\s*Checkout kho website/);
    assert.ok(gateMatch, 'Phải tìm thấy script cổng publish_gate trong deploy-root-site.yml');
    const gateScript = gateMatch[1].replace(/^ {10}/gm, '');

    function runPublishGate(envVars) {
      const tmpOut = path.join(ROOT, `.tmp-gate-out-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
      fs.writeFileSync(tmpOut, '', 'utf8');
      try {
        execFileSync('bash', ['-c', gateScript], {
          cwd: ROOT,
          stdio: 'pipe',
          env: {
            ...process.env,
            GITHUB_OUTPUT: tmpOut,
            ...envVars,
          },
        });
        const out = fs.readFileSync(tmpOut, 'utf8');
        const m = out.match(/ready=(true|false)/);
        return m ? m[1] : null;
      } finally {
        fs.rmSync(tmpOut, { force: true });
      }
    }

    // 1. push khi ROOT_DEPLOY_ENABLED chưa đặt -> PHẢI chặn (false)
    assert.strictEqual(
      runPublishGate({
        EVENT_NAME: 'push',
        ROOT_DEPLOY_ENABLED: '',
        IS_DRY_RUN: 'false',
        OG_VERIFIED_FOR_PUBLISH: 'true',
        HAS_ROOT_TOKEN: 'true',
      }),
      'false'
    );
    // 2. schedule khi ROOT_DEPLOY_ENABLED=false -> PHẢI chặn (false)
    assert.strictEqual(
      runPublishGate({
        EVENT_NAME: 'schedule',
        ROOT_DEPLOY_ENABLED: 'false',
        IS_DRY_RUN: 'false',
        OG_VERIFIED_FOR_PUBLISH: 'true',
        HAS_ROOT_TOKEN: 'true',
      }),
      'false'
    );
    // 3. dry_run=true kể cả khi ROOT_DEPLOY_ENABLED=true -> PHẢI chặn (false)
    assert.strictEqual(
      runPublishGate({
        EVENT_NAME: 'workflow_dispatch',
        ROOT_DEPLOY_ENABLED: 'true',
        IS_DRY_RUN: 'true',
        OG_VERIFIED_FOR_PUBLISH: 'true',
        HAS_ROOT_TOKEN: 'true',
      }),
      'false'
    );
    // 4. Open Graph chưa xác minh Firestore -> PHẢI chặn (false)
    assert.strictEqual(
      runPublishGate({
        EVENT_NAME: 'workflow_dispatch',
        ROOT_DEPLOY_ENABLED: 'true',
        IS_DRY_RUN: 'false',
        OG_VERIFIED_FOR_PUBLISH: 'false',
        HAS_ROOT_TOKEN: 'true',
      }),
      'false'
    );
    // 5. Chỉ mở khi hội đủ cả 4 điều kiện (ROOT_DEPLOY_ENABLED=true, dry_run=false, OG verified, có PAT)
    assert.strictEqual(
      runPublishGate({
        EVENT_NAME: 'workflow_dispatch',
        ROOT_DEPLOY_ENABLED: 'true',
        IS_DRY_RUN: 'false',
        OG_VERIFIED_FOR_PUBLISH: 'true',
        HAS_ROOT_TOKEN: 'true',
      }),
      'true'
    );
  });

  test('10. Kiểm thử scripts/audit-legacy-urls.cjs: phân biệt lỗi truy vấn với 0 liên kết cũ, không exit(0) khi lỗi & ẩn PII khỏi summary', () => {
    const auditMod = require(path.join(ROOT, 'scripts', 'audit-legacy-urls.cjs'));
    assert.deepStrictEqual(auditMod.ALLOWED_PUBLIC_COLLECTIONS, [
      'newsItems',
      'activityItems',
      'galleryItems',
      'documentItems',
    ]);

    const sampleFindings = [];
    auditMod.scanValueForLegacyUrls(
      {
        news: [
          {
            id: 'news-legacy-1',
            content: 'Xem thêm tại https://truongthleloipongdrang.github.io/truongthleloipongdrang/?loai=tin-tuc&id=1 liên hệ 0987654321 test@gmail.com',
          },
          {
            id: 'news-clean-2',
            content: 'Xem tại https://truongthleloipongdrang.github.io/?loai=tin-tuc&id=2',
          },
        ],
        students: [
          {
            id: 'hs-1',
            note: 'https://truongthleloipongdrang.github.io/truongthleloipongdrang/private',
          },
        ],
      },
      'unit-test',
      '',
      sampleFindings
    );
    assert.strictEqual(sampleFindings.length, 1, 'Phải phát hiện đúng 1 link cũ công khai và bỏ qua hoàn toàn mảng students');
    assert.strictEqual(sampleFindings[0].fieldPath, 'news[id=news-legacy-1].content');

    // Chạy --local-only -> clean + exit 0
    const cliRaw = execSync('node scripts/audit-legacy-urls.cjs --local-only --json', {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const cliReport = JSON.parse(cliRaw);
    assert.strictEqual(cliReport.mode, 'read-only');
    assert.strictEqual(cliReport.auditStatus, 'clean');
    assert.strictEqual(cliReport.complete, true);
    assert.strictEqual(cliReport.uncheckedSources.length, 0);
    assert.strictEqual(cliReport.totalFindings, 0);

    // Chạy thiếu projectId (không bật --local-only) -> phải thoát mã lỗi 2 (KHÔNG exit 0) và auditStatus=incomplete
    let incompleteExitCode = 0;
    let incompleteStdout = '';
    try {
      execSync('node scripts/audit-legacy-urls.cjs --json', {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, VITE_FIREBASE_PROJECT_ID: '' },
      });
    } catch (err) {
      incompleteExitCode = err.status;
      incompleteStdout = String(err.stdout || '');
    }
    assert.strictEqual(incompleteExitCode, 2, 'Khi thiếu nguồn kiểm tra phải thoát mã 2 (không được exit 0)');
    const incompleteReport = JSON.parse(incompleteStdout);
    assert.strictEqual(incompleteReport.auditStatus, 'incomplete');
    assert.ok(incompleteReport.uncheckedSources.length >= 5);

    // Tham số sai -> phải thoát mã lỗi 1 (không được exit 0)
    let badArgExitCode = 0;
    try {
      execSync('node scripts/audit-legacy-urls.cjs --invalid-flag', {
        cwd: ROOT,
        stdio: 'pipe',
      });
    } catch (err) {
      badArgExitCode = err.status;
    }
    assert.strictEqual(badArgExitCode, 1, 'Lỗi tham số nghiêm trọng phải thoát mã 1');

    // Summary Markdown phải ẩn email & SĐT cá nhân
    const summaryMd = auditMod.buildMarkdownSummary({
      ...incompleteReport,
      findings: [
        {
          source: 'firestore:newsItems/n1',
          fieldPath: 'content',
          matches: ['https://truongthleloipongdrang.github.io/truongthleloipongdrang/?email=phuhuynh@gmail.com&phone=0987654321'],
        },
      ],
      totalFindings: 1,
    });
    assert.strictEqual(summaryMd.includes('phuhuynh@gmail.com'), false, 'Summary không được lộ email cá nhân');
    assert.strictEqual(summaryMd.includes('0987654321'), false, 'Summary không được lộ SĐT cá nhân');
  });

  // Kiểm thử bất đồng bộ (Test 11 & 12): Firebase mất kết nối không ghi đè Open Graph hợp lệ & Audit phân biệt lỗi Firestore vs rỗng
  const ogBuilder = loadTsModule('src/ogShareBuilder.ts');
  const auditModAsync = require(path.join(ROOT, 'scripts', 'audit-legacy-urls.cjs'));

  async function runAsyncChecks() {
    // Test 11: Firebase mất kết nối / lỗi 1 collection KHÔNG ghi đè trang Open Graph đang hoạt động
    total += 1;
    const ogOutageDir = path.join(ROOT, '.tmp-og-outage-test');
    try {
      const existingShareFile = path.join(ogOutageDir, 'share', 'tin-tuc', 'news-existing', 'index.html');
      fs.mkdirSync(path.dirname(existingShareFile), { recursive: true });
      const sentinelHtml = '<html><head><meta property="og:title" content="VALID_EXISTING_OG" /></head></html>';
      fs.writeFileSync(existingShareFile, sentinelHtml, 'utf8');
      const existingManifestPath = path.join(ogOutageDir, 'share-manifest.json');
      const sentinelManifest = JSON.stringify({ version: 1, source: 'firestore', count: 1, entries: { 'tin-tuc/news-existing': { v: 'ok' } } });
      fs.writeFileSync(existingManifestPath, sentinelManifest, 'utf8');

      // Giả lập Firestore lỗi HTTP 503 ở collection activityItems trong khi newsItems trả về 200
      const mockFailingFetch = async (url, init) => {
        const body = String(init?.body || '');
        if (body.includes('activityItems')) {
          return { ok: false, status: 503, json: async () => ({ error: 'Service Unavailable' }) };
        }
        if (String(url).includes('siteData/publicContent')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ fields: { payload: { stringValue: JSON.stringify({ news: [] }) } } }),
          };
        }
        return { ok: true, status: 200, json: async () => [] };
      };

      let threw = false;
      let errMsg = '';
      try {
        await ogBuilder.generateStaticSharePagesToDist({
          distDir: ogOutageDir,
          publicContentJsonPath: path.join(ROOT, 'public/site-content.json'),
          baseUrl: ROOT_URL,
          basePath: '/',
          firebaseProjectId: 'mock-school-project',
          requireCompleteRemoteFirestore: true,
          customFetch: mockFailingFetch,
        });
      } catch (err) {
        threw = true;
        errMsg = err && err.message ? err.message : String(err);
      }

      assert.strictEqual(threw, true, 'Khi Firebase lỗi collection phải ném lỗi rõ ràng trong bản Production');
      assert.ok(errMsg.includes('activityItems'), 'Thông báo lỗi phải chỉ rõ nguồn activityItems bị lỗi');
      assert.strictEqual(
        fs.readFileSync(existingShareFile, 'utf8'),
        sentinelHtml,
        'Trang Open Graph hợp lệ đang hoạt động KHÔNG ĐƯỢC bị ghi đè khi Firebase mất kết nối'
      );
      assert.strictEqual(
        fs.readFileSync(existingManifestPath, 'utf8'),
        sentinelManifest,
        'share-manifest.json hợp lệ KHÔNG ĐƯỢC bị ghi đè khi Firebase mất kết nối'
      );

      // Ngược lại: khi tất cả collection trả HTTP 200 (kể cả 1 số collection thực sự rỗng []) và có bài viết -> thành công với firestoreStatus=verified-complete
      const mockHealthyFetch = async (url, init) => {
        const body = String(init?.body || '');
        if (String(url).includes('siteData/publicContent')) {
          return { ok: false, status: 404, json: async () => ({}) };
        }
        if (body.includes('newsItems')) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                document: {
                  name: 'projects/mock/databases/(default)/documents/newsItems/news-live-1',
                  fields: {
                    title: { stringValue: 'Tin thật từ Firestore' },
                    summary: { stringValue: 'Mô tả bài viết thật' },
                    imageUrl: { stringValue: 'https://ik.imagekit.io/anhtruonghoc/demo.jpg' },
                    status: { stringValue: 'published' },
                  },
                },
              },
            ],
          };
        }
        // Các collection khác thực sự rỗng (HTTP 200, [])
        return { ok: true, status: 200, json: async () => [] };
      };

      const healthyResult = await ogBuilder.generateStaticSharePagesToDist({
        distDir: ogOutageDir,
        publicContentJsonPath: path.join(ROOT, 'public/site-content.json'),
        baseUrl: ROOT_URL,
        basePath: '/',
        firebaseProjectId: 'mock-school-project',
        requireCompleteRemoteFirestore: true,
        customFetch: mockHealthyFetch,
      });
      assert.strictEqual(healthyResult.source, 'firestore');
      assert.strictEqual(healthyResult.firestoreStatus, 'verified-complete');
      assert.strictEqual(healthyResult.diagnostics.failedSources.length, 0);
      assert.strictEqual(healthyResult.count, 1);

      passed += 1;
      console.log(`✅ [PASS ${total}] 11. Open Graph khi Firebase mất kết nối: báo lỗi rõ, KHÔNG coi lỗi là rỗng và KHÔNG ghi đè trang OG đang hoạt động`);
    } catch (err) {
      console.error(`❌ [FAIL ${total}] 11. Open Graph khi Firebase mất kết nối`);
      console.error(err && err.stack ? err.stack : err);
      process.exitCode = 1;
    } finally {
      fs.rmSync(ogOutageDir, { recursive: true, force: true });
    }

    // Test 12: Audit legacy URLs phân biệt Firestore HTTP 503 (incomplete) với Firestore HTTP 200 rỗng (clean)
    total += 1;
    try {
      const outageReport = await auditModAsync.runLegacyUrlAudit({
        projectId: 'mock-school-project',
        localOnly: false,
        customFetch: async (_url, init) => {
          if (String(init?.body || '').includes('activityItems')) {
            return { ok: false, status: 503, json: async () => ({}) };
          }
          if (String(_url).includes('siteData/publicContent')) {
            return { ok: false, status: 404, json: async () => ({}) };
          }
          return { ok: true, status: 200, json: async () => [] };
        },
      });
      assert.strictEqual(outageReport.auditStatus, 'incomplete', 'Lỗi Firestore phải trả auditStatus=incomplete, KHÔNG được báo clean');
      assert.strictEqual(outageReport.complete, false);
      assert.ok(outageReport.uncheckedSources.some((u) => u.source === 'firestore:activityItems' && u.status === 'error'));

      const cleanRemoteReport = await auditModAsync.runLegacyUrlAudit({
        projectId: 'mock-school-project',
        localOnly: false,
        customFetch: async (url) => {
          if (String(url).includes('siteData/publicContent')) {
            return { ok: false, status: 404, json: async () => ({}) };
          }
          return { ok: true, status: 200, json: async () => [] };
        },
      });
      assert.strictEqual(cleanRemoteReport.auditStatus, 'clean');
      assert.strictEqual(cleanRemoteReport.complete, true);
      assert.strictEqual(cleanRemoteReport.uncheckedSources.length, 0);
      assert.strictEqual(cleanRemoteReport.totalFindings, 0);

      passed += 1;
      console.log(`✅ [PASS ${total}] 12. Audit liên kết cũ phân biệt chính xác lỗi truy vấn Firestore (incomplete) với kết quả sạch (clean)`);
    } catch (err) {
      console.error(`❌ [FAIL ${total}] 12. Audit liên kết cũ phân biệt lỗi truy vấn vs kết quả sạch`);
      console.error(err && err.stack ? err.stack : err);
      process.exitCode = 1;
    }
  }

  runAsyncChecks().finally(() => {
    fs.rmSync(rootDist, { recursive: true, force: true });
    fs.rmSync(legacyDist, { recursive: true, force: true });
    console.log(`\n=== KẾT QUẢ: ${passed}/${total} kiểm thử chuyển địa chỉ gốc, bảo mật & Open Graph ĐẠT ===`);
    if (passed !== total) {
      process.exit(1);
    }
  });
} catch (err) {
  fs.rmSync(rootDist, { recursive: true, force: true });
  fs.rmSync(legacyDist, { recursive: true, force: true });
  throw err;
}
