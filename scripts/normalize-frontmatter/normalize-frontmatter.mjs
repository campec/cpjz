import fs from 'node:fs';
import path from 'node:path';
import { BASELINE_DATE } from '../generate-manifest/generate-manifest.mjs';
import { buildEntry } from '../generate-manifest/article-meta.mjs';
import {
  FRONTMATTER_VERSION,
  FrontmatterError,
  assertValidFrontmatter,
  parseFrontmatter,
  serializeFrontmatter,
} from './schema.mjs';
import { planNormalization } from './metadata.mjs';

export const ARTICLES_DIR = 'content/articles';
export const DEFAULT_MANIFEST = 'data/manifest.json';

/**
 * Read all article files below `<root>/content/articles/<year>/`.
 * @param {string} root
 * @returns {Array<{ relativePath: string, bytes: Buffer }>}
 */
export function readArticles(root) {
  if (typeof root !== 'string' || !fs.existsSync(root)) {
    throw new FrontmatterError(`Repository root does not exist: ${root}`);
  }
  const articlesRoot = path.join(root, ARTICLES_DIR);
  if (!fs.existsSync(articlesRoot)) {
    throw new FrontmatterError(`Missing articles directory: ${ARTICLES_DIR}`);
  }
  const years = fs.readdirSync(articlesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d{4}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const articles = [];
  for (const year of years) {
    const dir = path.join(articlesRoot, year);
    const filenames = fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    for (const filename of filenames) {
      const relativePath = path.posix.join(ARTICLES_DIR, year, filename);
      articles.push({ relativePath, bytes: fs.readFileSync(path.join(dir, filename)) });
    }
  }
  return articles;
}

/**
 * Validate every article's frontmatter without changing any file.
 * @param {string} root
 * @returns {{ total: number, valid: number, errors: string[] }}
 */
export function validateCorpus(root) {
  const articles = readArticles(root);
  const errors = [];
  let valid = 0;
  for (const { relativePath, bytes } of articles) {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed = parseFrontmatter(content);
    if (!parsed) {
      errors.push(`${relativePath}: missing frontmatter`);
      continue;
    }
    const fieldErrors = validateFrontmatter(parsed.fields);
    if (fieldErrors.length === 0) valid += 1;
    else errors.push(`${relativePath}: ${fieldErrors.join('; ')}`);
  }
  return { total: articles.length, valid, errors };
}

/**
 * Apply the v1 frontmatter contract to every article in the corpus.
 * Idempotent: running twice leaves the files byte-for-byte unchanged.
 * @param {string} root
 * @param {{ dryRun?: boolean }} [options]
 * @returns {{
 *   total: number,
 *   changed: string[],
 *   unchanged: number,
 *   collisionGroups: number,
 *   byChannel: Record<string, number>,
 *   byCategory: Record<string, number>,
 *   byRiskLevel: Record<string, number>,
 * }}
 */
export function normalizeCorpus(root, options = {}) {
  const articles = readArticles(root);
  if (articles.length === 0) {
    throw new FrontmatterError('No articles found; refusing to run normalization');
  }
  const plan = planNormalization(articles);
  const changed = [];
  const byChannel = {};
  const byCategory = {};
  const byRiskLevel = {};
  const collisionGroups = new Set();

  for (const item of plan) {
    for (const [key, bucket] of [
      ['channel', byChannel], ['category', byCategory], ['riskLevel', byRiskLevel],
    ]) {
      bucket[item.fields[key]] = (bucket[item.fields[key]] ?? 0) + 1;
    }
    if (item.collisionGroup) collisionGroups.add(item.collisionGroup);

    const target = path.join(root, item.relativePath);
    const original = fs.readFileSync(target, 'utf8');
    const existing = parseFrontmatter(original);
    if (existing && JSON.stringify(existing.fields) === JSON.stringify(item.fields)) {
      continue;
    }
    const body = (existing ? existing.body : original).replace(/^\uFEFF/, '');
    const next = serializeFrontmatter(item.fields, body);
    assertValidFrontmatter(parseFrontmatter(next).fields);
    if (!options.dryRun) {
      fs.writeFileSync(target, next, 'utf8');
    }
    changed.push(item.relativePath);
  }

  return {
    total: articles.length,
    changed,
    unchanged: articles.length - changed.length,
    collisionGroups: collisionGroups.size,
    byChannel,
    byCategory,
    byRiskLevel,
  };
}
