import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
// Only maintained product documentation is checked; source comments retain upstream references.
const files = ['README.md', 'AGENTS.md', ...readdirSync('docs').filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
const broken = [];
for (const file of files) {
  for (const match of readFileSync(file, 'utf8').matchAll(/\]\(([^)]+)\)/g)) {
    const link = match[1].split('#')[0];
    if (link && !/^[a-z]+:/.test(link) && !existsSync(resolve(dirname(file), link))) broken.push(`${file}: ${link}`);
  }
}
if (broken.length) { console.error(broken.join('\n')); process.exit(1); }
console.log(`Documentation: ${files.length} files, all local links resolve.`);
