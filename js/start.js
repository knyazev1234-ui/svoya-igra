const initialMarkup = document.documentElement.cloneNode(true);
if (isBuzzerModeActive()) {
  document.body.classList.add('buzzer-only-mode');
  const screen = document.getElementById('mobileBuzzerScreen');
  if (screen) screen.classList.add('active');
  checkAndInitMobileBuzzerView();
} else {
  initGameHeaderMeta();
  renderScoreboard();
  renderBoard();
  checkAndInitMobileBuzzerView();
}

