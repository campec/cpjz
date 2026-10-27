import { computeSha256 } from '../generate-manifest/article-meta.mjs';
import {
  DEFAULT_CATEGORY,
  DEFAULT_RISK_LEVEL,
  DEFAULT_STATUS,
  FRONTMATTER_VERSION,
  FrontmatterError,
  assertValidFrontmatter,
  parseFrontmatter,
  serializeFrontmatter,
} from './schema.mjs';
import {
  buildCanonicalSlug,
  detectTitleCollisions,
  parseArticleFilename,
  titleComparisonKey,
} from './filename-parser.mjs';

/** High-risk gambling / cashback solicitation signals in article bodies. */
export const HIGH_RISK_SIGNALS = Object.freeze([
  /导师带赚/,
  /必中/,
  /包赔/,
  /回本/,
  /注册即送|首存|存款3送/,
  /返利|返佣/,
  /赔率/,
  /彩票|购彩|投注|计划群/,
  /快3/,
]);

/** Medium-risk commercial promotion signals. */
export const MEDIUM_RISK_SIGNALS = Object.freeze([
  /点击注册|点击开户|官网[:：]/,
  /app下载|平台入口|邀请码/,
  /推广|广告|优惠/,
]);

/**
 * Classify compliance risk from the raw article body.
 * Presence of gambling/return-guarantee claims always yields `high`.
 * @param {string} body
 * @returns {'high' | 'medium' | 'low'}
 */
export function inferRiskLevel(body) {
  if (typeof body !== 'string') {
    throw new FrontmatterError('Article body must be a string');
  }
  const score = HIGH_RISK_SIGNALS.reduce(
    (total, pattern) => total + (pattern.test(body) ? 1 : 0), 0,
  );
  if (score >= 2 || HIGH_RISK_SIGNALS.some((p, i) => i < 3 && p.test(body))) return 'high';
  if (score === 1 || MEDIUM_RISK_SIGNALS.some((pattern) => pattern.test(body))) return 'medium';
  return 'low';
}

/**
 * Classify the content category from title and body signals.
 * @param {string} title normalized title
 * @param {string} body raw body
 * @returns {'guide' | 'promotion' | 'news' | 'analysis' | 'general'}
 */
export function inferCategory(title, body) {
  if (typeof title !== 'string' || typeof body !== 'string') {
    throw new FrontmatterError('Title and body must be strings');
  }
  if (/指南|手册|课堂|入门|说明|教程|问答|技巧|方法|解读|科普/.test(title)) return 'guide';
  if (/简报|通报|报道|速报|资讯|要闻|动态|榜单|排行|龙虎榜|名单|公示|周报/.test(title)) return 'news';
  if (/分析|观察|评测|测评|盘点|剖析|溯源|研判|综述|衡测|解读|透视/.test(title)) return 'analysis';
  if (/导师|带赚|包赔|回本|必中|官网|app|平台|注册|下载|邀请码|开户/i.test(title)
      || /点击注册|点击开户|存款送|返利/i.test(body)) {
    return 'promotion';
  }
  return DEFAULT_CATEGORY;
}

/**
 * Derive the complete frontmatter field set for one article.
 * @param {{ relativePath: string, bytes: Buffer, collisions?: Map<string, string> }} input
 * @returns {Record<string, string>}
 */
export function buildFrontmatter({ relativePath, bytes, collisions }) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new FrontmatterError('Relative path must be a non-empty string');
  }
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new FrontmatterError(`Article file is empty or unreadable: ${relativePath}`);
  }

  const normalizedPath = relativePath.split('\\').join('/');
  let document;
  try {
    document = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new FrontmatterError(`Article is not valid UTF-8: ${normalizedPath}`, { cause });
  }

  const existing = parseFrontmatter(document);
  const rawBody = existing ? existing.body : document;
  const body = rawBody.replace(/^\uFEFF/, '');
  const meta = parseArticleFilename(normalizedPath);
  const directoryYear = normalizedPath.split('/')[2];
  if (directoryYear !== meta.year) {
    throw new FrontmatterError(
      `Year mismatch for ${normalizedPath}: directory ${directoryYear}, filename ${meta.year}`,
    );
  }

  const sourceHash = computeSha256(bytes);
  const traceability = existing?.fields;
  const originalPath = traceability?.originalPath || normalizedPath;
  const originalTitle = traceability?.originalTitle || meta.originalTitle;
  const originalSource = traceability?.originalSource || meta.source;
  const recordedHash = traceability?.sourceHash || sourceHash;

  const fields = {
    title: meta.title,
    year: meta.year,
    source: meta.source,
    channel: meta.channel,
    category: inferCategory(meta.title, body),
    status: DEFAULT_STATUS,
    riskLevel: inferRiskLevel(body),
    canonicalSlug: buildCanonicalSlug(meta, normalizedPath),
    originalPath,
    originalTitle,
    originalSource,
    sourceHash: recordedHash,
    frontmatterVersion: FRONTMATTER_VERSION,
  };
  assertValidFrontmatter(fields);
  return fields;
}

/**
 * Add or refresh frontmatter on a raw article document without changing its body.
 * @param {{ relativePath: string, bytes: Buffer, collisions?: Map<string, string> }} input
 * @returns {{ fields: Record<string, string>, body: string, document: string }}
 */
export function normalizeArticle({ relativePath, bytes, collisions }) {
  const existing = parseFrontmatter(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
  );
  const body = (existing ? existing.body : new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    .replace(/^\uFEFF/, '');
  const fields = buildFrontmatter({ relativePath, bytes, collisions });
  return {
    fields,
    body,
    document: serializeFrontmatter(fields, body),
  };
}

/**
 * Build a normalized frontmatter plan for a list of article files.
 * Detects title collisions across the whole corpus and assigns stable
 * canonical slugs (with disambiguating hashes only where needed).
 * @param {Array<{ relativePath: string, bytes: Buffer }>} articles
 * @returns {Array<{ relativePath: string, fields: Record<string, string>, collisionGroup: string | null }>}
 */
export function planNormalization(articles) {
  if (!Array.isArray(articles)) {
    throw new FrontmatterError('Articles must be an array');
  }
  const parsed = articles.map((item) => ({
    ...item,
    meta: parseArticleFilename(item.relativePath),
  }));
  const collisions = detectTitleCollisions(parsed.map((item) => item.meta));

  // Count slug occurrences before deciding which entries need a disambiguator.
  const baseSlugs = parsed.map((item) => buildCanonicalSlug(item.meta));
  const counts = new Map();
  for (const slug of baseSlugs) counts.set(slug, (counts.get(slug) ?? 0) + 1);

  return parsed.map((item, index) => {
    const slug = counts.get(baseSlugs[index]) > 1
      ? buildCanonicalSlug(item.meta, item.relativePath)
      : baseSlugs[index];
    const fields = {
      ...buildFrontmatter({ relativePath: item.relativePath, bytes: item.bytes, collisions }),
      canonicalSlug: slug,
    };
    assertValidFrontmatter(fields);
    return {
      relativePath: item.relativePath,
      fields,
      collisionGroup: collisions.get(index) ?? null,
    };
  });
}

/**
 * Convenience helper to compare two titles using the shared normalization rule.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function isSameNormalizedTitle(a, b) {
  return titleComparisonKey(a) === titleComparisonKey(b);
}
