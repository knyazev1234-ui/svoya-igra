const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const arch=process.arch;
const version='v0.7.3';
const name='pinggy-win-'+arch+'.exe';
const file=path.join(__dirname,name);
const repo='Pinggy-io/cli-js';
const release='https://github.com/'+repo+'/releases/download/'+version+'/'+name;

async function download(){
  if(process.platform!=='win32'||!['x64','arm64'].includes(arch))
    throw Error('Нужен Node.js для Windows x64 или ARM64.');
  const temp=file+'.'+crypto.randomUUID()+'.part';
  try{
    console.log('Проверяем официальный выпуск '+version+'…');
    const api=await fetch('https://api.github.com/repos/'+repo+'/releases/tags/'+version,
      {headers:{'User-Agent':'Quiz-Launcher'},signal:AbortSignal.timeout(20000)});
    if(!api.ok)throw Error('GitHub API HTTP '+api.status);
    const asset=(await api.json()).assets.find(a=>a.name===name);
    if(!asset||asset.browser_download_url.toLowerCase()!==release.toLowerCase()||!/^sha256:[0-9a-f]{64}$/.test(asset.digest))
      throw Error('GitHub не предоставил данные для проверки файла.');
    console.log('Загружаем '+name+' ('+Math.ceil(asset.size/1048576)+' МБ)…');
    const response=await fetch(release,{signal:AbortSignal.timeout(240000)});
    if(!response.ok)throw Error('GitHub HTTP '+response.status);
    const hash=crypto.createHash('sha256');
    await pipeline(response.body,async function*(chunks){
      for await(const chunk of chunks){hash.update(chunk);yield chunk;}
    },fs.createWriteStream(temp,{flags:'wx'}));
    if(fs.statSync(temp).size!==asset.size||'sha256:'+hash.digest('hex')!==asset.digest)
      throw Error('Проверка загрузки не прошла.');
    fs.renameSync(temp,file);
    console.log('Размер и SHA-256 проверены.');
  }finally{fs.rmSync(temp,{force:true});}
}
if(require.main===module){
  if(process.argv.includes('--check'))process.exit(fs.existsSync(file)?0:1);
  download().catch(e=>{
    console.error('Ошибка загрузки:',e.message,e.cause?.code||'');
    console.error('Скачайте '+name+' со страницы https://pinggy.io/cli/ и положите в папку pinggy рядом с download.cjs. Затем повторите запуск.');
    process.exitCode=1;
  });
}
module.exports={file,download};
