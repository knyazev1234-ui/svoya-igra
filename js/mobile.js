
function getQueryParam(name) {
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch (e) {
    return null;
  }
}

function isBuzzerModeActive() {
  return getQueryParam('buzzer') === '1' || window.location.hash === '#buzzerView';
}

function saveBuzzerPlayerName(val) {
  try {
    localStorage.setItem('svoya_v4_buzzer_player_name', val || '');
  } catch (e) {}
}

function getCurrentMobileTeamIdx() {
  const raw = getQueryParam('team');
  const parsed = parseInt(raw === null ? '0' : raw, 10);
  return isNaN(parsed) ? 0 : Math.max(0, Math.min(11, parsed));
}

let lastMobileBuzzTime = 0;
let buzzFlashTimer = null;

function triggerMobileBuzz() {
  if (!canPress()) return;
  const now = performance.now();
  if (now - lastMobileBuzzTime < 120) return;
  lastMobileBuzzTime = now;

  const teamIdx = getCurrentMobileTeamIdx();
  const pName = (document.getElementById('mbPlayerName')?.value || '').trim();

  try {
    if (navigator.vibrate) navigator.vibrate(50);
  } catch (e) {}

  const btnEl = document.getElementById('mbPressBtn');
  if (btnEl) {
    btnEl.classList.add('pressed-flash');
    if (buzzFlashTimer) clearTimeout(buzzFlashTimer);
    buzzFlashTimer = setTimeout(() => {
      btnEl.classList.remove('pressed-flash');
    }, 280);
  }

  sendPress(pName,now);
}

const mbBtnNode = document.getElementById('mbPressBtn');
if (mbBtnNode) {
  let pointerHandled = false;
  mbBtnNode.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerHandled = true;
    e.preventDefault();
    triggerMobileBuzz();
  }, { passive: false });
  mbBtnNode.addEventListener('click', (e) => {
    if (pointerHandled) {
      pointerHandled = false;
      return;
    }
    e.preventDefault();
    triggerMobileBuzz();
  });
}

function updateMobileBuzzerUI() {
  const screen = document.getElementById('mobileBuzzerScreen');
  if (!screen || !screen.classList.contains('active')) return;

  const teamIdx = getCurrentMobileTeamIdx();
  const team = ensureTeamSlotForIndex(teamIdx);
  const topCard = document.getElementById('mbTeamCard');
  const nameEl = document.getElementById('mbTeamName');
  const roomEl = document.getElementById('mbRoomCode');
  const btnEl = document.getElementById('mbPressBtn');
  const statusEl = document.getElementById('mbStatusBox');

  if (roomEl) roomEl.textContent = buzzerState.room;
  if (nameEl && team) nameEl.textContent = team.name;
  if (topCard && team) {
    const col = team.color || '#0077b6';
    topCard.style.background = `linear-gradient(135deg, ${col}, ${darkenHex(col, 0.58)})`;
    topCard.style.color = isLightColor(col) ? '#111111' : '#ffffff';
  }

  const myPress = buzzerState.presses.find(p => p.teamIdx === teamIdx);
  const firstPress = buzzerState.presses[0];
  const isWrongAlready = Array.isArray(buzzerState.wrongTeams) && buzzerState.wrongTeams.includes(teamIdx);
  btnEl.disabled = !canPress();
  btnEl.textContent = pending ? 'ОТПРАВЛЯЕМ…' : !phoneReady ? 'НЕТ СВЯЗИ' : !buzzerState.isOpen ? 'ЖДИТЕ ВОПРОСА' :
    isWrongAlready ? 'ОТВЕТ НЕВЕРНЫЙ' : myPress ? 'ПРИНЯТО' : 'НАЖАТЬ ДЛЯ ОТВЕТА!';
  let message = 'Ждём открытия вопроса';
  if (buzzerState.isOpen) {
    message = 'Можно нажимать';
    if (isWrongAlready) message = 'Вы уже дали неверный ответ';
    else if (pending) message = 'Ждём подтверждения ведущего';
    else if (myPress) message = 'Вы в очереди, место ' + (buzzerState.presses.indexOf(myPress)+1);
    if (session?.unconfirmed===buzzerState.round && !myPress && !isWrongAlready) message='Нет подтверждения. Нажмите ещё раз.';
    if (buzzerState.collectUntil && myPress) message='Нажатие принято · сравниваем время';
    if (firstPress && !buzzerState.collectUntil) message = firstPress === myPress ? '🏆 ВАША ОЧЕРЕДЬ ОТВЕЧАТЬ!' :
      message + '\nОтвечает ' + firstPress.teamName;
  }
  statusEl.textContent = lastLinkStatus + (phoneReady ? '\n'+message : '');
}
function checkAndInitMobileBuzzerView() {
  const savedName = localStorage.getItem('svoya_v4_buzzer_player_name') || '';
  const nameInput = document.getElementById('mbPlayerName');
  if (nameInput && savedName) nameInput.value = savedName;

  if (isBuzzerModeActive()) {
    document.body.classList.add('buzzer-only-mode');
    const screen = document.getElementById('mobileBuzzerScreen');
    if (screen) screen.classList.add('active');
    updateMobileBuzzerUI();
    initRoomStream();
    return;
  }

  document.body.classList.remove('buzzer-only-mode');
  renderBuzzerLiveBar();
  highlightFirstTeamCard();
  initRoomStream();
}


function openMobileTeamCards() {
  const idx = getCurrentMobileTeamIdx();
  const team = (Array.isArray(rosterCache) ? rosterCache.find(t => Number(t.idx) === idx) : null) || ensureTeamSlotForIndex(idx);
  const cards = Array.isArray(team?.cards) ? team.cards : [];
  const modal = document.getElementById('mbCardsModal');
  const title = document.getElementById('mbCardsTitle');
  const content = document.getElementById('mbCardsContent');
  if (!modal || !content || !title) return;
  title.textContent = '🎴 Карточки команды «' + (team?.name || 'Команда') + '»';
  content.replaceChildren();
  if (!cards.length) {
    const empty = document.createElement('p');
    empty.textContent = 'У команды пока нет сохранённых карточек.';
    content.appendChild(empty);
  } else {
    cards.forEach(card => {
      const item = document.createElement('article');
      item.style.cssText = 'padding:12px; margin:8px 0; border:1px solid rgba(255,255,255,.18); border-radius:12px; text-align:left;';
      const name = document.createElement('strong');
      name.textContent = card.title || 'Карточка';
      const tag = document.createElement('div');
      tag.style.cssText = 'font-size:.78rem; opacity:.75; margin:4px 0;';
      tag.textContent = card.timing === 'hold' ? 'Можно применить позже' : 'Мгновенная карточка';
      const desc = document.createElement('p');
      desc.style.cssText = 'margin:6px 0 0; line-height:1.45;';
      desc.textContent = card.desc || 'Описание эффекта отсутствует.';
      item.append(name, tag, desc);
      content.appendChild(item);
    });
  }
  modal.style.display = 'flex';
}
function closeMobileTeamCards() {
  const modal = document.getElementById('mbCardsModal');
  if (modal) modal.style.display = 'none';
}
