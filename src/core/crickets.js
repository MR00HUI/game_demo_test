(function (global) {
  'use strict';

  var core = global.CricketCore;
  var internal = core._internal;

  var STAT_DRAWS = [
    { key: 'tooth', min: 8, max: 15 },
    { key: 'shell', min: 2, max: 6 },
    { key: 'speed', min: 5, max: 10 },
    { key: 'stamina', min: 40, max: 60 }
  ];

  function drawCricket(next, id) {
    var stats = {};
    for (var i = 0; i < STAT_DRAWS.length; i += 1) {
      var range = STAT_DRAWS[i];
      stats[range.key] = internal.drawInt(next, range.min, range.max);
    }
    return {
      id: id,
      name: internal.drawName(next),
      stats: stats
    };
  }

  core.generateCandidates = function (candidatesSeed, count) {
    var seed = internal.assertUint32(candidatesSeed, 'candidatesSeed');
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new RangeError('count 必须是非负安全整数');
    }
    var next = internal.createRng(seed);
    var candidates = [];
    for (var i = 0; i < count; i += 1) {
      candidates.push(drawCricket(next, 'candidate-' + i));
    }
    return candidates;
  };

  core.generateOpponent = function (opponentSeed) {
    var seed = internal.assertUint32(opponentSeed, 'opponentSeed');
    var next = internal.createRng(seed);
    return drawCricket(next, 'opponent');
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
