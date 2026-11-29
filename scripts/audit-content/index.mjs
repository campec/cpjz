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
export function auditContent(root = DEFAULT_ROOT, options = {}) {
  const { articles, pathErrors } = readArticleFiles(root);
  const corpus = validateCorpus(root);
  const links = checkInternalLinks(articles);
  const duplicates = detectDuplicateContent(articles);

  const fatal = [
    ...pathErrors,
    ...corpus.errors,
    ...links.broken,
    ...links.invalid,
    ...duplicates.errors,
  ].map((error) => (error instanceof ContentError ? error.toJSON() : toContentError(error).toJSON()));
  const warnings = duplicates.warnings.map((warning) => (
    warning instanceof ContentWarning ? warning.toJSON() : toContentError(warning).toJSON()
  ));

  const summary = {
    generatedAt: options.generatedAt ?? `${DEFAULT_AUDIT_DATE}T00:00:00.000Z`,
    root,
    counts: {
      articles: articles.length,
      fatalErrors: fatal.length,
      warnings: warnings.length,
      brokenLinks: links.summary.broken,
      invalidLinks: links.summary.invalid,
      duplicateTitles: duplicates.summary.exactTitlePairs,
      nearDuplicateTitles: duplicates.summary.nearTitlePairs,
      templateBatches: duplicates.summary.templateBatches,
      renameSuggestions: duplicates.renameSuggestions.length,
    },
    links: links.summary,
    duplicates: duplicates.summary,
    fatal,
    warnings,
    duplicateTitles: duplicates.duplicateTitles,
    nearDuplicateTitles: duplicates.nearDuplicateTitles,
    templateBatches: duplicates.templateBatches,
    renameSuggestions: duplicates.renameSuggestions,
  };

  let jsonPath = null;
  let textPath = null;
  if (options.write !== false) {
    jsonPath = path.join(root, SUMMARY_JSON_PATH);
    textPath = path.join(root, SUMMARY_TEXT_PATH);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    fs.writeFileSync(textPath, `${formatTextSummary(summary)}\n`, 'utf8');
  }

  return {
    summary,
    report: { links, duplicates },
    exitCode: fatal.length === 0 ? CONTENT_EXIT_CODES.OK : CONTENT_EXIT_CODES.VALIDATION_FAILED,
    jsonPath,
    textPath,
  };
}

/** Render the plain-text audit digest. */
export function formatTextSummary(summary) {
  const { counts, links, duplicates } = summary;
  const lines = [
    'Content Link & Duplicate Audit Summary',
    `Generated at: ${summary.generatedAt}`,
    `Articles: ${counts.articles}`,
    '',
    `Links: ${links.total} total (${links.internal} internal, ${links.external} external, ${links.fragment} fragment)`,
    `  Valid internal: ${links.validInternal}`,
    `  Broken internal: ${links.broken}`,
    `  Invalid targets: ${links.invalid}`,
    '',
    `Duplicates: ${duplicates.errors} error(s), ${duplicates.warnings} warning(s)`,
    `  Exact title collisions: ${duplicates.exactTitlePairs}`,
    `  Near-duplicate title pairs: ${duplicates.nearTitlePairs}`,
    `  Same-source template batches: ${duplicates.templateBatches} (${duplicates.templateMembers} members)`,
    `  Safe rename suggestions: ${counts.renameSuggestions}`,
    '',
    `Fatal errors: ${counts.fatalErrors}`,
    ...counts.fatalErrors === 0 ? ['  none'] : fatalLines(summary.fatal),
    `Warnings: ${counts.warnings}`,
    ...counts.warnings === 0 ? ['  none'] : warningLines(summary.warnings, summary.templateBatches),
    '',
    'Safe rename suggestions:',
    ...summary.renameSuggestions.length === 0
      ? ['  none']
      : summary.renameSuggestions.map((item) => `  ${item.from} -> ${item.to}`),
  ];
  return lines.join('\n');
}

function fatalLines(fatal) {
  return fatal.slice(0, 50).map((item) => `  ${item.formatted}`);
}

function warningLines(warnings, batches) {
  const lines = batches.slice(0, 20).map((batch) => (
    `  [${batch.code}] source="${batch.source}" seed=${batch.seedPath} members=${batch.members.length} similarity=${batch.avgSimilarity}`
  ));
  for (const warning of warnings.slice(0, 30)) {
    if (warning.code === 'NEAR_DUPLICATE_TITLE') lines.push(`  ${warning.formatted}`);
  }
  return lines;
}

/**
 * CLI entry point. Returns the process exit code without calling process.exit.
 * @param {string[]} argv
 * @returns {number}
 */
export function runAuditContent(argv = process.argv.slice(2)) {
  const write = !argv.includes('--no-write');
  const positional = argv.filter((arg) => !arg.startsWith('--'));
  const root = path.resolve(positional[0] ?? DEFAULT_ROOT);
  try {
    return auditContent(root, { write }).exitCode;
  } catch (error) {
    const classified = toContentError(error);
    console.error(`  ${classified.format()}`);
    return exitCodeForError(classified);
  }
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  process.exitCode = runAuditContent();
}
