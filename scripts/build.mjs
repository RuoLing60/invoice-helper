// 建置：打包 JS、複製樣式、產生 wasm base64，必要時合成單檔 HTML
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'dist');
const single = process.argv.includes('--single');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120'],
  outfile: path.join(dist, 'app.js'),
  legalComments: 'none',
  logLevel: 'warning',
});

fs.copyFileSync(path.join(root, 'index.html'), path.join(dist, 'index.html'));
fs.mkdirSync(path.join(dist, 'styles'), { recursive: true });
for (const name of ['app.css', 'paper.css', 'allowance.css']) {
  fs.copyFileSync(path.join(root, 'styles', name), path.join(dist, 'styles', name));
}

const sqlDir = path.join(root, 'node_modules', 'sql.js', 'dist');
fs.copyFileSync(path.join(sqlDir, 'sql-wasm.js'), path.join(dist, 'sql-wasm.js'));

const wasm = fs.readFileSync(path.join(sqlDir, 'sql-wasm.wasm'));
const base64 = wasm.toString('base64');
fs.writeFileSync(
  path.join(dist, 'wasm-data.js'),
  'window.SQL_WASM_BINARY=(function(){var s=atob("' + base64 + '");var a=new Uint8Array(s.length);for(var i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a;})();\n',
);

const appJs = fs.readFileSync(path.join(dist, 'app.js'), 'utf8');
if (appJs.includes('</script')) throw new Error('app.js 含有 </script>，無法內嵌');

if (single) {
  const sqlJs = fs.readFileSync(path.join(dist, 'sql-wasm.js'), 'utf8');
  const wasmJs = fs.readFileSync(path.join(dist, 'wasm-data.js'), 'utf8');
  if (sqlJs.includes('</script')) throw new Error('sql-wasm.js 含有 </script>，無法內嵌');
  const css = fs.readFileSync(path.join(root, 'styles', 'app.css'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'styles', 'paper.css'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'styles', 'allowance.css'), 'utf8');
  let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  html = html.replace('<link rel="stylesheet" href="styles/app.css">', '<style>' + css + '</style>');
  html = html.replace('<link rel="stylesheet" href="styles/paper.css">', '');
  html = html.replace('<link rel="stylesheet" href="styles/allowance.css">', '');
  html = html.replace('<script src="sql-wasm.js"></script>', '<script>' + sqlJs + '</script>');
  html = html.replace('<script src="wasm-data.js"></script>', '<script>' + wasmJs + '</script>');
  html = html.replace('<script src="app.js"></script>', '<script>' + appJs + '</script>');
  fs.writeFileSync(path.join(dist, '發票小幫手.html'), html);
}

const kb = (n) => Math.round(n / 1024) + ' KB';
console.log('build ok');
for (const f of fs.readdirSync(dist)) {
  const p = path.join(dist, f);
  const s = fs.statSync(p);
  console.log('  ' + f + (s.isDirectory() ? '/' : '  ' + kb(s.size)));
}