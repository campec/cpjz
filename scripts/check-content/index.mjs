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
