const {fork}=require('node:child_process');
const path=require('node:path');
async function open(gate,notify){
  await new Promise((ok,fail)=>gate.server.once('error',fail).listen(0,'127.0.0.1',ok));
  const port=gate.server.address().port;
  let active,failures=0;
  process.on('exit',()=>active?.kill());
  process.on('SIGINT',()=>process.exit(0));
  return new Promise(resolve=>{
    let initial=true;
    function connect(){
      notify('','Загружаем клиент Pinggy…');
      const child=active=fork(path.join(__dirname,'pinggy','worker.cjs'),[String(port)],{windowsHide:true});
      let stage='загрузка пакета',finished=false,last='';
      const timer=setTimeout(()=>fail('Превышено время ожидания. Этап — '+stage),45000);
      function fail(reason){
        if(finished)return;
        finished=true;
        clearTimeout(timer);
        child.kill();
        gate.setOrigin('');
        if(++failures>=3){
          notify('',reason+' Попытки остановлены. Подробности в окне сервера.');
          return;
        }
        notify('',reason+' Повтор через 5 с.');
        setTimeout(connect,5000);
      }
      child.on('message',msg=>{
        if(finished)return;
        if(msg.error)return fail('Pinggy — '+msg.error);
        if(msg.stage==='connect'){
          stage='соединение с Pinggy по TLS';
          notify('','Клиент загружен. Устанавливаем защищённое соединение с Pinggy…');
        }
        if(!msg.url || msg.url===last)return;
        if(!/^https:\/\/[a-z0-9.-]+$/i.test(msg.url))return fail('Получен неверный адрес пульта.');
        clearTimeout(timer);
        last=msg.url;
        failures=0;
        gate.setOrigin(last);
        if(initial){initial=false;resolve(last);}
        else notify(last,'Адрес изменился. Отсканируйте свежий QR.');
      });
      child.once('error',err=>fail(err.message));
      child.once('exit',code=>fail('Клиент Pinggy завершился. Код '+code+'.'));
    }
    connect();
  });
}
module.exports={open};
