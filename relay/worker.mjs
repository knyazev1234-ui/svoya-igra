import { DurableObject } from 'cloudflare:workers';

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/') return Response.json({service:'svoya-igra-ws',version:2});
    if (request.headers.get('Origin') !== 'https://knyazev1234-ui.github.io')
      return new Response(null,{status:403});
    const match = /^\/v1\/([A-Z2-9]{6})$/.exec(path);
    if (!match || !(request.method === 'POST' || (request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket')))
      return new Response(null,{status:400});
    return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
  }
};

function registration(reg) {
  const entries = Object.entries(reg?.routes || {});
  if (!['team','host'].includes(reg?.role) || !entries.length ||
      entries.length > (reg.role === 'team' ? 1 : 10) ||
      !entries.every(([i,v])=>/^[0-9]$/.test(i) && typeof v==='string' && /^[a-f0-9]{64}$/.test(v)))
    return null;
  return {role:reg.role,routes:Object.fromEntries(entries)};
}

const headers={'Access-Control-Allow-Origin':'https://knyazev1234-ui.github.io','Cache-Control':'no-store'};
const reply=(body='',status=200)=>new Response(body,{status,headers});

export class QuizRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = ctx;
    this.inboxes = new Map();
    this.limits = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  fetch(request) {
    if (request.method==='POST') return this.http(request);
    if (this.room.getWebSockets().length >= 64) return new Response(null,{status:429});
    const [client, server] = Object.values(new WebSocketPair());
    this.room.acceptWebSocket(server);
    return new Response(null,{status:101,webSocket:client});
  }
  webSocketMessage(ws, data) {
    const from = ws.deserializeAttachment();
    if (!from) {
      // Routing identifiers are one-way digests, never QR encryption keys.
      if (typeof data !== 'string' || data.length > 1024) return ws.close(1008,'registration');
      let reg;
      try { reg = JSON.parse(data); } catch { return ws.close(1008,'registration'); }
      const route = registration(reg);
      if (!route) return ws.close(1008,'routes');
      ws.serializeAttachment(route);
      ws.send('ready');
      return;
    }
    const now = Date.now();
    let rate = this.limits.get(ws);
    if (!rate || now-rate.start>=1000) this.limits.set(ws,rate={start:now,count:0});
    if (++rate.count > (from.role==='host'?300:40)) return ws.close(1008,'rate');
    if (!(data instanceof ArrayBuffer) || data.byteLength < 30 || data.byteLength > 65537)
      return ws.close(1008,'packet');
    const idx = new Uint8Array(data)[0];
    if (!from.routes[idx]) return ws.close(1008,'team');
    this.forward(from,data);
  }
  forward(from,data) {
    const idx=new Uint8Array(data)[0];
    // One room serializes deliveries to the host. No offline packet replay.
    for (const other of this.room.getWebSockets()) {
      if (other.readyState!==1) continue;
      const to = other.deserializeAttachment();
      if (to && to.role!==from.role && to.routes[idx]===from.routes[idx]) {
        try { other.send(data); } catch { /* disconnected during delivery */ }
      }
    }
    for (const box of this.inboxes.values()) {
      if (box.expires<Date.now() || box.role===from.role || box.routes[idx]!==from.routes[idx]) continue;
      if (box.queue.length>=24) box.queue.shift();
      box.queue.push({data,at:Date.now()});
      box.flush?.();
    }
  }
  // HTTP and WebSocket share one room. No QR keys or persistent message storage.
  async http(request) {
    const size=Number(request.headers.get('Content-Length'));
    if (!size || size>91000) return reply('',413);
    let input;
    try { input=await request.json(); } catch { return reply('',400); }
    const reg=registration(input);
    if (!reg || !/^[a-f0-9]{32}$/.test(input.id)) return reply('',400);
    if (input.packet!==undefined) {
      let bytes;
      try { bytes=Uint8Array.from(atob(input.packet),c=>c.charCodeAt(0)); }
      catch { return reply('',400); }
      if (bytes.length<30 || bytes.length>65537 || !reg.routes[bytes[0]]) return reply('',400);
      this.forward(reg,bytes.buffer);
      return reply('ok');
    }
    const now=Date.now();
    for (const [k,v] of this.inboxes) if (v.expires<now) this.inboxes.delete(k);
    const key=input.id+JSON.stringify(reg);
    let box=this.inboxes.get(key);
    if (!box) {
      if (this.inboxes.size>=48) return reply('',429);
      box={...reg,queue:[]};
      this.inboxes.set(key,box);
    }
    box.flush?.();
    box.expires=now+16000;
    return new Promise(resolve=>{
      const timer=setTimeout(()=>box.flush?.(),11000);
      box.flush=()=>{
        clearTimeout(timer);
        box.flush=null;
        const batch=box.queue.splice(0).filter(p=>Date.now()-p.at<1500);
        const encoded=batch.map(p=>{
          let str='';
          const bytes=new Uint8Array(p.data);
          for(let i=0;i<bytes.length;i+=8192) str+=String.fromCharCode(...bytes.subarray(i,i+8192));
          return btoa(str);
        });
        resolve(reply(JSON.stringify(encoded)));
      };
      if (box.queue.length) box.flush();
    });
  }
  webSocketClose(ws, code) { ws.close(code===1000 ? 1000 : 1001); }
}
