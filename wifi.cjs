// Run with Node.js 20+ from the game folder. One host, one trusted LAN.
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const {execFile,execFileSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const port = 8765;
// Prefer connected hardware with a gateway over VPN, WSL and virtual switches.
function addresses(){
  const candidates=Object.entries(os.networkInterfaces()).flatMap(([name,items])=>
    items.filter(a=>a.family==='IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
      .map(a=>({ip:a.address,name})));
  let preferred=[];
  if(process.platform==='win32'){
    try{
      const query='Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.HardwareInterface -and $_.NetAdapter.Status -eq "Up" } | ForEach-Object { $category=$_.NetProfile.NetworkCategory; $_.IPv4Address.IPAddress | ForEach-Object { "$_ $category" } }';
      const info=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],
        {encoding:'utf8',timeout:7000,windowsHide:true}).trim().split(/\r?\n/);
      for(const row of info){
        const [ip,profile]=row.split(/\s+/);
        if(!candidates.some(a=>a.ip===ip))continue;
        preferred.push(ip);
        if(profile==='Public')console.log(ip+' · Общедоступная сеть. Windows может блокировать подключение. Проверьте профиль домашней сети.');
        if(profile==='Private')console.log(ip+' · Частная сеть. При запросе Windows разрешите Node.js доступ в частных сетях.');
      }
    }catch{console.log('Проверьте выбранный адрес Ethernet под QR.');}
  }
  function rank({ip,name}){
    const virtual=/vpn|virtual|vethernet|tap|tun|wireguard|vmware|zerotier|tailscale|hamachi/i.test(name);
    return (preferred.includes(ip)?100:0)+(virtual?-50:/ethernet|локальной сети/i.test(name)?20:0);
  }
  return [...new Set(candidates.sort((a,b)=>rank(b)-rank(a)).map(a=>a.ip))];
}
const internet=process.argv.includes('--internet');
const mode=process.argv.includes('--localhost-run')?'lhr':process.argv.includes('--ssh')?'pinggy':'cli';
const service=mode==='lhr'?'localhost.run':mode==='cli'?'Pinggy CLI':'Pinggy SSH';
let gate,publicUrl='',tunnelStatus='Запрашиваем адрес для пультов…';
const ips=[];
const failures=new Map();
let lastVisit=0,visitStatus='';
const local = '127.0.0.1';
const root = 'http://' + local + ':' + port;
const secret = randomBytes(24).toString('hex');
let host, keys=[], room;
const peers = new Map();
function send(p, data) {
  if (!p || p.res.destroyed) return;
  if (p.res.writableLength > 512000) return p.res.destroy();
  p.res.write(JSON.stringify(data)+'\n');
}
setInterval(()=>{for(const p of peers.values()) send(p,p===host?{tick:true,lastVisit,visitStatus,publicUrl,tunnelStatus}:{tick:true});},1500).unref();

async function route(req,res) {
  const ip = req.socket.localAddress;
  const origin = 'http://' + ip + ':' + port;
  const pc = ip===local && req.socket.remoteAddress===local;
  const fail = (code=403)=>res.writeHead(code).end();
  if (req.headers.host!==ip+':'+port) return fail();
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('X-Frame-Options','DENY');
  const url = decodeURIComponent(new URL(req.url,origin).pathname);
  res.setHeader('X-Content-Type-Options','nosniff');
  const params=new URL(req.url,origin).searchParams;
  function entry(message){
    let html=fs.readFileSync(path.join(__dirname,'lan-entry.html'),'utf8');
    if(message)html=html.replace('Введите шесть символов латиницей.',message);
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
  }
  if(url==='/join' && req.method==='POST' && req.headers.origin===origin){
    const addr=req.socket.remoteAddress, now=Date.now();
    const attempts=(failures.get(addr)||[]).filter(t=>now-t<60000);
    if(attempts.length>=10)return entry('Слишком много попыток. Подождите минуту.');
    let data='';
    for await(const part of req){data+=part;if(data.length>128)return fail(413);}
    if(!host)return entry('На ПК откройте игру и окно QR-кнопок.');
    if(new URLSearchParams(data).get('code')?.trim().toUpperCase()!==room){
      failures.set(addr,[...attempts,now]);
      return entry('Код не подходит. Посмотрите текущий код под QR.');
    }
    return res.writeHead(303,{Location:'/?buzzer=1&room='+room+'&join=1#'+keys[10]}).end();
  }
  if (req.method==='GET' || req.method==='HEAD') {
    if (url==='/' || url==='/index.html') {
      if(!pc){
        lastVisit=Date.now();
        console.log('Запрос страницы пульта по адресу '+origin);
      }
      if(!pc && params.get('buzzer')!=='1')return entry();
      if(params.has('buzzer') && (!host || params.get('room')!==room))
        return entry('Комната пока недоступна. Проверьте код на ПК.');
      const config = pc && !params.has('buzzer') ? {secret,ips,port,internet,publicUrl} : {};
      const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8')
        .replace('<script src="js/mqtt.min.js"></script>', '<script>window.lan='+JSON.stringify(config)+'</script><script src="js/lan.js"></script>')
        .replace('Приоритет Wi-Fi · v10','Кабель и Wi-Fi · v12')
        .replace('Отсканируйте код и выберите команду','Сканируйте QR или введите в браузере телефона<br><strong id="manualURL" style="font-size:19px;color:white"></strong><br>Код комнаты <b id="manualRoom"></b><br><span id="lanVisit">Ждём открытия страницы на телефоне</span><br>Адрес ПК <select id="wifiIP"></select>')
        .replace(/<label style="[^"]*">IP компьютера[\s\S]*?Базовый адрес[^<]*<\/label>/,'<label>Адрес компьютера для телефонов</label>')
        .replace(' · 🟡 Через интернет','');
      const view=internet?html.replace('<div id="hallActions">','<div id="hallActions">'+(mode==='cli'?'<button type="button" class="btn-secondary" id="renewTunnel">Сменить интернет-адрес</button>':'')).replace('Кабель и Wi-Fi · v12','Интернет · v16.3')
        .replace('Сканируйте QR или введите в браузере телефона','Сканируйте QR или скопируйте полную ссылку для игроков')
        .replace('Адрес ПК <select id="wifiIP"></select>','<select id="wifiIP" hidden></select>Через '+service+' · 4G / 5G')
        .replace('Адрес компьютера для телефонов','Временный адрес туннеля')
        .replace('Подключите устройства к одной сети и покажите командам их QR-коды. 🟢 Напрямую','Покажите QR участникам. 🟢 Интернет'):html;
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(view);
    }
    if (!/^\/(js|css|vendor|media)\//.test(url) || /[\\:\0]/.test(url) || url.split('/').includes('..')) return fail(404);
    const file=path.join(__dirname,url);
    const mime={js:'text/javascript',css:'text/css',mp3:'audio/mpeg',mp4:'video/mp4',webm:'video/webm',wav:'audio/wav',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',svg:'image/svg+xml',ogg:'audio/ogg',woff2:'font/woff2'}[path.extname(file).slice(1).toLowerCase()];
    if(typeof mime!=='string') return fail(404);
    const stat=fs.statSync(file,{throwIfNoEntry:false});
    if(!stat?.isFile() || !fs.realpathSync(file).startsWith(fs.realpathSync(__dirname)+path.sep))return fail(404);
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
    const start=range?+range[1]:0, end=Math.min(stat.size-1,range?.[2]?+range[2]:stat.size-1);
    if(start>end)return fail(416);
    if(range)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+stat.size);
    res.writeHead(range?206:200,{'Content-Type':mime,'Content-Length':end-start+1,'Accept-Ranges':'bytes'});
    if(req.method==='HEAD')return res.end();
    return fs.createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
  }
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json') return fail();
  let raw='';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw+=chunk;
    if(raw.length>131072)return fail(413);
  }
  const {id,token,code,team,credentials,body}=JSON.parse(raw);
  if(!/^[a-f0-9]{32}$/.test(id)||!/^([A-Z2-9]{6})$/.test(code))return fail();
  const admin=pc && token===secret;
  if(url==='/renew'){
    if(!internet || !admin || !host || peers.get(id)!==host || code!==room)return fail();
    if(!gate?.renew?.())return fail(409);
    return res.writeHead(204).end();
  }
  if(url==='/stream' && admin) {
    if(!Array.isArray(credentials)||credentials.length!==11)return fail();
    if(room!==code || credentials.join()!==keys.join()){
      for(const p of peers.values())p.res.end();
      peers.clear();
      gate?.reset();
    }
    host?.res.end();
    if(room!==code){lastVisit=0;console.log('Код комнаты  '+code);}
    keys=credentials; room=code;
  }
  const idx=admin?-1:keys.indexOf(token);
  if(code!==room||(!admin && idx<0))return fail();
  if(url==='/stream'){
    if(peers.size>=128&&!peers.has(id))return fail(429);
    const old=peers.get(id);
    if(old && old.idx!==idx)return fail();
    old?.res.end();
    res.writeHead(200,{'Content-Type':'application/x-ndjson'});
    req.socket.setNoDelay(true);
    const p={res,idx};
    peers.set(id,p);
    if(admin)host=p;
    res.on('close',()=>{
      if(peers.get(id)===p)peers.delete(id);
      if(host===p)host=null;
    });
    return send(p,{ready:true});
  }
  if(url!=='/send'||peers.get(id)?.idx!==idx||!body)return fail();
  if(admin){
    if(!Number.isInteger(team)||team<0||team>10)return fail();
    gate?.deliver(team,body);
    for(const [who,p] of peers)if(p.idx===team && (body.type!=='admit'||body.device===who))send(p,{team,body});
  } else {
    if(!host || !(idx===10?['list','enter']:['hello','press','reaction','eggVeto','animeAnswer']).includes(body.type))return fail();
    body.device=id;
    send(host,{team:idx,body});
  }
  res.writeHead(204).end();
}
function listen(ip){
  return new Promise((resolve,reject)=>{
    const server=http.createServer((req,res)=>route(req,res).catch(()=>res.headersSent?res.destroy():res.writeHead(400).end()));
    server.once('error',reject);
    server.listen(port,ip,()=>resolve(server));
  });
}
async function start(){
  if(internet){
    const api=require('./internet.cjs');
    await listen(local);
    gate=api.gateway({
      active:code=>Boolean(host&&room===code),
      team:token=>keys.indexOf(token),
      visit:stage=>{
        visitStatus={request:'Запрос получен. Ждём открытия в браузере',browser:'Браузер открыл страницу',key:'Браузер открыл ссылку без ключа',error:'Браузер не смог загрузить пульт',lobby:'Пульт запросил список команд',team:'Пульт подключился к каналу команды'}[stage];
        lastVisit=Date.now();
        console.log(visitStatus);
      },
      receive:(team,body)=>send(host,{team,body})
    });
    console.log('Ведущий '+root+'/');
    console.log('Если браузер не открылся, введите адрес ведущего на ПК вручную.');
    if(process.platform==='win32')execFile('explorer.exe',[root],()=>{});
    const update=(url,message)=>{
      publicUrl=url;
      lastVisit=0;
      tunnelStatus=message || (url?'Адрес пульта получен. Покажите QR из игры.':'Ждём адрес для пультов…');
      console.log(tunnelStatus);
      send(host,{tick:true,publicUrl,tunnelStatus});
      if(url && gate.check){
        gate.check(url).then(ok=>{
          if(publicUrl!==url)return;
          tunnelStatus=ok?'Подключение через интернет проверено с ПК.':'ПК не подтвердил доступ через интернет. Проверьте QR с телефона.';
          console.log(tunnelStatus);
          send(host,{tick:true,publicUrl,tunnelStatus});
        });
      }
    };
    const connect=mode==='cli'?require('./cli-tunnel.cjs').open:api.tunnel;
    connect(gate,update,mode).then(url=>update(url)).catch(err=>update('',err.message));
    return;
  }
  const found=addresses();
  if(!found.length)throw Error('Нет локального IPv4. Проверьте подключение к роутеру.');
  const control=await listen(local);
  for(const ip of found){
    try{
      await listen(ip);
      ips.push(ip);
      console.log('Телефон   http://'+ip+':'+port+'/');
    }catch(err){console.error('Адрес недоступен',ip,err.message);}
  }
  if(!ips.length){
    control.close();
    throw Error('Нет доступных адресов. Закройте предыдущий сервер игры и повторите запуск.');
  }
  console.log('Ведущий   '+root+'/');
  console.log('Оставьте окно открытым. При открытии страницы телефоном здесь появится сообщение.');
  if(process.platform==='win32')execFile('explorer.exe',[root],()=>{});
}
start().catch(e=>{
  console.error(e.code==='EADDRINUSE'?'Порт занят. Закройте старое окно игры и повторите запуск.':e.message);
  process.exit(1);
});
