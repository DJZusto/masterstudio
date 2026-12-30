import {encodeWav} from './wav-codec.mjs';

// A one-use same-origin handoff. No server round trip or persistent transfer cache.
export function openDAW(channels,sr,label,options,lang){
  const en=lang==='en',token=crypto.randomUUID();
  const target=new URL('../../daw/',import.meta.url);
  target.hash='metal-'+token;
  return new Promise((resolve,reject)=>{
    const child=window.open(target.href,'_blank');
    const failed=()=>finish(en?'Could not open the DAW. Allow pop-ups and retry.':'DAW를 열지 못했어요. 팝업을 허용하고 다시 시도해 주세요.');
    let sent=false;
    const timer=setTimeout(failed,60000);
    function finish(message){
      clearTimeout(timer);window.removeEventListener('message',receive);
      if(message)reject({publicMessage:message});else resolve();
    }
    function receive(e){
      if(e.origin!==location.origin||e.source!==child||e.data?.token!==token)return;
      if(e.data.type==='metal-ready'&&!sent){
        sent=true;
        try{
          const file=new File([encodeWav(channels,sr,'f32')],label.replace(/\.[^.]+$/,'')+'.wav',{type:'audio/wav'});
          child.postMessage({type:'metal-file',token,file,options},location.origin);
        }catch{failed()}
      }else if(e.data.type==='metal-opened'&&sent)finish();
      else if(e.data.type==='metal-error')finish(en?'Transfer failed. Your original is intact.':'전송에 실패했어요. 복원실에 원본이 남아 있어요.');
    }
    if(!child)return failed();
    window.addEventListener('message',receive);
  });
}
