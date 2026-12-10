import { cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import type { PluginOption, UserConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(async ({ mode }): Promise<UserConfig> => {
  const plugins: PluginOption[] = [react(), tailwindcss()];
  // Keep both URLs live, without redirecting old installations or single-use links.
  // Both routes serve the same portal; origin-wide session keys remain unchanged.
  plugins.push({
    name: 'student-hub-dev-alias',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        for (const path of ['/student-hub', '/students-hub']) {
          if (url === path || url.startsWith(`${path}?`)) {
            res.writeHead(302, { Location: `${path}/${url.slice(path.length)}` })
            res.end()
            return
          }
        }
        if (url.startsWith('/students-hub/')) req.url = `/student-hub/${url.slice('/students-hub/'.length)}`
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        for (const path of ['/student-hub', '/students-hub']) {
          if (url === path || url.startsWith(`${path}?`)) {
            res.writeHead(302, { Location: `${path}/${url.slice(path.length)}` })
            res.end()
            return
          }
        }
        next()
      })
    },
  });
  plugins.push({
    name: 'copy-student-hub',
    apply: 'build',
    async closeBundle() {
      await Promise.all(['student-hub', 'students-hub'].map((path) =>
        cp(resolve(process.cwd(), 'student-hub'), resolve(process.cwd(), `dist/${path}`), { recursive: true, force: true })
      ));
    },
  });
  try {
    // Optional local tooling (git-ignored, absent in a clean checkout): adds data-source
    // attributes to DOM nodes for the visual editor. Never required to build or deploy.
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore -- the file does not exist in a clean checkout
    const m = await import('./.vite-source-tags.js');
    plugins.push(m.sourceTags());
  } catch {
    // not present — nothing to do
  }

  const env = loadEnv(mode, process.cwd(), ['VITE_', 'NEXT_PUBLIC_']);
  const processEnvDefines: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    processEnvDefines[`process.env.${key}`] = JSON.stringify(value);
  }

  return {
    base: './',
    plugins,
    // Bind on all interfaces and accept proxied preview hosts (e.g. *.e2b.app).
    server: {
      host: true,
      port: 5173,
      allowedHosts: true,
    },
    preview: {
      host: true,
      port: 4173,
      allowedHosts: true,
    },
    build: {
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          // Separate, long-cached vendor files: an app update re-downloads only the small app chunk.
          manualChunks(id: string) {
            if (id.includes('node_modules/framer-motion') || id.includes('node_modules/motion-')) return 'motion'
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react'
            if (id.includes('node_modules/lucide-react')) return 'icons'
          },
        },
      },
    },
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: processEnvDefines,
  };
})
