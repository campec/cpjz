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
export function evaluatePublishGate(article) {
  if (!article || typeof article !== 'object' || Array.isArray(article)) {
    throw new TypeError('Gate article must be an object');
  }
  const relativePath = validateRelativePath(article.relativePath);
  const fields = article.fields && typeof article.fields === 'object' ? article.fields : {};
  const body = typeof article.body === 'string' ? article.body : '';
  const title = typeof article.title === 'string'
    ? article.title
    : (typeof fields.title === 'string' ? fields.title : '');

  const classification = classifyRisk({ title, body });
  const declaredStatus = typeof fields.status === 'string' && fields.status !== ''
    ? fields.status : null;
  const declaredRiskLevel = typeof fields.riskLevel === 'string' && fields.riskLevel !== ''
    ? fields.riskLevel : null;

  const effectiveStatus = deriveReviewStatus(classification.riskLevel, {
    status: declaredStatus ?? undefined,
  });
  const reasons = [];
  let decision = GATE_DECISIONS.PUBLISH;

  if (classification.requiresReview) {
    reasons.push(`RISK_${classification.riskLevel.toUpperCase()}: ${classification.ruleIds.join(', ')}`);
  }
  if (declaredStatus === ARCHIVED_STATUS || effectiveStatus === ARCHIVED_STATUS) {
    reasons.push('STATUS_ARCHIVED: archived articles are not publishable');
    decision = GATE_DECISIONS.REJECT;
  } else if (effectiveStatus !== PUBLISHABLE_STATUS) {
    reasons.push(`STATUS_${effectiveStatus.toUpperCase()}: article has not passed review`);
    decision = GATE_DECISIONS.QUARANTINE;
  } else if (declaredStatus === null || declaredStatus === REVIEW_PENDING_STATUS) {
    reasons.push('STATUS_UNREVIEWED: missing or pending review status');
    decision = GATE_DECISIONS.QUARANTINE;
  } else if (classification.requiresReview) {
    decision = GATE_DECISIONS.QUARANTINE;
  }
  if (declaredRiskLevel && declaredRiskLevel !== classification.riskLevel) {
    reasons.push(
      `RISK_MISMATCH: declared "${declaredRiskLevel}", classified "${classification.riskLevel}"`,
    );
    if (decision === GATE_DECISIONS.PUBLISH) decision = GATE_DECISIONS.QUARANTINE;
  }

  const originalHash = Buffer.isBuffer(article.bytes)
    ? computeSha256(article.bytes)
    : null;

  return {
    relativePath,
    title,
    decision,
    eligible: decision === GATE_DECISIONS.PUBLISH,
    riskLevel: classification.riskLevel,
    score: classification.score,
    status: effectiveStatus,
    declaredStatus,
    declaredRiskLevel,
    route: decision === GATE_DECISIONS.PUBLISH ? PUBLISH_LIST_ROUTE : REVIEW_QUEUE_DIR,
    reasons,
    matchedRules: classification.matchedRules,
    originalHash,
    canonicalSlug: typeof fields.canonicalSlug === 'string' ? fields.canonicalSlug : null,
  };
}

/**
 * Normalize a raw article record (with optional frontmatter) into the gate shape.
 * @param {{ relativePath: string, bytes: Buffer }} article
 * @returns {{ relativePath: string, title: string, body: string, fields: Record<string, string>, bytes: Buffer }}
 */
export function normalizeGateInput(article) {
  if (!article || !Buffer.isBuffer(article.bytes)) {
    throw new TypeError('Article bytes must be a Buffer');
  }
  const relativePath = validateRelativePath(article.relativePath);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(article.bytes);
  const parsed = parseFrontmatter(text);
  const body = (parsed ? parsed.body : text).replace(/^\uFEFF/, '');
  const fields = parsed ? parsed.fields : {};
  const filename = relativePath.split('/').pop();
  const title = fields.title ?? filename.replace(/\.md$/, '');
  return { relativePath, title, body, fields, bytes: article.bytes };
}

/**
 * Partition a corpus into publishable, quarantined, and rejected buckets.
 * Enforces the core invariant that no risky or unreviewed item is publishable.
 * @param {Array<object>} articles
 * @returns {{
 *   publishable: object[],
 *   quarantined: object[],
 *   rejected: object[],
 *   summary: { total: number, published: number, quarantined: number, rejected: number, byRiskLevel: Record<string, number> },
 * }}
 */
export function partitionPublishCandidates(articles) {
  if (!Array.isArray(articles)) {
    throw new TypeError('Articles must be an array');
  }
  const publishable = [];
  const quarantined = [];
  const rejected = [];
  const byRiskLevel = { high: 0, medium: 0, low: 0 };
  const seenPaths = new Set();

  for (const article of articles) {
    const decision = evaluatePublishGate(article);
    if (seenPaths.has(decision.relativePath)) {
      throw new TypeError(`Duplicate article path in gate input: ${decision.relativePath}`);
    }
    seenPaths.add(decision.relativePath);
    byRiskLevel[decision.riskLevel] += 1;
    if (decision.eligible) publishable.push(decision);
    else if (decision.decision === GATE_DECISIONS.REJECT) rejected.push(decision);
    else quarantined.push(decision);
  }

  const publishPaths = new Set(publishable.map((item) => item.relativePath));
  for (const item of [...quarantined, ...rejected]) {
    if (publishPaths.has(item.relativePath)) {
      throw new Error(`Publish gate invariant violation: ${item.relativePath}`);
    }
  }

  return {
    publishable,
    quarantined,
    rejected,
    summary: {
      total: articles.length,
      published: publishable.length,
      quarantined: quarantined.length,
      rejected: rejected.length,
      byRiskLevel,
    },
  };
}

/**
 * Build the publish manifest entries allowed past the gate.
 * @param {Array<object>} articles
 * @returns {Array<{ path: string, title: string, riskLevel: string, status: string, canonicalSlug: string|null, originalHash: string|null }>}
 */
export function buildPublishList(articles) {
  return partitionPublishCandidates(articles).publishable.map((item) => ({
    path: item.relativePath,
    title: item.title,
    riskLevel: item.riskLevel,
    status: item.status,
    canonicalSlug: item.canonicalSlug,
    originalHash: item.originalHash,
  }));
}
