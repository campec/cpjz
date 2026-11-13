/**
 * Review-queue persistence: quarantined articles are copied (never moved or
 * deleted) into `content/review-queue/` with an auditable sidecar record, so
 * the original article bytes remain intact for traceability.
 */
import fs from 'node:fs';
import path from 'node:path';
import { computeSha256 } from '../../../scripts/generate-manifest/article-meta.mjs';
import { REVIEW_QUEUE_DIR } from '../publish-gate/index.mjs';

export const QUEUE_FIELDS = Object.freeze([
  'relativePath',
  'title',
  'decision',
  'riskLevel',
  'status',
  'declaredStatus',
  'declaredRiskLevel',
  'route',
  'reasons',
  'ruleIds',
  'originalHash',
  'canonicalSlug',
]);

const MAX_IDENTIFIER_LENGTH = 120;

/**
 * Produce a stable, filesystem-safe identifier for an article path.
 * @param {string} relativePath
 * @returns {string}
 */
