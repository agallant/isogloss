import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/**
 * Emits the web app manifest and a service worker that precaches every file of the build.
 * Hand-rolled because the app has no runtime network traffic at all: "precache everything,
 * serve it cache-first" needs about forty lines, not a library.
 */
export function pwa(base: string): Plugin {
  let publicDir = '';
  const manifest = {
    name: 'Isogloss',
    short_name: 'Isogloss',
    description: 'Grow a world where languages evolve, then listen to it, map it and decipher it.',
    id: base,
    start_url: base,
    scope: base,
    display: 'standalone',
    orientation: 'any',
    background_color: '#eef4f5',
    theme_color: '#eef4f5',
    categories: ['education', 'games'],
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };

  return {
    name: 'isogloss-pwa',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== `${base}manifest.webmanifest`) return next();
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(JSON.stringify(manifest));
      });
    },
    generateBundle: {
      // After Vite's own HTML plugin, so index.html is in the bundle and gets precached.
      order: 'post',
      handler(_options, bundle) {
        const json = JSON.stringify(manifest, null, 2);
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: json });
        // The Open Font License asks that its text travel with the fonts.
        const licence = readFileSync(resolve(import.meta.dirname, '../src/assets/fonts/OFL.txt'));
        this.emitFile({ type: 'asset', fileName: 'fonts-OFL.txt', source: licence });

        const hash = createHash('sha256').update(json).update(licence);
        const files = new Set(['manifest.webmanifest']);
        for (const [name, item] of Object.entries(bundle)) {
          files.add(name);
          hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
        }
        for (const path of walk(publicDir)) {
          files.add(relative(publicDir, path).split(sep).join('/'));
          hash.update(readFileSync(path));
        }
        if (!files.has('index.html')) this.error('index.html is missing from the precache list');
        const template = readFileSync(resolve(import.meta.dirname, 'sw.js'), 'utf8');
        const source = template
          .replace("'__VERSION__'", () => JSON.stringify(hash.digest('hex').slice(0, 12)))
          .replace("['__FILES__']", () => JSON.stringify([...files].sort()));
        this.emitFile({ type: 'asset', fileName: 'sw.js', source });
      },
    },
  };
}
