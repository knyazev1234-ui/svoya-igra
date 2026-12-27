function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generatePressId() {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getCompactRoster() {
  return state.teams.slice(0, 12).map((t, idx) => ({
    idx,
    name: t.name || `Команда ${idx + 1}`,
    color: t.color || TEAM_PRESETS[idx % TEAM_PRESETS.length].color,
    cards: (t.cards || []).map(c => ({ title: c.title || c.shortTitle || 'Карточка', desc: c.desc || 'Описание эффекта отсутствует.', timing: c.timing || 'instant' }))
  }));
}

let buzzerState = { room: new URLSearchParams(location.search).get('room') || generateRoomCode(), presses: [], wrongTeams: [], seq: 0, isOpen: false };
let rosterCache = [];
let lastLinkStatus = 'Подключение…';
const seenPressIds = new Set();
function escapeBuzzerText(value) {
  const span = document.createElement('span');
  span.textContent = value;
  return span.innerHTML;
}
function saveBuzzerState() {
  renderBuzzerLiveBar();
  highlightFirstTeamCard();
  if (currentCell) updateVerdictPanelUI();
  syncTeamsRosterToPeers();
}
function closeBuzzing() {
  buzzerState.isOpen = false;
  syncTeamsRosterToPeers();
}
function recordTeamPress(idx, playerName = '') {
  if (isBuzzerModeActive()) return sendPress(playerName);
  if (!Number.isInteger(idx) || !state.teams[idx]) return;
  if (applyPressEntry({teamIdx: idx, playerName, pressId:generatePressId()})) saveBuzzerState();
}
function applyPressEntry(rawEntry) {
  if (!rawEntry) return false;

  const pressId = rawEntry.pressId || `${rawEntry.teamIdx}_${rawEntry._ts || Date.now()}`;
  if (seenPressIds.has(pressId)) return false;
  seenPressIds.add(pressId);
  if (seenPressIds.size > 2000) seenPressIds.clear();

  const parsed = parseInt(rawEntry.teamIdx, 10);
  const idx = isNaN(parsed) ? 0 : Math.max(0, Math.min(11, parsed));
  const team = ensureTeamSlotForIndex(idx);
  if (!team) return false;

  if (Array.isArray(buzzerState.wrongTeams) && buzzerState.wrongTeams.includes(idx)) return false;
  if (buzzerState.presses.some(p => p.teamIdx === idx)) return false;

  const nowPerf = performance.now();
  const nowEpoch = typeof rawEntry._ts === 'number' ? rawEntry._ts : Date.now();
  const firstEntry = buzzerState.presses[0];
  let deltaMs = 0;
  if (firstEntry) {
    if (typeof firstEntry._ts === 'number' && !isNaN(firstEntry._ts)) {
      deltaMs = Math.max(1, Math.round(nowEpoch - firstEntry._ts));
    } else if (typeof firstEntry._perf === 'number' && !isNaN(firstEntry._perf)) {
      deltaMs = Math.max(1, Math.round(nowPerf - firstEntry._perf));
    } else {
      deltaMs = 1;
    }
  }

  buzzerState.seq += 1;
  const entry = {
    pressId,
    order: buzzerState.seq,
    teamIdx: idx,
    teamName: team.name,
    color: team.color || '#ffd166',
    playerName: (rawEntry.playerName || '').trim(),
    deltaMs,
    timeLabel: rawEntry.timeLabel || new Date(nowEpoch).toLocaleTimeString('ru-RU', { hour12: false }),
    _perf: nowPerf,
    _ts: nowEpoch
  };

  buzzerState.presses.push(entry);
  buzzerState.presses.sort((a, b) => a.order - b.order);
  return true;
}
function ensureTeamSlotForIndex(idx) {
  if (!isBuzzerModeActive()) {
    while (state.teams.length <= idx && state.teams.length < 12) {
      state.teams.push(makeTeamSlot(state.teams.length));
    }
    if (state.teams[idx]) return state.teams[idx];
  }

  const cached = Array.isArray(rosterCache) ? rosterCache.find(r => Number(r.idx) === idx) : null;
  const preset = TEAM_PRESETS[idx % TEAM_PRESETS.length];
  return {
    id: idx,
    name: (cached && cached.name) || preset.name,
    score: 0,
    colorClass: preset.colorClass,
    color: (cached && cached.color) || preset.color
  };
}
function resetBuzzerRound(broadcast = true, resume = null) {
  buzzerState.seq = resume?.seq ?? 0;
  buzzerState.presses = (resume?.presses || []).map(p => ({ ...p }));
  buzzerState.wrongTeams = [...(resume?.wrongTeams || [])];
  seenPressIds.clear();
  for (const press of buzzerState.presses) {
    if (press.pressId) seenPressIds.add(press.pressId);
  }
  buzzerState.round = randomKey();
  buzzerState.isOpen = isQuestionReadyForBuzz() && !answerShown && (!resume || Boolean(resume.isOpen));
  saveBuzzerState();
}
function regenerateRoomCode() {
  stopNetwork();
  newRoom();
  resetBuzzerRound();
  initRoomStream();
  renderQrBuzzerModal();
}
function simulateRandomBuzz() {
  const available = state.teams
    .slice(0, 12)
    .map((_, i) => i)
    .filter(i => !buzzerState.presses.some(p => p.teamIdx === i));
  const pool = available.length ? available : state.teams.slice(0, 12).map((_, i) => i);
  if (!pool.length) return;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  recordTeamPress(pick, 'Тест');
}

function renderBuzzerLiveBar() {
  const bar = document.getElementById('buzzerLiveBar');
  const winnerEl = document.getElementById('buzzerWinnerBadge');
  const queueEl = document.getElementById('buzzerQueueList');
  if (!bar || !winnerEl || !queueEl) return;

  if (!buzzerState.presses.length) {
    bar.classList.remove('active');
    winnerEl.textContent = 'Ожидание нажатий...';
    queueEl.innerHTML = '';
    return;
  }

  bar.classList.add('active');
  const first = buzzerState.presses[0];
  const who = first.playerName ? `${first.teamName} (${first.playerName})` : first.teamName;
  const prefixLabel = first.order > 1 ? `🎤 ОТВЕЧАЕТ (#${first.order} в очереди):` : '🏆 ПЕРВЫЙ НАЖАЛ:';
  winnerEl.textContent = `${prefixLabel} ${who} • ${first.timeLabel}`;

  const frag = document.createDocumentFragment();
  buzzerState.presses.forEach((p, i) => {
    const chip = document.createElement('span');
    chip.className = `buzzer-queue-chip ${i === 0 ? 'first' : ''}`;
    const suffix = i === 0 ? 'ОТВЕЧАЕТ' : `+${p.deltaMs} мс`;
    const pName = p.playerName ? ` · ${p.playerName}` : '';
    chip.textContent = `#${p.order} ${p.teamName}${pName} (${suffix})`;
    frag.appendChild(chip);
  });
  queueEl.replaceChildren(frag);
}

function highlightFirstTeamCard() {
  const firstIdx = buzzerState.presses.length ? buzzerState.presses[0].teamIdx : -1;
  const cards = document.querySelectorAll('#scoreboard .team-card');
  cards.forEach((card, i) => {
    card.classList.toggle('buzzer-first', i === firstIdx);
  });
}



