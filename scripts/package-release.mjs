import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const archive = 'sector-zero-yandex.zip';
// Keep ZIP metadata independent of checkout time, filesystem mode and timezone.
// Validate a temporary archive before replacing any previous release.
execFileSync('python3', ['-c', `
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path('prototype/dist/yandex')
for name in ['index.html', 'assets/app.js', 'assets/app.css']:
    if not (root / name).stat().st_size:
        raise ValueError(f'Empty release file: {name}')
with TemporaryDirectory(dir=root.parent) as tmp:
    path = Path(tmp) / '${archive}'
    with ZipFile(path, 'w') as archive:
        for item in sorted(root.rglob('*')):
            if item.is_symlink():
                raise ValueError(f'Unexpected symlink: {item}')
            if not item.is_file():
                continue
            name = item.relative_to(root).as_posix()
            if name != 'index.html' and not name.startswith('assets/'):
                raise ValueError(f'Unexpected release file: {name}')
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, item.read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(path) as check:
        bad = check.testzip()
        if bad:
            raise ValueError(f'Corrupt archive member: {bad}')
    path.replace(root.parent / path.name)
`], { stdio: 'inherit' });
const hash = createHash('sha256').update(readFileSync(`prototype/dist/${archive}`)).digest('hex');
writeFileSync(`prototype/dist/${archive}.sha256`, `${hash}  ${archive}\n`);
console.log(`${archive}: ${hash}`);
