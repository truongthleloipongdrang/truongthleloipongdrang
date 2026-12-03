import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin } from 'vite';
import {
  generateStaticSharePagesToDist,
  SCHOOL_LEGACY_SUBPATH_BASE_URL,
  SCHOOL_ROOT_BASE_URL,
} from './src/ogShareBuilder';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function normalizeBasePath(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === './') return trimmed || '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function normalizeSiteUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return SCHOOL_ROOT_BASE_URL;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

function buildTargetSitemapXml(siteUrl: string): string {
  const safeUrl = normalizeSiteUrl(siteUrl);
  const today = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${safeUrl}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
}

function buildTargetRobotsTxt(siteUrl: string): string {
  const safeUrl = normalizeSiteUrl(siteUrl);
  return `# robots.txt for Truong Tieu Hoc Le Loi - Xa Pong Drang, Dak Lak
User-agent: *
Allow: /

Sitemap: ${safeUrl}sitemap.xml
`;
}

function leLoiStaticOgSharePlugin(options: {
  basePath: string;
  baseUrl: string;
  canonicalUrl: string;
  isGithubPages: boolean;
  outDir: string;
}): Plugin {
  const normalizedBaseUrl = normalizeSiteUrl(options.baseUrl);
  const normalizedCanonicalUrl = normalizeSiteUrl(options.canonicalUrl);

  return {
    name: 'leloi-static-og-share-pages',
    apply: 'build',
    transformIndexHtml(html) {
      let transformed = html;

      // Thay toàn bộ URL gốc mặc định trong index.html sang đúng địa chỉ đích của bản build (gốc '/' hoặc thư mục cũ '/truongthleloipongdrang/')
      if (normalizedBaseUrl !== SCHOOL_ROOT_BASE_URL) {
        transformed = transformed.split(SCHOOL_ROOT_BASE_URL).join(normalizedBaseUrl);
      }

      // Với bản build địa chỉ gốc GitHub Pages ('/'), chuẩn hóa toàn bộ đường dẫn favicon & manifest sang đường dẫn gốc tuyệt đối '/'
      if (options.isGithubPages && options.basePath === '/') {
        transformed = transformed
          .replace(/href="\.\/favicon\.svg"/g, 'href="/favicon.svg"')
          .replace(/href="\.\/favicon-96x96\.png"/g, 'href="/favicon-96x96.png"')
          .replace(/href="\.\/favicon-192x192\.png"/g, 'href="/favicon-192x192.png"')
          .replace(/href="\.\/apple-touch-icon\.png"/g, 'href="/apple-touch-icon.png"')
          .replace(/href="\.\/manifest\.webmanifest"/g, 'href="/manifest.webmanifest"');
      }

      // Cho phép cấu hình riêng canonical URL (ví dụ giai đoạn chuyển tiếp khi chuẩn hóa canonical từ địa chỉ cũ về địa chỉ gốc)
      if (normalizedCanonicalUrl !== normalizedBaseUrl) {
        transformed = transformed.replace(
          /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/i,
          `<link rel="canonical" href="${normalizedCanonicalUrl}" />`
        );
      }

      return transformed;
    },
    async closeBundle() {
      const distDir = path.resolve(__dirname, options.outDir);
      const publicContentJsonPath = path.resolve(__dirname, 'public/site-content.json');
      const firebaseProjectId = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
      const skipRemoteFirestore = process.env.SKIP_REMOTE_OG_FETCH === 'true';
      const requireCompleteRemoteFirestore =
        !skipRemoteFirestore &&
        (process.env.REQUIRE_REMOTE_OG_FETCH === 'true' ||
          (options.isGithubPages && Boolean(firebaseProjectId)));

      // BẢO VỆ DỮ LIỆU CÁ NHÂN: Loại bỏ tuyệt đối các tệp riêng tư / mẫu thử dev khỏi mọi bản build Production trong dist/
      const forbiddenDistArtifacts = [
        'admissions.json',
        'feedback.json',
        'privateStudents.json',
        'assets/aistudio',
        '.env',
        '.env.local',
        '.env.production',
        '.env.development',
      ];
      for (const rel of forbiddenDistArtifacts) {
        const targetPath = path.join(distDir, rel);
        if (fs.existsSync(targetPath)) {
          fs.rmSync(targetPath, { recursive: true, force: true });
        }
      }

      // Lớp bảo vệ kép: bảo đảm dist/site-content.json (nếu có) không bao giờ chứa danh sách học sinh
      const distSiteContentPath = path.join(distDir, 'site-content.json');
      if (fs.existsSync(distSiteContentPath)) {
        try {
          const parsedSiteContent = JSON.parse(fs.readFileSync(distSiteContentPath, 'utf8'));
          if (parsedSiteContent && typeof parsedSiteContent === 'object') {
            parsedSiteContent.students = [];
            fs.writeFileSync(
              distSiteContentPath,
              `${JSON.stringify(parsedSiteContent, null, 2)}\n`,
              'utf8'
            );
          }
        } catch {
          // Bỏ qua nếu không phải JSON hợp lệ
        }
      }

      try {
        const result = await generateStaticSharePagesToDist({
          distDir,
          publicContentJsonPath,
          baseUrl: normalizedBaseUrl,
          basePath: options.basePath,
          firebaseProjectId: firebaseProjectId || undefined,
          skipRemoteFirestore,
          requireCompleteRemoteFirestore,
        });

        // Đồng bộ sitemap.xml và robots.txt đúng với địa chỉ triển khai đích (chỉ chứa trang công khai, không có dữ liệu riêng tư/bản nháp)
        fs.writeFileSync(
          path.join(distDir, 'sitemap.xml'),
          buildTargetSitemapXml(normalizedCanonicalUrl),
          'utf8'
        );
        fs.writeFileSync(
          path.join(distDir, 'robots.txt'),
          buildTargetRobotsTxt(normalizedBaseUrl),
          'utf8'
        );

        // Với bản build địa chỉ gốc GitHub Pages ('/'), chuẩn hóa manifest.webmanifest theo địa chỉ gốc duy nhất
        if (options.isGithubPages && options.basePath === '/') {
          const manifestPath = path.join(distDir, 'manifest.webmanifest');
          if (fs.existsSync(manifestPath)) {
            try {
              const parsedManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
              parsedManifest.id = normalizedBaseUrl;
              parsedManifest.start_url = '/';
              parsedManifest.scope = '/';
              if (Array.isArray(parsedManifest.icons)) {
                parsedManifest.icons = parsedManifest.icons.map((icon: Record<string, unknown>) => ({
                  ...icon,
                  src:
                    typeof icon.src === 'string'
                      ? icon.src.replace(/^\.\//, '/')
                      : icon.src,
                }));
              }
              fs.writeFileSync(
                manifestPath,
                `${JSON.stringify(parsedManifest, null, 2)}\n`,
                'utf8'
              );
            } catch {
              // Giữ nguyên manifest gốc nếu lỗi đọc
            }
          }
        }

        // Đảm bảo GitHub Pages không chạy Jekyll gây lỗi thư mục assets/ hoặc share/
        if (options.isGithubPages) {
          fs.writeFileSync(path.join(distDir, '.nojekyll'), '', 'utf8');
        }

        console.log(
          `[OG Share Builder] Đã tạo ${result.count} trang chia sẻ Open Graph riêng (nguồn: ${result.source}, trạng thái Firestore: ${result.firestoreStatus}, đích: ${normalizedBaseUrl})`
        );
      } catch (err) {
        const message = (err as Error)?.message || String(err);
        if (options.isGithubPages || requireCompleteRemoteFirestore) {
          console.error('[OG Share Builder] LỖI NGHIÊM TRỌNG TRONG BẢN BUILD PRODUCTION:', message);
          throw err;
        }
        console.warn('[OG Share Builder] Lỗi khi tạo trang chia sẻ tĩnh cục bộ:', message);
      }
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const deployTarget = (process.env.VITE_DEPLOY_TARGET || '').trim().toLowerCase();
  const isGithubActions = process.env.GITHUB_ACTIONS === 'true';
  const isGithubPagesRoot =
    deployTarget === 'github-pages-root' ||
    ((deployTarget === 'github-pages' || isGithubActions) &&
      (process.env.VITE_BASE_PATH || '').trim() === '/');
  const isGithubPagesLegacy =
    !isGithubPagesRoot &&
    (deployTarget === 'github-pages-legacy' ||
      deployTarget === 'github-pages' ||
      isGithubActions);
  const isGithubPages = isGithubPagesRoot || isGithubPagesLegacy;
  const isProductionBuild = command === 'build' || mode === 'production';

  // Preview mode is allowed ONLY when:
  // - NOT a GitHub Pages deployment build (both root & legacy GitHub Pages use strictly Firebase Auth)
  // - AND explicitly allowed by build target (dev server or AI Studio container build)
  const isPreviewAllowed =
    !isGithubPages &&
    (command === 'serve' ||
      process.env.VITE_ALLOW_PREVIEW === 'true' ||
      process.env.AI_STUDIO === 'true' ||
      !isGithubActions);

  // Hỗ trợ đồng thời 3 môi trường:
  // 1. Google AI Studio Preview / Dev: '/' (serve) hoặc './' (build cục bộ)
  // 2. GitHub Pages địa chỉ gốc (truongthleloipongdrang.github.io): '/'
  // 3. GitHub Pages thư mục cũ (truongthleloipongdrang.github.io/truongthleloipongdrang/): '/truongthleloipongdrang/'
  const explicitBasePath = (process.env.VITE_BASE_PATH || '').trim();
  const resolvedBase = explicitBasePath
    ? normalizeBasePath(explicitBasePath)
    : command === 'serve'
      ? '/'
      : isGithubPagesRoot
        ? '/'
        : isGithubPagesLegacy
          ? '/truongthleloipongdrang/'
          : './';

  const resolvedOgBasePath =
    resolvedBase === './' ? '/' : normalizeBasePath(resolvedBase);

  const defaultSiteUrl = isGithubPagesLegacy && !isGithubPagesRoot
    ? SCHOOL_LEGACY_SUBPATH_BASE_URL
    : SCHOOL_ROOT_BASE_URL;

  const resolvedSiteUrl = normalizeSiteUrl(
    process.env.VITE_PUBLIC_SITE_URL || defaultSiteUrl
  );
  const resolvedCanonicalUrl = normalizeSiteUrl(
    process.env.VITE_CANONICAL_SITE_URL || resolvedSiteUrl
  );
  const resolvedOutDir = (process.env.VITE_OUT_DIR || 'dist').trim() || 'dist';

  return {
    base: resolvedBase,
    build: {
      outDir: resolvedOutDir,
    },
    plugins: [
      react(),
      tailwindcss(),
      leLoiStaticOgSharePlugin({
        basePath: resolvedOgBasePath,
        baseUrl: resolvedSiteUrl,
        canonicalUrl: resolvedCanonicalUrl,
        isGithubPages,
        outDir: resolvedOutDir,
      }),
    ],
    define: {
      __IS_PRODUCTION_BUILD__: JSON.stringify(isProductionBuild),
      __IS_GITHUB_PAGES_BUILD__: JSON.stringify(isGithubPages),
      __ALLOW_PREVIEW_MODE__: JSON.stringify(isPreviewAllowed),
      __PUBLIC_SITE_URL__: JSON.stringify(resolvedSiteUrl),
      __CANONICAL_SITE_URL__: JSON.stringify(resolvedCanonicalUrl),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
