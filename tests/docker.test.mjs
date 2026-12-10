// A imagem Docker precisa conter todo módulo que o servidor carrega (a v1.5.0 subiu sem extraction.js e não iniciou).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function copied() {
  const files = new Set(), dirs = new Set();
  for (const line of fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8').split('\n')) {
    const m = line.match(/^COPY\s+(?:--\S+\s+)*(.+?)\s+\S+$/);
    if (!m) continue;
    for (const src of m[1].split(/\s+/)) {
      if (src.includes('*')) {
        const re = new RegExp('^' + src.replace(/\./g, '\\.').replace(/\*/g, '[^/]*') + '$');
        for (const f of fs.readdirSync(ROOT)) if (re.test(f)) files.add(f);
      } else if (fs.statSync(path.join(ROOT, src)).isDirectory()) dirs.add(src);
      else files.add(src);
    }
  }
  return { files, dirs };
}

test('Dockerfile copia todos os módulos que server.js carrega', () => {
  const { files, dirs } = copied();
  const seen = new Set(), todo = ['server.js'], missing = [];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (!files.has(f) && !dirs.has(f.split('/')[0])) { missing.push(f); continue; }
    if (!f.endsWith('.js')) continue;
    for (const [, r] of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/require\(\s*['"]\.\/([^'"]+)['"]\s*\)/g)) {
      const rel = path.posix.join(path.posix.dirname(f), r);
      todo.push(fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).isFile() ? rel : rel + '.js');
    }
  }
  assert.deepEqual(missing, [], 'faltam na imagem: ' + missing.join(', '));
  assert.ok(seen.has('extraction.js'));
});

test('index.html só referencia scripts e estilos que existem em public/', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="\/([^"#?]+\.(?:js|css))"/g)].map(m => m[1]);
  assert.ok(refs.length > 0);
  for (const r of refs) assert.ok(fs.existsSync(path.join(ROOT, 'public', r)), 'falta public/' + r);
});
