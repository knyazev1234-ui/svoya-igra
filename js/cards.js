/* ================= СИСТЕМА КАРТОЧЕК («Карточки 2025.docx») ================= */
const CARDS_DECK_KEY = 'svoya_v4_cards_deck';
const WILDLING_DECK_KEY = 'svoya_v4_wildling_deck';
const ACTIVE_RENT_KEY = 'svoya_v4_active_rent';
const CARD_TYPES_KEY = 'svoya_v4_enabled_card_types';

const BASE_CARD_COST = 100;

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildInitialCardDeck(shuffled = true) {
  const deck = [];
  const pushN = (n, obj) => {
    for (let i = 0; i < n; i++) deck.push({ ...obj });
  };

  pushN(3, {
    id: 'swap_lowest',
    title: 'Дай-ка мне карточка',
    shortTitle: 'Дай-ка мне',
    timing: 'instant',
    desc: 'Поменяйтесь очками с командой противника с наименьшим количеством очков. Применяется сразу и в любом случае.'
  });

  pushN(3, {
    id: 'immunity',
    title: 'Карточка иммунитета',
    shortTitle: '🛡 Иммунитет',
    timing: 'hold',
    desc: 'Дает иммунитет к потере любого количества очков. Применяется в любое время на усмотрение команды.'
  });

  pushN(3, {
    id: 'rent',
    title: 'Карточка аренды',
    shortTitle: '🏠 Аренда',
    timing: 'instant',
    desc: 'Выбираете один столбец (тему) и каждый раз, когда команда противника правильно отвечает на вопрос из него, они должны отдать вам половину своих очков. Одновременно может действовать только одна такая карточка. При неправильном ответе команда противника теряет только половину очков, а вы ничего.'
  });

  pushN(3, {
    id: 'raid',
    title: 'Карточка налета',
    shortTitle: '⚔️ Налет',
    timing: 'hold',
    desc: 'Дает возможность украсть у противника до 600 очков. Для этого нужно выиграть у противника 3 раза в КНБЯС. Каждая победа приносит 200 очков. Если налетчики 3 раза проигрывают — они попадают в тюрьму.'
  });

  pushN(3, {
    id: 'jail',
    title: 'Карточка тюрьмы',
    shortTitle: '🔒 Тюрьма',
    timing: 'instant',
    desc: 'Ваша команда садится в тюрьму на 3 хода (вопроса). Вы не можете использовать карточки, кроме выхода из тюрьмы и подмены, а также получаете только половину от всех заработанных очков. Можно заплатить 600 очков и не садиться в тюрьму.'
  });

  pushN(3, {
    id: 'jail_free',
    title: 'Карточка выхода из тюрьмы',
    shortTitle: '🗝 Выход',
    timing: 'hold',
    desc: 'Ваша команда выходит из тюрьмы. Применяется в любое время на усмотрение команды.'
  });

  pushN(2, {
    id: 'jail_swap',
    title: 'Карточка подмены',
    shortTitle: '🔄 Подмена',
    timing: 'hold',
    desc: 'Если ваша команда в тюрьме, посадите туда другую команду. Применяется в любое время на усмотрение команды.'
  });

  pushN(3, {
    id: 'steal_card',
    title: 'Карточка кражи',
    shortTitle: '🕵️ Кража',
    timing: 'hold',
    desc: 'Не глядя украдите карточку у противника. Применяется в любое время на усмотрение команды.'
  });

  pushN(3, {
    id: 'winter_coming',
    title: 'Зима близко',
    shortTitle: '❄️ Зима близко',
    timing: 'instant',
    desc: 'Положите эту карточку обратно в колоду, перетасуйте ее и вытащите новую. Применяется сразу и в любом случае.'
  });

  pushN(3, {
    id: 'summer_end',
    title: 'Последние дни лета',
    shortTitle: '☀️ Дни лета',
    timing: 'instant',
    desc: 'Ничего не происходит. Применяется сразу и в любом случае.'
  });

  [1500, 1000, 500].forEach(power => {
    deck.push({
      id: 'wildlings',
      power,
      title: `Нашествие одичалых (${power})`,
      shortTitle: `🐺 Одичалые ${power}`,
      timing: 'instant',
      desc: `Одичалые нападают на все команды с силой ${power} очков. Чтобы отбиться, все команды должны скинуться очками в сумме не меньше ${power}. Если отбиваются — высшая ставка награждается. Если нет — низшая ставка наказывается.`
    });
  });

  [200, 300, 400, 500, 600].forEach(val => {
    deck.push({
      id: 'plus',
      value: val,
      title: `Карточка плюса (+${val})`,
      shortTitle: `+${val}`,
      timing: 'instant',
      desc: `Получите +${val} очков. Применяется сразу и в любом случае.`
    });
  });

  [200, 300, 400, 500, 600].forEach(val => {
    deck.push({
      id: 'minus',
      value: val,
      title: `Карточка минуса (-${val})`,
      shortTitle: `-${val}`,
      timing: 'instant',
      desc: `Получите -${val} очков. Применяется сразу и в любом случае.`
    });
  });

  pushN(2, {
    id: 'penis',
    title: 'Пенисная карта',
    shortTitle: '📏 -1 см',
    timing: 'instant',
    desc: 'Ваш пенис уменьшается на 1 см. Если у вас нет пениса, возьмите другую карту. Применяется сразу и в любом случае.'
  });

  pushN(2, {
    id: 'death_finger',
    title: 'Палец смерти',
    shortTitle: '👉 Палец смерти',
    timing: 'instant',
    desc: 'Ткни своего соперника. Применяется сразу и в любом случае.'
  });

  pushN(2, {
    id: 'betrayal',
    title: 'Карточка предательства',
    shortTitle: '🗡 Предательство',
    timing: 'instant',
    desc: 'Вы выбираете игрока из другой команды и меняетесь с ним местами, забирая с собой 600 очков. Применяется сразу и в любом случае.'
  });

  pushN(2, {
    id: 'exchange',
    title: 'Карточка обмена',
    shortTitle: '🤝 Обмен',
    timing: 'instant',
    desc: 'Вы выбираете игрока из другой команды, и он переходит к вам, заменяя собой второго игрока. Вы обязаны заплатить команде противника 600 очков. Применяется сразу и в любом случае.'
  });

  return shuffled ? shuffleArray(deck) : deck;
}

function buildInitialWildlingDeck() {
  const w = [];
  const pushN = (n, obj) => {
    for (let i = 0; i < n; i++) w.push({ ...obj });
  };
  pushN(2, {
    id: 'free_vs_triple',
    winText: 'Высшая ставка: бесплатно возьмите карту.',
    loseText: 'Низшая ставка: следующую карту возьмите за тройную стоимость (300 очков).'
  });
  pushN(2, {
    id: 'nothing',
    winText: 'Высшая ставка: не награждается.',
    loseText: 'Низшая ставка: не награждается.'
  });
  pushN(2, {
    id: 'refund_vs_15x',
    winText: 'Высшая ставка: все, что вы поставили, возвращается к вам.',
    loseText: 'Низшая ставка: теряет в 1.5 раза больше очков (при ставке 0 теряет количество очков, равное силе одичалых).'
  });
  pushN(2, {
    id: 'jail_other_vs_self',
    winText: 'Высшая ставка: посадите в тюрьму любую команду.',
    loseText: 'Низшая ставка: команда садится в тюрьму.'
  });
  return shuffleArray(w);
}

// Keep the effect IDs unchanged, but give each score denomination its own manager entry.
function getCardTypeKey(card) {
  if (card.id === 'wildlings') return 'wildlings_' + card.power;
  return card.id === 'plus' || card.id === 'minus' ? `${card.id}_${card.value}` : card.id;
}

let wildlingDeck = safeJsonParse(WILDLING_DECK_KEY, null) || buildInitialWildlingDeck();
let activeRent = safeJsonParse(ACTIVE_RENT_KEY, null);
const CARD_TYPE_CATALOG = (() => {
  const grouped = new Map();
  buildInitialCardDeck(false).forEach(card => {
    const id = getCardTypeKey(card);
    if (!grouped.has(id)) grouped.set(id, { id, template: card, title: card.title, desc: card.desc || '', count: 0 });
    grouped.get(id).count += 1;
    if (!grouped.get(id).desc && card.desc) grouped.get(id).desc = card.desc;
  });
  return [...grouped.values()];
})();
let enabledCardTypes = safeJsonParse(CARD_TYPES_KEY, null);
if (!Array.isArray(enabledCardTypes)) {
  enabledCardTypes = CARD_TYPE_CATALOG.map(x => x.id);
} else {
  // A previously enabled plus/minus group enables all its denominations.
  enabledCardTypes = CARD_TYPE_CATALOG.filter(type =>
    enabledCardTypes.includes(type.id) ||
    (type.id.startsWith('wildlings_') && enabledCardTypes.includes('wildlings')) ||
    (type.id.startsWith('plus_') && enabledCardTypes.includes('plus')) ||
    (type.id.startsWith('minus_') && enabledCardTypes.includes('minus'))
  ).map(type => type.id);
}

const CARD_COUNTS_KEY = 'svoya_v4_card_counts';
const savedCounts = safeJsonParse(CARD_COUNTS_KEY, {});
const cardCounts = Object.fromEntries(CARD_TYPE_CATALOG.map(type => {
  const count = savedCounts?.[type.id];
  return [type.id, Number.isInteger(count) && count >= 1 && count <= 999 ? count : type.count];
}));

const savedCardDeck = safeJsonParse(CARDS_DECK_KEY, null);
let cardDeck = Array.isArray(savedCardDeck) ? savedCardDeck : getConfiguredCardDeck();

// Add only the two genuinely new cards to older saved decks once, without
// restoring already drawn cards or changing team inventories and card settings.
try {
  const key = 'svoya_v4_score_cards_20261227_v1';
  if (!localStorage.getItem(key)) {
    if (Array.isArray(savedCardDeck)) {
      for (const card of buildInitialCardDeck()) {
        if (!['plus_200', 'minus_200'].includes(getCardTypeKey(card))) continue;
        if (!enabledCardTypes.includes(getCardTypeKey(card))) continue;
        if (!cardDeck.some(existing => getCardTypeKey(existing) === getCardTypeKey(card))) {
          cardDeck.splice(Math.floor(Math.random() * (cardDeck.length + 1)), 0, card);
        }
      }
      localStorage.setItem(CARDS_DECK_KEY, JSON.stringify(cardDeck));
    }
    localStorage.setItem(CARD_TYPES_KEY, JSON.stringify(enabledCardTypes));
    localStorage.setItem(key, '1');
  }
} catch (e) { console.warn('Карточки: не удалось сохранить обновление колоды', e); }

function saveCardSystemState() {
  try {
    localStorage.setItem(CARD_COUNTS_KEY, JSON.stringify(cardCounts));
    localStorage.setItem(CARDS_DECK_KEY, JSON.stringify(cardDeck));
    localStorage.setItem(WILDLING_DECK_KEY, JSON.stringify(wildlingDeck));
    localStorage.setItem(ACTIVE_RENT_KEY, JSON.stringify(activeRent));
    localStorage.setItem(CARD_TYPES_KEY, JSON.stringify(enabledCardTypes));
  } catch (e) {}
  updateDeckCountBadge();
}

function updateDeckCountBadge() {
  const el = document.getElementById('deckCountBadge');
  if (el) el.textContent = String(cardDeck.length);
}

function getConfiguredCardDeck() {
  const deck = [];
  for (const {id, template} of CARD_TYPE_CATALOG) {
    if (!enabledCardTypes.includes(id)) continue;
    for (let i=0; i<cardCounts[id]; i++) deck.push({...template});
  }
  return shuffleArray(deck);
}

function openCardManager() {
  renderCardManager();
  document.getElementById('cardManagerModal')?.classList.add('active');
}

function closeCardManager() {
  document.getElementById('cardManagerModal')?.classList.remove('active');
}

function renderCardManager() {
  const list = document.getElementById('cardManagerList');
  if (!list) return;
  list.innerHTML = '';
  CARD_TYPE_CATALOG.forEach(type => {
    const row = document.createElement('div');
    row.className = 'card-manager-row';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = type.id;
    checkbox.checked = enabledCardTypes.includes(type.id);
    checkbox.dataset.cardType = type.id;
    checkbox.id = 'card-type-' + type.id;
    const info = document.createElement('label');
    info.htmlFor = checkbox.id;
    info.className = 'card-manager-info';
    const title = document.createElement('strong');
    title.textContent = type.title;
    const desc = document.createElement('small');
    desc.textContent = type.desc || 'Эффект карточки описан на самой карточке.';
    info.append(title, desc);
    const controls = document.createElement('div');
    controls.className = 'card-quantity';
    const count = document.createElement('input');
    count.type = 'number';
    count.inputMode = 'numeric';
    count.min = '1';
    count.max = '999';
    count.step = '1';
    count.value = String(cardCounts[type.id]);
    count.dataset.quantity = type.id;
    count.setAttribute('aria-label', 'Количество — ' + type.title);
    function stepButton(delta) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-secondary';
      btn.textContent = delta < 0 ? '−' : '+';
      btn.setAttribute('aria-label', (delta < 0 ? 'Уменьшить — ' : 'Увеличить — ') + type.title);
      btn.onclick = () => {
        count.value = String(Math.min(999, Math.max(1, (Math.trunc(Number(count.value)) || 0) + delta)));
        refreshCardManager();
      };
      return btn;
    }
    count.oninput = checkbox.onchange = refreshCardManager;
    controls.append(stepButton(-1), count, stepButton(1));
    row.append(checkbox, info, controls);
    list.appendChild(row);
  });
  refreshCardManager();
}

function refreshCardManager() {
  let total = 0;
  let invalid = null;
  const chosen = [];
  const counts = {};
  for (const row of document.querySelectorAll('#cardManagerList .card-manager-row')) {
    const checkbox = row.querySelector('[data-card-type]');
    const count = row.querySelector('[data-quantity]');
    const n = Number(count.value);
    const valid = Number.isInteger(n) && n >= 1 && n <= 999;
    const id = checkbox.dataset.cardType;
    if (valid) counts[id] = n;
    count.disabled = !checkbox.checked;
    count.setAttribute('aria-invalid', String(checkbox.checked && !valid));
    row.querySelectorAll('button').forEach((btn,i)=>{
      btn.disabled = !checkbox.checked || (valid && n === (i ? 999 : 1));
    });
    if (!checkbox.checked) continue;
    chosen.push(id);
    if (!valid) invalid ||= count;
    else total += n;
  }
  document.getElementById('cardManagerTotal').textContent = invalid
    ? 'Укажите целое число от 1 до 999' : 'Карт в наборе — ' + total;
  return {chosen, counts, invalid};
}

function setAllCardTypes(enabled) {
  document.querySelectorAll('#cardManagerList input[data-card-type]').forEach(input => { input.checked = enabled; });
  refreshCardManager();
}

function applyCardManager() {
  const {chosen, counts, invalid} = refreshCardManager();
  if (invalid) {
    invalid.focus();
    return;
  }
  if (!chosen.length) {
    alert('Оставьте включённой хотя бы одну карточку.');
    return;
  }
  if (chosen.length === 1 && chosen[0] === 'winter_coming') {
    alert('Для «Зима близко» нужна хотя бы одна другая карточка для повторного вытягивания.');
    return;
  }
  Object.assign(cardCounts, counts);
  enabledCardTypes = chosen;
  cardDeck = getConfiguredCardDeck();
  saveCardSystemState();
  closeCardManager();
  renderScoreboard();
  alert(`Набор обновлён. В колоде ${cardDeck.length} карточек.`);
}

function openTeamInventory(teamIdx) {
  const team = state.teams[teamIdx];
  if (!team) return;
  ensureTeamCardFields(team);
  document.getElementById('teamInventoryTitle').textContent = `🎴 Карточки команды «${team.name}»`;
  const content = document.getElementById('teamInventoryContent');
  content.innerHTML = '';
  if (!team.cards.length) {
    const empty = document.createElement('p');
    empty.className = 'card-inventory-empty';
    empty.textContent = 'У команды пока нет сохранённых карточек.';
    content.appendChild(empty);
  } else {
    team.cards.forEach((card, idx) => {
      const item = document.createElement('article');
      item.className = 'team-inventory-item';
      const title = document.createElement('strong');
      title.textContent = card.title || card.shortTitle || 'Карточка';
      const desc = document.createElement('p');
      desc.textContent = card.desc || 'Описание эффекта отсутствует.';
      const tag = document.createElement('span');
      tag.className = 'team-inventory-tag';
      tag.textContent = card.timing === 'hold' ? 'Можно применить позже' : 'Мгновенная карточка';
      item.append(title, tag, desc);
      content.appendChild(item);
    });
  }
  document.getElementById('teamInventoryModal')?.classList.add('active');
}

function closeTeamInventory() {
  document.getElementById('teamInventoryModal')?.classList.remove('active');
}

function resetCardSystemForNewGame() {
  stopWildRound();
  immunityQueue.length = 0;
  pendingImmunityDecision = null;
  document.getElementById("immunityModal")?.classList.remove("active");
  state.teams.forEach(team => {
    ensureTeamCardFields(team);
    team.cards = [];
    team.jailTurns = 0;
    team.immunityActive = false;
    team.nextCardCostMult = 1;
    team.freeCardAvailable = false;
  });
  cardDeck = getConfiguredCardDeck();
  wildlingDeck = buildInitialWildlingDeck();
  activeRent = null;
  saveCardSystemState();
  saveState(true);
}

function resetCardDeck() {
  if (confirm('Перетасовать и восстановить полную колоду карточек?')) {
    cardDeck = getConfiguredCardDeck();
    wildlingDeck = buildInitialWildlingDeck();
    activeRent = null;
    saveCardSystemState();
    renderScoreboard();
  }
}

function ensureTeamCardFields(team) {
  if (!Array.isArray(team.cards)) team.cards = [];
  if (typeof team.jailTurns !== 'number') team.jailTurns = 0;
  if (typeof team.immunityActive !== 'boolean') team.immunityActive = false;
  if (typeof team.nextCardCostMult !== 'number') team.nextCardCostMult = 1;
  if (typeof team.freeCardAvailable !== 'boolean') team.freeCardAvailable = false;
}

function getNextCardCost(team) {
  ensureTeamCardFields(team);
  if (team.freeCardAvailable) return 0;
  return BASE_CARD_COST * (team.nextCardCostMult === 3 ? 3 : 1);
}

let pendingImmunityDecision = null;
const immunityQueue = [];

function hasUsableImmunity(team) {
  return team.immunityActive || (Array.isArray(team.cards) && team.cards.some(c => c.id === 'immunity'));
}

function nextImmunityDecision() {
  pendingImmunityDecision = null;
  document.getElementById('immunityModal')?.classList.remove('active');
  while (immunityQueue.length) {
    const next = immunityQueue.shift();
    const team = state.teams[next.teamIdx];
    if (!team) continue;
    if (!hasUsableImmunity(team)) {
      applyScoreDeltaWithRules(next.teamIdx, next.delta, {...next.options, ignoreImmunity: true});
      continue;
    }
    pendingImmunityDecision = next;
    openImmunityModal(next.teamIdx, next.delta);
    break;
  }
}

function openImmunityModal(teamIdx, delta) {
  const team = state.teams[teamIdx];
  const modal = document.getElementById('immunityModal');
  const message = document.getElementById('immunityMessage');
  if (!team || !modal || !message) return;
  message.textContent = `Команда «${team.name}» должна потерять ${Math.abs(delta)} очков. Хотите использовать карточку иммунитета?`;
  modal.classList.add('active');
}

function resolveImmunityDecision(useImmunity) {
  const pending = pendingImmunityDecision;
  if (!pending) return;
  const team = state.teams[pending.teamIdx];
  if (!team) { nextImmunityDecision(); return; }
  if (useImmunity && hasUsableImmunity(team)) {
    if (team.immunityActive) team.immunityActive = false;
    else team.cards.splice(team.cards.findIndex(c => c.id === 'immunity'), 1);
    saveState(true);
    syncTeamsRosterToPeers();
    renderScoreboard();
  } else {
    applyScoreDeltaWithRules(pending.teamIdx, pending.delta, { ...pending.options, ignoreImmunity: true });
  }
  nextImmunityDecision();
}

function applyScoreDeltaWithRules(teamIdx, delta, options = {}) {
  const team = state.teams[teamIdx];
  if (!team) return 0;
  ensureTeamCardFields(team);
  let d = Number(delta) || 0;

  if (d < 0 && !options.ignoreImmunity && hasUsableImmunity(team)) {
    immunityQueue.push({ teamIdx, delta: d, options: { ...options } });
    if (!pendingImmunityDecision) nextImmunityDecision();
    return 0;
  }

  if (d > 0 && !options.ignoreJailHalf && team.jailTurns > 0) {
    d = Math.round(d / 2);
  }

  team.score += d;
  saveState();
  updateTeamScoreDom(teamIdx, team.score);
  return d;
}

function drawRawCard() {
  if (!cardDeck.length) {
    cardDeck = getConfiguredCardDeck();
  }
  const card = cardDeck.shift();
  saveCardSystemState();
  return card;
}

function drawWildlingOutcomeCard() {
  if (!wildlingDeck.length) {
    wildlingDeck = buildInitialWildlingDeck();
  }
  const wc = wildlingDeck.shift();
  saveCardSystemState();
  return wc;
}

function closeCardModal() {
  stopWildRound();
  document.getElementById('cardModal').classList.remove('active');
  renderScoreboard();
}

function drawCardForTeam(teamIdx, isFreeOverride = false) {
  const team = state.teams[teamIdx];
  if (!team) return;
  ensureTeamCardFields(team);

  if (!isFreeOverride) {
    const cost = getNextCardCost(team);
    if (team.freeCardAvailable) {
      team.freeCardAvailable = false;
    } else {
      applyScoreDeltaWithRules(teamIdx, -cost);
      if (team.nextCardCostMult === 3) team.nextCardCostMult = 1;
    }
    saveState(true);
    updateTeamScoreDom(teamIdx, team.score);
  }

  const card = drawRawCard();
  presentDrawnCard(teamIdx, card);
}

function presentDrawnCard(teamIdx, card) {
  stopWildRound();
  const team = state.teams[teamIdx];
  if (!team || !card) return;
  ensureTeamCardFields(team);

  const modal = document.getElementById('cardModal');
  document.getElementById('cmHeader').textContent = `🃏 ${team.name} — вытянутая карточка`;
  document.getElementById('cmTitle').textContent = card.title;
  document.getElementById('cmDesc').textContent = card.desc;
  document.getElementById('cmTag').textContent = card.timing === 'hold'
    ? 'Можно сохранить и применить в любой момент'
    : 'Применяется сразу и в любом случае';

  const area = document.getElementById('cmActionArea');
  const footer = document.getElementById('cmFooter');
  area.innerHTML = '';
  footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';

  if (card.timing === 'hold') {
    team.cards.push(card);
    saveState(true);
    syncTeamsRosterToPeers();
    area.innerHTML = `<div style="text-align:center; color:#06d6a0; font-weight:700;">✓ Карточка добавлена в инвентарь команды «${team.name}»!</div>`;
    footer.innerHTML = `
      <button class="btn-gold" onclick="useInventoryCard(${teamIdx}, ${team.cards.length - 1})">Применить сейчас</button>
      <button class="btn-primary" onclick="closeCardModal()">Сохранить</button>
    `;
    renderScoreboard();
    modal.classList.add('active');
    return;
  }

  if (card.id === 'swap_lowest') {
    let lowestIdx = -1;
    let lowestScore = Infinity;
    state.teams.forEach((t, i) => {
      if (i !== teamIdx && t.score < lowestScore) {
        lowestScore = t.score;
        lowestIdx = i;
      }
    });
    if (lowestIdx === -1) {
      area.innerHTML = '<div style="text-align:center;">Нет других команд для обмена очками.</div>';
    } else {
      const other = state.teams[lowestIdx];
      const myOld = team.score;
      const otherOld = other.score;
      applyScoreDeltaWithRules(teamIdx, otherOld - myOld, {ignoreJailHalf: true});
      applyScoreDeltaWithRules(lowestIdx, myOld - otherOld, {ignoreJailHalf: true});
      saveState(true);
      area.innerHTML = `<div style="text-align:center; color:var(--accent-gold); font-weight:700;">
        🔄 Обмен очками с командой «${other.name}»: изменение очков учитывает решение об иммунитете.
      </div>`;
    }
  } else if (card.id === 'plus') {
    const added = applyScoreDeltaWithRules(teamIdx, card.value);
    area.innerHTML = `<div style="text-align:center; color:#06d6a0; font-weight:800;">
      +${added} очков начислено команде «${team.name}»!` +
      (added !== card.value ? ' (половина из-за тюрьмы)' : '') + `</div>`;
  } else if (card.id === 'minus') {
    const lost = applyScoreDeltaWithRules(teamIdx, -card.value);
    area.innerHTML = `<div style="text-align:center; color:#ff6b6b; font-weight:800;">
      ${lost === 0 ? 'Потеря очков ожидает решения об иммунитете.' : `${lost} очков списано у команды «${team.name}».`}
    </div>`;
  } else if (card.id === 'winter_coming') {
    area.innerHTML = '<div style="text-align:center;">Карточка возвращается в колоду, колода перетасовывается...</div>';
    footer.innerHTML = `<button class="btn-gold" onclick="winterReshuffleAndDraw(${teamIdx})">Перетасовать и взять новую</button>`;
  } else if (card.id === 'summer_end') {
    area.innerHTML = '<div style="text-align:center; color:var(--accent-cyan);">☀️ Спокойный день — ничего не происходит.</div>';
  } else if (card.id === 'death_finger') {
    area.innerHTML = '<div style="text-align:center; font-weight:700;">👉 Ткните пальцем в своего соперника!</div>';
  } else if (card.id === 'penis') {
    area.innerHTML = '<div style="text-align:center;">Если у команды нет пениса — можно бесплатно взять другую карту.</div>';
    footer.innerHTML = `
      <button class="btn-gold" onclick="drawCardForTeam(${teamIdx}, true)">Взять другую карту</button>
      <button class="btn-primary" onclick="closeCardModal()">Оставить (-1 см)</button>
    `;
  } else if (card.id === 'jail') {
    area.innerHTML = '<div style="text-align:center;">Выберите действие для команды:</div>';
    const btnWrap = document.createElement('div');
    btnWrap.style.cssText = 'display:flex; gap:8px; justify-content:center; flex-wrap:wrap;';
    const payBtn = document.createElement('button');
    payBtn.className = 'btn-gold';
    payBtn.textContent = 'Заплатить 600 очков и не садиться';
    payBtn.onclick = () => {
      applyScoreDeltaWithRules(teamIdx, -600);
      closeCardModal();
    };
    const goBtn = document.createElement('button');
    goBtn.className = 'btn-danger';
    goBtn.textContent = 'Сесть в тюрьму на 3 хода';
    goBtn.onclick = () => {
      team.jailTurns = 3;
      saveState(true);
      closeCardModal();
    };
    btnWrap.append(payBtn, goBtn);
    area.appendChild(btnWrap);
    footer.innerHTML = '';
  } else if (card.id === 'rent') {
    area.innerHTML = '<div style="text-align:center; font-weight:700;">Выберите тему (столбец), которую арендует команда:</div>';
    const topicGrid = document.createElement('div');
    topicGrid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:6px;';
    state.topics.forEach((t, tIdx) => {
      const b = document.createElement('button');
      b.className = 'btn-primary';
      b.textContent = t.title;
      b.onclick = () => {
        activeRent = { ownerIdx: teamIdx, topicIdx: tIdx };
        saveCardSystemState();
        renderBoard();
        renderScoreboard();
        closeCardModal();
      };
      topicGrid.appendChild(b);
    });
    area.appendChild(topicGrid);
    footer.innerHTML = '';
  } else if (card.id === 'betrayal') {
    renderTargetTeamTransferUI(area, teamIdx, 'Выберите команду соперника (вы меняетесь местами и забираете 600 очков):', (targetIdx) => {
      applyScoreDeltaWithRules(targetIdx, -600);
      applyScoreDeltaWithRules(teamIdx, 600);
      closeCardModal();
    });
    footer.innerHTML = '<button class="btn-secondary" onclick="closeCardModal()">Закрыть</button>';
  } else if (card.id === 'exchange') {
    renderTargetTeamTransferUI(area, teamIdx, 'Выберите команду соперника (вы обязаны заплатить им 600 очков):', (targetIdx) => {
      applyScoreDeltaWithRules(teamIdx, -600);
      applyScoreDeltaWithRules(targetIdx, 600);
      closeCardModal();
    });
    footer.innerHTML = '<button class="btn-secondary" onclick="closeCardModal()">Закрыть</button>';
  } else if (card.id === 'wildlings') {
    renderWildlingsUI(area, footer, card.power || 1000);
  }

  renderScoreboard();
  modal.classList.add('active');
}

function winterReshuffleAndDraw(teamIdx) {
  cardDeck.push({
    id: 'winter_coming',
    title: 'Зима близко',
    shortTitle: '❄️ Зима близко',
    timing: 'instant',
    desc: 'Положите эту карточку обратно в колоду, перетасуйте ее и вытащите новую. Применяется сразу и в любом случае.'
  });
  // If only redraws remain, replenish the configured deck before drawing again.
  if (cardDeck.every(c => c.id === 'winter_coming')) cardDeck = getConfiguredCardDeck();
  cardDeck = shuffleArray(cardDeck);
  const next = cardDeck.findIndex(c => c.id !== 'winter_coming');
  if (next < 0) {
    alert('Добавьте в колоду другой тип карточек.');
    closeCardModal();
    return;
  }
  [cardDeck[0], cardDeck[next]] = [cardDeck[next], cardDeck[0]];
  saveCardSystemState();
  drawCardForTeam(teamIdx, true);
}

function renderTargetTeamTransferUI(container, myIdx, promptText, onPick) {
  const p = document.createElement('div');
  p.style.cssText = 'text-align:center; font-weight:700; margin-bottom:4px;';
  p.textContent = promptText;
  container.appendChild(p);
  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:6px;';
  state.teams.forEach((t, idx) => {
    if (idx === myIdx) return;
    const btn = document.createElement('button');
    btn.className = 'btn-gold';
    btn.textContent = `${t.name} (${t.score})`;
    btn.onclick = () => onPick(idx);
    grid.appendChild(btn);
  });
  container.appendChild(grid);
}

let wildRound = null;
let wildPhone = null;

function wildNode(tag, text, cls = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  if (tag === 'button') el.type = 'button';
  return el;
}

function validWildBid(n) {
  return Number.isSafeInteger(n) && n >= 0 && n <= Math.floor(Number.MAX_SAFE_INTEGER / MAX_TEAMS);
}

function stopWildRound() {
  if (!wildRound) return;
  const round = wildRound;
  wildRound = null;
  clearInterval(round.timer);
  round.bids.forEach((_,idx)=>snapshot(idx));
}

function receiveWildBid(idx,msg) {
  const round = wildRound;
  if (!round || round.id !== msg.id || !state.teams[idx] ||
      !Number.isInteger(idx) || idx < 0 || idx >= round.bids.length || !validWildBid(msg.amount)) return;
  if (round.bids[idx] === null) {
    round.bids[idx] = msg.amount;
    round.paint();
  }
  snapshot(idx);
}

function showWildPhone(data) {
  if (wildPhone && wildPhone.id !== data?.id) {
    clearInterval(wildPhone.timer);
    wildPhone.box.remove();
    wildPhone = null;
  }
  if (!data) return;
  if (!wildPhone) {
    const box = wildNode('div','','wild-phone');
    const form = wildNode('form','','wild-form');
    const team = wildNode('strong','');
    const input = wildNode('input','','form-control');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = '0';
    input.step = '1';
    input.required = true;
    input.placeholder = 'Сколько очков внести?';
    input.setAttribute('aria-label','Взнос команды в очках');
    const send = wildNode('button','Внести очки','btn-primary');
    send.type = 'submit';
    const note = wildNode('div','Можно внести 0. Изменить ставку после отправки нельзя.');
    note.setAttribute('aria-live','polite');
    form.append(wildNode('strong','🐺 Нашествие одичалых','wild-title'),
      wildNode('div','Всем командам нужно собрать '+data.power+' очков'),team,input,send,note);
    box.append(form);
    document.getElementById('mobileBuzzerScreen').append(box);
    const ui = wildPhone = {box,id:data.id,team,input,send,note};
    function transmit() {
      if (ui.pending && phoneReady) publish(getCurrentMobileTeamIdx(),ui.pending);
    }
    form.onsubmit = e => {
      e.preventDefault();
      if (wildPhone !== ui || input.disabled) return;
      const amount = input.valueAsNumber;
      if (!validWildBid(amount)) {
        note.textContent = 'Введите целое число от нуля.';
        return;
      }
      ui.pending = {type:'wildBid',device,id:ui.id,amount};
      input.disabled = send.disabled = true;
      note.textContent = 'Отправляем ставку…';
      transmit();
    };
    ui.timer = setInterval(()=>{
      if (Date.now()-lastReply>9500) return showWildPhone(null);
      transmit();
    },600);
  }
  const ui = wildPhone;
  ui.team.textContent = data.name+' · Счёт '+data.score;
  if (data.bid != null) {
    ui.pending = null;
    ui.input.disabled = ui.send.disabled = true;
    ui.input.value = String(data.bid);
    ui.send.textContent = '✓ Ставка принята';
    ui.note.textContent = 'Ждём розыгрыша. Очки спишутся при подведении итогов.';
  }
}

function renderWildlingsUI(area, footer, power) {
  stopWildRound();
  const bids = state.teams.map(()=>null);
  const info = wildNode('strong','','wild-title');
  const rows = state.teams.map(t=>{
    const row = wildNode('div','','wild-row');
    const status = wildNode('span','');
    row.append(wildNode('strong',t.name),status);
    return {row,status};
  });
  area.append(info,...rows.map(r=>r.row));
  const resolveBtn = wildNode('button','⚔️ Разыграть нашествие','btn-danger');
  const skip = wildNode('button','Завершить без остальных','btn-secondary');
  const confirmZero = wildNode('button','Засчитать 0 не ответившим','btn-danger');
  const cancel = wildNode('button','Подождать','btn-secondary');
  let confirming = false;
  const round = wildRound = {
    id:randomKey(), bids,
    view(idx) {
      const t=state.teams[idx];
      if (t && idx < bids.length) return {id:this.id,power,bid:bids[idx],name:t.name,score:t.score};
    },
    paint() {
      const missing = bids.filter(v=>v===null).length;
      info.textContent = 'Ставки с телефонов · '+(bids.length-missing)+' из '+bids.length;
      rows.forEach(({status},idx)=>{
        const online = [...links.values()].some(l=>l.idx===idx && l.wildBid && Date.now()-l.seen<7000);
        status.textContent = bids[idx]!=null ? '✓ Принято' : online ? 'Ждём ставку' : 'Подключите или обновите пульт';
      });
      resolveBtn.disabled = missing>0;
      skip.hidden = !missing || confirming;
      confirmZero.hidden = cancel.hidden = !missing || !confirming;
    }
  };
  skip.onclick = ()=>{confirming=true;round.paint();};
  cancel.onclick = ()=>{confirming=false;round.paint();};
  confirmZero.onclick = ()=>{
    if (wildRound!==round || !confirming) return;
    bids.forEach((v,i)=>{if (v===null) bids[i]=0;});
    round.paint();
    bids.forEach((_,i)=>snapshot(i));
  };
  round.paint();
  round.timer=setInterval(round.paint,1000);
  bids.forEach((_,idx)=>snapshot(idx));
  resolveBtn.onclick = () => {
    if (wildRound!==round || bids.includes(null)) return;
    stopWildRound();
    const total = bids.reduce((a, b) => a + b, 0);
    const defended = total >= power;
    const outcome = drawWildlingOutcomeCard();

    bids.forEach((b, idx) => {
      if (b > 0) applyScoreDeltaWithRules(idx, -b);
    });

    const maxBid = Math.max(...bids);
    const minBid = Math.min(...bids);
    const winners = bids.map((b, i) => (b === maxBid ? i : -1)).filter(i => i !== -1);
    const losers = bids.map((b, i) => (b === minBid ? i : -1)).filter(i => i !== -1);

    let resultHtml = `<div style="text-align:center; font-weight:800; color:${defended ? '#06d6a0' : '#ff6b6b'};">
      ${defended ? `✅ Отбились! (собрано ${total} из ${power})` : `❌ Проигрыш! (собрано ${total} из ${power})`}
    </div>
    <div style="text-align:center; margin-top:6px; font-weight:700; color:var(--accent-gold);">
      ${defended ? outcome.winText : outcome.loseText}
    </div>`;

    if (defended) {
      if (outcome.id === 'free_vs_triple') {
        winners.forEach(i => { state.teams[i].freeCardAvailable = true; });
      } else if (outcome.id === 'refund_vs_15x') {
        winners.forEach(i => { applyScoreDeltaWithRules(i, bids[i], { ignoreJailHalf: true }); });
      } else if (outcome.id === 'jail_other_vs_self') {
        resultHtml += `<div style="text-align:center; font-size:0.85rem; margin-top:4px;">Высшая ставка (${winners.map(i => state.teams[i].name).join(', ')}): выберите команду для посадки в тюрьму ниже.</div>`;
      }
    } else {
      if (outcome.id === 'free_vs_triple') {
        losers.forEach(i => { state.teams[i].nextCardCostMult = 3; });
      } else if (outcome.id === 'refund_vs_15x') {
        losers.forEach(i => {
          const extra = bids[i] === 0 ? power : Math.round(bids[i] * 0.5);
          applyScoreDeltaWithRules(i, -extra);
        });
      } else if (outcome.id === 'jail_other_vs_self') {
        losers.forEach(i => { state.teams[i].jailTurns = 3; });
      }
    }

    saveState(true);
    renderScoreboard();
    area.innerHTML = resultHtml;
    rows.forEach(({row,status},i)=>{
      status.textContent = String(bids[i])+' очк.';
      area.append(row);
    });

    if (defended && outcome.id === 'jail_other_vs_self') {
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:6px; margin-top:8px;';
      state.teams.forEach((t, idx) => {
        const b = document.createElement('button');
        b.className = 'btn-danger';
        b.textContent = `В тюрьму: ${t.name}`;
        b.onclick = () => {
          t.jailTurns = 3;
          saveState(true);
          closeCardModal();
        };
        grid.appendChild(b);
      });
      area.appendChild(grid);
    }

    footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';
  };

  footer.innerHTML = '';
  footer.append(skip, cancel, confirmZero, resolveBtn);
}

function useInventoryCard(teamIdx, cardIdx) {
  const team = state.teams[teamIdx];
  if (!team || !team.cards || !team.cards[cardIdx]) return;
  ensureTeamCardFields(team);
  const card = team.cards[cardIdx];

  if (team.jailTurns > 0 && card.id !== 'jail_free' && card.id !== 'jail_swap') {
    alert('🔒 Ваша команда в тюрьме! Нельзя использовать карточки, кроме «Выход из тюрьмы» и «Подмена».');
    return;
  }

  const modal = document.getElementById('cardModal');
  document.getElementById('cmHeader').textContent = `🃏 Применение карточки — ${team.name}`;
  document.getElementById('cmTitle').textContent = card.title;
  document.getElementById('cmDesc').textContent = card.desc;
  document.getElementById('cmTag').textContent = 'Карточка из инвентаря';

  const area = document.getElementById('cmActionArea');
  const footer = document.getElementById('cmFooter');
  area.innerHTML = '';
  footer.innerHTML = '<button class="btn-secondary" onclick="closeCardModal()">Отмена</button>';

  const consumeCard = () => {
    team.cards.splice(cardIdx, 1);
    saveState(true);
    syncTeamsRosterToPeers();
  };

  if (card.id === 'immunity') {
    team.immunityActive = true;
    consumeCard();
    area.innerHTML = '<div style="text-align:center; color:#06d6a0; font-weight:800;">🛡 Иммунитет активирован! Следующая потеря очков будет отменена.</div>';
    footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';
  } else if (card.id === 'jail_free') {
    team.jailTurns = 0;
    consumeCard();
    area.innerHTML = '<div style="text-align:center; color:#06d6a0; font-weight:800;">🗝 Команда вышла из тюрьмы!</div>';
    footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';
  } else if (card.id === 'jail_swap') {
    if (team.jailTurns <= 0) {
      area.innerHTML = '<div style="text-align:center; color:#fbbf24;">Ваша команда сейчас не в тюрьме.</div>';
    } else {
      renderTargetTeamTransferUI(area, teamIdx, 'Выберите команду, которая сядет в тюрьму вместо вас:', (targetIdx) => {
        state.teams[targetIdx].jailTurns = team.jailTurns;
        team.jailTurns = 0;
        consumeCard();
        closeCardModal();
      });
    }
  } else if (card.id === 'steal_card') {
    const victims = state.teams
      .map((t, idx) => ({ t, idx }))
      .filter(x => x.idx !== teamIdx && Array.isArray(x.t.cards) && x.t.cards.length > 0);
    if (!victims.length) {
      area.innerHTML = '<div style="text-align:center;">Ни у одной команды соперников сейчас нет карточек в инвентаре.</div>';
    } else {
      const p = document.createElement('div');
      p.style.cssText = 'text-align:center; font-weight:700;';
      p.textContent = 'Выберите команду, у которой не глядя украсть карточку:';
      area.appendChild(p);
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:6px;';
      victims.forEach(({ t, idx }) => {
        const b = document.createElement('button');
        b.className = 'btn-gold';
        b.textContent = `${t.name} (${t.cards.length} шт.)`;
        b.onclick = () => {
          const rIdx = Math.floor(Math.random() * t.cards.length);
          const stolen = t.cards.splice(rIdx, 1)[0];
          team.cards.push(stolen);
          consumeCard();
          syncTeamsRosterToPeers();
          area.innerHTML = `<div style="text-align:center; color:#06d6a0; font-weight:800;">🕵️ Украдена карточка: «${stolen.title}»!</div>`;
          footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';
          renderScoreboard();
        };
        grid.appendChild(b);
      });
      area.appendChild(grid);
    }
  } else if (card.id === 'raid') {
    renderTargetTeamTransferUI(area, teamIdx, 'Выберите цель налета (КНБЯС — до 3 побед / 3 поражений):', (targetIdx) => {
      let wins = 0;
      let losses = 0;
      const renderRaidRound = () => {
        area.innerHTML = `
          <div style="text-align:center; font-weight:800;">
            ⚔️ ${team.name} vs ${state.teams[targetIdx].name}<br/>
            Победы налетчиков: <span style="color:#06d6a0;">${wins}/3</span> • Поражения: <span style="color:#ff6b6b;">${losses}/3</span>
          </div>
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:8px;">
            <button class="btn-success" id="btnRaidWin">Победа налетчиков (+200)</button>
            <button class="btn-danger" id="btnRaidLose">Поражение налетчиков</button>
          </div>`;
        document.getElementById('btnRaidWin').onclick = () => {
          wins += 1;
          applyScoreDeltaWithRules(targetIdx, -200);
          applyScoreDeltaWithRules(teamIdx, 200);
          if (wins >= 3) {
            consumeCard();
            area.innerHTML = `<div style="text-align:center; color:#06d6a0; font-weight:800;">🎉 Налет успешен! Украдено 600 очков!</div>`;
            footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';
            renderScoreboard();
          } else {
            renderRaidRound();
          }
        };
        document.getElementById('btnRaidLose').onclick = () => {
          losses += 1;
          if (losses >= 3) {
            team.jailTurns = 3;
            consumeCard();
            area.innerHTML = `<div style="text-align:center; color:#ff6b6b; font-weight:800;">🔒 Налетчики проиграли 3 раза и отправляются в тюрьму на 3 хода!</div>`;
            footer.innerHTML = '<button class="btn-primary" onclick="closeCardModal()">Готово</button>';
            renderScoreboard();
          } else {
            renderRaidRound();
          }
        };
      };
      renderRaidRound();
    });
  }

  renderScoreboard();
  modal.classList.add('active');
}

updateDeckCountBadge();



