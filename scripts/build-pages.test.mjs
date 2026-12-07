import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const sha = text => createHash('sha256').update(text).digest('hex');

test('published entry pins the complete module graph and preserves the previous page across upgrades', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'catalog-pages-build-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  for (const dir of ['scripts', 'site/reviews', 'public-archive/snapshots']) await mkdir(join(temp, dir), { recursive: true });
  const builder = join(temp, 'scripts/build-pages.mjs');
  await copyFile(new URL('./build-pages.mjs', import.meta.url), builder);
  const checkedAt = '2026-11-18T10:51:55Z';
  const snapshot = JSON.stringify({ schemaVersion: 2, checkedAt, products: [{}] });
  const snapshotName = 'snapshots/' + sha(snapshot) + '.json';
  await writeFile(join(temp, 'public-archive', snapshotName), snapshot);
  await writeFile(join(temp, 'public-archive/manifest.json'), JSON.stringify({
    source: 'archive', schemaVersion: 2, checkedAt, snapshot: snapshotName, sha256: sha(snapshot), productCount: 1
  }));

  const put = (name, source) => writeFile(join(temp, 'site', name), source);
  const out = name => readFile(join(temp, 'out/pages', name), 'utf8');
  await put('index.html', '<link rel="stylesheet" href="./style.css"><script type="module" src="./app.js"></script>');
  await put('reviews/plus-warranty.json', '{}');
  await put('style.css', 'main { display: block; }\r\n');
  const appSource = "import { value } from './catalog-view.mjs';\r\nexport const result = value;";
  await put('app.js', appSource);
  await put('catalog-view.mjs', 'export const value = 1;\r\n');
  async function build() {
    await exec(process.execPath, [builder]);
    const index = await out('index.html');
    const app = index.match(/src="\.\/(app\.([a-f0-9]{64})\.js)"/);
    const css = index.match(/href="\.\/(style\.([a-f0-9]{64})\.css)"/);
    const catalog = (await out(app[1])).match(/from '\.\/(catalog-view\.([a-f0-9]{64})\.mjs)'/);
    for (const match of [app, css, catalog]) assert.equal(sha(await out(match[1])), match[2]);
    return { index, app: app[1], catalog: catalog[1], css: css[1] };
  }

  const first = await build();
  await put('catalog-view.mjs', 'export const value = 1;\n');
  assert.deepEqual(await build(), first, 'checkout line endings do not change asset identity');
  await put('catalog-view.mjs', 'export const value = 2;\n');
  const next = await build();
  assert.notEqual(first.app, next.app, 'dependency changes also update the entry URL');
  assert.notEqual(first.catalog, next.catalog);
  assert.equal(first.css, next.css);
  assert.ok((await out(first.app)).includes(first.catalog));
  assert.equal(await out(first.catalog), 'export const value = 1;\n');
  assert.equal(await out(next.catalog), 'export const value = 2;\n');
  assert.equal(await out('app.js'), appSource);
});
