(function (global) {
  'use strict';

  var core = global.CricketCore;
  var internal = core._internal;
  var STAT_KEYS = ['tooth', 'shell', 'speed', 'stamina'];

  function validateFighter(fighter, label) {
    if (fighter === null || typeof fighter !== 'object') {
      throw new TypeError(label + ' 必须是 Cricket 对象');
    }
    if (typeof fighter.name !== 'string') {
      throw new TypeError(label + '.name 必须是字符串');
    }
    if (fighter.stats === null || typeof fighter.stats !== 'object') {
      throw new TypeError(label + '.stats 必须是对象');
    }
    for (var i = 0; i < STAT_KEYS.length; i += 1) {
      var key = STAT_KEYS[i];
      internal.assertPositiveSafeInteger(fighter.stats[key], label + '.stats.' + key);
    }
  }

  core.simulateBattle = function (player, opponent, battleSeed) {
    validateFighter(player, 'player');
    validateFighter(opponent, 'opponent');
    var seed = internal.assertUint32(battleSeed, 'battleSeed');

    var next = internal.createRng(seed);
    var names = { player: player.name, opponent: opponent.name };
    var stamina = {
      player: player.stats.stamina,
      opponent: opponent.stats.stamina
    };
    var logs = [];
    var round = 1;
    var winnerSide = null;

    function attack(attackerSide) {
      var defenderSide = attackerSide === 'player' ? 'opponent' : 'player';
      var attacker = attackerSide === 'player' ? player : opponent;
      var defender = attackerSide === 'player' ? opponent : player;
      var rand = internal.nextUnit(next);
      var raw = (attacker.stats.tooth - defender.stats.shell * 0.5) * (0.9 + 0.2 * rand);
      var damage = Math.max(1, Math.floor(raw + 0.5));
      var remaining = Math.max(0, stamina[defenderSide] - damage);
      stamina[defenderSide] = remaining;
      logs.push({
        round: round,
        attackerSide: attackerSide,
        attackerName: names[attackerSide],
        damage: damage,
        defenderRemainingStamina: remaining
      });
      return remaining === 0;
    }

    while (winnerSide === null) {
      var firstSide;
      if (player.stats.speed > opponent.stats.speed) {
        firstSide = 'player';
      } else if (opponent.stats.speed > player.stats.speed) {
        firstSide = 'opponent';
      } else {
        firstSide = internal.nextUnit(next) < 0.5 ? 'player' : 'opponent';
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
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
