// The tunnel sees only this listener. Never forward the control port.
const http=require('node:http');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');

function phonePage(){
  const index=read('index.html');
  function between(source,start,end){
    const a=source.indexOf(start), b=source.indexOf(end,a+start.length);
    if(a<0||b<0)throw Error('Не удалось собрать пульт: '+start);
    return source.slice(a,b);
  }
  const screen=between(index,'<div class="mobile-buzzer-screen"','<script src="vendor/qr');
  const styles=between(index,'<style>','</style>');
  // Only UI helpers and player-side mini games are sent to the phone.
  const helpers=between(read('js/game.js'),'function isLightColor','function applyCustomCardStyle');
  const anime=read('js/anime-quiz.js'),eggs=read('js/eggs.js');
  const pieces=[
    'window.lan={internet:true};const MAX_TEAMS=10;const TEAM_PRESETS=Array.from({length:10},(_,i)=>({name:"Команда "+(i+1),color:"#0077b6"}));',
    helpers,between(anime,'const animeChoice','function renderAnimeQuiz'),anime.slice(anime.indexOf('let animePhone')),
    eggs.slice(0,eggs.indexOf('let eggDuel')),eggs.slice(eggs.indexOf('let eggPhone')),
    ...['lan','buzzer','mobile','reactions','network'].map(f=>read('js/'+f+'.js')),
    'if(joining)openGate();else checkAndInitMobileBuzzerView();'
  ];
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Пульт · Интернет v13</title><style>'+
    read('css/game.css')+'</style>'+styles+'</style></head><body>'+screen+
    pieces.map(js=>'<script>'+js+'</script>').join('')+'</body></html>';
}

function gateway(game){
  const page=phonePage();
  const clients=new Map();
  let origin='';
  function close(p){
    clearTimeout(p.timer);
    if(p.wait)p.wait.writeHead(409).end();
    clients.delete(p.id);
  }
  function flush(p){
    if(!p.wait||!p.queue.length)return;
    const r=p.wait;
    p.wait=null;
    r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(p.queue.splice(0)));
  }
  setInterval(()=>{
    for(const p of clients.values()){
      if(Date.now()-p.seen>15000)close(p);
    }
  },3000).unref();
  async function route(req,res){
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    const fail=(code=403)=>res.writeHead(code).end();
    if(!origin)return fail(503);
    const {pathname,searchParams:q}=new URL(req.url,origin);
    if(req.method==='GET'){
      if(/^\/media\/images\/eggs\/[012]\.webp$/.test(pathname)){
        const file=path.join(__dirname,pathname);
        if(!fs.existsSync(file))return fail(404);
        res.setHeader('Content-Type','image/webp');
        return fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
      }
      if(pathname!=='/')return fail(404);
      if(q.get('buzzer')!=='1'||!game.active(q.get('room')))
        return res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'}).end('Откройте свежий QR ведущего или полную ссылку на пульт.');
      game.visit();
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(page);
    }
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
       !['/poll','/send'].includes(pathname))return fail();
    let raw='';
    req.setEncoding('utf8');
    for await(const part of req){raw+=part;if(raw.length>4096)return fail(413);}
    const {id,code,token,body}=JSON.parse(raw);
    if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||!game.active(code))return fail();
    const idx=game.team(token);
    if(idx<0)return fail();
    let p=clients.get(id);
    if(p&&p.idx!==idx)return fail();
    if(!p){
      if(clients.size>=128)return fail(429);
      p={id,idx,queue:[{ready:true}],seen:Date.now(),count:0,since:Date.now()};
      clients.set(id,p);
    }
    if(Date.now()-p.since>=1000){p.since=Date.now();p.count=0;}
    if(++p.count>60)return fail(429);
    p.seen=Date.now();
    if(pathname==='/poll'){
      if(p.wait)p.wait.writeHead(200).end('[]');
      clearTimeout(p.timer);
      p.wait=res;
      res.on('close',()=>{if(p.wait===res)p.wait=null;});
      p.timer=setTimeout(()=>{if(p.wait===res){p.wait=null;res.writeHead(200).end('[]');}},1900);
      return flush(p);
    }
    const allowed=idx===10?['list','enter']:['hello','press','reaction','eggVeto','animeAnswer'];
    if(!allowed.includes(body?.type))return fail();
    delete body.rtc;
    body.device=id;
    game.receive(idx,body);
    res.writeHead(204).end();
  }
  const server=http.createServer((req,res)=>route(req,res).catch(()=>res.headersSent?res.destroy():res.writeHead(400).end()));
  return {server,setOrigin(url){origin=url;},reset(){for(const p of clients.values())close(p);},
    deliver(team,body){
      for(const p of clients.values()){
        if(p.idx!==team || (body.type==='admit'&&body.device!==p.id))continue;
        if(p.queue.length>=12)p.queue.shift();
        p.queue.push({team,body});
        flush(p);
      }
    }};
}

async function tunnel(gate){
  await new Promise((ok,fail)=>gate.server.once('error',fail).listen(0,'127.0.0.1',ok));
  const target='http://127.0.0.1:'+gate.server.address().port;
  const child=spawn('cloudflared',['tunnel','--url',target],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  process.on('exit',()=>child.kill());
  process.on('SIGINT',()=>process.exit(0));
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Туннель не открылся за минуту. Проверьте подключение к Cloudflare.')),60000);
    let output='',opened=false;
    function parse(chunk){
      output=(output+chunk.toString()).slice(-8192);
      const url=output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i)?.[0];
      if(url&&!opened){
        opened=true;
        clearTimeout(timer);
        gate.setOrigin(url);
        resolve(url);
      }
      if(/ERR |error=/i.test(chunk.toString()))console.error(chunk.toString().trim());
    }
    child.stdout.on('data',parse);
    child.stderr.on('data',parse);
    child.once('error',reject);
    child.once('exit',()=>{
      if(!opened)return reject(Error('Не удалось запустить Cloudflare Tunnel.'));
      console.error('Туннель закрыт. Сохраните игру и повторно запустите Start-Internet.cmd.');
      gate.server.close();
    });
  });
}
module.exports={gateway,tunnel};
