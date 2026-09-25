import fs from 'node:fs';
import path from 'node:path';
import { ArticleMetadataError, MARKDOWN_EXT, buildEntry } from './article-meta.mjs';

export const MANIFEST_VERSION = 1;
export const ARTICLES_DIR = 'content/articles';
export const DEFAULT_OUTPUT = 'data/manifest.json';
/** Baseline date aligned with the project's release timeline. */
export const BASELINE_DATE = '2026-10-23';

/**
 * Collect article entries from `content/articles/<year>/*.md`.
 * @param {string} root repository root
 * @param {string[]} [yearDirs] optional explicit year directories to scan
 * @returns {object[]}
 */
export function collectEntries(root, yearDirs) {
  const articlesRoot = path.join(root, ARTICLES_DIR);
  if (!fs.existsSync(articlesRoot)) {
    throw new ArticleMetadataError(`Missing articles directory: ${ARTICLES_DIR}`);
  }

  const years = yearDirs ?? fs.readdirSync(articlesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d{4}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  const entries = [];
  for (const year of years) {
    const dir = path.join(articlesRoot, year);
    if (!fs.existsSync(dir)) {
      throw new ArticleMetadataError(`Year directory does not exist: ${ARTICLES_DIR}/${year}`);
    }
    const files = fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(MARKDOWN_EXT))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    for (const filename of files) {
      const relativePath = path.posix.join(ARTICLES_DIR, year, filename);
      entries.push(buildEntry(relativePath, fs.readFileSync(path.join(dir, filename))));
    }
  }

  entries.sort((a, b) => a.path.localeCompare(b.path, 'zh-Hans-CN'));
  return entries;
}

/**
 * Generate the baseline manifest document.
 * @param {string} root repository root
 * @param {{ output?: string, generatedAt?: string }} [options]
 * @returns {{ manifest: object, outputPath: string }}
 */
export function generateManifest(root, options = {}) {
  if (typeof root !== 'string' || !fs.existsSync(root)) {
    throw new ArticleMetadataError(`Repository root does not exist: ${root}`);
  }
  const output = options.output ?? DEFAULT_OUTPUT;
  const generatedAt = options.generatedAt ?? `${BASELINE_DATE}T00:00:00.000Z`;
  if (typeof generatedAt !== 'string' || Number.isNaN(Date.parse(generatedAt))) {
    throw new ArticleMetadataError(`Invalid generatedAt timestamp: ${String(generatedAt)}`);
  }
  const entries = collectEntries(root);

  if (entries.length === 0) {
    throw new ArticleMetadataError('No articles found; refusing to write an empty manifest');
  }

  const byYear = {};
  const bySource = {};
  for (const entry of entries) {
    byYear[entry.year] = (byYear[entry.year] ?? 0) + 1;
    bySource[entry.source] = (bySource[entry.source] ?? 0) + 1;
  }

  const manifest = {
    version: MANIFEST_VERSION,
    generatedAt,
    hashAlgorithm: 'sha256',
    charCountMethod: 'unicode-code-points',
    totalArticles: entries.length,
    byYear: Object.fromEntries(Object.entries(byYear).sort()),
    bySourceCount: Object.keys(bySource).length,
    entries,
  };

  const outputPath = path.join(root, output);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { manifest, outputPath };
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (invokedDirectly) {
  const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', '..'));
  const output = process.argv[3];
  const { manifest, outputPath } = generateManifest(root, output ? { output } : {});
  console.log(`Wrote ${manifest.totalArticles} entries to ${path.relative(root, outputPath)}`);
  console.log(`  years: ${JSON.stringify(manifest.byYear)}`);
}
