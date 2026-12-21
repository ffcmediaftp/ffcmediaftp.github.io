// File handles stay in the current tab. No network or file-writing APIs.
export const MiB=1048576, STABLE=10000, WINDOW=10000;
export const names=['CAM 3','CAM 4'];
export const labels=['CAM-3','CAM-4'];
export function channel(i,dir=null){
 return {i,dir,files:new Map(),lastScan:0,lastGrowth:0,lastArrival:0,rate:0,bytes:0,history:[],series:[],err:'',silent:false,token:0};
}
export function stable(f,t){return f.size>0 && t-f.changed>=STABLE}
export function observe(c,incoming,t,delay=60000,reset=false){
 const base=!c.lastScan||!!c.err||reset;
 const gap=t-c.lastScan>15000;
 const resume=c.silent;
 let delta=0,added=0,changed=0;
 const list=new Map();
 for(const f of incoming){
   const old=c.files.get(f.path);
   if(old && old.size===f.size && old.mtime===f.mtime){
     list.set(f.path,old);continue
   }
   const diff=Math.max(0,f.size-(old?.size||0));
   if(!base){delta+=diff;if(!old)added++;changed++}
   const arrival=old?.arrival??(base?Math.min(f.mtime||t,t):t);
   list.set(f.path,{...f,cam:c.i,changed:t,arrival,baseline:old?.baseline??base});
 }
 c.files=list;c.err='';c.lastScan=t;
 if(base||gap){
   c.history=[];c.series=[];c.rate=0;c.bytes=0;
   c.lastGrowth=0;c.silent=false
 }
 if(!gap)c.bytes+=delta;
 if(added)c.lastArrival=t;
 if(changed && (delta>0||added)){c.lastGrowth=t;c.silent=false}
 c.history.push({t,bytes:c.bytes});
 while(c.history.length>1 && t-c.history[1].t>=WINDOW)c.history.shift();
 const head=c.history[0];
 c.rate=t-head.t>=300?(c.bytes-head.bytes)*1000/(t-head.t)/MiB:0;
 c.series.push({t,y:c.rate});c.series=c.series.filter(p=>t-p.t<=60000);
 if(delay>0 && c.lastGrowth && t-c.lastGrowth>=delay)c.silent=true;
 if(delay===0)c.silent=false;
 return {added,delta,quiet:!resume&&c.silent,back:resume&&!!changed&&!c.silent&&!base&&!gap};
}
export async function readDir(dir,valid=()=>true){
 const rows=[],todo=[[dir,'']];
 while(todo.length && valid()){
   const [d,prefix]=todo.pop(),batch=[];
   for await(const [name,h] of d.entries()){
     if(!valid())return [];
     if(name.startsWith('.'))continue;
     if(h.kind==='directory')todo.push([h,prefix+name+'/']);
     else if(/\.arw$/i.test(name))batch.push([name,h]);
   }
   for(let k=0;k<batch.length&&valid();k+=20){
     await Promise.all(batch.slice(k,k+20).map(async ([name,h])=>{
       try{
         const f=await h.getFile();
         rows.push({path:prefix+name,name,handle:h,size:f.size,mtime:f.lastModified})
       }catch(e){if(e.name!=='NotFoundError')throw e}
     }))
   }
 }
 return rows
}
export async function validatePair(a,b){
 if(!a||!b)return;
 if(await a.isSameEntry(b)||await a.resolve(b)!==null||await b.resolve(a)!==null){
  throw Error('Choose two separate camera folders. One cannot contain the other.')
 }
}
export async function fromParent(dir){
 const pair=[null,null];
 for await(const [name,h] of dir.entries()){
   if(h.kind!=='directory')continue;
   const i=labels.indexOf(name.toUpperCase());
   if(i!==-1)pair[i]=h
 }
 if(pair.includes(null))throw Error('Choose the folder containing CAM-3 and CAM-4, or select each camera folder separately.');
 return pair
}
async function fresh(r){
 const f=await r.handle.getFile();
 if(f.size!==r.size||f.lastModified!==r.mtime)throw Error('File changed');
 return f
}
async function sample(r){
 const f=await fresh(r),n=32768;
 const part=new Blob([f.slice(0,n),f.slice(Math.max(n,r.size-n))]);
 const sum=await crypto.subtle.digest('SHA-256',await part.arrayBuffer());
 await fresh(r);
 return Array.from(new Uint8Array(sum)).join('.')
}
export async function equalBytes(a,b,valid=()=>true){
 if(a.size!==b.size||!a.size)return false;
 const fa=await fresh(a),fb=await fresh(b);
 const step=2*MiB;
 for(let i=0;i<a.size;i+=step){
   if(!valid())throw Error('Stopped');
   const [x,y]=await Promise.all([fa,fb].map(f=>f.slice(i,i+step).arrayBuffer()));
   const one=new Uint8Array(x),two=new Uint8Array(y);
   if(one.length!==Math.min(step,a.size-i)||one.length!==two.length)return false;
   for(let j=0;j<one.length;j++)if(one[j]!==two[j])return false;
 }
 await Promise.all([fresh(a),fresh(b)]);
 return valid()
}
function group(arr,key){
 const m=new Map();
 for(const r of arr){const k=key(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}
 return [...m.values()].filter(g=>g.length>1)
}
// Reuse in-memory content classes only while the scan still sees this precise file revision.
export async function compareFiles(rows,t,valid=()=>true){
 const candidates=group(rows.filter(f=>stable(f,t)),r=>r.size);
 let failed=0,remaining=0,worked=0;
 for(const batch of candidates){
   const reps=new Map();
   for(const r of batch){
     if(!valid())return null;
     if(r.identity){if(!reps.has(r.sig))reps.set(r.sig,new Map());reps.get(r.sig).set(r.identity,r)}
   }
   for(const r of batch){
     if(!valid())return null;
     if(r.identity)continue;
     if(worked>=32){remaining++;continue}
     try{
       worked++;
       const s=await sample(r);
       if(!valid())return null;
       if(!reps.has(s))reps.set(s,new Map());
       let id=null;
       for(const [tag,other] of reps.get(s)){
          if(await equalBytes(r,other,valid)){id=tag;break}
       }
       if(!valid())return null;
       r.sig=s;r.identity=id||Symbol();reps.get(s).set(r.identity,r)
     }catch(e){if(!valid())return null;failed++}
   }
 }
 return {failed,remaining}
}
export function matches(rows){
 return group(rows.filter(r=>r.identity),r=>r.identity)
}
export function idleState(c,t,paused=false){
 if(!c.dir)return ['No folder','neutral'];
 if(c.err)return ['Access issue','error'];
 if(paused)return ['Paused','neutral'];
 if(!c.lastScan)return ['Scanning','neutral'];
 if(t-c.lastScan>15000)return ['Scan delayed','idle'];
 if(c.silent)return ['Inactive','idle'];
 if(c.lastGrowth && t-c.lastGrowth<10000)return ['Receiving','good'];
 return ['Watching','cool']
}
