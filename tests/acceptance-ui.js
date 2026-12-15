'use strict';

/*
 * 测试角色独立验收：真实 file:// 页面 + 无头 Chrome/Edge（R1 / R2 / R3 / R4 / R6.1）。
 * 预期来自 docs/PRD.md v1.1 与 docs/ARCHITECTURE.md v1.1，不读取 dev-tests。
 * 运行：设置 E2E_BROWSER 可指定浏览器；不设置时按标准路径查找 Chrome/Edge。
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const PAGE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
const STAT_KEYS = ['tooth', 'shell', 'speed', 'stamina'];
const STAT_LABELS = { tooth: '牙口', shell: '甲壳', speed: '身法', stamina: '体力' };
const PREFIXES = ['青', '紫', '玄', '墨', '金', '玉', '赤', '白'];
const SUFFIXES = ['大牙', '铁头', '将军', '霸王', '闪电', '旋风', '战神', '刀客'];
const UINT32_RANGE = 4294967296;

const summary = [];
let checks = 0;

function check(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}

function pass(id, description) {
  summary.push({ id: id, description: description });
  console.log('PASS  ' + id + '  ' + description);
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function findBrowser() {
  const candidates = [
    process.env.E2E_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft\\Edge\\Application\\msedge.exe')
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('未找到 Chrome 或 Edge，无法运行界面验收');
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

/* ---------- CDP ---------- */

function CDP(wsUrl) {
  this.wsUrl = wsUrl;
  this.nextId = 1;
  this.pending = new Map();
  this.handlers = new Map();
  this.ws = null;
  this.closed = false;
}

CDP.prototype.connect = function () {
  const self = this;
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket(self.wsUrl);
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
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      if (message.id) {
        const pending = self.pending.get(message.id);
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
      const handlers = self.handlers.get(message.method);
      if (handlers) {
        Array.from(handlers).forEach(function (handler) {
          handler(message.params);
        });
      }
    });
  });
};

CDP.prototype.send = function (method, params) {
  const self = this;
  return new Promise(function (resolve, reject) {
    if (self.closed) {
      reject(new Error('CDP 连接已关闭，无法发送 ' + method));
      return;
    }
    const id = self.nextId;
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
  const self = this;
  return new Promise(function (resolve, reject) {
    if (!self.handlers.has(method)) {
      self.handlers.set(method, new Set());
    }
    const handlers = self.handlers.get(method);
    const timer = setTimeout(function () {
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

/* ---------- 独立参考实现 ---------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

function drawInt(next, min, max) {
  const range = max - min + 1;
  const limit = Math.floor(UINT32_RANGE / range) * range;
  let value;
  do {
    value = next();
  } while (value >= limit);
  return min + (value % range);
}

function refSeeds(gameSeed) {
  const next = mulberry32(gameSeed);
  return { candidates: next(), opponent: next(), battle: next() };
}

function refCricket(next, id) {
  const stats = {
    tooth: drawInt(next, 8, 15),
    shell: drawInt(next, 2, 6),
    speed: drawInt(next, 5, 10),
    stamina: drawInt(next, 40, 60)
  };
  const prefix = PREFIXES[drawInt(next, 0, PREFIXES.length - 1)];
  const suffix = SUFFIXES[drawInt(next, 0, SUFFIXES.length - 1)];
  return { id: id, name: prefix + suffix, stats: stats };
}

function refCandidates(candidatesSeed, count) {
  const next = mulberry32(candidatesSeed);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push(refCricket(next, 'candidate-' + i));
  }
  return out;
}

function refOpponent(opponentSeed) {
  return refCricket(mulberry32(opponentSeed), 'opponent');
}

function refBattle(player, opponent, battleSeed) {
  const next = mulberry32(battleSeed);
  const hp = { player: player.stats.stamina, opponent: opponent.stats.stamina };
  const logs = [];
  let round = 1;
  let winner = null;

  function attack(attackerSide) {
    const defenderSide = attackerSide === 'player' ? 'opponent' : 'player';
    const attacker = attackerSide === 'player' ? player : opponent;
    const defender = attackerSide === 'player' ? opponent : player;
    const rand = next() / UINT32_RANGE;
    const raw = (attacker.stats.tooth - defender.stats.shell * 0.5) * (0.9 + 0.2 * rand);
    const damage = Math.max(1, Math.floor(raw + 0.5));
    hp[defenderSide] = Math.max(0, hp[defenderSide] - damage);
    logs.push({
      round: round,
      attackerSide: attackerSide,
      attackerName: attacker.name,
      damage: damage,
      defenderRemainingStamina: hp[defenderSide]
    });
    return hp[defenderSide] === 0;
  }

  while (winner === null) {
    let first;
    if (player.stats.speed > opponent.stats.speed) {
      first = 'player';
    } else if (opponent.stats.speed > player.stats.speed) {
      first = 'opponent';
    } else {
      first = next() / UINT32_RANGE < 0.5 ? 'player' : 'opponent';
    }
    if (attack(first)) {
      winner = first;
      break;
    }
    const second = first === 'player' ? 'opponent' : 'player';
    if (attack(second)) {
      winner = second;
      break;
    }
    round += 1;
  }

  return { winnerSide: winner, totalRounds: logs[logs.length - 1].round, logs: logs };
}

/* ---------- 页面读取与解析 ---------- */

const READ_STATE = [
  '(() => {',
  '  function isVisible(el) {',
  '    if (!el) return false;',
  '    var rect = el.getBoundingClientRect();',
  '    var style = window.getComputedStyle(el);',
  '    return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";',
  '  }',
  '  function panel(side) {',
  '    var root = document.getElementById(side + "-panel");',
  '    var stats = {};',
  '    var statsVisible = true;',
  '    root.querySelectorAll("[data-stat]").forEach(function (el) {',
  '      stats[el.getAttribute("data-stat")] = el.textContent.trim();',
  '      statsVisible = statsVisible && isVisible(el);',
  '    });',
  '    var nameEl = root.querySelector(".fighter-name");',
  '    return {',
  '      name: nameEl.textContent.trim(),',
  '      nameVisible: isVisible(nameEl),',
  '      stats: stats,',
  '      statsVisible: statsVisible,',
  '      visible: isVisible(root),',
  '      staminaText: root.querySelector(".stamina-text").textContent.trim(),',
  '      fillWidth: root.querySelector(".stamina-fill").style.width',
  '    };',
  '  }',
  '  var seedText = document.getElementById("current-seed").textContent.trim();',
  '  var seedMatch = /^0x[0-9a-f]{8}$/.test(seedText);',
  '  var storage = { url: location.href, cookie: document.cookie };',
  '  try { storage.localStorage = localStorage.length; } catch (e) { storage.localStorage = "unavailable:" + e.name; }',
  '  try { storage.sessionStorage = sessionStorage.length; } catch (e) { storage.sessionStorage = "unavailable:" + e.name; }',
  '  return {',
  '    seedText: seedText,',
  '    seedValidFormat: seedMatch,',
  '    seedValue: seedMatch ? parseInt(seedText.slice(2), 16) : null,',
  '    candidates: Array.prototype.slice.call(document.querySelectorAll("#candidate-list .candidate-card")).map(function (b) {',
  '      var nameEl = b.querySelector(".candidate-name");',
  '      var statsEl = b.querySelector(".candidate-stats");',
  '      return {',
  '        name: nameEl.textContent.trim(),',
  '        statsText: statsEl.textContent.trim(),',
  '        visible: isVisible(b) && isVisible(nameEl) && isVisible(statsEl)',
  '      };',
  '    }),',
  '    startHidden: document.getElementById("start-battle").hidden,',
  '    startDisabled: document.getElementById("start-battle").disabled,',
  '    startVisible: isVisible(document.getElementById("start-battle")),',
  '    replayHidden: document.getElementById("replay").hidden,',
  '    replayVisible: isVisible(document.getElementById("replay")),',
  '    resultHidden: document.getElementById("result").hidden,',
  '    resultVisible: isVisible(document.getElementById("result")),',
  '    resultText: document.getElementById("result-text").textContent.trim(),',
  '    logs: Array.prototype.slice.call(document.querySelectorAll("#battle-log li")).map(function (li) { return { text: li.textContent.trim(), visible: isVisible(li) }; }),',
  '    panels: { player: panel("player"), opponent: panel("opponent") },',
  '    marker: window.__acceptMarker === undefined ? null : window.__acceptMarker,',
  '    url: location.href,',
  '    errors: window.__acceptErrors ? window.__acceptErrors.slice() : null,',
  '    rngCalls: typeof window.__rngCalls === "number" ? window.__rngCalls : null,',
  '    rngNote: window.__rngNote || null,',
  '    storageWrites: window.__storageWrites ? window.__storageWrites.slice() : null,',
  '    storage: storage',
  '  };',
  '})()'
].join('\n');

function parseStatsText(text) {
  const match = /牙口\s*(\d+)[^\d]+甲壳\s*(\d+)[^\d]+身法\s*(\d+)[^\d]+体力\s*(\d+)/.exec(text);
  if (!match) {
    return null;
  }
  return {
    tooth: Number(match[1]),
    shell: Number(match[2]),
    speed: Number(match[3]),
    stamina: Number(match[4])
  };
}

function parseUILog(text) {
  const round = /第\s*(\d+)\s*回合/.exec(text);
  const attacker = /(己方|对手)\s*「([^」]+)」\s*出手/.exec(text);
  const damage = /造成\s*(\d+)\s*点伤害/.exec(text);
  const remaining = /(己方|对手)\s*剩余体力\s*(\d+)/.exec(text);
  if (!round || !attacker || !damage || !remaining) {
    return null;
  }
  return {
    round: Number(round[1]),
    attackerSide: attacker[1] === '己方' ? 'player' : 'opponent',
    attackerName: attacker[2],
    damage: Number(damage[1]),
    defenderSide: remaining[1] === '己方' ? 'player' : 'opponent',
    defenderRemainingStamina: Number(remaining[2])
  };
}

function parseResultText(text) {
  const winner = /胜者\s*[：:]\s*(己方|对手)\s*「([^」]+)」/.exec(text);
  const rounds = /总回合数\s*[：:]\s*(\d+)/.exec(text);
  if (!winner || !rounds) {
    return null;
  }
  return {
    winnerSide: winner[1] === '己方' ? 'player' : 'opponent',
    winnerName: winner[2],
    totalRounds: Number(rounds[1])
  };
}

function isClearedStat(text) {
  return text === '' || text === '—' || text === '-' || text === '未选择';
}

function assertSelectState(state, label) {
  check(state.seedValidFormat, label + '：种子必须是 0x + 8 位十六进制，实际 ' + state.seedText);
  check(state.candidates.length === 3, label + '：候选必须恰为 3 只，实际 ' + state.candidates.length);
  check(state.candidates.every(function (candidate) { return candidate.visible; }),
    label + '：3 只候选的名称与四项属性必须实际可见');
  check(state.startHidden || state.startDisabled, label + '：未选择前开战必须不可用');
  check(state.replayHidden, label + '：SELECT 状态不得显示再来一局');
  check(state.resultHidden, label + '：SELECT 状态不得显示结果');
  check(state.logs.length === 0, label + '：SELECT 状态日志必须为空');
  ['player', 'opponent'].forEach(function (side) {
    const panel = state.panels[side];
    check(isClearedStat(panel.name), label + '：' + side + ' 面板名称必须清空，实际 ' + panel.name);
    STAT_KEYS.forEach(function (key) {
      check(isClearedStat(panel.stats[key]), label + '：' + side + ' 属性必须清空：' + key + '=' + panel.stats[key]);
    });
    check(isClearedStat(panel.staminaText), label + '：' + side + ' 体力文本必须清空，实际 ' + panel.staminaText);
    check(parseFloat(panel.fillWidth || '0') === 0, label + '：' + side + ' 体力条必须归零，实际 ' + panel.fillWidth);
  });
}

function assertCandidatesDom(state, expected, label) {
  check(state.candidates.length === 3, label + '：候选必须恰为 3 只');
  expected.forEach(function (cricket, index) {
    const dom = state.candidates[index];
    check(dom.name === cricket.name, label + '：候选 ' + (index + 1) + ' 名称应为 ' + cricket.name + '，实际 ' + dom.name);
    assert.deepStrictEqual(parseStatsText(dom.statsText), cricket.stats,
      label + '：候选 ' + (index + 1) + ' 四项属性与同种子参考不一致（' + dom.statsText + '）');
  });
}

function assertReadyState(state, player, opponent, label) {
  check(!state.startHidden && !state.startDisabled && state.startVisible,
    label + '：开战按钮必须可见且可点击');
  check(state.panels.player.visible && state.panels.opponent.visible,
    label + '：己方与对手面板必须可见');
  check(state.panels.player.nameVisible && state.panels.player.statsVisible,
    label + '：己方名称与四项属性必须可见');
  check(state.panels.opponent.nameVisible && state.panels.opponent.statsVisible,
    label + '：对手名称与四项属性必须可见');
  check(state.replayHidden, label + '：READY 状态不得显示再来一局');
  check(state.resultHidden, label + '：READY 状态不得显示结果');
  check(state.logs.length === 0, label + '：READY 状态日志必须为空');
  check(state.panels.player.name === player.name, label + '：己方名称必须等于所选候选');
  check(state.panels.opponent.name === opponent.name, label + '：对手名称必须等于同种子参考生成结果');
  STAT_KEYS.forEach(function (key) {
    check(state.panels.player.stats[key] === String(player.stats[key]),
      label + '：己方属性必须与所选候选一致：' + key);
    check(state.panels.opponent.stats[key] === String(opponent.stats[key]),
      label + '：对手属性必须与同种子参考一致：' + key);
  });
  check(state.panels.player.staminaText === player.stats.stamina + ' / ' + player.stats.stamina,
    label + '：己方初始体力显示错误');
  check(state.panels.opponent.staminaText === opponent.stats.stamina + ' / ' + opponent.stats.stamina,
    label + '：对手初始体力显示错误');
}

function assertLogsMatch(finalLogs, expectedLogs, player, opponent) {
  check(finalLogs.length === expectedLogs.length,
    '界面日志条数必须等于独立参考的攻击次数：' + finalLogs.length + ' vs ' + expectedLogs.length);
  for (let i = 0; i < expectedLogs.length; i += 1) {
    const expected = expectedLogs[i];
    const logItem = finalLogs[i];
    check(logItem.visible, '第 ' + (i + 1) + ' 条日志必须实际可见');
    const parsed = parseUILog(logItem.text);
    check(parsed !== null, '界面日志缺少可解析的必含字段：' + logItem.text);
    check(parsed.round === expected.round, '第 ' + (i + 1) + ' 条日志回合序号不一致');
    check(parsed.attackerSide === expected.attackerSide, '第 ' + (i + 1) + ' 条日志出手方角色不一致');
    check(parsed.attackerName === expected.attackerName, '第 ' + (i + 1) + ' 条日志出手方名称不一致');
    check(parsed.damage === expected.damage, '第 ' + (i + 1) + ' 条日志伤害不一致');
    check(parsed.defenderSide === (expected.attackerSide === 'player' ? 'opponent' : 'player'),
      '第 ' + (i + 1) + ' 条日志受击方角色不一致');
    check(parsed.defenderRemainingStamina === expected.defenderRemainingStamina,
      '第 ' + (i + 1) + ' 条日志受击方剩余体力不一致');
    const expectedName = expected.attackerSide === 'player' ? player.name : opponent.name;
    check(parsed.attackerName === expectedName,
      '第 ' + (i + 1) + ' 条日志出手方名称必须与角色对应实体一致');
  }
}

function assertResultText(text, expectedResult, player, opponent) {
  const parsed = parseResultText(text);
  check(parsed !== null, '结果区必须包含胜者与总回合数：' + text);
  const expectedName = expectedResult.winnerSide === 'player' ? player.name : opponent.name;
  check(parsed.winnerSide === expectedResult.winnerSide, '结果胜者角色与独立参考不一致');
  check(parsed.winnerName === expectedName, '结果胜者名称与独立参考不一致');
  check(parsed.totalRounds === expectedResult.totalRounds, '结果总回合数与独立参考不一致');
  check(expectedResult.totalRounds === expectedResult.logs[expectedResult.logs.length - 1].round,
    '独立参考总回合数必须等于最后一条日志回合序号');
}

/* ---------- 主流程 ---------- */

async function main() {
  const browserPath = findBrowser();
  const profileDir = fs.mkdtempSync(path.join(ROOT, 'tests', '.tmp-ui-'));
  let browser = null;
  let cdp = null;

  try {
    console.log('BROWSER ' + browserPath);
    console.log('PAGE_URL ' + PAGE_URL);
    console.log('OFFLINE_EMULATION on');

    const args = [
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
      '--disable-crash-reporter',
      '--disable-breakpad',
      '--metrics-recording-only',
      '--mute-audio',
      'about:blank'
    ];
    browser = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true });

    const portFile = path.join(profileDir, 'DevToolsActivePort');
    const deadline = Date.now() + 15000;
    let port = null;
    while (Date.now() < deadline) {
      if (fs.existsSync(portFile)) {
        const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        if (lines[0]) {
          port = lines[0];
          break;
        }
      }
      await sleep(100);
    }
    if (!port) {
      throw new Error('浏览器未在 15 秒内写出 DevToolsActivePort');
    }

    const targetResponse = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' });
    check(targetResponse.ok, '创建浏览器页面目标失败：HTTP ' + targetResponse.status);
    const target = await targetResponse.json();

    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.connect();

    const events = { exceptions: [], logErrors: [], requests: [] };
    cdp.on('Runtime.exceptionThrown', function (params) {
      const details = params.exceptionDetails;
      events.exceptions.push(details.text + ' ' +
        (details.exception && details.exception.description ? details.exception.description : ''));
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
        'window.__acceptErrors = [];',
        'window.addEventListener("error", function (e) {',
        '  window.__acceptErrors.push("error: " + (e.message || e.type) + " @ " + (e.filename || "") + ":" + (e.lineno || 0));',
        '});',
        'window.addEventListener("unhandledrejection", function (e) {',
        '  window.__acceptErrors.push("unhandledrejection: " + (e.reason && e.reason.message ? e.reason.message : String(e.reason)));',
        '});',
        'window.__rngCalls = 0;',
        'try {',
        '  var originalGetRandomValues = Crypto.prototype.getRandomValues;',
        '  Crypto.prototype.getRandomValues = function (array) {',
        '    window.__rngCalls += 1;',
        '    return originalGetRandomValues.call(this, array);',
        '  };',
        '} catch (error) { window.__rngNote = String(error); }',
        'window.__storageWrites = [];',
        'try {',
        '  var originalSetItem = Storage.prototype.setItem;',
        '  Storage.prototype.setItem = function (key, value) {',
        '    window.__storageWrites.push("setItem:" + String(key));',
        '    return originalSetItem.call(this, key, value);',
        '  };',
        '  var originalRemoveItem = Storage.prototype.removeItem;',
        '  Storage.prototype.removeItem = function (key) {',
        '    window.__storageWrites.push("removeItem:" + String(key));',
        '    return originalRemoveItem.call(this, key);',
        '  };',
        '  var originalClear = Storage.prototype.clear;',
        '  Storage.prototype.clear = function () {',
        '    window.__storageWrites.push("clear");',
        '    return originalClear.call(this);',
        '  };',
        '} catch (error) { window.__acceptErrors.push("storage instrumentation: " + String(error)); }'
      ].join('\n')
    });

    async function evaluate(expression) {
      const response = await cdp.send('Runtime.evaluate', {
        expression: expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true
      });
      if (response.exceptionDetails) {
        const details = response.exceptionDetails;
        const message = details.text + ' ' +
          (details.exception && details.exception.description ? details.exception.description : '');
        throw new Error('页面表达式执行失败：' + message + '\n--- expression ---\n' + expression.slice(0, 700));
      }
      return response.result.value;
    }

    async function waitFor(expression, timeoutMs, label) {
      const until = Date.now() + (timeoutMs || 10000);
      let lastError = null;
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
      throw new Error('等待条件超时：' + (label || expression) +
        (lastError ? '；最后错误：' + lastError.message : ''));
    }

    async function readState() {
      return evaluate(READ_STATE);
    }

    async function listenerCount(selector) {
      const response = await cdp.send('Runtime.evaluate', {
        expression: 'document.querySelector(' + JSON.stringify(selector) + ')'
      });
      if (!response.result.objectId) {
        throw new Error('取不到元素对象：' + selector);
      }
      const listeners = await cdp.send('DOMDebugger.getEventListeners', {
        objectId: response.result.objectId
      });
      await cdp.send('Runtime.releaseObject', { objectId: response.result.objectId });
      return listeners.listeners.length;
    }

    async function allListenerCounts() {
      const out = {};
      for (const selector of ['#candidate-list', '#start-battle', '#replay']) {
        out[selector] = await listenerCount(selector);
      }
      return out;
    }

    async function navigate(url) {
      const loaded = cdp.waitEvent('Page.loadEventFired', 15000);
      await cdp.send('Page.navigate', { url: url });
      await loaded;
    }

    async function reload() {
      const loaded = cdp.waitEvent('Page.loadEventFired', 15000);
      await cdp.send('Page.reload', { ignoreCache: true });
      await loaded;
    }

    await navigate(PAGE_URL);
    await waitFor(
      'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && ' +
      '/^0x[0-9a-f]{8}$/.test(document.getElementById("current-seed").textContent.trim())',
      10000,
      '页面初始化完成（3 只候选与 8 位十六进制种子）'
    );

    const initial = await readState();
    check(initial.url === PAGE_URL, '初始页面地址必须等于 README 启动的本地文件地址');
    check(initial.errors !== null && initial.errors.length === 0,
      '页面加载不得有未捕获错误：' + JSON.stringify(initial.errors));
    check(initial.rngNote === null, '随机源观测脚本注入失败：' + initial.rngNote);
    check(initial.rngCalls !== null && initial.rngCalls >= 1, '每局必须从页面随机源取种子');
    check(Array.isArray(initial.storageWrites) && initial.storageWrites.length === 0,
      '页面加载不得写入存储');
    const storageBefore = initial.storage;
    check(storageBefore.cookie === '', '初始 Cookie 必须为空');
    check(storageBefore.localStorage === 0, '初始 localStorage 必须为空');
    check(storageBefore.sessionStorage === 0, '初始 sessionStorage 必须为空');

    assertSelectState(initial, '初始 SELECT');
    const seeds = [initial.seedValue];
    const gameResults = [];
    const listenerBefore = await allListenerCounts();
    console.log('LISTENERS before ' + JSON.stringify(listenerBefore));
    console.log('STORAGE before ' + JSON.stringify(storageBefore));

    await evaluate('window.__acceptMarker = "no-reload-" + Date.now(); true;');

    const candidatesByGame = [];
    let lastRngCalls = initial.rngCalls;

    for (let gameIndex = 0; gameIndex < 5; gameIndex += 1) {
      let state;
      if (gameIndex === 0) {
        state = initial;
      } else {
        const previousSeed = seeds[seeds.length - 1];
        await evaluate('document.getElementById("replay").click(); true;');
        await waitFor(
          'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && ' +
          'document.getElementById("current-seed").textContent.trim() !== "0x' +
            previousSeed.toString(16).padStart(8, '0') + '"',
          5000,
          '再来一局进入 SELECT（新种子与 3 只候选）'
        );
        state = await readState();
        check(state.marker, '再来一局不得整页重载（内存标记丢失）');
        check(state.rngCalls > lastRngCalls, '再来一局必须重新从页面随机源取种子');
        lastRngCalls = state.rngCalls;
        assertSelectState(state, '第 ' + (gameIndex + 1) + ' 局 SELECT');
        check(state.seedValue !== previousSeed, '相邻两局种子不得相同');
        seeds.push(state.seedValue);
        check(state.storageWrites.length === 0, '再来一局不得写入存储');
      }

      const seedValue = state.seedValue;
      const streams = refSeeds(seedValue);
      const expectedCandidates = refCandidates(streams.candidates, 3);
      const expectedOpponent = refOpponent(streams.opponent);
      assertCandidatesDom(state, expectedCandidates, '第 ' + (gameIndex + 1) + ' 局');

      const candidateIndex = gameIndex % 3;
      const player = expectedCandidates[candidateIndex];
      candidatesByGame.push({ game: gameIndex + 1, seed: state.seedText, candidateIndex: candidateIndex });

      await evaluate(
        'document.querySelectorAll("#candidate-list .candidate-card")[' + candidateIndex + '].click(); true;'
      );
      const ready = await readState();
      check(ready.seedValue === seedValue, '选择候选不得改变当前局种子');
      assertReadyState(ready, player, expectedOpponent, '第 ' + (gameIndex + 1) + ' 局 READY');

      const result = refBattle(player, expectedOpponent, streams.battle);
      const clickScript = [
        '(() => {',
        '  var finalCount = ' + result.logs.length + ';',
        '  var logEl = document.getElementById("battle-log");',
        '  var resultEl = document.getElementById("result");',
        '  var playerText = document.querySelector("#player-panel .stamina-text");',
        '  var opponentText = document.querySelector("#opponent-panel .stamina-text");',
        '  var trace = {',
        '    finalCount: finalCount,',
        '    events: [],',
        '    clickAt: performance.now(),',
        '    firstLogAt: null,',
        '    koAt: null,',
        '    resultAt: null,',
        '    finalCountSeen: 0,',
        '    observer: null',
        '  };',
        '  window.__acceptTrace = trace;',
        '  function sideOfTextTarget(target) {',
        '    if (target === playerText) return "player";',
        '    if (target === opponentText) return "opponent";',
        '    return null;',
        '  }',
        '  var observer = new MutationObserver(function (records) {',
        '    var now = performance.now();',
        '    for (var i = 0; i < records.length; i += 1) {',
        '      var rec = records[i];',
        '      if (rec.type === "childList" && rec.target === logEl) {',
        '        for (var j = 0; j < rec.addedNodes.length; j += 1) {',
        '          var node = rec.addedNodes[j];',
        '          if (node.nodeType === 1 && node.parentNode === logEl) {',
        '            trace.events.push({ kind: "log", text: node.textContent });',
        '            if (trace.firstLogAt === null) trace.firstLogAt = now;',
        '          }',
        '        }',
        '      } else if (rec.type === "childList" || rec.type === "characterData") {',
        '        var target = rec.type === "characterData" ? rec.target.parentNode : rec.target;',
        '        var side = sideOfTextTarget(target);',
        '        if (side) {',
        '          var text = "";',
        '          if (rec.addedNodes) {',
        '            for (var k = 0; k < rec.addedNodes.length; k += 1) {',
        '              text += rec.addedNodes[k].textContent || "";',
        '            }',
        '          }',
        '          if (!text) text = target.textContent;',
        '          trace.events.push({ kind: "stamina", side: side, text: text });',
        '        }',
        '      } else if (rec.type === "attributes" && rec.target === resultEl) {',
        '        if (!resultEl.hidden && trace.resultAt === null) trace.resultAt = now;',
        '      }',
        '    }',
        '    var count = logEl.children.length;',
        '    if (trace.koAt === null && count >= finalCount) trace.koAt = now;',
        '    if (trace.resultAt === null && !resultEl.hidden) trace.resultAt = now;',
        '    trace.finalCountSeen = count;',
        '  });',
        '  observer.observe(logEl, { childList: true });',
        '  observer.observe(playerText, { childList: true, characterData: true, subtree: true });',
        '  observer.observe(opponentText, { childList: true, characterData: true, subtree: true });',
        '  observer.observe(resultEl, { attributes: true, attributeFilter: ["hidden"] });',
        '  trace.observer = observer;',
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
      ].join('\n');
      const immediate = await evaluate(clickScript);
      check(immediate.logCount === 1, '点击开战后首条日志必须在同一事件处理中立即出现');
      check(immediate.firstLogText !== null, '点击开战后首条日志不得为空');
      const firstParsed = parseUILog(immediate.firstLogText);
      check(firstParsed !== null, '首条日志必须包含回合、出手方名称、伤害、受击方剩余体力');
      check(firstParsed.round === result.logs[0].round &&
        firstParsed.attackerSide === result.logs[0].attackerSide &&
        firstParsed.attackerName === result.logs[0].attackerName &&
        firstParsed.damage === result.logs[0].damage &&
        firstParsed.defenderRemainingStamina === result.logs[0].defenderRemainingStamina,
      '首条日志内容与独立参考不一致');
      check(immediate.resultHidden, 'BATTLE 期间结果必须隐藏');
      check(immediate.replayHidden, 'BATTLE 期间不得提供再来一局');
      check(immediate.startDisabled || immediate.startHidden, 'BATTLE 期间开战必须不可用');

      await waitFor('!document.getElementById("result").hidden', 12000, '战斗展示完成（结果可见）');
      await sleep(300);

      const trace = await evaluate([
        '(() => {',
        '  var t = window.__acceptTrace;',
        '  var out = {',
        '    finalCount: t.finalCount,',
        '    events: t.events,',
        '    clickAt: t.clickAt,',
        '    firstLogAt: t.firstLogAt,',
        '    koAt: t.koAt,',
        '    resultAt: t.resultAt,',
        '    finalCountSeen: t.finalCountSeen',
        '  };',
        '  if (t.observer) t.observer.disconnect();',
        '  return out;',
        '})()'
      ].join('\n'));

      check(trace.firstLogAt !== null && trace.koAt !== null && trace.resultAt !== null, '计时观测点未全部触发');
      check(trace.finalCountSeen === result.logs.length, '战斗中追加的日志条数必须等于独立参考的攻击次数');
      const clickToResult = trace.resultAt - trace.clickAt;
      const koToResult = trace.resultAt - trace.koAt;
      check(clickToResult <= 30000, '单局开战到结果超过 30 秒：' + clickToResult.toFixed(1) + 'ms');
      check(koToResult <= 1000, '最后一条伤害日志到结果显示超过 1 秒：' + koToResult.toFixed(1) + 'ms');

      const finalState = await readState();
      assertLogsMatch(finalState.logs, result.logs, player, expectedOpponent);
      assertResultText(finalState.resultText, result, player, expectedOpponent);
      check(!finalState.resultHidden && finalState.resultVisible, 'RESULT 状态结果必须可见');
      check(!finalState.replayHidden && finalState.replayVisible, 'RESULT 状态再来一局必须可见');
      check(finalState.logs.every(function (item) { return item.visible; }),
        'RESULT 状态全部攻击日志必须可见');
      check(finalState.panels.player.visible && finalState.panels.opponent.visible,
        'RESULT 状态双方体力面板必须可见');
      check(finalState.startHidden || finalState.startDisabled, 'RESULT 状态开战必须不可用');
      check(finalState.seedValue === seedValue, '战斗中与结束后不得改变当前局种子');
      check(finalState.marker, '对战中不得整页重载');
      check(finalState.logs.length === result.logs.length, '结果出现后不得再追加攻击日志');
      check(finalState.errors !== null && finalState.errors.length === 0,
        '对战中不得有未捕获错误：' + JSON.stringify(finalState.errors));
      check(finalState.storageWrites.length === 0, '对战中不得写入存储');
      check(finalState.rngCalls === lastRngCalls, '同一局内不得再次从页面随机源取局种子');

      // 逐步校验：每次攻击的日志出现后，受击方体力条必须更新到该条日志的剩余体力。
      const hp = {
        player: player.stats.stamina,
        opponent: expectedOpponent.stats.stamina
      };
      const groups = [];
      let currentGroup = null;
      trace.events.forEach(function (event) {
        if (event.kind === 'log') {
          currentGroup = { logText: event.text, stamina: [] };
          groups.push(currentGroup);
        } else if (event.kind === 'stamina' && currentGroup) {
          currentGroup.stamina.push(event);
        }
      });
      check(groups.length === result.logs.length,
        '每次攻击必须恰好对应一次日志追加，实际分组 ' + groups.length);
      for (let i = 0; i < result.logs.length; i += 1) {
        const expectedLog = result.logs[i];
        const group = groups[i];
        const parsedLog = parseUILog(group.logText);
        check(parsedLog !== null, '第 ' + (i + 1) + ' 次攻击的日志缺少必含字段');
        check(parsedLog.round === expectedLog.round &&
          parsedLog.attackerSide === expectedLog.attackerSide &&
          parsedLog.attackerName === expectedLog.attackerName &&
          parsedLog.damage === expectedLog.damage &&
          parsedLog.defenderRemainingStamina === expectedLog.defenderRemainingStamina,
        '第 ' + (i + 1) + ' 次攻击的日志与独立参考不一致');
        const defenderSide = expectedLog.attackerSide === 'player' ? 'opponent' : 'player';
        hp[defenderSide] = expectedLog.defenderRemainingStamina;
        const expectedText = {
          player: hp.player + ' / ' + player.stats.stamina,
          opponent: hp.opponent + ' / ' + expectedOpponent.stats.stamina
        };
        const defenderEvents = group.stamina.filter(function (event) { return event.side === defenderSide; });
        check(defenderEvents.length >= 1,
          '第 ' + (i + 1) + ' 次攻击后受击方（' + defenderSide + '）体力条未经更新');
        check(defenderEvents[defenderEvents.length - 1].text === expectedText[defenderSide],
          '第 ' + (i + 1) + ' 次攻击后受击方体力显示应为 ' + expectedText[defenderSide] +
          '，实际 ' + defenderEvents[defenderEvents.length - 1].text);
        group.stamina.forEach(function (event) {
          check(event.text === expectedText[event.side],
            '第 ' + (i + 1) + ' 次攻击后 ' + event.side + ' 体力显示应为 ' + expectedText[event.side] +
            '，实际 ' + event.text);
        });
      }

      const remaining = {
        player: player.stats.stamina,
        opponent: expectedOpponent.stats.stamina
      };
      result.logs.forEach(function (log) {
        const defenderSide = log.attackerSide === 'player' ? 'opponent' : 'player';
        remaining[defenderSide] = log.defenderRemainingStamina;
      });
      const panelChecks = [
        { side: 'player', total: player.stats.stamina },
        { side: 'opponent', total: expectedOpponent.stats.stamina }
      ];
      panelChecks.forEach(function (item) {
        const panel = finalState.panels[item.side];
        check(panel.staminaText === remaining[item.side] + ' / ' + item.total,
          item.side + ' 最终体力显示与日志不一致：' + panel.staminaText);
        const expectedPercent = (remaining[item.side] / item.total) * 100;
        const actualPercent = parseFloat(panel.fillWidth);
        check(Math.abs(actualPercent - expectedPercent) < 0.001,
          item.side + ' 最终体力条宽度与日志不一致：' + panel.fillWidth + ' vs ' + expectedPercent);
      });
      const loserSide = result.winnerSide === 'player' ? 'opponent' : 'player';
      check(remaining[loserSide] === 0, '败者最终体力必须为 0');
      check(remaining[result.winnerSide] > 0, '胜者最终体力必须大于 0');

      gameResults.push({
        game: gameIndex + 1,
        seed: '0x' + seedValue.toString(16).padStart(8, '0'),
        selectedCandidate: candidateIndex + 1,
        winner: result.winnerSide,
        rounds: result.totalRounds,
        logs: result.logs.length,
        clickToResultMs: Number(clickToResult.toFixed(1)),
        koToResultMs: Number(koToResult.toFixed(1)),
        firstLogAfterClickMs: Number((trace.firstLogAt - trace.clickAt).toFixed(1)),
        rngCalls: finalState.rngCalls
      });
    }

    // 第 5 局后再点一次「再来一局」，确认 5 局后仍可回到 SELECT，且不重载。
    const lastSeedText = '0x' + seeds[seeds.length - 1].toString(16).padStart(8, '0');
    await evaluate('document.getElementById("replay").click(); true;');
    await waitFor(
      'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && ' +
      'document.getElementById("current-seed").textContent.trim() !== "' + lastSeedText + '"',
      5000,
      '第五局后的再来一局'
    );
    const afterLoop = await readState();
    assertSelectState(afterLoop, '五局后 SELECT');
    check(afterLoop.marker, '多次再来一局后内存标记必须仍在（不得整页重载）');
    check(afterLoop.url === PAGE_URL, '多次再来一局后地址不得改变');
    check(afterLoop.seedValue !== seeds[seeds.length - 1], '第五局后的相邻种子不得相同');
    seeds.push(afterLoop.seedValue);
    check(afterLoop.storageWrites.length === 0, '多局后不得写入存储');
    check(afterLoop.rngCalls > lastRngCalls, '第五局后的再来一局必须重新取种子');

    const listenerAfter = await allListenerCounts();
    console.log('LISTENERS after  ' + JSON.stringify(listenerAfter));
    assert.deepStrictEqual(listenerAfter, listenerBefore, '事件监听器数量不得随局数增加');

    const storageAfter = afterLoop.storage;
    console.log('STORAGE after  ' + JSON.stringify(storageAfter));
    assert.deepStrictEqual(storageAfter, storageBefore, '不得产生任何持久化写入');
    check(storageAfter.cookie === '', '不得写入 Cookie');
    check(storageAfter.localStorage === 0, '不得写入 localStorage');
    check(storageAfter.sessionStorage === 0, '不得写入 sessionStorage');
    check(afterLoop.errors !== null && afterLoop.errors.length === 0,
      '连续 5 局及再来一局不得有未捕获错误：' + JSON.stringify(afterLoop.errors));

    // 刷新后回到初始 SELECT，上一局状态不保留。
    await reload();
    await waitFor(
      'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && ' +
      '/^0x[0-9a-f]{8}$/.test(document.getElementById("current-seed").textContent.trim())',
      10000,
      '刷新后回到 SELECT'
    );
    const afterReload = await readState();
    assertSelectState(afterReload, '刷新后 SELECT');
    check(afterReload.url === PAGE_URL, '刷新后地址不得改变');
    check(afterReload.errors !== null && afterReload.errors.length === 0,
      '刷新后不得有未捕获错误：' + JSON.stringify(afterReload.errors));
    assert.deepStrictEqual(afterReload.storage, storageBefore, '刷新后不得出现持久化数据');
    console.log('RELOAD_STATE ' + JSON.stringify({
      seed: afterReload.seedText,
      candidates: afterReload.candidates.length,
      logs: afterReload.logs.length,
      resultHidden: afterReload.resultHidden,
      startHidden: afterReload.startHidden,
      startDisabled: afterReload.startDisabled,
      replayHidden: afterReload.replayHidden
    }));

    // R2.2 的独立生成：用固定测试种子重新加载，选择不同候选，对手必须完全相同。
    const FIXED_SEED = 0x12345678;
    const fixedScript = [
      '(function () {',
      '  var fixed = ' + FIXED_SEED + ';',
      '  var original = Crypto.prototype.getRandomValues;',
      '  Crypto.prototype.getRandomValues = function (array) {',
      '    if (Object.prototype.toString.call(array) === "[object Uint32Array]") {',
      '      for (var i = 0; i < array.length; i += 1) array[i] = fixed;',
      '      return array;',
      '    }',
      '    return original.call(this, array);',
      '  };',
      '})();'
    ].join('\n');
    const fixedIdentifier = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: fixedScript });
    check(Boolean(fixedIdentifier && fixedIdentifier.identifier), '固定测试种子的注入脚本添加失败');

    const fixedStreams = refSeeds(FIXED_SEED);
    const fixedCandidates = refCandidates(fixedStreams.candidates, 3);
    const fixedOpponent = refOpponent(fixedStreams.opponent);
    const fixedOpponents = [];

    for (let candidateIndex = 0; candidateIndex < 3; candidateIndex += 1) {
      await reload();
      await waitFor(
        'document.querySelectorAll("#candidate-list .candidate-card").length === 3 && ' +
        'document.getElementById("current-seed").textContent.trim() === "0x' +
          FIXED_SEED.toString(16).padStart(8, '0') + '"',
        10000,
        '固定种子页面初始化'
      );
      const fixedState = await readState();
      assertSelectState(fixedState, '固定种子 SELECT');
      assertCandidatesDom(fixedState, fixedCandidates, '固定种子');
      check(fixedState.seedValue === FIXED_SEED, '固定种子页面的种子显示错误');
      await evaluate(
        'document.querySelectorAll("#candidate-list .candidate-card")[' + candidateIndex + '].click(); true;'
      );
      const fixedReady = await readState();
      assertReadyState(fixedReady, fixedCandidates[candidateIndex], fixedOpponent,
        '固定种子选候选 ' + (candidateIndex + 1));
      const fixedOpponentStats = {};
      STAT_KEYS.forEach(function (key) {
        fixedOpponentStats[key] = Number(fixedReady.panels.opponent.stats[key]);
      });
      fixedOpponents.push({
        name: fixedReady.panels.opponent.name,
        stats: fixedOpponentStats
      });
    }
    check(fixedOpponents.length === 3, '固定种子下三个候选都必须完成准备界面');
    assert.deepStrictEqual(fixedOpponents[0], fixedOpponents[1], '选择不同候选时对手必须独立于玩家所选');
    assert.deepStrictEqual(fixedOpponents[1], fixedOpponents[2], '选择不同候选时对手必须独立于玩家所选');
    assert.deepStrictEqual(fixedOpponents[0].stats, fixedOpponent.stats, '固定种子对手属性与参考不一致');
    check(fixedOpponents[0].name === fixedOpponent.name, '固定种子对手名称与参考不一致');
    console.log('FIXED_SEED_OPPONENT ' + JSON.stringify(fixedOpponents[0]));
    console.log('FIXED_SEED_CANDIDATES ' + JSON.stringify(fixedCandidates));

    const externalRequests = events.requests.filter(function (url) {
      return /^https?:/i.test(url);
    });
    check(externalRequests.length === 0, '不得发起外网请求：' + JSON.stringify(externalRequests));
    check(events.exceptions.length === 0, 'CDP 不得捕获到异常：' + JSON.stringify(events.exceptions));
    check(events.logErrors.length === 0, '浏览器控制台不得有错误：' + JSON.stringify(events.logErrors));

    const resources = await evaluate(
      'performance.getEntriesByType("resource").map(function (entry) { return entry.name; })'
    );
    check(resources.every(function (url) { return !/^https?:/i.test(url); }),
      '加载的资源列表不得出现外网 URL：' + JSON.stringify(resources));

    console.log('REQUESTS ' + JSON.stringify(events.requests));
    console.log('RESOURCES ' + JSON.stringify(resources));
    console.log('GAMES ' + JSON.stringify(gameResults));
    console.log('SEEDS ' + JSON.stringify(seeds));
    console.log('OFFLINE_EMULATION ' + JSON.stringify({ offline: true, externalRequests: externalRequests.length }));

    pass('C-R1-01', '初始与每局 SELECT 恰好 3 只候选，名称和四项属性与同种子独立参考一致');
    pass('C-R1-02', '未选择候选前开战入口不可用');
    pass('C-R1-03', '点击候选进入准备界面，所选属性与候选一致（覆盖全部 3 个下标）');
    pass('C-R1-04', '页面显示 8 位十六进制种子；每局重新取种子且相邻不同；候选可由显示种子复现');
    pass('C-R2-01', '准备界面同时展示己方与对手名称和四项属性');
    pass('C-R2-02', '对手与玩家所选独立：固定种子下选不同候选，对手完全一致且符合同种子参考');
    pass('C-R2-03', '双方属性展示完整后开战按钮可见且可点击');
    pass('C-R3-01', '点击开战后全程无需再次操作即自动分出胜负');
    pass('C-R3-02', '每次攻击一条日志，含回合序号、出手方名称、伤害、受击方剩余体力并保持顺序');
    pass('C-R3-03', '每次攻击更新受击方体力条；KO 到结果不超过 1 秒且不再追加日志');
    pass('C-R3-05', '单局从点击开战到显示结果不超过 30 秒');
    pass('C-R4-01', '结果区的胜者名称与总回合数与日志及独立参考一致');
    pass('C-R4-02', '再来一局不刷新页面、回到 3 只候选界面并清空上一局状态');
    pass('C-R4-03', '无 localStorage/sessionStorage/Cookie 写入；刷新回到初始选蛐蛐状态');
    pass('C-R6-01', 'CDP 离线仿真下以 file:// 打开页面并完成一局，外网请求为 0');
    pass('C-R6-02', '运行时请求与资源列表不含外网 URL');
    pass('C-G2-01', '连续 5 局不刷新、无未捕获错误、无卡死，每局 2 次点击');
    console.log('UI ACCEPTANCE PASSED (' + checks + ' checks, ' + summary.length + ' cases)');
    summary.forEach(function (item) {
      console.log('CASE ' + item.id + ' ' + item.description);
    });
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
      console.error('CLEANUP warning: ' + error.message);
    }
  }
}

main().catch(function (error) {
  console.error('UI ACCEPTANCE FAILED');
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
