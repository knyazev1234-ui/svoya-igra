// Isolate the native client from the game. Only the player listener is forwarded.
async function run(sdk,port,report){
  if(!Number.isInteger(port)||port<1||port>65535||port===8765)throw Error('Некорректный порт пульта');
  const tunnel=await sdk.createTunnel({
    forwarding:'127.0.0.1:'+port,httpsOnly:true,optional:{ssl:true},
    autoReconnect:false,connectTimeoutMs:15000,establishTimeoutMs:20000
  });
  let last='';
  try{
    report({stage:'connect'});
    await tunnel.start();
    for(;;){
      const urls=await tunnel.urls();
      const entry=urls.find(s=>typeof s==='string' && s.startsWith('https://'));
      if(entry){
        const address=new URL(entry).origin;
        if(last!==address){last=address;report({url:address});}
      }
      await new Promise(ok=>setTimeout(ok,2500));
      if(await tunnel.getStatus()==='closed')throw Error('Сессия Pinggy закрыта.');
    }
  }finally{await tunnel.stop();}
}
if(require.main===module){
  process.on('disconnect',()=>process.exit(0));
  const report=msg=>process.send(msg);
  import('@pinggy/pinggy').then(({pinggy})=>run(pinggy,Number(process.argv[2]),report))
    .catch(e=>process.send({error:String(e.message||e).slice(0,240)},()=>process.exit(1)));
}
module.exports={run};
