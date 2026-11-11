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
