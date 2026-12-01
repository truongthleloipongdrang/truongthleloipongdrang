import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin } from 'vite';
import { generateStaticSharePagesToDist } from './src/ogShareBuilder';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function leLoiStaticOgSharePlugin(options: {
  basePath: string;
  baseUrl: string;
}): Plugin {
  return {
    name: 'leloi-static-og-share-pages',
    apply: 'build',
    async closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const publicContentJsonPath = path.resolve(__dirname, 'public/site-content.json');
      const firebaseProjectId = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
      const skipRemoteFirestore = process.env.SKIP_REMOTE_OG_FETCH === 'true';

      try {
        const result = await generateStaticSharePagesToDist({
          distDir,
          publicContentJsonPath,
          baseUrl: options.baseUrl,
          basePath: options.basePath,
          firebaseProjectId: firebaseProjectId || undefined,
          skipRemoteFirestore,
        });
        console.log(
          `[OG Share Builder] Đã tạo ${result.count} trang chia sẻ Open Graph riêng (nguồn: ${result.source})`
        );
      } catch (err) {
        console.warn(
          '[OG Share Builder] Lỗi khi tạo trang chia sẻ tĩnh:',
          (err as Error)?.message || err
        );
      }
    },
  };
}

export default defineConfig(({command, mode}) => {
  const isGithubActions = process.env.GITHUB_ACTIONS === 'true';
  const isGithubPages = isGithubActions || process.env.VITE_DEPLOY_TARGET === 'github-pages';
  const isProductionBuild = command === 'build' || mode === 'production';

  // Preview mode is allowed ONLY when:
  // - NOT a GitHub Pages deployment build (which is strictly production with Firebase Auth only)
  // - AND explicitly allowed by build target (dev server or AI Studio container build)
  const isPreviewAllowed = !isGithubPages && (command === 'serve' || process.env.VITE_ALLOW_PREVIEW === 'true' || process.env.AI_STUDIO === 'true' || !isGithubActions);
  const resolvedBase =
    process.env.VITE_BASE_PATH ||
    (command === 'serve' ? '/' : isGithubPages ? '/truongthleloipongdrang/' : './');
  const resolvedSiteUrl =
    process.env.VITE_PUBLIC_SITE_URL ||
    'https://truongthleloipongdrang.github.io/truongthleloipongdrang/';

  return {
    // Base path: '/truongthleloipongdrang/' for GitHub Actions Pages, './' for Google AI Studio / universal builds, '/' for local dev server
    base: resolvedBase,
    plugins: [
      react(),
      tailwindcss(),
      leLoiStaticOgSharePlugin({
        basePath: isGithubPages ? '/truongthleloipongdrang/' : '/',
        baseUrl: resolvedSiteUrl,
      }),
    ],
    define: {
      __IS_PRODUCTION_BUILD__: JSON.stringify(isProductionBuild),
      __IS_GITHUB_PAGES_BUILD__: JSON.stringify(isGithubPages),
      __ALLOW_PREVIEW_MODE__: JSON.stringify(isPreviewAllowed),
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
