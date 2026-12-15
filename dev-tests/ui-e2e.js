'use strict';

/*
 * 开发自测：用无头 Chrome 打开真实的 file:// index.html，通过 CDP 驱动真实点击。
 * 只使用 Node 自带模块（child_process/fs/net/assert/WebSocket/fetch）。
 * 这份脚本是开发自测，不是验收用例；产品本身不依赖 Node 或任何测试脚本。
 */

var fs = require('fs');
var os = require('os');
var path = require('path');
var assert = require('assert');
var spawn = require('child_process').spawn;
var spawnSync = require('child_process').spawnSync;
var pathToFileURL = require('url').pathToFileURL;

var ROOT = path.resolve(__dirname, '..');
var PAGE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
var STAT_LABELS = { tooth: '牙口', shell: '甲壳', speed: '身法', stamina: '体力' };
var STAT_KEYS = ['tooth', 'shell', 'speed', 'stamina'];
var checks = 0;

function check(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function findBrowser() {
  var candidates = [
    process.env.E2E_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft\\Edge\\Application\\msedge.exe')
  ];
  for (var i = 0; i < candidates.length; i += 1) {
    if (candidates[i] && fs.existsSync(candidates[i])) {
      return candidates[i];
    }
  }
  throw new Error('未找到 Chrome 或 Edge，无法运行界面自测');
}

function CDP(wsUrl) {
  this.wsUrl = wsUrl;
  this.nextId = 1;
  this.pending = new Map();
  this.handlers = new Map();
  this.ws = null;
  this.closed = false;
}

CDP.prototype.connect = function () {
  var self = this;
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket(self.wsUrl);
    self.ws = ws;
    ws.addEventListener('open', function () { resolve(); });
    ws.addEventListener('error', function () { reject(new Error('CDP WebSocket 连接失败')); });
    ws.addEventListener('close', function () {
      self.closed = true;
      self.pending.forEach(function (pending) {
        pending.reject(new Error('CDP 连接已关闭'));
      });
      self.pending.clear();
    });
    ws.addEventListener('message', function (event) {
      var message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      if (message.id) {
        var pending = self.pending.get(message.id);
        if (!pending) {
          return;
        }
        self.pending.delete(message.id);
        if (message.error) {
          pending.reject(new Error(message.error.message + ' ' + JSON.stringify(message.error.data || '')));
        } else {
          pending.resolve(message.result);
        }
        return;
      }
      if (!message.method) {
        return;
      }
      var handlers = self.handlers.get(message.method);
      if (handlers) {
        Array.from(handlers).forEach(function (handler) {
          handler(message.params);
        });
      }
    });
  });
};

CDP.prototype.send = function (method, params) {
  var self = this;
  return new Promise(function (resolve, reject) {
    if (self.closed) {
      reject(new Error('CDP 连接已关闭，无法发送 ' + method));
      return;
    }
    var id = self.nextId;
    self.nextId += 1;
    self.pending.set(id, { resolve: resolve, reject: reject });
    self.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  });
};

CDP.prototype.on = function (method, handler) {
  if (!this.handlers.has(method)) {
    this.handlers.set(method, new Set());
  }
  this.handlers.get(method).add(handler);
};

CDP.prototype.waitEvent = function (method, timeoutMs) {
  var self = this;
  return new Promise(function (resolve, reject) {
    if (!self.handlers.has(method)) {
      self.handlers.set(method, new Set());
    }
    var handlers = self.handlers.get(method);
    var timer = setTimeout(function () {
      handlers.delete(handler);
      reject(new Error('等待事件超时：' + method));
    }, timeoutMs || 15000);
    function handler(params) {
      clearTimeout(timer);
      handlers.delete(handler);
      resolve(params);
    }
    handlers.add(handler);
  });
};

CDP.prototype.close = function () {
  if (this.ws) {
    try { this.ws.close(); } catch (error) { /* ignore */ }
  }
};

function normalizeCandidatesForDom(candidates) {
  return candidates.map(function (candidate, index) {
    return {
      label: '候选 ' + (index + 1),
      name: candidate.name,
      stats: STAT_KEYS.map(function (key) {
        return STAT_LABELS[key] + ' ' + candidate.stats[key];
      }).join(' · ')
    };
  });
}

function expectedLogText(log) {
  var attackerLabel = log.attackerSide === 'player' ? '己方' : '对手';
  var defenderLabel = log.attackerSide === 'player' ? '对手' : '己方';
  return '第 ' + log.round + ' 回合 · ' + attackerLabel + '「' + log.attackerName +
    '」出手，造成 ' + log.damage + ' 点伤害；' + defenderLabel + '剩余体力 ' +
    log.defenderRemainingStamina;
}

function expectedResultText(result, player, opponent) {
  var winnerLabel = result.winnerSide === 'player' ? '己方' : '对手';
  var winnerName = result.winnerSide === 'player' ? player.name : opponent.name;
  return '胜者：' + winnerLabel + '「' + winnerName + '」｜总回合数：' + result.totalRounds;
}

function killTree(pid) {
  if (!pid) {
    return;
  }
  try {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } catch (error) {
    /* ignore */
  }
}

async function main() {
  var browserPath = findBrowser();
  var profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-cricket-e2e-'));
  var browser = null;
  var cdp = null;

  try {
    console.log('BROWSER ' + browserPath);
    console.log('PAGE_URL ' + PAGE_URL);
    console.log('OFFLINE emulation: on');

    var args = [
      '--headless=new',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profileDir,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--metrics-recording-only',
      '--mute-audio',
      'about:blank'
    ];
    browser = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true });

    var portFile = path.join(profileDir, 'DevToolsActivePort');
    var deadline = Date.now() + 15000;
    var port = null;
    while (Date.now() < deadline) {
      if (fs.existsSync(portFile)) {
        var lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        if (lines[0]) {
          port = lines[0];
          break;
        }
      }
      await sleep(100);
    }
    if (!port) {
      throw new Error('Chrome 未在 15 秒内写出 DevToolsActivePort');
    }

    var targetResponse = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' });
    check(targetResponse.ok, '创建 Chrome 页面目标失败：HTTP ' + targetResponse.status);
    var target = await targetResponse.json();

    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.connect();

    var events = { exceptions: [], logErrors: [], requests: [] };
    cdp.on('Runtime.exceptionThrown', function (params) {
      var details = params.exceptionDetails;
      events.exceptions.push(
        details.text + ' ' + (details.exception && details.exception.description ? details.exception.description : '')
      );
    });
    cdp.on('Log.entryAdded', function (params) {
      if (params.entry && params.entry.level === 'error') {
        events.logErrors.push(params.entry.text);
      }
    });
    cdp.on('Network.requestWillBeSent', function (params) {
      events.requests.push(params.request.url);
    });

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');

    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: [
        'window.__e2eErrors = [];',
        'window.addEventListener("error", function (e) {',
        '  window.__e2eErrors.push("error: " + (e.message || e.type) + " @ " + (e.filename || "") + ":" + (e.lineno || 0));',
        '});',
        'window.addEventListener("unhandledrejection", function (e) {',
        '  window.__e2eErrors.push("unhandledrejection: " + (e.reason && e.reason.message ? e.reason.message : String(e.reason)));',
        '});'
      ].join('\n')
    });

    async function evaluate(expression) {
      var response = await cdp.send('Runtime.evaluate', {
        expression: expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true
      });
      if (response.exceptionDetails) {
        var details = response.exceptionDetails;
        var message = details.text + ' ' +
          (details.exception && details.exception.description ? details.exception.description : '');
        throw new Error('页面表达式执行失败：' + message + '\n--- expression ---\n' + expression.slice(0, 700));
      }
      return response.result.value;
    }

    async function waitFor(expression, timeoutMs, label) {
      var until = Date.now() + (timeoutMs || 10000);
      var lastError = null;
      while (Date.now() < until) {
        try {
          if (await evaluate(expression)) {
            return;
          }
        } catch (error) {
          lastError = error;
        }
        await sleep(25);
      }
      throw new Error('等待条件超时：' + (label || expression) + (lastError ? '；最后错误：' + lastError.message : ''));
    }

    var READ_STATE = [
      '(() => {',
      '  function panel(side) {',
      '    var root = document.getElementById(side + "-panel");',
      '    var stats = {};',
      '    root.querySelectorAll("[data-stat]").forEach(function (el) {',
      '      stats[el.getAttribute("data-stat")] = el.textContent;',
      '    });',
      '    return {',
      '      name: root.querySelector(".fighter-name").textContent,',
      '      stats: stats,',
      '      staminaText: root.querySelector(".stamina-text").textContent,',
      '      fillWidth: root.querySelector(".stamina-fill").style.width',
      '    };',
      '  }',
      '  var seedText = document.getElementById("current-seed").textContent.trim();',
      '  var seedMatch = /^0x[0-9a-f]{8}$/.test(seedText);',
      '  return {',
      '    seedText: seedText,',
      '    seedValidFormat: seedMatch,',
      '    seedValue: seedMatch ? parseInt(seedText.slice(2), 16) : null,',
      '    candidates: Array.prototype.slice.call(document.querySelectorAll("#candidate-list .candidate-card")).map(function (b) {',
      '      return {',
      '        label: b.querySelector(".candidate-label").textContent,',
      '        name: b.querySelector(".candidate-name").textContent,',
      '        stats: b.querySelector(".candidate-stats").textContent,',
      '        disabled: b.disabled',
      '      };',
      '    }),',
      '    startHidden: document.getElementById("start-battle").hidden,',
      '    startDisabled: document.getElementById("start-battle").disabled,',
      '    replayHidden: document.getElementById("replay").hidden,',
      '    resultHidden: document.getElementById("result").hidden,',
      '    resultText: document.getElementById("result-text").textContent,',
      '    logs: Array.prototype.slice.call(document.querySelectorAll("#battle-log li")).map(function (li) { return li.textContent; }),',
      '    panels: { player: panel("player"), opponent: panel("opponent") },',
      '    marker: window.__e2eMarker,',
      '    url: location.href,',
      '    errors: window.__e2eErrors ? window.__e2eErrors.slice() : null',
      '  };',
      '})()'
    ].join('\n');

    async function readState() {
      return evaluate(READ_STATE);
    }

    async function storageSnapshot() {
      return evaluate([
        '(() => {',
        '  var out = { url: location.href, cookie: document.cookie };',
        '  try { out.localStorage = localStorage.length; } catch (e) { out.localStorage = "unavailable:" + e.name; }',
        '  try { out.sessionStorage = sessionStorage.length; } catch (e) { out.sessionStorage = "unavailable:" + e.name; }',
        '  return out;',
        '})()'
      ].join('\n'));
    }

    async function listenerCount(selector) {
      var response = await cdp.send('Runtime.evaluate', {
        expression: 'document.querySelector(' + JSON.stringify(selector) + ')'
      });
      if (!response.result.objectId) {
        throw new Error('取不到元素对象：' + selector);
      }
      var listeners = await cdp.send('DOMDebugger.getEventListeners', { objectId: response.result.objectId });
      await cdp.send('Runtime.releaseObject', { objectId: response.result.objectId });
      return listeners.listeners.length;
    }

    async function allListenerCounts() {
      var out = {};
      var selectors = ['#candidate-list', '#start-battle', '#replay'];
      for (var i = 0; i < selectors.length; i += 1) {
        out[selectors[i]] = await listenerCount(selectors[i]);
      }
      return out;
    }

    function assertSelectState(state, seedsBefore) {
      check(state.seedValidFormat, '种子必须是 0x + 8 位十六进制：' + state.seedText);
      if (seedsBefore.length > 0) {
        check(state.seedValue !== seedsBefore[seedsBefore.length - 1], '相邻两局种子不得相同');
      }
      check(state.candidates.length === 3, 'SELECT 状态候选必须恰为 3 只');
      check(state.startHidden && state.startDisabled, 'SELECT 状态开战必须不可用');
      check(state.replayHidden, 'SELECT 状态不得显示再来一局');
      check(state.resultHidden, 'SELECT 状态不得显示结果');
      check(state.logs.length === 0, 'SELECT 状态日志必须为空');
      check(state.panels.player.name === '未选择' && state.panels.opponent.name === '未选择', 'SELECT 状态面板必须清空');
      STAT_KEYS.forEach(function (key) {
        check(state.panels.player.stats[key] === '—' && state.panels.opponent.stats[key] === '—', 'SELECT 状态属性必须清空');
      });
      check(state.panels.player.staminaText === '—' && state.panels.opponent.staminaText === '—', 'SELECT 状态体力必须清空');
      check(parseFloat(state.panels.player.fillWidth) === 0 && parseFloat(state.panels.opponent.fillWidth) === 0, 'SELECT 状态体力条必须归零');
    }

    function assertCandidatesDom(state, expectedCandidates) {
      var dom = state.candidates.map(function (c) {
        return { label: c.label, name: c.name, stats: c.stats };
      });
      assert.deepStrictEqual(dom, normalizeCandidatesForDom(expectedCandidates),
        '页面候选与同种子核心输出不一致');
    }

    var loaded = cdp.waitEvent('Page.loadEventFired', 15000);
    await cdp.send('Page.navigate', { url: PAGE_URL });
    await loaded;
    await waitFor(
      'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && /^0x[0-9a-f]{8}$/.test(document.getElementById("current-seed").textContent.trim())',
      10000,
      '页面初始化完成（3 只候选与 8 位十六进制种子）'
    );

    await evaluate('window.__e2eMarker = "no-reload-" + Date.now(); true;');

    var initial = await readState();
    var seeds = [];
    assertSelectState(initial, seeds);
    seeds.push(initial.seedValue);
    check(initial.url === PAGE_URL, '页面地址不得改变');
    check(initial.errors && initial.errors.length === 0, '页面加载不得有未捕获错误');
    check(Array.isArray(initial.errors), '错误收集脚本必须已注入');

    var storageBefore = await storageSnapshot();
    var listenersBefore = await allListenerCounts();
    console.log('LISTENERS before ' + JSON.stringify(listenersBefore));
    console.log('STORAGE before ' + JSON.stringify(storageBefore));

    var gameResults = [];

    for (var gameIndex = 0; gameIndex < 5; gameIndex += 1) {
      var state;
      if (gameIndex === 0) {
        state = initial;
      } else {
        var previousSeed = seeds[seeds.length - 1];
        await evaluate('document.getElementById("replay").click(); true;');
        await waitFor(
          'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && document.getElementById("current-seed").textContent.trim() !== "0x' +
            previousSeed.toString(16).padStart(8, '0') + '"',
          5000,
          '再来一局进入 SELECT（新种子与 3 只候选）'
        );
        state = await readState();
        check(state.marker, '再来一局不得整页重载（内存标记丢失）');
        assertSelectState(state, seeds);
        seeds.push(state.seedValue);
      }

      var seedValue = state.seedValue;
      var expectedData = await evaluate([
        '(() => {',
        '  var streams = CricketCore.createGameSeeds(' + seedValue + ');',
        '  return {',
        '    candidates: CricketCore.generateCandidates(streams.candidates, 3),',
        '    opponent: CricketCore.generateOpponent(streams.opponent),',
        '    streams: streams',
        '  };',
        '})()'
      ].join('\n'));
      assertCandidatesDom(state, expectedData.candidates);

      var candidateIndex = gameIndex % 3;
      var player = expectedData.candidates[candidateIndex];
      var opponent = expectedData.opponent;

      await evaluate(
        'document.querySelectorAll("#candidate-list .candidate-card")[' + candidateIndex + '].click(); true;'
      );
      var ready = await readState();
      check(ready.seedValue === seedValue, '选择候选不得换种子');
      check(ready.candidates.length === 3, '选择后候选仍为 3 只');
      check(!ready.startHidden && !ready.startDisabled, 'READY 状态开战必须可用');
      check(ready.replayHidden, 'READY 状态不得显示再来一局');
      check(ready.resultHidden, 'READY 状态不得显示结果');
      check(ready.logs.length === 0, '开战前日志必须为空');
      check(ready.panels.player.name === player.name, '己方名称必须与所选候选一致');
      STAT_KEYS.forEach(function (key) {
        check(ready.panels.player.stats[key] === String(player.stats[key]), '己方属性必须与候选一致：' + key);
        check(ready.panels.opponent.stats[key] === String(opponent.stats[key]), '对手属性必须与同局对手生成一致：' + key);
      });
      check(ready.panels.opponent.name === opponent.name, '对手名称必须与同局对手生成一致');
      check(ready.panels.player.staminaText === player.stats.stamina + ' / ' + player.stats.stamina, '己方初始体力显示错误');
      check(ready.panels.opponent.staminaText === opponent.stats.stamina + ' / ' + opponent.stats.stamina, '对手初始体力显示错误');

      var expected = await evaluate([
        '(() => {',
        '  var streams = CricketCore.createGameSeeds(' + seedValue + ');',
        '  var candidates = CricketCore.generateCandidates(streams.candidates, 3);',
        '  var opponent = CricketCore.generateOpponent(streams.opponent);',
        '  var result = CricketCore.simulateBattle(candidates[' + candidateIndex + '], opponent, streams.battle);',
        '  return { result: result, opponent: opponent };',
        '})()'
      ].join('\n'));

      check(expected.opponent.name === opponent.name && JSON.stringify(expected.opponent.stats) === JSON.stringify(opponent.stats),
        '页面所选与核心预期对手不一致');

      await evaluate([
        '(() => {',
        '  var finalCount = ' + expected.result.logs.length + ';',
        '  var logEl = document.getElementById("battle-log");',
        '  var resultEl = document.getElementById("result");',
        '  window.__timing = {',
        '    finalCount: finalCount, clickAt: null, firstLogAt: null, koAt: null, resultAt: null, observer: null',
        '  };',
        '  var obs = new MutationObserver(function () {',
        '    var t = window.__timing;',
        '    var now = performance.now();',
        '    var count = logEl.children.length;',
        '    if (t.firstLogAt === null && count >= 1) t.firstLogAt = now;',
        '    if (t.koAt === null && count >= t.finalCount) t.koAt = now;',
        '    if (t.resultAt === null && !resultEl.hidden) t.resultAt = now;',
        '  });',
        '  obs.observe(logEl, { childList: true });',
        '  obs.observe(resultEl, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true });',
        '  window.__timing.observer = obs;',
        '  window.__timing.clickAt = performance.now();',
        '  document.getElementById("start-battle").click();',
        '  return {',
        '    logCount: logEl.children.length,',
        '    firstLogText: logEl.children.length ? logEl.children[0].textContent : null,',
        '    resultHidden: resultEl.hidden,',
        '    replayHidden: document.getElementById("replay").hidden,',
        '    startDisabled: document.getElementById("start-battle").disabled,',
        '    startHidden: document.getElementById("start-battle").hidden',
        '  };',
        '})()'
      ].join('\n')).then(function (immediate) {
        check(immediate.logCount === 1, '点击开战后首条日志必须在同一事件处理中立即出现');
        check(immediate.firstLogText === expectedLogText(expected.result.logs[0]), '首条日志文本与核心结果不一致');
        check(immediate.resultHidden, '点击开战后结果必须先隐藏');
        check(immediate.replayHidden, 'BATTLE 期间不得提供再来一局');
        check(immediate.startDisabled, 'BATTLE 期间开战必须禁用');
      });

      await waitFor('!document.getElementById("result").hidden', 12000, '战斗展示完成（结果可见）');
      await sleep(250);

      var finalState = await readState();
      var timing = await evaluate([
        '(() => {',
        '  var t = window.__timing;',
        '  var out = { finalCount: t.finalCount, clickAt: t.clickAt, firstLogAt: t.firstLogAt, koAt: t.koAt, resultAt: t.resultAt };',
        '  if (t.observer) t.observer.disconnect();',
        '  return out;',
        '})()'
      ].join('\n'));

      check(timing.firstLogAt !== null && timing.koAt !== null && timing.resultAt !== null, '计时观测点未全部触发');
      var clickToResult = timing.resultAt - timing.clickAt;
      var koToResult = timing.resultAt - timing.koAt;
      check(clickToResult <= 30000, '开战到结果超过 30 秒：' + clickToResult.toFixed(1) + 'ms');
      check(koToResult <= 1000, '最后一条伤害日志到结果显示超过 1 秒：' + koToResult.toFixed(1) + 'ms');

      check(finalState.logs.length === expected.result.logs.length, '日志条数必须等于核心结果的攻击次数');
      assert.deepStrictEqual(finalState.logs, expected.result.logs.map(expectedLogText),
        '界面日志必须与核心结果逐条一致（含回合、出手方、伤害、剩余体力与角色）');
      check(finalState.resultText === expectedResultText(expected.result, player, opponent),
        '胜者与总回合数必须与核心结果一致');
      check(!finalState.resultHidden, 'RESULT 状态结果必须可见');
      check(!finalState.replayHidden, 'RESULT 状态再来一局必须可见');
      check(finalState.startDisabled && finalState.startHidden, 'RESULT 状态开战必须不可用');
      check(finalState.seedValue === seedValue, '战斗中与结束后不得换种子');
      check(finalState.marker, '对战中不得整页重载');

      var remaining = { player: player.stats.stamina, opponent: opponent.stats.stamina };
      expected.result.logs.forEach(function (log) {
        var defenderSide = log.attackerSide === 'player' ? 'opponent' : 'player';
        remaining[defenderSide] = log.defenderRemainingStamina;
      });
      var panelChecks = [
        { side: 'player', total: player.stats.stamina },
        { side: 'opponent', total: opponent.stats.stamina }
      ];
      panelChecks.forEach(function (item) {
        var panel = finalState.panels[item.side];
        var left = remaining[item.side];
        check(panel.staminaText === left + ' / ' + item.total,
          item.side + ' 最终体力显示与日志不一致：' + panel.staminaText);
        var expectedPercent = (left / item.total) * 100;
        var actualPercent = parseFloat(panel.fillWidth);
        check(Math.abs(actualPercent - expectedPercent) < 0.001,
          item.side + ' 体力条宽度与日志不一致：' + panel.fillWidth + ' vs ' + expectedPercent);
      });
      var loserSide = expected.result.winnerSide === 'player' ? 'opponent' : 'player';
      check(remaining[loserSide] === 0, '败者最终体力必须为 0');
      check(remaining[expected.result.winnerSide] > 0, '胜者最终体力必须大于 0');
      check(expected.result.totalRounds === expected.result.logs[expected.result.logs.length - 1].round,
        '核心总回合数必须等于最后一条日志的回合序号');

      gameResults.push({
        game: gameIndex + 1,
        seed: '0x' + seedValue.toString(16).padStart(8, '0'),
        candidate: candidateIndex + 1,
        winner: expected.result.winnerSide,
        rounds: expected.result.totalRounds,
        logs: expected.result.logs.length,
        clickToResultMs: clickToResult,
        koToResultMs: koToResult,
        firstLogAfterClickMs: timing.firstLogAt - timing.clickAt
      });
    }

    // 第 5 局结束后再点一次「再来一局」，确认仍能回到 SELECT 且状态清空。
    var lastSeedText = '0x' + seeds[seeds.length - 1].toString(16).padStart(8, '0');
    await evaluate('document.getElementById("replay").click(); true;');
    await waitFor(
      'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && document.getElementById("current-seed").textContent.trim() !== "' +
        lastSeedText + '"',
      5000,
      '第五局后的再来一局'
    );
    var afterLoop = await readState();
    assertSelectState(afterLoop, seeds);
    check(afterLoop.marker, '多次再来一局后内存标记必须仍在');
    seeds.push(afterLoop.seedValue);

    var listenersAfter = await allListenerCounts();
    console.log('LISTENERS after  ' + JSON.stringify(listenersAfter));
    assert.deepStrictEqual(listenersAfter, listenersBefore, '事件监听器数量不得随局数增加');

    var storageAfter = await storageSnapshot();
    console.log('STORAGE after  ' + JSON.stringify(storageAfter));
    assert.deepStrictEqual(storageAfter, storageBefore, '不得产生任何持久化写入');
    check(storageAfter.cookie === '', '不得写入 Cookie');
    check(storageAfter.url === PAGE_URL, '页面地址不得改变（不得整页重载）');

    check(afterLoop.url === PAGE_URL, '页面地址不得改变');
    check(afterLoop.errors && afterLoop.errors.length === 0,
      '页面不得有未捕获错误：' + JSON.stringify(afterLoop.errors));

    // 架构 §5.3：刷新页面后重新取种子并回到 SELECT，上一局状态不保留。
    var reloaded = cdp.waitEvent('Page.loadEventFired', 15000);
    await cdp.send('Page.reload', { ignoreCache: true });
    await reloaded;
    await waitFor(
      'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && /^0x[0-9a-f]{8}$/.test(document.getElementById("current-seed").textContent.trim())',
      10000,
      '刷新后回到 SELECT'
    );
    var afterReload = await readState();
    assertSelectState(afterReload, []);
    check(afterReload.url === PAGE_URL, '刷新后地址不得改变');
    check(afterReload.errors && afterReload.errors.length === 0,
      '刷新后不得有未捕获错误：' + JSON.stringify(afterReload.errors));
    var storageAfterReload = await storageSnapshot();
    console.log('STORAGE after reload ' + JSON.stringify(storageAfterReload));
    assert.deepStrictEqual(storageAfterReload, storageBefore, '刷新后不得出现持久化数据');
    console.log('RELOAD_STATE ' + JSON.stringify({
      seed: afterReload.seedText,
      candidates: afterReload.candidates.length,
      logs: afterReload.logs.length,
      resultHidden: afterReload.resultHidden,
      startHidden: afterReload.startHidden,
      startDisabled: afterReload.startDisabled,
      replayHidden: afterReload.replayHidden
    }));

    var externalRequests = events.requests.filter(function (url) {
      return /^https?:/i.test(url);
    });
    check(externalRequests.length === 0, '不得发起外网请求：' + JSON.stringify(externalRequests));
    check(events.exceptions.length === 0, 'CDP 不得捕获到异常：' + JSON.stringify(events.exceptions));
    check(events.logErrors.length === 0, '浏览器控制台不得有错误：' + JSON.stringify(events.logErrors));

    var resourceUrls = await evaluate(
      'performance.getEntriesByType("resource").map(function (entry) { return entry.name; })'
    );
    check(resourceUrls.every(function (url) { return !/^https?:/i.test(url); }),
      '资源列表不得出现外网 URL：' + JSON.stringify(resourceUrls));

    console.log('REQUESTS ' + JSON.stringify(events.requests));
    console.log('RESOURCES ' + JSON.stringify(resourceUrls));
    console.log('GAMES ' + JSON.stringify(gameResults));
    console.log('SEEDS ' + JSON.stringify(seeds));
    console.log('OFFLINE_EMULATION ' + JSON.stringify({ offline: true, externalRequests: externalRequests.length }));
    console.log('UI E2E PASSED (' + checks + ' checks)');
  } finally {
    if (cdp) {
      cdp.close();
    }
    await sleep(300);
    if (browser && browser.pid) {
      killTree(browser.pid);
    }
    await sleep(300);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
      /* 清理失败不影响退出码，但保留提示 */
      console.error('CLEANUP warning: ' + error.message);
    }
  }
}

main().catch(function (error) {
  console.error('UI E2E FAILED');
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
