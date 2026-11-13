/**
 * Publish gate: prevents unreviewed or risky articles from entering the
 * publishable manifest, routing them to `content/review-queue` instead.
 */
import { computeSha256 } from '../../../scripts/generate-manifest/article-meta.mjs';
import { parseFrontmatter } from '../../../scripts/normalize-frontmatter/schema.mjs';
import {
  ARCHIVED_STATUS,
  PUBLISHABLE_STATUS,
  REVIEW_PENDING_STATUS,
  classifyRisk,
  deriveReviewStatus,
} from '../../policy/risk-classifier/index.mjs';
import { validateRelativePath } from '../validate/index.mjs';

export const REVIEW_QUEUE_DIR = 'content/review-queue';
export const AUDIT_REPORT_PATH = 'reports/content-audit.json';
export const PUBLISH_LIST_ROUTE = 'publish-list';

export const GATE_DECISIONS = Object.freeze({
  PUBLISH: 'publish',
  QUARANTINE: 'quarantine',
  REJECT: 'reject',
});

/**
 * Evaluate a single article against the publish gate.
 *
 * Classification always runs on title + body even when frontmatter claims a
 * safe `riskLevel` or `status`, so a stale or forged frontmatter cannot bypass
 * quarantine.
 *
 * @param {{
 *   relativePath: string,
 *   title?: string,
 *   body?: string,
 *   bytes?: Buffer,
 *   fields?: Record<string, string>,
 * }} article
 * @returns {{
 *   relativePath: string,
 *   title: string,
 *   decision: 'publish'|'quarantine'|'reject',
 *   eligible: boolean,
 *   riskLevel: 'high'|'medium'|'low',
 *   status: string,
 *   declaredStatus: string|null,
 *   declaredRiskLevel: string|null,
 *   route: string,
 *   reasons: string[],
 *   matchedRules: object[],
 *   originalHash: string|null,
 *   canonicalSlug: string|null,
 * }}
 */
