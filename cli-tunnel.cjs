// The foreground CLI owns the lifetime of the tunnel. Never expose the host listener.
const {spawn,execFile}=require('node:child_process');
const {promisify,stripVTControlCharacters}=require('node:util');
const {file}=require('./pinggy/download.cjs');
function addressFor(output,port){
  for(const line of stripVTControlCharacters(output).split(/\r?\n/)){
    const parts=line.trim().split(/\s+/);
    const local=parts.at(-2);
    if(!['127.0.0.1:'+port,'localhost:'+port,'http://127.0.0.1:'+port].includes(local))continue;
    const match=/^https?:\/\/([a-z0-9.-]+)\/?$/i.exec(parts.at(-1));
    if(match&&/\.pinggy\.[a-z]+$/i.test(match[1]))return 'https://'+match[1].toLowerCase();
  }
  return '';
}
async function open(gate,notify){
  await new Promise((ok,fail)=>gate.server.once('error',fail).listen(0,'127.0.0.1',ok));
  const port=gate.server.address().port;
  if(port===8765)throw Error('Порт пульта совпал с портом ведущего.');
  let proc,stopping=false;
  process.on('exit',()=>proc?.kill());
  process.on('SIGINT',()=>{stopping=true;process.exit(0);});
  return new Promise((resolve,reject)=>{
    let initial=true,failures=0;
    function start(){
      let last='',ended=false,timer,detail='',missing=0,fromOutput=false;
      notify('','Запуск Pinggy CLI. Ждём ссылку на пульт…');
      const child=proc=spawn(file,['-p','443','-R0:127.0.0.1:'+port],{stdio:['ignore','pipe','inherit'],windowsHide:true});
      const deadline=setTimeout(()=>finish(detail||'За минуту Pinggy не выдал адрес пульта.'),60000);
      // Pinggy 0.7.3 offers a user-wide installation only on an interactive
      // terminal. Plain output also supplies the URL for this exact tunnel.
      function accept(url){
        if(!url||ended)return;
        missing=0;
        if(url===last)return;
        clearTimeout(deadline);
        last=url;
        failures=0;
        gate.setOrigin(url);
        if(initial){initial=false;resolve(url);}
        else notify(url,'Адрес изменился. Отсканируйте новый QR.');
      }
      let pending='',readingUrls=false;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        const lines=(pending+chunk).split(/[\r\n]/);
        pending=lines.pop().slice(-4096);
        for(const raw of lines){
          const line=stripVTControlCharacters(raw).trim();
          if(/Remote URLs:|Reconnected:/i.test(line))readingUrls=true;
          if(/─{3}|Press Ctrl\+C/i.test(line))readingUrls=false;
          if(/error|failed|denied/i.test(line))detail=line.slice(0,200);
          if(!readingUrls)continue;
          const found=line.match(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.pinggy\.[a-z]+)(?=[\s/,]|$)/i);
          if(found&&!/^(?:admin|www|dashboard|docs|free|pro)\./i.test(found[1])){
            fromOutput=true;
            accept('https://'+found[1].toLowerCase());
          }
        }
      });
      function finish(reason){
        if(ended||stopping)return;
        ended=true;
        clearTimeout(deadline);
        clearTimeout(timer);
        child.kill();
        gate.setOrigin('');
        if(++failures>=2){
          const msg=reason+' Закройте окно и проверьте сообщения Pinggy.';
          if(initial)reject(Error(msg));else notify('',msg);
          return;
        }
        notify('',reason+' Повтор через 8 секунд.');
        setTimeout(start,8000);
      }
      gate.renew=()=>{
        if(ended||stopping||!last)return false;
        failures=0;
        gate.reset();
        finish('Запрошен новый адрес.');
        return true;
      };
      child.once('error',err=>finish('Ошибка запуска Pinggy CLI: '+err.code));
      child.once('exit',code=>finish('Pinggy CLI завершился ('+code+').'));
      async function poll(){
        try{
          const {stdout}=await promisify(execFile)(file,['ps'],{windowsHide:true,timeout:8000});
          if(ended)return;
          const url=addressFor(stdout,port);
          if(url)accept(url);
          else if(last&&!fromOutput&&++missing>=3)return finish('Адрес пульта пропал из списка Pinggy.');
        }catch(e){
          detail='Не удалось получить список подключений Pinggy ('+e.code+').';
          if(last&&!fromOutput&&++missing>=3)return finish(detail);
        }
        if(!ended)timer=setTimeout(poll,last?6000:1600);
      }
      timer=setTimeout(poll,1600);
    }
    start();
  });
}
module.exports={open,addressFor};
