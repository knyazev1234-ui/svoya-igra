// Challenge assignments are overlays on existing board cards, never replacements of their data.
const DEFAULT_CHALLENGE_CATALOG = [{
  id: 'challenge-dance',
  kind: 'challenge',
  q: 'Вызов: Do Ya Wanna Taste It',
  a: 'Кто лучше повторит танец из «Миротворца», тот и победил. Ведущий определяет победителя и начисляет очки вручную.',
  image: '', audio: '', video: ''
}, {
  id: 'anime-quiz', kind: 'challenge', miniGame: 'anime',
  q: 'Аниме • Мальчик или девочка?',
  a: 'Обе команды отвечают с телефонов. На каждого персонажа — 10 секунд. За верный ответ — один балл.',
  image: '', audio: '', video: ''
}, {
  id: 'egg-hunt', kind: 'challenge', miniGame: 'eggs',
  q: 'Найди пасхалки',
  a: 'По очереди исключите по одной теме из трёх — Игры, Сериалы, Фильмы. За 3 минуты найдите и запишите как можно больше отсылок на оставшейся картинке.',
  image: '', audio: '', video: ''
}, {
  id: 'emoji-movies', kind: 'challenge', miniGame: 'movies',
  q: 'Кино по эмодзи',
  a: 'Угадайте 20 фильмов по эмодзи. У каждой команды 15 секунд, чтобы выбрать на телефоне один из четырёх вариантов. Верный ответ приносит один балл.',
  image: '', audio: '', video: ''
}];

function copyChallengeData(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeChallengeSettings(value) {
  const valid = value && Array.isArray(value.items);
  const items = valid ? value.items.filter(item => item && typeof item.id === 'string' && item.id)
    .map(item => ({ ...item, kind: 'challenge' })) : copyChallengeData(DEFAULT_CHALLENGE_CATALOG);
  // Offer the new built-in once to existing hosts, respecting later deletions.
  if (valid && !value.animeAdded && !items.some(item => item.id === 'anime-quiz')) {
    items.push(copyChallengeData(DEFAULT_CHALLENGE_CATALOG[1]));
  }
  if (valid && !value.moviesAdded && !items.some(item=>item.id==='emoji-movies')) {
    items.push(copyChallengeData(DEFAULT_CHALLENGE_CATALOG.find(c=>c.id==='emoji-movies')));
  }
  if (valid && !value.eggsAdded && !items.some(item=>item.id==='egg-hunt')) {
    items.push(copyChallengeData(DEFAULT_CHALLENGE_CATALOG[2]));
  }
  for (const item of items) {
    if (item.miniGame !== 'anime') continue;
    if (item.q === 'Аниме • Мужчина или женщина?') item.q = DEFAULT_CHALLENGE_CATALOG[1].q;
    if (item.a === 'Обе команды отвечают с телефонов. На каждого персонажа — 5 секунд. За верный ответ — один балл.' || item.a === 'На каждого персонажа даётся 5 секунд. Выберите ответ мышью или клавишами 1 и 2. За каждый верный ответ — один балл.') item.a = DEFAULT_CHALLENGE_CATALOG[1].a;
  }
  const ids = new Set();
  return { moviesAdded: true, eggsAdded: true, animeAdded: true, enabled: value?.enabled !== false, items: items.filter(item => {
    if (ids.has(item.id)) return false;
    ids.add(item.id);
    return true;
  }) };
}

function getChallengeSettings() {
  return state.meta.challengeSettings;
}

function getChallengeById(id) {
  return getChallengeSettings()?.items.find(item => item.id === id) || null;
}

function newChallengeId() {
  let id;
  do { id = 'challenge-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
  while (getChallengeById(id));
  return id;
}

function initializeChallenges() {
  state.meta = { ...state.meta, challengeSettings: normalizeChallengeSettings(state.meta?.challengeSettings) };
  const catalog = getChallengeSettings().items;
  const cards = ['q', 'a', 'options', 'correctIdx', 'image', 'answerImage', 'audio', 'answerAudio',
    'video', 'answerVideo', 'maskImage', 'matching', 'kind'];
  let migrated = false;
  function migrate(card, fallback) {
    if (card?.kind !== 'challenge') return;
    const payload = Object.fromEntries(cards.filter(key => card[key] !== undefined).map(key => [key, copyChallengeData(card[key])]));
    let challenge = catalog.find(item => ['q','a','image','audio','video','answerImage','maskImage'].every(key => (item[key] || '') === (payload[key] || '')));
    if (!challenge) {
      challenge = { ...payload, id: newChallengeId(), kind: 'challenge' };
      catalog.push(challenge);
    }
    const challengeId = challenge.id;
    cards.forEach(key => delete card[key]);
    if (fallback && fallback.kind !== 'challenge') {
      cards.forEach(key => {
        if (fallback[key] !== undefined) card[key] = copyChallengeData(fallback[key]);
      });
    } else {
      card.q = 'Обычный вопрос ещё не настроен';
      card.a = '';
      card.options = [];
    }
    card.challengeId = challengeId;
    migrated = true;
  }
  state.topics.forEach(topic => {
    const template = FULL_TOPICS_DATA.find(t => t.title === topic.title);
    topic.questions.forEach(q => {
      const original = template?.questions.find(item => item.points === q.points);
      migrate(q, original);
      q.subtopics?.forEach(sub => {
        migrate(sub, original?.subtopics?.find(item => item.name === sub.name));
      });
      // A split board has distinct cells. Preserve a whole-cell assignment on the first part.
      if (q.subtopicDisplay === 'board' && q.challengeId && q.subtopics?.length) {
        const target = q.subtopics.find(sub => !sub.challengeId);
        if (target) {
          target.challengeId = q.challengeId;
          delete q.challengeId;
          migrated = true;
        }
      }
    });
  });
  return migrated;
}

function getAssignedChallenge(question, subIdx = null) {
  if (!question || !getChallengeSettings()?.enabled) return null;
  const split = hasSubtopics(question) && question.subtopicDisplay === 'board';
  if (!split) {
    const whole = getChallengeById(question.challengeId);
    if (whole) return whole;
  }
  return Number.isInteger(subIdx) && hasSubtopics(question)
    ? getChallengeById(question.subtopics[subIdx]?.challengeId) : null;
}

function challengeTargets(topic) {
  const targets = [];
  if (!topic) return targets;
  topic.questions.forEach(q => {
    const subs = hasSubtopics(q);
    const split = subs && q.subtopicDisplay === 'board';
    if (!split) targets.push({ card: q, question: q, label: q.points + (subs ? ' — вся ячейка' : '') });
    if (subs) q.subtopics.forEach((card, i) => targets.push({
      card, question: q,
      label: getQuestionPoints(q, i) + ' — ' + (card.name || 'Подтема ' + (i + 1)),
      isSub: true
    }));
  });
  return targets;
}

function challengeAssignmentCount(id) {
  return state.topics.reduce((count, topic) => count + challengeTargets(topic)
    .filter(target => target.card.challengeId === id).length, 0);
}

function challengeTargetConflict(target) {
  const { card, question } = target;
  if (card !== question) return Boolean(getChallengeById(question.challengeId));
  return Boolean(question.subtopics?.some(sub => getChallengeById(sub.challengeId)));
}

let selectedChallengeId = null;
let challengeTopicIndex = 0;

function refreshChallengeControls() {
  const settings = getChallengeSettings();
  for (const id of ['edChallengesEnabled', 'challengesEnabled']) {
    const box = document.getElementById(id);
    if (box) box.checked = settings.enabled;
  }
  const status = document.getElementById('edChallengesStatus');
  if (status) {
    const assigned = settings.items.reduce((sum, item) => sum + challengeAssignmentCount(item.id), 0);
    status.textContent = settings.enabled ? 'Назначено ячеек: ' + assigned : 'Вызовы отключены';
  }
}

function setChallengesEnabled(enabled) {
  getChallengeSettings().enabled = Boolean(enabled);
  saveState(true);
  refreshChallengeControls();
}

function openChallengeManager(preferredId = null) {
  selectedChallengeId = getChallengeById(preferredId)?.id || getChallengeSettings().items[0]?.id || null;
  challengeTopicIndex = Math.max(0, Math.min(edTopicIdx, state.topics.length - 1));
  renderChallengeManager();
  document.getElementById('challengeManagerModal').classList.add('active');
}

function closeChallengeManager() {
  closeModal('challengeManagerModal');
  refreshChallengeControls();
  if (document.getElementById('visualEditorModal').classList.contains('active')) loadEditorForm();
}

function renderChallengeManager() {
  refreshChallengeControls();
  const settings = getChallengeSettings();
  const list = document.getElementById('chChallengeSelect');
  const topicList = document.getElementById('chTopicSelect');
  list.replaceChildren();
  topicList.replaceChildren();
  if (!getChallengeById(selectedChallengeId)) selectedChallengeId = settings.items[0]?.id || null;
  settings.items.forEach((item, index) => {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.q || 'Вызов ' + (index + 1);
    list.appendChild(option);
  });
  list.value = selectedChallengeId || '';
  list.disabled = !selectedChallengeId;
  state.topics.forEach((topic, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = topic.title;
    topicList.appendChild(option);
  });
  if (!state.topics[challengeTopicIndex]) challengeTopicIndex = 0;
  topicList.value = String(challengeTopicIndex);
  loadChallengeForm();
}

function selectChallenge(id) {
  selectedChallengeId = getChallengeById(id)?.id || null;
  loadChallengeForm();
}

const CHALLENGE_FORM_FIELDS = {
  chIntroText: 'q', chTaskText: 'a', chImageUrl: 'image', chAudioUrl: 'audio', chVideoUrl: 'video'
};

function loadChallengeForm() {
  const item = getChallengeById(selectedChallengeId);
  document.getElementById('chEditorFields').style.display = item ? 'flex' : 'none';
  document.getElementById('chEmpty').style.display = item ? 'none' : '';
  document.getElementById('btnDeleteChallenge').disabled = !item;
  for (const [id, key] of Object.entries(CHALLENGE_FORM_FIELDS)) {
    document.getElementById(id).value = item?.[key] || '';
  }
  renderChallengeTargets();
}

function saveChallengeEdits() {
  const item = getChallengeById(selectedChallengeId);
  if (!item) return;
  for (const [id, key] of Object.entries(CHALLENGE_FORM_FIELDS)) {
    const value = document.getElementById(id).value;
    item[key] = ['image', 'audio', 'video'].includes(key) ? normalizeGitHubMediaUrl(value) : value;
  }
  const option = [...document.getElementById('chChallengeSelect').options].find(o => o.value === item.id);
  if (option) option.textContent = item.q || 'Вызов без названия';
  saveState(true);
}

function addChallenge() {
  const item = { id: newChallengeId(), kind: 'challenge', q: 'Вызов!', a: '', image: '', audio: '', video: '' };
  getChallengeSettings().items.push(item);
  selectedChallengeId = item.id;
  saveState(true);
  renderChallengeManager();
  document.getElementById('chIntroText').focus();
}

function deleteChallenge() {
  const item = getChallengeById(selectedChallengeId);
  if (!item || !confirm('Удалить вызов и убрать его назначения? Обычные вопросы сохранятся.')) return;
  getChallengeSettings().items = getChallengeSettings().items.filter(c => c !== item);
  state.topics.forEach(topic => topic.questions.forEach(q => {
    for (const card of [q, ...(q.subtopics || [])]) {
      if (card.challengeId === item.id) delete card.challengeId;
    }
  }));
  selectedChallengeId = null;
  saveState(true);
  updateUndoQuestionButton();
  renderChallengeManager();
}

function selectChallengeTopic(value) {
  const index = Number(value);
  if (!state.topics[index]) return;
  challengeTopicIndex = index;
  renderChallengeTargets();
}

function setChallengeAssignment(target, assigned) {
  const item = getChallengeById(selectedChallengeId);
  if (!item) return;
  if (assigned) {
    const existing = getChallengeById(target.card.challengeId);
    if ((existing && existing !== item) || challengeTargetConflict(target)) return;
    target.card.challengeId = item.id;
  } else if (target.card.challengeId === item.id) {
    delete target.card.challengeId;
  }
  saveState(true);
  updateUndoQuestionButton();
  refreshChallengeControls();
  renderChallengeTargets();
}

function renderChallengeTargets() {
  const container = document.getElementById('chTargets');
  const count = document.getElementById('chAssignmentCount');
  container.replaceChildren();
  const item = getChallengeById(selectedChallengeId);
  count.textContent = item ? 'Назначено всего: ' + challengeAssignmentCount(item.id) : '';
  if (!item) return;
  for (const target of challengeTargets(state.topics[challengeTopicIndex])) {
    const assigned = getChallengeById(target.card.challengeId);
    const checked = assigned === item;
    const conflict = challengeTargetConflict(target);
    const label = document.createElement('label');
    label.className = 'challenge-target';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = checked;
    checkbox.disabled = !checked && (Boolean(assigned) || conflict);
    checkbox.onchange = () => setChallengeAssignment(target, checkbox.checked);
    const text = document.createElement('span');
    text.textContent = target.label + (assigned && !checked ? ' — другой вызов: ' + assigned.q
      : conflict && !checked ? ' — занята связанная ячейка' : '');
    if (target.isSub) label.classList.add('challenge-target-sub');
    label.append(checkbox, text);
    container.appendChild(label);
  }
}
