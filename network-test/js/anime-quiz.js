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

let animeDuel = null;
const animeChoice = value => value == null ? 'Нет ответа' : value ? 'Девочка' : 'Мальчик';
function animeNode(tag, cls, label = '') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = label;
  if (tag === 'button') node.type = 'button';
  return node;
}

function renderAnimeQuiz(card, container) {
  stopAnimeQuiz();
  const movies = card.miniGame==='movies';
  const duration = movies ? 15000 : 10000;
  const make = animeNode;
  const box = make('div','anime-stage');
  if (movies) box.classList.add('movie-stage');
  container.append(box);
  const roster = getCompactRoster();
  const teams = make('div','anime-actions');
  const selectors = [0,1].map(n => {
    const select = make('select','form-control');
    select.setAttribute('aria-label','Команда '+(n+1));
    const blank = make('option','','Выберите команду '+(n+1));
    blank.value = '';
    select.append(blank);
    for (const team of roster) {
      const opt = make('option','',team.name);
      opt.value = String(team.idx);
      select.append(opt);
    }
    teams.append(select);
    return select;
  });
  const length = make('select','form-control');
  length.setAttribute('aria-label','Количество персонажей');
  for (const n of [15,30]) {
    const opt = make('option','',n+' персонажей');
    opt.value = String(n);
    length.append(opt);
  }
  const hint = make('small','');
  const accept = make('button','btn-primary matching-check','Вызов принят!');
  const status = make('div','anime-status');
  const frame = make('div','anime-frame');
  const track = make('div','anime-track');
  const bar = make('div','anime-bar');
  track.append(bar);
  const scores = make('div','anime-actions');
  const answer = make('div','anime-answer');
  const ready = idx => [...links.values()].some(l => l.idx===idx && (movies ? l.movies : l.animeDuel) && Date.now()-l.seen<6500);
  let players, deck, index, round, deadline, phase, tick, advance, current, closed = false;
  function validate() {
    const [a,b] = selectors.map(s=>s.value);
    selectors.forEach((s,i)=>{
      for (const opt of s.options) opt.disabled = !!opt.value && opt.value===selectors[1-i].value;
    });
    const valid = a!=='' && b!=='' && a!==b;
    const missing = valid ? [Number(a),Number(b)].filter(i=>!ready(i)) : [];
    accept.disabled = !valid || missing.length>0;
    hint.textContent = !valid ? 'Выберите две разные команды' : missing.length ?
      'Подключите или обновите пульт по QR — '+missing.map(i=>roster[i].name).join(', ') : 'Оба пульта на связи';
    return !accept.disabled;
  }
  selectors.forEach(s=>s.onchange=validate);
  function setup() {
    box.replaceChildren(make('div','anime-info',card.a),teams,...(movies?[]:[length]),hint,accept);
    validate();
    tick = setInterval(validate,500);
  }
  const sync = () => players.forEach(p=>snapshot(p.idx));
  function draw() {
    scores.replaceChildren(...players.map(p=>{
      const el = make('div','anime-score');
      el.style.borderColor = p.color;
      const label = phase==='reveal' ? (movies ? deck[index].options[p.pick] ?? 'Нет ответа' : animeChoice(p.pick)) : p.pick!=null ? '✓ Ответ принят' : '…';
      el.append(make('strong','',p.name+' · '+p.score),make('div','',label));
      return el;
    }));
  }
  function result() {
    animeDuel = null;
    sync();
    const [a,b] = players;
    const winner = a.score===b.score ? 'Ничья' : 'Победитель — '+(a.score>b.score?a:b).name;
    const again = make('button','btn-secondary','Новая дуэль');
    again.onclick = setup;
    box.replaceChildren(make('strong','anime-info',winner),make('div','',a.name+' '+a.score+' : '+b.score+' '+b.name),
      make('small','','Очки команде начисляет ведущий'),again);
  }
  function next() {
    if (closed) return;
    if (index===deck.length) return result();
    phase = 'waiting';
    round = randomKey();
    players.forEach(p=>p.pick=null);
    status.textContent = 'Раунд '+(index+1)+' / '+deck.length;
    bar.style.width = '100%';
    draw();
    sync();
    const img = current = make('img','anime-portrait');
    img.alt = (movies?'Ребус ':'Персонаж ')+(index+1);
    const wait = () => {
      if (closed || current!==img) return;
      const missing = players.filter(p=>!ready(p.idx));
      if (missing.length) {
        frame.replaceChildren();
        answer.textContent = 'Ждём подключения — '+missing.map(p=>p.name).join(', ');
        advance = setTimeout(wait,500);
        return;
      }
      frame.replaceChildren(img);
      answer.textContent = movies?'Какой фильм зашифрован?':'Мальчик или девочка?';
      phase = 'open';
      deadline = performance.now()+duration;
      sync();
      function count() {
        const left = Math.max(0,deadline-performance.now());
        bar.style.width = left*100/duration+'%';
        status.textContent = 'Раунд '+(index+1)+' / '+deck.length+'  ·  '+Math.ceil(left/1000)+' с';
        if (!left) finish();
      }
      tick = setInterval(count,40);
      count();
    };
    frame.replaceChildren();
    answer.textContent = 'Загрузка…';
    img.onload = wait;
    img.onerror = () => {
      if (closed || current!==img) return;
      const retry = make('button','btn-secondary','Повторить загрузку');
      retry.onclick = next;
      frame.replaceChildren(retry);
      answer.textContent = 'Портрет не загрузился. Время остановлено.';
    };
    img.src = (movies?'media/images/emoji-movies/':'media/images/anime-quiz/')+deck[index].id+'.webp';
  }
  function finish() {
    if (phase!=='open') return;
    clearInterval(tick);
    phase = 'reveal';
    const person = deck[index];
    players.forEach(p=>{ if (p.pick===person.correct) p.score++; });
    answer.textContent = movies?person.name:person.name+' — '+animeChoice(person.correct);
    draw();
    sync();
    advance = setTimeout(()=>{index++; next();}, movies ? 3000 : 2000);
  }
  accept.onclick = () => {
    if (!validate()) return;
    clearInterval(tick);
    players = selectors.map(s=>({...roster[Number(s.value)],score:0}));
    deck = movies ? movieDeck() : animeNames.map((name,i)=>({name,id:i+1,correct:[3,6,11,14,16,20,25,27,29].includes(i+1)}));
    for (let i=deck.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1));
      [deck[i],deck[j]] = [deck[j],deck[i]];
    }
    if (!movies) deck.length = Number(length.value);
    index = 0;
    animeDuel = {
      view(idx) {
        const p = players.find(p=>p.idx===idx);
        if (!p) return;
        return {movies,options:movies && phase!=='waiting'?deck[index].options:undefined,round,phase,number:index+1,total:deck.length,deadline,pick:p.pick,score:p.score,
          correct:phase==='reveal'?deck[index].correct:undefined};
      },
      receive(idx,msg) {
        const p = players.find(p=>p.idx===idx);
        if (!p || phase!=='open' || msg.round!==round || (movies ? ![0,1,2,3].includes(msg.pick) : typeof msg.pick!=='boolean')) return;
        if (performance.now()>=deadline) return finish();
        if (p.pick!=null) return snapshot(idx);
        p.pick = msg.pick;
        if (players.every(p=>p.pick!=null)) return finish();
        draw();
        snapshot(idx);
      }
    };
    box.replaceChildren(status,track,frame,scores,answer);
    next();
  };
  stopAnimeQuiz = () => {
    closed = true;
    clearInterval(tick);
    clearTimeout(advance);
    if (animeDuel) {
      animeDuel = null;
      sync();
    }
    stopAnimeQuiz = () => {};
  };
  setup();
}

// A phone only receives its own team's pick, and the solution after the round closes.
let animePhone = null;
function showAnimePhone(data, offset) {
  if (!data) {
    if (animePhone) {
      clearInterval(animePhone.timer);
      animePhone.box.remove();
      animePhone = null;
    }
    return;
  }
  if (animePhone && animePhone.movies!==data.movies) showAnimePhone(null);
  if (!animePhone) {
    const box = animeNode('div','anime-phone');
    const header = animeNode('strong','');
    const clock = animeNode('div','anime-clock');
    const note = animeNode('div','anime-note');
    const actions = animeNode('div','anime-actions');
    if (data.movies) box.classList.add('movie-phone');
    const buttons = (data.movies?[0,1,2,3]:[false,true]).map(value=>{
      const btn = data.movies
        ? animeNode('button','btn-secondary')
        : animeNode('button',value ? 'anime-woman' : 'anime-man',
          value ? '♀ Девочка' : '♂ Мальчик');
      btn.onclick=()=>choose(value);
      actions.append(btn);
      return btn;
    });
    box.append(header,clock,actions,note);
    document.getElementById('mobileBuzzerScreen').append(box);
    const ui = animePhone = {box,movies:data.movies};
    function paint() {
      const d = ui.data;
      if (Date.now()-lastReply>9500) return showAnimePhone(null);
      const left = Math.max(0,d.deadline+ui.offset-performance.now());
      const shown = d.phase==='reveal';
      const open = d.phase==='open' && left>0 && phoneReady;
      const label = v => d.movies ? d.options?.[v] : animeChoice(v);
      buttons.forEach((btn,i)=>{
        btn.disabled = !open || d.pick!=null || !!ui.request;
        if (d.movies) {
          const title = label(i) || '…';
          if (btn.textContent!==title) btn.textContent=title;
          btn.classList.toggle('movie-right',shown && i===d.correct);
          btn.classList.toggle('movie-picked',i===d.pick);
        }
      });
      header.textContent = rosterCache[getCurrentMobileTeamIdx()].name+' · '+d.number+' / '+d.total+' · Баллы '+d.score;
      clock.textContent = shown ? label(d.correct) : d.phase==='waiting' ? 'Готовьтесь' : Math.ceil(left/1000)+' с';
      note.textContent = shown ? d.pick==null?'Время вышло':d.pick===d.correct?'Верно! +1':'Ошибка' :
        d.pick!=null?'Принято — '+label(d.pick):ui.request?'Отправляем…':open?'Смотрите на экран ведущего':'Ждём ведущего';
      if (open && ui.request && performance.now()-ui.sent>=300) send();
    }
    function send() {
      ui.sent = performance.now();
      publish(getCurrentMobileTeamIdx(),ui.request);
    }
    function choose(pick) {
      paint();
      if (animePhone!==ui || buttons[0].disabled) return;
      ui.request = {type:'animeAnswer',device,round:ui.data.round,pick};
      send();
      paint();
    }
    ui.paint = paint;
    ui.timer = setInterval(paint,100);
  }
  if (data.round!==animePhone.data?.round || data.pick!=null || data.phase!=='open') animePhone.request = null;
  animePhone.data = data;
  animePhone.offset = offset;
  animePhone.paint();
}
