/* Register the local official-league image cache. */
if('serviceWorker' in navigator){
 window.addEventListener('load',()=>navigator.serviceWorker.register('/league-badges-sw.js',{updateViaCache:'none'}).then(reg=>reg.update()).catch(()=>{}),{once:true});
}

/* COD theme preference: dark by default; persist the selected theme only when the existing Remember Settings option is enabled. */
(function(){
 const KEY='cod:theme:v1';
 const remember=document.getElementById('rememberClanSettings');
 let theme='dark';
 try{
  const saved=localStorage.getItem(KEY);
  if(remember?.checked && (saved==='light'||saved==='dark'))theme=saved;
  else localStorage.removeItem(KEY);
 }catch{}
 document.documentElement.dataset.theme=theme;
 document.documentElement.style.colorScheme=theme==='light'?'light':'dark';
})();

/* Theme switch */
(function(){
 const KEY='cod:theme:v1';
 const button=document.getElementById('themeToggle');
 const remember=document.getElementById('rememberClanSettings');
 const apply=(theme)=>{
  const light=theme==='light';
  document.documentElement.dataset.theme=light?'light':'dark';
  document.documentElement.style.colorScheme=light?'light':'dark';
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta)meta.content=light?'#f3f8fc':'#080c14';
  if(button){
   button.textContent=light?'☾':'☀';
   button.setAttribute('aria-label',light?'Switch to dark mode':'Switch to normal mode');
   button.title=light?'Switch to dark mode':'Switch to normal mode';
  }
 };
 let current=document.documentElement.dataset.theme==='light'?'light':'dark';
 apply(current);
 button?.addEventListener('click',()=>{
  current=current==='light'?'dark':'light';
  apply(current);
  try{
   if(remember?.checked)localStorage.setItem(KEY,current);
   else localStorage.removeItem(KEY);
  }catch{}
 });
 remember?.addEventListener('change',()=>{
  try{
   if(remember.checked)localStorage.setItem(KEY,current);
   else localStorage.removeItem(KEY);
  }catch{}
 });
})();

const pages=['clans','clan-details','players','levels','player-details','profile-collection','seasons','tools'];
let playerRankingsLoaded=false,playerInitialLoadBusy=false,seasonHistoryLoaded=false,seasonInitialLoadBusy=false;const titles={clans:['Clan Leaderboard','Explore verified clans and compare donation performance worldwide.'],players:['Top Donation Players','Find top donors across approved and tracked clans.'],levels:['Highest Level Players','Browse verified player levels across approved clans.'],'player-details':['Player Details','Search any Clash of Clans player by tag to view the official profile.'],'profile-collection':['Player Collection','Official player collection data.'],seasons:['Season History','Explore historical clan rankings collected after approval.'],tools:['XP Calculator','Calculate the XP needed for your next level or a level range.'],'clan-details':['Clan Details','Verified clan profile and player donation breakdown.']};function showPage(name,options={}){if(!pages.includes(name))return;if(!options.fromHistory){const routeTag=options.tag||'';const routeSection=options.section||'';const params=new URLSearchParams();if(routeTag)params.set('tag',routeTag);if(routeSection)params.set('section',routeSection);const query=params.toString();const hash='#'+name+(query?'?'+query:'');history.pushState({codPage:name,tag:routeTag,section:routeSection},'',hash);}const detail=name==='clan-details';document.body.classList.toggle('page-clans-active',name==='clans');const compactSeasonClock=document.getElementById('seasonClock');if(compactSeasonClock){const showSeasonClock=name==='clans';if(showSeasonClock)compactSeasonClock.removeAttribute('hidden');else compactSeasonClock.setAttribute('hidden','');compactSeasonClock.style.display=showSeasonClock?'flex':'none';}document.body.classList.toggle('api-state-hidden',name!=='clans');const apiStateEl=document.querySelector('.api-state');if(apiStateEl){apiStateEl.hidden=name!=='clans';apiStateEl.style.display=name==='clans'?'flex':'none';}document.body.classList.toggle('clan-details-open',detail);document.body.classList.toggle('detail-page-open',detail||name==='player-details');pages.forEach(p=>document.getElementById('page-'+p).classList.toggle('active',p===name));document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.page===(detail?'clans':name)));const titleName=detail?'clan-details':name;document.getElementById('pageTitle').innerHTML=titles[titleName][0].replace('Leaderboard','<em>Leaderboard</em>').replace('Players','<em>Players</em>').replace('History','<em>History</em>').replace('Calculator','<em>Calculator</em>');const pageDescription=document.getElementById('pageDesc');if(pageDescription)pageDescription.textContent=titles[titleName][1];window.scrollTo({top:0,behavior:'instant'});document.getElementById('mainNav').classList.remove('open');document.getElementById('quickPop').classList.remove('open');if(name==='players'||name==='levels'){if(playerRankingsLoaded)renderPlayerRankings();if(!playerInitialLoadBusy){playerInitialLoadBusy=true;loadPlayerRankings().finally(()=>{playerInitialLoadBusy=false;});}}if(name==='seasons'&&!seasonHistoryLoaded&&!seasonInitialLoadBusy){seasonInitialLoadBusy=true;loadSeasonHistory().finally(()=>{seasonInitialLoadBusy=false;});}}
let playerReturnPage='clans';const initialHash=location.hash.slice(1);const initialPagePart=initialHash.split('?')[0];const initialPage=pages.includes(initialPagePart)?initialPagePart:'clans';const initialParams=new URLSearchParams(initialHash.split('?')[1]||'');const initialRouteTag=initialParams.get('tag')||'';const initialRouteSection=initialParams.get('section')||'';history.replaceState({codPage:initialPage,tag:initialRouteTag,section:initialRouteSection},'','#'+initialPage+(initialParams.toString()?'?'+initialParams.toString():''));window.addEventListener('popstate',event=>{const hash=location.hash.slice(1),part=hash.split('?')[0],params=new URLSearchParams(hash.split('?')[1]||''),next=event.state?.codPage||(pages.includes(part)?part:'clans'),tag=event.state?.tag||params.get('tag')||'',section=event.state?.section||params.get('section')||'';showPage(next,{fromHistory:true});restoreRouteDetails(next,tag,section);});
// Run route initialization only after the whole app script has initialized its state.
setTimeout(()=>{if(initialPage!=='clans')showPage(initialPage,{fromHistory:true});else{document.body.classList.add('page-clans-active');const compactSeasonClock=document.getElementById('seasonClock');if(compactSeasonClock){compactSeasonClock.removeAttribute('hidden');compactSeasonClock.style.display='flex';}}if(initialPage==='profile-collection')restoreRouteDetails(initialPage,initialRouteTag,initialRouteSection);},0);document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>{const current=document.querySelector('.page.active');if(b.dataset.page==='player-details'&&current&&current.id!=='page-player-details')playerReturnPage=current.id.replace('page-','');showPage(b.dataset.page);}));document.getElementById('navToggle').addEventListener('click',()=>{const menu=document.getElementById('quickPop');const opened=menu.classList.toggle('open');document.getElementById('navToggle').setAttribute('aria-expanded',String(opened));});
const closeSiteMenus=()=>{document.getElementById('quickPop').classList.remove('open');document.getElementById('navToggle').setAttribute('aria-expanded','false');};
document.getElementById('mainNav').addEventListener('click',e=>{if(e.target.closest('button'))closeSiteMenus();});
document.getElementById('quickPop').addEventListener('click',e=>{if(e.target.closest('button')||e.target.closest('a'))closeSiteMenus();});
const aboutOverlay=document.getElementById('codAboutOverlay');
const closeAbout=()=>{if(!aboutOverlay)return;aboutOverlay.hidden=true;aboutOverlay.setAttribute('aria-hidden','true');};
document.getElementById('aboutUsOpen')?.addEventListener('click',()=>{document.getElementById('quickPop').classList.remove('open');document.getElementById('mainNav').classList.remove('open');aboutOverlay.hidden=false;aboutOverlay.setAttribute('aria-hidden','false');document.getElementById('codAboutClose')?.focus();});
document.getElementById('codAboutClose')?.addEventListener('click',closeAbout);
aboutOverlay?.addEventListener('click',e=>{if(e.target===aboutOverlay)closeAbout();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAbout();});
document.addEventListener('click',e=>{if(!e.target.closest('.site-header')){document.getElementById('quickPop').classList.remove('open');document.getElementById('navToggle').setAttribute('aria-expanded','false')}});
const apiState=document.querySelector('.api-state span'),clanRows=document.getElementById('clanRows'),clanStatus=document.getElementById('clanStatus');const CLAN_DATA_CACHE_KEY='cod:last-successful-clans:v1';let clans=[];let bannedClans=[];let clansAreStale=false;try{const saved=JSON.parse(localStorage.getItem(CLAN_DATA_CACHE_KEY)||'null');if(saved&&Array.isArray(saved.clans)&&saved.clans.length){clans=saved.clans;bannedClans=Array.isArray(saved.banned)?saved.banned:[];clansAreStale=true;}}catch{};let showingBanned=false;let activeClanType='';let activeCountry='';function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}const clanBadgeRetryTimers=new WeakMap();const clanBadgeRetryCounts=new WeakMap();function configureClanBadge(img,url,tag){if(!img)return;const direct=String(url||'').trim();img.dataset.codDirect=/^https:\/\/api-assets\.clashofclans\.com\/badges\/(70|200|512)\/[A-Za-z0-9_-]+\.png$/.test(direct)?direct:'';const cleanTag=String(tag||'').trim();img.dataset.codProxy=cleanTag?'/api/clan-badge?tag='+encodeURIComponent(cleanTag):'';const first=img.dataset.codDirect||img.dataset.codProxy||'/clan-badge-fallback.svg';img.dataset.codStage=first==='/clan-badge-fallback.svg'?'2':(img.dataset.codDirect?'0':'1');img.dataset.codBadge='1';img.dataset.codRetrying='';const timer=clanBadgeRetryTimers.get(img);if(timer)clearTimeout(timer);clanBadgeRetryTimers.delete(img);clanBadgeRetryCounts.set(img,0);img.src=first;}function clanBadgeImg(url,tag,cls='clan-badge',label='Clan badge'){const direct=String(url||'').trim();const safeDirect=/^https:\/\/api-assets\.clashofclans\.com\/badges\/(70|200|512)\/[A-Za-z0-9_-]+\.png$/.test(direct)?direct:'';const cleanTag=String(tag||'').trim();const proxy=cleanTag?'/api/clan-badge?tag='+encodeURIComponent(cleanTag):'';const src=safeDirect||proxy||'/clan-badge-fallback.svg';return '<img class="'+esc(cls)+'" data-cod-badge="1" data-cod-direct="'+esc(safeDirect)+'" data-cod-proxy="'+esc(proxy)+'" data-cod-stage="'+(safeDirect?'0':(proxy?'1':'2'))+'" src="'+esc(src)+'" alt="'+esc(label)+'" loading="lazy" decoding="async">';}function retryClanBadge(img){if(!img||!img.isConnected)return;const count=(clanBadgeRetryCounts.get(img)||0)+1;clanBadgeRetryCounts.set(img,count);const delay=Math.min(30000,4000*Math.pow(2,Math.min(count-1,3)));const timer=setTimeout(()=>{if(!img.isConnected)return;const next=img.dataset.codDirect||img.dataset.codProxy||'/clan-badge-fallback.svg';img.dataset.codStage=img.dataset.codDirect?'0':(img.dataset.codProxy?'1':'2');img.dataset.codRetrying='1';img.src=next;},delay);clanBadgeRetryTimers.set(img,timer);}document.addEventListener('error',function(e){const img=e.target;if(!(img instanceof HTMLImageElement)||img.dataset.codBadge!=='1')return;const stage=Number(img.dataset.codStage||0);if(stage===0&&img.dataset.codProxy){img.dataset.codStage='1';img.src=img.dataset.codProxy;return;}if(stage<2){img.dataset.codStage='2';img.src='/clan-badge-fallback.svg';return;}return;},true);document.addEventListener('load',function(e){const img=e.target;if(!(img instanceof HTMLImageElement)||img.dataset.codBadge!=='1')return;const timer=clanBadgeRetryTimers.get(img);if(timer){clearTimeout(timer);clanBadgeRetryTimers.delete(img);}if(img.dataset.codStage==='2'){clanBadgeRetryCounts.set(img,0);img.dataset.codRetrying='';}else{clanBadgeRetryCounts.set(img,0);img.dataset.codRetrying='';}},true);function num(v){return v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString() }function timeLabel(v){if(!v)return 'not available';const d=new Date(v);return Number.isNaN(d.getTime())?'not available':d.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:true})+' IST'}let latestClanSnapshotAt=null;let lastClanCheckAt=null;function relativeTimeLabel(v){if(!v)return 'time unavailable';const ms=Date.now()-new Date(v).getTime();if(!Number.isFinite(ms)||ms<0)return 'just now';const seconds=Math.floor(ms/1000);if(seconds<60)return seconds+' second'+(seconds===1?'':'s');const minutes=Math.floor(seconds/60);if(minutes<60)return minutes+' minute'+(minutes===1?'':'s');const hours=Math.floor(minutes/60);if(hours<24)return hours+' hour'+(hours===1?'':'s');const days=Math.floor(hours/24);return days+' day'+(days===1?'':'s')}function renderApiUpdateAge(){const age=document.getElementById('clanDataAge');const label=lastClanCheckAt?'Data updated · '+relativeTimeLabel(lastClanCheckAt)+' ago':'Data updated · waiting';if(apiState)apiState.textContent=label;if(age)age.textContent=label;}setInterval(renderApiUpdateAge,1000);function renderClans(){
 showingBanned=false;
 document.getElementById('bannedFilterBtn').classList.remove('active');
 let q=(document.getElementById('clanSearch').value+' '+document.getElementById('tagFilter').value).trim().toLowerCase();
 let list=clans.filter(c=>(String(c.name||'')+' '+String(c.tag||'')).toLowerCase().includes(q));
 if(activeCountry)list=list.filter(c=>String(c.country||c.countryName||c.location||'').toLowerCase()===activeCountry.toLowerCase());
 if(activeClanType)list=list.filter(c=>String(c.category||'ac').toLowerCase()===activeClanType);
 const sort=document.getElementById('clanSort').value;
 const daily=sort==='daily_donated'||sort==='daily_received';
 const primaryField=sort;
 list.sort((a,b)=>{
  const av=a[primaryField],bv=b[primaryField];
  const am=av===null||av===undefined,bm=bv===null||bv===undefined;
  if(am!==bm)return am?1:-1;
  return (Number(bv)||0)-(Number(av)||0);
 });
 const donatedHeading=document.getElementById('clanMetricDonated');
 const receivedHeading=document.getElementById('clanMetricReceived');
 if(donatedHeading)donatedHeading.textContent=daily?'DAILY DONATED':'TOTAL DONATED';
 if(receivedHeading)receivedHeading.textContent=daily?'DAILY RECEIVED':'TOTAL RECEIVED';
 const metricLabel=daily?'Daily':'Total';
 const metricCurrent=document.getElementById('codMetricCurrent');
 if(metricCurrent)metricCurrent.textContent=metricLabel+' Donation + '+metricLabel+' Received · sorted by '+(sort==='daily_received'?'Daily Received':sort==='received'?'Total Received':sort==='daily_donated'?'Daily Donation':'Total Donation');
 clanRows.innerHTML=list.length?list.map((c,i)=>{
  const donated=daily?c.daily_donated:c.donated;
  const received=daily?c.daily_received:c.received;
  return '<tr class="clan-row" data-clan-tag="'+esc(c.tag)+'" tabindex="0" role="button" aria-label="Open '+esc(c.name)+' details"><td><b>'+(i+1)+'</b></td><td>'+clanBadgeImg(c.badge_url,c.tag,'clan-badge',c.name+' clan badge')+'<b>'+esc(c.name)+'</b><br><small>'+esc(c.tag)+'</small></td><td>'+esc(c.leader||'—')+'</td><td>'+num(donated)+'</td><td>'+num(received)+'</td></tr>';
 }).join(''):'<tr><td colspan="5" class="empty">No verified clan records found. Connect the official API to populate this ranking.</td></tr>';
 clanStatus.textContent=list.length?'Showing '+list.length+' verified clans':'No verified clan data connected';
}
const CLAN_SETTINGS_KEY='cod:leaderboard-settings:v1';
const clanRemember=document.getElementById('rememberClanSettings');
function saveClanSettings(){
 if(!clanRemember?.checked){try{localStorage.removeItem(CLAN_SETTINGS_KEY)}catch{};return;}
 const settings={sort:document.getElementById('clanSort').value,search:document.getElementById('clanSearch').value,tag:document.getElementById('tagFilter').value,clanType:activeClanType};
 try{localStorage.setItem(CLAN_SETTINGS_KEY,JSON.stringify(settings))}catch{}
}
function restoreClanSettings(){
 try{
  const raw=localStorage.getItem(CLAN_SETTINGS_KEY);
  if(!raw){if(clanRemember)clanRemember.checked=false;return;}
  const saved=JSON.parse(raw);
  if(!saved||typeof saved!=='object')throw Error('Invalid saved clan settings');
  if(clanRemember)clanRemember.checked=true;
  const sort=document.getElementById('clanSort');
  if(['daily_donated','daily_received','donated','received'].includes(saved.sort))sort.value=saved.sort;
  document.getElementById('clanSearch').value=typeof saved.search==='string'?saved.search:'';
  document.getElementById('tagFilter').value=typeof saved.tag==='string'?saved.tag:'';
  activeClanType=['','fair','ac','private'].includes(saved.clanType)?saved.clanType:'';
  document.querySelectorAll('.clan-type').forEach(btn=>btn.classList.toggle('active',btn.dataset.clanType===activeClanType));
 }catch{if(clanRemember)clanRemember.checked=false;try{localStorage.removeItem(CLAN_SETTINGS_KEY)}catch{}}
}
restoreClanSettings();
// First-time visitors start on Total Donation; returning visitors keep their saved ranking when Remember Settings is enabled.
if(!clanRemember?.checked)document.getElementById('clanSort').value='donated';
[document.getElementById('clanSearch'),document.getElementById('tagFilter')].forEach(el=>el.addEventListener('input',saveClanSettings));
document.getElementById('clanSort').addEventListener('change',()=>{saveClanSettings();loadClans();});
clanRemember?.addEventListener('change',()=>{if(clanRemember.checked)saveClanSettings();else{try{localStorage.removeItem(CLAN_SETTINGS_KEY)}catch{}}});
let clansLoadPromise=null;async function loadClans(){if(clansLoadPromise)return clansLoadPromise;clansLoadPromise=(async()=>{if(clans.length){clansAreStale=true;latestClanSnapshotAt=clans.reduce((latest,c)=>!c.captured_at?latest:(!latest||new Date(c.captured_at)>new Date(latest)?c.captured_at:latest),null);renderApiUpdateAge();renderClans();if(apiState)apiState.textContent='Saved data · Refreshing in background…';}try{const r=await fetch('/api/clans',{headers:{Accept:'application/json'},cache:'default',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('API unavailable');const d=await r.json();if(!Array.isArray(d.clans))throw Error('Invalid clan response');lastClanCheckAt=new Date().toISOString();if(d.clans.length){clans=d.clans;bannedClans=Array.isArray(d.banned)?d.banned:bannedClans;clansAreStale=false;try{localStorage.setItem(CLAN_DATA_CACHE_KEY,JSON.stringify({clans,banned:bannedClans,savedAt:new Date().toISOString()}))}catch{};}else if(!clans.length){clans=[];bannedClans=Array.isArray(d.banned)?d.banned:[];clansAreStale=false;}const latestClanUpdate=clans.reduce((latest,c)=>!c.captured_at?latest:(!latest||new Date(c.captured_at)>new Date(latest)?c.captured_at:latest),null);latestClanSnapshotAt=latestClanUpdate;renderApiUpdateAge();if(!clans.length&&apiState)apiState.textContent=d.error||'Official API connection pending';renderClans()}catch{clansAreStale=clans.length>0;if(clans.length){latestClanSnapshotAt=clans.reduce((latest,c)=>!c.captured_at?latest:(!latest||new Date(c.captured_at)>new Date(latest)?c.captured_at:latest),null);renderApiUpdateAge();apiState.textContent='Connection issue · '+apiState.textContent}else if(apiState)apiState.textContent='Official data connection pending';renderClans()}finally{clansLoadPromise=null}})();return clansLoadPromise}
// Start the clan request immediately after the loader is defined, before optional page widgets initialize.
const startClanDataLoad=()=>{loadClans().catch(error=>{if(apiState)apiState.textContent='Clan data load failed';console.error('COD clan load failed:',error);});};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startClanDataLoad,{once:true});else startClanDataLoad();setTimeout(()=>{if(!clans.length)startClanDataLoad();},1800);
const addClanPanel=document.getElementById('addClanPanel');const clanTagInput=document.getElementById('newClanTag'),leaderTagInput=document.getElementById('leaderPlayerTag'),leaderTokenInput=document.getElementById('leaderApiToken'),submitClanBtn=document.getElementById('submitClanRequest'),verifyState=document.getElementById('verificationState'),clanTerms=document.getElementById('clanTerms');let clanVerified=false;let clanVerificationReceipt='';let requestMode='add';const clanRequestCategory=document.getElementById('clanRequestCategory');function setRequestMode(mode){requestMode=mode;clanVerified=false;document.getElementById('clanCategoryField').style.display=mode==='add'?'grid':'none';clanRequestCategory.required=mode==='add';document.getElementById('addMode').classList.toggle('active',mode==='add');document.getElementById('removeMode').classList.toggle('active',mode==='remove');document.querySelector('.add-clan-heading h3').textContent=mode==='add'?'Clan Registration':'Clan Removal Request';submitClanBtn.textContent=mode==='add'?'VERIFY & ADD CLAN':'VERIFY & REQUEST REMOVAL';document.getElementById('addClanNote').textContent=mode==='add'?'Registration requirements: Clan Level 10 or higher AND at least 100,000 total donations across current members. COD checks both against the official game API before sending any request to Admin. Your API token is verified by Supercell and is never stored.':'Only the current clan leader can request removal. The clan remains listed until COD Admin approves. Your API token is verified with Supercell and is never stored.';resetClanVerification();}document.getElementById('addMode').addEventListener('click',()=>setRequestMode('add'));document.getElementById('removeMode').addEventListener('click',()=>setRequestMode('remove'));function resetClanVerification(){clanVerified=false;clanVerificationReceipt='';submitClanBtn.textContent=requestMode==='remove'?'VERIFY & REQUEST REMOVAL':'VERIFY LEADER';submitClanBtn.disabled=!clanTerms.checked;verifyState.textContent='Not verified';verifyState.classList.remove('verified');}document.getElementById('addClanBtn').addEventListener('click',()=>{addClanPanel.hidden=!addClanPanel.hidden;document.getElementById('addClanResult').textContent='';if(!addClanPanel.hidden)addClanPanel.scrollIntoView({behavior:'smooth',block:'center'})});document.getElementById('closeAddClan').addEventListener('click',()=>addClanPanel.hidden=true);[clanTagInput,leaderTagInput,leaderTokenInput].forEach(el=>el.addEventListener('input',resetClanVerification));clanTerms.addEventListener('change',()=>{submitClanBtn.disabled=!clanTerms.checked&&!clanVerified;});async function verifyClan(showMessage=true){const out=document.getElementById('addClanResult');if(!clanTagInput.value.trim()||!leaderTagInput.value.trim()||!leaderTokenInput.value.trim()){out.textContent='Enter Clan Tag, Leader Player Tag and Leader API Token first.';return false;}submitClanBtn.disabled=true;verifyState.textContent='Checking with Supercell…';out.textContent='Verifying clan, current leader and API token…';try{const r=await fetch('/api/clan-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:requestMode==='remove'?'verify-remove':'verify',tag:clanTagInput.value,leader_player_tag:leaderTagInput.value,leader_api_token:leaderTokenInput.value}),signal:AbortSignal.timeout(35000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Verification failed.');clanVerified=true;clanVerificationReceipt=d.verification_token||'';verifyState.textContent='✓ Official player token verified';verifyState.classList.add('verified');submitClanBtn.disabled=false;submitClanBtn.textContent=requestMode==='remove'?'SUBMIT REMOVAL REQUEST':'SUBMIT CLAN REQUEST';out.textContent='Leader verified successfully. Now tap SUBMIT CLAN REQUEST to send it to COD Admin.';return true;}catch(err){resetClanVerification();out.textContent=err.message||'Verification failed. Check the details and try again.';return false;}finally{}}document.getElementById('addClanPanel').addEventListener('submit',async e=>{e.preventDefault();const out=document.getElementById('addClanResult');if(!clanTerms.checked){out.textContent='Please accept the terms and conditions first.';return;}if(!clanVerified){const verified=await verifyClan();if(!verified)return;}if(!clanVerificationReceipt){resetClanVerification();out.textContent='Verification expired. Please verify again.';return;}submitClanBtn.disabled=true;out.textContent='Sending request to COD Admin…';try{const r=await fetch('/api/clan-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:requestMode==='remove'?'remove':'submit',tag:clanTagInput.value,leader_player_tag:leaderTagInput.value,category:clanRequestCategory.value,verification_token:clanVerificationReceipt}),signal:AbortSignal.timeout(35000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Request could not be submitted.');out.textContent=d.message||(requestMode==='remove'?'Clan removal request submitted for admin review.':'Clan request saved successfully and sent to COD Admin Panel.');e.target.reset();leaderTokenInput.value='';clanTerms.checked=false;resetClanVerification();}catch(err){out.textContent=err.message||'Request service is unavailable. Please try again later.';submitClanBtn.disabled=false;}});document.getElementById('bannedFilterBtn').addEventListener('click',()=>{showingBanned=!showingBanned;document.getElementById('bannedFilterBtn').classList.toggle('active',showingBanned);if(!showingBanned){renderClans();return;}const list=bannedClans;clanRows.innerHTML=list.length?list.map((c,i)=>'<tr><td><b>—</b></td><td>'+clanBadgeImg(c.badge_url,c.tag,'clan-badge',c.name+' clan badge')+'<b>'+esc(c.name||'Removed Clan')+'</b><br><small>'+esc(c.tag)+'</small></td><td colspan="3">Removed by COD Admin</td></tr>').join(''):'<tr><td colspan="5" class="empty">No clans have been removed by Admin.</td></tr>';clanStatus.textContent=list.length?list.length+' removed clans · Clan Tags shown':'No removed clans';});
document.getElementById('clanRows').addEventListener('click',e=>{const row=e.target.closest('tr[data-clan-tag]');if(row)openClanDetails(row.dataset.clanTag)});document.getElementById('clanRows').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest('tr[data-clan-tag]')){e.preventDefault();openClanDetails(e.target.closest('tr[data-clan-tag]').dataset.clanTag)}});
/* Player Details: tag-only lookup backed by the official Clash of Clans player profile API. */
const profileCache=new Map();
const profileNum=v=>v===null||v===undefined||v===''?'—':Number.isFinite(Number(v))?Number(v).toLocaleString('en-US'):'—';
const safeIcon=v=>typeof v==='string'&&/^https:\/\//i.test(v)?v:'';
function profileAssetSlug(name){return String(name||'').toLowerCase().replace(/[’']/g,'').replace(/[.?"\\]/g,'').trim().replace(/\s+/g,'_').replace(/[^a-z0-9_]/g,'');}
let profileCatalog=null;
const profileCatalogPromise=fetch('/api/profile-catalog?v=20261217-auto-equipment',{cache:'default'}).then(r=>{if(!r.ok)throw new Error('Catalog unavailable');return r.json();}).then(x=>(profileCatalog=x)).catch(()=>null);
const profileSections=[
 {id:'heroes',title:'Heroes',icon:'🛡️',catalog:'heroes',village:'home',source:p=>p.heroes||[],note:'All Home Village heroes. Locked heroes are dimmed; max-level heroes are highlighted gold.'},
 {id:'builder-heroes',title:'Builder Base Heroes',icon:'🏗️',catalog:'heroes',village:'builderBase',source:p=>p.heroes||[],note:'All Builder Base heroes, including locked heroes.'},
 {id:'troops',title:'Troops',icon:'⚔️',catalog:'troops',village:'home',source:p=>p.troops||[],note:'Complete Home Village troop collection.'},
 {id:'builder',title:'Builder Base Troops',icon:'🏗️',catalog:'troops',village:'builderBase',source:p=>p.troops||[],note:'Complete Builder Base troop collection.'},
 {id:'spells',title:'Spells',icon:'✨',catalog:'spells',village:'home',source:p=>p.spells||[],note:'Complete spell collection, including locked spells.'},
 {id:'equipment',title:'Hero Equipment',icon:'💠',catalog:'equipment',village:'all',source:p=>p.heroEquipment||[],note:'All Hero Equipment. Maxed equipment is highlighted gold.'}
];
function mergeProfileItems(section,p){
 const catalog=profileCatalog?.categories?.[section.catalog]||[];
 const source=section.source(p);
 const byName=new Map(source.map(x=>[String(x.name||'').toLowerCase(),x]));
 return catalog.filter(c=>section.village==='all'||(c.village||'home')===section.village).map(c=>{
  const live=byName.get(String(c.name).toLowerCase());
  const level=live&&Number(live.level)>0?Number(live.level):0;
  return {...c,level,maxLevel:Number(c.maxLevel)||Number(live?.maxLevel)||0,unlocked:!!live&&level>0,locked:!live||level<=0};
 });
}
function profileItem(item){
 const level=Number(item.level)||0,max=Number(item.maxLevel)||0;
 const maxed=!item.locked&&max>0&&level>=max;
 const classes='profile-item'+(item.locked?' is-locked':'')+(maxed?' is-maxed':'');
 const art=item.asset?'<img src="'+esc(item.asset)+'" alt="'+esc(item.name)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="profile-item-missing">✦</span>';
 const status=item.locked?'<small class="profile-lock-label">🔒 Locked</small>':'<small>'+esc('Level '+profileNum(level)+(max?' / Max Level '+profileNum(max):''))+'</small>';
 return '<div class="'+classes+'">'+art+(item.locked?'<span class="profile-lock-overlay">🔒</span>':'')+'<span class="profile-item-copy"><b>'+esc(item.name)+'</b>'+status+(maxed?'<em class="profile-max-label">MAX LEVEL</em>':'')+'</span></div>';
}
function profileGroup(title,items){if(!Array.isArray(items)||!items.length)return '';return '<section class="profile-group"><h3>'+esc(title)+' · '+items.length+'</h3><div class="profile-items">'+items.map(profileItem).join('')+'</div></section>';}
let activeProfileSectionId='';
let activeProfileData=null;
const PROFILE_COLLECTION_ROUTE_KEY='cod:player-collection-route:v1';
function saveProfileCollectionRoute(tag,section){
 try{sessionStorage.setItem(PROFILE_COLLECTION_ROUTE_KEY,JSON.stringify({tag:String(tag||''),section:String(section||'')}));}catch{}
}
function readProfileCollectionRoute(){
 try{const value=JSON.parse(sessionStorage.getItem(PROFILE_COLLECTION_ROUTE_KEY)||'null');return value&&typeof value==='object'?value:{};}catch{return {};}
}
async function openProfileSection(id){
 if(!activeProfileData)return;
 const section=profileSections.find(x=>x.id===id);if(!section)return;
 const content=document.getElementById('profileCollectionContent');
 content.innerHTML='<div class="empty profile-loading">Loading '+esc(section.title)+'…</div>';
 activeProfileSectionId=id;
 saveProfileCollectionRoute(activeProfileData.tag||'',id);
 showPage('profile-collection',{tag:activeProfileData.tag||'',section:id});
 document.getElementById('pageTitle').textContent=section.title.toUpperCase();
 const collectionDescription=document.getElementById('pageDesc');
 if(collectionDescription)collectionDescription.textContent=section.note;
 window.scrollTo({top:0,behavior:'instant'});
 try{
  const catalog=await profileCatalogPromise;
  const items=catalog?mergeProfileItems(section,activeProfileData):section.source(activeProfileData).map(x=>({...x,locked:false}));
  content.innerHTML=items.length?'<section class="profile-group"><h3>'+esc(section.title)+' <span>'+items.length+'</span></h3><div class="profile-items">'+items.map(profileItem).join('')+'</div></section>':'<div class="empty">No '+esc(section.title.toLowerCase())+' data available.</div>';
 }catch(error){
  content.innerHTML='<div class="empty">Unable to load '+esc(section.title.toLowerCase())+'. Please try again.</div>';
 }
 window.scrollTo({top:0,behavior:'instant'});
}
function closeProfileSection(){
 activeProfileSectionId='';
 const tag=activeProfileData?.tag||document.getElementById('profileTagSearch')?.value||'';
 const hash='#player-details'+(tag?'?tag='+encodeURIComponent(tag):'');
 history.replaceState({codPage:'player-details',tag},'',hash);
 showPage('player-details',{fromHistory:true});
}
document.getElementById('profileCollectionBack')?.addEventListener('click',closeProfileSection);
function renderPlayerProfile(p){
 activeProfileData=p;
 const avatar=document.getElementById('profileAvatar');
 // Current Ranked League is leagueTier. Never substitute the legacy trophy league (p.league).
 const rankedLeague=p.leagueTier||null;
 const leagueName=rankedLeague?.name||'Ranked League unavailable';
 const leagueId=String(rankedLeague?.id||'');
 // Resolve the current Ranked League image server-side from the official CoC API.
 avatar.title='Current Ranked League: '+leagueName;
 avatar.setAttribute('aria-label',avatar.title);
 avatar.classList.remove('has-league-image','league-image-unavailable');
 avatar.replaceChildren();
 const image=document.createElement('img');
 image.alt=leagueName+' official Clash of Clans Ranked League badge';
 image.decoding='async';
 image.loading='eager';
 image.style.cssText='display:block;width:100%;height:100%;object-fit:contain;border-radius:0;background:transparent;';
 image.addEventListener('load',()=>avatar.classList.add('has-league-image'),{once:true});
 image.addEventListener('error',()=>{avatar.classList.remove('has-league-image');avatar.classList.add('league-image-unavailable');image.remove();},{once:true});
 if(/^\d{1,12}$/.test(leagueId)){image.src='/api/league-tier-badge?id='+encodeURIComponent(leagueId);avatar.appendChild(image);}
 else avatar.classList.add('league-image-unavailable');
 document.getElementById('profileName').textContent=p.name||'Player';
 document.getElementById('profileTag').textContent=p.tag||'—';
 document.getElementById('profileChips').innerHTML=['XP '+profileNum(p.expLevel),'Town Hall '+profileNum(p.townHallLevel),'Builder Hall '+profileNum(p.builderHallLevel)].map(x=>'<span class="profile-chip">'+esc(x)+'</span>').join('');
 document.getElementById('profileLeague').textContent='Ranked League · '+leagueName;
 document.getElementById('profileClan').textContent='Clan · '+(p.clan?.name||'No clan');
 document.getElementById('profileStats').innerHTML=[
 ['TROPHIES',p.trophies],['BEST TROPHIES',p.bestTrophies],['BUILDER TROPHIES',p.builderBaseTrophies],['WAR STARS',p.warStars],['ATTACK WINS',p.attackWins],['DEFENSE WINS',p.defenseWins],['DONATED',p.donations],['RECEIVED',p.donationsReceived],['CAPITAL CONTRIBUTIONS',p.clanCapitalContributions]
 ].map(([label,value])=>'<div class="profile-stat"><small>'+label+'</small><b>'+profileNum(value)+'</b></div>').join('');
 const grid=document.getElementById('profileCategoryGrid');
 grid.innerHTML=profileSections.map(x=>'<button type="button" class="profile-category-card" data-profile-section="'+x.id+'" data-kind="'+x.id+'"><span class="profile-category-icon" aria-hidden="true">'+x.icon+'</span><b>'+esc(x.title)+'</b></button>').join('');
 grid.hidden=false;document.getElementById('profileSubpage').hidden=true;
 document.getElementById('playerProfileResult').hidden=false;
 document.getElementById('profileEmptyState').hidden=true;
}
document.getElementById('profileCategoryGrid').addEventListener('click',e=>{const btn=e.target.closest('[data-profile-section]');if(btn)openProfileSection(btn.dataset.profileSection);});

async function loadPlayerProfile(rawTag){
 const tag=String(rawTag||'').trim().toUpperCase();
 const input=document.getElementById('profileTagSearch');
 const result=document.getElementById('playerProfileResult');
 const empty=document.getElementById('profileEmptyState');
 if(!/^#[0289PYLQGRJCUV]{3,15}$/.test(tag)){empty.hidden=false;empty.innerHTML='<div class="empty">Enter a valid Player Tag, including #.</div>';result.hidden=true;return;}
 input.value=tag;empty.hidden=false;empty.innerHTML='<div class="empty">Loading official player profile…</div>';result.hidden=true;
 try{
  let p=profileCache.get(tag);
  if(!p){const r=await fetch('/api/player-details?tag='+encodeURIComponent(tag)+'&profileVersion=ranked-v2',{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Player profile unavailable');p=d.player;profileCache.set(tag,p);}
  renderPlayerProfile(p);return p;
 }catch(err){empty.hidden=false;empty.innerHTML='<div class="empty">'+esc(err.message||'Could not load player profile. Please try again.')+'</div>';return null;}
}
document.getElementById('profileTagSearchBtn').addEventListener('click',()=>{const tag=document.getElementById('profileTagSearch').value.trim().toUpperCase();showPage('player-details',{tag});loadPlayerProfile(tag)});
document.getElementById('profileTagSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){const tag=e.currentTarget.value.trim().toUpperCase();showPage('player-details',{tag});loadPlayerProfile(tag);}});
document.addEventListener('click',e=>{const target=e.target.closest('[data-player-tag]');if(target){e.preventDefault();openPlayerProfile(target.dataset.playerTag);}});
const DETAIL_RANK_MODE_KEY='cod:clan-detail-rank-mode:v1';const validDetailRankModes=['hourly','daily','total'];function getSavedDetailRankMode(){try{const saved=localStorage.getItem(DETAIL_RANK_MODE_KEY);return validDetailRankModes.includes(saved)?saved:'hourly';}catch{return 'hourly';}}function setDetailRankMode(mode,save=true){const selected=validDetailRankModes.includes(mode)?mode:'hourly';document.querySelectorAll('.player-rank-tab').forEach(btn=>{const active=btn.dataset.rankMode===selected;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active));});const labels=selected==='hourly'?['HOURLY DONATED','HOURLY RECEIVED']:selected==='daily'?['DAILY DONATED','DAILY RECEIVED']:['TOTAL DONATED','TOTAL RECEIVED'];const headers=document.querySelectorAll('#page-clan-details .detail-player-table thead th');if(headers.length>=5){headers[3].textContent=labels[0];headers[4].textContent=labels[1];}if(save){try{localStorage.setItem(DETAIL_RANK_MODE_KEY,selected);}catch{}}return selected;}setDetailRankMode(getSavedDetailRankMode(),false);document.querySelectorAll('.player-rank-tab').forEach(btn=>btn.addEventListener('click',()=>{setDetailRankMode(btn.dataset.rankMode,true);if(activeDetailData)renderClanDetailPlayers(activeDetailData);}));let activeDetailTag='';let activeDetailData=null;let detailBusy=false;let detailRequestId=0;const detailCache=new Map();function openClanDetails(tag){activeDetailTag=tag;const cachedClan=clans.find(c=>String(c.tag||'').toUpperCase()===String(tag||'').toUpperCase());if(cachedClan){document.getElementById('detailClanName').textContent=cachedClan.name||'Clan Details';document.getElementById('detailClanTag').textContent=cachedClan.tag||tag;document.getElementById('detailDescription').textContent=cachedClan.description||'Loading verified clan description…';document.getElementById('detailLeader').textContent=cachedClan.leader||'—';document.getElementById('detailLeaderTag').textContent=cachedClan.leader_player_tag||'—';document.getElementById('detailMemberCount').textContent=num(cachedClan.member_count);document.getElementById('detailTotalDonated').textContent=num(cachedClan.donated);document.getElementById('detailTotalReceived').textContent=num(cachedClan.received);document.getElementById('detailBadge').hidden=false;configureClanBadge(document.getElementById('detailBadge'),cachedClan.badge_url,cachedClan.tag||tag);}showPage('clan-details',{tag});loadClanDetails(tag)}
function openPlayerProfile(tag){const current=document.querySelector('.page.active');if(current&&current.id!=='page-player-details')playerReturnPage=current.id.replace('page-','');const input=document.getElementById('profileTagSearch');if(input)input.value=tag||'';showPage('player-details',{tag});if(tag)loadPlayerProfile(tag);}
async function restoreRouteDetails(name,tag,sectionId=''){
 if(name==='clan-details'&&tag){activeDetailTag=tag;detailCache.delete(tag);loadClanDetails(tag,true);return;}
 if(name!=='player-details'&&name!=='profile-collection')return;
 const saved=name==='profile-collection'?readProfileCollectionRoute():{};
 const resolvedTag=tag||saved.tag||'';
 const resolvedSection=sectionId||saved.section||'';
 if(!resolvedTag){if(name==='profile-collection'){const content=document.getElementById('profileCollectionContent');if(content)content.innerHTML='<div class="empty">Player tag is missing. Return to Player Stats and search the player again.</div>';}return;}
 const input=document.getElementById('profileTagSearch');if(input)input.value=resolvedTag;
 const player=await loadPlayerProfile(resolvedTag);
 if(name==='profile-collection'){
  const section=profileSections.find(x=>x.id===resolvedSection);
  if(player&&section){activeProfileData=player;await openProfileSection(resolvedSection);}
  else{const content=document.getElementById('profileCollectionContent');if(content)content.innerHTML='<div class="empty">Could not restore this collection. Go back to Player Stats and open the category again.</div>';}
 }
}
function renderClanDetailPlayers(data){
 const rows=document.getElementById('detailPlayerRows');
 if(!rows)return;
 const players=Array.isArray(data?.players)?data.players.filter(p=>p&&typeof p==='object'&&!Array.isArray(p)):[];
 const mode=setDetailRankMode(getSavedDetailRankMode(),false);
 const val=v=>v===null||v===undefined?'—':num(v);
 const fields=mode==='hourly'?['hourly_donated','hourly_received']:mode==='daily'?['daily_donated','daily_received']:['total_donated','total_received'];
 const labels=mode==='hourly'?['HOURLY DONATED','HOURLY RECEIVED']:mode==='daily'?['DAILY DONATED','DAILY RECEIVED']:['TOTAL DONATED','TOTAL RECEIVED'];
 const headers=document.querySelectorAll('#page-clan-details .detail-player-table thead th');if(headers.length>=5){headers[3].textContent=labels[0];headers[4].textContent=labels[1];}
 const metric=p=>p[fields[0]];
 const ranked=[...players].sort((a,b)=>{
  const av=metric(a),bv=metric(b),am=av===null||av===undefined,bm=bv===null||bv===undefined;
  if(am!==bm)return am?1:-1;
  return (Number(bv)||0)-(Number(av)||0)||((Number(b.total_donated)||0)-(Number(a.total_donated)||0));
 });
 rows.innerHTML=ranked.length?ranked.map((p,i)=>'<tr><td data-label="RANK"><b class="player-rank">#'+(i+1)+'</b></td><td data-label="XP LEVEL"><span class="xp-level-badge">'+esc(p.exp_level??'—')+'</span></td><td data-label="PLAYER"><button type="button" class="player-profile-link" data-player-tag="'+esc(p.player_tag||'')+'">'+esc(p.player_name||'Unknown player')+'</button><br><small>'+esc(p.player_tag||'')+'</small></td><td data-label="'+labels[0]+'"><span class="donation-value">'+val(p[fields[0]])+'</span></td><td data-label="'+labels[1]+'"><span class="donation-value">'+val(p[fields[1]])+'</span></td></tr>').join(''):'<tr><td colspan="5" class="empty">No verified player snapshots have been collected for this clan yet.</td></tr>';
 const status=document.getElementById('detailPlayerStatus');
 if(status)status.textContent=players.length+' verified players · Updated '+timeLabel(data?.updated_at||data?.clan?.captured_at||null)+' · — means a reliable period baseline is not available';
 const note=document.getElementById('detailPeriodNote');
 if(note)note.textContent='Hourly reset every hour · Daily reset 10:30 AM IST · — = baseline unavailable';
}
const detailPromises=new Map();
// Restore deep-linked clan details only after the request registry exists.
restoreRouteDetails(initialPage,initialRouteTag);
function applyClanDetailPayload(data,tag){
 const c=data?.clan;
 if(!c||typeof c!=='object')throw Error('Clan profile response is incomplete.');
 document.getElementById('detailClanName').textContent=c.name||'Clan Details';
 document.getElementById('detailClanTag').textContent=c.tag||tag||'—';
 document.getElementById('detailDescription').textContent=c.description||'No clan description is available from the official API.';
 document.getElementById('detailLeader').textContent=c.leader||'—';
 document.getElementById('detailLeaderTag').textContent=c.leader_player_tag||'Not available';
 document.getElementById('detailMemberCount').textContent=num(c.member_count);
 const badge=document.getElementById('detailBadge');
 if(badge){badge.hidden=false;const detailClan=clans.find(x=>String(x.tag||'').toUpperCase()===String(c.tag||tag).toUpperCase());configureClanBadge(badge,c.badge_url||detailClan?.badge_url,c.tag||tag);}
 document.getElementById('detailTotalDonated').textContent=num(c.total_donated);
 document.getElementById('detailTotalReceived').textContent=num(c.total_received);
 activeDetailData=data;
 renderClanDetailPlayers(data);
}
async function loadClanDetails(tag,force=false){
 const clean=String(tag||'').trim().toUpperCase();
 if(!clean)return;
 if(detailPromises.has(clean))return detailPromises.get(clean);
 const requestId=++detailRequestId;
 activeDetailTag=clean;
 detailBusy=true;
 const rows=document.getElementById('detailPlayerRows');
 const cacheKey='cod:clan-detail:v3:'+clean;
 let cached=detailCache.get(clean)||null;
 if(!cached){
  try{const saved=JSON.parse(localStorage.getItem(cacheKey)||'null');if(saved?.data?.clan&&Array.isArray(saved.data.players)&&saved.data.players.length>0)cached=saved;}catch{}
 }
 if(cached?.data){
  try{applyClanDetailPayload(cached.data,clean);}catch(error){console.warn('COD cached clan detail invalid',error);cached=null;}
 }
 if(rows&&!cached?.data){rows.dataset.loaded='';rows.innerHTML='<tr><td colspan="9" class="empty">Loading verified clan player snapshots…</td></tr>';}
 const status=document.getElementById('detailPlayerStatus');
 if(status)status.textContent=cached?.data?'Showing saved verified clan data · Checking for updates…':'Loading clan details…';
 const task=(async()=>{
  try{
   if(!force&&cached?.data&&Array.isArray(cached.data.players)&&cached.data.players.length>0&&Date.now()-cached.at<90000)return;
   const response=await fetch('/api/clan-details?tag='+encodeURIComponent(clean)+'&build=20261222-v3',{cache:'default',headers:{Accept:'application/json'},signal:AbortSignal.timeout(18000)});
   const contentType=response.headers.get('content-type')||'';
   if(!contentType.toLowerCase().includes('application/json'))throw Error('Clan details returned a non-JSON response ('+response.status+').');
   const raw=await response.json();
   if(!response.ok||!raw?.ok)throw Error(raw?.error||'Clan details unavailable ('+response.status+').');
   const data=raw.data||raw.result||raw;
   if(!data?.clan||!Array.isArray(data.players))throw Error('Clan detail response is missing the clan or player list.');
   if(requestId!==detailRequestId||clean!==activeDetailTag)return;
   const entry={at:Date.now(),data};
   detailCache.set(clean,entry);
   try{localStorage.setItem(cacheKey,JSON.stringify(entry));}catch(storageError){console.warn('COD clan detail cache unavailable',storageError);}
   applyClanDetailPayload(data,clean);
  }catch(error){
   if(requestId!==detailRequestId||clean!==activeDetailTag)return;
   console.error('COD clan details load failed',error);
   if(cached?.data){
    try{applyClanDetailPayload(cached.data,clean);}catch{}
    if(status)status.textContent='Showing saved verified data · Live refresh failed: '+(error?.message||'Please retry.');
   }else{
    if(rows)rows.innerHTML='<tr><td colspan="9" class="empty">'+esc(error?.message||'Could not load verified clan players.')+'</td></tr>';
    if(status)status.textContent=error?.name==='TimeoutError'||error?.name==='AbortError'?'Clan data request timed out. Tap Retry or reopen the clan.':'Verified clan data unavailable · '+(error?.message||'Please retry.');
    document.getElementById('detailDescription').textContent='Clan description could not be loaded. Please retry.';
   }
  }finally{
   if(requestId===detailRequestId)detailBusy=false;
   detailPromises.delete(clean);
  }
 })();
 detailPromises.set(clean,task);
 return task;
}
document.getElementById('clanSearchBtn').addEventListener('click',renderClans);document.getElementById('clanSearch').addEventListener('input',renderClans);document.getElementById('tagFilter').addEventListener('input',renderClans);document.getElementById('clanSort').addEventListener('change',renderClans);document.getElementById('reloadClans').addEventListener('click',loadClans);const PLAYER_RANKING_CACHE_KEY='cod:player-rankings:v5';
const PLAYER_PAGE_SIZE=50;
let playerRankingPage=1,levelRankingPage=1;
function renderRankingPagination(id,page,total,onChange){
 const el=document.getElementById(id);if(!el)return;
 const pages=Math.max(1,Math.ceil(total/PLAYER_PAGE_SIZE));
 const current=Math.min(Math.max(1,page),pages);
 el.innerHTML='<button type="button" data-page-step="-1" '+(current===1?'disabled':'')+' aria-label="Previous page">‹</button>'+Array.from({length:pages},(_,i)=>i+1).map(n=>'<button type="button" data-page-number="'+n+'" class="'+(n===current?'selected':'')+'" aria-current="'+(n===current?'page':'false')+'">'+n+'</button>').join('')+'<button type="button" data-page-step="1" '+(current===pages?'disabled':'')+' aria-label="Next page">›</button>';
 el.querySelectorAll('button').forEach(btn=>btn.addEventListener('click',()=>{if(btn.disabled)return;const next=btn.dataset.pageNumber?Number(btn.dataset.pageNumber):current+Number(btn.dataset.pageStep);onChange(Math.min(pages,Math.max(1,next)));}));
}
let playerRankingData={top_donations:[],top_received:[],daily_donations:[],daily_received:[],highest_levels:[],player_count:0,updated_at:null};
try{const cached=JSON.parse(localStorage.getItem(PLAYER_RANKING_CACHE_KEY)||'null');if(cached&&Array.isArray(cached.highest_levels)&&Array.isArray(cached.top_donations)&&(cached.top_donations.length>0||cached.highest_levels.length>0)){playerRankingData=cached;playerRankingsLoaded=true;}}catch{}
async function loadPlayerRankingsOnce(){
 const status=document.getElementById('playerStatus');
 const rows=document.getElementById('playerRows'),levels=document.getElementById('levelRows');
 const hasCachedRows=(Array.isArray(playerRankingData.top_donations)&&playerRankingData.top_donations.length>0)||(Array.isArray(playerRankingData.highest_levels)&&playerRankingData.highest_levels.length>0);
 if(status)status.textContent=hasCachedRows?'Refreshing verified player rankings…':'Loading verified player rankings…';
 if(!hasCachedRows){
  if(rows)rows.innerHTML='<tr><td colspan="5" class="empty">Loading verified player rankings…</td></tr>';
  if(levels)levels.innerHTML='<tr><td colspan="5" class="empty">Loading verified player levels…</td></tr>';
 }else{try{renderPlayerRankings();}catch(error){console.error('COD cached player render failed',error);}}
 let lastError=null;
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),15000);
 try{
  const response=await fetch('/api/player-rankings?build=20261222-v10',{cache:'default',headers:{Accept:'application/json'},signal:controller.signal});
  const contentType=response.headers.get('content-type')||'';
  if(!contentType.toLowerCase().includes('application/json'))throw Error('Player service returned a non-JSON response ('+response.status+').');
  const payload=await response.json();
  if(!response.ok||!payload||payload.ok!==true)throw Error(payload?.error||'Player rankings unavailable ('+response.status+').');
  const normalize=list=>Array.isArray(list)?list.filter(item=>item&&typeof item==='object'&&!Array.isArray(item)):[];
  const donations=normalize(payload.top_donations);
  const highest=normalize(payload.highest_levels);
  if(!donations.length&&!highest.length)throw Error('The player service returned no player rows.');
  playerRankingData={
   ...payload,
   top_donations:donations,
   top_received:normalize(payload.top_received),
   daily_donations:normalize(payload.daily_donations),
   daily_received:normalize(payload.daily_received),
   highest_levels:highest.length?highest:[...donations].sort((a,b)=>(Number(b.exp_level)||0)-(Number(a.exp_level)||0)),
   player_count:Number(payload.player_count)||donations.length||highest.length
  };
  renderPlayerRankings();
  playerRankingsLoaded=true;
  try{localStorage.setItem(PLAYER_RANKING_CACHE_KEY,JSON.stringify(playerRankingData));}catch(storageError){console.warn('COD player cache unavailable',storageError);}
  if(status)status.textContent=playerRankingData.player_count+' verified players · Daily reset 10:30 AM IST · Updated '+timeLabel(playerRankingData.updated_at);
  return;
 }catch(error){
  lastError=error;
  console.error('COD player rankings load failed',error);
 }finally{clearTimeout(timer);}
 const cachedAvailable=Array.isArray(playerRankingData.top_donations)&&playerRankingData.top_donations.length>0;
 if(cachedAvailable){
  try{renderPlayerRankings();playerRankingsLoaded=true;}catch(renderError){console.error('COD cached player render failed',renderError);}
  if(status)status.textContent='Showing saved verified player data · Live refresh failed: '+(lastError?.message||'Please retry later.');
  return;
 }
 const message='Player data could not be displayed. '+(lastError?.message||'Please retry later.');
 if(status)status.textContent=message;
 if(rows)rows.innerHTML='<tr><td colspan="5" class="empty">'+esc(message)+'</td></tr>';
 if(levels)levels.innerHTML='<tr><td colspan="5" class="empty">'+esc(message)+'</td></tr>';
 playerRankingsLoaded=false;
}
let playerRankingsPromise=null;
function loadPlayerRankings(){
 if(playerRankingsPromise)return playerRankingsPromise;
 playerRankingsPromise=loadPlayerRankingsOnce().finally(()=>{playerRankingsPromise=null;});
 return playerRankingsPromise;
}
function renderPlayerRankings(){
 if(!playerRankingData||!Array.isArray(playerRankingData.top_donations))return;
 const search=document.getElementById('playerSearch'),sortSelect=document.getElementById('playerSort');
 const rows=document.getElementById('playerRows'),levelRows=document.getElementById('levelRows');
 if(!rows||!levelRows)return;
 const q=(search?.value||'').trim().toLowerCase();
 const sort=sortSelect?.value||'donated';
 const config={
  donated:{title:'Total Donations',heading:'TOTAL DONATED',field:'donations',list:'top_donations',className:'donor-total'},
  received:{title:'Total Received',heading:'TOTAL RECEIVED',field:'donations_received',list:'top_received',className:'donor-received'},
  daily_donated:{title:'Daily Donations',heading:'DAILY DONATED',field:'daily_donated',list:'daily_donations',className:'donor-daily'},
  daily_received:{title:'Daily Received',heading:'DAILY RECEIVED',field:'daily_received',list:'daily_received',className:'donor-daily-received'},
  level:{title:'Player Level',heading:'PLAYER LEVEL',field:'exp_level',list:'highest_levels',className:'donor-level'}
 }[sort]||{title:'Total Donations',heading:'TOTAL DONATED',field:'donations',list:'top_donations',className:'donor-total'};
 const cleanList=value=>Array.isArray(value)?value.filter(p=>p&&typeof p==='object'&&!Array.isArray(p)):[];
 let list=[...cleanList(playerRankingData[config.list])];
 list.sort((a,b)=>{
  const av=Number(a[config.field]),bv=Number(b[config.field]);
  if(!Number.isFinite(av))return Number.isFinite(bv)?1:0;
  if(!Number.isFinite(bv))return -1;
  return bv-av;
 });
 const matches=(p,query)=>[p.player_name,p.player_tag,p.clan_name,p.clan_tag].some(v=>String(v??'').toLowerCase().includes(query));
 if(q)list=list.filter(p=>matches(p,q));
 const playerPages=Math.max(1,Math.ceil(list.length/PLAYER_PAGE_SIZE));playerRankingPage=Math.min(playerRankingPage,playerPages);
 const playerPageRows=list.slice((playerRankingPage-1)*PLAYER_PAGE_SIZE,playerRankingPage*PLAYER_PAGE_SIZE);
 renderRankingPagination('playerPagination',playerRankingPage,list.length,next=>{playerRankingPage=next;renderPlayerRankings();});
 const metricValue=p=>p[config.field]===null||p[config.field]===undefined?'—':num(p[config.field]);
 const title=document.getElementById('playerRankingTitle'),heading=document.getElementById('playerMetricHeading');
 if(title)title.textContent='Top COD Players — '+config.title;
 if(heading)heading.textContent=config.heading;
 rows.innerHTML=list.length?playerPageRows.map((p,i)=>{
  const name=esc(p.player_name||'Unknown player'),tag=esc(p.player_tag||'');
  const clan=esc(p.clan_name||'Unknown clan'),clanTag=esc(p.clan_tag||'');
  const badge=clanBadgeImg(p.clan_badge_url,p.clan_tag,'player-clan-badge',(p.clan_name||'Clan')+' clan badge');
  return '<tr class="donor-card"><td data-label="RANK"><span class="rank-chip rank-'+((playerRankingPage-1)*PLAYER_PAGE_SIZE+i+1)+'">#'+((playerRankingPage-1)*PLAYER_PAGE_SIZE+i+1)+'</span></td><td data-label="CLAN"><span class="donor-clan">'+badge+'<span class="donor-clan-copy"><b>'+clan+'</b><small>'+clanTag+'</small></span></span></td><td data-label="PLAYER"><span class="donor-player"><button type="button" class="player-profile-link" data-player-tag="'+tag+'">'+name+'</button><small>'+tag+'</small></span></td><td data-label="LEVEL"><span class="xp-level-badge">'+num(p.exp_level)+'</span></td><td data-label="'+config.heading+'"><span class="selected-player-metric '+config.className+'">'+metricValue(p)+'</span></td></tr>';
 }).join(''):'<tr><td colspan="5" class="empty">No verified players found for this ranking.</td></tr>';
 const status=document.getElementById('playerStatus');
 if(status)status.textContent=(Number(playerRankingData.player_count)||list.length)+' verified players · Daily reset 10:30 AM IST · Updated '+timeLabel(playerRankingData.updated_at);
 const levelStatus=document.getElementById('levelStatus');
 const allLevels=cleanList(playerRankingData.highest_levels);
 if(levelStatus)levelStatus.textContent='Showing '+allLevels.length+' verified players · Updated '+timeLabel(playerRankingData.updated_at);
 const levelSearch=document.getElementById('levelSearch');
 const lq=(levelSearch?.value||'').trim().toLowerCase();
 const levelList=lq?allLevels.filter(p=>matches(p,lq)):allLevels;
 const levelPages=Math.max(1,Math.ceil(levelList.length/PLAYER_PAGE_SIZE));levelRankingPage=Math.min(levelRankingPage,levelPages);
 const levelPageRows=levelList.slice((levelRankingPage-1)*PLAYER_PAGE_SIZE,levelRankingPage*PLAYER_PAGE_SIZE);
 renderRankingPagination('levelPagination',levelRankingPage,levelList.length,next=>{levelRankingPage=next;renderPlayerRankings();});
 levelRows.innerHTML=levelList.length?levelPageRows.map((p,i)=>{
  const name=esc(p.player_name||'Unknown player'),tag=esc(p.player_tag||''),clan=esc(p.clan_name||'Unknown clan');
  return '<tr class="level-card"><td data-label="RANK"><span class="rank-chip rank-'+((levelRankingPage-1)*PLAYER_PAGE_SIZE+i+1)+'">#'+((levelRankingPage-1)*PLAYER_PAGE_SIZE+i+1)+'</span></td><td data-label="TOWN HALL"><span class="townhall-chip">TH '+(p.town_hall_level?num(p.town_hall_level):'—')+'</span></td><td data-label="PLAYER"><span class="donor-player"><button type="button" class="player-profile-link" data-player-tag="'+tag+'">'+name+'</button><small>'+tag+'</small></span></td><td data-label="LEVEL"><span class="xp-level-badge">'+num(p.exp_level)+'</span></td><td data-label="CLAN"><span class="level-clan">'+clanBadgeImg(p.clan_badge_url,p.clan_tag,'player-clan-badge',clan+' clan badge')+'<b>'+clan+'</b></span></td></tr>';
 }).join(''):'<tr><td colspan="5" class="empty">No verified player level snapshots yet.</td></tr>';
}
document.getElementById('levelSearchBtn').addEventListener('click',()=>{levelRankingPage=1;renderPlayerRankings();});document.getElementById('levelSearch').addEventListener('input',()=>{levelRankingPage=1;renderPlayerRankings();});document.getElementById('playerSearchBtn').addEventListener('click',()=>{playerRankingPage=1;renderPlayerRankings();});document.getElementById('playerSearch').addEventListener('input',()=>{playerRankingPage=1;renderPlayerRankings();});document.getElementById('playerSort').addEventListener('change',()=>{playerRankingPage=1;renderPlayerRankings();});let historyData={seasons:[],records:[]};async function loadSeasonHistory(){const rows=document.getElementById('historyRows');try{const r=await fetch('/api/season-history',{cache:'default',signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'History unavailable');historyData=d;seasonHistoryLoaded=true;const seasonSelect=document.getElementById('historySeason');if(seasonSelect){const previous=seasonSelect.value;seasonSelect.innerHTML=historyData.seasons.map(s=>'<option value="'+esc(s)+'">'+esc(s)+'</option>').join('');if(historyData.seasons.includes(previous))seasonSelect.value=previous;else if(historyData.seasons.length)seasonSelect.value=historyData.seasons[0];}renderSeasonHistory();}catch{rows.innerHTML='<tr><td colspan="5" class="empty">Could not load COD tracking history. Please refresh later.</td></tr>';}}function renderSeasonHistory(){const seasonSelect=document.getElementById('historySeason');const selected=seasonSelect?.value||historyData.seasons[0]||'';const q=document.getElementById('historySearch').value.trim().toLowerCase();const list=historyData.records.filter(x=>x.season_key===selected&&(!q||(x.name+' '+x.clan_tag).toLowerCase().includes(q))).sort((a,b)=>a.rank-b.rank);document.getElementById('historyRows').innerHTML=list.length?list.map(x=>'<tr class="season-card'+(x.is_current?' current-season-row':'')+'" data-current="'+String(x.is_current===true)+'" data-season="'+esc(x.season_key)+'" data-tag="'+esc(x.clan_tag)+'" tabindex="'+(x.is_current?'-1':'0')+'" role="'+(x.is_current?'row':'button')+'" aria-label="'+(x.is_current?'Current season live totals for ':'View top donors for ')+esc(x.name)+'"><td data-label="RANK"><span class="rank-chip">#'+num(x.rank)+'</span></td><td data-label="CLAN"><span class="season-clan">'+clanBadgeImg(x.clan_badge_url,x.clan_tag,'season-clan-badge',x.name+' clan badge')+'<span class="season-clan-copy"><b>'+esc(x.name)+'</b><small>'+esc(x.clan_tag)+'</small></span></span></td><td data-label="LEADER"><b class="season-leader">'+esc(x.leader)+'</b></td><td data-label="DONATED"><b class="season-metric donated">'+num(x.donated)+'</b></td><td data-label="RECEIVED"><b class="season-metric received">'+num(x.received)+'</b></td></tr>').join(''):'<tr><td colspan="5" class="empty">No approved-clan snapshots recorded for this COD period.</td></tr>';const historyStatus=document.querySelector('#page-seasons .table-title p');if(historyStatus)historyStatus.textContent=(historyData.season_status?.[selected]==='In progress'?'Current COD period · live verified totals':'Completed COD tracking-period records')+' · last snapshot '+timeLabel(historyData.updated_at);}
async function openSeasonPlayers(row){if(!row)return;const next=row.nextElementSibling;if(next&&next.classList.contains('season-player-details')){next.remove();row.setAttribute('aria-expanded','false');return;}document.querySelectorAll('#historyRows .season-player-details').forEach(el=>el.remove());document.querySelectorAll('#historyRows tr.season-card').forEach(el=>el.setAttribute('aria-expanded','false'));row.setAttribute('aria-expanded','true');const detail=document.createElement('tr');detail.className='season-player-details';detail.innerHTML='<td colspan="5"><div class="season-player-panel"><b>Top Donating Players</b><small>Loading verified player snapshots…</small><div class="season-player-loading">Loading…</div></div></td>';row.after(detail);try{const url='/api/season-players?season='+encodeURIComponent(row.dataset.season)+'&clan_tag='+encodeURIComponent(row.dataset.tag);const res=await fetch(url,{cache:'default'});const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'Could not load top donors');detail.innerHTML='<td colspan="5"><div class="season-player-panel"><b>Top Donating Players</b><small>'+esc(data.metric_label||'Recorded donation counters')+'</small>'+(data.players&&data.players.length?'<ol>'+data.players.map((p,i)=>'<li><span><b>#'+(i+1)+' · '+esc(p.player_name)+'</b><small>'+esc(p.player_tag)+' · Level '+num(p.exp_level)+'</small></span><strong>'+num(p.donations)+'</strong></li>').join('')+'</ol>':'<p>No player snapshots were recorded for this clan in this month.</p>')+'</div></td>';}catch(err){detail.innerHTML='<td colspan="5"><div class="season-player-panel season-player-error"><b>Could not load top donors</b><p>'+esc(err.message||'Please tap the clan again to retry.')+'</p><button type="button" class="season-retry-btn">Retry</button></div></td>';detail.querySelector('.season-retry-btn')?.addEventListener('click',()=>{detail.remove();openSeasonPlayers(row);});}}document.getElementById('historyRows').addEventListener('click',e=>{const row=e.target.closest('tr.season-card');if(!row||row.dataset.current==='true')return;e.preventDefault();openSeasonPlayers(row);});document.getElementById('historyRows').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr.season-card')&&e.target.dataset.current!=='true'){e.preventDefault();openSeasonPlayers(e.target);}});document.getElementById('showSeason').addEventListener('click',()=>{if(!historyData.seasons.length){alert('No completed COD season has been recorded yet.');return;}showPage('seasons');renderSeasonHistory();});document.getElementById('historySeason').addEventListener('change',renderSeasonHistory);document.getElementById('historySearchBtn').addEventListener('click',renderSeasonHistory);document.getElementById('historySearch').addEventListener('input',renderSeasonHistory);
setInterval(renderApiUpdateAge,10000);
// Live data refresh uses the existing 90-second database-snapshot refresh loop; this local timer only updates the displayed age.
document.addEventListener('visibilitychange',async()=>{if(document.hidden)return;if(!clanRefreshBusy){clanRefreshBusy=true;try{await loadClans()}finally{clanRefreshBusy=false}}const playersVisible=document.getElementById('page-players').classList.contains('active')||document.getElementById('page-levels').classList.contains('active');if(playersVisible&&!playerRefreshBusy){playerRefreshBusy=true;try{await loadPlayerRankings()}finally{playerRefreshBusy=false}}const historyVisible=document.getElementById('page-seasons').classList.contains('active')&&!document.querySelector('#historyRows .season-player-details');if(historyVisible&&!historyRefreshBusy){historyRefreshBusy=true;try{await loadSeasonHistory()}finally{historyRefreshBusy=false}}if(document.getElementById('page-clan-details').classList.contains('active')&&activeDetailTag&&!detailBusy){await loadClanDetails(activeDetailTag)}});
async function loadSocialLinks(){try{const r=await fetch('/api/site-settings',{cache:'default'});if(!r.ok)return;const d=await r.json(),links=d.links||{},root=document.getElementById('socialLinks');const entries=[['Instagram',links.instagram],['Telegram',links.telegram],['Facebook',links.facebook]];root.innerHTML=entries.filter(x=>x[1]).map(x=>'<a href="'+esc(x[1])+'" target="_blank" rel="noopener noreferrer">'+x[0]+'</a>').join('');}catch{}}
loadSocialLinks();

// Reliable player-page loader: watch the actual active page state as well as nav clicks.
// This covers menu navigation, direct hash links, browser history and mobile quick-menu routes.
function ensurePlayerRankingPage(force=false){
 const active=document.querySelector('.page.active');
 if(!active||!['page-players','page-levels'].includes(active.id))return;
 if(playerRankingsLoaded)renderPlayerRankings();
 if(playerInitialLoadBusy||playerRankingsPromise||(!force&&playerRankingsLoaded))return;
 playerInitialLoadBusy=true;
 loadPlayerRankings().finally(()=>{playerInitialLoadBusy=false;});
}
const playerPageObserver=new MutationObserver(records=>{
 if(records.some(record=>record.type==='attributes'&&record.attributeName==='class'))ensurePlayerRankingPage();
});
document.querySelectorAll('.page').forEach(page=>playerPageObserver.observe(page,{attributes:true,attributeFilter:['class']}));
document.querySelectorAll('[data-page="players"],[data-page="levels"]').forEach(button=>{
 button.addEventListener('click',()=>setTimeout(ensurePlayerRankingPage,0));
});
window.addEventListener('hashchange',()=>setTimeout(ensurePlayerRankingPage,0));
window.addEventListener('pageshow',()=>setTimeout(ensurePlayerRankingPage,0));

setTimeout(ensurePlayerRankingPage,0);

// Ensure direct links to Players/Level always trigger the first data load after all UI handlers are ready.
(()=>{const active=document.querySelector('.page.active');if(active&&(active.id==='page-players'||active.id==='page-levels')&&!playerRankingsLoaded&&!playerInitialLoadBusy){playerInitialLoadBusy=true;loadPlayerRankings().finally(()=>{playerInitialLoadBusy=false;});}})();

document.querySelectorAll('.clan-type').forEach(btn=>btn.addEventListener('click',()=>{
 const kind=btn.dataset.clanType;
 activeClanType=activeClanType===kind?'':kind;
 document.querySelectorAll('.clan-type').forEach(b=>b.classList.toggle('active',b.dataset.clanType===activeClanType));
 renderClans();
 saveClanSettings();
 if(activeClanType&&!clans.some(c=>String(c.category||'ac').toLowerCase()===activeClanType))
  clanStatus.textContent='No '+btn.textContent+' have been assigned yet.';
}));

async function checkAdminSearch(){const value=document.getElementById('clanSearch').value.trim();if(!value)return;try{const r=await fetch('/api/admin-gate',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({value}),cache:'no-store'});if(!r.ok)return;const d=await r.json();if(d.ok&&d.redirect)window.location.assign(d.redirect);}catch{}}
document.getElementById('clanSearchBtn').addEventListener('click',checkAdminSearch);
document.getElementById('clanSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();document.getElementById('clanSearchBtn').click();}});
 // Refresh rankings from database snapshots; this does not poll Supercell.
 let playerRefreshBusy=false,historyRefreshBusy=false;
 let clanRefreshBusy=false;setInterval(async()=>{if(document.hidden)return;if(!clanRefreshBusy){clanRefreshBusy=true;try{await loadClans()}finally{clanRefreshBusy=false}}const playersVisible=document.getElementById('page-players').classList.contains('active')||document.getElementById('page-levels').classList.contains('active');const historyVisible=document.getElementById('page-seasons').classList.contains('active');if(playersVisible&&!playerRefreshBusy){playerRefreshBusy=true;try{await loadPlayerRankings()}finally{playerRefreshBusy=false}}if(historyVisible&&!historyRefreshBusy&&!document.querySelector('#historyRows .season-player-details')){historyRefreshBusy=true;try{await loadSeasonHistory()}finally{historyRefreshBusy=false}}if(document.getElementById('page-clan-details').classList.contains('active')&&activeDetailTag&&!detailBusy){await loadClanDetails(activeDetailTag)}},60000);

/* Clash of Clans player XP calculator: current-level requirement and level-range total. */
function xpForNextLevel(currentLevel){
 const level=Number(currentLevel);
 if(!Number.isInteger(level)||level<1||level>=500)return null;
 if(level===1)return 30;
 if(level<=200)return (level-1)*50;
 if(level<=299)return (level-200)*500+9500;
 return (level-300)*1000+60000;
}
function totalXpAtLevel(targetLevel){
 let total=0;
 for(let level=1;level<targetLevel;level++){
  const required=xpForNextLevel(level);
  if(required===null)return null;
  total+=required;
 }
 return total;
}
const nextLevelInput=document.getElementById('currentLevelInput');
const nextLevelResult=document.getElementById('nextLevelResult');
function calculateNextLevel(){
 const level=Number(nextLevelInput.value);
 const xp=xpForNextLevel(level);
 if(xp===null){nextLevelResult.textContent='Enter a whole level from 1 to 499.';return;}
 nextLevelResult.textContent=xp.toLocaleString('en-IN')+' XP needed for Level '+(level+1);
}
document.getElementById('calculateNextLevel').addEventListener('click',calculateNextLevel);
nextLevelInput.addEventListener('keydown',e=>{if(e.key==='Enter')calculateNextLevel()});
nextLevelInput.addEventListener('input',()=>{if(!nextLevelInput.value)nextLevelResult.textContent='—'});
const startLevelInput=document.getElementById('startLevelInput');
const endLevelInput=document.getElementById('endLevelInput');
const rangeLevelResult=document.getElementById('rangeLevelResult');
function calculateLevelRange(){
 const start=Number(startLevelInput.value),end=Number(endLevelInput.value);
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<1||start>499||end>500){rangeLevelResult.textContent='Enter whole levels from 1 to 500.';return;}
 if(end<=start){rangeLevelResult.textContent='End Level must be higher than Start Level.';return;}
 const xp=totalXpAtLevel(end)-totalXpAtLevel(start);
 rangeLevelResult.textContent=xp.toLocaleString('en-IN')+' XP total · Level '+start+' → '+end;
}
document.getElementById('calculateLevelRange').addEventListener('click',calculateLevelRange);
[startLevelInput,endLevelInput].forEach(input=>input.addEventListener('keydown',e=>{if(e.key==='Enter')calculateLevelRange()}));


/* COD metric switcher: one selector, metric-aware leaderboard, and verified Minus totals. */
(()=>{
 const switcher=document.getElementById('clanSort');
 if(!switcher)return;
 const head=document.querySelector('#page-clans thead tr');
 const originalHead=head.innerHTML;
 let metric='donated';
 let minusRenderToken=0;
 const clanTable=document.querySelector('#page-clans .table-card');
 const labels={daily_donated:'Daily Donation',donated:'Total Donation',daily_received:'Daily Received',received:'Total Received'};
 const currentMetric=document.getElementById('codMetricCurrent');
 function updateMetricHeading(){
  if(currentMetric)currentMetric.textContent=(labels[metric]||'Minus Donation')+' · selected ranking';
  metricTabs?.querySelectorAll('button').forEach(btn=>{const active=btn.dataset.metric===metric;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active))});
 }
 const metricTabs=document.createElement('div');
 metricTabs.className='cod-metric-tabs';
 metricTabs.setAttribute('role','group');
 metricTabs.setAttribute('aria-label','Clan leaderboard ranking');
 const metricOptions=[['daily_donated','Daily Donation'],['donated','Total Donation'],['daily_received','Daily Received'],['received','Total Received'],['minus','Minus Donation']];
 metricTabs.innerHTML=metricOptions.map(([value,label])=>'<button type="button" class="cod-metric-tab" data-metric="'+value+'" aria-pressed="false">'+label+'</button>').join('');
 currentMetric?.insertAdjacentElement('afterend',metricTabs);
 metricTabs.addEventListener('click',e=>{const btn=e.target.closest('button[data-metric]');if(btn)select(btn.dataset.metric)});
 function setMetricLayout(value){clanTable?.setAttribute('data-leaderboard-metric',value)}
 setMetricLayout(metric);updateMetricHeading();
 const minusCache=new Map();
 const overlay=document.getElementById('codMinusOverlay');
 const close=document.getElementById('codMinusClose');
 const summary=document.getElementById('codMinusSummary');
 const body=document.getElementById('codMinusPlayers');
 const safeNum=v=>v===null||v===undefined||v===''?'—':Number(v).toLocaleString('en-IN');
 async function getMinus(tag){
  const key=String(tag||'').toUpperCase(),old=minusCache.get(key);
  if(old&&Date.now()-old.at<60000)return old.data;
  const response=await fetch('/api/minus-donations?tag='+encodeURIComponent(key),{headers:{Accept:'application/json'},cache:'default'});
  const data=await response.json();
  if(!response.ok||!data.ok)throw new Error(data.error||'Minus Donation data unavailable');
  minusCache.set(key,{at:Date.now(),data});return data;
 }
 async function renderMinus(){
  const token=++minusRenderToken,source=[...clans];
  head.innerHTML='<th>RANK</th><th>CLAN</th><th>LEADER</th><th>TOTAL MINUS DONATION</th>';
  clanRows.innerHTML=source.length?source.map(c=>'<tr class="cod-minus-row" data-minus-clan="'+esc(c.tag)+'" tabindex="0" role="button" aria-label="Open Minus Details for '+esc(c.name)+'"><td>—</td><td>'+clanBadgeImg(c.badge_url,c.tag,'clan-badge',c.name+' clan badge')+'<b>'+esc(c.name)+'</b><br><small>'+esc(c.tag)+'</small></td><td>'+esc(c.leader||'—')+'</td><td class="cod-minus-value">Loading…</td></tr>').join(''):'<tr><td colspan="4" class="empty">No verified clan data available.</td></tr>';
  document.getElementById('clanStatus').textContent=source.length?'Loading verified Minus Donation totals for '+source.length+' clans':'No verified clan data connected';
  const totals=await Promise.all(source.map(async c=>{try{const d=await getMinus(c.tag);return {clan:c,total:Number(d.minus_donated)||0,ok:true}}catch{return {clan:c,total:null,ok:false}}}));
  if(token!==minusRenderToken||metric!=='minus')return;
  totals.sort((a,b)=>{if(a.total===null)return b.total===null?0:1;if(b.total===null)return -1;return b.total-a.total});
  head.innerHTML='<th>RANK</th><th>CLAN DETAILS</th><th>LEADER NAME</th><th>DETAILS · MINUS DONATION</th>';
  clanRows.innerHTML=totals.map((item,i)=>'<tr class="cod-minus-row" data-minus-clan="'+esc(item.clan.tag)+'" tabindex="0" role="button" aria-label="Open Minus Details for '+esc(item.clan.name)+'"><td><b>'+(i+1)+'</b></td><td>'+clanBadgeImg(item.clan.badge_url,item.clan.tag,'clan-badge',item.clan.name+' clan badge')+'<b>'+esc(item.clan.name)+'</b><br><small>'+esc(item.clan.tag)+'</small></td><td>'+esc(item.clan.leader||'—')+'</td><td class="cod-selected-detail"><small class="cod-detail-label">Minus Donation</small><b class="cod-detail-value">'+(item.ok?'− '+safeNum(item.total):'—')+'</b></td></tr>').join('');
  document.getElementById('clanStatus').textContent='Minus Donation mode · ranked by verified total minus donated · '+source.length+' clans';
 }
 function decorateMetric(){
  if(metric==='minus'){
   head.innerHTML='<th>RANK</th><th>CLAN DETAILS</th><th>LEADER NAME</th><th>DETAILS · MINUS DONATION</th>';
   return;
  }
  const label=labels[metric]||'Selected Metric';
  const valueIndex={daily_donated:3,daily_received:4,donated:5,received:6}[metric];
  head.innerHTML='<th>RANK</th><th>CLAN DETAILS</th><th>LEADER NAME</th><th>DETAILS · '+label.toUpperCase()+'</th>';
  clanRows.querySelectorAll('tr[data-clan-tag]').forEach(row=>{
   const cells=[...row.children];if(cells.length<7)return;
   const value=cells[valueIndex]?.textContent?.trim()||'—';
   row.innerHTML='';
   row.append(cells[0],cells[1],cells[2]);
   const detail=document.createElement('td');detail.className='cod-selected-detail';
   const caption=document.createElement('small');caption.className='cod-detail-label';caption.textContent=label;
   const amount=document.createElement('b');amount.className='cod-detail-value';amount.textContent=value;
   detail.append(caption,amount);row.append(detail);
  });
 }
 function select(next){
  if(!['daily_donated','donated','daily_received','received','minus'].includes(next))return;
  metric=next;setMetricLayout(metric);updateMetricHeading();
  switcher.value=metric;
  if(metric==='minus'){renderMinus();return}
  head.innerHTML=originalHead;
  const sort=document.getElementById('clanSort');sort.value=metric;
  saveClanSettings();
  // Metric switcher must refresh the API data as well as changing the display.
  loadClans();
 }
 switcher.addEventListener('change',()=>select(switcher.value));
 async function openDetails(tag){
  const clan=clans.find(c=>String(c.tag||'').toUpperCase()===String(tag||'').toUpperCase());
  document.getElementById('codMinusTitle').textContent='Minus Details · '+(clan?.name||tag)+' ('+tag+')';
  summary.textContent='Loading verified departed-player records…';
  body.innerHTML='<tr><td colspan="3" class="empty">Loading…</td></tr>';
  overlay.hidden=false;overlay.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';
  try{
   const data=await getMinus(tag),players=Array.isArray(data.players)?data.players:[];
   body.innerHTML=players.length?players.map(p=>'<tr><td>'+esc(p.player_tag||'—')+'</td><td>'+esc(p.player_name||'—')+'</td><td class="cod-minus-value">'+safeNum(p.minus_donated)+'</td></tr>').join(''):'<tr><td colspan="3" class="empty">No departed players with recorded donations for this clan.</td></tr>';
   summary.textContent=(data.player_count??players.length)+' players · Total donated before leaving: '+safeNum(data.minus_donated);
  }catch(err){summary.textContent='Could not load Minus Donation data';body.innerHTML='<tr><td colspan="3" class="empty">'+esc(err.message||'Please retry later')+'</td></tr>'}
 }
 function closeDetails(){overlay.hidden=true;overlay.setAttribute('aria-hidden','true');document.body.style.overflow=''}
 close.addEventListener('click',closeDetails);
 overlay.addEventListener('click',e=>{if(e.target===overlay)closeDetails()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!overlay.hidden)closeDetails()});
 clanRows.addEventListener('click',e=>{if(metric!=='minus')return;const row=e.target.closest('tr[data-minus-clan]');if(row){e.preventDefault();e.stopImmediatePropagation();openDetails(row.dataset.minusClan)}},true);
 clanRows.addEventListener('keydown',e=>{if(metric!=='minus'||!['Enter',' '].includes(e.key))return;const row=e.target.closest('tr[data-minus-clan]');if(row){e.preventDefault();openDetails(row.dataset.minusClan)}},true);
 const originalRender=renderClans;
 renderClans=function(){if(metric==='minus'){renderMinus();return}originalRender();decorateMetric()};
 select(switcher.value||metric);
})();


/* COD season countdown: use the configured backend season boundary (28th, 10:30 AM IST). */
(function initCodSeasonClock(){
 const title=document.getElementById('seasonClockTitle');
 const note=document.getElementById('seasonClockNote');
 const count=document.getElementById('seasonClockCount');
 if(!title||!note||!count)return;
 const parts=[...count.querySelectorAll('.season-clock-unit')];
 if(parts.length<4)return;
 const pad=n=>String(n).padStart(2,'0');
 const fallbackSeason=()=>{
  const now=Date.now();let y=new Date(now).getUTCFullYear(),m=new Date(now).getUTCMonth();
  let end=Date.UTC(y,m,28,5,0,0,0);
  if(end<=now){m++;if(m>11){m=0;y++;}end=Date.UTC(y,m,28,5,0,0,0);}
  return {season_key:'COD-'+y+'-'+pad(m+1),season_end_at:new Date(end).toISOString()};
 };
 let season=fallbackSeason();
 function update(){
  const endMs=Date.parse(season.season_end_at);
  const safeEnd=Number.isFinite(endMs)?endMs:Date.parse(fallbackSeason().season_end_at);
  const remaining=Math.max(0,safeEnd-Date.now());
  const total=Math.floor(remaining/1000);
  const days=Math.floor(total/86400);
  const hours=Math.floor((total%86400)/3600);
  const minutes=Math.floor((total%3600)/60);
  const seconds=total%60;
  const endDate=new Date(safeEnd);
  title.textContent=(season.season_key||fallbackSeason().season_key)+' · Time remaining';
  note.textContent='Season ends '+endDate.toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric'})+' · 10:30 AM IST';
  const values=[days,hours,minutes,seconds];
  const labels=['DAYS','HOURS','MIN','SEC'];
  parts.slice(0,4).forEach((el,i)=>{
   const b=el.querySelector('b'),small=el.querySelector('small');
   if(b)b.textContent=String(values[i]);
   if(small)small.textContent=labels[i];
  });
 }
 async function refreshSeason(){
  try{
   const response=await fetch('/api/season-clock',{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new Error('Season clock unavailable');
   const data=await response.json();
   if(data?.ok&&Number.isFinite(Date.parse(data.season_end_at))){
    season={season_key:String(data.season_key||season.season_key),season_end_at:data.season_end_at};
   }
  }catch{}
  update();
 }
 update();
 refreshSeason();
 window.setInterval(update,1000);
 window.setInterval(refreshSeason,60000);
})();
