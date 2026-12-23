/* Offline regression checks: actual application scripts, lightweight DOM double, no external network. */
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const path = require('node:path');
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
function makeContext(saved={},search=''){
 const ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
 const document={getElementById:id=>ids.get(id)||null, createElement:t=>new Element(t),createDocumentFragment:()=>new Element('fragment'),body:new Element('body'),documentElement:new Element('html'),head:new Element('head'),addEventListener(){},querySelectorAll:s=>s==='#scoreboard .team-card'?ids.get('scoreboard').querySelectorAll('.team-card'):s.startsWith('#cardManagerList input')?ids.get('cardManagerList').querySelectorAll('input').filter(x=>!s.endsWith(':checked')||x.checked):[],querySelector:s=>null};
 const data=new Map(Object.entries(saved)), localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
 const location={search,hash:'',href:'http://localhost/index.html'+search};
 const ctx=vm.createContext({document,location,localStorage,console,URL,URLSearchParams,TextEncoder,TextDecoder,crypto:require('node:crypto').webcrypto,performance,navigator:{},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},confirm:()=>true,alert(){},fetch:async()=>{throw Error('offline')}});
 ctx.window=ctx; ctx.addEventListener=()=>{};
 for(const m of html.matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"/g)){
  if(m[1].startsWith('vendor/')||m[1].endsWith('.min.js'))continue;
  vm.runInContext(fs.readFileSync(path.join(root,m[1]),'utf8'),ctx,{filename:m[1]});
 }
 return {ctx,ids,data,run:s=>vm.runInContext(s,ctx)};
}
function check(label,fn){assert.ok(fn(),label);console.log('PASS',label);}
const g=makeContext(),r=g.run;
check('startup; 8 categories / 72 questions; 8 rendered board rows',()=>r('state.topics.length===8 && state.topics.every(t=>t.questions.length===9)')&&g.ids.get('boardTable').children[0].children.length===8);
check('18 soundtrack bindings',()=>r("state.topics[0].questions.every((q,i)=>q.audio.endsWith('/'+(i+1)+'.mp3')&&q.subtopics.length===2&&q.subtopics[0].audio===q.audio&&q.subtopics[1].audio.endsWith('/'+(i+1)+' (Усложненный).mp3'))"));
check('9 logic images',()=>r("state.topics[2].questions.every(q=>q.image.endsWith('/'+q.points+'.jpeg'))"));
check('GitHub blob to raw URL',()=>r("normalizeGitHubMediaUrl('https://github.com/knyazev1234-ui/svoya-igra/blob/main/media/audio/1.mp3?raw=true')==='https://raw.githubusercontent.com/knyazev1234-ui/svoya-igra/main/media/audio/1.mp3'"));
check('editor custom subtopic price',()=>r("edTopicIdx=0;edQuestionIdx=0;edSubtopicIdx=1;document.getElementById('edSubtopicPoints').value='350';updateSubtopicPoints();getQuestionPoints(state.topics[0].questions[0],1)===350"));
check('modal gate and custom points + audio element',()=>{r('openQuestionModal(0,0)');assert.equal(g.ids.get('mGateButtons').children.length,2);r('openQuestionModal(0,0,1)');return g.ids.get('mPoints').textContent==='350 очков'&&g.ids.get('mMedia').querySelector('audio').src.endsWith('1 (Усложненный).mp3');});
check('wrong answer opens immunity; decline deducts custom 350',()=>r("state.teams[0].score=500;state.teams[0].immunityActive=true;recordTeamPress(0);judgeCurrentTeamAnswer(false);const shown=document.getElementById('immunityModal').classList.contains('active')&&state.teams[0].score===500;resolveImmunityDecision(false);shown&&state.teams[0].score===150&&state.teams[0].immunityActive"));
check('correct answer full custom 350',()=>r("openQuestionModal(0,0,1);recordTeamPress(0);judgeCurrentTeamAnswer(true);state.teams[0].score===500"));
check('options award half (175)',()=>r("openQuestionModal(0,0,1);recordTeamPress(0);optionsUsedInCurrentQuestion=true;judgeCurrentTeamAnswer(true);state.teams[0].score===675"));
check('held and active immunities, simultaneous losses',()=>r("state.teams[0].immunityActive=true;state.teams[1].cards=[{id:'immunity',title:'Иммунитет'}];state.teams[1].score=500;changeScore(0,-100);changeScore(1,-200);resolveImmunityDecision(true);const queued=pendingImmunityDecision.teamIdx===1;resolveImmunityDecision(true);queued&&state.teams[0].score===675&&state.teams[1].score===500&&!state.teams[0].immunityActive&&state.teams[1].cards.length===0"));
check('rent team color',()=>{r('activeRent={ownerIdx:1,topicIdx:2};renderBoard()');return g.ids.get('boardTable').children[0].children[2].children[1].children[0].style.borderColor===r('state.teams[1].color');});
check('roster contains card name and description',()=>r("state.teams[0].cards=[{id:'immunity',title:'Иммунитет',desc:'Защита',timing:'hold'}];getCompactRoster()[0].cards[0].desc==='Защита'"));
let roster=r('JSON.stringify(getCompactRoster())');
const mobile=makeContext({},'?buzzer=1&team=0');
check('phone view displays supplied roster card',()=>{mobile.run('rosterCache='+roster+';openMobileTeamCards()');return mobile.ids.get('mbCardsModal').style.display==='flex'&&mobile.ids.get('mbCardsContent').children[0].children[0].textContent==='Иммунитет';});
check('reset all cards, rent, scores and cells',()=>r("resetGame();state.teams.every(t=>t.score===0&&t.cards.length===0&&!t.immunityActive)&&activeRent===null&&state.topics.every(t=>t.questions.every(q=>!q.played))"));
const old=r('JSON.parse(JSON.stringify(FULL_TOPICS_DATA))');old[0].questions[0].audio='https://example.com/custom.mp3';delete old[0].questions[0].subtopics;old[2].questions[0].image='https://example.com/custom.jpg';old[2].questions[1].image='';
const migrated=makeContext({'svoya_v4_topics':JSON.stringify(old)});
check('migration preserves custom paths, fills missing images & backs up',()=>migrated.run("state.topics[0].questions[0].subtopics[0].audio==='https://example.com/custom.mp3'&&state.topics[2].questions[0].image==='https://example.com/custom.jpg'&&state.topics[2].questions[1].image.endsWith('200.jpeg')")&&migrated.data.has('svoya_v4_topics_before_media_restore'));
check('bundled media catalog 27 entries',()=>r('BUNDLED_MEDIA_FILES.length===27'));

check('card manager opens and filters deck',()=>r("openCardManager();setAllCardTypes(false);document.querySelectorAll('#cardManagerList input[data-card-type]').find(x=>x.dataset.cardType==='immunity').checked=true;applyCardManager();cardDeck.length>0&&cardDeck.every(c=>c.id==='immunity')&&!document.getElementById('cardManagerModal').classList.contains('active')"));
check('URL in constructor persists normalized immediately',()=>r("edTopicIdx=0;edQuestionIdx=0;edSubtopicIdx=0;document.getElementById('edAudioUrl').value='https://github.com/knyazev1234-ui/svoya-igra/blob/main/media/audio/1.mp3';saveCurrentCardEdits();JSON.parse(localStorage.getItem('svoya_v4_topics'))[0].questions[0].subtopics[0].audio==='https://raw.githubusercontent.com/knyazev1234-ui/svoya-igra/main/media/audio/1.mp3'"));
check('fresh default values valid',()=>r("FULL_TOPICS_DATA.every(t=>typeof t.title==='string'&&t.questions.every(q=>Number.isSafeInteger(q.points)&&q.points>0&&((typeof q.q==='string'&&!q.subtopics)||(q.subtopics&&q.subtopics.length>0&&q.subtopics.every(s=>typeof s.name==='string'&&typeof s.q==='string')))))"));
