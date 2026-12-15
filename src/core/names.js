(function (global) {
  'use strict';

  var core = global.CricketCore;
  var internal = core._internal;

  var PREFIXES = Object.freeze(['青', '紫', '玄', '墨', '金', '玉', '赤', '白']);
  var SUFFIXES = Object.freeze(['大牙', '铁头', '将军', '霸王', '闪电', '旋风', '战神', '刀客']);

  internal.drawName = function (next) {
    var prefix = PREFIXES[internal.drawInt(next, 0, PREFIXES.length - 1)];
    var suffix = SUFFIXES[internal.drawInt(next, 0, SUFFIXES.length - 1)];
    return prefix + suffix;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
