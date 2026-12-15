'use strict';

/*
 * 测试角色独立验收：R6.3 启动命令（launch.cmd）。
 * 用临时编译的桩 chrome.exe/msedge.exe 记录启动器传给浏览器的参数；
 * 不改产品文件，所有临时物都放在 tests/.tmp-launch-* 并在结束时清理。
 * 预期来自 docs/PRD.md v1.1、docs/ARCHITECTURE.md v1.1 与 README.md。
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const TEMP_ROOT = path.join(ROOT, 'tests', '.tmp-launch-' + process.pid + '-' + Date.now());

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

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function waitForFile(file, timeoutMs, label) {
  const until = Date.now() + (timeoutMs || 5000);
  while (Date.now() < until) {
    if (fs.existsSync(file)) {
      const text = readText(file);
      if (text.length > 0) {
        return text;
      }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  throw new Error('等待文件超时：' + (label || file));
}

function parseStubLog(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const out = { args: [] };
  for (const line of lines) {
    if (line.indexOf('COUNT=') === 0) {
      out.count = Number(line.slice('COUNT='.length));
    } else if (/^ARG\d+=/.test(line)) {
      out.args.push(line.slice(line.indexOf('=') + 1));
    }
  }
  return out;
}

function runCmd(file, env, cwd) {
  return spawnSync('cmd.exe', ['/d', '/c', file], {
    cwd: cwd || TEMP_ROOT,
    env: env || process.env,
    encoding: 'utf8',
    windowsHide: true
  });
}

function expectedFileUrl(file) {
  return 'file:///' + file.replace(/\\/g, '/');
}

function makeBrowserStub(targetExe) {
  fs.mkdirSync(path.dirname(targetExe), { recursive: true });
  fs.copyFileSync(path.join(TEMP_ROOT, 'stub.exe'), targetExe);
}

function logPath(name) {
  return path.join(TEMP_ROOT, 'logs', name);
}

function stubLogEnv(name) {
  const env = Object.assign({}, process.env);
  env.STUB_LOG = logPath(name);
  return env;
}

function makeWrapper(cmdPath, launchPath, extra) {
  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    'set "ProgramFiles=' + path.join(TEMP_ROOT, 'pf') + '"',
    'set "ProgramFiles(x86)=' + path.join(TEMP_ROOT, 'pf86') + '"',
    'set "LocalAppData=' + path.join(TEMP_ROOT, 'local') + '"',
    'set "PATH=' + path.join(TEMP_ROOT, 'bin') + ';%PATH%"',
    extra || '',
    'call "' + launchPath + '"',
    'set "RC=%ERRORLEVEL%"',
    'echo LAUNCH_EXIT=%RC%',
    'exit /b %RC%'
  ].filter(function (line) { return line !== ''; });
  write(cmdPath, lines.join('\r\n') + '\r\n');
}

async function main() {
  if (!fs.existsSync(CSC)) {
    throw new Error('缺少 C# 编译器，无法编译桩浏览器：' + CSC);
  }
  fs.mkdirSync(TEMP_ROOT, { recursive: true });
  fs.mkdirSync(path.join(TEMP_ROOT, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(TEMP_ROOT, 'bin'), { recursive: true });

  console.log('ROOT ' + ROOT);
  console.log('NODE ' + NODE);
  console.log('CSC ' + CSC);
  console.log('TEMP_ROOT ' + TEMP_ROOT);

  // 桩 exe：把启动器传来的参数写到 STUB_LOG。
  const csFile = path.join(TEMP_ROOT, 'stub.cs');
  write(csFile, [
    'using System;',
    'using System.IO;',
    'using System.Text;',
    'class Program {',
    '  static int Main(string[] args) {',
    '    string log = Environment.GetEnvironmentVariable("STUB_LOG");',
    '    using (var writer = new StreamWriter(log, false, new UTF8Encoding(false))) {',
    '      writer.WriteLine("COUNT=" + args.Length);',
    '      for (int i = 0; i < args.Length; i += 1) {',
    '        writer.WriteLine("ARG" + i + "=" + args[i]);',
    '      }',
    '    }',
    '    return 0;',
    '  }',
    '}'
  ].join('\n'));
  const compile = spawnSync(CSC, ['/nologo', '/out:' + path.join(TEMP_ROOT, 'stub.exe'), csFile], {
    cwd: TEMP_ROOT,
    encoding: 'utf8',
    windowsHide: true
  });
  check(compile.status === 0, '桩浏览器编译失败：' + (compile.stderr || compile.stdout));
  check(fs.existsSync(path.join(TEMP_ROOT, 'stub.exe')), '桩浏览器未生成');

  // 1) Chrome 标准路径：README 的单条命令应把本地 index.html 的 file:// 地址交给浏览器。
  makeBrowserStub(path.join(TEMP_ROOT, 'pf', 'Google', 'Chrome', 'Application', 'chrome.exe'));
  makeWrapper(path.join(TEMP_ROOT, 'run-chrome.cmd'), path.join(ROOT, 'launch.cmd'));
  let result = runCmd(path.join(TEMP_ROOT, 'run-chrome.cmd'), stubLogEnv('chrome.txt'));
  check(result.status === 0, 'Chrome 标准路径启动应退出 0，实际 ' + result.status + '；stderr=' + result.stderr);
  const chromeLog = parseStubLog(waitForFile(logPath('chrome.txt'), 5000, 'Chrome 桩参数'));
  const expectedUrl = expectedFileUrl(path.join(ROOT, 'index.html'));
  check(chromeLog.count === 1, '启动器必须只向浏览器传一个参数，实际 ' + chromeLog.count);
  check(chromeLog.args.length === 1 && chromeLog.args[0] === expectedUrl,
    '启动器传给 Chrome 的地址错误：' + JSON.stringify(chromeLog.args) + '，期望 ' + expectedUrl);
  console.log('CHROME_STUB_LOG ' + JSON.stringify(chromeLog));
  console.log('CHROME_CMD ' + JSON.stringify(result.stdout.trim().split(/\r?\n/)));

  // 2) 仅 Edge 标准路径：应回退到 Edge，仍传同一个本地文件地址。
  fs.rmSync(path.join(TEMP_ROOT, 'pf', 'Google'), { recursive: true, force: true });
  makeBrowserStub(path.join(TEMP_ROOT, 'pf86', 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  makeWrapper(path.join(TEMP_ROOT, 'run-edge.cmd'), path.join(ROOT, 'launch.cmd'));
  result = runCmd(path.join(TEMP_ROOT, 'run-edge.cmd'), stubLogEnv('edge.txt'));
  check(result.status === 0, '仅 Edge 标准路径启动应退出 0，实际 ' + result.status + '；stderr=' + result.stderr);
  const edgeLog = parseStubLog(waitForFile(logPath('edge.txt'), 5000, 'Edge 桩参数'));
  check(edgeLog.count === 1, '仅 Edge 时启动器必须只传一个参数，实际 ' + edgeLog.count);
  check(edgeLog.args.length === 1 && edgeLog.args[0] === expectedUrl,
    '启动器传给 Edge 的地址错误：' + JSON.stringify(edgeLog.args));
  console.log('EDGE_STUB_LOG ' + JSON.stringify(edgeLog));

  // 3) 仓库路径含空格：启动器必须把含空格的本地文件地址作为单个参数传递。
  const spaceRepo = path.join(TEMP_ROOT, 'space dir', 'repo');
  fs.mkdirSync(spaceRepo, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'launch.cmd'), path.join(spaceRepo, 'launch.cmd'));
  fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(spaceRepo, 'index.html'));
  makeBrowserStub(path.join(TEMP_ROOT, 'pf', 'Google', 'Chrome', 'Application', 'chrome.exe'));
  makeWrapper(path.join(TEMP_ROOT, 'run-space.cmd'), path.join(spaceRepo, 'launch.cmd'));
  result = runCmd(path.join(TEMP_ROOT, 'run-space.cmd'), stubLogEnv('space.txt'));
  check(result.status === 0, '含空格路径启动应退出 0，实际 ' + result.status + '；stderr=' + result.stderr);
  const spaceLog = parseStubLog(waitForFile(logPath('space.txt'), 5000, '含空格路径桩参数'));
  const spaceExpected = expectedFileUrl(path.join(spaceRepo, 'index.html'));
  check(spaceLog.count === 1, '含空格路径时启动器必须只传一个参数，实际 ' + spaceLog.count);
  check(spaceLog.args.length === 1 && spaceLog.args[0] === spaceExpected,
    '含空格路径的地址错误：' + JSON.stringify(spaceLog.args) + '，期望 ' + spaceExpected);
  console.log('SPACE_STUB_LOG ' + JSON.stringify(spaceLog));

  // 4) 找不到受支持浏览器：应非零退出并向 stderr 给出明确错误。
  fs.rmSync(path.join(TEMP_ROOT, 'pf'), { recursive: true, force: true });
  fs.rmSync(path.join(TEMP_ROOT, 'pf86'), { recursive: true, force: true });
  write(path.join(TEMP_ROOT, 'bin', 'reg.cmd'), '@echo off\r\nexit /b 1\r\n');
  makeWrapper(path.join(TEMP_ROOT, 'run-missing.cmd'), path.join(ROOT, 'launch.cmd'));
  result = runCmd(path.join(TEMP_ROOT, 'run-missing.cmd'), Object.assign({}, process.env));
  check(result.status !== 0, '找不到浏览器时启动器必须非零退出，实际 ' + result.status);
  const missingOutput = (result.stderr || '') + (result.stdout || '');
  check(/Chrome or Edge was not found/i.test(missingOutput),
    '找不到浏览器时必须给出明确错误，实际输出：' + JSON.stringify(missingOutput));
  console.log('MISSING_BROWSER ' + JSON.stringify({
    status: result.status,
    output: missingOutput.trim().split(/\r?\n/)
  }));

  // 5) 启动器旁边没有 index.html：应非零退出并明确指出缺失。
  const missingIndexDir = path.join(TEMP_ROOT, 'missing-index');
  fs.mkdirSync(missingIndexDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'launch.cmd'), path.join(missingIndexDir, 'launch.cmd'));
  makeBrowserStub(path.join(TEMP_ROOT, 'pf', 'Google', 'Chrome', 'Application', 'chrome.exe'));
  makeWrapper(path.join(TEMP_ROOT, 'run-missing-index.cmd'), path.join(missingIndexDir, 'launch.cmd'));
  result = runCmd(path.join(TEMP_ROOT, 'run-missing-index.cmd'), Object.assign({}, process.env));
  check(result.status !== 0, '缺少 index.html 时启动器必须非零退出，实际 ' + result.status);
  const missingIndexOutput = (result.stderr || '') + (result.stdout || '');
  check(/index\.html was not found|index\.html/i.test(missingIndexOutput),
    '缺少 index.html 时必须给出明确错误，实际输出：' + JSON.stringify(missingIndexOutput));
  console.log('MISSING_INDEX ' + JSON.stringify({
    status: result.status,
    output: missingIndexOutput.trim().split(/\r?\n/)
  }));

  pass('C-R6-03', 'README 的 .\\launch.cmd 经 cmd 执行后以单个 file:// 参数打开本地 index.html（Chrome/Edge/含空格路径），失败路径非零退出');
  console.log('LAUNCH ACCEPTANCE PASSED (' + checks + ' checks, ' + summary.length + ' cases)');
}

main().catch(function (error) {
  console.error('LAUNCH ACCEPTANCE FAILED');
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
}).finally(function () {
  try {
    fs.rmSync(TEMP_ROOT, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.error('CLEANUP warning: ' + error.message);
  }
});
