/**
 * CLI for auditing internal links, duplicate content, and safe renames.
 *
 * Usage: node scripts/audit-content/index.mjs [root]
 * Outputs JSON to `reports/audit-summary.json` and a human-readable digest to
 * `reports/audit-summary.txt` (unless `--no-write` is passed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_EXIT_CODES,
  ContentError,
  ContentWarning,
  exitCodeForError,
  toContentError,
} from '../../src/errors/content-errors.mjs';
import { detectDuplicateContent } from '../../src/content/dedupe/index.mjs';
import { checkInternalLinks } from '../../src/content/links/index.mjs';
import { readArticleFiles, validateCorpus } from '../../src/content/validate/index.mjs';

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SUMMARY_JSON_PATH = 'reports/audit-summary.json';
export const SUMMARY_TEXT_PATH = 'reports/audit-summary.txt';
/** Deterministic baseline date aligned with the current release timeline. */
export const DEFAULT_AUDIT_DATE = '2026-12-08';

/**
 * Run the link + duplicate audit for a repository root.
 * @param {string} root
 * @param {{ write?: boolean, generatedAt?: string }} [options]
 * @returns {{ summary: object, report: object, exitCode: number, jsonPath: string|null, textPath: string|null }}
 */
