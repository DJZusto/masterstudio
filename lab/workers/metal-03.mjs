import {reduceMetallicAM} from '../processors/metallic-guard.mjs?v=118';

self.onmessage = ({data:{channels,sr,protect}}) => {
  const r=reduceMetallicAM(channels,sr,0.55,protect);
  if (!r.applied) return self.postMessage({regions:[],reason:r.stats.reason});
  // Only copy the wet spans back. Inactive channels still contain dry PCM.
  const regions=[],transfer=[];
  for (const {start,end,hz} of r.stats.regions) {
    const wet=r.channels.map(x=>x.slice(start,end));
    let dry=0,cross=0,diff=0;
    for(let ch=0;ch<channels.length;ch++){
      const input=channels[ch],y=wet[ch];
      for(let i=0;i<y.length;i++){
        const x=input[start+i],d=y[i]-x;
        dry+=x*x;cross+=x*d;diff+=d*d;
      }
    }
    if(!diff)continue;
    regions.push({start,end,hz,wet,dry,cross,diff});
    for(const x of wet)transfer.push(x.buffer);
  }
  self.postMessage({regions},transfer);
};
