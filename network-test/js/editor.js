// Преобразует обычную ссылку GitHub на страницу файла в прямую ссылку на содержимое.
// Сохраняет работоспособность ранее добавленных ссылок после перемещения девяти файлов.
function normalizeGitHubMediaUrl(value) {
  const input = String(value || '').trim();
  if (!input) return input;
  const oldAudio = /^(?:\.\/)?media\/audio\/([1-9]\.mp3)([?#].*)?$/;
  const relative = input.match(oldAudio);
  if (relative) return 'media/audio/Я где то это слышал/' + relative[1] + (relative[2] || '');
  try {
    const url = new URL(input);
    let changed = false;
    if ((url.hostname === 'github.com' || url.hostname === 'www.github.com') && url.pathname.includes('/blob/')) {
      url.hostname = 'raw.githubusercontent.com';
      url.pathname = url.pathname.replace('/blob/', '/');
      url.search = '';
      url.hash = '';
      changed = true;
    }
    const root = url.hostname === 'raw.githubusercontent.com' ? '/knyazev1234-ui/svoya-igra/main/'
      : url.hostname === 'knyazev1234-ui.github.io' ? '/svoya-igra/' : '';
    if (root && url.pathname.startsWith(root)) {
      const match = url.pathname.slice(root.length).match(/^media\/audio\/([1-9]\.mp3)$/);
      if (match) {
        url.pathname = root + 'media/audio/Я где то это слышал/' + match[1];
        changed = true;
      }
    }
    if (changed) return url.toString();
  } catch (error) {
    // Оставляем введённое значение без изменений, если это не полноценный URL.
  }
  return input;
}

function openVisualEditor() {
  if (edTopicIdx >= state.topics.length) edTopicIdx = 0;
  if (edQuestionIdx >= state.topics[edTopicIdx].questions.length) edQuestionIdx = 0;
  renderEditorSidebar();
  loadEditorForm();
  refreshChallengeControls();
  document.getElementById('visualEditorModal').classList.add('active');
}

function renderEditorSidebar() {
  const list = document.getElementById('edTopicsList');
  list.innerHTML = '';
  state.topics.forEach((topic, idx) => {
    const btn = document.createElement('button');
    btn.className = `ed-topic-btn ${idx === edTopicIdx ? 'active' : ''}`;
    btn.innerHTML = `<span>${idx + 1}. ${topic.title}</span><span style="font-size:0.75rem; opacity:0.75;">${topic.questions.length} вопр.</span>`;
    btn.onclick = () => {
      edTopicIdx = idx;
      edQuestionIdx = 0;
      edSubtopicIdx = 0;
      renderEditorSidebar();
      loadEditorForm();
    };
    list.appendChild(btn);
  });
}

function loadEditorForm() {
  refreshChallengeControls();
  const topic = state.topics[edTopicIdx];
  document.getElementById('edTopicTitle').value = topic.title;
  document.getElementById('edTopicSub').value = topic.sub || '';
  document.getElementById('btnDeleteTopic').disabled = state.topics.length <= 1;

  const ptBar = document.getElementById('edPointsBar');
  ptBar.innerHTML = '';
  topic.questions.forEach((qObj, idx) => {
    const b = document.createElement('button');
    b.className = `ed-pt-btn ${idx === edQuestionIdx ? 'active' : ''}`;
    b.textContent = hasSubtopics(qObj) ? `${qObj.points} (${qObj.subtopics.length})` : qObj.points;
    b.onclick = () => {
      edQuestionIdx = idx;
      edSubtopicIdx = 0;
      loadEditorForm();
    };
    ptBar.appendChild(b);
  });

  const qObj = topic.questions[edQuestionIdx];
  const tabsWrap = document.getElementById('edSubtopicsTabs');
  const nameWrap = document.getElementById('edSubtopicNameWrap');
  const pointsWrap = document.getElementById('edSubtopicPointsWrap');
  const displayWrap = document.getElementById('edSubtopicDisplayWrap');
  const btnRemoveSub = document.getElementById('btnRemoveSubtopic');
  const lblQ = document.getElementById('lblQuestionText');

  tabsWrap.innerHTML = '';

  if (hasSubtopics(qObj)) {
    if (edSubtopicIdx >= qObj.subtopics.length) edSubtopicIdx = 0;
    qObj.subtopics.forEach((subItem, sIdx) => {
      const tab = document.createElement('button');
      tab.className = `sub-tab-btn ${sIdx === edSubtopicIdx ? 'active' : ''}`;
      tab.textContent = subItem.name || `Подтема ${sIdx + 1}`;
      tab.onclick = () => {
        edSubtopicIdx = sIdx;
        loadEditorForm();
      };
      tabsWrap.appendChild(tab);
    });
    displayWrap.style.display = 'flex';
    document.getElementById('edSubtopicDisplay').value = qObj.subtopicDisplay || 'modal';
    nameWrap.style.display = 'flex';
    pointsWrap.style.display = 'flex';
    btnRemoveSub.style.display = 'inline-block';
    const activeSub = qObj.subtopics[edSubtopicIdx];
    document.getElementById('edSubtopicName').value = activeSub.name || '';
    document.getElementById('edSubtopicPoints').value = getQuestionPoints(qObj, edSubtopicIdx);
    lblQ.textContent = `Текст вопроса для подтемы «${activeSub.name || 'Без названия'}»:`;
  } else {
    tabsWrap.innerHTML = '<span style="font-size:0.8rem; color:var(--text-muted);">Обычный вопрос (1 вариант). Нажмите «+ Добавить подтему», чтобы разбить вопрос на несколько подтем (например 2 или 4).</span>';
    displayWrap.style.display = 'none';
    nameWrap.style.display = 'none';
    pointsWrap.style.display = 'none';
    btnRemoveSub.style.display = 'none';
    lblQ.textContent = 'Текст вопроса:';
  }

  const card = getActiveCardData(qObj, edSubtopicIdx);
  document.getElementById('edQuestionText').value = card.q || '';
  document.getElementById('edAnswerText').value = card.a || '';
  document.getElementById('edImageUrl').value = card.image || '';
  document.getElementById('edAnswerImageUrl').value = card.answerImage || '';
  document.getElementById('edAudioUrl').value = normalizeGitHubMediaUrl(card.audio || '');
  document.getElementById('edVideoUrl').value = card.video || '';

  renderEditorOptions();
}

function updateSubtopicPoints() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  if (!hasSubtopics(qObj)) return;
  const raw = document.getElementById('edSubtopicPoints').value;
  const value = Number(raw);
  if (raw === '') { delete qObj.subtopics[edSubtopicIdx].points; saveState(true); renderBoard(); return; }
  if (!Number.isSafeInteger(value) || value < 0) return;
  qObj.subtopics[edSubtopicIdx].points = value;
  saveState(true);
  renderBoard();
}

function updateSubtopicDisplayMode() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  qObj.subtopicDisplay = document.getElementById('edSubtopicDisplay').value;
  if (qObj.subtopicDisplay === 'board' && qObj.challengeId && hasSubtopics(qObj)) {
    const target = qObj.subtopics.find(sub => !sub.challengeId);
    if (target) {
      target.challengeId = qObj.challengeId;
      delete qObj.challengeId;
    }
  }
  saveState(true);
  renderBoard();
}

function addSubtopicToQuestion() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  if (!hasSubtopics(qObj)) {
    qObj.subtopicDisplay = 'modal';
    qObj.subtopics = [
      {
        name: 'Подтема 1',
        q: qObj.q || '',
        options: Array.isArray(qObj.options) ? [...qObj.options] : ['1) Вариант 1', '2) Вариант 2'],
        correctIdx: typeof qObj.correctIdx === 'number' ? qObj.correctIdx : 0,
        a: qObj.a || '',
        image: qObj.image || '',
        audio: qObj.audio || '',
        ...(qObj.kind ? { kind: qObj.kind } : {}),
        ...(qObj.matching ? { matching: JSON.parse(JSON.stringify(qObj.matching)) } : {})
      },
      {
        name: 'Подтема 2',
        q: `Вопрос для второй подтемы (${qObj.points} очков)`,
        options: ['1) Вариант 1', '2) Вариант 2', '3) Вариант 3', '4) Вариант 4'],
        correctIdx: 0,
        a: 'Правильный ответ',
        image: '',
        audio: ''
      }
    ];
    edSubtopicIdx = 1;
  } else {
    const nextNum = qObj.subtopics.length + 1;
    qObj.subtopics.push({
      name: `Подтема ${nextNum}`,
      q: `Вопрос для подтемы ${nextNum} (${qObj.points} очков)`,
      options: ['1) Вариант 1', '2) Вариант 2', '3) Вариант 3', '4) Вариант 4'],
      correctIdx: 0,
      a: 'Правильный ответ',
      image: '',
      audio: ''
    });
    edSubtopicIdx = qObj.subtopics.length - 1;
  }
  saveState(true);
  loadEditorForm();
  renderBoard();
}

function removeCurrentSubtopic() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  if (!hasSubtopics(qObj)) return;

  if (qObj.subtopics.length <= 1) {
    const last = qObj.subtopics[0];
    qObj.q = last.q;
    qObj.options = last.options;
    qObj.correctIdx = last.correctIdx;
    qObj.a = last.a;
    qObj.image = last.image;
    qObj.audio = last.audio;
    if (!qObj.challengeId && last.challengeId) qObj.challengeId = last.challengeId;
    if (last.kind) qObj.kind = last.kind; else delete qObj.kind;
    if (last.matching) qObj.matching = JSON.parse(JSON.stringify(last.matching)); else delete qObj.matching;
    delete qObj.subtopics;
    delete qObj.subtopicDisplay;
    edSubtopicIdx = 0;
  } else {
    qObj.subtopics.splice(edSubtopicIdx, 1);
    edSubtopicIdx = Math.max(0, edSubtopicIdx - 1);
  }
  saveState(true);
  loadEditorForm();
  renderBoard();
}

function updateSubtopicName() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  if (!hasSubtopics(qObj)) return;
  const newName = document.getElementById('edSubtopicName').value;
  qObj.subtopics[edSubtopicIdx].name = newName;
  document.getElementById('lblQuestionText').textContent = `Текст вопроса для подтемы «${newName || 'Без названия'}»:`;
  const tabs = document.getElementById('edSubtopicsTabs').querySelectorAll('.sub-tab-btn');
  if (tabs[edSubtopicIdx]) {
    tabs[edSubtopicIdx].textContent = newName || `Подтема ${edSubtopicIdx + 1}`;
  }
  saveState();
  if (qObj.subtopicDisplay === 'board') {
    renderBoard();
  }
}

function changeEditorQuestionKind(kind) {
  const q = state.topics[edTopicIdx].questions[edQuestionIdx];
  const card = getActiveCardData(q, edSubtopicIdx);
  if (kind === 'matching') {
    card.kind = 'matching';
    if (!isMatchingCard(card)) {
      card.matching = {
        choices: Array.from({length: 4}, (_, i) => 'Вариант ' + (i + 1)),
        rows: Array.from({length: 4}, (_, i) => ({label: 'Пункт ' + (i + 1), correctIndex: i, image: ''})),
        initial: ['', '', '', '']
      };
    }
    card.a = matchingAnswerText(card);
  } else if (kind === 'challenge') {
    renderEditorOptions();
    openChallengeManager();
    return;
  } else {
    delete card.kind;
  }
  saveState(true);
  renderEditorOptions();
}

function renderMatchingEditor(card, container) {
  const syncAnswer = () => {
    card.a = matchingAnswerText(card);
    document.getElementById('edAnswerText').value = card.a;
    saveState();
  };
  const makeInput = (value, placeholder, onInput) => {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-control';
    input.value = value || '';
    input.placeholder = placeholder;
    input.title = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.oninput = () => onInput(input.value);
    return input;
  };
  const title = document.createElement('span');
  title.textContent = 'Четыре варианта для выпадающих списков';
  const choices = document.createElement('div');
  choices.className = 'matching-editor-choices';
  const selectors = [];
  card.matching.choices.forEach((value, i) => {
    choices.appendChild(makeInput(value, 'Вариант ' + (i + 1), text => {
      card.matching.choices[i] = text;
      selectors.forEach(sel => { sel.options[i].textContent = text; });
      syncAnswer();
    }));
  });
  const rowTitle = document.createElement('span');
  rowTitle.textContent = 'Пункт, картинка (необязательно), правильный вариант';
  container.append(title, choices, rowTitle);
  card.matching.rows.forEach((row, i) => {
    const line = document.createElement('div');
    line.className = 'matching-editor-row';
    const name = makeInput(row.label, 'Пункт ' + (i + 1), text => {
      row.label = text;
      syncAnswer();
    });
    const img = makeInput(row.image, 'Ссылка на картинку ' + (i + 1), text => {
      row.image = normalizeGitHubMediaUrl(text);
      saveState();
    });
    const select = document.createElement('select');
    select.className = 'form-control';
    select.setAttribute('aria-label', 'Правильный вариант для пункта ' + (i + 1));
    card.matching.choices.forEach((choice, idx) => {
      const option = document.createElement('option');
      option.value = String(idx);
      option.textContent = choice;
      select.appendChild(option);
    });
    select.value = String(row.correctIndex);
    select.onchange = () => {
      row.correctIndex = Number(select.value);
      syncAnswer();
    };
    selectors.push(select);
    line.append(name, img, select);
    container.appendChild(line);
  });
  document.getElementById('edAnswerText').value = matchingAnswerText(card);
}

function renderEditorOptions() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  const card = getActiveCardData(qObj, edSubtopicIdx);
  if (!Array.isArray(card.options)) card.options = [];
  const container = document.getElementById('edOptionsList');
  container.innerHTML = '';
  const matching = isMatchingCard(card);
  const challenge = isChallengeCard(card);
  document.getElementById('edQuestionKind').value = matching ? 'matching' : challenge ? 'challenge' : 'standard';
  document.getElementById('edOptionsWrap').style.display = challenge ? 'none' : '';
  document.getElementById('edOptionActions').style.display = matching || challenge ? 'none' : 'flex';
  document.getElementById('edOptionsLabel').textContent = matching
    ? 'Настройка четырёх соответствий'
    : 'Варианты ответа (отметьте кружком правильный вариант):';
  const answerInput = document.getElementById('edAnswerText');
  answerInput.readOnly = matching;
  document.getElementById('edAnswerLabel').textContent = challenge
    ? 'Задание (появится после «Вызов принят!»):'
    : matching ? 'Правильные соответствия (заполняются автоматически):'
    : 'Пояснение / Правильный ответ (показывается по кнопке «Ответ»):';
  if (!matching) answerInput.value = card.a || '';
  if (challenge) return;
  if (matching) {
    renderMatchingEditor(card, container);
    return;
  }

  card.options.forEach((optText, idx) => {
    const row = document.createElement('div');
    row.className = 'option-edit-row';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'correctOptionRadio';
    radio.checked = card.correctIdx === idx;
    radio.title = 'Отметить как правильный ответ';
    radio.onchange = () => {
      card.correctIdx = idx;
      saveState();
    };

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'form-control';
    inp.value = optText;
    inp.placeholder = `Вариант ${idx + 1}`;
    inp.oninput = () => {
      card.options[idx] = inp.value;
      saveState();
    };

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-danger';
    delBtn.style.padding = '6px 10px';
    delBtn.textContent = '✕';
    delBtn.title = 'Удалить этот вариант';
    delBtn.onclick = () => {
      card.options.splice(idx, 1);
      if (card.correctIdx >= card.options.length) {
        card.correctIdx = Math.max(0, card.options.length - 1);
      }
      saveState(true);
      renderEditorOptions();
    };

    row.append(radio, inp, delBtn);
    container.appendChild(row);
  });
}

function addOptionField() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  const card = getActiveCardData(qObj, edSubtopicIdx);
  if (!Array.isArray(card.options)) card.options = [];
  const nextNum = card.options.length + 1;
  card.options.push(`${nextNum}) Новый вариант`);
  if (typeof card.correctIdx !== 'number') card.correctIdx = 0;
  saveState(true);
  renderEditorOptions();
}

function clearAllOptions() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  const card = getActiveCardData(qObj, edSubtopicIdx);
  card.options = [];
  saveState(true);
  renderEditorOptions();
}

function updateTopicMeta() {
  const topic = state.topics[edTopicIdx];
  topic.title = document.getElementById('edTopicTitle').value;
  topic.sub = document.getElementById('edTopicSub').value;
  saveState();
  renderEditorSidebar();
  renderBoard();
}

function saveCurrentCardEdits() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  const card = getActiveCardData(qObj, edSubtopicIdx);
  card.q = document.getElementById('edQuestionText').value;
  card.a = isMatchingCard(card) ? matchingAnswerText(card) : document.getElementById('edAnswerText').value;
  card.image = document.getElementById('edImageUrl').value;
  card.answerImage = document.getElementById('edAnswerImageUrl').value;
  card.audio = normalizeGitHubMediaUrl(document.getElementById('edAudioUrl').value);
  card.video = document.getElementById('edVideoUrl')?.value || '';
  saveState(true);
}

let maskEraserActive = false;
let maskDrawing = false;
let maskBgImg = null;
let maskOverlayImg = null;

function toggleMaskEraser() {
  maskEraserActive = !maskEraserActive;
  const btn = document.getElementById('btnMaskEraser');
  if (btn) {
    btn.className = maskEraserActive ? 'btn-gold' : 'btn-secondary';
    btn.textContent = maskEraserActive ? '🧽 Ластик: ВКЛ' : '🧽 Ластик';
  }
}

function clearMaskCanvas() {
  const canvas = document.getElementById('maskPainterCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function drawMaskPainterFrame() {
  const canvas = document.getElementById('maskPainterCanvas');
  if (!canvas || !maskBgImg) return;
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(maskBgImg, 0, 0, canvas.width, canvas.height);
  if (maskOverlayImg) {
    ctx.drawImage(maskOverlayImg, 0, 0, canvas.width, canvas.height);
  }
  ctx.restore();
}

function openMaskPainter() {
  const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
  const card = getActiveCardData(qObj, edSubtopicIdx);
  const rawUrl = (document.getElementById('edImageUrl')?.value || '').trim();
  const imgSrc = (card.image && card.image.startsWith('data:'))
    ? card.image
    : (rawUrl && !rawUrl.startsWith('[') ? rawUrl : card.image);

  if (!imgSrc) {
    alert('Сначала добавьте картинку к вопросу (загрузите фото или вставьте ссылку).');
    return;
  }

  maskEraserActive = false;
  const erBtn = document.getElementById('btnMaskEraser');
  if (erBtn) {
    erBtn.className = 'btn-secondary';
    erBtn.textContent = '🧽 Ластик';
  }

  const bgImgEl = document.getElementById('maskBgPhoto');
  const bg = new Image();
  if (!imgSrc.startsWith('data:')) {
    bg.crossOrigin = 'anonymous';
  }
  bg.onload = () => {
    const w = bg.naturalWidth || 640;
    const h = bg.naturalHeight || 400;

    if (bgImgEl) {
      bgImgEl.src = imgSrc;
    }

    const canvas = document.getElementById('maskPainterCanvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    if (card.maskImage) {
      const ov = new Image();
      ov.onload = () => {
        ctx.drawImage(ov, 0, 0, w, h);
        document.getElementById('maskPainterModal').classList.add('active');
      };
      ov.onerror = () => {
        document.getElementById('maskPainterModal').classList.add('active');
      };
      ov.src = card.maskImage;
    } else {
      document.getElementById('maskPainterModal').classList.add('active');
    }
  };
  bg.onerror = () => {
    if (bgImgEl) bgImgEl.src = imgSrc;
    const canvas = document.getElementById('maskPainterCanvas');
    canvas.width = 640;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 640, 400);
    document.getElementById('maskPainterModal').classList.add('active');
  };
  bg.src = imgSrc;
}

(function initMaskPainterEvents() {
  const canvas = document.getElementById('maskPainterCanvas');
  if (!canvas) return;

  function getCanvasPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / (rect.width || 1);
    const sy = canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * sx,
      y: (e.clientY - rect.top) * sy
    };
  }

  function paintAt(pt) {
    const ctx = canvas.getContext('2d');
    const sliderVal = Number(document.getElementById('maskBrushSize')?.value || 32);
    const ratio = canvas.width / 640;
    const size = Math.max(4, Math.round(sliderVal * Math.max(0.5, ratio)));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size;
    if (maskEraserActive) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#ffffff';
    }
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.restore();
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    maskDrawing = true;
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    paintAt(pt);
  }, { passive: false });

  canvas.addEventListener('pointermove', (e) => {
    if (!maskDrawing) return;
    e.preventDefault();
    paintAt(getCanvasPoint(e));
  }, { passive: false });

  const stopDraw = () => {
    if (!maskDrawing) return;
    maskDrawing = false;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
  };

  canvas.addEventListener('pointerup', stopDraw);
  canvas.addEventListener('pointercancel', stopDraw);
})();

function closeMaskPainter(saveMask) {
  if (saveMask) {
    const canvas = document.getElementById('maskPainterCanvas');
    if (canvas) {
      const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
      const card = getActiveCardData(qObj, edSubtopicIdx);
      try {
        card.maskImage = canvas.toDataURL('image/png');
        saveState(true);
      } catch (e) {
        alert('Не удалось сохранить маску: ' + e.message);
      }
    }
  }
  document.getElementById('maskPainterModal').classList.remove('active');
}

function handleMediaUpload(event, type) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    const qObj = state.topics[edTopicIdx].questions[edQuestionIdx];
    const card = getActiveCardData(qObj, edSubtopicIdx);
    if (type === 'image') {
      card.image = e.target.result;
      document.getElementById('edImageUrl').value = '[Встроенное изображение загружено]';
    } else if (type === 'answerImage') {
      card.answerImage = e.target.result;
      document.getElementById('edAnswerImageUrl').value = '[Встроенное фото ответа загружено]';
    } else {
      card.audio = e.target.result;
      document.getElementById('edAudioUrl').value = '[Встроенное аудио загружено]';
    }
    saveState(true);
  };
  reader.readAsDataURL(file);
}

function addNewTopic() {
  const pts = [100, 200, 300, 400, 500, 600, 700, 800, 900];
  const newTopic = {
    title: `Новая тема ${state.topics.length + 1}`,
    sub: 'Описание новой категории',
    questions: pts.map(p => ({
      points: p,
      q: `Вопрос на ${p} очков`,
      options: ['1) Вариант 1', '2) Вариант 2', '3) Вариант 3', '4) Вариант 4'],
      correctIdx: 0,
      a: 'Правильный ответ',
      image: '',
      audio: '',
      played: false
    }))
  };
  state.topics.push(newTopic);
  edTopicIdx = state.topics.length - 1;
  edQuestionIdx = 0;
  edSubtopicIdx = 0;
  saveState(true);
  renderEditorSidebar();
  loadEditorForm();
  renderBoard();
}

function deleteCurrentTopic() {
  if (state.topics.length <= 1) return;
  if (confirm(`Удалить тему «${state.topics[edTopicIdx].title}»?`)) {
    state.topics.splice(edTopicIdx, 1);
    edTopicIdx = Math.max(0, edTopicIdx - 1);
    edQuestionIdx = 0;
    edSubtopicIdx = 0;
    saveState(true);
    renderEditorSidebar();
    loadEditorForm();
    renderBoard();
  }
}

function exportJsonBackup() {
  const blob = new Blob([JSON.stringify({ version: 2, topics: state.topics, challengeSettings: getChallengeSettings() }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'quiz_questions_backup.json';
  a.click();
  URL.revokeObjectURL(url);
}

function importJsonBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const parsed = JSON.parse(e.target.result);
      const topics = Array.isArray(parsed) ? parsed : parsed?.topics;
      if (!Array.isArray(topics) || !topics.length || topics.some(t => !t || !Array.isArray(t.questions) || !t.questions.length))
        throw new Error('Неверный формат файла');
      clearLastClosedQuestion();
      state.topics = topics;
      if (!Array.isArray(parsed)) state.meta.challengeSettings = normalizeChallengeSettings(parsed.challengeSettings);
      initializeChallenges();
      refreshChallengeControls();
      edTopicIdx = 0;
      edQuestionIdx = 0;
      edSubtopicIdx = 0;
      saveState(true);
      renderEditorSidebar();
      loadEditorForm();
      renderBoard();
      alert('База вопросов успешно загружена!');
    } catch (err) {
      alert('Ошибка загрузки JSON: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// Собираем автономную копию без активной комнаты и её кодов.

async function exportGameFile() {
  const docClone = initialMarkup.cloneNode(true);
  async function source(url) {
    const response = await fetch(url);
    if (!response.ok) throw Error(url);
    return response.text();
  }
  try {
    await Promise.all([...docClone.querySelectorAll('script[src],link[rel=stylesheet]')].map(async el => {
      if (el.tagName === 'LINK') {
        const style = document.createElement('style');
        style.textContent = await source(el.href);
        el.replaceWith(style);
      } else {
        const code = await source(el.src);
        el.removeAttribute('src');
        el.textContent = code.replace(/<\/script/gi, '<\\/script') + '\n';
      }
    }));
  } catch {
    alert('Для экспорта откройте игру по адресу сайта и проверьте соединение.');
    return;
  }
  const mainScript = [...docClone.querySelectorAll('script')].find(el => el.textContent.includes('const FULL_TOPICS_DATA ='));
  const safeScriptJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  const serializedTopics = safeScriptJson(state.topics);
  mainScript.textContent = mainScript.textContent.replace(
    /const FULL_TOPICS_DATA = \[[\s\S]*?\];\s*(?=function safeJsonParse)/,
    () => `const FULL_TOPICS_DATA = ${serializedTopics};\n\n`
  );
  mainScript.textContent = mainScript.textContent.replace(
    /const DEFAULT_GAME_META = \{[\s\S]*?\};/,
    () => `const DEFAULT_GAME_META = ${safeScriptJson(state.meta)};`
  );
  const fullHtml = '<!DOCTYPE html>\n' + docClone.outerHTML;
  const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Своя_Игра_Моя_версия.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function restoreDefaultQuestions() {
  if (confirm('Вернуть исходные вопросы? Все ваши правки в конструкторе будут сброшены.')) {
    clearLastClosedQuestion();
    state.topics = JSON.parse(JSON.stringify(FULL_TOPICS_DATA));
    state.meta.challengeSettings = normalizeChallengeSettings(DEFAULT_GAME_META.challengeSettings);
    initializeChallenges();
    refreshChallengeControls();
    edTopicIdx = 0;
    edQuestionIdx = 0;
    edSubtopicIdx = 0;
    saveState(true);
    renderEditorSidebar();
    loadEditorForm();
    renderBoard();
  }
}

function resetGame() {
  if (confirm('Обнулить очки всех команд и открыть все ячейки?')) {
    clearLastClosedQuestion();
    state.teams.forEach(t => {
      t.score = 0;
      t.cards = [];
      t.jailTurns = 0;
      t.immunityActive = false;
      t.nextCardCostMult = 1;
      t.freeCardAvailable = false;
    });
    if (typeof resetCardSystemForNewGame === 'function') resetCardSystemForNewGame();
    state.topics.forEach(topic => topic.questions.forEach(q => {
      q.played = false;
      if (Array.isArray(q.subtopics)) {
        q.subtopics.forEach(s => s.played = false);
      }
    }));
    saveState(true);
    renderScoreboard();
    renderBoard();
    if (typeof resetBuzzerRound === 'function') resetBuzzerRound(true);
  }
}

function closeModal(id) {
  document.getElementById(id).classList.remove('active');
}


