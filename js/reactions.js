const seenReactionIds = new Set();

function spawnFloatingEmoji(emoji, teamName, teamColor) {
  if (isBuzzerModeActive()) return;
  const layer = document.getElementById('floatingReactionsLayer');
  if (!layer) return;

  while (layer.children.length > 28) {
    layer.removeChild(layer.firstChild);
  }

  const bubble = document.createElement('div');
  bubble.className = 'floating-emoji-bubble';
  const leftPct = 10 + Math.random() * 80;
  const swayPx = Math.round((Math.random() - 0.5) * 70);
  bubble.style.left = `${leftPct}%`;
  bubble.style.setProperty('--sway-x', `${swayPx}px`);

  const icon = document.createElement('div');
  icon.className = 'floating-emoji-icon';
  icon.textContent = emoji;

  bubble.appendChild(icon);

  if (teamName) {
    const tag = document.createElement('div');
    tag.className = 'floating-emoji-tag';
    tag.textContent = teamName;
    if (teamColor) tag.style.borderColor = teamColor;
    bubble.appendChild(tag);
  }

  layer.appendChild(bubble);
  setTimeout(() => {
    if (bubble.parentNode) bubble.parentNode.removeChild(bubble);
  }, 2700);
}

function handleIncomingReaction(msg) {
  if (!msg || !msg.emoji) return;
  const rid = msg.reactionId || `${msg.teamIdx}_${msg.emoji}_${msg._ts || ''}`;
  if (seenReactionIds.has(rid)) return;
  seenReactionIds.add(rid);
  if (seenReactionIds.size > 1000) seenReactionIds.clear();

  const idx = parseInt(msg.teamIdx, 10);
  const team = (!isNaN(idx) && state.teams[idx]) ? state.teams[idx] : null;
  const label = team ? team.name : (msg.teamName || '');
  const color = team ? team.color : (msg.color || '#ffd166');
  spawnFloatingEmoji(msg.emoji, label, color);
}

let lastReactionSentAt = 0;

function sendMobileReaction(emoji) {
  const now = performance.now();
  if (now - lastReactionSentAt < 220) return;
  lastReactionSentAt = now;

  try {
    if (navigator.vibrate) navigator.vibrate(25);
  } catch (e) {}

  const teamIdx = getCurrentMobileTeamIdx();
  const team = ensureTeamSlotForIndex(teamIdx);
  const reactionMsg = {
    type: 'BUZZ_REACTION',
    room: buzzerState.room,
    reactionId: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    teamIdx,
    teamName: team ? team.name : '',
    color: team ? team.color : '#ffd166',
    emoji,
    _ts: Date.now()
  };

  sendReaction(emoji);
}

document.querySelectorAll('#mbReactionsRow .buzzer-emoji-btn').forEach((btn) => {
  let handled = false;
  const emoji = btn.getAttribute('data-emoji') || btn.textContent.trim();
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    handled = true;
    e.preventDefault();
    sendMobileReaction(emoji);
  }, { passive: false });
  btn.addEventListener('click', (e) => {
    if (handled) {
      handled = false;
      return;
    }
    e.preventDefault();
    sendMobileReaction(emoji);
  });
});

