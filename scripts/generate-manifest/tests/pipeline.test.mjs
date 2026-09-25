import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ArticleMetadataError, collectEntries, generateManifest, migrateArticles } from '../index.mjs';

function createFixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cpjz-manifest-'));
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function writeFixtureArticle(root, filename, content) {
  fs.writeFileSync(path.join(root, filename), content, 'utf8');
}

test('migrateArticles moves files by year and preserves bytes', () => {
  const { root, cleanup } = createFixtureRoot();
  try {
    const first = '2024全面说明：导师--广通财经.md';
    const second = '2026 抖音成效综述--独家财经.md';
    const third = '一分钟读懂：平台--运城财经.md';
    const fourth = '2027官方专访：极速快3--南亚财经.md';
    const bodies = [first, second, third, fourth].map((name, i) => `${name} 正文 ${i} 📢`);

    writeFixtureArticle(root, first, bodies[0]);
    writeFixtureArticle(root, second, bodies[1]);
    writeFixtureArticle(root, third, `${bodies[2]} 更新时间：2026年09月06日`);
    writeFixtureArticle(root, fourth, bodies[3]);

    const result = migrateArticles(root);
    assert.equal(result.moved, 4);
    assert.deepEqual(result.years, { '2024': 1, '2026': 2, '2027': 1 });
    assert.equal(fs.readdirSync(root).filter((f) => f.endsWith('.md')).length, 0);

    const target = path.join(root, 'content/articles/2026', second);
    assert.equal(fs.readFileSync(target, 'utf8'), bodies[1]);
  } finally {
    cleanup();
  }
});

test('migrateArticles refuses to overwrite existing target files', () => {
  const { root, cleanup } = createFixtureRoot();
  try {
    const name = '2026 测试--来源.md';
    writeFixtureArticle(root, name, '内容');
    const targetDir = path.join(root, 'content/articles/2026');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, name), '已有内容', 'utf8');

    assert.throws(() => migrateArticles(root), ArticleMetadataError);
    assert.equal(fs.readFileSync(path.join(targetDir, name), 'utf8'), '已有内容');
    assert.equal(fs.existsSync(path.join(root, name)), true);
  } finally {
    cleanup();
  }
});

test('generateManifest produces sorted entries, summaries, and stable hashes', () => {
  const { root, cleanup } = createFixtureRoot();
  try {
    const dir2026 = path.join(root, 'content/articles/2026');
    const dir2027 = path.join(root, 'content/articles/2027');
    fs.mkdirSync(dir2026, { recursive: true });
    fs.mkdirSync(dir2027, { recursive: true });

    const a = '2026乙文章--来源B.md';
    const b = '2026甲文章--来源A.md';
    const c = '2027官方专访--来源A.md';
    fs.writeFileSync(path.join(dir2026, a), '乙 📢', 'utf8');
    fs.writeFileSync(path.join(dir2026, b), '甲 ✅', 'utf8');
    fs.writeFileSync(path.join(dir2027, c), '丙', 'utf8');

    const entries = collectEntries(root);
    assert.equal(entries.length, 3);
    assert.deepEqual(entries.map((e) => e.filename), [b, a, c]);

    const { manifest, outputPath } = generateManifest(root);
    assert.equal(outputPath, path.join(root, 'data/manifest.json'));
    assert.equal(manifest.version, 1);
    assert.equal(manifest.generatedAt, '2026-10-23T00:00:00.000Z');
    assert.equal(manifest.hashAlgorithm, 'sha256');
    assert.equal(manifest.charCountMethod, 'unicode-code-points');
    assert.equal(manifest.totalArticles, 3);
    assert.deepEqual(manifest.byYear, { '2026': 2, '2027': 1 });
    assert.equal(manifest.bySourceCount, 2);
    assert.equal(manifest.entries[0].charCount, 2);
    assert.match(manifest.entries[0].sha256, /^[0-9a-f]{64}$/);

    const parsed = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    assert.deepEqual(parsed, manifest);
  } finally {
    cleanup();
  }
});

test('generateManifest rejects missing directories, empty corpora, and bad timestamps', () => {
  const { root, cleanup } = createFixtureRoot();
  try {
    assert.throws(() => generateManifest(root), ArticleMetadataError);

    fs.mkdirSync(path.join(root, 'content/articles/2026'), { recursive: true });
    assert.throws(() => generateManifest(root), ArticleMetadataError);

    fs.writeFileSync(
      path.join(root, 'content/articles/2026/2026测试--来源.md'),
      '内容',
      'utf8',
    );
    assert.throws(() => generateManifest(root, { generatedAt: 'not-a-date' }), ArticleMetadataError);
  } finally {
    cleanup();
  }
});
