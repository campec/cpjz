import fs from 'node:fs';
import path from 'node:path';
import { ArticleMetadataError, MARKDOWN_EXT, inferYear } from './article-meta.mjs';

/**
 * Move root-level Markdown articles into `content/articles/<year>/`.
 * Files are read verbatim so that hashes and byte counts stay identical.
 *
 * @param {string} root repository root
 * @returns {{ moved: number, years: Record<string, number>, collisions: string[] }}
 */
export function migrateArticles(root) {
  if (typeof root !== 'string' || !fs.existsSync(root)) {
    throw new ArticleMetadataError(`Repository root does not exist: ${root}`);
  }

  const entries = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(MARKDOWN_EXT))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

  const collisions = [];
  const years = {};

  for (const filename of entries) {
    const sourcePath = path.join(root, filename);
    const content = fs.readFileSync(sourcePath, 'utf8');
    const year = inferYear(filename, content);
    const targetDir = path.join(root, 'content', 'articles', year);
    const targetPath = path.join(targetDir, filename);

    fs.mkdirSync(targetDir, { recursive: true });
    if (fs.existsSync(targetPath)) {
      collisions.push(filename);
      throw new ArticleMetadataError(
        `Refusing to overwrite existing article: ${path.relative(root, targetPath)}`,
      );
    }

    fs.renameSync(sourcePath, targetPath);
    years[year] = (years[year] ?? 0) + 1;
  }

  return { moved: entries.length, years, collisions };
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (invokedDirectly) {
  const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', '..'));
  const result = migrateArticles(root);
  console.log(`Migrated ${result.moved} articles:`);
  for (const [year, count] of Object.entries(result.years).sort()) {
    console.log(`  ${year}: ${count}`);
  }
}
