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
export function suggestSafeRename(relativePath, reservedPaths = [], options = {}) {
  const normalized = validateRelativePath(relativePath);
  const reserved = new Set(reservedPaths);
  for (const item of reserved) validateRelativePath(item);
  reserved.add(normalized);

  const suffix = typeof options.suffix === 'string' && options.suffix.trim() !== ''
    ? options.suffix.trim().replace(/[\\/:*?"<>|\s]+/g, '-')
    : 'revised';
  const maxAttempts = Number.isInteger(options.maxAttempts) && options.maxAttempts > 0
    ? options.maxAttempts
    : MAX_RENAME_ATTEMPTS;
  const ext = '.md';
  const stem = normalized.slice(0, -ext.length);
  const cleanedStem = stem.replace(/--(?:revised|v\d+)(?:-\d+)?$/, '');
  const candidates = [`${cleanedStem}--${suffix}`];
  for (let i = 2; i <= maxAttempts; i += 1) {
    candidates.push(`${cleanedStem}--${suffix}-${i}`);
  }

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = `${candidates[i]}${ext}`;
    try {
      validateRelativePath(candidate);
    } catch {
      continue;
    }
    if (!reserved.has(candidate)) {
      return { from: normalized, to: candidate, suffix, attempts: i + 1 };
    }
  }
  throw new ContentError(
    `Cannot find a safe rename candidate for ${normalized} after ${maxAttempts} attempts`,
    {
      code: CONTENT_ERROR_CODES.UNSAFE_RENAME,
      filePath: normalized,
      line: 1,
    },
  );
}

/**
 * Detect duplicate titles, near-duplicate titles, and same-source template batches.
 * @param {Array<object>} articles
 * @param {{ nearTitleThreshold?: number, templateSimilarityThreshold?: number, minBatchSize?: number }} [options]
 * @returns {{
 *   errors: ContentError[],
 *   warnings: ContentWarning[],
 *   duplicateTitles: object[],
 *   nearDuplicateTitles: object[],
 *   templateBatches: object[],
 *   renameSuggestions: object[],
 *   summary: { total: number, exactTitlePairs: number, nearTitlePairs: number, templateBatches: number, templateMembers: number, errors: number, warnings: number },
 * }}
 */
export function detectDuplicateContent(articles, options = {}) {
  if (!Array.isArray(articles)) {
    throw new TypeError('Articles must be an array');
  }
  const nearTitleThreshold = options.nearTitleThreshold ?? DEFAULT_NEAR_TITLE_THRESHOLD;
  const templateThreshold = options.templateSimilarityThreshold
    ?? DEFAULT_TEMPLATE_SIMILARITY_THRESHOLD;
  const minBatchSize = options.minBatchSize ?? MIN_TEMPLATE_BATCH_SIZE;
  for (const [name, value] of Object.entries({
    nearTitleThreshold, templateSimilarityThreshold: templateThreshold,
  })) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new TypeError(`${name} must be a finite number between 0 and 1`);
    }
  }

  const described = articles.map(describeArticle);
  const reservedPaths = described.map((item) => item.relativePath);
  const errors = [];
  const warnings = [];
  const duplicateTitles = [];
  const nearDuplicateTitles = [];
  const renameSuggestions = [];
  const issuedSuggestions = new Set(reservedPaths);

  const byNormalizedTitle = new Map();
  for (const item of described) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    const peers = byNormalizedTitle.get(key) ?? [];
    peers.push(item);
    byNormalizedTitle.set(key, peers);
  }
  for (const peers of byNormalizedTitle.values()) {
    if (peers.length < 2) continue;
    const sorted = [...peers].sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-Hans-CN'));
    const [first, ...rest] = sorted;
    for (const item of rest) {
      const suggestion = suggestSafeRename(item.relativePath, issuedSuggestions);
      issuedSuggestions.add(suggestion.to);
      renameSuggestions.push(suggestion);
      duplicateTitles.push({
        code: CONTENT_ERROR_CODES.DUPLICATE_TITLE,
        path: item.relativePath,
        title: item.title,
        conflictsWith: first.relativePath,
        severity: 'error',
        suggestion,
      });
      errors.push(new ContentError(
        `Duplicate title "${item.title}" (first seen in ${first.relativePath}); suggested rename: ${suggestion.to}`,
        {
          code: CONTENT_ERROR_CODES.DUPLICATE_TITLE,
          filePath: item.relativePath,
          line: item.line,
          field: 'title',
        },
      ));
    }
  }

  const tokenSets = described.map((item) => titleTokens(item.title));
  const exactPairs = new Set(duplicateTitles.map((item) => `${item.conflictsWith}|${item.path}`));
  for (let i = 0; i < described.length; i += 1) {
    for (let j = i + 1; j < described.length; j += 1) {
      const a = described[i];
      const b = described[j];
      const pairKey = `${a.relativePath}|${b.relativePath}`;
      if (exactPairs.has(pairKey)) continue;
      const similarity = jaccardSimilarity(tokenSets[i], tokenSets[j]);
      if (similarity < nearTitleThreshold) continue;
      const suggestion = suggestSafeRename(b.relativePath, issuedSuggestions);
      issuedSuggestions.add(suggestion.to);
      nearDuplicateTitles.push({
        code: CONTENT_WARNING_CODES.NEAR_DUPLICATE_TITLE,
        path: b.relativePath,
        title: b.title,
        conflictsWith: a.relativePath,
        similarity: Number(similarity.toFixed(4)),
        severity: 'warning',
        suggestion,
      });
      warnings.push(new ContentWarning(
        `Near-duplicate title "${b.title}" vs "${a.title}" (similarity ${similarity.toFixed(2)}); suggested rename: ${suggestion.to}`,
        {
          code: CONTENT_WARNING_CODES.NEAR_DUPLICATE_TITLE,
          filePath: b.relativePath,
          line: b.line,
          field: 'title',
        },
      ));
    }
  }

  const bySource = new Map();
  for (const item of described) {
    if (!item.source) continue;
    const peers = bySource.get(item.source) ?? [];
    peers.push(item);
    bySource.set(item.source, peers);
  }
  const fingerprints = new Map(described.map((item) => [item.relativePath, bodyFingerprint(item.body)]));
  const templateBatches = [];
  for (const [source, peers] of bySource) {
    if (peers.length < minBatchSize) continue;
    const sorted = [...peers].sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-Hans-CN'));
    for (let i = 0; i <= sorted.length - minBatchSize; i += 1) {
      const seed = sorted[i];
      const seedFingerprint = fingerprints.get(seed.relativePath);
      if (seedFingerprint.size === 0) continue;
      const members = [seed];
      for (let j = i + 1; j < sorted.length; j += 1) {
        const candidate = sorted[j];
        const similarity = jaccardSimilarity(seedFingerprint, fingerprints.get(candidate.relativePath));
        if (similarity >= templateThreshold) members.push(candidate);
      }
      if (members.length < minBatchSize) continue;
      const avgSimilarity = (members.slice(1).reduce((sum, member) => (
        sum + jaccardSimilarity(seedFingerprint, fingerprints.get(member.relativePath))
      ), 0) / (members.length - 1));
      const batch = {
        code: CONTENT_WARNING_CODES.DUPLICATE_TEMPLATE_BATCH,
        source,
        seedPath: seed.relativePath,
        members: members.map((member) => member.relativePath),
        avgSimilarity: Number(avgSimilarity.toFixed(4)),
        severity: 'warning',
      };
      templateBatches.push(batch);
      for (const member of members.slice(1)) {
        const suggestion = suggestSafeRename(member.relativePath, issuedSuggestions);
        issuedSuggestions.add(suggestion.to);
        renameSuggestions.push(suggestion);
        warnings.push(new ContentWarning(
          `Same-source template batch from "${source}" (${members.length} articles, similarity ${avgSimilarity.toFixed(2)}): ${member.relativePath}; suggested rename: ${suggestion.to}`,
          {
            code: CONTENT_WARNING_CODES.DUPLICATE_TEMPLATE_BATCH,
            filePath: member.relativePath,
            line: 1,
            field: 'body',
          },
        ));
      }
      i += members.length - 1;
    }
  }

  return {
    errors,
    warnings,
    duplicateTitles,
    nearDuplicateTitles,
    templateBatches,
    renameSuggestions,
    summary: {
      total: described.length,
      exactTitlePairs: duplicateTitles.length,
      nearTitlePairs: nearDuplicateTitles.length,
      templateBatches: templateBatches.length,
      templateMembers: templateBatches.reduce((sum, batch) => sum + batch.members.length, 0),
      errors: errors.length,
      warnings: warnings.length,
    },
  };
}
