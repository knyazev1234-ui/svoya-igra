// Loaded only by wifi.cjs. Keep the original v10 transport on static hosting.
function connectLan(s, keys) {
  const auth={id:device,code:buzzerState.room,token:mobile?location.hash.slice(1):lan.secret};
  if(!mobile){
    const picker=document.getElementById('wifiIP');
    const input=document.getElementById('qrBaseUrlInput');
    const addr=()=> 'http://'+picker.value+':'+lan.port+'/';
    if(!lan.secret) {
      lastLinkStatus='Откройте ведущего на компьютере через 127.0.0.1';
      updateSyncStatusLabel();
      return;
    }
    if(!picker.options.length) for(const ip of lan.ips)picker.add(new Option(ip,ip));
    getDefaultBaseUrl=addr;
    autoFillBaseUrl=picker.onchange=()=>{
      input.value=addr();
      renderQrCards();
      updateSyncStatusLabel();
    };
    input.readOnly=true;
    input.value=addr();
    updateSyncStatusLabel();
  }
  let current, retry, last=0;
  function post(url,data,signal){
    return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...auth,...data}),signal}).then(r=>{
        if(!r.ok) throw Error('LAN '+r.status);
        return r;
      });
  }
  const link={
    end(){clearTimeout(retry);current?.abort();},
    checkLink(now,reset){
      if(current && (reset||now-last>5500))current.abort();
    },
    send(team,body){
      if(!s.ready.has(link))return;
      const controller=current;
      return post('/send',{team,body},controller.signal).catch(()=>controller.abort());
    }
  };
  s.clients.push(link);
  s.lan=link;
  async function run(){
    if(session!==s)return;
    current=new AbortController();
    last=Date.now();
    try{
      const res=await post('/stream',mobile?{}:{credentials:keys},current.signal);
      const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf='';
      while(session===s){
        const {value,done}=await reader.read();
        if(done||session!==s)break;
        last=Date.now();
        buf+=value;
        const lines=buf.split('\n');
        buf=lines.pop();
        for(const line of lines){
          const {ready,body,team}=JSON.parse(line);
          if(ready){
            s.ready.add(link);
            s.channels.set(link,true);
            if(mobile)hello();else syncTeamsRosterToPeers();
            status();
          }
          if(body)receive(team,body,team===MAX_TEAMS?false:link);
        }
      }
    }catch(err){if(!current.signal.aborted) console.warn('Wi-Fi',err);}
    finally{
      current.abort();
      current=null;
      s.ready.clear(); s.channels.clear(); s.directAt=0;
      if(session===s){
        status();
        retry=setTimeout(run,800);
      }
    }
  }
  run();
}
