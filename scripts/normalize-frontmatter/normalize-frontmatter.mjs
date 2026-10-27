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

/**
 * Update `data/manifest.json` with frontmatter-derived metadata while keeping
 * body-only hashes and character counts aligned with the baseline manifest.
 * @param {string} root
 * @returns {{ totalArticles: number, outputPath: string }}
 */
export function writeEnrichedManifest(root) {
  const articles = readArticles(root);
  const plan = planNormalization(articles);
  const entries = plan.map((item) => {
    const raw = fs.readFileSync(path.join(root, item.relativePath), 'utf8');
    const parsed = parseFrontmatter(raw);
    const body = (parsed ? parsed.body : raw).replace(/^\uFEFF/, '');
    const baseline = buildEntry(item.relativePath, Buffer.from(body, 'utf8'));
    return {
      ...baseline,
      channel: item.fields.channel,
      category: item.fields.category,
      status: item.fields.status,
      riskLevel: item.fields.riskLevel,
      canonicalSlug: item.fields.canonicalSlug,
      originalPath: item.fields.originalPath,
      sourceHash: item.fields.sourceHash,
    };
  });

  const byYear = {};
  const bySource = {};
  for (const entry of entries) {
    byYear[entry.year] = (byYear[entry.year] ?? 0) + 1;
    bySource[entry.source] = (bySource[entry.source] ?? 0) + 1;
  }
  const manifest = {
    version: 2,
    generatedAt: `${BASELINE_DATE}T00:00:00.000Z`,
    hashAlgorithm: 'sha256',
    charCountMethod: 'unicode-code-points',
    frontmatterVersion: FRONTMATTER_VERSION,
    totalArticles: entries.length,
    byYear: Object.fromEntries(Object.entries(byYear).sort()),
    bySourceCount: Object.keys(bySource).length,
    entries,
  };
  const outputPath = path.join(root, DEFAULT_MANIFEST);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { totalArticles: entries.length, outputPath };
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (invokedDirectly) {
  const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', '..'));
  const dryRun = process.argv.includes('--dry-run');
  const validateOnly = process.argv.includes('--validate');
  if (validateOnly) {
    const report = validateCorpus(root);
    console.log(`Validated ${report.valid}/${report.total} articles`);
    for (const error of report.errors) console.error(`  ${error}`);
    process.exitCode = report.errors.length === 0 ? 0 : 1;
  } else {
    const result = normalizeCorpus(root, { dryRun });
    console.log(`${dryRun ? 'Would normalize' : 'Normalized'} ${result.changed.length}/${result.total} articles`);
    console.log(`  channels: ${JSON.stringify(result.byChannel)}`);
    console.log(`  categories: ${JSON.stringify(result.byCategory)}`);
    console.log(`  riskLevels: ${JSON.stringify(result.byRiskLevel)}`);
    console.log(`  title collision groups: ${result.collisionGroups}`);
  }
}
