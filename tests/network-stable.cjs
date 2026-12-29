/* Offline regression checks: actual application scripts, lightweight DOM double, no external network. */
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const path = require('node:path');
const {EventEmitter}=require('node:events');
let clock=100000;
class TestDate extends Date {static now(){return clock;}}
const perf={now:()=>clock-100000};
const root=path.resolve(__dirname,'..'), html=fs.readFileSync(path.join(root,'index.html'),'utf8');
class Element {
  constructor(tag='div') { this.tagName=tag.toUpperCase(); this.children=[]; this.value=''; this.textContent=''; this.style={setProperty(k,v){this[k]=v}}; this.dataset={}; this.className=''; this.classList={add:(...c)=>{this.className=[...new Set([...this.className.split(' '),...c])].join(' ')},remove:(...c)=>{this.className=this.className.split(' ').filter(x=>!c.includes(x)).join(' ')},contains:c=>this.className.split(' ').includes(c),toggle:(c,v)=>{v=v??!this.classList.contains(c);this.classList[v?'add':'remove'](c);return v}};}
  appendChild(x){this.children.push(...(x.tagName==='FRAGMENT'?x.children:[x])); return x;}
  append(...x){x.forEach(v=>this.appendChild(v));}
  replaceChildren(...x){this.children=[];this.append(...x);}
  set innerHTML(v){this.children=[];this._html=v;} get innerHTML(){return this._html||this.textContent;}
  addEventListener(){} setAttribute(k,v){this[k]=v;} removeAttribute(k){delete this[k];}
  querySelectorAll(s){let out=[]; for(const x of this.children){if(s.startsWith('.')?x.classList.contains(s.slice(1)):x.tagName.toLowerCase()===s)out.push(x);out.push(...x.querySelectorAll(s));}return out;}
  querySelector(s){return this.querySelectorAll(s)[0]||null;}
  cloneNode(){return this;} getContext(){return {};} focus(){} scrollIntoView(){} pause(){}
}
function makeContext(saved={},search='',hash='',roomStore=new Map(),hub){
 const ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
 const document={getElementById:id=>ids.get(id)||null, createElement:t=>new Element(t),createDocumentFragment:()=>new Element('fragment'),body:new Element('body'),documentElement:new Element('html'),head:new Element('head'),addEventListener(){},querySelectorAll:s=>s==='#scoreboard .team-card'?ids.get('scoreboard').querySelectorAll('.team-card'):s.startsWith('#cardManagerList input')?ids.get('cardManagerList').querySelectorAll('input').filter(x=>!s.endsWith(':checked')||x.checked):[],querySelector:s=>null};
 const data=new Map(Object.entries(saved)), localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
 const location={search,hash,pathname:'/index.html',protocol:'https:',origin:'https://test.local',href:'https://test.local/index.html'+search+hash};
 const sessionStorage={getItem:k=>roomStore.get(k)||null,setItem:(k,v)=>roomStore.set(k,String(v))};
 const ctx=vm.createContext({document,location,localStorage,sessionStorage,console,Date:TestDate,URL,URLSearchParams,TextEncoder,TextDecoder,crypto:require('node:crypto').webcrypto,performance:perf,navigator:{},mqtt:hub,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},confirm:()=>true,alert(){},fetch:async()=>{throw Error('offline')}});
 ctx.window=ctx; ctx.addEventListener=()=>{};
 for(const m of html.matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"/g)){
  if(m[1].startsWith('vendor/')||m[1].endsWith('.min.js'))continue;
  vm.runInContext(fs.readFileSync(path.join(root,m[1]),'utf8'),ctx,{filename:m[1]});
 }
 return {ctx,ids,data,roomStore,run:s=>vm.runInContext(s,ctx)};
}

// The actual application runs in independent host/phone contexts. Fake MQTT
// transports give deterministic packet loss, delay and reconnection; AES-GCM is real.
function createHub(){
 const clients=new Set();
 const hub={clients,drop:()=>false,connect(url){
   const c=new EventEmitter(); c.url=url;c.connected=false;c.topics=[];
   c.subscribe=(topic,cb)=>{c.topics.push(topic);queueMicrotask(()=>cb(null,[{qos:0}]));};
   c.publish=(topic,bytes)=>{for(const t of clients)if(t!==c&&t.url===url&&t.connected&&t.topics.some(x=>x===topic||(x.includes('+')&&topic.startsWith(x.split('+')[0])&&topic.endsWith(x.split('+')[1])))&&!hub.drop(url,topic))queueMicrotask(()=>t.emit('message',topic,new Uint8Array(bytes),{retain:false}));};
   c.end=()=>{c.connected=false;clients.delete(c);c.emit('close');};
   c.reconnect=()=>{c.connected=true;c.topics=[];queueMicrotask(()=>c.emit('connect'));};
   clients.add(c);queueMicrotask(()=>{c.connected=true;c.emit('connect');});return c;
 }};return hub;
}
async function settle(){for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,5));}
function check(label,condition){assert.ok(condition,label);console.log('PASS',label);}
async function main(){
 const hub=createHub(),store=new Map(),g=makeContext({},'', '',store,hub),r=g.run;
 check('actual 7 categories / 63 questions; 10 team slots',r('state.topics.length===7 && state.topics.every(t=>t.questions.length===9) && MAX_TEAMS===10')&&g.ids.get('boardTable').children[0].children.length===7);

 // Correct the broken default Fish link, migrate existing saves, and leave custom images alone.
 const fishExpr = "state.topics.find(t=>t.title==='Мемология').questions.find(q=>q.points===300).subtopics.find(s=>s.name==='Старые мемы')";
 const fish=r(fishExpr+'.image');
 check('Fish default points to the existing PNG',fish==='media/images/memology/fish.png');
 for(const [oldImage,expected] of [
   ['media/images/memology/fish.jpg','media/images/memology/fish.png'],
   ['https://knyazev1234-ui.github.io/svoya-igra/media/images/memology/fish.jpg?x=1','media/images/memology/fish.png'],
   ['https://raw.githubusercontent.com/knyazev1234-ui/svoya-igra/main/media/images/memology/fish.jpg','media/images/memology/fish.png'],
   ['https://example.com/custom.jpg','https://example.com/custom.jpg']
 ]) {
   const source=r('JSON.parse(JSON.stringify(state.topics))');
   const card=source.find(t=>t.title==='Мемология').questions.find(q=>q.points===300).subtopics.find(s=>s.name==='Старые мемы');
   Object.assign(card,{image:oldImage,played:true,points:350,q:'Свой текст'});
   const teams=r('JSON.parse(JSON.stringify(state.teams))');teams[0].score=1234;
   const migrated=makeContext({'svoya_v4_topics':JSON.stringify(source),'svoya_v4_teams':JSON.stringify(teams)});
   const m=migrated.run;
   assert.equal(m(fishExpr+'.image'),expected);
   assert.equal(m(fishExpr+'.q'),'Свой текст');
   assert.equal(m(fishExpr+'.points'),350);
   assert.equal(m(fishExpr+'.played'),true);
   assert.equal(m('state.teams[0].score'),1234);
   const saved=JSON.parse(migrated.data.get('svoya_v4_topics'));
   assert.equal(saved.find(t=>t.title==='Мемология').questions.find(q=>q.points===300).subtopics.find(s=>s.name==='Старые мемы').image,expected);
 }
 console.log('PASS Fish saved-image migration preserves custom image, text, cost, played flag and scores');
 r('initRoomStream()');await settle();
 const room=r('buzzerState.room'),key=r('teamKeys[0]');
 const phone=makeContext({},'?buzzer=1&team=0&room='+room,'#'+key,new Map(),hub),p=phone.run;
 await settle();
 check('phone establishes independently verified routes',p('phoneReady && session.routes.size===2 && [...session.routes].every(x=>routeLive(x))'));
 clock+=1000;p('hello()');await settle();
 check('host sees two confirmed routes',r('[...links.values()][0].routes.size===2 && [...links.values()][0].routes.values().next().value.confirmed'));
 // State with a lower revision must not erase the route's valid fresh echo.
 p(`{const route=[...session.routes][1];const seq=++session.seq;route.pings.set(seq,performance.now()-15);receive(0,{type:'state',room:buzzerState.room,epoch:session.acceptEpoch,rev:revision-1,echo:{device,seq},hostNow:performance.now(),state:{room:buzzerState.room}},route);}`);
 check('fresh echo updates route despite old state revision',p('[...session.routes][1].rtt===15'));
 // A single broken transport must not disable the phone.
 p('session.clients[0].connected=false;session.clients[0].emit("close")');await settle();
 check('one broker fails; other keeps phone ready',p('phoneReady && ![...session.routes][0].active()'));
 p('session.clients[0].reconnect()');await settle();
 check('failed route re-authenticates',p('[...session.routes].every(x=>routeLive(x))'));
 // Direct route with actual encrypted packets and mocked ICE stats.
 const a=new EventEmitter(),b=new EventEmitter();
 for(const x of [a,b]){x.open=true;x.close=()=>{if(x.open){x.open=false;x.emit('close');}};x.peerConnection={getStats:async()=>new Map([
   ['t',{type:'transport',selectedCandidatePairId:'p'}],['p',{type:'candidate-pair',localCandidateId:'l',remoteCandidateId:'r'}],
   ['l',{candidateType:'relay'}],['r',{candidateType:'host'}]
 ])};}
 a.send=data=>queueMicrotask(()=>{if(b.open)b.emit('data',data);});
 b.send=data=>queueMicrotask(()=>{if(a.open)a.emit('data',data);});
 g.ctx.testChannel=a;phone.ctx.testChannel=b;
 r('session.peer={open:true,destroy(){testChannel.close()}};bindDirect(session,session.peer,testChannel,0)');
 p('session.peer={open:true,destroy(){testChannel.close()}};bindDirect(session,session.peer,testChannel,0)');
 a.emit('open');b.emit('open');await settle();clock+=1000;p('hello()');await settle();
 check('three channels; TURN is distinguished from P2P',p('phoneReady && [...session.routes].filter(x=>routeLive(x)).length===3 && [...session.routes].find(x=>x.kind==="rtc").ice==="relay"'));
 check('host sees TURN and both MQTT routes',r('[...links.values()][0].routes.size===3 && [...links.values()][0].routes.values().next().value.confirmed'));
 b.close();a.close();await settle();
 check('WebRTC closes without interrupting MQTT',p('phoneReady && [...session.routes].filter(x=>x.kind==="rtc").length===0'));
 // Actual question + actual buzzer, two phone routes deliver the same press.
 r('openQuestionModal(0,0,0)');await settle();clock+=500;
 p('status()');
 check('question opens on phone',p('canPress()'));
 p('sendPress("Тест")');await settle();
 check('duplicate delivery creates exactly one press',r('buzzerState.presses.length===1 && buzzerState.presses[0].playerName==="Тест"'));
 check('phone receives authoritative confirmation',p('!pending && buzzerState.presses.length===1 && !canPress()'));
 // While packets are blocked, socket-open must not masquerade as connectivity.
 hub.drop=()=>true;clock+=9000;p('tickNetwork()');r('tickNetwork()');await settle();
 check('silent network loss disables button',p('!phoneReady && !canPress()'));
 check('stale phone removed at host',r('links.size===0'));
 hub.drop=()=>false;p('hello()');await settle();
 check('automatic recovery without new QR',p('phoneReady && buzzerState.presses.length===1'));
 // Lost broadcast is repaired by the next heartbeat, not by opening a QR.
 hub.drop=(url,topic)=>topic.endsWith('/down');r('resetBuzzerRound()');await settle();
 check('phone has not seen dropped round change',p('buzzerState.round')!==r('buzzerState.round'));
 hub.drop=()=>false;p('hello()');await settle();
 check('missed state recovered during ping',p('buzzerState.round')===r('buzzerState.round'));
 // Reload the host; lower revision is accepted only with the new room epoch.
 const oldEpoch=r('hostEpoch');r('stopNetwork()');
 const replacement=makeContext({},'', '',store,hub),rr=replacement.run;
 await settle();clock+=1000;p('hello()');await settle();
 check('host reload restores room and keys',rr('buzzerState.room')===room&&rr('teamKeys[0]')===key&&rr('hostEpoch')===oldEpoch+1);
 check('phone accepts new epoch and closed question',p('phoneReady && session.acceptEpoch==='+ (oldEpoch+1) +' && !buzzerState.isOpen'));
 check('stale epoch ignored',(()=>{const rev=p('revision');p(`receive(0,{type:'state',room:buzzerState.room,epoch:1,rev:999999,state:{room:buzzerState.room}},[...session.routes][0]);`);return p('revision')===rev;})());
 rr('stopNetwork()');p('stopNetwork()');
 const hub10=createHub(),ten=makeContext({},'', '',new Map(),hub10),tr=ten.run;
 tr('setTeamCount(10);initRoomStream()');await settle();
 const room10=tr('buzzerState.room'),players=[];
 for(let i=0;i<10;i++)players.push(makeContext({},'?buzzer=1&team='+i+'&room='+room10,'#'+tr('teamKeys['+i+']'),new Map(),hub10));
 await settle();clock+=1000;for(const player of players)player.run('hello()');await settle();
 check('10 teams connected over 2 independent brokers',tr('links.size===10')&&players.every(x=>x.run('phoneReady')));
 tr('openQuestionModal(0,0,0)');await settle();clock+=500;
 players.forEach((x,i)=>x.run('status();sendPress("P'+i+'")'));await settle();
 check('10 concurrent presses counted at most once each',tr('buzzerState.presses.length===10 && new Set(buzzerState.presses.map(p=>p.teamIdx)).size===10'));
 check('all 10 phones receive queue',players.every(x=>x.run('!pending && buzzerState.presses.length===10')));
 players.forEach(x=>x.run('stopNetwork()'));tr('stopNetwork()');
 console.log('Network tests complete (mocked transport, real app and encryption)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
