import { defineConfig } from 'astro/config';

// Static site: every page is plain HTML built from packages/data at build time.
// Small scripts add the weight calculator and filters; pages work without them.
export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  server: { port: 4321 },
});
