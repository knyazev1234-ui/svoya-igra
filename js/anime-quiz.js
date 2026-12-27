// Portrait numbers and answers follow the supplied quiz, including ambiguous characters.
const animeNames = [
  'Феликс Аргайл','Хидэри Кандзаки','Сильфиетта','Надзими Осана','Римуру Темпест',
  'Юдзуру Нисимия','Армин Арлерт','Хаку','Муитиро Токито','Кадзуто Киригая',
  'Харухи Фудзиока','Хидэёси Киносита','Рука Урусибара','Аура Белла Фиора','Нико',
  'Кобаяси','Нагиса Сиота','Астольфо','Тетра','Сэйсиро Цугуми',
  'Сайка Тоцука','Курама','Тихиро Фудзисаки','Гаспер Влади','Наото Сироганэ',
  'Дзюдзо Судзуя','Субару Коноэ','Химэ Арикава','Дороро','Наранча Гирга'
];
let stopAnimeQuiz = () => {};

function renderAnimeQuiz(card, container) {
  stopAnimeQuiz();
  const make = (tag, cls, label = '') => {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = label;
    if (tag === 'button') node.type = 'button';
    return node;
  };
  const box = make('div','anime-stage');
  container.append(box);
  const title = make('div','anime-info');
  const short = make('button','btn-primary anime-start','Играть • 10 раундов');
  const full = make('button','btn-secondary anime-full','Все 30 раундов');
  const choices = make('div','anime-actions');
  choices.append(short, full);
  const status = make('div','anime-status');
  const timer = make('div','anime-time');
  const track = make('div','anime-track');
  const bar = make('div','anime-bar');
  track.append(bar);
  const frame = make('div','anime-frame');
  const answer = make('div','anime-answer');
  answer.setAttribute('aria-live','polite');
  const buttons = make('div','anime-actions');
  const man = make('button','anime-man','1  ♂ Мужчина');
  const woman = make('button','anime-woman','2  ♀ Женщина');
  buttons.append(man,woman);
  let deck, index, score, deadline, tick, advance, current, accepting = false;
  function menu(message) {
    title.textContent = message;
    box.replaceChildren(title, choices, make('small','', 'Ответы по версии ролика. Очки команде начисляет ведущий.'));
  }
  function start(count) {
    deck = animeNames.map((name,i) => ({
      name, id:i+1, female:[3,6,11,14,16,20,25,27,29].includes(i+1)
    }));
    for (let i=deck.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1));
      [deck[i],deck[j]] = [deck[j],deck[i]];
    }
    deck.length = count;
    index = score = 0;
    box.replaceChildren(status, track, frame, buttons, answer);
    next();
  }
  function counter() {
    status.replaceChildren(make('span','','Раунд '+(index+1)+' / '+deck.length), timer,
      make('span','','Верно '+score));
  }
  function next() {
    if (index === deck.length) {
      menu('Результат — '+score+' из '+deck.length+'. Сыграем ещё?');
      return;
    }
    counter();
    timer.textContent = '5 с';
    bar.style.width = '100%';
    man.disabled = woman.disabled = true;
    answer.textContent = 'Загрузка…';
    answer.className = 'anime-answer';
    const img = current = make('img','anime-portrait');
    img.alt = 'Персонаж '+(index+1);
    frame.replaceChildren(img);
    img.onerror = () => {
      if (current !== img) return;
      const retry = make('button','btn-secondary','Повторить загрузку');
      retry.onclick = next;
      frame.replaceChildren(retry);
      answer.textContent = 'Портрет не загрузился. Время остановлено.';
    };
    img.onload = () => {
      if (current !== img) return;
      answer.textContent = 'Выберите ответ';
      accepting = true;
      man.disabled = woman.disabled = false;
      deadline = performance.now()+5000;
      tick = setInterval(() => {
        const left = Math.max(0,deadline-performance.now());
        bar.style.width = left/50+'%';
        timer.textContent = Math.ceil(left/1000)+' с';
        if (!left) finish(null);
      }, 40);
    };
    img.src = 'media/images/anime-quiz/'+deck[index].id+'.webp';
  }
  function finish(choice) {
    if (!accepting) return;
    accepting = false;
    clearInterval(tick);
    man.disabled = woman.disabled = true;
    if (performance.now() >= deadline) choice = null;
    const person = deck[index];
    const correct = person.female === choice;
    if (correct) score++;
    counter();
    timer.textContent = choice === null ? '0 с' : correct ? '+1' : '0';
    answer.className = 'anime-answer '+(correct?'anime-hit':'anime-miss');
    answer.textContent = (choice === null?'Время вышло':correct?'Верно':'Ошибка')+
      ' • '+person.name+' — '+(person.female?'женщина':'мужчина');
    advance = setTimeout(() => { index++; next(); },2000);
  }
  function key(e) {
    if (!accepting || e.repeat || e.altKey || e.ctrlKey || e.metaKey ||
        e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.key === '1' || e.key === '2') finish(e.key === '2');
  }
  short.onclick = () => start(10);
  full.onclick = () => start(animeNames.length);
  man.onclick = () => finish(false);
  woman.onclick = () => finish(true);
  document.addEventListener('keydown',key);
  stopAnimeQuiz = () => {
    accepting = false;
    current = null;
    clearInterval(tick);
    clearTimeout(advance);
    document.removeEventListener('keydown',key);
    stopAnimeQuiz = () => {};
  };
  const accept = make('button','btn-primary matching-check','Вызов принят!');
  accept.onclick = () => menu(card.a);
  box.append(accept);
}
