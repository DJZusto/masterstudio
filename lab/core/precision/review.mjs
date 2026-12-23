import {scanNonlinear} from './nonlinear.mjs'
import {scanHarmonics} from './harmonics.mjs'
import {scanRL07F} from './rl07f.mjs'
import {scanRL07G} from './rl07g.mjs'
import {scanEdges} from './edges.mjs'
import {repeats} from './repeat.mjs'

// Merge only nearby evidence. Keep the actual cue and reference timestamps intact.
export function reviewDistortion(channels,sr,legacy=[]){
 const events=[...legacy.map(e=>({...e,kind:'flat-peak'})),...scanEdges(channels,sr),...repeats(channels,sr),...scanNonlinear(channels,sr),...scanHarmonics(channels,sr),...scanRL07F(channels,sr),...scanRL07G(channels,sr)]
 events.sort((a,b)=>a.startSec-b.startSec)
 const groups=[]
 for(const e of events){
  let g=groups.at(-1)
  if(!g||e.startSec>g.endSec+.06||e.endSec-g.startSec>1){
   g={startSec:e.startSec,endSec:e.endSec,evidence:[],autoProcessAllowed:false}
   groups.push(g)
  }
  g.endSec=Math.max(g.endSec,e.endSec)
  g.evidence.push(e)
 }
 const length=channels[0].length/sr
 for(const g of groups){
  const match=g.evidence.find(e=>e.kind==='repeat-compression')
  g.listen=[Math.max(0,g.startSec-.4),Math.min(length,g.endSec+.4)]
  g.prompt=match?'비슷한 연주보다 큰 음이 눌려 들릴 수 있어요. 앞뒤 같은 소리와 비교해 보세요.':
  g.evidence.some(e=>e.kind==='vocal-warble')?'이 부분에서 보컬이나 중심 악기가 비정상적으로 빠르게 떨리거나 기계음처럼 흔들리는지 들어보세요. 자연스러운 비브라토라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='pitch-instability')?'이 부분에서 길게 끌리는 음의 음정이 살짝 처지거나 불안정하게 흔들리는지 들어보세요. 의도한 음정 표현이라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='reverb-metallic-tail')?'이 부분에서 소리 뒤쪽 잔향에 금속성 울림이나 인위적인 공명이 남아 있는지 들어보세요. 의도한 공간 효과라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='reverb-pre-echo')?'이 부분에서 큰 소리가 나오기 직전에 고역 잡음이 미리 번지며 새어 나오는지 들어보세요. 의도한 리버스 효과라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='metallic-am')?'이 부분에서 고역에 얇은 금속성 떨림이나 전자음 같은 지글거림이 갑자기 들리는지 확인해 보세요. 의도한 이펙트라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='metallic-comb')?'이 부분에서 속이 빈 듯한 금속성 공명이나 빗살 울림이 생기는지 들어보세요. 의도한 공간·플랜저 효과라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='mono-upper-harmonics')?'이 부분에서 합쳐진 악기 소리의 고역이 갑자기 거칠어지거나 찌그러지는지 들어보세요. 일부러 넣은 질감일 수도 있어요.':
  g.evidence.some(e=>e.kind==='low-harmonics')?'이 부분에서 베이스나 저역 악기가 갑자기 찌그러지거나 거친 배음이 생기는지 들어보세요. 일부러 넣은 질감일 수도 있어요.':
  g.evidence.some(e=>e.kind==='upper-harmonics')?'이 부분에서 기타나 중고역 악기에 얇은 지글거림이나 거친 배음이 갑자기 생기는지 들어보세요. 의도한 드라이브라면 그대로 두세요.':
  g.evidence.some(e=>e.kind==='nonlinear-change')?'이 부분에서 큰 음이 갑자기 눌리거나 거칠어지는지 들어보세요. 일부러 넣은 질감일 수도 있어요.':
  '센 음에서만 갈라지는 소리가 나는지 들어보세요. 의도한 악기 질감이라면 그대로 두세요.'
 }
 return groups
}
