// Network v4: independently verified routes, acknowledged presses and resumable room.
// The host remains the only authority for question state and arrival order.
const mobile = isBuzzerModeActive();
const links = new Map();
let teamKeys, session, revision = 0, pendingPress;
let pending = false, phoneReady = false, answerShown = false;
let lastReply = 0, hostEpoch = 0;
const roomStorageKey = 'svoya_net4_room:' + (location.pathname || '/index.html');
const brokers = ['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt'];
const device = randomKey();
const encoder = new TextEncoder(), decoder = new TextDecoder();
let loadingMqtt, wakeLock, wakeLockPending = false;
const PRESS_TTL = 4500;
const MAX_ROUTE_AGE = 8000;

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
}
function persistRoom() {
  if (mobile) return;
  try { sessionStorage.setItem(roomStorageKey,JSON.stringify({room:buzzerState.room,keys:teamKeys,epoch:hostEpoch})); } catch {}
}
function restoreRoom() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(roomStorageKey));
    if (!saved || !/^[A-Z2-9]{6}$/.test(saved.room) || !Array.isArray(saved.keys) ||
        saved.keys.length!==MAX_TEAMS || !saved.keys.every(k=>/^[a-f0-9]{32}$/.test(k)) ||
        !Number.isSafeInteger(saved.epoch) || saved.epoch<1) return false;
    buzzerState.room=saved.room; teamKeys=saved.keys; hostEpoch=saved.epoch+1;
    buzzerState.round=randomKey(); persistRoom(); return true;
  } catch { return false; }
}
function newRoom() {
  buzzerState.room = generateRoomCode();
  teamKeys = Array.from({length:MAX_TEAMS}, randomKey);
  revision=0; hostEpoch=1; persistRoom();
}

function routeAge(r) { return Math.min(MAX_ROUTE_AGE,Math.max(3500,2000+4*(r.rtt||0))); }
function routeLive(r,now=Date.now()) { return r.confirmed!==false && r.lastEcho!=null && now-r.lastEcho<=routeAge(r); }
function routeLabel(r) {
  return r.kind==='rtc' ? (r.ice==='relay'?'WebRTC · TURN':r.ice==='p2p'?'WebRTC · P2P':'WebRTC · маршрут неизвестен') : r.label;
}
function routeInfo(r,now=Date.now()) {
  return routeLabel(r)+' '+(r.active?.()===false?'×':routeLive(r,now)?'✓':'…')+(r.rtt==null?'':' '+r.rtt+' мс');
}
function routesFor(s,idx) {
  if(!s) return [];
  return [...s.routes].filter(r=>r.active() && (r.idx==null || r.idx===idx));
}
function updateSyncStatusLabel() {
  if (mobile) return updateMobileBuzzerUI();
  const statusEl=document.getElementById('qrSyncStatus');
  if(statusEl) statusEl.textContent=lastLinkStatus+' · Телефонов: '+links.size;
  const now=Date.now();
  state.teams.forEach((team,i)=>{
    const el=document.getElementById('presence'+i); if(!el)return;
    const list=[...links.values()].filter(l=>l.idx===i && now-l.seen<=MAX_ROUTE_AGE);
    const stats=list.map(l=>{
      const live=[...l.routes.values()].filter(r=>routeLive(r,now));
      return live.length?live.map(r=>routeInfo(r,now)).join(' / '):'восстановление';
    });
    const connected=list.filter(l=>[...l.routes.values()].some(r=>routeLive(r,now))).length;
    el.textContent=connected?'🟢 '+connected+' на связи · '+stats.join('; '):
      list.length?'🟡 Восстановление…':'Ждём подключения';
  });
}

function loadMqtt() {
  if (window.mqtt) return Promise.resolve();
  if (!loadingMqtt) loadingMqtt = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'js/mqtt.min.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  }).catch(e=>{loadingMqtt=null;throw e;});
  return loadingMqtt;
}
function status() {
  if (!session) return;
  const s=session, now=Date.now();
  const routes=routesFor(s,mobile?getCurrentMobileTeamIdx():null);
  const online=routes.length>0 || (!mobile && (s.peer?.open || [...s.routes].some(r=>r.active())));
  if (mobile) {
    const live=routes.filter(r=>routeLive(r,now));
    phoneReady=live.length>0 && !!rosterCache[getCurrentMobileTeamIdx()] && s.acceptEpoch>0;
    const diagnostics=[...s.routes].map(r=>routeInfo(r,now));
    if(![...s.routes].some(r=>r.kind==='rtc'))diagnostics.unshift('WebRTC …');
    for(let i=0;i<brokers.length;i++)if(![...s.routes].some(r=>r.id==='mqtt'+i))diagnostics.push((i===0?'EMQX':'HiveMQ')+' …');
    lastLinkStatus=(phoneReady?'🟢 На связи · QR v4':
      online?'🟡 Ждём подтверждения ведущего · QR v4':'🟡 Восстановление связи · QR v4')+' · '+diagnostics.join(' / ');
  } else {
    lastLinkStatus=online?'🟢 Комната готова · QR v4':
      now-s.start<8500?'Соединяемся…':'🟡 Сеть не отвечает. Восстанавливаем…';
  }
  updateSyncStatusLabel();
  if (mobile && !phoneReady) document.getElementById('mbPressBtn').textContent=online?'ЖДЁМ ВЕДУЩЕГО':'ПОДКЛЮЧЕНИЕ…';
  if (mobile && phoneReady && waitingForStart()) {
    document.getElementById('mbPressBtn').textContent='ПРИГОТОВЬТЕСЬ';
    document.getElementById('mbStatusBox').textContent=lastLinkStatus;
  }
}
function clearPending() {
  pendingPress=null; pending=false;
}
function stopNetwork() {
  if (mobile) { showAnimePhone(null); showEggPhone(null); }
  const old=session; session=null;
  phoneReady=false; clearPending(); links.clear();
  lastReply=0;
  clearTimeout(old?.timer);
  clearTimeout(old?.directTimer);
  if(old) {
    old.peer?.destroy();
    old.clients.forEach(c=>c.end(true));
    old.routes.clear();
  }
}
function publish(idx,body,onlyRoute) {
  const s=session;
  if (!s || !s.keys[idx]) return Promise.resolve();
  const topic=s.base+idx+(mobile?'/up':'/down');
  const currentRoutes=onlyRoute?[onlyRoute]:routesFor(s,idx);
  if(!currentRoutes.length)return Promise.resolve();
  return (async()=>{
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=encoder.encode(JSON.stringify(body));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(topic)},s.keys[idx],bytes);
    if(session!==s)return;
    const packet=new Uint8Array(12+ciphertext.byteLength);
    packet.set(iv);packet.set(new Uint8Array(ciphertext),12);
    for(const r of currentRoutes) {
      if(!r.active() || (r.idx!=null&&r.idx!==idx))continue;
      try { r.send(topic,packet); } catch(e) { console.warn('QR v4 send',r.kind,e.message); }
    }
  })().catch(e=>console.warn('QR v4 encrypt',e.message));
}

function waitingForStart() { return buzzerState.isOpen && session?.unlockAt>performance.now(); }
function snapshot(idx,echo,route) {
  const rev=++revision;
  if(!route&&session)session.teamRevisions.set(idx,rev);
  return publish(idx,{type:'state',room:buzzerState.room,epoch:hostEpoch,echo,rev,
    hostNow:performance.now(),opensAt:session?.opensAt,eggs:eggDuel?.view(idx),anime:animeDuel?.view(idx),state:buzzerState,teams:getCompactRoster()},route);
}
function syncTeamsRosterToPeers() {
  if(mobile)return;
  if(session && session.round!==buzzerState.round) {
    session.round=buzzerState.round;
    session.receipts.clear();
    const teams=new Set([...links.values()].map(l=>l.idx));
    const maxRtt=Math.max(0,...[...links.values()].map(l=>l.direct?l.rtt??0:Math.max(400,...l.recent)));
    const lead=teams.size>1&&maxRtt>60?Math.min(450,Math.ceil(maxRtt*0.65)+45):0;
    session.opensAt=buzzerState.isOpen?performance.now()+lead:0;
    if(buzzerState.isOpen) {
      const current=session,round=buzzerState.round;
      setTimeout(()=>{if(session===current&&buzzerState.round===round&&buzzerState.isOpen)
        for(const idx of teams)snapshot(idx);},350);
    }
  }
  for(const idx of new Set([...links.values()].map(l=>l.idx)))snapshot(idx);
  updateSyncStatusLabel();
}
function canPress() {
  const i=getCurrentMobileTeamIdx();
  return !!session && routesFor(session,i).some(r=>routeLive(r)) && phoneReady && !waitingForStart() && !pending &&
    buzzerState.isOpen && !buzzerState.wrongTeams.includes(i) && !buzzerState.presses.some(p=>p.teamIdx===i);
}
function retryPress() {
  const p=pendingPress;
  if(!p || !session)return;
  if(Date.now()-p.started>PRESS_TTL || p.round!==buzzerState.round || p.epoch!==session.acceptEpoch ||
     !buzzerState.isOpen || buzzerState.wrongTeams.includes(getCurrentMobileTeamIdx())) {clearPending();status();return;}
  if(phoneReady&&!p.acknowledged)publish(getCurrentMobileTeamIdx(),p);
}
function sendPress(name) {
  if(!canPress())return;
  pending=true;
  const request=pendingPress={type:'press',device,id:randomKey(),round:buzzerState.round,epoch:session.acceptEpoch,name,started:Date.now()};
  retryPress();
  for(const delay of [220,650,1500,3000])setTimeout(()=>{if(pendingPress===request)retryPress();},delay);
  updateMobileBuzzerUI();
}
function sendReaction(emoji,id=randomKey()) {
  if(phoneReady)publish(getCurrentMobileTeamIdx(),{type:'reaction',device,emoji,id});
}
function hello(onlyRoute) {
  const s=session;if(!mobile||!s)return;
  const idx=getCurrentMobileTeamIdx();
  for(const r of onlyRoute?[onlyRoute]:routesFor(s,idx)){
    if(!r.active())continue;
    const seq=++s.seq,sent=performance.now();
    r.pings.set(seq,sent);
    while(r.pings.size>12)r.pings.delete(r.pings.keys().next().value);
    publish(idx,{type:'hello',animeDuel:true,movies:true,device,seq,sent,rtt:r.rtt,confirmed:routeLive(r),epoch:s.acceptEpoch,rev:revision},r);
  }
}
function ack(idx,msg,result) {
  return publish(idx,{type:'pressAck',room:buzzerState.room,epoch:hostEpoch,device:msg.device,id:msg.id,round:msg.round,result});
}
function receive(idx,msg,route) {
  const s=session;if(!s||!route)return;
  if(mobile) {
    if(msg.room!==buzzerState.room || !Number.isSafeInteger(msg.epoch) || msg.epoch<1 || msg.epoch<s.acceptEpoch)return;
    if(msg.type==='pressAck') {
      if(msg.epoch!==s.acceptEpoch || msg.device!==device || msg.id!==pendingPress?.id || msg.round!==pendingPress.round)return;
      if(msg.result==='accepted'||msg.result==='already') {pendingPress.acknowledged=true;hello();status();}
      else if(msg.result==='closed') {clearPending();hello();status();}
      return;
    }
    const pong=msg.type==='pong';
    if(pong?msg.epoch!==s.acceptEpoch:msg.type!=='state'||msg.state?.room!==buzzerState.room||!Number.isSafeInteger(msg.rev))return;
    if(!Number.isFinite(msg.hostNow))return;
    if(msg.epoch>s.acceptEpoch) {
      s.acceptEpoch=msg.epoch;revision=0;clearPending();s.samples=[];s.offset=undefined;
      clearTimeout(s.timer);s.unlockAt=0;
      for(const r of s.routes){r.lastEcho=null;r.rtt=null;}
    }
    const now=performance.now();
    // Update route health before discarding out-of-order state. Only our own
    // fresh, correlated round-trip ping can mark a route healthy.
    if(msg.echo?.device===device && route.pings.has(msg.echo.seq)) {
      const sent=route.pings.get(msg.echo.seq);route.pings.delete(msg.echo.seq);
      const rtt=now-sent;
      if(rtt>=0 && rtt<=MAX_ROUTE_AGE && msg.echo.seq>(route.lastEchoSeq||0)) {
        route.lastEchoSeq=msg.echo.seq;route.lastEcho=Date.now();route.rtt=Math.round(rtt);lastReply=Date.now();
        const samples=s.samples;samples.push({rtt,offset:now-rtt/2-msg.hostNow,route:route.id});
        if(samples.length>12)samples.shift();
        const fast=samples.slice().sort((a,b)=>a.rtt-b.rtt).slice(0,3).sort((a,b)=>a.offset-b.offset);
        s.offset=fast[Math.floor(fast.length/2)].offset;
      }
    }
    if(pong||msg.rev<=revision){status();return;}
    revision=msg.rev;lastReply=Date.now();
    if(msg.state.round!==buzzerState.round) {
      clearTimeout(s.timer);
      s.unlockAt=Math.min(now+450,(msg.opensAt||0)+(s.offset??now-msg.hostNow));
      const delay=s.unlockAt-now;
      if(delay>0)s.timer=setTimeout(()=>{if(session===s)status();},Math.ceil(delay)+2);
    }
    buzzerState=msg.state;rosterCache=msg.teams;
    if(!buzzerState.isOpen||buzzerState.round!==pendingPress?.round||buzzerState.presses.some(p=>p.teamIdx===idx)||buzzerState.wrongTeams.includes(idx))clearPending();
    status();
    showEggPhone(msg.eggs,s.offset??now-msg.hostNow);
    showAnimePhone(msg.anime,s.offset??now-msg.hostNow);
    return;
  }
  if(!state.teams[idx]||!/^[a-f0-9]{32}$/.test(msg.device))return;
  const id=idx+'-'+msg.device,prev=links.get(id),now=Date.now();
  if(msg.type==='hello') {
    if(!Number.isSafeInteger(msg.seq)||!Number.isFinite(msg.sent))return;
    const l=prev||{idx,routes:new Map(),recent:[]};
    const old=l.routes.get(route.id);
    if(old&&msg.seq<=old.seq)return;
    const rtt=Number.isFinite(msg.rtt)&&msg.rtt>=0&&msg.rtt<=MAX_ROUTE_AGE?msg.rtt:null;
    l.routes.set(route.id,{id:route.id,kind:route.kind,label:route.label,ice:route.ice,seq:msg.seq,lastEcho:now,rtt,confirmed:msg.confirmed===true});
    for(const [key,r] of l.routes)if(now-r.lastEcho>MAX_ROUTE_AGE)l.routes.delete(key);
    const live=[...l.routes.values()].filter(r=>routeLive(r,now));
    const times=live.map(r=>r.rtt).filter(v=>v!=null);
    l.seen=now;l.movies=msg.movies===true;l.animeDuel=msg.animeDuel===true;
    l.direct=live.some(r=>r.kind==='rtc'&&r.ice==='p2p');l.rtt=times.length?Math.min(...times):null;
    if(l.rtt!=null)l.recent=[...l.recent.slice(-4),l.rtt];
    links.set(id,l);
    const echo={device:msg.device,seq:msg.seq,sent:msg.sent};
    // Keep heartbeat packets small. A full snapshot is sent on join, host
    // restart, missed state, or periodic repair; all game updates still broadcast.
    if(!prev||msg.epoch!==hostEpoch||!Number.isSafeInteger(msg.rev)||msg.rev<(s.teamRevisions.get(idx)||0)||
       l.lastFull==null||now-l.lastFull>=8000) {
      l.lastFull=now;snapshot(idx,echo,route);
    }else publish(idx,{type:'pong',room:buzzerState.room,epoch:hostEpoch,echo,hostNow:performance.now()},route);
    updateSyncStatusLabel();
  } else if(prev && msg.type==='eggVeto') eggDuel?.receive(idx,msg);
  else if(prev && msg.type==='animeAnswer') animeDuel?.receive(idx,msg);
  else if(prev && msg.type==='reaction'&&typeof msg.emoji==='string')
    handleIncomingReaction({teamIdx:idx,emoji:msg.emoji.slice(0,8),reactionId:msg.id});
  else if(prev && msg.type==='press' && /^[a-f0-9]{32}$/.test(msg.id) && msg.epoch===hostEpoch) {
    const receiptKey=id+'-'+msg.id;
    if(s.receipts.has(receiptKey)){ack(idx,msg,s.receipts.get(receiptKey));return;}
    let result;
    if(msg.round!==buzzerState.round||!buzzerState.isOpen||!isQuestionReadyForBuzz()||buzzerState.wrongTeams.includes(idx))result='closed';
    else if(buzzerState.presses.some(p=>p.teamIdx===idx))result='already';
    else {
      if(performance.now()+20<s.opensAt)return; // retry before unlock, not a final rejection
      recordTeamPress(idx,String(msg.name||'').slice(0,40));
      result=buzzerState.presses.some(p=>p.teamIdx===idx)?'accepted':'closed';
    }
    s.receipts.set(receiptKey,result);
    if(s.receipts.size>2048)s.receipts.delete(s.receipts.keys().next().value);
    ack(idx,msg,result);
  }
}
async function decodePacket(s,topic,bytes,route) {
  if(session!==s||bytes.length<29||bytes.length>65536)return;
  const idx=Number(topic.slice(s.base.length).split('/')[0]);
  if(!s.keys[idx]||topic!==s.base+idx+(mobile?'/down':'/up'))return;
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encoder.encode(topic)},s.keys[idx],bytes.subarray(12));
  if(session===s&&route.active())receive(idx,JSON.parse(decoder.decode(data)),route);
}
function enqueue(s,topic,bytes,route) {
  // One queue preserves delivery order for simultaneous button presses.
  s.queue=s.queue.then(()=>decodePacket(s,topic,bytes,route)).catch(()=>{});
}
function connectBroker(s,url,i) {
  const c=mqtt.connect(url,{connectTimeout:5000,reconnectPeriod:1000+Math.floor(Math.random()*250),keepalive:10,
    resubscribe:false,queueQoSZero:false,clientId:'si'+randomKey().slice(0,20)});
  s.clients.push(c);
  const r={id:'mqtt'+i,kind:'mqtt',label:i===0?'EMQX':'HiveMQ',pings:new Map(),lastEcho:null,ready:false,
    active:()=>r.ready&&c.connected,send:(topic,packet)=>c.publish(topic,packet,{qos:0,retain:false})};
  s.routes.add(r);
  c.on('connect',()=>{
    if(s!==session)return;
    const generation=r.generation=(r.generation||0)+1;
    c.subscribe(s.base+(mobile?getCurrentMobileTeamIdx()+'/down':'+/up'),(err,grants)=>{
      if(s!==session||!c.connected||generation!==r.generation)return;
      if(err||!grants?.length||grants[0].qos===128){r.ready=false;setTimeout(()=>{if(session===s&&c.connected&&!r.ready)c.reconnect();},1200);return;}
      r.ready=true;r.lastEcho=null;r.pings.clear();
      if(mobile)hello(r);status();
    });
  });
  c.on('message',(topic,data,packet)=>{if(!packet.retain)enqueue(s,topic,data,r);});
  const offline=()=>{r.generation=(r.generation||0)+1;r.ready=false;r.lastEcho=null;r.pings.clear();if(session===s)status();};
  c.on('offline',offline);c.on('close',offline);
  c.on('error',e=>console.warn('QR v4',r.label,e.message));
}
async function initRoomStream() {
  if(session)return;
  if(!mobile&&!teamKeys&&!restoreRoom()){newRoom();return;}
  if(mobile&&(!/^\d+$/.test(getQueryParam('team')||'')||Number(getQueryParam('team'))>=MAX_TEAMS||
      !/^[a-f0-9]{32}$/.test(location.hash.slice(1))||!/^[A-Z2-9]{6}$/.test(getQueryParam('room')||''))){
    lastLinkStatus='Ссылка неполная. Откройте свежий QR в Chrome или Safari.';return updateSyncStatusLabel();
  }
  const s=session={samples:[],routes:new Set(),clients:[],keys:[],queue:Promise.resolve(),receipts:new Map(),teamRevisions:new Map(),
    seq:0,acceptEpoch:0,base:'si-v4/'+buzzerState.room+'/',start:Date.now(),nextDirectAt:0,directDelay:0};
  revision=0;status();
  try {
    const mqttReady=loadMqtt().then(()=>true,()=>false);
    const keys=mobile?{[getCurrentMobileTeamIdx()]:location.hash.slice(1)}:teamKeys;
    for(const [i,key] of Object.entries(keys)){
      const raw=Uint8Array.from(key.match(/../g),p=>parseInt(p,16));
      s.keys[i]=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
    }
    if(session!==s)return;
    s.initialized=true;startDirect(s);
    if(await mqttReady&&session===s)brokers.forEach((url,i)=>{try{connectBroker(s,url,i);}catch(e){console.warn('QR v4 broker',e.message);}});
  }catch(e){
    if(session!==s)return;
    stopNetwork();lastLinkStatus='Ошибка QR v4. Откройте HTTPS-сайт и обновите страницу.';updateSyncStatusLabel();
  }
}

function scheduleDirect(s) {
  if(session!==s)return;
  if(s.directTimer)return;
  s.directDelay=Math.min(10000,s.directDelay?Math.round(s.directDelay*1.7):1000);
  const delay=s.directDelay+Math.floor(Math.random()*250);
  s.nextDirectAt=Date.now()+delay;
  s.directTimer=setTimeout(()=>{s.directTimer=null;startDirect(s);},delay);
}
async function inspectIce(r,channel) {
  try {
    const pc=channel.peerConnection;
    if(!pc?.getStats)return;
    const stats=await pc.getStats();
    let pair;
    for(const row of stats.values())if(row.type==='transport'&&row.selectedCandidatePairId)pair=stats.get(row.selectedCandidatePairId);
    if(!pair)for(const row of stats.values())if(row.type==='candidate-pair'&&row.nominated&&row.state==='succeeded'){pair=row;break;}
    if(!pair)return;
    const local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId);
    if(local?.candidateType&&remote?.candidateType)r.ice=[local.candidateType,remote.candidateType].includes('relay')?'relay':'p2p';
  }catch{}
}
function bindDirect(s,peer,channel,idx) {
  if(session!==s||peer!==s.peer||!Number.isInteger(idx)||!s.keys[idx]){channel.close();return;}
  const r={id:'rtc:'+randomKey(),kind:'rtc',idx,pings:new Map(),lastEcho:null,created:Date.now(),
    channel,active:()=>session===s&&peer===s.peer&&channel.open&&!r.closed,send:(_,packet)=>channel.send(packet.buffer)};
  s.routes.add(r);
  if(mobile)s.connectingDirect=r;
  const remove=()=>{
    if(r.closed)return;
    r.closed=true;s.routes.delete(r);
    if(s.connectingDirect===r)s.connectingDirect=null;
    try{channel.close();}catch{}
    if(session===s){if(mobile)scheduleDirect(s);status();}
  };
  r.remove=remove;
  channel.on('open',()=>{
    if(session!==s||peer!==s.peer)return remove();
    if(s.connectingDirect===r)s.connectingDirect=null;
    if(mobile){s.directDelay=0;s.nextDirectAt=0;hello(r);}
    inspectIce(r,channel);status();
  });
  channel.on('data',data=>{
    if(!r.active())return;
    enqueue(s,s.base+idx+(mobile?'/down':'/up'),new Uint8Array(data),r);
  });
  channel.on('close',remove);channel.on('error',remove);
}
function startDirect(s) {
  if(session!==s||!s.initialized||!window.Peer||!window.RTCPeerConnection)return;
  const now=Date.now();if(s.nextDirectAt>now)return;
  const liveRTC=[...s.routes].filter(r=>r.kind==='rtc'&&r.active());
  const peer=s.peer;
  if(peer&&!peer.destroyed) {
    if(peer.disconnected) {
      s.nextDirectAt=now+3000;
      try{peer.reconnect();}catch{}
      return; // signalling can reconnect without destroying working data channels
    }
    if(peer.open) {
      if(!mobile||liveRTC.length||s.connectingDirect)return;
      try{bindDirect(s,peer,peer.connect('quiz4-'+buzzerState.room,{metadata:{idx:getCurrentMobileTeamIdx()},serialization:'raw',reliable:true}),getCurrentMobileTeamIdx());}
      catch{scheduleDirect(s);}
      return;
    }
    if(now-s.peerStarted<8000||liveRTC.length)return;
    s.peer=null;try{peer.destroy();}catch{}
  }
  let p;
  try{p=s.peer=new Peer(mobile?'p'+randomKey():'quiz4-'+buzzerState.room,{secure:true,debug:0});}
  catch{scheduleDirect(s);return;}
  s.peerStarted=now;
  const current=()=>session===s&&s.peer===p;
  p.on('open',()=>{if(current()){s.nextDirectAt=0;status();startDirect(s);}});
  p.on('connection',channel=>{if(!current()||mobile)channel.close();else bindDirect(s,p,channel,channel.metadata?.idx);});
  p.on('error',err=>{
    if(!current())return;
    if(mobile&&err.type==='peer-unavailable'&&s.connectingDirect)s.connectingDirect.remove();
    scheduleDirect(s);
  });
  p.on('disconnected',()=>{if(current())scheduleDirect(s);});
  p.on('close',()=>{if(current()){s.peer=null;scheduleDirect(s);}});
}
function tickNetwork() {
  const s=session;if(!s||!s.initialized)return;
  const now=Date.now();
  if(mobile){
    for(const r of s.routes)if(r.kind==='rtc'){
      if(!r.active()&&now-r.created>8000)r.remove();
      else if(r.active()&&now-(r.lastEcho??r.created)>Math.max(5000,routeAge(r)))r.remove();
      else if(r.active()&&(!r.iceChecked||now-r.iceChecked>3000)){r.iceChecked=now;inspectIce(r,r.channel);}
    }
    hello();
    status();
    if(pendingPress)retryPress();
  }else{
    for(const [id,l] of links)if(now-l.seen>MAX_ROUTE_AGE)links.delete(id);
    for(const r of s.routes)if(r.kind==='rtc'&&r.active()&&(!r.iceChecked||now-r.iceChecked>3000)){r.iceChecked=now;inspectIce(r,r.channel);}
    status();
  }
  startDirect(s);
}
setInterval(tickNetwork,1000);
async function keepScreenAwake(){
  if(!mobile||document.hidden||wakeLock||wakeLockPending||!navigator.wakeLock)return;
  wakeLockPending=true;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if(document.hidden){await lock.release();return;}
    wakeLock=lock;lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;});
  }catch{}finally{wakeLockPending=false;}
}
function resumeNetwork(){
  if(!session)return;
  if(mobile){
    keepScreenAwake();status();hello();
    if(pendingPress)retryPress();
  }else syncTeamsRosterToPeers();
  startDirect(session);
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)resumeNetwork();
  else if(wakeLock){const lock=wakeLock;wakeLock=null;lock.release().catch(()=>{});}
});
document.addEventListener('pointerdown',()=>{if(mobile)keepScreenAwake();},{passive:true});
window.addEventListener('online',resumeNetwork);
window.addEventListener('pageshow',resumeNetwork);
