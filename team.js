import {config} from './config.js';
import {thumbnail} from './preview.js';
import {stable} from './engine.js';
const el=id=>document.getElementById(id);
const note=text=>el('teamNote').textContent=text;
let api,access,backend,auth,hub,me,stopRole,stopLive,stopNetwork,stamp=0,last=[null,null],session=0,sharing=false,connected=false;
const banner=el('teamButton');
const pop=el('teamWindow');
const output=el('remote');
const hidePhotos=()=>{output.replaceChildren();stamp=0};
async function init(){
 if(api)return;
 if(!config)throw Error('Setup pending');
 const base='https://www.gstatic.com/firebasejs/11.10.0/';
 const [app,a,b]=await Promise.all(['app','auth','database'].map(x=>import(base+'firebase-'+x+'.js')));
 const instance=app.initializeApp(config);
 auth=a.initializeAuth(instance,{persistence:a.inMemoryPersistence});
 b.forceWebSockets();backend=b.getDatabase(instance);hub=b.ref(backend,'live');access=a;api=b;
}
function updateScreen(){
 el('credentials').hidden=!!me;
 el('logout').hidden=!me;
 el('watchLive').hidden=me!=='host'||sharing;
 el('startLive').hidden=me!=='host'||sharing;
 el('endLive').hidden=!sharing;
 el('local').hidden=me==='viewer';
 document.querySelector('.tools').hidden=me==='viewer';
 el('viewing').hidden=me!=='viewer';
 banner.textContent=sharing?'Sharing • Live':me==='viewer'?'Sign out':me?'Host controls':'Team login';
}
function stop(){
 const was=sharing;sharing=false;session++;last=[null,null];stopNetwork?.();stopNetwork=null;
 if(was){api.remove(hub).catch(()=>note('Could not confirm removal. Check Firebase.'))}
 updateScreen();
}
async function logout(reason='Signed out'){
 stop();stopRole?.();stopLive?.();stopRole=stopLive=null;me=null;hidePhotos();updateScreen();
 credentials.reset();chooseRole();if(auth)await access.signOut(auth);
 note(reason);
}
function draw(value){
 hidePhotos();
 stamp=value?.status?.at||0;
 if(!stamp||Date.now()-stamp>25000){el('remoteState').textContent='Editing Mac offline or waiting for a scan';return}
 const state=value.status;
 el('remoteState').textContent='Updated '+new Date(stamp).toLocaleTimeString()+' • '+Number(state.duplicates||0)+' duplicate groups';
 for(const key of ['cam3','cam4']){
  const cam=state.cams[key],card=document.createElement('article');
  const label=document.createElement('h2'),detail=document.createElement('p'),status=document.createElement('p');
  label.textContent='CAM '+key.slice(-1);
  detail.textContent=Number(cam.count)+' RAWs · '+Number(cam.rate).toFixed(2)+' MiB/s';
  status.textContent=cam.status+(cam.arrival?' · Last arrival '+new Date(cam.arrival).toLocaleTimeString():'');
  card.append(label,detail,status);
  const photo=value.photos?.[key];
  if(photo?.jpg?.startsWith('data:image/jpeg;base64,')){
   const image=new Image();image.alt=label.textContent+' latest shared preview';image.src=photo.jpg;
   const caption=document.createElement('small');caption.textContent='Preview from '+new Date(photo.at).toLocaleTimeString();
   card.append(image,caption)
  }else{const blank=document.createElement('p');blank.textContent='Waiting for a new preview';card.append(blank)}
  output.append(card);
 }
 if(state.notice){const p=document.createElement('p');p.textContent=state.notice;output.append(p)}
}
setInterval(()=>{if(!el('viewing').hidden&&stamp&&Date.now()-stamp>25000)draw(null)},2000);
function failed(){logout('Access unavailable. Check your approval or network.').catch(()=>{})}
const accounts=Object.freeze({viewer:'view-ffcdesk-3c75@example.com',host:'desk-ffcdesk-871b@example.com'});
const credentials=el('credentials');
const picker=credentials.querySelector('fieldset');
function chooseRole(){
 const host=credentials.elements.access.value==='host';
 el('pass').value='';
 el('passLabel').textContent=host?'Host password':'Viewer password';
 el('roleHelp').textContent=host?'Connect camera folders and control sharing on the editing Mac.':'Watch live previews and camera activity.';
 if(api)note('');
}
picker.onchange=chooseRole;
pop.addEventListener('close',()=>{el('pass').value=''});
el('credentials').onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,btn=form.querySelector('button[type=submit]');
 const target=form.elements.access.value;
 if(!Object.hasOwn(accounts,target)||btn.disabled)return;
 picker.disabled=true;
 btn.disabled=true;note('Checking access…');
 try{
  await init();const user=(await access.signInWithEmailAndPassword(auth,accounts[target],form.elements.password.value)).user;
  el('pass').value='';
  stopRole=api.onValue(api.ref(backend,'members/'+user.uid),s=>{
    const permission=s.val();
    if(permission!==target||me&&me!==permission){failed();return}
    if(me)return;
    me=permission;updateScreen();
    if(me==='viewer'){
     pop.close();draw(null);stopLive=api.onValue(hub,s=>draw(s.val()),failed)
    }else note('Host signed in. Connect folders before starting a live session.')
  },failed)
 }catch{note(config?'Sign-in failed. Check the role, password and connection.':'Team setup pending.')}finally{el('pass').value='';picker.disabled=false;btn.disabled=false}
};
el('watchLive').onclick=()=>{
 if(me!=='host'||sharing)return;
 pop.close();el('local').hidden=true;el('viewing').hidden=false;
 document.querySelector('.tools').hidden=true;banner.textContent='Sign out';
 draw(null);stopLive=api.onValue(hub,s=>draw(s.val()),failed);
};
banner.onclick=async()=>{
 if(!el('viewing').hidden){logout();return}
 pop.showModal();
 if(!api){
  const button=el('credentials').querySelector('button');
  button.disabled=true;note('Connecting to team sign-in…');
  try{await init();button.disabled=false;note('')}
  catch{note('Cannot connect to team sign-in. Check your network and reopen Team login.')}
 }
};
el('logout').onclick=()=>logout();
el('closeLive').onclick=()=>pop.close();
el('endLive').onclick=()=>{stop();note('Sharing stopped.')};
export function install(read){
 el('startLive').querySelector('button').onclick=async()=>{
  const state=read();
  if(!state.active||!state.channels.some(c=>c.dir&&c.lastScan&&!c.err)){note('Connect a live folder and wait for the first scan.');return}
  let established=false;
  if(me!=='host'||sharing||state.id!==read().id)return;
  const since=Date.now(),id=state.id,epoch=++session;
  sharing=true;updateScreen();note('Connecting…');
  const valid=()=>sharing&&session===epoch&&read().id===id&&read().active;
  stopNetwork=api.onValue(api.ref(backend,'.info/connected'),async s=>{
    connected=s.val()===true;
    if(!connected){if(established){stop();note('Connection lost. Start sharing again when online.')}return}
    established=true;
    try{
      await api.onDisconnect(hub).remove();
      if(!valid())return;
      await api.remove(hub);
      if(!valid())return;
      note('Sharing activity and new previews. Keep this tab open.');
      const send=async()=>{
        if(epoch!==session||!connected)return;
        if(!valid()){stop();return}
        const data=read(),cams={},patch={};
        for(const c of data.channels){
          const key='cam'+(3+c.i),now=Date.now();
          const healthy=c.dir&&!c.err&&now-c.lastScan<15000;
          cams[key]={count:c.files.size,rate:healthy?c.rate:0,arrival:c.lastArrival,status:!c.dir?'No folder':!healthy?'Scan unavailable':c.silent?'No recent activity':c.rate>0?'Receiving':'Waiting'};
          if(!healthy){patch['photos/'+key]=null;last[c.i]=null;continue}
          const entry=data.files.find(f=>f.cam===c.i&&!f.baseline&&f.arrival>=since&&stable(f,now));
          if(!entry||last[c.i]===entry)continue;
          const jpg=await thumbnail(entry).catch(()=>null);
          if(!valid()||epoch!==session||!connected)return;
          patch['photos/'+key]=jpg?{jpg,at:entry.arrival}:null;last[c.i]=entry;
        }
        const event=data.events[0];
        patch.status={at:api.serverTimestamp(),cams,duplicates:data.groups.length,notice:event&&event.t>=since?'CAM '+(3+event.cam)+' · '+event.text:''};
        if(!valid()||!connected)return;
        await api.update(hub,patch);
        if(valid()&&connected)setTimeout(()=>send().catch(failed),4000)
      };
      await send()
    }catch{if(valid())failed()}
  },failed)
 };
 return ()=>{if(sharing)stop()}
}
