import { DurableObject } from 'cloudflare:workers';

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/') return Response.json({service:'svoya-igra-ws',version:1});
    if (request.headers.get('Origin') !== 'https://knyazev1234-ui.github.io')
      return new Response(null,{status:403});
    const match = /^\/v1\/([A-Z2-9]{6})$/.exec(path);
    if (!match || request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null,{status:400});
    return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
  }
};

export class QuizRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = ctx;
    this.limits = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  fetch() {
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
      const entries = Object.entries(reg?.routes || {});
      if (!['team','host'].includes(reg?.role) || !entries.length ||
          entries.length > (reg.role === 'team' ? 1 : 10) ||
          !entries.every(([i,v])=>/^[0-9]$/.test(i) && typeof v==='string' && /^[a-f0-9]{64}$/.test(v)))
        return ws.close(1008,'routes');
      ws.serializeAttachment({role:reg.role,routes:Object.fromEntries(entries)});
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
    // One room serializes deliveries to the host. No offline packet replay.
    for (const other of this.room.getWebSockets()) {
      if (other===ws || other.readyState!==1) continue;
      const to = other.deserializeAttachment();
      if (to && to.role!==from.role && to.routes[idx]===from.routes[idx]) {
        try { other.send(data); } catch { /* disconnected during delivery */ }
      }
    }
  }
  webSocketClose(ws, code) { ws.close(code===1000 ? 1000 : 1001); }
}
