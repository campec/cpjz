/**
 * Content audit orchestrator: classifies risk, enforces the publish gate,
 * quarantines unreviewed articles into `content/review-queue`, and writes an
 * auditable JSON report at `reports/content-audit.json`.
 *
 * Source articles are NEVER deleted or edited by the audit run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { computeSha256 } from '../../../scripts/generate-manifest/article-meta.mjs';
import {
  ARCHIVED_STATUS,
  PUBLISHABLE_STATUS,
  REVIEW_PENDING_STATUS,
  deriveReviewStatus,
} from '../../policy/risk-classifier/index.mjs';
import {
  AUDIT_REPORT_PATH,
  GATE_DECISIONS,
  REVIEW_QUEUE_DIR,
  buildPublishList,
  evaluatePublishGate,
  normalizeGateInput,
  partitionPublishCandidates,
} from '../publish-gate/index.mjs';
import { enqueueForReview } from '../review-queue/index.mjs';
import { readArticleFiles } from '../validate/index.mjs';

export const AUDIT_SCHEMA_VERSION = '1.0';
export const DEFAULT_AUDIT_DATE = '2026-11-26';

/**
 * Build a deterministic audit report from evaluated gate decisions.
 * @param {object[]} decisions
 * @param {{ generatedAt?: string, rootHash?: string }} [options]
 * @returns {object}
 */
export function buildAuditReport(decisions, options = {}) {
  if (!Array.isArray(decisions)) {
    throw new TypeError('Audit decisions must be an array');
  }
  const sorted = [...decisions].sort((a, b) => (
    a.relativePath.localeCompare(b.relativePath, 'zh-Hans-CN')
  ));
  const counts = {
    total: sorted.length,
    published: 0,
    quarantined: 0,
    rejected: 0,
    byRiskLevel: { high: 0, medium: 0, low: 0 },
    byDecision: {},
    byRule: {},
  };
  const publishList = [];
  const reviewQueue = [];
  const rejected = [];

  for (const decision of sorted) {
    counts.byRiskLevel[decision.riskLevel] = (counts.byRiskLevel[decision.riskLevel] ?? 0) + 1;
    counts.byDecision[decision.decision] = (counts.byDecision[decision.decision] ?? 0) + 1;
    for (const rule of decision.matchedRules ?? []) {
      counts.byRule[rule.id] = (counts.byRule[rule.id] ?? 0) + 1;
    }
    if (decision.eligible) {
      counts.published += 1;
      publishList.push({
        path: decision.relativePath,
        title: decision.title,
        riskLevel: decision.riskLevel,
        status: decision.status,
        canonicalSlug: decision.canonicalSlug,
        originalHash: decision.originalHash,
      });
    } else if (decision.decision === GATE_DECISIONS.REJECT) {
      counts.rejected += 1;
      rejected.push({
        path: decision.relativePath,
        riskLevel: decision.riskLevel,
        status: decision.status,
        reasons: decision.reasons,
        originalHash: decision.originalHash,
      });
    } else {
      counts.quarantined += 1;
      reviewQueue.push({
        path: decision.relativePath,
        title: decision.title,
        riskLevel: decision.riskLevel,
        status: decision.status,
        reasons: decision.reasons,
        matchedRules: decision.matchedRules,
        originalHash: decision.originalHash,
        queuePath: decision.queuePath ?? null,
        recordPath: decision.recordPath ?? null,
      });
    }
  }

  return {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    generatedAt: options.generatedAt ?? `${DEFAULT_AUDIT_DATE}T00:00:00.000Z`,
    rootHash: options.rootHash ?? null,
    policy: {
      publishableStatus: PUBLISHABLE_STATUS,
      reviewPendingStatus: REVIEW_PENDING_STATUS,
      archivedStatus: ARCHIVED_STATUS,
      reviewQueueDir: REVIEW_QUEUE_DIR,
      reportPath: AUDIT_REPORT_PATH,
      sourceRetention: 'preserve-original',
    },
    counts,
    publishList,
    reviewQueue,
    rejected,
    articles: sorted.map((decision) => ({
      path: decision.relativePath,
      title: decision.title,
      decision: decision.decision,
      eligible: decision.eligible,
      riskLevel: decision.riskLevel,
      score: decision.score,
      status: decision.status,
      declaredStatus: decision.declaredStatus,
      declaredRiskLevel: decision.declaredRiskLevel,
      route: decision.route,
      reasons: decision.reasons,
      ruleIds: (decision.matchedRules ?? []).map((rule) => rule.id),
      originalHash: decision.originalHash,
      canonicalSlug: decision.canonicalSlug,
    })),
  };
}

/**
 * Execute the full audit pipeline for a repository root.
 * @param {string} root
 * @param {{ write?: boolean, queue?: boolean, generatedAt?: string }} [options]
 * @returns {{ report: object, decisions: object[], queueResult: object|null, reportPath: string|null }}
 */
