'use strict';

/*
 * 测试角色独立验收：无界面核心（R1.4 / R2.2 / R3 / R4.1 / R5）。
 * 预期来自 docs/PRD.md v1.1 与 docs/ARCHITECTURE.md v1.1，不读取 dev-tests。
 * 运行：DSH 私有 Node 加载本文件。
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const CORE_FILES = [
  'src/core/rng.js',
  'src/core/names.js',
  'src/core/crickets.js',
  'src/core/battle.js'
];
const UINT32_RANGE = 4294967296;
const STAT_KEYS = ['tooth', 'shell', 'speed', 'stamina'];
const PREFIXES = ['青', '紫', '玄', '墨', '金', '玉', '赤', '白'];
const SUFFIXES = ['大牙', '铁头', '将军', '霸王', '闪电', '旋风', '战神', '刀客'];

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

function test(id, description, fn) {
  try {
    fn();
    pass(id, description);
  } catch (error) {
    console.error('FAIL  ' + id + '  ' + description);
    throw error;
  }
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function loadCoreInBareContext() {
  const context = vm.createContext({});
  for (const rel of CORE_FILES) {
    vm.runInContext(read(rel), context, { filename: rel });
  }
  return context.CricketCore;
}

/* ---------- 独立参考实现（只按文档规则重写，不复用产品代码） ---------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

function refDrawInt(next, min, max) {
  const range = max - min + 1;
  const limit = Math.floor(UINT32_RANGE / range) * range;
  let value;
  do {
    value = next();
  } while (value >= limit);
  return min + (value % range);
}

function refUnit(next) {
  return next() / UINT32_RANGE;
}

function refSeeds(gameSeed) {
  const next = mulberry32(gameSeed);
  return {
    candidates: next(),
    opponent: next(),
    battle: next()
  };
}

function refDrawCricket(next, id) {
  const stats = {};
  stats.tooth = refDrawInt(next, 8, 15);
  stats.shell = refDrawInt(next, 2, 6);
  stats.speed = refDrawInt(next, 5, 10);
  stats.stamina = refDrawInt(next, 40, 60);
  const prefix = PREFIXES[refDrawInt(next, 0, PREFIXES.length - 1)];
  const suffix = SUFFIXES[refDrawInt(next, 0, SUFFIXES.length - 1)];
  return { id: id, name: prefix + suffix, stats: stats };
}

function refCandidates(candidatesSeed, count) {
  const next = mulberry32(candidatesSeed);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push(refDrawCricket(next, 'candidate-' + i));
  }
  return out;
}

function refOpponent(opponentSeed) {
  return refDrawCricket(mulberry32(opponentSeed), 'opponent');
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
    const rand = refUnit(next);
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
      first = refUnit(next) < 0.5 ? 'player' : 'opponent';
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

  return {
    winnerSide: winner,
    totalRounds: logs[logs.length - 1].round,
    logs: logs
  };
}

/* ---------- 载入被测核心 ---------- */

const CORE = loadCoreInBareContext();

function fighter(name, stats) {
  return { id: 'fixture-' + name, name: name, stats: stats };
}

function isRangeError(error) {
  return Boolean(error) && error.name === 'RangeError';
}

function isTypeOrRangeError(error) {
  return Boolean(error) && (error.name === 'TypeError' || error.name === 'RangeError');
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function freezeDeep(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    Object.keys(value).forEach(function (key) {
      freezeDeep(value[key]);
    });
  }
  return value;
}

function assertLogShape(log) {
  assert.deepStrictEqual(
    Object.keys(log).sort(),
    ['attackerName', 'attackerSide', 'damage', 'defenderRemainingStamina', 'round'],
    '日志字段必须固定为契约规定的 5 个字段'
  );
  check(Number.isInteger(log.round) && log.round >= 1, '回合序号必须是正整数');
  check(log.attackerSide === 'player' || log.attackerSide === 'opponent', 'attackerSide 只能是 player/opponent');
  check(typeof log.attackerName === 'string' && log.attackerName.length > 0, 'attackerName 必须是非空字符串');
  check(Number.isInteger(log.damage) && log.damage >= 1, '伤害必须是 >= 1 的整数');
  check(
    Number.isInteger(log.defenderRemainingStamina) && log.defenderRemainingStamina >= 0,
    '受击方剩余体力必须是非负整数'
  );
}

/* ---------- C-R5-02：核心可脱离界面运行 ---------- */

test('C-R5-02', '核心在无 window/document/定时器/crypto 的裸 JS 上下文可加载并运行', function () {
  check(typeof CORE === 'object' && CORE !== null, '核心必须定义 CricketCore 命名空间');
  assert.deepStrictEqual(
    Object.keys(CORE).sort(),
    ['createGameSeeds', 'generateCandidates', 'generateOpponent', 'simulateBattle'],
    '公开可枚举契约必须恰为四个函数'
  );
  for (const rel of CORE_FILES) {
    const source = read(rel);
    check(!/\b(window|document|setTimeout|setInterval|clearTimeout|clearInterval|crypto|XMLHttpRequest|fetch)\b/.test(source),
      rel + ' 不得依赖界面/定时器/浏览器随机源');
    check(!/Math\.random/.test(source), rel + ' 不得使用 Math.random');
    check(!/\b(Date|performance)\b/.test(source), rel + ' 不得读取时间');
  }
  check(typeof CORE.createGameSeeds === 'function', 'createGameSeeds 必须是函数');
  check(typeof CORE.generateCandidates === 'function', 'generateCandidates 必须是函数');
  check(typeof CORE.generateOpponent === 'function', 'generateOpponent 必须是函数');
  check(typeof CORE.simulateBattle === 'function', 'simulateBattle 必须是函数');
});

/* ---------- C-R1-04 / C-R5-03：候选种子可复现 ---------- */

test('C-R1-04 / C-R5-03', '同一（种子、候选数）重复输出逐字段一致，且与独立参考一致', function () {
  const seeds = [0, 1, 2, 0x12345678, 0xDEADBEEF, 0xFFFFFFFF];
  for (const gameSeed of seeds) {
    const streams = CORE.createGameSeeds(gameSeed);
    assert.deepStrictEqual(plain(streams), refSeeds(gameSeed), '子流派生与参考不一致，seed=' + gameSeed);
    const first = CORE.generateCandidates(streams.candidates, 3);
    const second = CORE.generateCandidates(streams.candidates, 3);
    assert.deepStrictEqual(plain(first), plain(second), '同种子重复生成候选必须完全一致');
    assert.deepStrictEqual(plain(first), refCandidates(streams.candidates, 3), '候选输出与参考不一致，seed=' + gameSeed);
    check(first.length === 3, '候选数必须恰为 3');
    first.forEach(function (cricket, index) {
      check(cricket.id === 'candidate-' + index, '候选 id 必须为 candidate-下标');
      check(typeof cricket.name === 'string' && cricket.name.length > 0, '候选必须有名称');
      check(Object.keys(cricket.stats).sort().join(',') === STAT_KEYS.slice().sort().join(','), '候选必须含四项属性');
      check(cricket.stats.tooth >= 8 && cricket.stats.tooth <= 15, '牙口越界');
      check(cricket.stats.shell >= 2 && cricket.stats.shell <= 6, '甲壳越界');
      check(cricket.stats.speed >= 5 && cricket.stats.speed <= 10, '身法越界');
      check(cricket.stats.stamina >= 40 && cricket.stats.stamina <= 60, '体力越界');
    });
  }
  assert.deepStrictEqual(plain(CORE.generateCandidates(12345, 0)), [], 'count=0 必须返回空数组');
  assert.deepStrictEqual(
    plain(CORE.generateCandidates(refSeeds(0x0BADF00D).candidates, 7)),
    refCandidates(refSeeds(0x0BADF00D).candidates, 7),
    '非页面用 count 也必须按同一规则生成'
  );
});

test('C-R1-04', '固定种子样例 s1!=s2 的候选集合不同', function () {
  const s1 = CORE.generateCandidates(refSeeds(1).candidates, 3);
  const s2 = CORE.generateCandidates(refSeeds(2).candidates, 3);
  check(JSON.stringify(s1) !== JSON.stringify(s2), 'seed 1 与 seed 2 的候选集合必须不同');
  const t1 = CORE.createGameSeeds(0x0A0B0C0D);
  const t2 = CORE.createGameSeeds(0x1A1B1C1D);
  check(JSON.stringify(t1) !== JSON.stringify(t2), '固定样例 0x0a0b0c0d 与 0x1a1b1c1d 的三条子流必须不同');
  console.log('      FIXED_SAMPLE seed1=1 candidates=' + JSON.stringify(s1));
  console.log('      FIXED_SAMPLE seed2=2 candidates=' + JSON.stringify(s2));
});

/* ---------- C-R2-02：对手生成 ---------- */

test('C-R2-02', 'generateOpponent 只接收对手种子，与候选共用同一单只生成器与取值范围', function () {
  check(CORE.generateOpponent.length === 1, 'generateOpponent 的入参必须只有对手种子，不能接收玩家数据');
  const seeds = [0, 1, 2, 0x12345678, 0xDEADBEEF, 0xFFFFFFFF];
  for (const seed of seeds) {
    const opponent = CORE.generateOpponent(seed);
    assert.deepStrictEqual(plain(opponent), refOpponent(seed), '对手输出与参考不一致，seed=' + seed);
    const candidate = CORE.generateCandidates(seed, 1)[0];
    check(opponent.id === 'opponent', '对手 id 必须为 opponent');
    check(candidate.name === opponent.name, '同种子下对手名称必须与候选单只生成器一致');
    assert.deepStrictEqual(plain(candidate.stats), plain(opponent.stats), '同种子下对手属性必须与候选单只生成器一致');
  }
  const seen = {
    tooth: { min: Infinity, max: -Infinity },
    shell: { min: Infinity, max: -Infinity },
    speed: { min: Infinity, max: -Infinity },
    stamina: { min: Infinity, max: -Infinity }
  };
  for (let i = 0; i < 300; i += 1) {
    const seed = (i * 2654435761) >>> 0;
    const opponent = CORE.generateOpponent(seed);
    assert.deepStrictEqual(plain(opponent), refOpponent(seed), '对手生成与参考不一致，seed=' + seed);
    for (const key of STAT_KEYS) {
      const range = { tooth: [8, 15], shell: [2, 6], speed: [5, 10], stamina: [40, 60] }[key];
      const value = opponent.stats[key];
      check(Number.isInteger(value) && value >= range[0] && value <= range[1], '对手属性越界：' + key + '=' + value);
      seen[key].min = Math.min(seen[key].min, value);
      seen[key].max = Math.max(seen[key].max, value);
    }
    const prefix = PREFIXES.find(function (p) { return opponent.name.indexOf(p) === 0; });
    check(Boolean(prefix), '对手名称必须由本地词库前缀组成：' + opponent.name);
    check(SUFFIXES.indexOf(opponent.name.slice(prefix.length)) >= 0, '对手名称必须由本地词库后缀组成：' + opponent.name);
  }
  check(seen.tooth.min === 8 && seen.tooth.max === 15, '300 个对手样本未覆盖牙口上下界');
  check(seen.shell.min === 2 && seen.shell.max === 6, '300 个对手样本未覆盖甲壳上下界');
  check(seen.speed.min === 5 && seen.speed.max === 10, '300 个对手样本未覆盖身法上下界');
  check(seen.stamina.min === 40 && seen.stamina.max === 60, '300 个对手样本未覆盖体力上下界');
  console.log('      300 opponent samples stats=' + JSON.stringify(seen));
});

/* ---------- C-R5-01：纯函数与确定性 ---------- */

test('C-R5-01', 'simulateBattle 同输入同种子重复逐字段一致、不修改入参、不保留跨调用状态', function () {
  const cases = [
    [fighter('甲', { tooth: 15, shell: 2, speed: 10, stamina: 60 }),
      fighter('乙', { tooth: 8, shell: 6, speed: 5, stamina: 60 })],
    [fighter('甲', { tooth: 10, shell: 4, speed: 7, stamina: 45 }),
      fighter('乙', { tooth: 10, shell: 4, speed: 7, stamina: 45 })],
    [fighter('甲', { tooth: 8, shell: 6, speed: 10, stamina: 60 }),
      fighter('乙', { tooth: 8, shell: 6, speed: 5, stamina: 60 })]
  ];
  const battleSeeds = [0, 1, 2, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF];
  for (const pair of cases) {
    for (const seed of battleSeeds) {
      freezeDeep(pair[0]);
      freezeDeep(pair[1]);
      const before = JSON.stringify(pair);
      const first = CORE.simulateBattle(pair[0], pair[1], seed);
      const second = CORE.simulateBattle(pair[0], pair[1], seed);
      // 中间穿插另一次调用，排除隐藏的跨调用状态。
      CORE.simulateBattle(pair[1], pair[0], (seed ^ 0x5A5A5A5A) >>> 0);
      const third = CORE.simulateBattle(pair[0], pair[1], seed);
      assert.deepStrictEqual(plain(first), plain(second), '同输入重复调用必须逐字段一致');
      assert.deepStrictEqual(plain(first), plain(third), '穿插其他调用后结果必须一致');
      assert.deepStrictEqual(plain(first), refBattle(pair[0], pair[1], seed), '战斗结果与独立参考不一致');
      check(JSON.stringify(pair) === before, 'simulateBattle 不得修改入参');
    }
  }
});

/* ---------- C-R3-02：日志字段与顺序 ---------- */

test('C-R3-02', '每次攻击恰好一条日志，字段完整（回合/出手方名称/伤害/受击方剩余体力），按时间顺序', function () {
  const pairs = [
    [fighter('甲', { tooth: 15, shell: 2, speed: 10, stamina: 60 }),
      fighter('乙', { tooth: 8, shell: 6, speed: 5, stamina: 60 })],
    [fighter('甲', { tooth: 10, shell: 4, speed: 7, stamina: 45 }),
      fighter('乙', { tooth: 10, shell: 4, speed: 7, stamina: 45 })],
    [fighter('甲', { tooth: 8, shell: 6, speed: 10, stamina: 60 }),
      fighter('乙', { tooth: 8, shell: 6, speed: 5, stamina: 60 })],
    [fighter('同名', { tooth: 10, shell: 4, speed: 7, stamina: 45 }),
      fighter('同名', { tooth: 10, shell: 4, speed: 7, stamina: 45 })]
  ];
  const battleSeeds = [0, 1, 2, 3, 0xDEADBEEF, 0xFFFFFFFF];
  let comparedLogs = 0;
  for (const pair of pairs) {
    for (const seed of battleSeeds) {
      const result = CORE.simulateBattle(pair[0], pair[1], seed);
      const expected = refBattle(pair[0], pair[1], seed);
      assert.deepStrictEqual(plain(result), expected, '结果与参考不一致');
      check(Array.isArray(result.logs) && result.logs.length > 0, '至少有一条攻击日志');
      let previousRound = 0;
      let previousHp = {
        player: pair[0].stats.stamina,
        opponent: pair[1].stats.stamina
      };
      for (const log of result.logs) {
        comparedLogs += 1;
        assertLogShape(log);
        check(log.round >= previousRound, '日志回合序号必须单调不减');
        check(log.round - previousRound <= 1, '回合序号每次最多递增 1');
        if (previousRound === 0) {
          check(log.round === 1, '首条日志必须从第 1 回合开始');
        }
        const attacker = log.attackerSide === 'player' ? pair[0] : pair[1];
        const defenderSide = log.attackerSide === 'player' ? 'opponent' : 'player';
        const defender = defenderSide === 'player' ? pair[0] : pair[1];
        check(log.attackerName === attacker.name, '日志出手方名称必须与出手方一致');
        const expectedRemaining = Math.max(0, previousHp[defenderSide] - log.damage);
        check(log.defenderRemainingStamina === expectedRemaining, '日志剩余体力必须等于截断后的剩余体力');
        previousHp[defenderSide] = expectedRemaining;
        previousRound = log.round;
      }
      // 每回合 1-2 次攻击；非末回合必须恰好 2 次。
      const byRound = new Map();
      result.logs.forEach(function (log) {
        byRound.set(log.round, (byRound.get(log.round) || 0) + 1);
      });
      const roundNumbers = Array.from(byRound.keys());
      for (let i = 0; i < roundNumbers.length; i += 1) {
        const count = byRound.get(roundNumbers[i]);
        check(count === 1 || count === 2, '每回合攻击次数只能为 1 或 2');
        const isLast = i === roundNumbers.length - 1;
        if (!isLast) {
          check(count === 2, '非末回合必须恰好两次攻击');
        }
      }
      check(result.totalRounds === result.logs[result.logs.length - 1].round, '总回合数必须等于最后一条日志的回合序号');
    }
  }
  console.log('      compared attack logs=' + comparedLogs);
});

/* ---------- C-R3-06：无平局、先手击杀即停 ---------- */

test('C-R3-06', '无平局、无同归于尽；先手击杀后后手不再出手', function () {
  const player = fighter('先手方', { tooth: 15, shell: 2, speed: 10, stamina: 60 });
  const opponent = fighter('后手方', { tooth: 8, shell: 6, speed: 5, stamina: 1 });
  for (const seed of [0, 1, 2, 0xFFFFFFFF]) {
    const result = CORE.simulateBattle(player, opponent, seed);
    check(result.logs.length === 1, '先手一击致死时只能有 1 条日志');
    check(result.winnerSide === 'player', '先手一击致死后胜者必须是先手方');
    check(result.totalRounds === 1, '先手一击致死时总回合数必须为 1');
    check(result.logs[0].attackerSide === 'player', '唯一日志的出手方必须是先手方');
    check(result.logs[0].defenderRemainingStamina === 0, '唯一日志的受击方剩余体力必须为 0');
  }
  const reversed = CORE.simulateBattle(opponent, player, 0);
  check(reversed.logs.length === 1, '后手方一击致死也必须立即停止');
  check(reversed.winnerSide === 'opponent', '后手方一击致死的胜者必须是后手方');
  const equalSpeedA = fighter('等速甲', { tooth: 15, shell: 2, speed: 7, stamina: 60 });
  const equalSpeedB = fighter('等速乙', { tooth: 8, shell: 6, speed: 7, stamina: 1 });
  for (const seed of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const result = CORE.simulateBattle(equalSpeedA, equalSpeedB, seed);
    check(result.winnerSide === 'player' || result.winnerSide === 'opponent', '胜者必须是 player 或 opponent');
    check(result.logs.length >= 1, '必须至少有一次攻击');
    const last = result.logs[result.logs.length - 1];
    check(last.defenderRemainingStamina === 0, '最后一条日志必须产生 0 体力');
    check(result.winnerSide === last.attackerSide, '胜者必须等于最后一击的出手方');
    for (let i = 0; i < result.logs.length - 1; i += 1) {
      check(result.logs[i].defenderRemainingStamina > 0, '击杀前的日志不得把对方打到 0');
    }
  }
});

/* ---------- C-R3-04：任意合法输入必终止、伤害下限 ---------- */

test('C-R3-04', '任意正安全整数属性（含极端值）必在有限步内结束，伤害下限为 1', function () {
  const extremeCases = [
    [
      fighter('极小牙口', { tooth: 1, shell: Number.MAX_SAFE_INTEGER, speed: 1, stamina: 2 }),
      fighter('极小牙口乙', { tooth: 1, shell: Number.MAX_SAFE_INTEGER, speed: 1, stamina: 1 }),
      0
    ],
    [
      fighter('极大牙口', { tooth: Number.MAX_SAFE_INTEGER, shell: Number.MAX_SAFE_INTEGER, speed: Number.MAX_SAFE_INTEGER, stamina: 1 }),
      fighter('极大甲壳', { tooth: Number.MAX_SAFE_INTEGER, shell: Number.MAX_SAFE_INTEGER, speed: 1, stamina: Number.MAX_SAFE_INTEGER }),
      0
    ],
    [
      fighter('极慢', { tooth: 1, shell: 1, speed: 1, stamina: 1 }),
      fighter('极快', { tooth: 1, shell: 1, speed: Number.MAX_SAFE_INTEGER, stamina: 1 }),
      1
    ]
  ];
  for (const item of extremeCases) {
    const result = CORE.simulateBattle(item[0], item[1], item[2]);
    assert.deepStrictEqual(plain(result), refBattle(item[0], item[1], item[2]), '极端输入结果与参考不一致');
    check(result.logs.length >= 1, '极端输入也必须产生至少一条日志');
    check(result.winnerSide === 'player' || result.winnerSide === 'opponent', '极端输入必须产生胜者');
    check(result.logs[result.logs.length - 1].defenderRemainingStamina === 0, '极端输入的最后一条日志必须结束战斗');
    for (const log of result.logs) {
      check(log.damage >= 1, '任何情况下伤害不得小于 1');
    }
  }
  // 合法范围边界上的最慢战斗：双方牙口 8、甲壳 6、体力 60，伤害恒为 5，先手方 23 次攻击后结束。
  const slowPlayer = fighter('慢甲', { tooth: 8, shell: 6, speed: 10, stamina: 60 });
  const slowOpponent = fighter('慢乙', { tooth: 8, shell: 6, speed: 5, stamina: 60 });
  const slow = CORE.simulateBattle(slowPlayer, slowOpponent, 0);
  check(slow.logs.length === 23, '合法范围最慢战斗应恰好 23 条攻击日志，实际 ' + slow.logs.length);
  check(slow.totalRounds === 12, '合法范围最慢战斗应恰好 12 回合，实际 ' + slow.totalRounds);
  check(slow.winnerSide === 'player', '慢速先手方胜者应为 player');
  for (const log of slow.logs) {
    check(log.damage === 5, '合法范围最慢战斗每次伤害应为 5，实际 ' + log.damage);
  }
  console.log('      SLOWEST logs=' + slow.logs.length + ' rounds=' + slow.totalRounds);
});

/* ---------- 输入校验（架构 §4.1 / §4.4） ---------- */

test('C-R3-04 / C-R5-01', '非法种子、非法属性、非法 count 必须显式报错，不进入循环', function () {
  const player = fighter('甲', { tooth: 8, shell: 2, speed: 5, stamina: 40 });
  const opponent = fighter('乙', { tooth: 8, shell: 2, speed: 5, stamina: 40 });
  const invalidSeeds = [-1, 4294967296, 1.5, NaN, Infinity, '1', undefined, null];
  for (const seed of invalidSeeds) {
    assert.throws(function () { CORE.createGameSeeds(seed); }, isRangeError, 'createGameSeeds 应拒绝 ' + String(seed));
    assert.throws(function () { CORE.generateCandidates(seed, 3); }, isRangeError, 'generateCandidates 应拒绝 seed=' + String(seed));
    assert.throws(function () { CORE.generateOpponent(seed); }, isRangeError, 'generateOpponent 应拒绝 ' + String(seed));
    assert.throws(function () { CORE.simulateBattle(player, opponent, seed); }, isRangeError, 'simulateBattle 应拒绝 seed=' + String(seed));
  }
  for (const count of [-1, 1.5, NaN, Infinity, 4294967296 * 4294967296, '3', undefined]) {
    assert.throws(function () { CORE.generateCandidates(0, count); }, isRangeError, 'generateCandidates 应拒绝 count=' + String(count));
  }
  const invalidFighters = [
    null,
    undefined,
    1,
    'x',
    {},
    { name: 1, stats: player.stats },
    { name: '甲' },
    { name: '甲', stats: null },
    { name: '甲', stats: Object.assign({}, player.stats, { tooth: 0 }) },
    { name: '甲', stats: Object.assign({}, player.stats, { shell: -1 }) },
    { name: '甲', stats: Object.assign({}, player.stats, { speed: 1.5 }) },
    { name: '甲', stats: Object.assign({}, player.stats, { stamina: NaN }) },
    { name: '甲', stats: Object.assign({}, player.stats, { stamina: Infinity }) },
    { name: '甲', stats: Object.assign({}, player.stats, { stamina: Number.MAX_SAFE_INTEGER + 1 }) },
    { name: '甲', stats: Object.assign({}, player.stats, { stamina: '40' }) },
    { name: '甲', stats: Object.assign({}, player.stats, { stamina: undefined }) }
  ];
  for (const bad of invalidFighters) {
    assert.throws(function () {
      CORE.simulateBattle(bad, opponent, 0);
    }, isTypeOrRangeError,
    'simulateBattle 应拒绝非法 player：' + JSON.stringify(bad));
    assert.throws(function () {
      CORE.simulateBattle(player, bad, 0);
    }, isTypeOrRangeError,
    'simulateBattle 应拒绝非法 opponent：' + JSON.stringify(bad));
  }
  // 边界合法值：种子 0 与 4294967295、count 0、属性 1 与 MAX_SAFE_INTEGER。
  check(CORE.createGameSeeds(0) && CORE.createGameSeeds(4294967295), 'uint32 种子边界必须合法');
  check(CORE.generateOpponent(0) && CORE.generateOpponent(4294967295), 'uint32 种子边界必须合法');
  check(CORE.simulateBattle(
    fighter('边界甲', { tooth: 1, shell: 1, speed: 1, stamina: 1 }),
    fighter('边界乙', { tooth: 1, shell: 1, speed: 1, stamina: 1 }),
    0
  ).logs.length >= 1, '属性下界合法值必须可战斗');
});

console.log('CORE ACCEPTANCE PASSED (' + checks + ' checks, ' + summary.length + ' cases)');
