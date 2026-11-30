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
