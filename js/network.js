// Ведущий определяет порядок по моменту получения. Телефон показывает только подтверждённое состояние.
const mobile = isBuzzerModeActive();
const joining=mobile && getQueryParam("join")==="1";
const links = new Map();
let teamKeys, session, revision = 0, pendingPress;
let pending = false, phoneReady = false, answerShown = false;
let lastReply = 0;

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
}

function newRoom() {
  buzzerState.room = generateRoomCode();
  teamKeys = Array.from({length:MAX_TEAMS+1}, randomKey);
}

const DIRECT = window.lan?.internet ? '🟢 Интернет' : window.lan ? "🟢 Напрямую по Wi-Fi" : '🟢 Напрямую';
const BACKUP = '🟡 Интернет';
const LOST = '🔴 Связь потеряна';
// A retry is not proof of failure. Allow two missed checks before changing
// the preferred route, and keep probing the same channel during failover.
const DIRECT_GRACE=4000;
const REBUILD_AFTER=10000;
const directFresh=s=>!!s.directAt && Date.now()-s.directAt<DIRECT_GRACE;
const alive = info => Date.now()-info.seen < 6500;
function updateSyncStatusLabel() {
  if(joining) return;
  if (mobile) {
    updateMobileBuzzerUI();
    const btn=document.getElementById('mbPressBtn');
    btn.classList.toggle('accepted',phoneReady && buzzerState.isOpen && buzzerState.presses.some(p=>p.teamIdx===getCurrentMobileTeamIdx()));
    if(canPress()) btn.textContent='ОТВЕТИТЬ';
    return;
  }
  const active = [...links.values()].filter(alive);
  document.getElementById('qrSyncStatus').textContent = lastLinkStatus + ' · Телефонов: ' + active.length;
  renderHall(active);
  state.teams.forEach((team,i) => {
    const el = document.getElementById('presence'+i);
    if (!el) return;
    const stats = active.filter(info=>info.idx===i).map(info=>
      (info.direct ? DIRECT : BACKUP) + (info.rtt == null ? '' : ' · ' + info.rtt + ' мс'));
    el.textContent = (stats.length ? stats.join(' / ') : session?.seenTeams.has(i) ? LOST : 'Ждём подключения')+
      (session?.diag[i] ? ' · '+session.diag[i] : '')+(session?.remote?.[i]||'');
  });
}

// Два независимых канала. Код комнаты виден брокеру, ключ команды остаётся в QR.
const brokers = ['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt'];
const device = randomKey();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let loadingMqtt;
function loadMqtt() {
  if (window.mqtt) return Promise.resolve();
  if (!loadingMqtt) loadingMqtt = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'js/mqtt.min.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return loadingMqtt;
}

function status() {
  if(joining)return;
  if (!session) return;
  const online = session.ready.size > 0 || session.channels.size > 0;
  const route = window.lan || directFresh(session) ? DIRECT : BACKUP;
  const activeCall=mobile && session.calls.get(getCurrentMobileTeamIdx()+'-'+device);
  const phase=activeCall ? ' · ICE '+activeCall.pc.iceConnectionState : '';
  const timing = session.rtt == null ? '' : ' · ' + session.rtt + ' мс туда и обратно';
  if (!online || (mobile && Date.now()-lastReply>6500)) phoneReady = false;
  lastLinkStatus = mobile && !phoneReady && lastReply ? LOST+' · Переподключение…' : !online ? (Date.now()-session.start < 8500 ? 'Соединяемся…' :
    window.lan?.internet ? 'Проверьте интернет и новый QR ведущего.' : window.lan ? 'Проверьте Wi-Fi и откройте свежий QR.' : 'Сеть не отвечает. Попробуйте другую сеть или отключите VPN.') :
    window.lan ? (!mobile ? (window.lan.internet?(window.lan.publicUrl?'Интернет-комната готова':'Ведущий запущен · Пульты пока недоступны'):'Локальная комната готова') : phoneReady ? route + timing : 'Ждём ведущего…') :
    !mobile ? 'Комната готова · Автовыбор связи' : phoneReady ? route + timing + (directFresh(session) ? '' : '\n'+(session.channels.size ? 'Проверяем прямую связь…' : session.hint)+phase) :
    'Сеть доступна. Ждём ведущего. Проверьте код комнаты.';
  const healthy=session.clients.filter(c=>c.verified && Date.now()-c.verified<11000).length;
  if(mobile && directFresh(session) && activeCall?.stage) lastLinkStatus+=' · '+activeCall.stage;
  else if (!mobile && !window.lan) lastLinkStatus+=' · Серверы '+(session.clients.filter(c=>c.verified&&Date.now()-c.verified<11000).map(c=>c.serverCode).join('')||'—');
  updateSyncStatusLabel();
  if (mobile && !phoneReady) document.getElementById('mbPressBtn').textContent =
    online ? 'ЖДЁМ ВЕДУЩЕГО' : 'ПОДКЛЮЧЕНИЕ…';
  if (mobile && phoneReady && waitingForStart()) {
    document.getElementById('mbPressBtn').textContent = 'ПРИГОТОВЬТЕСЬ';
    document.getElementById('mbStatusBox').textContent = lastLinkStatus;
  }
}

function stopNetwork() {
  if (mobile) { showAnimePhone(null); showEggPhone(null); }
  const old = session;
  session = null;
  phoneReady = pending = false;
  pendingPress = null;
  links.clear();
  clearTimeout(old?.timer);
  old?.signals?.close();
  old?.calls.forEach(call=>call.stop());
  old?.clients.forEach(c => c.end(true));
}

async function publish(idx, body, fallback=false) {
  const s = session;
  if (s?.lan) return s.lan.send(idx,body);
  if (!s || !s.keys[idx]) return;
  const topic = s.base + idx + (mobile ? '/up' : '/down');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify(body));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(topic)},s.keys[idx],bytes);
  const packet = new Uint8Array(12+ciphertext.byteLength);
  packet.set(iv);
  packet.set(new Uint8Array(ciphertext),12);
  if (session !== s) return;
  // Local tabs can negotiate RTC even if external signaling is unavailable.
  // Never send game data on the tab bus.
  if (body.type==='rtc') s.signals?.postMessage({topic,packet});
  if (mobile && body.type!=='hello' && !directFresh(s) && s.ready.size) fallback=true;
  const sent = new Set();
  if (!fallback) for (const [channel,team] of s.channels) {
    if (team===idx && channel.readyState==='open') {
      try { channel.send(packet.buffer); sent.add(channel); } catch { channel.close(); }
    }
  }
  // Each phone in a team may have a different route.
  const needBroker = mobile ? !sent.size :
    !sent.size || [...links.values()].some(l=>l.idx===idx && alive(l) && !sent.has(l.channel));
  if (needBroker) for (const c of s.ready) if (c.connected) c.publish(topic,packet);
}

// Монотонные часы ведущего. Телефоны оценивают смещение по короткому обмену с ним.
function waitingForStart() {
  return buzzerState.isOpen && session?.unlockAt > performance.now();
}
function snapshot(idx,echo,fallback=false) {
  if (echo && fallback) {
    const reply=session.replies.get(idx+'-'+echo.device);
    if (reply) echo.rtc=reply;
  }
  publish(idx,{type:'state',echo,rev:++revision,hostNow:performance.now(),opensAt:session?.opensAt,eggs:eggDuel?.view(idx),anime:animeDuel?.view(idx),state:buzzerState,teams:getCompactRoster()},fallback);
}
function syncTeamsRosterToPeers() {
  if (mobile) return;
  if (session && session.round !== buzzerState.round) {
    session.round = buzzerState.round;
    const teams = new Set([...links.values()].map(l=>l.idx));
    const maxRtt = Math.max(0,...[...links.values()].map(l=>l.direct ? l.rtt??0 : Math.max(400,...l.recent)));
    // Не задерживаем быстрые локальные раунды. Для разных сетей ждём не более 450 мс.
    const lead = teams.size>1 && maxRtt>60 ? Math.min(450,Math.ceil(maxRtt*0.65)+45) : 0;
    session.opensAt = buzzerState.isOpen ? performance.now()+lead : 0;
    if (buzzerState.isOpen) {
      const current=session, round=buzzerState.round;
      setTimeout(()=>{
        if(session===current && buzzerState.round===round && buzzerState.isOpen)
          for(const idx of teams) snapshot(idx);
      },350);
    }
  }
  for (const idx of new Set([...links.values()].map(l=>l.idx))) snapshot(idx);
  updateSyncStatusLabel();
}

function canPress() {
  const i = getCurrentMobileTeamIdx();
  return phoneReady && !waitingForStart() && !pending && buzzerState.isOpen && !buzzerState.wrongTeams.includes(i)
    && !buzzerState.presses.some(p=>p.teamIdx===i);
}
function sendPress(name) {
  if (!canPress()) return;
  pending = true;
  pendingPress = {type:'press',device,round:buzzerState.round,name,started:Date.now()};
  const request = pendingPress;
  const transmit = (retry=false) => {
    if (pendingPress===request && phoneReady) publish(getCurrentMobileTeamIdx(),request,retry && !directFresh(session) && !!session.ready.size);
  };
  transmit();
  for (const delay of [220,650,1500]) setTimeout(()=>transmit(true),delay);
  updateMobileBuzzerUI();
}
function sendReaction(emoji, id = randomKey()) {
  if (phoneReady) publish(getCurrentMobileTeamIdx(),{type:'reaction',device,emoji,id});
}
function hello() {
  if(joining) return askHall();
  const s = session;
  const seq = ++s.seq;
  const idx = getCurrentMobileTeamIdx();
  const ping = {type:'hello',nickname:document.getElementById('mbPlayerName')?.value?.trim().slice(0,40)||'',directOK:directFresh(s),animeDuel:true,movies:true,device,seq,sent:performance.now(),rtt:s.rtt};
  const call=s.calls.get(idx+'-'+device);
  ping.ice=call?.pc.iceConnectionState || 'idle';
  ping.brokers=s.clients.map((c,i)=>c.connected && s.ready.has(c) ? c.serverCode : '').join('');
  if (call?.signal && !call.answered && !call.opened) ping.rtc=call.signal;
  publish(idx,ping);
  // An open data channel can silently stop delivering after a Wi-Fi change.
  if (s.channels.size) setTimeout(()=>{
    if (session!==s || s.ack>=seq || !s.ready.size) return;
    publish(idx,{...ping,directOK:directFresh(s),sent:performance.now()},true);
  },650);
}

function receive(idx,msg,channel) {
  if(idx===MAX_TEAMS){if(!channel) hallMessage(session,msg).catch(()=>{});return;}
  if(joining)return;
  if (msg.type==='rtc') {
    if (!channel) handleSignal(session,idx,msg);
    return;
  }
  const direct = !!channel;
  if (mobile) {
    if (msg.type !== 'state' || msg.state?.room !== buzzerState.room) return;
    // A faster broker response can already have advanced the game revision.
    // Accept fresh proof of connectivity without restoring stale game data.
    const echo=msg.echo;
    if (direct && session.channels.has(channel) && echo?.device===device &&
        echo.seq>(session.directSeq||0) && echo.seq<=session.seq &&
        Number.isFinite(echo.sent) && performance.now()-echo.sent<DIRECT_GRACE) {
      session.directAt=Date.now();
      session.directSeq=echo.seq;
      session.ack=Math.max(session.ack,echo.seq);
      if (msg.rev<=revision) {
        session.rtt=Math.round(performance.now()-echo.sent);
        status();
      }
    }
    // Signaling belongs to the attempt, independently of game revisions.
    if (!direct && echo?.device===device && echo.rtc) handleSignal(session,idx,echo.rtc);
    if (msg.rev<=revision) return;

    if (msg.echo?.device===device && Number.isFinite(msg.echo.sent)) {

      session.ack = Math.max(session.ack,msg.echo.seq || 0);

      const now = performance.now();
      const measured=Math.max(0,Math.round(now-msg.echo.sent));
      if (direct || !directFresh(session)) session.rtt=measured;
      const samples = session.samples;
      samples.push({rtt:measured,offset:now-measured/2-msg.hostNow,direct});
      if (samples.length>6) samples.shift();
      const fast = samples.filter(p=>p.direct===direct).sort((a,b)=>a.rtt-b.rtt).slice(0,3);
      fast.sort((a,b)=>a.offset-b.offset);
      session.offset = fast.length===2 ? (fast[0].offset+fast[1].offset)/2 : fast[Math.floor(fast.length/2)].offset;
    }
    revision = msg.rev;
    lastReply = Date.now();
    if (msg.state.round !== buzzerState.round) {
      clearTimeout(session.timer);
      session.unlockAt = Math.min(performance.now()+450,
        (msg.opensAt || 0)+(session.offset ?? performance.now()-msg.hostNow));
      const delay = session.unlockAt-performance.now();
      if(delay>0) session.timer=setTimeout(()=>{if(session) status();},Math.ceil(delay)+2);
    }
    buzzerState = msg.state;
    rosterCache = msg.teams;
    phoneReady = !!rosterCache[idx];
    if (phoneReady && !direct) startDirect(session);
    showEggPhone(msg.eggs, session.offset ?? performance.now()-msg.hostNow);
    showAnimePhone(msg.anime, session.offset ?? performance.now()-msg.hostNow);
    if (!buzzerState.isOpen || buzzerState.round !== pendingPress?.round ||
        buzzerState.presses.some(p=>p.teamIdx===idx) || buzzerState.wrongTeams.includes(idx)) {
      pendingPress = null;
      pending = false;
    }
    status();
    return;
  }
  if (!state.teams[idx] || !/^[a-f0-9]{32}$/.test(msg.device)) return;
  const id = idx+'-'+msg.device;
  const prev = links.get(id);
  const now = Date.now();
  if (msg.type === 'hello') {
    if(!window.lan && session.remote && ['new','checking','connected','completed','failed','disconnected','closed','idle'].includes(msg.ice) && /^[EH]{0,2}$/.test(msg.brokers))
      session.remote[idx]=' · Тел. '+msg.ice+' ('+(msg.brokers||'—')+')';
    if (prev && msg.seq<=prev.seq) {
      if (direct && msg.seq===prev.seq && prev.probeSeq!==msg.seq) {
        // A delayed direct request must also get a chance to prove the route.
        prev.probeSeq=msg.seq;
        if (msg.directOK) {
          prev.direct=true;
          prev.channel=channel;
          updateSyncStatusLabel();
        }
        snapshot(idx,{device:msg.device,sent:msg.sent,seq:msg.seq});
      }
      if (!direct && prev.direct && msg.seq===prev.seq) {
        if (prev.retrySeq===msg.seq) return;
        prev.retrySeq=msg.seq;
        // The repeated request may have raced a delayed but healthy reply.
        if (!msg.directOK) {
          prev.direct=false;
          prev.channel=null;
        }
        updateSyncStatusLabel();
        snapshot(idx,{device:msg.device,sent:msg.sent,seq:msg.seq},true);
      }
      return;
    }
    if (!direct && msg.rtc?.device===msg.device) handleSignal(session,idx,msg.rtc);
    if (direct) session.replies.delete(id);
    session.seenTeams.add(idx);
    const recent = (prev?.recent || []).slice(-4);
    if (Number.isFinite(msg.rtt)) recent.push(msg.rtt);
    const recentDirect=!direct && msg.directOK && prev?.channel && session.channels.has(prev.channel);
    links.set(id,{idx,nickname:typeof msg.nickname==='string'?msg.nickname.slice(0,40):'',probeSeq:direct ? msg.seq : null,movies:msg.movies===true,animeDuel:msg.animeDuel===true,seen:now,seq:msg.seq||0,direct:direct || !!recentDirect,channel:recentDirect ? prev.channel : channel,recent,rtt:Number.isFinite(msg.rtt)?msg.rtt:null});
    snapshot(idx,{device:msg.device,sent:msg.sent,seq:msg.seq},!direct);
    updateSyncStatusLabel();
  } else if (prev && msg.type === 'eggVeto') {
    eggDuel?.receive(idx,msg);
  } else if (prev && msg.type === 'animeAnswer') {
    animeDuel?.receive(idx,msg);
  } else if (prev && msg.type === 'reaction' && typeof msg.emoji === 'string') {
    handleIncomingReaction({teamIdx:idx,emoji:msg.emoji.slice(0,8),reactionId:msg.id});
  } else if (prev && msg.type === 'press' && buzzerState.isOpen &&
             msg.round === buzzerState.round && isQuestionReadyForBuzz()) {
    if (performance.now()+20 < session.opensAt) return;
    if (buzzerState.presses.some(p=>p.teamIdx===idx)) return;
    recordTeamPress(idx,String(msg.name||'').slice(0,40));
  }
}

async function decodePacket(s,topic,bytes,direct=false,signalOnly=false) {
  if (session !== s || bytes.length < 29 || bytes.length > 65536) return;
  const idx = Number(topic.slice(s.base.length).split('/')[0]);
  if (!s.keys[idx] || topic !== s.base+idx+(mobile?'/down':'/up')) return;
  const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),
    additionalData:encoder.encode(topic)},s.keys[idx],bytes.subarray(12));
  const msg=JSON.parse(decoder.decode(data));
  if (session===s && (!signalOnly || msg.type==='rtc')) receive(idx,msg,direct);
}

function connectBroker(s,url) {
  const c = mqtt.connect(url,{connectTimeout:8000,reconnectPeriod:3500,keepalive:15,
    resubscribe:false,queueQoSZero:false,clientId:'si'+randomKey().slice(0,20)});
  c.serverCode=url===brokers[0]?'E':'H';
  s.clients.push(c);
  const probe=s.base+'check/'+randomKey();
  const live=()=>s===session && s.clients.includes(c);
  let pendingCheck, since=Date.now(), checked=0;
  c.checkLink=(now,reset=false)=>{
    if(!live()) return;
    if(s.ready.has(c) && c.connected && !pendingCheck && now-checked>=4000){
      checked=now;
      pendingCheck=randomKey();
      c.publish(probe,pendingCheck);
    }
    const expired=s.ready.has(c) ? pendingCheck && now-checked>6000 : now-since>15000;
    if((expired || reset) && now-(s.lastRepair||0)>2500){
      s.lastRepair=now;
      s.ready.delete(c);
      s.clients.splice(s.clients.indexOf(c),1);
      c.end(true);
      connectBroker(s,url);
      status();
    }
  };
  c.on('connect',()=>{
    // Subscribe to explicit team topics. Some public brokers filter wildcards.
    const topics=mobile ? s.base+(joining?MAX_TEAMS:getCurrentMobileTeamIdx())+'/down' : s.keys.map((_,i)=>s.base+i+'/up');
    if(!live()) return;
    c.subscribe([].concat(topics,probe),(err,grants)=>{
      if (!live() || err || !c.connected || grants?.some(g=>g.qos===128)) return;
      pendingCheck=null; checked=0;
      s.ready.add(c);
      c.checkLink(Date.now());
      if (mobile) { hello(); startDirect(s); }
      status();
    });
  });
  c.on('message',(topic,data,packet)=>{
    if (!live() || packet.retain) return;
    if(topic===probe){
      if(pendingCheck && data.toString()===pendingCheck){
        pendingCheck=null;
        c.verified=Date.now();
      }
      return;
    }
    // Расшифровываем в порядке доставки, даже при одновременных нажатиях.
    s.queue = s.queue.then(()=>decodePacket(s,topic,data)).catch(()=>{});
  });
  c.on('error',e=>console.warn('QR',e.message));
  c.on('close',()=>{if(s.ready.delete(c)) since=Date.now(); c.verified=0; if(live()) status();});
}

async function initRoomStream() {
  if (session) return;
  if (!mobile && !teamKeys) newRoom();
  if (mobile && (Number(getQueryParam('team')) >= MAX_TEAMS || !/^[a-f0-9]{32}$/.test(location.hash.slice(1)) || !/^[A-Z2-9]{6}$/.test(getQueryParam('room')))) {
    lastLinkStatus = 'Ссылка неполная. Откройте свежий QR в Chrome или Safari.';
    return updateSyncStatusLabel();
  }
  lastReply=0; revision=0;
  const s = session = {remote:{},diag:{},replies:new Map(),calls:new Map(),hint:'Проверяем прямую связь…',seenTeams:new Set(),ack:0,samples:[],channels:new Map(),seq:0,directAt:0,clients:[],ready:new Set(),keys:[],queue:Promise.resolve(),
    base:'si-v2/'+buzzerState.room+'/',start:Date.now()};
  status();
  try {
    if(window.lan) return connectLan(s,teamKeys);
    const mqttReady = loadMqtt().then(()=>true,()=>false);
    const keys = mobile ? {[joining?MAX_TEAMS:getCurrentMobileTeamIdx()]:location.hash.slice(1)} : teamKeys;
    for (const [i,key] of Object.entries(keys)) {
      const raw = Uint8Array.from(key.match(/../g),pair=>parseInt(pair,16));
      s.keys[i] = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
    }
    if (s!==session) return;
    if (window.BroadcastChannel) {
      try {
        s.signals=new window.BroadcastChannel(s.base+'signaling');
        s.signals.onmessage=({data})=>{
          if (data?.packet instanceof Uint8Array && typeof data.topic==='string')
            decodePacket(s,data.topic,data.packet,false,true).catch(()=>{});
        };
      } catch {}
    }
    startDirect(s);
    if (await mqttReady && s===session) brokers.forEach(url=>connectBroker(s,url));
  } catch {
    if (session!==s) return;
    stopNetwork();
    loadingMqtt = null;
    lastLinkStatus='Ошибка загрузки QR v3. Откройте HTTPS-сайт и обновите страницу.';
    updateSyncStatusLabel();
  }
}

setInterval(()=>{
  if (!session) return;
  const now = Date.now();
  for(const c of [...session.clients]) c.checkLink(now);
  startDirect(session);
  if (mobile) {
    if (now-lastReply>6500) phoneReady=false;
    // A broker can echo its own probe even when team messages stop arriving.
    if(now-Math.max(session.start,lastReply,session.lastRepair||0)>9000 && session.ready.size){
      const stale=[...session.ready][0];
      stale.checkLink(now,true);
    }
    hello();
    if (pending && (!phoneReady || now-pendingPress.started>4500)) {pending=false;pendingPress=null;}
  } else {
    for (const [id,info] of links) if (now-info.seen>6500) { links.delete(id); session.replies.delete(id); }
  }
  status();
},2000);
function resumeNetwork(){
  if(session && !document.hidden) for(const c of [...session.clients]) c.checkLink(Date.now());
  if (!document.hidden && session && !mobile) syncTeamsRosterToPeers();
  if (mobile && !document.hidden && session) {
    if (Date.now()-lastReply>6500) {
      phoneReady=false;
      session.resumedAt=Date.now();
      session.nextTry=0;
      startDirect(session);
    }
    hello();
    status();
  }
}
document.addEventListener('visibilitychange',resumeNetwork);
window.addEventListener('online',resumeNetwork);
window.addEventListener('pageshow',resumeNetwork);

// The phone offers a negotiated data channel. SDP travels in the same encrypted
// per-team packets as the game. A second broker may deliver the same offer.
function startDirect(s) {
  if(window.lan)return;
  if(joining)return;
  const now=Date.now();
  if (!mobile) {
    for (const [id,call] of s.calls) if (now-call.created>18000 && !links.has(id)) call.stop();
    return;
  }
  if (!window.RTCPeerConnection) {
    s.hint='WebRTC недоступен. Откройте пульт в Chrome или Safari.';
    return;
  }
  if ((!s.ready.size && (!s.signals || now-s.start<4500)) || s.nextTry>now) return;
  const idx=getCurrentMobileTeamIdx();
  const old=s.calls.get(idx+'-'+device);
  if (old && !old.opened) return; // the negotiation has its own timeout
  if (old && old.channel.readyState==='open' &&
      now-Math.max(s.directAt,old.opened,s.resumedAt || 0)<REBUILD_AFTER ||
      old?.healthyAt && old.channel.readyState==='open' && now-old.healthyAt<4000 && now-lastReply<6500) return;
  old?.stop();
  s.nextTry=now+15000;
  s.tries=(s.tries||0)+1;
  beginCall(s,idx,device,++s.seq,null,s.tries%2===1);
}

// Repeat setup messages in the normal encrypted heartbeat until the phone
// confirms the route. Duplicate or delayed broker messages must not restart ICE.
const rtcFailure = {
  unsupported:'На ПК недоступен WebRTC. Проверьте настройки браузера.',
  address:'Браузер ПК не нашёл сетевой адрес для WebRTC.',
  offer:'ПК не смог принять параметры пульта.',
  answer:'ПК не смог создать ответ WebRTC.',
  init:'На ПК не удалось запустить WebRTC.',
  failed:'Прямой маршрут не найден. Проверьте общую сеть и VPN.'
};


function lanAddress(){
  const ip=document.getElementById('lanHost')?.value?.trim() || '';
  const parts=ip.split('.');
  if(parts.length!==4 || !parts.every(p=>/^(0|[1-9]\d{0,2})$/.test(p)&&Number(p)<=255)) return '';
  const [a,b]=parts.map(Number);
  return a===10 || (a===192&&b===168) || (a===172&&b>=16&&b<=31) ? ip : '';
}

// The host may explicitly supply its own LAN address when mDNS is unavailable.
// Keep original browser candidates. Only reuse advertised local UDP ports.
function hostAnswer(sdp,ip){
  if(!ip) return {sdp,extra:0};
  const lines=sdp.split(/\r?\n/), out=[], known=new Set();
  for(const l of lines){
    const p=l.split(' ');
    if(l.startsWith('a=candidate:') && p[2]?.toLowerCase()==='udp' && p[4]===ip) known.add(p[5]);
  }
  let extra=0;
  for(const l of lines){
    out.push(l);
    const p=l.split(' ');
    if(!l.startsWith('a=candidate:') || p[1]!=='1' || p[2]?.toLowerCase()!=='udp' ||
       p[6]!=='typ'||p[7]!=='host'||!p[4].toLowerCase().endsWith('.local')||
       !(+p[5]>=1024 && +p[5]<=65535) || known.has(p[5])) continue;
    known.add(p[5]);
    p[0]='a=candidate:lan'+(++extra);
    p[4]=ip;
    p[3]=String(Math.max(1,Number(p[3])-1));
    out.push(p.join(' '));
  }
  return {sdp:extra ? out.join('\r\n') : sdp,extra};
}
function localCount(sdp){
  return (sdp.match(/^a=candidate:\S+ 1 udp \d+ \S+ \d+ typ host\b/gim)||[]).length;
}

function signalReply(s,idx,phone,attempt,kind,extra={}) {
  if (s!==session) return;
  const id=idx+'-'+phone;
  const packet={type:'rtc',device:phone,attempt,kind,...extra};
  if (s.replies.size>=100 && !s.replies.has(id)) s.replies.delete(s.replies.keys().next().value);
  s.replies.set(id,packet);
  if (kind!=='received') publish(idx,packet,true);
}

function handleSignal(s,idx,msg) {
  if (!/^[a-f0-9]{32}$/.test(msg.device) || !Number.isSafeInteger(msg.attempt)) return;
  const id=idx+'-'+msg.device;
  const call=s.calls.get(id);
  if (mobile) {
    if (msg.device!==device || call?.attempt!==msg.attempt || call.answered || call.opened) return;
    if (msg.kind==='error') {
      call.fail(Object.hasOwn(rtcFailure,msg.code) ? rtcFailure[msg.code] : rtcFailure.failed);
      return;
    }
    if (msg.kind==='received') {
      call.received=true;
      s.hint='ПК получил запрос. Ждём адрес ПК…';
      return;
    }
  }
  if (typeof msg.sdp!=='string' || msg.sdp.length>32000) return;
  if (mobile && msg.kind==='answer') {
    call.answered=true;
    s.hint='Ведущий ответил. Проверяем маршрут…';
    call.pc.setRemoteDescription({type:'answer',sdp:msg.sdp}).catch(()=>call.fail('Браузер не принял ответ ведущего.'));
  } else if (!mobile && msg.kind==='offer') {
    if (call?.attempt>=msg.attempt || s.replies.get(id)?.attempt>=msg.attempt) return;
    if (!window.RTCPeerConnection || (!call && s.calls.size>=60)) {
      signalReply(s,idx,msg.device,msg.attempt,'error',{code:'unsupported'});
      return;
    }
    call?.stop();
    signalReply(s,idx,msg.device,msg.attempt,'received');
    beginCall(s,idx,msg.device,msg.attempt,msg.sdp,msg.lan===true);
  }
}

async function beginCall(s,idx,phone,attempt,offer,lan) {
  const id=idx+'-'+phone;
  let pc,call,stage='init';
  try {
    // Host candidates first. STUN provides additional candidates, never relays game data.
    pc=new window.RTCPeerConnection({iceServers:lan?[]:[{urls:'stun:stun.l.google.com:19302'}]});
    const channel=pc.createDataChannel('quiz',{negotiated:true,id:0,ordered:true});
    channel.binaryType='arraybuffer';
    const current=()=>session===s && s.calls.get(id)===call;
    function stop() {
      if (s.calls.get(id)!==call) return;
      s.calls.delete(id);
      clearTimeout(call.timeout);
      clearInterval(call.probes);
      s.channels.delete(channel);
      for (const l of links.values()) if (l.channel===channel) {
        l.channel=null;
        l.direct=false;
      }
      pc.close();
      if (mobile) s.directAt=0;
    }
    function fail(reason,code="failed") {
      if (!current()) return;
      if(!mobile) s.diag[idx]=(lan?'LAN':'ICE')+' · '+(call.opened?'канал закрылся':code==='failed'?'нет связи · '+pc.iceConnectionState:rtcFailure[code]||code)+(call.summary||'');
      if (!mobile && !call.opened) signalReply(s,idx,phone,attempt,'error',{code});
      stop();
      if (mobile) {
        s.hint=reason;
        s.nextTry=Date.now()+(call.opened ? 800 : 1500);
        if (call.opened) {
          hello();
          setTimeout(()=>{if(session===s) startDirect(s);},850);
        }
      }
      status();
    }
    call={pc,channel,attempt,created:Date.now(),stop,fail};
    s.calls.set(id,call);
    const mode=lan?'LAN':'ICE';
    function report(stage){
      if(!current())return;
      call.stage=mode+' · '+stage+(!call.opened && call.summary || '');
      if(!mobile) s.diag[idx]=call.stage;
      status();
    }
    report('обмен адресами');
    if (mobile) s.hint='Собираем адреса телефона…';
    const blocked='Прямой канал не открылся. Проверьте общую сеть и VPN.';
    call.timeout=setTimeout(()=>fail(call.answered || !mobile ? blocked : call.received ? 'ПК получил запрос, но ответ не дошёл.' : 'Нет подтверждения запроса от ПК.'),lan?9500:18000);
    pc.oniceconnectionstatechange=()=>{if(pc.iceConnectionState==='failed') fail(blocked); else if(!call.opened) report(pc.iceConnectionState);};
    channel.onclose=channel.onerror=()=>fail('Прямой канал прервался. Подключаемся снова…');
    channel.onopen=()=>{
      if (!current()) return;
      clearTimeout(call.timeout);
      call.opened=Date.now();
      if (mobile) {s.nextTry=0;s.tries=0;}
      s.channels.set(channel,idx);
      report('канал открыт');
      pc.getStats().then(stats=>{
        let pair;
        stats.forEach(r=>{if(r.type==='transport' && r.selectedCandidatePairId) pair=stats.get(r.selectedCandidatePairId);});
        if(!pair)return;
        const a=stats.get(pair.localCandidateId),b=stats.get(pair.remoteCandidateId);
        if(a && b) report(a.candidateType+' ↔ '+b.candidateType+' · '+a.protocol);
      }).catch(()=>{});
      if (mobile) {
        s.hint='Проверяем обмен с ведущим…';
        // Independent data-channel round trip, unaffected by game state scheduling.
        call.probes=setInterval(()=>{
          if(!current() || channel.readyState!=='open' || channel.bufferedAmount>16384)return;
          try {channel.send('?'+Math.floor(performance.now()));}catch{}
        },1000);
        hello();
      }
      status();
    };
    channel.onmessage=event=>{
      if (!current()) return;
      if(typeof event.data==='string'){
        const v=event.data;
        if(!mobile && /^\?\d{1,13}$/.test(v) && channel.readyState==='open'){
          try{channel.send('!'+v.slice(1));}catch{}
        }else if(mobile && /^!\d{1,13}$/.test(v)){
          const sent=Number(v.slice(1)),ms=performance.now()-sent;
          if(ms>=0 && ms<4000 && sent>(call.lastProbe||0)){
            call.lastProbe=sent;call.healthyAt=Date.now();
          }
        }
        return;
      }
      const topic=s.base+idx+(mobile?'/down':'/up');
      const data=new Uint8Array(event.data);
      s.queue=s.queue.then(()=>current() && decodePacket(s,topic,data,channel)).catch(()=>{});
    };
    stage='offer';
    if (!mobile) await pc.setRemoteDescription({type:'offer',sdp:offer});
    stage='answer';
    const description=mobile ? await pc.createOffer() : await pc.createAnswer();
    await pc.setLocalDescription(description);
    // Gather candidates once so brokers cannot reorder candidates and SDP.
    if (pc.iceGatheringState!=='complete') await new Promise(resolve=>{
      const timer=setTimeout(resolve,5000);
      // Allow slower interfaces to finish gathering within the same deadline.
      pc.onicegatheringstatechange=()=>{
        if (pc.iceGatheringState==='complete') {clearTimeout(timer);resolve();}
      };
    });
    if (!current()) return;
    const sdp=pc.localDescription.sdp;
    if (!sdp.includes('a=candidate:')) return fail('Браузер телефона не нашёл сетевой адрес для WebRTC.','address');
    if (mobile) {
      call.signal={type:'rtc',device:phone,attempt,kind:'offer',lan,sdp};
      s.hint='Запрос отправлен. Ждём ПК…';
      await publish(idx,call.signal,true);
    } else {
      const answer=hostAnswer(sdp,lanAddress());
      call.summary=' · UDP ПК '+localCount(sdp)+' / пульт '+localCount(offer)+(answer.extra?' · +IP':'');
      report(pc.iceConnectionState);
      signalReply(s,idx,phone,attempt,'answer',{sdp:answer.sdp});
    }
  } catch {
    if (call) call.fail('Не удалось согласовать прямую связь.',stage);
    else {
      pc?.close();
      if (mobile) s.hint='Не удалось запустить WebRTC в этом браузере.';
      else signalReply(s,idx,phone,attempt,'error',{code:'init'});
    }
  }
}

const hallEl=id=>document.getElementById(id);
let hallSignature='', selected=-1, pendingJoin=null, pair, leaving=false, gateSignature='';
function rosterSummary(){
  return state.teams.slice(0,MAX_TEAMS).map((t,i)=>({name:t.name||'Команда '+(i+1),color:t.color,count:[...links.values()].filter(p=>alive(p)&&p.idx===i).length}));
}
function hallRow(tag,t,sub){
  const row=document.createElement(tag),dot=document.createElement('i'),title=document.createElement('span'),label=document.createElement('small');
  dot.style.backgroundColor=t.color||'#69cbff';
  title.textContent=t.name;
  label.textContent=sub;
  row.append(dot,title,label);
  return row;
}
function renderHall(active){
  if(!teamKeys || !hallEl('hall'))return;
  const addr=buildTeamBuzzerUrl(MAX_TEAMS);
  if(!addr)return;
  const u=new URL(addr);
  u.searchParams.delete('team');u.searchParams.set('join','1');
  if(hallEl('openHall').href!==u.href){
    hallEl('openHall').href=u.href;
    drawQrIntoElement(hallEl('hallQR'),u.href,304);
    hallEl('hallRoom').textContent='КОМНАТА  '+buzzerState.room;
    hallEl('copyHall').onclick=async()=>{
      try{await navigator.clipboard.writeText(u.href);hallEl('copyHall').textContent='Ссылка скопирована';
        setTimeout(()=>hallEl('copyHall').textContent='Скопировать ссылку',2000);
      }catch{prompt('Ссылка для игроков',u.href);}
    };
  }
  const teams=rosterSummary();
  const sig=JSON.stringify([teams,active.map(p=>[p.idx,p.nickname,p.direct])]);
  if(sig===hallSignature)return;
  hallSignature=sig;
  hallEl('hallCount').textContent='Команд в игре  '+teams.filter(t=>t.count).length+' из '+teams.length+'  ·  Телефонов  '+active.length;
  hallEl('hallList').replaceChildren(...teams.map((t,i)=>{
    const players=active.filter(p=>p.idx===i);
    const names=players.map(p=>p.nickname).filter(Boolean).join(', ');
    const row=hallRow('div',{...t,name:t.name+(names?' · '+names:'')},!players.length?'Ждём':window.lan?.internet?'Интернет':players.every(p=>p.direct)?'Напрямую':players.some(p=>p.direct)?'Смешанно':'Интернет');
    row.className='hall-row'+(players.length?' live':'');return row;
  }));
}
function openGate(){
  document.body.classList.add('buzzer-only-mode');
  const g=document.createElement('section');g.id='gate';
  g.innerHTML='<form><div class="hall-tag" id="gateRoom"></div><h2>Выберите команду</h2><div id="teamOptions"></div><label>Ваше имя<input id="gateName" placeholder="Необязательно" maxlength="40" autocomplete="nickname"></label><button id="goPlay" disabled>Войти в игру</button><p class="hall-note" id="gateInfo" role="status">Получаем список команд…</p></form>';
  document.body.append(g);g.style.setProperty('display','block','important');
  hallEl('gateRoom').textContent='КОМНАТА  '+buzzerState.room;
  try{hallEl('gateName').value=localStorage.getItem('svoya_v4_buzzer_player_name')||'';}catch{}
  const info=hallEl('gateInfo');
  if((!window.lan && !crypto.subtle) || !/^[a-f0-9]{32}$/.test(location.hash.slice(1)) || !/^[A-Z2-9]{6}$/.test(buzzerState.room)){
    info.textContent='Откройте полный QR в браузере по HTTPS.';return;
  }
  g.querySelector('form').onsubmit=async ev=>{
    ev.preventDefault();
    if(selected<0 || pendingJoin || hallEl('goPlay').disabled)return;
    saveBuzzerPlayerName(hallEl('gateName').value.trim());
    hallEl('goPlay').disabled=true;info.textContent='Подключаем пульт…';
    try{
      let pub;
      if(!window.lan){
      pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['encrypt','decrypt']);
      pub=await crypto.subtle.exportKey('jwk',pair.publicKey);
      }
      pendingJoin={type:'enter',device,idx:selected,pub,nonce:randomKey()};
      askHall();
      setTimeout(()=>{if(!leaving){pendingJoin=null;hallEl('goPlay').disabled=selected<0;info.textContent='Нет ответа. Проверьте комнату и повторите вход.';}},14000);
    }catch{hallEl('goPlay').disabled=false;info.textContent='Не удалось войти. Попробуйте снова.';}
  };
  initRoomStream();
  setTimeout(()=>{if(!gateSignature)info.textContent=window.lan?.internet?'Проверьте интернет и попросите свежий QR.':window.lan?'Проверьте Wi-Fi и отсканируйте новый QR ведущего.':'Нет ответа от ведущего. Проверьте интернет и код комнаты.';},8500);
}
function askHall(){
  if(!leaving && session?.ready.size)publish(MAX_TEAMS,pendingJoin||{type:'list',device},true);
}
async function hallMessage(s,m){
  if(!s || !/^[a-f0-9]{32}$/.test(m.device))return;
  if(!mobile){
    if(!['enter','list'].includes(m.type))return;
    const teams=rosterSummary();
    if(m.type==='list' || !Number.isInteger(m.idx) || !teams[m.idx]){
      if(s.hallSent && Date.now()-s.hallSent<400)return;
      s.hallSent=Date.now();
      return publish(MAX_TEAMS,{type:'roster',device,teams},true);
    }
    if(window.lan) return publish(MAX_TEAMS,{type:'admit',idx:m.idx,nonce:m.nonce,device:m.device,secret:teamKeys[m.idx]});
    if(!/^[a-f0-9]{32}$/.test(m.nonce)||m.pub?.kty!=='RSA'||m.pub.n?.length!==342||m.pub.e!=='AQAB'||m.pub.d)return;
    if(s.joinCache?.nonce===m.nonce && s.joinCache.device===m.device) return publish(MAX_TEAMS,s.joinCache,true);
    const key=await crypto.subtle.importKey('jwk',m.pub,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
    if(s!==session)return;
    const wrapped=await crypto.subtle.encrypt({name:'RSA-OAEP'},key,encoder.encode(teamKeys[m.idx]));
    if(s!==session)return;
    s.joinCache={type:'admit',idx:m.idx,nonce:m.nonce,device:m.device,wrapped:Array.from(new Uint8Array(wrapped))};
    return publish(MAX_TEAMS,s.joinCache,true);
  }
  if(!joining||leaving)return;
  lastReply=Date.now();
  if(m.type==='roster' && !pendingJoin && Array.isArray(m.teams)){
    const teams=m.teams.slice(0,MAX_TEAMS),sig=JSON.stringify(teams);
    if(sig===gateSignature)return;
    gateSignature=sig;
    if(!teams[selected])selected=-1;
    hallEl('teamOptions').replaceChildren(...teams.map((t,i)=>{
      const b=hallRow('button',t,t.count?'В игре · '+t.count:'Свободно');
      b.type='button';b.setAttribute('aria-pressed',String(selected===i));
      b.onclick=()=>{
        if(pendingJoin)return;
        selected=i;
        for(const el of b.parentNode.children)el.setAttribute('aria-pressed',String(el===b));
        hallEl('goPlay').disabled=false;
      };return b;
    }));
    hallEl('goPlay').disabled=selected<0;
    hallEl('gateInfo').textContent='Если ваша команда уже в игре, можно присоединиться к ней.';
  }else if(m.type==='admit' && pendingJoin && m.device===device && m.nonce===pendingJoin.nonce && m.idx===pendingJoin.idx){
    const raw=window.lan ? null : await crypto.subtle.decrypt({name:'RSA-OAEP'},pair.privateKey,new Uint8Array(m.wrapped));
    const secret=window.lan ? m.secret : decoder.decode(raw);
    if(leaving||!/^[a-f0-9]{32}$/.test(secret))return;
    leaving=true;
    const dst=new URL(location.href);dst.searchParams.delete('join');dst.searchParams.set('team',m.idx);dst.hash=secret;
    location.replace(dst.href);
  }
}
