import { build } from 'esbuild';
import { access, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const bundle = resolve(root, 'dsh');
const output = join(bundle, 'client.js');
if (relative(root, output).startsWith('..')) throw new Error('Build path escaped workspace');
const temporary = await mkdtemp(join(tmpdir(), 'clearpane-dsh-build-'));
try {
  await build({
    entryPoints: [join(bundle, 'src/client/styles.css')], outfile: join(temporary, 'styles.css'),
    bundle: true, minify: true, loader: { '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' },
    legalComments: 'eof', logLevel: 'warning',
  });
  const styles = await readFile(join(temporary, 'styles.css'), 'utf8');
  const result = await build({
    entryPoints: [join(bundle, 'src/client/index.jsx')], outfile: join(temporary, 'client.cjs'),
    bundle: true, platform: 'browser', format: 'cjs', target: 'es2022', minify: true,
    external: ['react'], jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment',
    define: { __CLEARPANE_CSS__: JSON.stringify(styles) },
    metafile: true, legalComments: 'eof', logLevel: 'info',
  });
  const code = await readFile(join(temporary, 'client.cjs'), 'utf8');
  const wrapped = `window.__ModuleLoader__.load({\n  id: '@local/clearpane-dsh',\n  factory(require) {\n    const module = { exports: {} };\n    const exports = module.exports;\n${code}\n    return module.exports;\n  },\n});\n`;
  await writeFile(output, wrapped);

  const packages = new Map();
  for (const input of Object.keys(result.metafile.inputs).filter(name => name.includes('node_modules/'))) {
    let directory = dirname(resolve(root, input));
    while (directory !== root && directory.startsWith(root)) {
      try {
        const file = join(directory, 'package.json');
        await access(file);
        const info = JSON.parse(await readFile(file, 'utf8'));
        if (!info.name || !info.version) { directory = dirname(directory); continue; }
        packages.set(directory, info);
        break;
      } catch { directory = dirname(directory); }
    }
  }
  let notices = 'ClearPane DSH bundled third-party components\n\n';
  for (const [directory, info] of [...packages.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
    notices += `${info.name} ${info.version}\nLicense: ${JSON.stringify(info.license ?? 'See source license')}\n`;
    for (const name of (await readdir(directory)).filter(name => /^(license|licence|copying)([.-].*)?$/i.test(name))) {
      try { notices += await readFile(join(directory, name), 'utf8'); } catch { /* Directories are not license texts. */ }
      notices += '\n';
    }
    notices += '\n';
  }
  await writeFile(join(bundle, 'THIRD-PARTY-NOTICES.txt'), notices);
  console.log(`DSH 插件目录：${bundle}`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
