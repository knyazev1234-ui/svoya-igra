function getDefaultBaseUrl() {
  const loc = window.location;
  if (loc && (loc.protocol === 'http:' || loc.protocol === 'https:')) {
    return `${loc.origin}${loc.pathname}`;
  }
  return '';
}

function autoFillBaseUrl() {
  const loc = window.location;
  const url = (loc && (loc.protocol === 'http:' || loc.protocol === 'https:'))
    ? `${loc.origin}${loc.pathname}`
    : '';
  const inp = document.getElementById('qrBaseUrlInput');
  if (inp) inp.value = url;
  renderQrCards();
}

function onQrBaseUrlChange(val) {
  if (qrRenderTimer) clearTimeout(qrRenderTimer);
  qrRenderTimer = setTimeout(() => {
    qrRenderTimer = null;
    renderQrCards();
  }, 150);
}

function buildTeamBuzzerUrl(idx) {
  try {
    const url = new URL(document.getElementById('qrBaseUrlInput').value.trim() || getDefaultBaseUrl());
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    url.search = new URLSearchParams({buzzer:1, v:'net6', room:buzzerState.room, team:idx});
    url.hash = teamKeys[idx];
    return url.href;
  } catch { return ''; }
}
function drawQrIntoElement(container, text, size = 156) {
  container.innerHTML = '';
  if (typeof QRCode !== 'undefined') {
    try {
      new QRCode(container, {
        text: text,
        width: size,
        height: size,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });
      return;
    } catch (e) {}
  }
  container.innerHTML = '<span style="color:#111; font-size:0.75rem; font-weight:700;">Ошибка генерации QR</span>';
}

function openQrBuzzerModal() {
  initRoomStream();
  const inp = document.getElementById('qrBaseUrlInput');
  if (inp && !inp.value) inp.value = getDefaultBaseUrl();
  syncTeamsRosterToPeers();
  renderQrBuzzerModal();
  document.getElementById('qrBuzzerModal').classList.add('active');
}

function renderQrBuzzerModal() {
  const codeEl = document.getElementById('qrRoomCodeLabel');
  if (codeEl) codeEl.textContent = buzzerState.room;
  updateSyncStatusLabel();

  const quickWrap = document.getElementById('qrQuickTestButtons');
  if (quickWrap) {
    quickWrap.innerHTML = `<span style="font-size:0.8rem; color:var(--text-muted);">Быстрый тест (${state.teams.length} из ${MAX_TEAMS} команд):</span>`;
    state.teams.slice(0, MAX_TEAMS).forEach((team, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `award-btn ${team.colorClass || ''}`;
      btn.style.padding = '5px 9px';
      btn.style.fontSize = '0.78rem';
      if (team.color) {
        btn.style.background = team.color;
        btn.style.color = isLightColor(team.color) ? '#111' : '#fff';
      }
      btn.textContent = `${idx + 1}. ${team.name}`;
      btn.onclick = () => recordTeamPress(idx, 'Тест');
      quickWrap.appendChild(btn);
    });
  }

  renderQrCards();
}

function renderQrCards() {
  const grid = document.getElementById('qrTeamsGrid');
  if (!grid) return;
  const frag = document.createDocumentFragment();

  state.teams.slice(0, MAX_TEAMS).forEach((team, idx) => {
    let url = buildTeamBuzzerUrl(idx);
    const card = document.createElement('div');
    card.className = 'qr-card';
    if (team.color) card.style.borderColor = team.color;

    const title = document.createElement('div');
    title.style.cssText = `font-weight:800; font-size:0.98rem; color:${team.color || 'var(--accent-gold)'};`;
    title.textContent = team.name;

    const qrWrap = document.createElement('div');
    qrWrap.className = 'qr-box-wrap';
    if (url) drawQrIntoElement(qrWrap, url, 512);
    else qrWrap.textContent = 'Укажите URL сайта';

    const row = document.createElement('div');
    row.className = 'qr-url-row';

    const urlInp = document.createElement('input');
    urlInp.type = 'text';
    urlInp.readOnly = true;
    urlInp.className = 'qr-url-input';
    urlInp.value = url;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-secondary';
    copyBtn.style.cssText = 'padding:4px 8px; font-size:0.75rem;';
    copyBtn.textContent = 'Копировать';
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(url).catch(() => {});
      copyBtn.textContent = '✓';
      setTimeout(() => { copyBtn.textContent = 'Копировать'; }, 1200);
    };

    row.append(urlInp, copyBtn);

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn-primary';
    openBtn.style.cssText = 'width:100%; padding:6px 10px; font-size:0.8rem;';
    openBtn.textContent = 'Открыть пульт во вкладке';
    openBtn.onclick = () => window.open(url, '_blank');

    const presence = document.createElement('small');
    presence.id = 'presence'+idx;
    const mode = document.createElement('button');
    mode.type = 'button';
    mode.className = 'btn-secondary';
    mode.textContent = 'Резервный QR (HTTPS)';
    mode.disabled = !url;
    mode.onclick = () => {
      const next = new URL(url);
      const backup = !next.searchParams.has('transport');
      if (backup) next.searchParams.set('transport','https');
      else next.searchParams.delete('transport');
      url = next.href;
      urlInp.value = url;
      mode.textContent = backup ? 'Вернуть обычный QR' : 'Резервный QR (HTTPS)';
      title.textContent = team.name + (backup ? ' · HTTPS' : '');
      drawQrIntoElement(qrWrap,url,512);
    };
    card.append(title, presence, mode, qrWrap, row, openBtn);
    frag.appendChild(card);
  });

  grid.replaceChildren(frag);
  updateSyncStatusLabel();
}



