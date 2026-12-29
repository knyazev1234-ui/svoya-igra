// Loaded only by wifi.cjs. Keep the original v10 transport on static hosting.
function connectLan(s, keys) {
  const auth={id:device,code:buzzerState.room,token:mobile?location.hash.slice(1):lan.secret};
  if(!mobile){
    const picker=document.getElementById('wifiIP');
    const input=document.getElementById('qrBaseUrlInput');
    const addr=()=> lan.internet ? (lan.publicUrl ? lan.publicUrl+'/' : '') : 'http://'+picker.value+':'+lan.port+'/';
    if(!lan.secret) {
      lastLinkStatus='Откройте ведущего на компьютере через 127.0.0.1';
      updateSyncStatusLabel();
      return;
    }
    if(!picker.options.length) for(const ip of lan.ips)picker.add(new Option(ip,ip));
    function showAddress(){
      if(lan.internet){
        const offline=!lan.publicUrl;
        for(const id of ['hallQR','hallActions','qrTeamsGrid']){
          const el=document.getElementById(id);
          if(el)el.style.display=offline?'none':'';
        }
        if(offline){
          document.getElementById('manualURL').textContent='Ждём адрес для пультов…';
          document.getElementById('lanVisit').textContent='Дождитесь нового QR';
          return;
        }
      }
      document.getElementById('manualURL').textContent=lan.internet?'Можно подключаться по 4G или 5G':addr();
      document.getElementById('manualRoom').textContent=buzzerState.room;
      document.getElementById('lanVisit').textContent='Ждём открытия страницы на телефоне';
    }
    showAddress();
    getDefaultBaseUrl=addr;
    autoFillBaseUrl=picker.onchange=()=>{
      input.value=addr();
      showAddress();
      renderQrCards();
      updateSyncStatusLabel();
    };
    const renew=document.getElementById('renewTunnel');
    if(renew)renew.onclick=async()=>{
      if(!confirm('Сменить адрес пультов? Всем игрокам потребуется новый QR. Счёт и вопросы сохранятся.'))return;
      renew.disabled=true;
      try{await post('/renew',{});}
      catch{document.getElementById('manualURL').textContent='Не удалось сменить адрес. Проверьте окно сервера.';}
      finally{renew.disabled=false;}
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
      if(mobile && lan.internet){
        // Short, complete JSON responses work even with a buffering HTTP proxy.
        while(session===s && !current.signal.aborted){
          const response=await post('/poll',{},current.signal);
          const messages=await response.json();
          if(session!==s || current.signal.aborted)return;
          last=Date.now();
          if(!s.ready.has(link)){
            s.ready.add(link);
            s.channels.set(link,true);
            hello();
            status();
          }
          for(const {team,body} of messages)if(body)receive(team,body,team===MAX_TEAMS?false:link);
        }
        return;
      }
      const res=await post('/stream',mobile?{}:{credentials:keys},current.signal);
      const reader=res.body.getReader();
      const utf8=new TextDecoder();
      let buf='';
      while(session===s){
        const {value,done}=await reader.read();
        if(done||session!==s)break;
        last=Date.now();
        buf+=utf8.decode(value,{stream:true});
        const lines=buf.split('\n');
        buf=lines.pop();
        for(const line of lines){
          const {ready,body,team,lastVisit,visitStatus,publicUrl,tunnelStatus}=JSON.parse(line);
          if(!mobile && lan.internet && typeof publicUrl==='string' && publicUrl!==lan.publicUrl){
            lan.publicUrl=publicUrl;
            document.getElementById('openHall').removeAttribute('href');
            autoFillBaseUrl();
            if(publicUrl)document.getElementById('manualURL').textContent='Адрес изменился. Отсканируйте новый QR';
          }
          if(!mobile && lan.internet && !publicUrl && tunnelStatus){
            document.getElementById('manualURL').textContent=tunnelStatus;
            document.getElementById('lanVisit').textContent='QR появится после подключения';
          }
          if(!mobile && lan.internet && publicUrl && tunnelStatus && !lastVisit){
            document.getElementById('lanVisit').textContent=tunnelStatus;
          }
          if(!mobile && lastVisit){
            document.getElementById('lanVisit').textContent=(visitStatus||'Запрос страницы пульта получен')+' · '+new Date(lastVisit).toLocaleTimeString('ru-RU');
          }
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
