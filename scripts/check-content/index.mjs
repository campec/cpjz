import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_EXIT_CODES,
  ContentError,
  ContentErrorList,
  exitCodeForError,
  toContentError,
} from '../../src/errors/content-errors.mjs';
import { validateCorpus } from '../../src/content/validate/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');

/**
 * Run the content check and render a deterministic report.
 * @param {string} root repository root
 * @param {{ json?: boolean, log?: (line: string) => void, errorLog?: (line: string) => void, write?: (line: string) => void }} [io]
 * @returns {{ exitCode: number, total: number, valid: number, errors: object[] }}
 */
export function checkContent(root = DEFAULT_ROOT, io = {}) {
  const log = io.log ?? console.log;
  const errorLog = io.errorLog ?? console.error;
  const write = io.write ?? log;
  try {
    const report = validateCorpus(root);
    const serialized = report.errors.map((error) => (
      error instanceof ContentError ? error.toJSON() : toContentError(error).toJSON()
    ));
    if (io.json) {
      write(`${JSON.stringify({
        total: report.total,
        valid: report.valid,
        errorCount: serialized.length,
        errors: serialized,
      }, null, 2)}\n`);
    } else {
      log(`Checked ${report.total} article(s): ${report.valid} valid, ${serialized.length} error(s)`);
      for (const error of report.errors) errorLog(`  ${error.format()}`);
    }
    return {
      exitCode: serialized.length === 0
        ? CONTENT_EXIT_CODES.OK
        : CONTENT_EXIT_CODES.VALIDATION_FAILED,
      total: report.total,
      valid: report.valid,
      errors: serialized,
    };
  } catch (error) {
    const classified = toContentError(error);
    if (io.json) {
      write(`${JSON.stringify({ total: 0, valid: 0, errorCount: 1, errors: [classified.toJSON()] }, null, 2)}\n`);
    } else {
      errorLog(`  ${classified.format()}`);
    }
    return { exitCode: exitCodeForError(classified), total: 0, valid: 0, errors: [classified.toJSON()] };
  }
}

/**
 * CLI entry point. Returns the process exit code without calling process.exit.
 * @param {string[]} argv
 * @returns {number}
 */
export function runCheckContent(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const positional = argv.filter((arg) => !arg.startsWith('--'));
  const root = path.resolve(positional[0] ?? DEFAULT_ROOT);
  return checkContent(root, { json }).exitCode;
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  process.exitCode = runCheckContent();
}

export { ContentErrorList, validateCorpus };
