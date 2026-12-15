(function () {
  'use strict';

  var CORE = window.CricketCore;
  var STAT_KEYS = ['tooth', 'shell', 'speed', 'stamina'];
  var STAT_LABELS = {
    tooth: '牙口',
    shell: '甲壳',
    speed: '身法',
    stamina: '体力'
  };
  var REVEAL_INTERVAL_MS = 150;

  var seedEl;
  var candidatesEl;
  var startBtn;
  var replayBtn;
  var logEl;
  var resultEl;
  var resultTextEl;
  var panelRefs = { player: null, opponent: null };

  var state = 'INIT';
  var lastSeed = null;
  var game = null;
  var maxStamina = { player: 0, opponent: 0 };
  var schedule = { timer: null, runId: 0 };

  function byId(id) {
    return document.getElementById(id);
  }

  function now() {
    if (window.performance && typeof window.performance.now === 'function') {
      return window.performance.now();
    }
    return Date.now();
  }

  function formatSeed(seed) {
    return '0x' + seed.toString(16).padStart(8, '0');
  }

  function initPanel(side) {
    var root = byId(side + '-panel');
    var statEls = {};
    STAT_KEYS.forEach(function (key) {
      statEls[key] = root.querySelector('[data-stat="' + key + '"]');
    });
    panelRefs[side] = {
      root: root,
      nameEl: root.querySelector('.fighter-name'),
      statEls: statEls,
      staminaTextEl: root.querySelector('.stamina-text'),
      fillEl: root.querySelector('.stamina-fill')
    };
  }

  function resetPanel(side) {
    var panel = panelRefs[side];
    panel.root.classList.remove('selected');
    panel.nameEl.textContent = '未选择';
    STAT_KEYS.forEach(function (key) {
      panel.statEls[key].textContent = '—';
    });
    panel.staminaTextEl.textContent = '—';
    panel.fillEl.style.width = '0%';
    maxStamina[side] = 0;
  }

  function showFighter(side, cricket) {
    var panel = panelRefs[side];
    panel.nameEl.textContent = cricket.name;
    STAT_KEYS.forEach(function (key) {
      panel.statEls[key].textContent = String(cricket.stats[key]);
    });
    var total = cricket.stats.stamina;
    maxStamina[side] = total;
    panel.staminaTextEl.textContent = total + ' / ' + total;
    panel.fillEl.style.width = '100%';
  }

  function updateStaminaBar(side, remaining) {
    var panel = panelRefs[side];
    var total = maxStamina[side];
    var percent = total > 0 ? (remaining / total) * 100 : 0;
    percent = Math.max(0, Math.min(100, percent));
    panel.fillEl.style.width = percent + '%';
    panel.staminaTextEl.textContent = remaining + ' / ' + total;
  }

  function resetArenaStamina() {
    ['player', 'opponent'].forEach(function (side) {
      var total = maxStamina[side];
      var panel = panelRefs[side];
      panel.fillEl.style.width = '100%';
      panel.staminaTextEl.textContent = total + ' / ' + total;
    });
  }

  function resetView() {
    candidatesEl.textContent = '';
    logEl.textContent = '';
    resultTextEl.textContent = '';
    resultEl.hidden = true;
    replayBtn.hidden = true;
    startBtn.hidden = true;
    startBtn.disabled = true;
    resetPanel('player');
    resetPanel('opponent');
  }

  function cancelSchedule() {
    schedule.runId += 1;
    if (schedule.timer !== null) {
      window.clearTimeout(schedule.timer);
      schedule.timer = null;
    }
  }

  function drawNewGameSeed() {
    var buffer = new Uint32Array(1);
    var seed;
    do {
      window.crypto.getRandomValues(buffer);
      seed = buffer[0];
    } while (lastSeed !== null && seed === lastSeed);
    lastSeed = seed;
    return seed;
  }

  function renderCandidates(candidates) {
    var fragment = document.createDocumentFragment();
    candidates.forEach(function (cricket, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'candidate-card';
      button.setAttribute('data-index', String(index));

      var icon = document.createElement('span');
      icon.className = 'cricket-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '🦗';

      var label = document.createElement('span');
      label.className = 'candidate-label';
      label.textContent = '候选 ' + (index + 1);

      var name = document.createElement('span');
      name.className = 'candidate-name';
      name.textContent = cricket.name;

      var stats = document.createElement('span');
      stats.className = 'candidate-stats';
      stats.textContent = STAT_KEYS.map(function (key) {
        return STAT_LABELS[key] + ' ' + cricket.stats[key];
      }).join(' · ');

      button.appendChild(icon);
      button.appendChild(label);
      button.appendChild(name);
      button.appendChild(stats);
      fragment.appendChild(button);
    });
    candidatesEl.appendChild(fragment);
  }

  function beginNewGame() {
    cancelSchedule();
    resetView();

    var seed = drawNewGameSeed();
    var streams = CORE.createGameSeeds(seed);
    var candidates = CORE.generateCandidates(streams.candidates, 3);

    game = {
      seed: seed,
      streams: streams,
      candidates: candidates,
      selectedIndex: -1,
      opponent: null,
      result: null
    };
    seedEl.textContent = formatSeed(seed);
    renderCandidates(candidates);
    state = 'SELECT';
  }

  function selectCandidate(index) {
    if (state !== 'SELECT' || !game) {
      return;
    }
    var cricket = game.candidates[index];
    if (!cricket) {
      return;
    }

    game.selectedIndex = index;
    game.opponent = CORE.generateOpponent(game.streams.opponent);
    game.result = null;

    showFighter('player', cricket);
    showFighter('opponent', game.opponent);

    var buttons = candidatesEl.querySelectorAll('.candidate-card');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].disabled = true;
      buttons[i].classList.toggle('selected', i === index);
    }

    startBtn.hidden = false;
    startBtn.disabled = false;
    replayBtn.hidden = true;
    resultEl.hidden = true;
    state = 'READY';
  }

  function appendLog(log) {
    var attackerLabel = log.attackerSide === 'player' ? '己方' : '对手';
    var defenderLabel = log.attackerSide === 'player' ? '对手' : '己方';
    var item = document.createElement('li');
    item.textContent = '第 ' + log.round + ' 回合 · ' + attackerLabel + '「' +
      log.attackerName + '」出手，造成 ' + log.damage + ' 点伤害；' +
      defenderLabel + '剩余体力 ' + log.defenderRemainingStamina;
    logEl.appendChild(item);
    logEl.scrollTop = logEl.scrollHeight;

    var defenderSide = log.attackerSide === 'player' ? 'opponent' : 'player';
    updateStaminaBar(defenderSide, log.defenderRemainingStamina);
  }

  function showResult(result) {
    var player = game.candidates[game.selectedIndex];
    var winnerSide = result.winnerSide;
    var winnerLabel = winnerSide === 'player' ? '己方' : '对手';
    var winnerName = winnerSide === 'player' ? player.name : game.opponent.name;

    resultTextEl.textContent = '胜者：' + winnerLabel + '「' + winnerName +
      '」｜总回合数：' + result.totalRounds;
    resultEl.hidden = false;
    replayBtn.hidden = false;
    startBtn.disabled = true;
    startBtn.hidden = true;
    state = 'RESULT';
  }

  function startReveal(result) {
    var runId = schedule.runId;
    var logs = result.logs;
    var shown = 0;
    var startTime = now();

    function step() {
      if (runId !== schedule.runId || state !== 'BATTLE') {
        return;
      }

      var elapsed = now() - startTime;
      var target = Math.min(logs.length, 1 + Math.floor(elapsed / REVEAL_INTERVAL_MS));
      while (shown < target) {
        appendLog(logs[shown]);
        shown += 1;
      }

      if (shown >= logs.length) {
        schedule.timer = null;
        showResult(result);
        return;
      }

      var delay = startTime + shown * REVEAL_INTERVAL_MS - now();
      if (delay < 0) {
        delay = 0;
      }
      schedule.timer = window.setTimeout(step, delay);
    }

    step();
  }

  function onStartBattle() {
    if (state !== 'READY' || !game || game.selectedIndex < 0 || !game.opponent) {
      return;
    }

    state = 'BATTLE';
    cancelSchedule();
    startBtn.disabled = true;
    resultEl.hidden = true;
    resultTextEl.textContent = '';
    replayBtn.hidden = true;
    logEl.textContent = '';
    resetArenaStamina();

    var player = game.candidates[game.selectedIndex];
    game.result = CORE.simulateBattle(player, game.opponent, game.streams.battle);
    startReveal(game.result);
  }

  function onReplay() {
    if (state !== 'RESULT') {
      return;
    }
    beginNewGame();
  }

  function onCandidateClick(event) {
    if (state !== 'SELECT') {
      return;
    }
    var target = event.target;
    var card = target && target.closest ? target.closest('.candidate-card') : null;
    if (!card || !candidatesEl.contains(card)) {
      return;
    }
    selectCandidate(Number(card.getAttribute('data-index')));
  }

  function init() {
    seedEl = byId('current-seed');
    candidatesEl = byId('candidate-list');
    startBtn = byId('start-battle');
    replayBtn = byId('replay');
    logEl = byId('battle-log');
    resultEl = byId('result');
    resultTextEl = byId('result-text');

    initPanel('player');
    initPanel('opponent');

    candidatesEl.addEventListener('click', onCandidateClick);
    startBtn.addEventListener('click', onStartBattle);
    replayBtn.addEventListener('click', onReplay);

    beginNewGame();
  }

  init();
})();
