const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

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

console.log('=== KIỂM THỬ AN TOÀN WORKFLOW GITHUB PAGES & PHÂN TÁCH REPOSITORY ===\n');

const refreshWf = read('.github/workflows/refresh-share-pages.yml');
const mainWf = read('.github/workflows/main.yml');
const syncWf = read('.github/workflows/sync-aistudio.yml');
const viteConfig = read('vite.config.ts');

test('1. Phân tách cứng repository chính (truongthleloipongdrang/truongthleloipongdrang) và kho AI Studio (truongthleloi-aistudio)', () => {
  assert.ok(
    refreshWf.includes('truongthleloipongdrang/truongthleloipongdrang'),
    'refresh-share-pages.yml phải khóa cứng tên repository website chính'
  );
  assert.ok(
    refreshWf.includes("github.repository == 'truongthleloipongdrang/truongthleloipongdrang'"),
    'Job deploy phải kiểm tra cứng github.repository là repo website chính'
  );
  assert.ok(
    syncWf.includes('truongthleloipongdrang/truongthleloi-aistudio'),
    'sync-aistudio.yml xác nhận kho nguồn AI Studio là truongthleloi-aistudio'
  );
});

test('2. Tuyệt đối KHÔNG dùng enablement: true để tránh tự bật GitHub Pages trên repo khác', () => {
  assert.strictEqual(/enablement\s*:\s*true/i.test(refreshWf), false, 'Cấm enablement: true trong refresh-share-pages.yml');
  assert.strictEqual(/enablement\s*:\s*true/i.test(mainWf), false, 'Cấm enablement: true trong main.yml');
});

test('3. Kiểm tra chỉ-đọc build_type của GitHub Pages trước khi chạy configure-pages (không tự chuyển từ Deploy from a branch)', () => {
  assert.ok(refreshWf.includes('id: pages_guard'), 'Phải có bước pages_guard kiểm tra nguồn Pages');
  assert.ok(refreshWf.includes('build_type'), 'Phải kiểm tra trường build_type từ Pages API');
  assert.ok(
    refreshWf.includes('if: steps.repo_guard.outputs.is_main_website_repo == \'true\' && steps.pages_guard.outputs.can_deploy_pages == \'true\''),
    'configure-pages và upload-pages-artifact chỉ được chạy khi đúng repo chính VÀ build_type=workflow'
  );
});

test('4. Kiểm tra đúng permissions (contents: read, pages: write, id-token: write) và concurrency an toàn', () => {
  assert.ok(refreshWf.includes('contents: read'));
  assert.ok(refreshWf.includes('pages: write'));
  assert.ok(refreshWf.includes('id-token: write'));
  assert.ok(refreshWf.includes('group: "pages"'), 'Phải dùng chung concurrency group "pages" với main.yml của website chính');
  assert.ok(refreshWf.includes('cancel-in-progress: false'), 'Không hủy bản deploy Pages đang chạy giữa chừng');
});

test('5. Không xung đột push với quy trình deploy cũ & bảo toàn 3 tệp SEO của website chính', () => {
  assert.strictEqual(/^\s*push\s*:/m.test(refreshWf), false, 'refresh-share-pages.yml không nên có trigger push tranh chấp với main.yml của repo chính');
  assert.ok(refreshWf.includes('workflow_dispatch:'), 'Phải có nút chạy thủ công workflow_dispatch');
  assert.ok(refreshWf.includes('schedule:'), 'Phải có lịch làm mới định kỳ');
  assert.ok(refreshWf.includes('google0e237b742541a6c7.html'), 'Phải giữ nguyên file xác minh Google Search Console');
  assert.ok(refreshWf.includes('sitemap.xml'), 'Phải giữ nguyên sitemap.xml');
  assert.ok(refreshWf.includes('robots.txt'), 'Phải giữ nguyên robots.txt');
});

test('6. Kiểm tra cấu hình actions/configure-pages@v5, actions/upload-pages-artifact@v3 (path: ./dist) và actions/deploy-pages@v4', () => {
  assert.ok(refreshWf.includes('uses: actions/configure-pages@v5'));
  assert.ok(refreshWf.includes('uses: actions/upload-pages-artifact@v3'));
  assert.ok(refreshWf.includes('path: ./dist'));
  assert.ok(refreshWf.includes('uses: actions/deploy-pages@v4'));
  assert.ok(refreshWf.includes('https://truongthleloipongdrang.github.io/truongthleloipongdrang/'));
});

test('7. Xác nhận vite.config.ts tự động tạo trang Open Graph trên mọi bản build GitHub Pages (tương thích 100% với main.yml cũ)', () => {
  assert.ok(viteConfig.includes('leLoiStaticOgSharePlugin'));
  assert.ok(viteConfig.includes("isGithubActions = process.env.GITHUB_ACTIONS === 'true'"));
  assert.ok(viteConfig.includes("'/truongthleloipongdrang/'"));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', 'index.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', 'share-manifest.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', '404.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', 'share')));
});

test('8. Kiểm tra main.yml chuẩn hóa build địa chỉ cũ, KHÔNG ghi đè sitemap/robots, KHÔNG truyền GEMINI_API_KEY vào client build & đầy đủ cổng bảo mật', () => {
  const { execFileSync } = require('child_process');
  const deployRootWf = read('.github/workflows/deploy-root-site.yml');

  // 1. Đúng biến môi trường được vite.config.ts hỗ trợ cho địa chỉ cũ (tách biệt base path & canonical địa chỉ gốc)
  assert.ok(mainWf.includes('VITE_DEPLOY_TARGET: github-pages-legacy'));
  assert.ok(mainWf.includes('VITE_BASE_PATH: /truongthleloipongdrang/'));
  assert.ok(mainWf.includes('VITE_PUBLIC_SITE_URL: https://truongthleloipongdrang.github.io/truongthleloipongdrang/'));
  assert.ok(mainWf.includes('VITE_CANONICAL_SITE_URL: https://truongthleloipongdrang.github.io/'));
  assert.ok(refreshWf.includes('VITE_CANONICAL_SITE_URL: https://truongthleloipongdrang.github.io/'));
  assert.ok(deployRootWf.includes('VITE_CANONICAL_SITE_URL: https://truongthleloipongdrang.github.io/'));
  assert.ok(mainWf.includes('VITE_FIREBASE_API_KEY: ${{ vars.VITE_FIREBASE_API_KEY }}'));
  assert.ok(mainWf.includes('VITE_FIREBASE_PROJECT_ID: ${{ vars.VITE_FIREBASE_PROJECT_ID }}'));
  assert.ok(mainWf.includes('VITE_FIREBASE_AUTH_DOMAIN: ${{ vars.VITE_FIREBASE_AUTH_DOMAIN }}'));
  assert.ok(mainWf.includes('VITE_FIREBASE_ADMIN_EMAIL: ${{ vars.VITE_FIREBASE_ADMIN_EMAIL }}'));
  assert.ok(mainWf.includes('REQUIRE_REMOTE_OG_FETCH:'));

  // 2. Tuyệt đối KHÔNG ghi đè sitemap.xml / robots.txt từ public/ sau khi Vite đã build
  assert.strictEqual(/cp\s+.*public\/sitemap\.xml/i.test(mainWf), false, 'main.yml không được cp public/sitemap.xml ghi đè dist/');
  assert.strictEqual(/cp\s+.*public\/robots\.txt/i.test(mainWf), false, 'main.yml không được cp public/robots.txt ghi đè dist/');
  assert.strictEqual(/cp\s+.*public\/sitemap\.xml/i.test(refreshWf), false, 'refresh-share-pages.yml không được cp public/sitemap.xml ghi đè dist/');
  assert.strictEqual(/cp\s+.*public\/robots\.txt/i.test(refreshWf), false, 'refresh-share-pages.yml không được cp public/robots.txt ghi đè dist/');
  assert.ok(mainWf.includes('public/google0e237b742541a6c7.html'), 'main.yml phải giữ nguyên mã xác minh Google Search Console');

  // 3. Không truyền GEMINI_API_KEY vào bước npm run build của cả 3 workflow triển khai tĩnh
  assert.strictEqual(/GEMINI_API_KEY:\s*\$\{\{\s*secrets\.GEMINI_API_KEY\s*\}\}/.test(mainWf), false, 'main.yml không truyền GEMINI_API_KEY vào client build');
  assert.strictEqual(/GEMINI_API_KEY:\s*\$\{\{\s*secrets\.GEMINI_API_KEY\s*\}\}/.test(refreshWf), false, 'refresh-share-pages.yml không truyền GEMINI_API_KEY vào client build');
  assert.strictEqual(/GEMINI_API_KEY:\s*\$\{\{\s*secrets\.GEMINI_API_KEY\s*\}\}/.test(deployRootWf), false, 'deploy-root-site.yml không truyền GEMINI_API_KEY vào client build');

  // 4. Đầy đủ TypeScript, 5 bộ kiểm thử, cổng PII/secret và xác minh Open Graph Firestore
  assert.ok(mainWf.includes('npx tsc --noEmit'));
  assert.ok(mainWf.includes('node tests/root-migration-dual-build-verification.cjs'));
  assert.ok(mainWf.includes('node tests/og-preview-static-pages-verification.cjs'));
  assert.ok(mainWf.includes('node tests/article-sharing-deeplink-verification.cjs'));
  assert.ok(mainWf.includes('node tests/github-pages-workflow-safety-verification.cjs'));
  assert.ok(mainWf.includes('node tests/security-sync-verification.cjs'));
  assert.ok(mainWf.includes('dist/admissions.json'));
  assert.ok(mainWf.includes('dist/feedback.json'));
  assert.ok(mainWf.includes('dist/privateStudents.json'));
  assert.ok(mainWf.includes('dist/assets/aistudio'));
  assert.ok(mainWf.includes('verified-complete'));

  // 5. Không xung đột concurrency & không triển khai nhầm sang repo gốc
  assert.ok(mainWf.includes('group: "pages"'), 'main.yml phải dùng chung concurrency group "pages" với refresh-share-pages.yml');
  assert.ok(deployRootWf.includes('group: "deploy-root-site"'), 'deploy-root-site.yml phải dùng concurrency group độc lập');
  assert.strictEqual(mainWf.includes('truongthleloipongdrang/truongthleloipongdrang.github.io'), false, 'main.yml tuyệt đối không được trỏ sang repository website gốc');
  assert.ok(mainWf.includes('LEGACY_PAGES_DEPLOY_DISABLED'), 'main.yml phải có công tắc chuẩn bị ngừng địa chỉ cũ cho giai đoạn sau');

  // 6. Thực thi thực tế script publish_gate của main.yml cho các kịch bản chặn/cho phép
  const gateMatch = mainWf.match(/id:\s*publish_gate[\s\S]*?run:\s*\|\n([\s\S]*?)\n\s*- name:\s*Configure GitHub Pages/);
  assert.ok(gateMatch, 'Phải tìm thấy script publish_gate trong main.yml');
  const gateScript = gateMatch[1].replace(/^ {10}/gm, '');

  function runMainPublishGate(envVars) {
    const tmpOut = path.join(ROOT, `.tmp-main-gate-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    fs.writeFileSync(tmpOut, '', 'utf8');
    try {
      execFileSync('bash', ['-c', gateScript], {
        cwd: ROOT,
        stdio: 'pipe',
        env: { ...process.env, GITHUB_OUTPUT: tmpOut, ...envVars },
      });
      const out = fs.readFileSync(tmpOut, 'utf8');
      const m = out.match(/ready=(true|false)/);
      return { exitCode: 0, ready: m ? m[1] : null };
    } catch (err) {
      return { exitCode: err.status || 1, ready: 'false' };
    } finally {
      fs.rmSync(tmpOut, { force: true });
    }
  }

  // Nhánh thử nghiệm / PR -> chặn (ready=false, exit 0)
  assert.deepStrictEqual(
    runMainPublishGate({ IS_MAIN_PROD: 'false', LEGACY_DISABLED: '', OG_VERIFIED_FOR_PUBLISH: 'true', CAN_DEPLOY_PAGES: 'true' }),
    { exitCode: 0, ready: 'false' }
  );
  // Khi bật LEGACY_PAGES_DEPLOY_DISABLED=true trong tương lai -> ngừng xuất bản địa chỉ cũ êm ái
  assert.deepStrictEqual(
    runMainPublishGate({ IS_MAIN_PROD: 'true', LEGACY_DISABLED: 'true', OG_VERIFIED_FOR_PUBLISH: 'true', CAN_DEPLOY_PAGES: 'true' }),
    { exitCode: 0, ready: 'false' }
  );
  // Khi Open Graph Firestore chưa xác minh đầy đủ -> báo lỗi (exit 1) và chặn xuất bản
  assert.strictEqual(
    runMainPublishGate({ IS_MAIN_PROD: 'true', LEGACY_DISABLED: '', OG_VERIFIED_FOR_PUBLISH: 'false', CAN_DEPLOY_PAGES: 'true' }).exitCode,
    1
  );
  // Khi hội đủ điều kiện trên nhánh main trong giai đoạn chuyển tiếp -> cho phép xuất bản địa chỉ cũ
  assert.deepStrictEqual(
    runMainPublishGate({ IS_MAIN_PROD: 'true', LEGACY_DISABLED: '', OG_VERIFIED_FOR_PUBLISH: 'true', CAN_DEPLOY_PAGES: 'true' }),
    { exitCode: 0, ready: 'true' }
  );
});

console.log(`\n=== KẾT QUẢ: ${passed}/${total} kiểm tra an toàn GitHub Pages workflow ĐẠT 100% ===`);
if (passed !== total) {
  process.exit(1);
}
