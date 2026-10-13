import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const archive = 'sector-zero-yandex.zip';
const result = spawnSync('python3', ['-c', "import pathlib,zipfile; root=pathlib.Path('prototype/dist/yandex'); z=zipfile.ZipFile('prototype/dist/sector-zero-yandex.zip','w',zipfile.ZIP_DEFLATED); [z.write(p,p.relative_to(root)) for p in sorted(root.rglob('*')) if p.is_file()]; z.close()"], { stdio: 'inherit' });
if (result.status !== 0) process.exit(result.status ?? 1);
const hash = createHash('sha256').update(readFileSync(`prototype/dist/${archive}`)).digest('hex');
writeFileSync(`prototype/dist/${archive}.sha256`, `${hash}  ${archive}\n`);
console.log(`${archive}: ${hash}`);
