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
export function queueIdentifier(relativePath) {
  const base = path.posix.basename(relativePath)
    .replace(/\.md$/i, '')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_IDENTIFIER_LENGTH);
  const hash = computeSha256(Buffer.from(relativePath, 'utf8')).slice(0, 12);
  return `${base || 'article'}--${hash}`;
}

function queuePaths(root, decision) {
  const id = queueIdentifier(decision.relativePath);
  const dir = path.join(root, REVIEW_QUEUE_DIR);
  return {
    id,
    dir,
    articlePath: path.join(dir, `${id}.md`),
    recordPath: path.join(dir, `${id}.json`),
    relativeArticlePath: `${REVIEW_QUEUE_DIR}/${id}.md`,
    relativeRecordPath: `${REVIEW_QUEUE_DIR}/${id}.json`,
    relativePath: decision.relativePath,
  };
}

/**
 * Build a JSON-serializable review-queue record for a gate decision.
 * @param {object} decision
 * @param {{ queuedAt?: string, queuePath?: string, recordPath?: string }} [meta]
 * @returns {object}
 */
export function buildQueueRecord(decision, meta = {}) {
  if (!decision || typeof decision !== 'object' || typeof decision.relativePath !== 'string') {
    throw new TypeError('Queue decision must include relativePath');
  }
  const record = {};
  for (const field of QUEUE_FIELDS) {
    record[field] = field === 'ruleIds'
      ? (decision.matchedRules ?? []).map((rule) => rule.id)
      : decision[field];
  }
  return {
    ...record,
    queuedAt: meta.queuedAt ?? null,
    queuePath: meta.queuePath ?? null,
    recordPath: meta.recordPath ?? null,
    originalPreserved: true,
    matchedRules: decision.matchedRules ?? [],
  };
}

/**
 * Persist quarantined articles into the review queue without modifying sources.
 * Idempotent: existing queue entries with identical content are left untouched.
 * @param {string} root repository root
 * @param {Array<object>} decisions gate decisions for quarantined items
 * @param {{ fs?: typeof import('node:fs'), now?: () => string }} [io]
 * @returns {{ queued: number, entries: Array<object> }}
 */
export function enqueueForReview(root, decisions, io = {}) {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new TypeError('Repository root must be a non-empty string');
  }
  if (!Array.isArray(decisions)) {
    throw new TypeError('Review decisions must be an array');
  }
  const fsImpl = io.fs ?? fs;
  const now = io.now ?? (() => new Date().toISOString());
  const entries = [];
  const reserved = new Set();

  for (const decision of decisions) {
    if (!decision || decision.route !== REVIEW_QUEUE_DIR) {
      throw new TypeError('Only quarantine-routed decisions can be enqueued');
    }
    const paths = queuePaths(root, decision);
    if (reserved.has(paths.id)) {
      throw new Error(`Review-queue identifier collision: ${paths.id}`);
    }
    reserved.add(paths.id);

    const sourcePath = path.join(root, decision.relativePath.split('/').join(path.sep));
    const sourceBytes = fsImpl.readFileSync(sourcePath);
    const sourceHash = computeSha256(sourceBytes);
    if (decision.originalHash && decision.originalHash !== sourceHash) {
      throw new Error(`Source bytes changed since gate evaluation: ${decision.relativePath}`);
    }

    fsImpl.mkdirSync(paths.dir, { recursive: true });
    let wroteArticle = false;
    if (!fsImpl.existsSync(paths.articlePath)
        || computeSha256(fsImpl.readFileSync(paths.articlePath)) !== sourceHash) {
      fsImpl.writeFileSync(paths.articlePath, sourceBytes);
      wroteArticle = true;
    }

    const record = buildQueueRecord(decision, {
      queuedAt: now(),
      queuePath: paths.relativeArticlePath,
      recordPath: paths.relativeRecordPath,
    });
    record.originalHash = sourceHash;
    const serialized = `${JSON.stringify(record, null, 2)}\n`;
    let wroteRecord = false;
    if (!fsImpl.existsSync(paths.recordPath)
        || fsImpl.readFileSync(paths.recordPath, 'utf8') !== serialized) {
      fsImpl.writeFileSync(paths.recordPath, serialized, 'utf8');
      wroteRecord = true;
    }
    entries.push({ ...record, wroteArticle, wroteRecord });
  }
  return { queued: entries.length, entries };
}

/**
 * List review-queue JSON records from disk in deterministic order.
 * @param {string} root
 * @param {{ fs?: typeof import('node:fs') }} [io]
 * @returns {object[]}
 */
export function listQueueRecords(root, io = {}) {
  const fsImpl = io.fs ?? fs;
  const dir = path.join(root, REVIEW_QUEUE_DIR);
  if (!fsImpl.existsSync(dir)) return [];
  return fsImpl.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(fsImpl.readFileSync(path.join(dir, name), 'utf8')));
}
