// Detect peaks followed by a sharp loss of slope and a matching exit.
// Cluster by level across nearby peaks, even if a quieter overlapping part
// bends the clipped segment. This is strictly listening evidence.
export function scanEdges(channels,sr){
 const found=[], frame=Math.round(sr*.4), max=Math.round(sr*.003)
 for(const [channel,x] of channels.entries()){
  for(let start=0;start<x.length;start+=frame){
   const end=Math.min(x.length-3,start+frame)
   let peak=0
   for(let i=start;i<end;i++)peak=Math.max(peak,Math.abs(x[i]))
   if(peak<.025)continue
   const events=[]
   for(let i=Math.max(start,3);i<end;i++){
    const s=Math.sign(x[i]),y=Math.abs(x[i])
    if(y<peak*.6)continue
    const left=s*(x[i]-x[i-1]),right=s*(x[i+1]-x[i])
    if(left<peak*.001||Math.abs(right)>.48*left||s*x[i-2]>y-left*.95)continue
    let rough=0
    for(let j=i+1;j<=i+max&&j<end;j++){
     const slope=s*(x[j]-x[j-1]),exit=s*(x[j]-x[j+1])
     rough+=Math.abs(slope)
     const len=j-i
     if(rough>len*left*.42||Math.abs(x[j]-x[i])>.12*y)break
     if(len<Math.max(2,Math.round(sr*.000065))||exit<peak*.001||rough>len*exit*.42||Math.abs(slope)>.48*exit)continue
     if(s*x[j+2]>s*x[j]-exit*.95)continue
     const bend=rough/(len*Math.min(left,exit))
     const level=.5*(y+s*x[j])
     events.push({i,j,s,level,bend})
     i=j;break
    }
   }
   if(events.length<2)continue
   events.sort((a,b)=>a.level-b.level)
   for(const [radius,limit,count] of [[.0004,.03,2],[.014,.19,5],[.045,.18,8]]){
    const valid=events.filter(e=>e.bend<=limit)
    let lo=0,best=0,pos=0,k0=0
    for(let k=0;k<valid.length;k++){
     if(valid[k].s>0)pos++
     while(valid[lo].level<valid[k].level*(1-radius)){if(valid[lo++].s>0)pos--}
     const n=k+1-lo
     if(n>best&&(radius<.001||Math.min(pos,n-pos)>=2)){best=n;k0=lo}
    }
    if(best<count)continue
    const hits=valid.slice(k0,k0+best).sort((a,b)=>a.i-b.i)
    found.push({kind:'edge-cluster',channel,startSec:hits[0].i/sr,endSec:(hits.at(-1).j+1)/sr,
      count:best,radius,autoProcessAllowed:false})
    break
   }
  }
 }
 return found
}
