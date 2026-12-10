import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ARCHIVED_STATUS,
  CLASSIFIER_ERROR_CODES,
  PUBLISHABLE_STATUS,
  REVIEW_PENDING_STATUS,
  RiskPolicyError,
  classifyRisk,
  deriveReviewStatus,
  normalizeForDetection,
} from '../../src/policy/risk-classifier/index.mjs';
import {
  inferRiskLevel,
} from '../../scripts/normalize-frontmatter/metadata.mjs';
import {
  makeArticle,
} from '../fixtures/helpers.mjs';
