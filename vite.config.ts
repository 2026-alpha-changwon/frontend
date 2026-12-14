import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { API_ORIGIN } from './src/model';

const proxy = {
  '/api/': {
    target: API_ORIGIN,
    changeOrigin: true,
    rewrite: (path: string) => path.slice(4),
  },
};

function licenseFooter() {
  const read = (path: string) =>
    readFileSync(new URL(`./node_modules/${path}`, import.meta.url), 'utf8').trim();

  const licenses = [
    'React, React DOM, Scheduler and Feather (MIT)',
    'Feather: Copyright (c) 2013-2023 Cole Bemis',
    read('react/LICENSE'),
    read('lucide-react/LICENSE'),
    read('vite/LICENSE.md').split('# Licenses of bundled dependencies')[0].trim(),
    read('esbuild/LICENSE.md'),
  ];
  return `/*!\n${licenses.join('\n\n')}\n*/`;
}

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  build: {
    rollupOptions: { output: { footer: licenseFooter } },
  },
});
