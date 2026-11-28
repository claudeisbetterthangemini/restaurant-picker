import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import appConfig from './app.config.json';

// Puts the app's name and colours (from app.config.json) into index.html
// and writes the web app manifest, so renaming the app is a one-file change.
function appShell(): Plugin {
  const manifest = {
    id: '/',
    name: appConfig.name,
    short_name: appConfig.shortName,
    description: appConfig.description,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    theme_color: appConfig.themeColor,
    background_color: appConfig.backgroundColor,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  const json = JSON.stringify(manifest, null, 2);
  return {
    name: 'app-shell',
    transformIndexHtml(html) {
      return html
        .replaceAll('%APP_NAME%', appConfig.name)
        .replaceAll('%APP_SHORT_NAME%', appConfig.shortName)
        .replaceAll('%APP_DESCRIPTION%', appConfig.description)
        .replaceAll('%THEME_COLOR%', appConfig.themeColor);
    },
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(json);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: json });
    },
  };
}

export default defineConfig({
  plugins: [react(), appShell()],
  define: {
    __APP_NAME__: JSON.stringify(appConfig.name),
  },
});
