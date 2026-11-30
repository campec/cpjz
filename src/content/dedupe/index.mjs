/**
 * Duplicate-content detection and safe rename suggestions.
 *
 * Detects three classes of collision:
 *  1. exact duplicate titles (error),
 *  2. near-duplicate titles via normalized token Jaccard similarity (warning),
 *  3. same-source template batches with near-identical body fingerprints (warning).
 *
 * Rename suggestions never overwrite an existing path and never point to a
 * path traversal target; each candidate is verified against a reserved-path
 * set before being returned.
 */
import {
  CONTENT_ERROR_CODES,
  CONTENT_WARNING_CODES,
  ContentError,
  ContentWarning,
} from '../../errors/content-errors.mjs';
import { normalizeForDetection } from '../../policy/risk-classifier/index.mjs';
import { parseTitleAndSource } from '../../../scripts/generate-manifest/article-meta.mjs';
import { articleBody } from '../links/index.mjs';
import { validateRelativePath } from '../validate/index.mjs';

export const DEFAULT_NEAR_TITLE_THRESHOLD = 0.75;
export const DEFAULT_TEMPLATE_SIMILARITY_THRESHOLD = 0.85;
export const MIN_TEMPLATE_BATCH_SIZE = 3;
export const MAX_RENAME_ATTEMPTS = 1000;

const STOPWORDS = new Set([
  '的', '了', '和', '与', '及', '在', '是', '为', '对', '：', '｜', '|',
]);
const BODY_NOISE = /https?:\/\/\S+|\bwww\.\S+|\d{4}年\d{1,2}月\d{1,2}日[^\s]*/gi;

/** Normalize a title for comparison (NFKC, case-fold, punctuation and whitespace stripped). */
export function normalizeTitle(title) {
  if (typeof title !== 'string') return '';
  return normalizeForDetection(title).compact.toLowerCase();
}

/** Split a title into a set of normalized CJK bigrams and alphanumeric tokens. */
export function titleTokens(title) {
  const compact = normalizeTitle(title);
  const tokens = new Set();
  const latin = compact.match(/[a-z0-9]+/g) ?? [];
  for (const token of latin) {
    if (!STOPWORDS.has(token)) tokens.add(token);
  }
  let cjkRun = '';
  for (const char of compact) {
    if (/[\u3400-\u9fff]/.test(char)) {
      cjkRun += char;
    } else {
      addBigrams(cjkRun, tokens);
      cjkRun = '';
    }
  }
  addBigrams(cjkRun, tokens);
  return tokens;
}

function addBigrams(run, tokens) {
  if (run.length === 1) {
    if (!STOPWORDS.has(run)) tokens.add(run);
    return;
  }
  for (let i = 0; i < run.length - 1; i += 1) {
    const bigram = run.slice(i, i + 2);
    if (!STOPWORDS.has(bigram)) tokens.add(bigram);
  }
}

/** Jaccard similarity between two token sets; 0 when both are empty. */
export function jaccardSimilarity(left, right) {
  if (!left || !right || left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) intersection += 1;
  }
  return intersection / (left.size + right.size - intersection);
}

/** Build a bounded shingle fingerprint of an article body for template detection. */
export function bodyFingerprint(body) {
  if (typeof body !== 'string') return new Set();
  const compact = normalizeForDetection(body.replace(BODY_NOISE, ' ')).compact.toLowerCase();
  if (compact.length === 0) return new Set();
  const shingles = new Set();
  const size = Math.min(24, compact.length);
  for (let i = 0; i + size <= compact.length; i += 1) {
    shingles.add(compact.slice(i, i + size));
  }
  return shingles;
}

/**
 * Derive title and source from an article path, falling back to frontmatter.
 * @param {object} article
 * @returns {{ relativePath: string, title: string, source: string, body: string, line: number }}
 */
export function describeArticle(article) {
  const relativePath = validateRelativePath(article.relativePath);
  const filename = relativePath.split('/').pop();
  let parsed = { title: '', source: '' };
  try {
    parsed = parseTitleAndSource(filename);
  } catch {
    // Filename may not follow the legacy convention; frontmatter or stem is used.
  }
  const fields = article.fields ?? {};
  const title = typeof fields.title === 'string' && fields.title.trim() !== ''
    ? fields.title.trim()
    : parsed.title || filename.replace(/\.md$/, '');
  const source = typeof fields.source === 'string' && fields.source.trim() !== ''
    ? fields.source.trim()
    : parsed.source;
  return { relativePath, title, source, body: articleBody(article), line: 1 };
}

/**
 * Generate a collision-free rename suggestion for an article path.
 * The original path is reserved (so no suggestion matches the source), and all
 * existing paths plus previously issued suggestions are reserved as well.
 *
 * @param {string} relativePath
 * @param {Iterable<string>} reservedPaths
 * @param {{ suffix?: string, maxAttempts?: number }} [options]
 * @returns {{ from: string, to: string, suffix: string, attempts: number }}
 */
