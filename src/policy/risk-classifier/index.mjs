/**
 * Deterministic risk-rule engine for content compliance.
 *
 * Rules inspect both the normalized article title and body (frontmatter
 * excluded by callers when available). Detection runs on an obfuscation-tolerant
 * projection of the text: Unicode NFKC mapping, removal of combining marks and
 * format characters (e.g. `H̲F̲3̲3̲6̲`), and removal of separators between
 * characters. The original document is never mutated — this module only
 * produces classification evidence.
 */
import { CONTENT_ERROR_CODES, ContentError } from '../../errors/content-errors.mjs';
import { RISK_LEVELS } from '../../../scripts/normalize-frontmatter/schema.mjs';

export const REVIEW_PENDING_STATUS = 'draft';
export const PUBLISHABLE_STATUS = 'reviewed';
export const ARCHIVED_STATUS = 'archived';

export const RISK_WEIGHTS = Object.freeze({ low: 0, medium: 1, high: 3 });
export const REVIEW_REQUIRED_LEVELS = Object.freeze(['high', 'medium']);

export const CLASSIFIER_ERROR_CODES = Object.freeze({
  INVALID_CLASSIFICATION_INPUT: 'INVALID_CLASSIFICATION_INPUT',
  INVALID_RISK_LEVEL: 'INVALID_RISK_LEVEL',
});

/** Error raised for malformed inputs to the risk policy engine. */
export class RiskPolicyError extends ContentError {
  constructor(message, options = {}) {
    super(message, {
      code: CLASSIFIER_ERROR_CODES.INVALID_CLASSIFICATION_INPUT,
      ...options,
    });
    this.name = 'RiskPolicyError';
  }
}

/**
 * Rule catalog. `source` selects the text projection:
 *  - `compact`: NFKC + stripped marks/separators (best for keyword obfuscation)
 *  - `normalized`: NFKC + stripped marks/format chars, whitespace collapsed
 * `field` restricts where the rule applies: 'title', 'body', or 'any'.
 */
