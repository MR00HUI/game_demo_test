'use strict';

/*
 * 测试角色独立验收：R6.2 静态依赖/持久化扫描、R6.3 README 单一启动方式。
 * 预期来自 docs/PRD.md v1.1 与 docs/ARCHITECTURE.md v1.1。
 * 运行：DSH 私有 Node 加载本文件。
 */

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PRODUCT_FILES = [
  'index.html',
  'launch.cmd',
  'README.md',
  'src/core/rng.js',
  'src/core/names.js',
  'src/core/crickets.js',
  'src/core/battle.js',
  'src/ui/app.js',
  'src/ui/styles.css'
];

let checks = 0;
const summary = [];

function check(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}

function pass(id, description) {
  summary.push({ id: id, description: description });
  console.log('PASS  ' + id + '  ' + description);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
}

for (const rel of PRODUCT_FILES) {
  check(fs.existsSync(path.join(ROOT, rel)), '产品文件缺失：' + rel);
}

/* ---------- C-R6-02：无外网资源、无业务后端/持久化 ---------- */

const externalUrlHits = [];
const forbiddenApiHits = [];
const forbiddenPatterns = [
  { name: 'fetch', regex: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', regex: /\bXMLHttpRequest\b/ },
  { name: 'WebSocket', regex: /\bWebSocket\b/ },
  { name: 'Worker', regex: /\bnew\s+Worker\b|\bServiceWorker\b/ },
  { name: 'ES module', regex: /<script[^>]+type\s*=\s*["']module["']/i },
  { name: 'import/export', regex: /^\s*(import|export)\s+/m },
  { name: 'localStorage', regex: /\blocalStorage\b/ },
  { name: 'sessionStorage', regex: /\bsessionStorage\b/ },
  { name: 'indexedDB', regex: /\bindexedDB\b/ },
  { name: 'document.cookie', regex: /\bdocument\.cookie\b/ },
  { name: 'Math.random', regex: /\bMath\.random\b/ }
];

for (const rel of PRODUCT_FILES) {
  const source = read(rel);
  const urlMatches = source.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  urlMatches.forEach(function (url) { externalUrlHits.push(rel + ': ' + url); });
  for (const pattern of forbiddenPatterns) {
    if (pattern.regex.test(source)) {
      forbiddenApiHits.push(rel + ': ' + pattern.name);
    }
  }
}

assert.deepStrictEqual(externalUrlHits, [], '产品文件不得出现 http(s) URL：' + JSON.stringify(externalUrlHits));
assert.deepStrictEqual(forbiddenApiHits, [], '产品文件不得出现网络/持久化/非确定性 API：' + JSON.stringify(forbiddenApiHits));

const index = read('index.html');
const styles = read('src/ui/styles.css');
const scriptSrcs = Array.from(index.matchAll(/<script[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)).map(function (m) { return m[1]; });
const linkHrefs = Array.from(index.matchAll(/<link[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)).map(function (m) { return m[1]; });
check(scriptSrcs.length === 5, 'index.html 必须且只能加载 5 个本地脚本，实际 ' + scriptSrcs.length);
check(scriptSrcs.every(function (src) { return src.indexOf('src/') === 0; }),
  '脚本必须全部来自本地 src/ 相对路径：' + JSON.stringify(scriptSrcs));
check(linkHrefs.length === 1 && linkHrefs[0] === 'src/ui/styles.css',
  '样式表必须且只能是本地 src/ui/styles.css：' + JSON.stringify(linkHrefs));
check(!/<img\b/i.test(index), 'index.html 不得引入图片资源');
check(!/url\s*\(/i.test(styles), 'styles.css 不得引用 url() 资源');
check(!/@import\b/i.test(styles), 'styles.css 不得使用 @import 远程样式');
check(!/@font-face\b/i.test(styles), 'styles.css 不得使用在线字体');
check(!/https?:\/\//i.test(index), 'index.html 不得出现外网 URL');
check(!/https?:\/\//i.test(styles), 'styles.css 不得出现外网 URL');

const launch = read('launch.cmd');
check(!/\b(curl|bitsadmin|certutil|Invoke-WebRequest|powershell|wget)\b/i.test(launch),
  '启动器不得下载或联网');
check(/start\s+""\s+"%BROWSER%"\s+"%PAGE_URL%"/.test(launch),
  '启动器必须用本地文件地址启动浏览器');
check(!/https?:\/\//i.test(launch), '启动器不得出现外网 URL');

const productHashes = PRODUCT_FILES.map(function (rel) {
  return sha256(rel) + '  ' + rel;
});
console.log('PRODUCT_HASHES');
productHashes.forEach(function (line) { console.log('  ' + line); });
console.log('PRODUCT_FILES_ALLOWLIST ' + JSON.stringify(PRODUCT_FILES));

pass('C-R6-02', '产品文件无外网 URL、网络 API、持久化写入、ES module、图片资源与远程字体');

/* ---------- C-R6-03：README 只给一种启动方式 ---------- */

const readme = read('README.md');
const fences = Array.from(readme.matchAll(/```[^\n]*\r?\n([\s\S]*?)```/g)).map(function (m) {
  return m[1].trim();
});
check(fences.length === 1, 'README 必须且只能给出一个代码块启动方式，实际 ' + fences.length);
check(fences[0] === '.\\launch.cmd', 'README 的唯一命令必须是 .\\launch.cmd，实际 ' + JSON.stringify(fences[0]));
check(readme.indexOf('index.html') >= 0, 'README 必须说明启动器打开本地 index.html');
check(/本地文件地址/.test(readme), 'README 必须说明以本地文件地址打开');
const alternativePatterns = [
  /\bnpm\s+(run|start|install|exec)\b/i,
  /\bpnpm\b/i,
  /\byarn\b/i,
  /\bnpx\b/i,
  /\bpython\s+-m\s+http\.server\b/i,
  /\bnode\s+\S+\.js\b/i,
  /\bhttp-server\b/i,
  /\blive-server\b/i,
  /\bstart\s+index\.html\b/i,
  /\bserve\b/i
];
const alternatives = alternativePatterns.filter(function (regex) { return regex.test(readme); });
assert.deepStrictEqual(alternatives.map(String), [], 'README 不得给出第二种启动方式');
check(!/https?:\/\//i.test(readme), 'README 不得给出外网地址');
console.log('README_CODE_BLOCKS ' + JSON.stringify(fences));
pass('C-R6-03', 'README 只有一条可复制执行的 .\\launch.cmd 命令，并说明启动器打开本地 index.html');

console.log('STATIC ACCEPTANCE PASSED (' + checks + ' checks, ' + summary.length + ' cases)');
