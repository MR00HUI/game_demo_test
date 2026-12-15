'use strict';

/*
 * 开发自测：验证 launch.cmd 的三条行为。
 * 用一个临时编译的桩 chrome.exe 记录收到的参数，不打开真实浏览器。
 * 只写 dev-tests/.tmp-launch 下的临时文件，结束清理；不改产品文件。
 */

var fs = require('fs');
var os = require('os');
var path = require('path');
var assert = require('assert');
var spawnSync = require('child_process').spawnSync;

var ROOT = path.resolve(__dirname, '..');
var TMP = path.join(__dirname, '.tmp-launch');
var CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
var checks = 0;

function check(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function compile(source, outPath, target) {
  ensureDir(path.dirname(outPath));
  var sourcePath = outPath + '.cs';
  fs.writeFileSync(sourcePath, source, 'utf8');
  var result = spawnSync(CSC, [
    '/nologo',
    '/target:' + (target || 'winexe'),
    '/out:' + outPath,
    sourcePath
  ], { stdio: 'ignore', windowsHide: true });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error('csc 编译失败（status=' + result.status + '）：' + outPath);
  }
  fs.rmSync(sourcePath, { force: true });
}

function writeWrapper(file, assignments, target) {
  var lines = ['@echo off'];
  assignments.forEach(function (entry) {
    lines.push('set "' + entry[0] + '=' + entry[1] + '"');
  });
  lines.push('call "' + target + '"');
  lines.push('exit /b %ERRORLEVEL%');
  fs.writeFileSync(file, lines.join('\r\n') + '\r\n', 'ascii');
}

function runWrapper(cwd, wrapperName, outputPath) {
  var fd = fs.openSync(outputPath, 'w');
  var result = spawnSync(process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe', [
    '/d', '/c', wrapperName
  ], {
    cwd: cwd,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
    timeout: 20000
  });
  fs.closeSync(fd);
  var output = fs.readFileSync(outputPath, 'utf8');
  if (result.error) {
    throw result.error;
  }
  return { status: result.status, output: output };
}

async function waitForLog(file, timeoutMs) {
  var deadline = Date.now() + (timeoutMs || 6000);
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) {
      var text = fs.readFileSync(file, 'utf8');
      if (text.length > 0) {
        return text;
      }
    }
    await sleep(50);
  }
  throw new Error('桩浏览器没有在限定时间内写出参数：' + file);
}

async function main() {
  if (!fs.existsSync(CSC)) {
    throw new Error('找不到 csc.exe，无法编译桩浏览器：' + CSC);
  }
  if (fs.existsSync(TMP)) {
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  ensureDir(TMP);
  var runId = String(Date.now());
  var base = path.join(TMP, 'launch test ' + runId);
  ensureDir(base);

  try {
    var recorderSource = [
      'using System;',
      'using System.IO;',
      'public static class Program {',
      '  public static int Main(string[] args) {',
      '    string log = Environment.GetEnvironmentVariable("LAUNCH_TEST_LOG");',
      '    if (!string.IsNullOrEmpty(log)) {',
      '      File.WriteAllText(log, string.Join("\\n", args));',
      '    }',
      '    return 0;',
      '  }',
      '}'
    ].join('\n');
    var failSource = [
      'public static class Program {',
      '  public static int Main(string[] args) { return 1; }',
      '}'
    ].join('\n');
    var regSource = [
      'using System;',
      'public static class Program {',
      '  public static int Main(string[] args) {',
      '    string value = Environment.GetEnvironmentVariable("LAUNCH_TEST_REG_PATH");',
      '    Console.WriteLine("    (Default)    REG_SZ    " + value);',
      '    return 0;',
      '  }',
      '}'
    ].join('\n');

    // 让 ProgramFiles 路径本身带空格，验证浏览器定位与 start 引号处理。
    var fakeProgramFiles = path.join(base, 'program files');
    var fakeBrowser = path.join(fakeProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe');
    compile(recorderSource, fakeBrowser);

    var emptyX86 = path.join(base, 'program files x86 empty');
    var emptyLocal = path.join(base, 'local app data empty');
    var failBin = path.join(base, 'fail bin');
    ensureDir(emptyX86);
    ensureDir(emptyLocal);
    ensureDir(failBin);
    compile(failSource, path.join(failBin, 'reg.exe'));
    compile(failSource, path.join(failBin, 'findstr.exe'));

    /*
     * 受 Windows 本身影响的注意点：在 cmd 内部 set "ProgramFiles=..." 才会覆盖
     * %ProgramFiles%；从父进程传 ProgramFiles 环境变量给 cmd 不会生效。
     * 所以每个用例用一层临时包装脚本设置环境，再 call 真正的 launch.cmd。
     */

    /* 1. 仓库内真实路径：fake chrome 收到的参数必须恰为仓库 index.html 的 file URL */
    var log1 = path.join(base, 'launch-log-1.txt');
    var out1 = path.join(base, 'launch-out-1.txt');
    var wrapper1 = path.join(base, 'run-1.cmd');
    writeWrapper(wrapper1, [
      ['ProgramFiles', fakeProgramFiles],
      ['ProgramFiles(x86)', emptyX86],
      ['LocalAppData', emptyLocal],
      ['LAUNCH_TEST_LOG', log1]
    ], path.join(ROOT, 'launch.cmd'));
    var result1 = runWrapper(base, 'run-1.cmd', out1);
    check(result1.status === 0, '仓库内 launch.cmd 应退出 0，实际 ' + result1.status + '；输出：' + result1.output);
    var argText1 = await waitForLog(log1);
    var expected1 = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
    check(argText1 === expected1, '启动器传给浏览器的 URL 不对：' + JSON.stringify(argText1));
    console.log('PASS  仓库路径启动：exit=0, browser-arg=' + argText1);

    /* 2. 带空格的仓库副本路径：页面 URL 作为一个参数完整传入 */
    var spaceDir = path.join(base, 'game copy with spaces');
    ensureDir(spaceDir);
    fs.copyFileSync(path.join(ROOT, 'launch.cmd'), path.join(spaceDir, 'launch.cmd'));
    fs.writeFileSync(path.join(spaceDir, 'index.html'), '<!DOCTYPE html><title>stub</title>', 'utf8');
    var log2 = path.join(base, 'launch-log-2.txt');
    var out2 = path.join(base, 'launch-out-2.txt');
    var wrapper2 = path.join(base, 'run-2.cmd');
    writeWrapper(wrapper2, [
      ['ProgramFiles', fakeProgramFiles],
      ['ProgramFiles(x86)', emptyX86],
      ['LocalAppData', emptyLocal],
      ['LAUNCH_TEST_LOG', log2]
    ], path.join(spaceDir, 'launch.cmd'));
    var result2 = runWrapper(base, 'run-2.cmd', out2);
    check(result2.status === 0, '带空格路径的 launch.cmd 应退出 0，实际 ' + result2.status + '；输出：' + result2.output);
    var argText2 = await waitForLog(log2);
    var expected2 = 'file:///' + path.join(spaceDir, 'index.html').replace(/\\/g, '/');
    check(argText2 === expected2, '带空格路径的 URL 参数不对：' + JSON.stringify(argText2));
    check(argText2.indexOf('\n') === -1, '带空格的 URL 被拆成了多个参数：' + JSON.stringify(argText2));
    console.log('PASS  带空格路径启动：exit=0, 单一参数=' + argText2);

    /* 3. 标准路径只有 Edge：应按 Edge 路径找到并启动 */
    var fakeEdgeRoot = path.join(base, 'edge program files x86');
    var fakeEdge = path.join(fakeEdgeRoot, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    compile(recorderSource, fakeEdge);
    var logEdge = path.join(base, 'launch-log-edge.txt');
    var outEdge = path.join(base, 'launch-out-edge.txt');
    var wrapperEdge = path.join(base, 'run-edge.cmd');
    writeWrapper(wrapperEdge, [
      ['ProgramFiles', emptyX86],
      ['ProgramFiles(x86)', fakeEdgeRoot],
      ['LocalAppData', emptyLocal],
      ['LAUNCH_TEST_LOG', logEdge]
    ], path.join(ROOT, 'launch.cmd'));
    var resultEdge = runWrapper(base, 'run-edge.cmd', outEdge);
    check(resultEdge.status === 0, 'Edge 回退启动应退出 0，实际 ' + resultEdge.status + '；输出：' + resultEdge.output);
    var argTextEdge = await waitForLog(logEdge);
    check(argTextEdge === expected1, 'Edge 回退传给浏览器的 URL 不对：' + JSON.stringify(argTextEdge));
    console.log('PASS  仅 Edge 标准路径：exit=0, browser-arg=' + argTextEdge);

    /* 4. 标准路径都没有、注册表 App Paths 命中：应通过注册表路径启动 */
    var fakeRegBin = path.join(base, 'reg bin');
    compile(regSource, path.join(fakeRegBin, 'reg.exe'), 'exe');
    var logReg = path.join(base, 'launch-log-reg.txt');
    var outReg = path.join(base, 'launch-out-reg.txt');
    var wrapperReg = path.join(base, 'run-reg.cmd');
    writeWrapper(wrapperReg, [
      ['ProgramFiles', emptyX86],
      ['ProgramFiles(x86)', emptyX86],
      ['LocalAppData', emptyLocal],
      ['PATH', fakeRegBin + ';' + (process.env.PATH || process.env.Path || '')],
      ['LAUNCH_TEST_REG_PATH', fakeBrowser],
      ['LAUNCH_TEST_LOG', logReg]
    ], path.join(ROOT, 'launch.cmd'));
    var resultReg = runWrapper(base, 'run-reg.cmd', outReg);
    check(resultReg.status === 0, '注册表回退启动应退出 0，实际 ' + resultReg.status + '；输出：' + resultReg.output);
    var argTextReg = await waitForLog(logReg);
    check(argTextReg === expected1, '注册表回退传给浏览器的 URL 不对：' + JSON.stringify(argTextReg));
    console.log('PASS  注册表 App Paths 回退：exit=0, browser-arg=' + argTextReg);

    /* 5. 找不到浏览器：标准路径为空，PATH 里的 reg/findstr 均失败，应非零退出并输出明确错误 */
    var out3 = path.join(base, 'launch-out-3.txt');
    var wrapper3 = path.join(base, 'run-3.cmd');
    writeWrapper(wrapper3, [
      ['ProgramFiles', emptyX86],
      ['ProgramFiles(x86)', emptyX86],
      ['LocalAppData', emptyLocal],
      ['PATH', failBin]
    ], path.join(ROOT, 'launch.cmd'));
    var result3 = runWrapper(base, 'run-3.cmd', out3);
    check(result3.status !== 0, '找不到浏览器时应非零退出，实际 ' + result3.status);
    check(result3.output.indexOf('Chrome or Edge was not found') !== -1,
      '找不到浏览器时应输出明确错误，实际输出：' + JSON.stringify(result3.output));
    console.log('PASS  找不到浏览器：exit=' + result3.status + ', 输出=' + JSON.stringify(result3.output));

    console.log('LAUNCH TEST PASSED (' + checks + ' checks)');
  } finally {
    await sleep(200);
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main().catch(function (error) {
  console.error('LAUNCH TEST FAILED');
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
