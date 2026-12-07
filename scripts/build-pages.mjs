import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Publish only the reviewed archive and the files needed to render it.
// The hourly collector has its own output directory and is never invoked here.
const root = new URL('../', import.meta.url);
const archive = new URL('public-archive/', root);
const site = new URL('site/', root);
const output = new URL('out/pages/', root);
const manifestFile = await readFile(new URL('manifest.json', archive));
const manifest = JSON.parse(manifestFile);
if (manifest.schemaVersion !== 2 || manifest.source !== 'archive' ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    manifest.snapshot !== `snapshots/${manifest.sha256}.json` ||
    !Number.isFinite(Date.parse(manifest.checkedAt))) {
  throw new Error('公开归档的清单无效。');
}
const data = await readFile(new URL(manifest.snapshot, archive));
if (createHash('sha256').update(data).digest('hex') !== manifest.sha256) {
  throw new Error('公开归档文件与清单的内容校验值不一致。');
}
const snapshot = JSON.parse(data);
if (snapshot.schemaVersion !== 2 || snapshot.checkedAt !== manifest.checkedAt ||
    !Array.isArray(snapshot.products) || !snapshot.products.length ||
    snapshot.products.length !== manifest.productCount) {
  throw new Error('公开归档的商品数或核验时间不一致。');
}
await mkdir(new URL('data/snapshots/', output), { recursive: true });
await mkdir(new URL('reviews/', output), { recursive: true });
// Keep every page revision paired with the exact stylesheet and module graph it uses.
// Generate assets alongside the old URLs so import.meta.url and other relative URLs still work.
const emitted = new Map();
const htmlAssets = /(<(?:script\b[^>]*?\bsrc|link\b[^>]*?\bhref)\s*=\s*["']\.\/)([\w.-]+\.(?:m?js|css))(?=["'])/gi;
const moduleImports = /(\b(?:from\s*|import\s*(?:\(\s*)?)["']\.\/)([\w.-]+\.m?js)(?=["'])/g;

async function pinReferences(text, pattern, ancestors) {
  for (const match of text.matchAll(pattern)) {
    const name = match[2];
    if (emitted.has(name)) continue;
    if (ancestors.includes(name)) throw new Error('Circular browser module import: ' + [...ancestors, name].join(' → '));
    const original = await readFile(new URL(name, site), 'utf8');
    // GitHub serves LF blobs even when a Windows working copy uses CRLF.
    let content = original.replace(/\r\n/g, '\n');
    const ext = extname(name);
    if (ext !== '.css') content = await pinReferences(content, moduleImports, [...ancestors, name]);
    const hash = createHash('sha256').update(content).digest('hex');
    const pinned = name.slice(0, -ext.length) + '.' + hash + ext;
    await writeFile(new URL(pinned, output), content);
    await copyFile(new URL(name, site), new URL(name, output)); // Compatibility with earlier unversioned pages.
    emitted.set(name, pinned);
  }
  return text.replace(pattern, (_, prefix, name) => prefix + emitted.get(name));
}

const index = await pinReferences(await readFile(new URL('index.html', site), 'utf8'), htmlAssets, []);
await copyFile(new URL('reviews/plus-warranty.json', site), new URL('reviews/plus-warranty.json', output));
await writeFile(new URL('data/' + manifest.snapshot, output), data);
await writeFile(new URL('data/manifest.json', output), manifestFile);
await writeFile(new URL('.nojekyll', output), '');
await writeFile(new URL('index.html', output), index);
console.log(`${snapshot.products.length} 条公开报价 · ${manifest.checkedAt} · ${fileURLToPath(output)}`);
