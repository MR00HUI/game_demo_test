(function (global) {
  'use strict';

  var core = global.CricketCore = global.CricketCore || {};
  var UINT32_RANGE = 4294967296;

  function assertUint32(value, label) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 4294967295) {
      throw new RangeError(label + ' 必须是 0..4294967295 的整数');
    }
    return value >>> 0;
  }

  function assertPositiveSafeInteger(value, label) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError(label + ' 必须是大于 0 的安全整数');
    }
    return value;
  }

  function createRng(seed) {
    var state = assertUint32(seed, 'seed');
    return function nextUint32() {
      state = (state + 0x6D2B79F5) | 0;
      var t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) >>> 0;
    };
  }

  function drawInt(next, min, max) {
    var range = max - min + 1;
    if (!Number.isSafeInteger(range) || range < 1 || range > UINT32_RANGE) {
      throw new RangeError('抽样区间大小非法');
    }
    var limit = Math.floor(UINT32_RANGE / range) * range;
    var value;
    do {
      value = next();
    } while (value >= limit);
    return min + (value % range);
  }

  function nextUnit(next) {
    return next() / UINT32_RANGE;
  }

  var internal = {
    assertUint32: assertUint32,
    assertPositiveSafeInteger: assertPositiveSafeInteger,
    createRng: createRng,
    drawInt: drawInt,
    nextUnit: nextUnit
  };

  Object.defineProperty(core, '_internal', {
    value: internal,
    enumerable: false,
    writable: false,
    configurable: false
  });

  core.createGameSeeds = function (gameSeed) {
    var next = createRng(assertUint32(gameSeed, 'gameSeed'));
    return {
      candidates: next(),
      opponent: next(),
      battle: next()
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
