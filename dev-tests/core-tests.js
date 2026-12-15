'use strict';

/*
 * 开发自测：只通过 CricketCore 公开契约验证核心层。
 * 参考实现写在测试内，按 docs/ARCHITECTURE.md §4 与
 * IMPLEMENTATION_NOTES.md 的 P1/P2 独立重写，不复用产品实现。
 */

var fs = require('fs');
var path = require('path');
var vm = require('vm');
var assert = require('assert');

var ROOT = path.resolve(__dirname, '..');
var CORE_FILES = ['rng.js', 'names.js', 'crickets.js', 'battle.js'];
var PREFIXES = ['青', '紫', '玄', '墨', '金', '玉', '赤', '白'];
var SUFFIXES = ['大牙', '铁头', '将军', '霸王', '闪电', '旋风', '战神', '刀客'];
var UINT32_RANGE = 4294967296;

var passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS  ' + name);
  } catch (error) {
    console.error('FAIL  ' + name);
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
}

/* ---------- 加载核心与独立参考实现 ---------- */

CORE_FILES.forEach(function (file) {
  var full = path.join(ROOT, 'src', 'core', file);
  vm.runInThisContext(fs.readFileSync(full, 'utf8'), { filename: full });
});
var C = globalThis.CricketCore;

function makeNext(seed) {
  var state = seed >>> 0;
  return function () {
    state = (state + 0x6D2B79F5) | 0;
    var t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

function drawInt(next, min, max) {
  var range = max - min + 1;
  var limit = Math.floor(UINT32_RANGE / range) * range;
  var value;
  do {
    value = next();
  } while (value >= limit);
  return min + (value % range);
}

function unit(next) {
  return next() / UINT32_RANGE;
}

function refCricket(next, id) {
  var stats = {
    tooth: drawInt(next, 8, 15),
    shell: drawInt(next, 2, 6),
    speed: drawInt(next, 5, 10),
    stamina: drawInt(next, 40, 60)
  };
  var name = PREFIXES[drawInt(next, 0, PREFIXES.length - 1)] +
    SUFFIXES[drawInt(next, 0, SUFFIXES.length - 1)];
  return { id: id, name: name, stats: stats };
}

function refBattle(player, opponent, seed) {
  var next = makeNext(seed);
  var stamina = {
    player: player.stats.stamina,
    opponent: opponent.stats.stamina
  };
  var logs = [];
  var round = 1;
  var winnerSide = null;

  function attack(side) {
    var defenderSide = side === 'player' ? 'opponent' : 'player';
    var attacker = side === 'player' ? player : opponent;
    var defender = side === 'player' ? opponent : player;
    var rand = unit(next);
    var raw = (attacker.stats.tooth - defender.stats.shell * 0.5) * (0.9 + 0.2 * rand);
    var damage = Math.max(1, Math.floor(raw + 0.5));
    stamina[defenderSide] = Math.max(0, stamina[defenderSide] - damage);
    logs.push({
      round: round,
      attackerSide: side,
      attackerName: attacker.name,
      damage: damage,
      defenderRemainingStamina: stamina[defenderSide]
    });
    return stamina[defenderSide] === 0;
  }

  while (true) {
    var firstSide;
    if (player.stats.speed > opponent.stats.speed) {
      firstSide = 'player';
    } else if (opponent.stats.speed > player.stats.speed) {
      firstSide = 'opponent';
    } else {
      firstSide = unit(next) < 0.5 ? 'player' : 'opponent';
    }

    if (attack(firstSide)) {
      winnerSide = firstSide;
      break;
    }
    var secondSide = firstSide === 'player' ? 'opponent' : 'player';
    if (attack(secondSide)) {
      winnerSide = secondSide;
      break;
    }
    round += 1;
  }

  return {
    winnerSide: winnerSide,
    totalRounds: logs[logs.length - 1].round,
    logs: logs
  };
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.keys(value).forEach(function (key) {
      deepFreeze(value[key]);
    });
  }
  return value;
}

function cricket(id, name, tooth, shell, speed, stamina) {
  return { id: id, name: name, stats: { tooth: tooth, shell: shell, speed: speed, stamina: stamina } };
}

/* ---------- 命名空间与静态边界 ---------- */

test('核心公开契约只有四个函数，且没有界面/随机源依赖', function () {
  assert.deepStrictEqual(
    Object.keys(C).sort(),
    ['createGameSeeds', 'generateCandidates', 'generateOpponent', 'simulateBattle']
  );
  assert.strictEqual(typeof C.createGameSeeds, 'function');
  assert.strictEqual(typeof C.generateCandidates, 'function');
  assert.strictEqual(typeof C.generateOpponent, 'function');
  assert.strictEqual(typeof C.simulateBattle, 'function');

  var forbidden = /\bwindow\b|\bdocument\b|\bsetTimeout\b|\bcrypto\b|\bMath\.random\b|\bDate\b|\bperformance\b/;
  CORE_FILES.forEach(function (file) {
    var source = fs.readFileSync(path.join(ROOT, 'src', 'core', file), 'utf8');
    assert.ok(!forbidden.test(source), file + ' 出现禁止的依赖词');
  });
});

/* ---------- 种子派生 ---------- */

test('createGameSeeds 按固定顺序取前三个 Mulberry32 输出', function () {
  [0, 1, 42, 0x12345678, 0xFFFFFFFF, 2147483648].forEach(function (seed) {
    var next = makeNext(seed);
    var expected = { candidates: next(), opponent: next(), battle: next() };
    var actual = C.createGameSeeds(seed);
    assert.deepStrictEqual(actual, expected);
    assert.deepStrictEqual(C.createGameSeeds(seed), actual);
    assert.deepStrictEqual(Object.keys(actual), ['candidates', 'opponent', 'battle']);
  });
});

test('createGameSeeds 拒绝非 uint32', function () {
  [-1, 0.5, 4294967296, NaN, Infinity, '1', null].forEach(function (bad) {
    assert.throws(function () { C.createGameSeeds(bad); }, RangeError);
  });
});

/* ---------- 候选与对手生成 ---------- */

test('generateCandidates 同种子同 count 逐字段一致，且与独立参考一致', function () {
  [0, 7, 99, 123456789, 0xFFFFFFFF].forEach(function (seed) {
    var actual = C.generateCandidates(seed, 3);
    var reference = [];
    var next = makeNext(seed);
    for (var i = 0; i < 3; i += 1) {
      reference.push(refCricket(next, 'candidate-' + i));
    }
    assert.deepStrictEqual(actual, reference);
    assert.deepStrictEqual(C.generateCandidates(seed, 3), actual);
    assert.strictEqual(actual.length, 3);
    assert.deepStrictEqual(Object.keys(actual[0]), ['id', 'name', 'stats']);
    assert.deepStrictEqual(Object.keys(actual[0].stats), ['tooth', 'shell', 'speed', 'stamina']);
  });
});

test('候选属性在架构规定的闭区间内，名称由本地词库组合', function () {
  for (var seed = 0; seed < 300; seed += 1) {
    var candidates = C.generateCandidates(seed, 3);
    assert.strictEqual(candidates.length, 3);
    for (var i = 0; i < candidates.length; i += 1) {
      var c = candidates[i];
      assert.strictEqual(c.id, 'candidate-' + i);
      assert.ok(c.stats.tooth >= 8 && c.stats.tooth <= 15);
      assert.ok(c.stats.shell >= 2 && c.stats.shell <= 6);
      assert.ok(c.stats.speed >= 5 && c.stats.speed <= 10);
      assert.ok(c.stats.stamina >= 40 && c.stats.stamina <= 60);
      ['tooth', 'shell', 'speed', 'stamina'].forEach(function (key) {
        assert.ok(Number.isInteger(c.stats[key]));
      });
      var prefixOk = PREFIXES.some(function (p) { return c.name.indexOf(p) === 0; });
      var suffixOk = SUFFIXES.some(function (s) { return c.name.slice(-s.length) === s; });
      assert.ok(prefixOk && suffixOk, '名称不在词库中：' + c.name);
    }
  }
});

test('generateCandidates 对固定 s1 != s2 产出不同候选集合', function () {
  var a = C.generateCandidates(1, 3);
  var b = C.generateCandidates(2, 3);
  assert.notDeepStrictEqual(a, b);
});

test('generateCandidates 支持 count=0，并拒绝非法 count 与种子', function () {
  assert.deepStrictEqual(C.generateCandidates(123, 0), []);
  [C.generateCandidates.bind(null, 1, -1), C.generateCandidates.bind(null, 1, 1.5),
    C.generateCandidates.bind(null, 1, NaN), C.generateCandidates.bind(null, 1, '3'),
    C.generateCandidates.bind(null, -1, 3), C.generateCandidates.bind(null, 4294967296, 3)]
    .forEach(function (fn) { assert.throws(fn, RangeError); });
});

test('generateOpponent 与候选使用同一单只生成器，且不接收玩家数据', function () {
  assert.strictEqual(C.generateOpponent.length, 1);
  [0, 5, 314159265, 0xFFFFFFFF].forEach(function (seed) {
    var opponent = C.generateOpponent(seed);
    var expected = refCricket(makeNext(seed), 'opponent');
    assert.deepStrictEqual(opponent, expected);
    assert.strictEqual(opponent.id, 'opponent');
    assert.deepStrictEqual(C.generateOpponent(seed), opponent);

    var candidate = C.generateCandidates(seed, 1)[0];
    assert.strictEqual(candidate.name, opponent.name);
    assert.deepStrictEqual(candidate.stats, opponent.stats);
  });
  [-1, 1.2, 4294967296, '5', null].forEach(function (bad) {
    assert.throws(function () { C.generateOpponent(bad); }, RangeError);
  });
});

/* ---------- 战斗规则 ---------- */

var scenarios = [
  {
    name: '身法相等（每回合抽先手），双方名称相同',
    player: cricket('player', '同名', 11, 3, 7, 30),
    opponent: cricket('opponent', '同名', 9, 4, 7, 34)
  },
  {
    name: '己方身法更高',
    player: cricket('player', '青大牙', 15, 2, 10, 45),
    opponent: cricket('opponent', '紫铁头', 8, 6, 5, 55)
  },
  {
    name: '对手身法更高',
    player: cricket('player', '金旋风', 8, 6, 5, 40),
    opponent: cricket('opponent', '白霸王', 13, 3, 9, 47)
  },
  {
    name: '双方攻防极端但体力较小，伤害下限 1 且必然结束',
    player: cricket('player', '低攻', 1, 100, 6, 12),
    opponent: cricket('opponent', '高防', 1, 200, 6, 12)
  },
  {
    name: '己方先手一击击杀',
    player: cricket('player', '先手', 15, 2, 10, 1),
    opponent: cricket('opponent', '后手', 15, 2, 5, 1)
  },
  {
    name: '同速一击决胜',
    player: cricket('player', '甲', 15, 2, 7, 1),
    opponent: cricket('opponent', '乙', 15, 2, 7, 1)
  }
];

test('simulateBattle 与独立参考逐字段一致（同种子同输入）', function () {
  scenarios.forEach(function (scenario) {
    [0, 1, 2, 42, 0x12345678, 0xDEADBEEF, 0xFFFFFFFF].forEach(function (seed) {
      var actual = C.simulateBattle(scenario.player, scenario.opponent, seed);
      var expected = refBattle(scenario.player, scenario.opponent, seed);
      assert.deepStrictEqual(actual, expected, scenario.name + ' seed=' + seed);
      assert.deepStrictEqual(C.simulateBattle(scenario.player, scenario.opponent, seed), actual);
    });
  });
});

test('simulateBattle 纯函数：冻结入参不报错，入参内容不变', function () {
  scenarios.forEach(function (scenario) {
    var p = JSON.parse(JSON.stringify(scenario.player));
    var o = JSON.parse(JSON.stringify(scenario.opponent));
    var pBefore = JSON.stringify(p);
    var oBefore = JSON.stringify(o);
    deepFreeze(p);
    deepFreeze(o);
    var result = C.simulateBattle(p, o, 12345);
    assert.strictEqual(JSON.stringify(p), pBefore);
    assert.strictEqual(JSON.stringify(o), oBefore);
    assert.ok(result.logs.length > 0);
  });
});

test('战斗日志不变量：回合序号、每回合最多两次攻击、击杀后停止、体力单调', function () {
  var names = ['甲', '乙', '同名'];
  for (var i = 0; i < 120; i += 1) {
    var player = cricket('player', names[i % names.length],
      8 + (i % 8), 2 + (i % 5), 5 + (i % 6), 40 + (i % 21));
    var opponent = cricket('opponent', names[(i + 1) % names.length],
      8 + ((i * 3) % 8), 2 + ((i * 2) % 5), 5 + ((i * 5) % 6), 40 + ((i * 7) % 21));
    var result = C.simulateBattle(player, opponent, (i * 2654435761) >>> 0);

    assert.ok(result.winnerSide === 'player' || result.winnerSide === 'opponent');
    assert.strictEqual(result.totalRounds, result.logs[result.logs.length - 1].round);
    assert.ok(result.totalRounds >= 1);

    var seenRounds = {};
    var prevRound = 0;
    var prevSide = null;
    var remaining = {
      player: player.stats.stamina,
      opponent: opponent.stats.stamina
    };

    result.logs.forEach(function (log, index) {
      assert.deepStrictEqual(Object.keys(log).sort(),
        ['attackerName', 'attackerSide', 'damage', 'defenderRemainingStamina', 'round']);
      assert.ok(Number.isInteger(log.round) && log.round >= 1);
      assert.ok(Number.isInteger(log.damage) && log.damage >= 1);
      assert.ok(Number.isInteger(log.defenderRemainingStamina) && log.defenderRemainingStamina >= 0);
      assert.ok(log.attackerSide === 'player' || log.attackerSide === 'opponent');
      assert.strictEqual(log.attackerName,
        log.attackerSide === 'player' ? player.name : opponent.name);

      if (log.round === prevRound) {
        assert.notStrictEqual(log.attackerSide, prevSide, '同一回合同一方连续攻击');
      } else {
        assert.strictEqual(log.round, prevRound + 1, '回合序号跳跃或倒退');
        assert.strictEqual(seenRounds[log.round] || 0, 0);
      }
      seenRounds[log.round] = (seenRounds[log.round] || 0) + 1;
      assert.ok(seenRounds[log.round] <= 2, '一回合超过两次攻击');

      var defenderSide = log.attackerSide === 'player' ? 'opponent' : 'player';
      remaining[defenderSide] -= log.damage;
      if (remaining[defenderSide] < 0) {
        remaining[defenderSide] = 0;
      }
      assert.strictEqual(log.defenderRemainingStamina, remaining[defenderSide]);
      if (index < result.logs.length - 1) {
        assert.ok(log.defenderRemainingStamina > 0, '击杀后仍追加攻击日志');
      } else {
        assert.strictEqual(log.defenderRemainingStamina, 0, '最后一条日志未将受击方打到 0');
      }
      prevRound = log.round;
      prevSide = log.attackerSide;
    });

    var loserSide = result.winnerSide === 'player' ? 'opponent' : 'player';
    assert.strictEqual(remaining[loserSide], 0);
    assert.ok(remaining[result.winnerSide] > 0);
  }
});

test('先手击杀时后手不出手，日志恰为 1 条且回合数为 1', function () {
  var p = cricket('player', '先手', 15, 2, 10, 1);
  var o = cricket('opponent', '后手', 15, 2, 5, 1);
  var result = C.simulateBattle(p, o, 0);
  assert.strictEqual(result.logs.length, 1);
  assert.strictEqual(result.totalRounds, 1);
  assert.strictEqual(result.winnerSide, 'player');
  assert.strictEqual(result.logs[0].attackerSide, 'player');
});

test('simulateBattle 拒绝非法属性和非法战斗种子', function () {
  var good = cricket('player', '好', 10, 3, 6, 40);
  var badStats = [
    cricket('player', '零', 0, 3, 6, 40),
    cricket('player', '负', 10, -1, 6, 40),
    cricket('player', '小数', 10.5, 3, 6, 40),
    cricket('player', 'NaN', NaN, 3, 6, 40),
    cricket('player', '无限', Infinity, 3, 6, 40),
    cricket('player', '超安全整数', 9007199254740992, 3, 6, 40),
    cricket('player', '缺字段', 10, 3, 6, undefined)
  ];
  badStats.forEach(function (bad) {
    assert.throws(function () { C.simulateBattle(bad, good, 1); }, RangeError);
    assert.throws(function () { C.simulateBattle(good, bad, 1); }, RangeError);
  });
  assert.throws(function () { C.simulateBattle(null, good, 1); }, TypeError);
  assert.throws(function () { C.simulateBattle(good, null, 1); }, TypeError);
  assert.throws(function () { C.simulateBattle(good, { name: '无stats' }, 1); }, TypeError);
  assert.throws(function () { C.simulateBattle(good, { name: 3, stats: good.stats }, 1); }, TypeError);
  [-1, 1.5, 4294967296, '1', null].forEach(function (badSeed) {
    assert.throws(function () { C.simulateBattle(good, good, badSeed); }, RangeError);
  });
});

if (process.exitCode) {
  console.error('CORE TESTS FAILED');
} else {
  console.log('CORE TESTS PASSED (' + passed + ' tests)');
}
