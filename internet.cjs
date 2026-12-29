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
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Пульт · Интернет v14.1</title><style>'+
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

function command(name){
  return process.platform==='win32'?path.join(process.env.SystemRoot,'System32','OpenSSH',name+'.exe'):name;
}
// https://localhost.run/docs/security — verify before opening a forward.
function verifiedKey(output){
  const expected='pG6qrBxubYfWa1Zadu/V0NUgjEDiBds/7e2xzte/QNM';
  for(const line of output.split(/\r?\n/)){
    const match=line.match(/^localhost\.run ssh-ed25519 ([a-z0-9+/=]+)\s*$/i);
    if(!match)continue;
    const hash=require('node:crypto').createHash('sha256').update(Buffer.from(match[1],'base64')).digest('base64').replace(/=+$/,'');
    if(hash===expected)return 'localhost.run ssh-ed25519 '+match[1]+'\n';
  }
  throw Error('Ключ localhost.run не подтверждён. Соединение остановлено.');
}

function publishedUrls(text){
  const clean=require('node:util').stripVTControlCharacters(text).replaceAll('\\/','/');
  return [...clean.matchAll(/https:\/\/([a-z0-9-]+\.(?:lhr\.life|localhost\.run|lhr\.rocks))(?=[\s/",'}]|$)/gi)]
    .filter(m=>!(/^(admin|www|blog|docs)\./i.test(m[1])))
    .map(m=>'https://'+m[1].toLowerCase());
}

async function tunnel(gate,notify=()=>{}){
  let scan;
  try{
    scan=(await require('node:util').promisify(require('node:child_process').execFile)(command('ssh-keyscan'),
      ['-T','10','-t','ed25519','localhost.run'],{encoding:'utf8',timeout:14000,windowsHide:true})).stdout;
  }catch{
    throw Error('Не удалось проверить localhost.run. Проверьте клиент OpenSSH и доступ к TCP 22 с компьютера.');
  }
  const key=verifiedKey(scan);
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'quiz-'));
  fs.writeFileSync(path.join(dir,'known_hosts'),key,{mode:0o600});
  fs.writeFileSync(path.join(dir,'config'),'');
  let child;
  process.on('exit',()=>{
    child?.kill();
    try{fs.rmSync(dir,{recursive:true,force:true});}catch{}
  });
  process.on('SIGINT',()=>process.exit(0));
  await new Promise((ok,fail)=>gate.server.once('error',fail).listen(0,'127.0.0.1',ok));
  const args=['-F','config','-T','-o','UserKnownHostsFile=known_hosts','-o','GlobalKnownHostsFile=known_hosts',
    '-o','HostKeyAlgorithms=ssh-ed25519','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no',
    '-o','BatchMode=yes','-o','PubkeyAuthentication=no','-o','ForwardAgent=no','-o','ExitOnForwardFailure=yes',
    '-o','ConnectTimeout=12','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3',
    '-R','80:127.0.0.1:'+gate.server.address().port,'nokey@localhost.run'];
  return new Promise(resolve=>{
    let online=false, failures=0;
    function connect(){
      let url='',finished=false,diagnostic='',welcomed=false;
      const json=failures%2===1;
      const proc=child=spawn(command('ssh'),json?[...args,'--','--output','json']:args,
        {cwd:dir,windowsHide:true,stdio:['pipe','pipe','pipe']});
      const timer=setTimeout(()=>finish(diagnostic || (welcomed?
        'Сервис ответил, но не выдал адрес пульта.':'Нет ответа от localhost.run.')),25000);
      function finish(reason){
        if(finished)return;
        finished=true;
        clearTimeout(timer);
        proc.kill();
        gate.setOrigin('');
        const seconds=Math.min(30,3*++failures);
        notify('',reason+' Повтор через '+seconds+' с.');
        setTimeout(connect,seconds*1000);
      }
      function inspect(line){
        if(finished)return;
        const clean=require('node:util').stripVTControlCharacters(line).trim();
        if(!welcomed && !url && /Welcome to localhost.run|your connection id is/i.test(clean)){
          welcomed=true;
          notify('','Сервис ответил. Ждём HTTPS-адрес пульта…');
        }
        if(/^(?:ssh: |nokey@|error:|remote port forwarding failed|host key verification failed|connection (closed|refused|timed out))/i.test(clean))
          diagnostic=clean.slice(0,200);
        for(const candidate of publishedUrls(clean)){
          if(candidate===url)continue;
          clearTimeout(timer);
          failures=0;
          url=candidate;
          gate.setOrigin(url);
          if(!online){online=true;resolve(url);}
          else notify(url,'Новый адрес. Покажите игрокам свежий QR.');
        }
      }
      for(const stream of [proc.stdout,proc.stderr]){
        let buffer='',idle;
        function flush(){clearTimeout(idle);inspect(buffer);buffer='';}
        stream.setEncoding('utf8');
        stream.on('data',chunk=>{
          clearTimeout(idle);
          const lines=(buffer+chunk).split(/[\r\n]/);
          buffer=lines.pop().slice(-8192);
          for(const line of lines)inspect(line);
          if(buffer)idle=setTimeout(flush,450);
        });
        stream.on('end',flush);
      }
      proc.once('error',err=>finish('Ошибка запуска SSH: '+err.message));
      proc.once('close',()=>finish(diagnostic || (url?'Туннель закрыт.':'SSH завершился без адреса.')));
    }
    connect();
  });
}
module.exports={gateway,tunnel,publishedUrls};
