// Run with Node 22+ from the repository root. Mock signaling, WebRTC and MQTT only.
const {EventEmitter}=require('events');
const registry=new Map(), clients=new Set();
let count=0, internet=true;
class Peer extends EventEmitter {
  constructor(id,options){
    super();
    assert.equal(options.config.iceServers.length,0);
    this.id=id;this.conns=[];
    registry.set(id,this);
    setImmediate(()=>{if(!this.destroyed){this.open=true;this.emit('open')}});
  }
  connect(id,options){
    const target=registry.get(id), a=new EventEmitter(), b=new EventEmitter();
    a.peer=id;b.metadata=options.metadata;
    for(const [x,y] of [[a,b],[b,a]]){
      x.send=bytes=>{if(!x.blocked)setImmediate(()=>y.emit('data',bytes))};
      x.close=()=>{if(x.open){x.open=y.open=false;x.emit('close');y.emit('close')}};
      x.other=y;
    }
    this.conns.push(a);
    if(target)setImmediate(()=>{
      target.conns.push(b);
      target.emit('connection',b);
      a.open=b.open=true;b.emit('open');a.emit('open');
    });
    return a;
  }
  destroy(){this.destroyed=true;this.open=false;registry.delete(this.id);this.conns.forEach(a=>a.close())}
}
const mqtt={connect(url){
 const c=new EventEmitter();c.connected=true;c.url=url;clients.add(c);
 c.subscribe=(t,cb)=>{c.t=t;cb(null,[{qos:0}])};
 c.publish=(t,bytes)=>{
   count++;
   if(internet) for(const x of clients)if(x.url===url&&x.t&&(t===x.t||x.t===t.replace(/\/\d+\/up$/,'/+/up')))setImmediate(()=>x.emit('message',t,bytes,{}));
 };
 c.end=()=>{c.connected=false;clients.delete(c)};
 setImmediate(()=>c.emit('connect'));
 return c;
}};
const vm=require('vm'), fs=require('fs'), assert=require('assert');
function client(url){
 const location=new URL(url);
 const ctx=vm.createContext({location,URL,URLSearchParams,crypto,performance,TextEncoder,TextDecoder,console,setTimeout,clearTimeout,setInterval,
 Peer,mqtt,window:{Peer,mqtt,RTCPeerConnection:true,location},document:{nodes:{},getElementById(id){return this.nodes[id]??={addEventListener(){},value:""}},addEventListener(){}}});
 const run=source=>vm.runInContext(source,ctx);
 run(`const MAX_TEAMS=10,state={teams:Array.from({length:10},(_,i)=>({name:'Team'+i,color:'blue',cards:[{title:'Test'}]}))},eggDuel=null,animeDuel=null,currentCell=null;
 function isQuestionReadyForBuzz(){return true}
 function highlightFirstTeamCard(){}
 function showEggPhone(){}
 function showAnimePhone(){}`);
 for(const f of ['buzzer','qr','mobile','network'])run(fs.readFileSync('js/'+f+'.js','utf8'));
 run('highlightFirstTeamCard=updateMobileBuzzerUI=renderBuzzerLiveBar=renderQrBuzzerModal=()=>{};initRoomStream()');
 return run;
}
const sleep=t=>new Promise(r=>setTimeout(r,t));
async function wait(f){for(let i=0;i<100;i++){if(f())return;await sleep(50)}throw Error(f.toString())}
(async()=>{
 const h=client('https://example.test/index.html');
 h('initRoomStream()');
 await wait(()=>h('session.ready.size'));
 const phones=Array.from({length:10},(_,i)=>client(h('buildTeamBuzzerUrl('+i+')')));
 await sleep(500);
 await wait(()=>h('links.size===10')&&phones.every(p=>p('phoneReady && rosterCache[0].cards[0].title==="Test"')));
 console.log('10 connected and cards received');
 await wait(()=>phones.every(p=>p('session.directAt>0'))); count=0;
 h('resetBuzzerRound()');
 await wait(()=>phones.every(p=>p('canPress()')));
 phones.forEach(p=>p('sendPress("Игрок")'));
 await wait(()=>h('buzzerState.presses.length===10'));
 assert.equal(h('new Set(buzzerState.presses.map(x=>x.teamIdx)).size'),10);
 await sleep(350);assert.equal(count,0);
 console.log('Direct round, no broker sends');
 const p=phones[0];
 p('[...session.channels.keys()][0].close()');
 await wait(()=>p('lastLinkStatus.includes(BACKUP)')&&h('document.nodes.presence0.textContent.includes(BACKUP)'));
 await wait(()=>p('session.directAt>0')&&h('document.nodes.presence0.textContent.includes(DIRECT)'));
 console.log('Closed channel fell back and recovered');
 p('for(const c of session.channels.keys()) c.blocked=true');
 h('resetBuzzerRound()');
 await wait(()=>p('canPress()'));
 p('sendPress("Игрок")');
 await wait(()=>h('buzzerState.presses.length===1'));
 await sleep(800);assert.equal(h('buzzerState.presses.length'),1);
 console.log('Unacknowledged press retried via MQTT');
 p('hello()');
 await wait(()=>p('lastLinkStatus.includes(BACKUP)'));
 console.log('Silent failure detected');
 p('for(const c of session.channels.keys()){c.blocked=false;c.other.blocked=true};hello()');
 await sleep(900);assert(p('lastLinkStatus.includes(BACKUP)'));
 p('for(const c of session.channels.keys()) c.other.blocked=false; hello()');
 await wait(()=>p('session.directAt>0'));
 console.log('One-way failure recovered');
 const other=client(h('buildTeamBuzzerUrl(0)'));
 await wait(()=>other('phoneReady'));
 other('for(const c of session.channels.keys())c.close()');
 await sleep(150);
 h('resetBuzzerRound()');
 await wait(()=>other('canPress()')&&p('canPress()'));
 console.log('Mixed team routes passed');
 other('stopNetwork()');
 internet=false;
 p('lastReply=1;status()');
 h('for(const l of links.values())if(l.idx===0)l.seen=1;updateSyncStatusLabel()');
 assert(p('!phoneReady&&lastLinkStatus.includes(LOST)'));
 assert(h('document.nodes.presence0.textContent.includes(LOST)'));
 p('hello()');
 await wait(()=>p('phoneReady'));
 console.log('Loss indication and direct operation without MQTT passed');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
