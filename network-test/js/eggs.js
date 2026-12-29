const eggTopics = ['Игры','Сериалы','Фильмы'];
const eggPath = (i,key=false) => 'media/images/eggs/'+i+(key?'-key':'')+'.webp';
function eggTime(ms) {
  const s = Math.max(0, Math.ceil(ms/1000));
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
function eggNode(tag,label='',cls='') {
  const node=document.createElement(tag);
  node.className=cls;
  node.textContent=label;
  if (tag==='button') node.type='button';
  return node;
}
function eggImage(i,key=false) {
  const img=eggNode('img');
  img.alt=eggTopics[i]+(key?' — ответы':'');
  img.src=eggPath(i,key);
  return img;
}
let eggDuel=null;
function stopEggDuel() { eggDuel?.stop(); }

function renderEggDuel(card,container) {
  stopEggDuel();
  const box=eggNode('div','','anime-stage');
  container.append(box);
  const teams=eggNode('div','','anime-actions');
  const roster=getCompactRoster();
  const choices=[0,1].map(n=>{
    const select=eggNode('select','','form-control');
    select.setAttribute('aria-label','Команда '+(n+1));
    select.append(new Option('Команда '+(n+1),''));
    roster.forEach(t=>select.append(new Option(t.name,String(t.idx))));
    teams.append(select);
    return select;
  });
  const start=eggNode('button','Вызов принят!','btn-primary');
  function validate() {
    const [a,b]=choices.map(s=>s.value);
    start.disabled=!a || !b || a===b;
    choices.forEach((s,i)=>{
      for (const opt of s.options) opt.disabled=!!opt.value && opt.value===choices[1-i].value;
    });
  }
  choices.forEach(s=>s.onchange=validate);
  validate();
  box.append(eggNode('div',card.a,'anime-info'),teams,eggNode('small','Первой исключает тему команда слева. Выбор доступен на телефоне и у ведущего.'),start);
  let players=[],topics=[0,1,2],phase='setup',turn=0,deadline=0,interval,active=true;
  const id=randomKey();
  const stage=eggNode('div','','egg-stage');
  const line=eggNode('div','','egg-line');
  const screen=eggNode('div','','egg-screen');
  const clock=eggNode('strong','3:00','egg-clock');
  const topic=eggNode('strong');
  const back=eggNode('button','К вопросу','btn-secondary');
  back.onclick=()=>stage.remove();
  stage.append(line,screen);
  const show=()=>document.getElementById('questionModal').append(stage);
  const sync=()=>players.forEach(p=>snapshot(p.idx));
  function veto(idx,msg) {
    if (phase!=='veto' || msg.id!==id || msg.turn!==turn ||
        players[turn].idx!==idx || !topics.includes(msg.topic)) return;
    topics=topics.filter(i=>i!==msg.topic);
    turn++;
    if (topics.length===1) loadPicture();
    else drawVeto();
  }
  function drawVeto() {
    const who=players[turn], step=turn;
    const buttons=eggNode('div','','egg-options');
    eggTopics.forEach((name,i)=>{
      const btn=eggNode('button',name,'btn-secondary');
      btn.disabled=!topics.includes(i);
      btn.onclick=()=>veto(who.idx,{id,turn:step,topic:i});
      buttons.append(btn);
    });
    box.replaceChildren(eggNode('strong',who.name+' исключает одну тему'),buttons,
      eggNode('small','Ведущий может нажать за команду, если пульт недоступен.'));
    sync();
  }
  function loadPicture() {
    phase='loading';
    sync();
    const i=topics[0], img=eggNode('img');
    topic.textContent=eggTopics[i];
    img.alt=topic.textContent;
    box.replaceChildren(eggNode('strong','Загружаем картинку «'+topic.textContent+'»…'));
    img.onerror=()=>{
      if (!active) return;
      const retry=eggNode('button','Повторить загрузку','btn-secondary');
      retry.onclick=loadPicture;
      box.replaceChildren(eggNode('div','Картинка не загрузилась. Таймер не запущен.'),retry);
    };
    img.onload=()=>{
      if (!active) return;
      const expand=eggNode('button','Открыть на весь экран','btn-primary');
      expand.onclick=show;
      const smallClock=eggNode('strong','3:00');
      box.replaceChildren(topic.cloneNode(true),smallClock,expand);
      line.replaceChildren(topic,clock,back);
      screen.replaceChildren(img);
      show();
      phase='search';
      deadline=performance.now()+180000;
      sync();
      interval=setInterval(()=>{
        const left=deadline-performance.now();
        smallClock.textContent=clock.textContent=eggTime(left);
        if (left<=0) finish();
      },200);
    };
    img.src=eggPath(i);
  }
  function finish() {
    clearInterval(interval);
    phase='done';
    sync();
    const reveal=eggNode('button','Показать ответы','btn-primary');
    const review=eggNode('button','Сверить ответы','btn-primary');
    review.onclick=show;
    box.replaceChildren(eggNode('strong','Время вышло • '+topic.textContent),review,
      eggNode('small','Сравните находки команд и начислите очки вручную.'));
    screen.replaceChildren(eggNode('strong','Время вышло!', 'egg-clock'));
    line.replaceChildren(topic,reveal,back);
    let key=true;
    reveal.onclick=()=>{
      const img=eggImage(topics[0],key);
      img.onerror=()=>{screen.textContent='Не удалось загрузить изображение';reveal.textContent='Повторить';key=!key;};
      screen.replaceChildren(img);
      reveal.textContent=key?'Показать задание':'Показать ответы';
      key=!key;
    };
    show();
  }
  start.onclick=()=>{
    validate();
    if (start.disabled || phase!=='setup') return;
    players=choices.map(s=>roster[Number(s.value)]);
    phase='veto';
    drawVeto();
  };
  eggDuel={
    receive:veto,
    view(idx) {
      if (!players.some(p=>p.idx===idx) || phase==='done') return;
      return {id,phase,turn,topics,deadline,who:players[turn]?.name,mine:players[turn]?.idx===idx};
    },
    stop() {
      active=false;
      clearInterval(interval);
      stage.remove();
      eggDuel=null;
      sync();
    }
  };
}

let eggPhone=null;
function showEggPhone(data,offset) {
  const token=data && [data.id,data.phase,data.turn].join('/');
  if (eggPhone && eggPhone.token!==token) {
    clearInterval(eggPhone.timer);
    eggPhone.box.remove();
    eggPhone=null;
  }
  if (!data) return;
  if (eggPhone) { eggPhone.offset=offset; return; }
  const box=eggNode('div','','anime-phone egg-phone');
  const label=eggNode('strong');
  box.append(label);
  const ui=eggPhone={token,box,offset};
  document.getElementById('mobileBuzzerScreen').append(box);
  if (data.phase==='veto') {
    label.textContent=data.mine?'Исключите одну тему':'Выбирает команда «'+data.who+'»';
    const options=eggNode('div','','egg-options');
    data.topics.forEach(topic=>{
      const btn=eggNode('button',eggTopics[topic],'btn-secondary');
      btn.disabled=!data.mine;
      btn.onclick=()=>{
        if (eggPhone!==ui || ui.pending || !data.mine) return;
        ui.pending={type:'eggVeto',id:data.id,turn:data.turn,topic,device};
        label.textContent='Исключаем «'+eggTopics[topic]+'»…';
        for (const b of options.children) b.disabled=true;
        publish(getCurrentMobileTeamIdx(),ui.pending);
      };
      options.append(btn);
    });
    box.append(options);
  } else if (data.phase==='search') {
    const pane=eggNode('div','','egg-pane');
    const img=eggImage(data.topics[0]);
    const zoom=eggNode('button','Увеличить','btn-secondary');
    zoom.onclick=img.onclick=()=>{
      const large=pane.classList.toggle('egg-zoom');
      zoom.textContent=large?'Вписать целиком':'Увеличить';
      pane.scrollTop=pane.scrollLeft=0;
    };
    img.onerror=()=>{pane.textContent='Смотрите на экран ведущего';zoom.remove();};
    pane.append(img);
    box.append(pane,zoom);
  } else label.textContent='Загружаем задание…';
  function refresh() {
    if (Date.now()-lastReply>9500) return showEggPhone(null);
    if (ui.pending && phoneReady) publish(getCurrentMobileTeamIdx(),ui.pending);
    if (data.phase==='search') {
      const left=data.deadline+ui.offset-performance.now();
      if (left<=0) return showEggPhone(null);
      label.textContent=eggTopics[data.topics[0]]+' · '+eggTime(left);
    }
  }
  ui.timer=setInterval(refresh,350);
  refresh();
}
