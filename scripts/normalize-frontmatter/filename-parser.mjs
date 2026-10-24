import path from 'node:path';
import { FrontmatterError } from './schema.mjs';

export const MARKDOWN_EXT = '.md';
export const SOURCE_SEPARATOR = '--';

/** Ordered channel rules: first match wins (most specific first). */
export const CHANNEL_RULES = Object.freeze([
  { channel: 'douyin', pattern: /抖音/ },
  { channel: 'baidu', pattern: /百度/ },
  { channel: 'baijiahao', pattern: /百家号/ },
]);

/** Whitespace and punctuation stripped when comparing titles. */
export const NORMALIZATION_PUNCTUATION = /[\s：:｜|·、，,。！!？?【】\[\]（）()\-—_‘’“”"'·]+/gu;

/**
 * Normalize a raw title into a canonical display form:
 *   - strip BOM / leading year prefix (`2026 抖音...`, `2024全面说明...`)
 *   - collapse all whitespace (including full-width spaces) to single ASCII spaces
 *   - normalize full-width ASCII letters/digits to half-width
 *   - remove decorative punctuation around headings while keeping CJK text intact
 * @param {string} rawTitle
 * @returns {string}
 */
export function normalizeTitle(rawTitle) {
  if (typeof rawTitle !== 'string') {
    throw new FrontmatterError('Raw title must be a string');
  }
  let title = rawTitle.replace(/^\uFEFF/, '').trim();
  // Remove a leading standalone year prefix (with or without trailing whitespace).
  title = title.replace(/^\d{4}(?=\s|[^\d])/, '').trim();
  // Normalize full-width ASCII alphanumerics and whitespace.
  title = title.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  title = title.replace(/[\u3000\s]+/g, ' ').trim();
  // Remove decorative bracket/punctuation wrappers around the title.
  title = title.replace(/^[【\[『《<「]+|[】\]』》>」]+$/g, '').trim();
  if (!title) {
    throw new FrontmatterError(`Title normalized to empty string: ${JSON.stringify(rawTitle)}`);
  }
  return title;
}

/**
 * Reduce a title to a comparison key ignoring separators, casing, and year prefixes.
 * Used to detect identical or near-identical titles.
 * @param {string} title
 * @returns {string}
 */
export function titleComparisonKey(title) {
  return normalizeTitle(title)
    .toLowerCase()
    .replace(NORMALIZATION_PUNCTUATION, '');
}

/**
 * Infer distribution channel from a raw or normalized title prefix.
 * Falls back to `web` when no platform keyword is present.
 * @param {string} title
 * @returns {'douyin' | 'baidu' | 'baijiahao' | 'web'}
 */
export function inferChannel(title) {
  if (typeof title !== 'string') {
    throw new FrontmatterError('Title must be a string to infer channel');
  }
  const normalized = normalizeTitle(title);
  for (const rule of CHANNEL_RULES) {
    if (rule.pattern.test(normalized)) return rule.channel;
  }
  return 'web';
}

/**
 * Parse an article filename of the form `<year><title>--<source>.md`.
 * The last `--` separates title from source; the leading year is stripped from
 * the title and returned separately.
 * @param {string} filename basename or relative path ending in `.md`
 * @returns {{
 *   year: string,
 *   title: string,
 *   originalTitle: string,
 *   source: string,
 *   channel: string,
 *   comparisonKey: string,
 * }}
 */
export function parseArticleFilename(filename) {
  if (typeof filename !== 'string' || !filename.endsWith(MARKDOWN_EXT)) {
    throw new FrontmatterError(`Expected a ${MARKDOWN_EXT} filename, got: ${String(filename)}`);
  }
  const stem = path.basename(filename, MARKDOWN_EXT).replace(/^\uFEFF/, '');
  const separator = stem.lastIndexOf(SOURCE_SEPARATOR);
  if (separator <= 0 || separator === stem.length - SOURCE_SEPARATOR.length) {
    throw new FrontmatterError(`Filename must follow "<year><title>--<source>.md": ${filename}`);
  }

  const rawHead = stem.slice(0, separator).trim();
  const source = stem.slice(separator + SOURCE_SEPARATOR.length).trim();
  const leadingYear = /^(\d{4})/.exec(rawHead);
  if (!leadingYear) {
    throw new FrontmatterError(`Filename is missing a leading year: ${filename}`);
  }
  const year = leadingYear[1];
  const rawTitle = rawHead.slice(4).trim();
  if (!rawTitle) {
    throw new FrontmatterError(`Empty title portion in filename: ${filename}`);
  }
  if (!source) {
    throw new FrontmatterError(`Empty source portion in filename: ${filename}`);
  }
  if (source.includes(SOURCE_SEPARATOR)) {
    throw new FrontmatterError(`Malformed source containing separator: ${filename}`);
  }

  const title = normalizeTitle(rawTitle);
  return {
    year,
    title,
    originalTitle: rawTitle,
    source,
    channel: inferChannel(title),
    comparisonKey: titleComparisonKey(title),
  };
}
