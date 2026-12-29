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
  const shell=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Пульт · v16.3</title>
<style>#joiningNow{position:fixed;inset:0;z-index:110000;background:#091327;color:white;padding:16vh 8vw;font:18px/1.5 system-ui;display:block!important}#joiningNow button{padding:14px 20px;border-radius:12px;border:0;background:#65ebcf;color:#05272e;font:inherit}</style></head>
<body><section id="joiningNow"><strong>Своя игра · Пульт</strong><p id="loadNote">Страница открыта. Получаем команды…</p><button onclick="location.reload()">Повторить</button></section>
<script>
(function(){
 const query=new URLSearchParams(location.search);
 const room=encodeURIComponent(query.get('room'));
 const note=document.getElementById('loadNote');
 const signal=stage=>fetch('/opened?room='+room+'&stage='+stage,{cache:'no-store'}).catch(()=>{});
 if(!/^[a-f0-9]{32}$/.test(location.hash.slice(1))){
   signal('key');
   note.textContent='В ссылке нет ключа. Откройте QR ещё раз в Chrome или попросите полную ссылку у ведущего.';
   return;
 }
 signal('browser');
 let failed=false;
 function fail(){if(!note.isConnected||failed)return;failed=true;signal('error');note.textContent='Пульт не загрузился. Повторите попытку в Chrome или Safari.';}
 window.addEventListener('error',fail);
 const js=document.createElement('script');
 js.src='/remote.js?room='+room;
 js.onerror=fail;
 document.body.append(js);
 setTimeout(fail,15000);
})();
</script></body></html>`;
  const init=pieces.pop();
  const script=[
    'document.head.insertAdjacentHTML("beforeend",'+JSON.stringify('<style>'+read('css/game.css')+'</style>'+styles+'</style>')+');',
    'document.body.insertAdjacentHTML("afterbegin",'+JSON.stringify(screen)+');',
    ...pieces, init,
    'document.getElementById("joiningNow").remove();'
  ].join('\n;\n');
  return {shell,script};
}
function asset(text,type){
  const raw=Buffer.from(text),gz=require('node:zlib').gzipSync(raw);
  return (req,res)=>{
    const zip=/\bgzip\b/i.test(req.headers['accept-encoding']||'')&&!/gzip\s*;\s*q=0(?:\.0*)?(?:,|$)/i.test(req.headers['accept-encoding']);
    const data=zip?gz:raw;
    if(zip)res.setHeader('Content-Encoding','gzip');
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Length':data.length,'Vary':'Accept-Encoding'});
    res.end(data);
  };
}

function gateway(game){
  const {shell,script}=phonePage();
  const entry=asset(shell,'text/html'),bundle=asset(script,'text/javascript');
  const marker=require('node:crypto').randomBytes(16).toString('hex');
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
      if(pathname==='/quiz-check')return res.writeHead(200,{'Content-Type':'text/plain'}).end(marker);
      if(/^\/media\/images\/eggs\/[012]\.webp$/.test(pathname)){
        const file=path.join(__dirname,pathname);
        if(!fs.existsSync(file))return fail(404);
        res.setHeader('Content-Type','image/webp');
        return fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
      }
      if(pathname==='/opened' && game.active(q.get('room'))){
        const stage=q.get('stage');
        if(!['browser','key','error'].includes(stage))return fail(400);
        game.visit(stage);
        return res.writeHead(204).end();
      }
      if(pathname==='/remote.js' && game.active(q.get('room')))return bundle(req,res);
      if(pathname!=='/')return fail(404);
      if(q.get('buzzer')!=='1'||!game.active(q.get('room')))
        return res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'}).end('Откройте свежий QR ведущего или полную ссылку на пульт.');
      game.visit('request');
      return entry(req,res);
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
      game.visit(idx===10?'lobby':'team');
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
  return {server,setOrigin(url){origin=url;},
    async check(url){
      try{
        const response=await fetch(url+'/quiz-check',{signal:AbortSignal.timeout(6000),redirect:'error'});
        return response.ok && (await response.text())===marker;
      }catch{return false;}
    },
    reset(){for(const p of clients.values())close(p);},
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
// Fingerprints published at https://pinggy.io/help/ and https://localhost.run/docs/security
const providers={
  pinggy:{host:'free.pinggy.io',port:443,scan:'rsa',key:'ssh-rsa',alg:'rsa-sha2-512,rsa-sha2-256',
    user:'http',forward:0,pin:'nFd5rfJMGuZXvfeRzJ/BtT3TfksAxTWMajcrHRcI7AM'},
  lhr:{host:'localhost.run',port:22,scan:'ed25519',key:'ssh-ed25519',alg:'ssh-ed25519',
    user:'nokey',forward:80,pin:'pG6qrBxubYfWa1Zadu/V0NUgjEDiBds/7e2xzte/QNM'}
};
function verifiedKey(output,provider){
  const {host,port,key,pin}=provider;
  for(const line of output.split(/\r?\n/)){
    const [,type,value]=line.trim().split(/\s+/);
    if(type!==key||!value)continue;
    const hash=require('node:crypto').createHash('sha256').update(Buffer.from(value,'base64')).digest('base64').replace(/=+$/,'');
    if(hash===pin)return (port===22?host:'['+host+']:'+port)+' '+key+' '+value+'\n';
  }
  throw Error('Ключ '+host+' не подтверждён. Соединение остановлено.');
}

function publishedUrls(text,provider='pinggy'){
  const clean=require('node:util').stripVTControlCharacters(text).replaceAll('\\/','/');
  const matches=[...clean.matchAll(/https:\/\/([a-z0-9.-]+)(?=[\s/",'}]|$)/gi)];
  return matches.map(m=>m[1].toLowerCase()).filter(host=>{
    if(/^(admin|www|blog|docs|dashboard|free|pro)\./i.test(host))return false;
    return provider==='pinggy'?
      /^(?:[a-z0-9-]+\.)+pinggy\.(?:link|online|live|website|site|global|fun|xyz|io)$/.test(host):
      /^[a-z0-9-]+\.(?:lhr\.life|localhost\.run|lhr\.rocks)$/.test(host);
  }).map(host=>'https://'+host);
}

async function tunnel(gate,notify=()=>{},mode='pinggy'){
  const provider=providers[mode];
  const {host,port,scan:kind,alg,user,forward}=provider;
  notify('','Проверяем соединение с '+host+' на порту '+port+'…');
  let scan;
  try{
    scan=(await require('node:util').promisify(require('node:child_process').execFile)(command('ssh-keyscan'),
      ['-T','10','-p',String(port),'-t',kind,host],{encoding:'utf8',timeout:14000,windowsHide:true})).stdout;
  }catch(e){
    const detail=String(e.stderr||'').trim().split(/\r?\n/).filter(line=>!line.startsWith('#')).pop();
    const why=e.killed?'истекло время ожидания':detail||('код завершения '+e.code);
    throw Error('Не удалось получить ключ '+host+' через ssh-keyscan — '+why.slice(0,200));
  }
  const key=verifiedKey(scan,provider);
  notify('','Ключ '+host+' проверен. Получаем ссылку…');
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
    '-o','HostKeyAlgorithms='+alg,'-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no',
    '-o','BatchMode=yes','-o','PubkeyAuthentication=no','-o','ForwardAgent=no','-o','ExitOnForwardFailure=yes',
    '-o','ConnectTimeout=12','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3',
    '-R',forward+':127.0.0.1:'+gate.server.address().port,'-p',String(port),user+'@'+host];
  return new Promise(resolve=>{
    let online=false, failures=0;
    function connect(){
      let url='',finished=false,diagnostic='',welcomed=false;
      const json=mode==='lhr' && failures%2===1;
      const sessionArgs=args.slice();
      if(failures%2===1)sessionArgs[2]='-tt';
      const proc=child=spawn(command('ssh'),json?[...sessionArgs,'--','--output','json']:sessionArgs,
        {cwd:dir,windowsHide:true,stdio:['pipe','pipe','pipe']});
      const timer=setTimeout(()=>finish(diagnostic || (welcomed?
        'Нет ссылки в ответе '+host+'.':'Нет ответа от '+host+'.')),25000);
      function finish(reason){
        if(finished)return;
        finished=true;
        clearTimeout(timer);
        proc.kill();
        gate.setOrigin('');
        if(++failures>=3){
          notify('',reason+' Три попытки не удались. Закройте окно сервера и повторите запуск.');
          return;
        }
        const seconds=3*failures;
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
        if(!url && /https:\/\/[^ ]*pinggy/i.test(clean) && !publishedUrls(clean,mode).length)
          diagnostic='Получен ответ Pinggy без распознанной ссылки на пульт.';
        if(/forwarding success|access local server|https?:\/\//i.test(clean))welcomed=true;
        if(/^(?:permission denied|access denied|too many|limit reached|tunnel limit|authentication failed)/i.test(clean))
          diagnostic=clean.slice(0,160);
        for(const candidate of publishedUrls(clean,mode)){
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
