// Run with Node 22+ from the repository root. Mock signaling, WebRTC and MQTT only.
const {EventEmitter}=require('events');
const registry=new Map(), clients=new Set();
let count=0, internet=true;
class RTC {
 constructor(){this.iceGatheringState='complete';this.key='a=candidate:'+registry.size;registry.set(this.key,this)}
 createDataChannel(){
   const c=this.channel={readyState:'connecting'};
   c.send=data=>{if(!c.blocked)setImmediate(()=>c.other.onmessage({data}))};
   c.close=()=>{
     if(c.readyState==='closed')return;
     c.readyState='closed';
     c.onclose();
     c.other?.close();
   };
   return c;
 }
 async createOffer(){return {type:'offer',sdp:this.key}}
 async createAnswer(){return {type:'answer',sdp:this.key}}
 async setLocalDescription(d){this.localDescription=d}
 async setRemoteDescription(d){
   if(d.type!=='answer')return;
   const a=this.channel,b=registry.get(d.sdp).channel;
   a.other=b;b.other=a;
   setImmediate(()=>{a.readyState=b.readyState='open';b.onopen();a.onopen()});
 }
 close(){this.channel.close()}
}
const mqtt={connect(url){
 const c=new EventEmitter();c.connected=true;c.url=url;clients.add(c);
 c.subscribe=(t,cb)=>{c.t=t;cb(null,[{qos:0}])};
 c.publish=(t,bytes)=>{
   count++;
   if(internet) for(const x of clients)if(x.url===url&&x.t&&(t===x.t||(Array.isArray(x.t)&&x.t.includes(t))))setImmediate(()=>x.emit('message',t,bytes,{}));
 };
 c.end=()=>{c.connected=false;clients.delete(c)};
 setImmediate(()=>c.emit('connect'));
 return c;
}};
const vm=require('vm'), fs=require('fs'), assert=require('assert');
function client(url){
 const location=new URL(url);
 const ctx=vm.createContext({location,URL,URLSearchParams,crypto,performance,TextEncoder,TextDecoder,console,setTimeout,clearTimeout,setInterval,
 mqtt,window:{mqtt,RTCPeerConnection:RTC,location},document:{nodes:{},getElementById(id){return this.nodes[id]??={addEventListener(){},value:""}},addEventListener(){}}});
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
 // Reproduce a late direct echo on an established connection after the retry cooldown.
 p(`window.first=[...session.channels.keys()][0];
    window.originalSend=window.first.other.send;
    window.first.other.send=data=>setTimeout(()=>window.originalSend(data),950);
    session.nextTry=0;
    [...session.calls.values()][0].opened=Date.now()-20000;
    hello()`);
 await sleep(1150);
 assert(p('session.directSeq>=1 && session.rtt>=900 && session.rtt<1600'));
 assert(p('session.channels.has(window.first)'), 'one slow response destroyed the working channel');
 assert(p('session.directAt>0 && lastLinkStatus.includes(DIRECT)'));
 if (process.env.LONG_TEST) {
   for (let i=0;i<18;i++) {
     await sleep(1000);
     assert(p('phoneReady && session.channels.has(window.first) && lastLinkStatus.includes(DIRECT)'));
     assert(h('document.nodes.presence0.textContent.includes(DIRECT)'));
   }
   console.log('18s repeated late replies: original channel retained on both ends');
 }
 p('window.first.other.send=window.originalSend');
 console.log('Late direct reply and earlier broker reply kept original channel');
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
 internet=true;
 const dropSignals=`const realPublish=publish;publish=(i,msg,backup)=>msg.type==='rtc'?undefined:realPublish(i,msg,backup)`;
 h(dropSignals);
 const retry=client(h('buildTeamBuzzerUrl(1)'));
 retry(dropSignals);
 await wait(()=>retry('phoneReady && session.directAt>0'));
 console.log('Lost setup packets recovered through heartbeats');
 retry('stopNetwork()');
 h('window.RTCPeerConnection=undefined');
 const unsupported=client(h('buildTeamBuzzerUrl(2)'));
 await wait(()=>unsupported('phoneReady && lastLinkStatus.includes(rtcFailure.unsupported)'));
 assert(unsupported('lastLinkStatus.includes(BACKUP)'));
 console.log('Host failure reported to phone, fallback stayed available');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
