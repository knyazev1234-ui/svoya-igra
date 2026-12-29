// Run with Node.js 20+ from the game folder. One host, one trusted LAN.
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const {execFile} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const port = 8765;
const ips = Object.values(os.networkInterfaces()).flat().filter(a =>
  a.family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)
).map(a => a.address);
if (!ips.length) throw Error('Подключите компьютер к домашней сети Wi-Fi и повторите запуск.');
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
setInterval(()=>{for(const p of peers.values()) send(p,{tick:true});},1500).unref();

async function route(req,res) {
  const ip = req.socket.localAddress;
  const origin = 'http://' + ip + ':' + port;
  const pc = ip===local && req.socket.remoteAddress===local;
  const fail = (code=403)=>res.writeHead(code).end();
  if (req.headers.host!==ip+':'+port) return fail();
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  const url = decodeURIComponent(new URL(req.url,origin).pathname);
  if (req.method==='GET' || req.method==='HEAD') {
    if (url==='/' || url==='/index.html') {
      const config = pc && !new URL(req.url,origin).searchParams.has('buzzer') ? {secret,ips,port} : {};
      const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8')
        .replace('<script src="js/mqtt.min.js"></script>', '<script>window.lan='+JSON.stringify(config)+'</script><script src="js/lan.js"></script>')
        .replace('Приоритет Wi-Fi · v10','Локальная сеть · v11')
        .replace('Отсканируйте код и выберите команду','Одна сеть Wi-Fi · только для доверенной сети (HTTP)<br><select id="wifiIP"></select>')
        .replace(/<label style="[^"]*">IP компьютера[\s\S]*?Базовый адрес[^<]*<\/label>/,'<label>Адрес компьютера для телефонов</label>')
        .replace(' · 🟡 Через интернет','');
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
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
  if(url==='/stream' && admin) {
    if(!Array.isArray(credentials)||credentials.length!==11)return fail();
    if(room!==code || credentials.join()!==keys.join()){
      for(const p of peers.values())p.res.end();
      peers.clear();
    }
    host?.res.end();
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
    for(const [who,p] of peers)if(p.idx===team && (body.type!=='admit'||body.device===who))send(p,{team,body});
  } else {
    if(!host || !(idx===10?['list','enter']:['hello','press','reaction','eggVeto','animeAnswer']).includes(body.type))return fail();
    body.device=id;
    send(host,{team:idx,body});
  }
  res.writeHead(204).end();
}
for(const ip of [local,...ips]){
  const server=http.createServer((req,res)=>route(req,res).catch(()=>res.headersSent?res.destroy():res.writeHead(400).end()));
  server.on('error',err=>console.error(ip,err.message));
  server.listen(port,ip,()=>{
    console.log(ip===local?'Ведущий '+root:'Wi-Fi '+ip);
    if(ip===local && process.platform==='win32')execFile('explorer.exe',[root],()=>{});
  });
}
