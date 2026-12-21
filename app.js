import {MiB,names,labels,channel,observe,stable,readDir,fromParent,validatePair,compareFiles,matches,idleState} from './engine.js';
import {icon} from './icons.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const fmt=n=>n.toLocaleString('en-US');
const filesize=x=>x>=1024*MiB?(x/(1024*MiB)).toFixed(2)+' GiB':x>=MiB?(x/MiB).toFixed(1)+' MiB':x>1024?(x/1024).toFixed(1)+' KiB':x+' B';
const time=t=>new Date(t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',second:'2-digit',hour12:true});
const rate=v=>v.toFixed(v>=100?1:2);
function age(t,now){
 if(!t)return 'Waiting';
 const n=Math.max(0,Math.floor((now-t)/1000));
 return n<2?'Just now':n<60?n+'s ago':n<3600?Math.floor(n/60)+'m ago':n<86400?Math.floor(n/3600)+'h ago':Math.floor(n/86400)+'d ago'
}
const supported=!!window.showDirectoryPicker && window.isSecureContext && window.top===window;
const $dialog=$('dialog');
let channels=[channel(0),channel(1)],events=[],demo=true,paused=false,view='files',page=0,sound=false,notifications=false,delay=120000,scanId=0,checking=false,failed=0,pending=0,groups=[],files=[],curRows=[],modal='',shown=0,ctx,toastT,timer;
const selected=()=>$('camera').value,query=()=>$('search').value.trim().toLowerCase();
const actual=()=>channels.some(c=>c.dir)&&!demo;
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon,e.dataset.icon==='settings'||e.dataset.icon==='help'?20:17));
function open(title,body,kind=''){
 modal=kind;$('dialogTitle').textContent=title;$('dialogContent').innerHTML=body;
 if(!$dialog.open)$dialog.showModal();
 $dialog.scrollTop=0
}
function msg(text){clearTimeout(toastT);$('toast').textContent=text;$('toast').hidden=false;toastT=setTimeout(()=>$('toast').hidden=true,5400)}
$('close').onclick=()=>$dialog.close();$dialog.onclose=()=>modal='';
function banner(text){$('warning').textContent=text;$('warning').hidden=!text}
function soundLabel(){
 $('sound').innerHTML=icon(sound?'sound':'quiet',19)+`<span class="soundLabel">Sound ${sound?'on':'off'}</span>`;
 $('sound').setAttribute('aria-label',sound?'Mute alerts':'Enable alert sound');
 $('sound').setAttribute('aria-pressed',String(sound))
}
async function arm(){
 try{
   ctx??=new AudioContext();
   if(ctx.state==='suspended')await ctx.resume();
   if(ctx.state!=='running')throw Error();
   return true
 }catch{return false}
}
function ring(){
 if(!sound||!ctx||ctx.state!=='running')return;
 for(const [offset,hz] of [[0,570],[.15,735]]){
 const osc=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+offset;
 osc.frequency.value=hz;osc.connect(g).connect(ctx.destination);
 g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.13,t+.029);g.gain.exponentialRampToValueAtTime(.001,t+.25);osc.start(t);osc.stop(t+.28)
 }
}
function notify(text){
 ring();
 if(notifications&&'Notification' in window&&Notification.permission==='granted'){
  try{new Notification('FFC Photo Desk',{body:text})}catch{notifications=false;msg('Desktop notices unavailable. In-page alerts are still active.')}
 }
}
function alertLog(cam,text,tone='idle',send=true){
 const e={cam,text,tone,t:Date.now()};events.unshift(e);if(events.length>200)events.pop();
 if(send){const line=names[cam]+' · '+text;notify(line);msg(line)}
}
$('sound').onclick=async()=>{sound=!sound&&await arm();soundLabel();if(sound)ring();msg(sound?'Alert sound on. Keep this tab visible.':'Alert sound is off.')};
function demoMode(){
 stopSharing();
 scanId++;clearTimeout(timer);demo=true;paused=false;checking=false;failed=pending=0;
 const now=Date.now();
 channels=[0,1].map(i=>{
 const c=channel(i,{name:labels[i]});const n=i?96:128;
 for(let j=0;j<n;j++){
  const name=`CM${i+3}${String((i?591:842)-j).padStart(5,'0')}.ARW`;
  const arrival=now-1000*((i?5:1)+j*(i?18:16));
  const size=Math.round(MiB*(j===0?(i?39.5:14.2):59.3+Math.sin(j*4+i)*4.6));
  c.files.set(name,{name,path:name,size,mtime:arrival,cam:i,changed:arrival,arrival,baseline:false})
 }
 const values=i?[.5,1.4,1.2,2.2,1.9,.7,1.1,2.7,3.8,2.6,2.7,2.1,1.4,1.5,2.7,2.2,3.4,3.7,2.3,1.3,1.8,1.7,3.1,4.3,3.1,3.7,2.4,2.1,2.7,3.6,3.84]:[.7,1,2.8,3.3,2.3,2.65,1.5,1.8,1.4,3.8,4.9,4.1,4.25,3,3.5,2.4,2.6,1.6,1.1,2.7,3.3,2.3,3.7,4.9,5.6,3.9,3.7,2.8,3.3,4.5,4.28];
 c.series=values.map((y,k)=>({y,t:now-(30-k)*2000}));c.rate=values.at(-1);
 c.lastScan=now;c.lastGrowth=c.lastArrival=now-(i?5000:1000);return c
 });
 const rows=channels.map(c=>[...c.files.values()]);
 for(const [i,j,k] of [[0,2,14],[1,5,19]]){
   const a=rows[i][j],b=rows[i][k];a.identity=b.identity=Symbol();a.size=b.size;
   a.path=a.name=b.name.replace('.ARW','_1.ARW')
 }
 events=[{cam:1,text:'File activity resumed',tone:'good',t:now-123000},{cam:1,text:'No new file activity for 2 minutes',tone:'idle',t:now-157000}];
 shown=now;resetView();refresh()
}
function resetView(){
 view='files';page=0;$('search').value='';$('camera').value='all';updateTabs()
}
function updateTabs(){
 document.querySelectorAll('.tab').forEach(el=>{const on=el.dataset.tab===view;el.classList.toggle('selected',on);el.setAttribute('aria-pressed',String(on))});
 $('search').placeholder=view==='alerts'?'Search alerts':'Search files';$('search').setAttribute('aria-label',$('search').placeholder)
}
function chart(c,now){
 const pts=c.series.map(p=>[Math.max(0,Math.min(300,300-(now-p.t)/200)),p.y]);
 const peak=Math.max(0,...pts.map(p=>p[1])),top=Math.max(1,peak)*1.16;
 if(!pts.length)pts.push([0,0],[300,0]);
 const xy=pts.map(([x,y])=>[x,74-70*y/top]);
 const path=xy.map(([x,y],i)=>{
  if(!i)return 'M'+x+','+y;
  const [a,b]=xy[i-1],mid=(a+x)/2;
  return `C${mid},${b} ${mid},${y} ${x},${y}`
 }).join(' ');
 const [ex,ey]=xy.at(-1);
 return `<div class="plot" role="img" aria-label="Estimated folder growth over the past minute. Peak ${rate(peak)} MiB per second.">
 <svg class="graph" style="color:var(--accent)" viewBox="0 0 300 80" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fill${c.i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".30"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/></linearGradient></defs>
 <path d="M0 12H300M0 43H300M0 74H300" stroke="#37404d" stroke-dasharray="3 5" stroke-width=".9"/>
 <g style="color:var(--accent)"><path d="${path} L${ex},79 L${xy[0][0]},79 Z" fill="url(#fill${c.i})"/><path d="${path}" stroke="currentColor" stroke-width="2.3" fill="none" vector-effect="non-scaling-stroke"/><circle cx="${ex}" cy="${ey}" r="6.5" fill="currentColor" opacity=".17"/><circle cx="${ex}" cy="${ey}" r="3.2" fill="currentColor"/></g></svg>
 <div class="axis"><span>60s ago</span><span>Now</span></div></div>`
}
const stat=(k,v)=>`<div class="stat"><small>${k}</small><b>${v}</b></div>`;
function card(c,now){
 const [name,tone]=idleState(c,now,paused), data=[...c.files.values()],total=data.reduce((s,r)=>s+r.size,0);
 const lag=paused||c.err||!c.lastScan||now-c.lastScan>15000;
 return `<article class="card ${c.i?'blue':''}">
 <div class="cardHead"><div class="row camId"><span class="camIcon">${icon('camera',23)}</span><div><h2>${names[c.i]}</h2><small>Sony α7R V</small></div></div>
 <span class="state ${tone}"><i></i>${name}</span></div>
 ${!c.dir||c.err?`<div class="emptyCard"><p>${c.err?esc(c.err):'Choose the incoming RAW folder for this camera.'}</p><button class="outline" data-open="${c.i}">${icon('folder')} ${c.err?'Reconnect':'Choose folder'}</button></div>`:
 `<div class="speed"><div class="rate"><span>Transfer speed</span><div><strong>${lag?'–':rate(c.rate)}</strong><em>MiB/s</em></div></div>${chart(c,c.lastScan||now)}</div>
 <div class="stats">${stat('RAW files',fmt(data.length))}${stat('Folder size',filesize(total))}${stat('Last arrival',age(c.lastArrival,now))}</div>`}</article>`
}
function refresh(){
 const t=demo?shown:Date.now();
 const usable=channels.filter(c=>c.dir&&!c.err);
 files=usable.flatMap(c=>[...c.files.values()]).sort((a,b)=>b.arrival-a.arrival||a.path.localeCompare(b.path));
 groups=matches(files);
 $('cards').innerHTML=channels.map(c=>card(c,t)).join('');
 const stale=usable.some(c=>c.lastScan&&t-c.lastScan>15000);
 const last=Math.max(...usable.map(c=>c.lastScan),0);
 $('mode').innerHTML=demo?icon('demo',15)+'Demo data':paused?'Paused':actual()?'Folder monitor':'Try demo';
 $('mode').className=demo?'':actual()&&!paused?'live':'off';
 $('mode').title=demo?'About this sample, or exit demo':actual()?'Manage local folders':'View sample data';
 $('connectLabel').textContent=actual()?'Manage folders':'Connect folders';
 $('pause').hidden=!actual();
 $('pause').innerHTML=paused?icon('play',16)+'Resume':icon('pause',16)+'Pause';
 const totalRate=usable.reduce((s,c)=>s+c.rate,0);
 $('combined').innerHTML=`<strong>${paused||stale||!last?'–':rate(totalRate)} MiB/s</strong> combined estimate`;
 $('capacity').innerHTML=`<strong>${fmt(files.length)} RAWs</strong> · ${filesize(files.reduce((s,r)=>s+r.size,0))} total`;
 $('lastScan').textContent=demo?'Sample session':paused?'Scanning paused':last?'Last scan '+time(last):actual()?'Checking folders':'No folders selected';
 const err=[];
 if(!demo&&!supported)err.push('Open the private site directly in desktop Chrome. Folder monitoring needs a permitted folder picker.');
 if(actual()&&document.hidden)err.push('Scanning may slow while this tab is hidden.');
 if(stale&&!paused)err.push('Scan delayed. Speeds are unavailable until the next fresh scan.');
 if(channels.some(c=>c.err))err.push('Folder access interrupted. Use Manage folders to reconnect.');
 if(!paused&&usable.some(c=>c.silent))err.push('No new file activity on '+usable.filter(c=>c.silent).map(c=>names[c.i]).join(' and ')+'. Check FileZilla for connection status.');
 if(failed)err.push('Some files could not be compared. Photo Desk will retry.');
 banner(err.join(' '));
 for(const [id,n] of [['dups',groups.length],['alerts',events.length]]){$(id).textContent=n;$(id).classList.toggle('counted',n>0)}
 renderRows()
}
const camTag=i=>`<span class="camTag ${i?'blue':''}"><i></i>${names[i]}</span>`;
function status(f,t){
 if(!f.size)return ['Empty','idle','file'];
 if(!stable(f,t))return [demo?'Receiving':f.baseline?'Checking':'Recent','cool','pulse'];
 if(groups.some(g=>g.includes(f)))return ['Duplicate','idle','copy'];
 return ['Stable','good','check']
}
function renderRows(){
 const now=demo?shown:Date.now(),q=query(),cam=selected();
 const isAlert=view==='alerts',isDup=view==='duplicates';
 const rows=isAlert?events:isDup?groups.flat():files;
 const filtered=rows.filter(r=>(cam==='all'||+cam===r.cam)&&(!q||(r.text||r.path).toLowerCase().includes(q)));
 const limit=8,total=filtered.length;
 page=Math.min(page,Math.max(0,Math.ceil(total/limit)-1));
 curRows=filtered.slice(page*limit,page*limit+limit);
 const heads=isAlert?['Event','Camera','Time','']:['File name','Camera','Size',isDup?'Match':'Status','Time',''];
 const empty=q||cam!=='all'?['No matching results','Try a different camera or search term.']:isAlert?['No alerts yet','Inactivity alerts start after new file activity on each camera.']:isDup?['No duplicate groups',pending||checking?'Comparing stable RAW files…':'Identical RAWs appear here after their file size and timestamp have stayed unchanged for 10 seconds.']:!actual()?['Connect your folders','Select the FFC-FTP folder or the two camera folders to start monitoring.']:['Waiting for RAW files','Files with an .ARW extension will appear here.'];
 $('tableBody').innerHTML=!total?`<div class="empty">${icon(isAlert?'bell':isDup?'copy':'camera',27)}<h3>${empty[0]}</h3><p>${empty[1]}</p></div>`:
 `<div class="line legend ${isAlert?'alertRow':''}">${heads.map(h=>'<span>'+h+'</span>').join('')}</div>`+
 curRows.map((f,k)=>{
 const arrow=`<span class="chev">${icon('right',16)}</span>`;
 if(isAlert)return `<button data-row="${k}" class="line entry alertRow"><span class="filename"><span class="fileIcon ${f.tone}">${icon('bell',16)}</span><span class="truncate">${esc(f.text)}</span></span>${camTag(f.cam)}<span class="time">${time(f.t)}</span>${arrow}</button>`;
 const [s,tone,ic]=status(f,demo?now:channels[f.cam].lastScan||now);
 return `<button data-row="${k}" class="line entry"><span class="filename"><span class="fileIcon">${icon('file',17)}</span><span class="truncate">${esc(f.name)}</span></span>${camTag(f.cam)}<span class="fsize">${filesize(f.size)}</span><span class="fileState ${tone}">${icon(ic,14)}${isDup?'Group '+(groups.findIndex(g=>g.includes(f))+1):s}</span><span class="time">${time(f.arrival)}</span>${arrow}</button>`
 }).join('');
 $('pager').hidden=!total;
 $('pager').innerHTML=`<span>${page*limit+1}–${page*limit+curRows.length} of ${fmt(total)}${isDup&&pending?' · Checking files…':''}</span><div><button class="pageBtn" data-nav="-1" ${!page?'disabled':''}>Previous</button><button class="pageBtn" data-nav="1" ${(page+1)*limit>=total?'disabled':''}>Next</button></div>`
}

function field(k,v){return `<div class="menuRow"><span>${k}</span><b>${esc(v)}</b></div>`}
function details(r){
 if(view==='alerts'){
  open('Alert details',field('Camera',names[r.cam])+field('Time',time(r.t))+
   `<h3>${esc(r.text)}</h3><p>${demo?'This is a sample alert. ':''}A quiet folder can mean a break in shooting. Check active sessions in FileZilla and the FTP icon on the camera to confirm its connection.</p>`);
  return
 }
 const match=groups.find(g=>g.includes(r))||[];
 const t=demo?shown:channels[r.cam].lastScan||Date.now();
 open(r.name,`<small>${demo?'Demo data · ':''}Details at ${time(t)}</small>`+field('Camera',names[r.cam])+
 field('File size',fmt(r.size)+' bytes')+field(r.baseline?'Modified':'First seen',new Date(r.arrival).toLocaleString())+
 field('Status',status(r,t)[0])+`<h3>Folder location</h3><div class="dest ${r.cam?'blue':''}">${esc(channels[r.cam].dir.name+'/'+r.path)}</div>`+
 (match.length?`<h3>${match.length} matching files</h3><p>${demo?'Sample match.':'These files matched byte for byte at the last check.'} Check both copies in Finder. Photo Desk keeps every file.</p>`+
 match.map(f=>`<div class="dest ${f.cam?'blue':''}">${names[f.cam]} · ${esc(f.path)}</div>`).join(''):'')+
 `<h3>Transfer check</h3><p>Stable means the size and modification time stayed the same for 10 seconds. Confirm completion in FileZilla before using or clearing a card.</p>`)
}
function help(){
 open('How monitoring works',`<h3>Connect the editing Mac</h3>
 <p>Use desktop Chrome on the Mac running FileZilla. Get FFC approval before giving this site folder access. Choose <b>Connect folders</b>, then select <b>Pictures / FFC-FTP</b> if it contains CAM-3 and CAM-4. You can also select them individually.</p>
 <h3>Watch for new RAWs</h3><p>Leave this tab visible. Photo Desk checks .ARW files in the selected folders and their subfolders about every 3 seconds. Hidden folders and other formats are skipped. The first scan uses existing modification times. New files use their first observed time.</p>
 <h3>Understand the numbers</h3><p>Speed estimates positive file growth over roughly 10 seconds. Moving a file, preallocation or delayed scans can affect the reading. Folder size includes existing RAWs. It does not measure free space on the drive.</p>
 <h3>Inactivity alerts</h3><p>Each camera arms after its first new activity. A pause in shooting can trigger an alert. Verify FTP sessions in FileZilla. Chrome can delay scans in hidden tabs or during sleep.</p>
 <h3>Duplicate checks</h3><p>After 10 seconds without a change, same-size RAWs are screened by a small sample and matches are compared byte for byte. Interrupted uploads may look stable. Confirm completion separately.</p>
 <h3>Privacy and access</h3><p>The local monitor reads files without modifying them. Sharing is off by default. A signed-in host can share small previews of new photos and camera activity with approved viewers. RAW files, filenames and FTP credentials are never uploaded. Remove folders in Manage folders to stop reading them. Reloading starts a new demo. Manage saved permissions through Chrome’s site settings.</p>
 <div class="btns"><button class="primary" id="helpDone">Got it</button></div>`);
 $('helpDone').onclick=()=>$dialog.close()
}
function settings(){
 open('Alerts & settings',`<p>Photo Desk checks the local camera folders while this tab is running. Keep it visible during service. A quiet folder alone does not confirm a disconnect.</p>
 <div class="field"><div><b>Inactivity alert</b><small>After the first arrival or file growth</small></div><label class="select"><select aria-label="Inactivity threshold" id="delay">${[[30000,'30 seconds'],[60000,'1 minute'],[120000,'2 minutes'],[300000,'5 minutes'],[600000,'10 minutes'],[0,'Off']].map(([v,n])=>`<option value="${v}" ${v===delay?'selected':''}>${n}</option>`).join('')}</select>${'<span>'+icon('down',16)+'</span>'}</label></div>
 <label class="field"><div><b>Alert sound</b><small>Play a short chime for an alert.</small></div><input type="checkbox" id="snd" ${sound?'checked':''}></label>
 <label class="field"><div><b>Desktop notifications</b><small id="notifText">${'Notification' in window?'Requires Chrome notification permission.':'Unavailable in this browser.'}</small></div><input type="checkbox" id="ntf" ${notifications?'checked':''} ${'Notification' in window?'':'disabled'}></label>
 <div class="field"><div><b>Folder access</b><small>Read only · This tab only</small></div>${icon('lock')}</div>
 <div class="field"><div><b>Duplicate check</b><small>Automatic · Files never deleted</small></div>${icon('check')}</div>
 <small id="testResult" style="margin-top:14px">Settings apply to this tab until reload.</small>
 <div class="btns"><button class="outline" id="test">Test alert</button><button class="primary" id="save">Save settings</button></div>`);
 $('snd').onchange=e=>{if(e.target.checked)arm()};
 $('ntf').onchange=async e=>{
  const el=e.target;if(!el.checked)return;
  try{
    const choice=await Notification.requestPermission();el.checked=choice==='granted'
  }catch{el.checked=false}
  if($('notifText'))$('notifText').textContent=el.checked?'Desktop notifications allowed.':'Permission unavailable. In-page alerts still work.'
 };
 $('test').onclick=async()=>{
   const tmp1=sound,tmp2=notifications;
   const want=$('snd').checked,nt=$('ntf').checked;
   const ok=want&&await arm();
   sound=ok;notifications=nt;notify('Test alert. Your cameras were not affected.');sound=tmp1;notifications=tmp2;
   if($('testResult')){
     const choice=$('delay').selectedOptions[0].textContent;
     $('testResult').textContent=(choice==='Off'?'Test alert · Inactivity timer is off.':'Test alert · No camera activity for '+choice+' (sample).')+(want&&!ok?' Sound unavailable.':'')
   }
 };
 $('save').onclick=async()=>{
   const want=$('snd').checked;
   notifications=$('ntf').checked;
   delay=Number($('delay').value);sound=want&&await arm();
   channels.forEach(c=>{if(!delay||Date.now()-c.lastGrowth<delay)c.silent=false});
   soundLabel();$dialog.close();msg(want&&!sound?'Saved. Sound unavailable.':'Settings saved for this tab.');refresh()
 }
}
function sampleDialog(){
 open('Demo data',`<p>This is a fixed sample of two Sony cameras. You can try search, filtering, duplicate groups and alert details without opening any files.</p>
 <p>When you connect a folder, the demo is cleared. Only the files you authorize will appear.</p><div class="btns"><button class="outline" id="exitDemo">Exit demo</button><button class="primary" id="demoConnect">Connect folders</button></div>`);
 $('demoConnect').onclick=()=>setup();
 $('exitDemo').onclick=()=>{activate([null,null]);$dialog.close()}
}
function setup(){
 const selectedPair=demo?[null,null]:channels.map(c=>c.dir);
 const intro=`<p>Choose the camera folders on the editing Mac. Chrome requests read access. Use only folders approved by FFC.</p>`;
 if(!supported){
 open('Connect folders',intro+`<div class="notice">Open the private site directly in a desktop Chrome tab. This browser or embedded view does not offer the folder picker. If your organization restricts it, ask IT about approved access.</div><div class="btns"><button class="outline" id="copyLink">Copy site link</button></div>`);
 $('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+location.pathname);$('copyLink').textContent='Copied'}catch{$('copyLink').textContent='Use your address bar'}};return
 }
 open(actual()?'Manage folders':'Connect folders',intro+`<button class="primary full" id="parent">${icon('folder')}Choose FFC-FTP folder</button>
 <small>The parent folder should contain CAM-3 and CAM-4. You can choose each folder individually below.</small>
 <div id="pairs"></div>
 <div class="notice" id="pickError" hidden role="alert"></div>
 <small style="margin-top:16px">No uploads. No files modified. Changing folders clears the current activity history.</small>
 <div class="btns"><button class="ghost" id="cancel">Cancel</button><button class="primary" id="start">Start monitoring</button></div>`,'setup');
 function pairs(){
   $('pairs').innerHTML=selectedPair.map((d,i)=>`<div class="field"><div><b>${names[i]}</b><small>${esc(d?.name||'No folder chosen')}</small></div><button data-pick="${i}" aria-label="Choose ${names[i]} folder" class="outline">${d?'Change':'Choose'}</button>${d?`<button class="ghost" data-drop="${i}" aria-label="Remove ${names[i]} folder">${icon('x',17)}</button>`:''}</div>`).join('');
   $('start').textContent=actual()?(selectedPair.some(Boolean)?'Apply & monitor':'Stop monitoring'):'Start monitoring';
   $('start').disabled=!actual()&&!selectedPair.some(Boolean)
 }
 function warn(s){if(!$('pickError'))return;$('pickError').hidden=!s;$('pickError').textContent=s}
 async function pick(i){
   warn('');
   try{
    const d=await window.showDirectoryPicker({id:i<0?'ffc-ftp':'ffc-cam-'+(i+3),mode:'read',startIn:'pictures'});
    if(modal!=='setup')return;
    if(i<0){
      const p=await fromParent(d);selectedPair[0]=p[0];selectedPair[1]=p[1]
    }else selectedPair[i]=d;
    pairs()
   }catch(e){
     if(e.name==='AbortError')return;
     warn(e.name==='Error'?e.message:'Folder access unavailable. Use an approved local folder or check with FFC IT.')
   }
 }
 $('pairs').onclick=e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.hasAttribute('data-pick'))pick(+b.dataset.pick);
   if(b.hasAttribute('data-drop')){selectedPair[+b.dataset.drop]=null;warn('');pairs()}
 };
 $('parent').onclick=()=>pick(-1);
 $('start').onclick=async()=>{
  const chosen=selectedPair.slice();
  try{
    await validatePair(...chosen);
    for(const d of chosen)if(d&&await d.queryPermission({mode:'read'})!=='granted')throw Error('Please reselect the folder to confirm read access.');
    if(modal!=='setup')return;
    activate(chosen);$dialog.close()
  }catch(e){warn(e.name==='Error'?e.message:'Access could not be verified. Reselect the folders.')}
 };
 $('cancel').onclick=()=>$dialog.close();pairs()
}
function activate(dirs){
 stopSharing();
 scanId++;clearTimeout(timer);demo=false;paused=false;events=[];failed=pending=0;checking=false;
 channels=dirs.map((d,i)=>channel(i,d));resetView();refresh();
 if(actual())poll(scanId)
}
function compare(id){
 if(checking||paused||demo||id!==scanId)return;
 checking=true;
 const rows=files.slice();
 const valid=()=>scanId===id&&!paused;
 compareFiles(rows,Date.now(),valid).then(out=>{
    if(!out||!valid())return;
    const dirty=pending!==out.remaining||failed!==out.failed||groups.length!==matches(files).length||rows.some(f=>f.identity&&!f.hasShown);
    rows.forEach(f=>{if(f.identity)f.hasShown=true});
    pending=out.remaining;failed=out.failed;checking=false;
    if(dirty||view==='duplicates')refresh();
    if(pending)setTimeout(()=>compare(id),150)
 }).catch(()=>{if(valid()){failed=1;checking=false;refresh()}})
}
async function poll(id,reset=false){
 const valid=()=>scanId===id&&!paused&&!demo;
 if(!valid())return;
 const start=Date.now();
 await Promise.all(channels.map(async c=>{
  if(!c.dir)return;
  try{
   const incoming=await readDir(c.dir,valid);if(!valid())return;
   const recovered=!!c.err;
   const outcome=observe(c,incoming,Date.now(),delay,reset);
   if(recovered)alertLog(c.i,'Folder access restored','good');
   if(outcome.quiet)alertLog(c.i,'No new file activity for '+(delay<60000?'30 seconds':delay===60000?'1 minute':delay/60000+' minutes'));
   if(outcome.back)alertLog(c.i,'File activity resumed','good',false)
  }catch(e){
   if(!valid())return;
   if(!c.err)alertLog(c.i,'Unable to read camera folder','error');
   c.err='Check folder permissions or reconnect the drive.';c.rate=0;c.silent=false
  }
 }));
 if(!valid())return;
 refresh();compare(id);
 timer=setTimeout(()=>poll(id),Math.max(1200,3000-(Date.now()-start)))
}
$('pause').onclick=()=>{
 if(!actual())return;
 stopSharing();paused=!paused;scanId++;checking=false;clearTimeout(timer);
 if(!paused)poll(scanId,true);refresh()
};
$('mode').onclick=()=>demo?sampleDialog():actual()?setup():demoMode();
$('connect').onclick=setup;$('prefs').onclick=settings;$('help').onclick=help;$('info').onclick=help;
$('cards').onclick=e=>{if(e.target.closest('[data-open]'))setup()};
$('tableBody').onclick=e=>{const row=e.target.closest('button[data-row]');if(row)details(curRows[Number(row.dataset.row)])};
$('pager').onclick=e=>{if(!e.target.dataset.nav)return;page+=Number(e.target.dataset.nav);renderRows()};
document.querySelectorAll('.tab').forEach(el=>el.onclick=()=>{view=el.dataset.tab;page=0;$('search').value='';updateTabs();renderRows()});
$('search').oninput=$('camera').onchange=()=>{page=0;renderRows()};
document.addEventListener('visibilitychange',()=>{if(actual())refresh()});
function tick(){
 const t=Date.now();$('clock').textContent=time(t);
 if(actual()&&!paused&&channels.some(c=>c.dir&&c.lastScan&&t-c.lastScan>15000)&&!$('warning').textContent.includes('delayed'))refresh()
}
import {install} from './team.js?v=roles2';
const stopSharing=install(()=>({active:actual()&&!paused,id:scanId,channels,files,events,groups}));
soundLabel();tick();setInterval(tick,1000);demoMode();

