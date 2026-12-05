import { cp, mkdir, rm } from 'node:fs/promises';

const output = new URL('../dist/', import.meta.url);
await rm(output, { recursive: true, force: true });
await mkdir(output);

// Entry documents are bundled with the function and stay outside static output.
for (const path of ['assets', 'css', 'js', 'l3vin201', 'privacy.html', 'howto.html', 'robots.txt', 'sitemap.xml']) {
  await cp(new URL('../' + path, import.meta.url), new URL(path, output), { recursive: true });
}
