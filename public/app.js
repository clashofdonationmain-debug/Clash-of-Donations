/* Keep normal mobile layout; use approved full desktop layout in Android Chrome Desktop Site. */
(function(){
 const root=document.documentElement;
 const getPhoneProfile=()=>{
  const ua=String(navigator.userAgent||'');
  const dpr=Math.max(1,Number(window.devicePixelRatio)||1);
  const sw=Number(screen.width)||innerWidth||980,sh=Number(screen.height)||innerHeight||980;
  const shortSide=Math.min(sw,sh),longSide=Math.max(sw,sh);
  const physicalScale=shortSide>700&&dpr>=2?dpr:1;
  const cssShort=shortSide/physicalScale,cssLong=longSide/physicalScale;
  const mobileUA=/(Android.*Mobile|iPhone|iPod|Windows Phone)/i.test(ua);
  const androidDesktopSite=/Android/i.test(ua)&&(Number(window.innerWidth)||0)>760;
  return {phone:!androidDesktopSite&&(mobileUA||(cssShort<=600&&cssLong<=1300)),desktopSite:androidDesktopSite,landscape:sw>sh,cssShort,cssLong};
 };
 const apply=()=>{
  const profile=getPhoneProfile();
  root.classList.toggle('cod-android-desktop-site',profile.desktopSite);
  root.classList.toggle('cod-mobile-breakdown',profile.phone);
  root.classList.toggle('cod-compact-touch',profile.phone);
  root.classList.toggle('cod-force-phone-layout',profile.phone);
  if(profile.desktopSite){
   root.classList.remove('cod-desktop-emulated-phone');
   root.style.removeProperty('width');root.style.removeProperty('max-width');
   root.style.removeProperty('margin-left');root.style.removeProperty('margin-right');
   root.style.removeProperty('zoom');
   const vp=document.querySelector('meta[name="viewport"]');
   if(vp&&vp.getAttribute('content')!=='width=1280,initial-scale=1,viewport-fit=cover')vp.setAttribute('content','width=1280,initial-scale=1,viewport-fit=cover');
   return;
  }
  if(!profile.phone)return;
  const viewport=document.querySelector('meta[name="viewport"]');
  if(!viewport)return;
  const currentWidth=Number(window.innerWidth)||0;
  const phoneWidth=profile.landscape?Math.min(700,Math.round(profile.cssLong)):Math.round(profile.cssShort);
  const content=currentWidth>760
   ?'width='+Math.max(320,phoneWidth)+',initial-scale=1,viewport-fit=cover'
   :'width=device-width,initial-scale=1,viewport-fit=cover';
  if(viewport.getAttribute('content')!==content)viewport.setAttribute('content',content);
 };
 apply();
 window.addEventListener('resize',apply,{passive:true});
 window.addEventListener('orientationchange',()=>setTimeout(apply,80),{passive:true});
})();
/* Register the local official-league image cache. */
if('serviceWorker' in navigator){
 window.addEventListener('load',()=>navigator.serviceWorker.register('/league-badges-sw.js',{updateViaCache:'none'}).then(reg=>reg.update()).catch(()=>{}),{once:true});
}

/* COD theme preference: dark by default; persist the selected theme only when the existing Remember Settings option is enabled. */
(function(){
 const KEY='cod:theme:v4';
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
 const KEY='cod:theme:v4';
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

const pages=['clans','clan-details','minus-panel','players','levels','player-details','profile-collection','seasons','tools'];
let playerRankingsLoaded=false,playerInitialLoadBusy=false,seasonHistoryLoaded=false,seasonInitialLoadBusy=false;const titles={clans:['Clan Leaderboard','Explore verified clans and compare donation performance worldwide.'],players:['Top Donation Players','Find top donors across approved and tracked clans.'],levels:['Highest Level Players','Browse verified player levels across approved clans.'],'player-details':['Player Details','Search any Clash of Clans player by tag to view the official profile.'],'profile-collection':['Player Collection','Official player collection data.'],seasons:['Season History','Explore historical clan rankings collected after approval.'],tools:['XP Calculator','Calculate the XP needed for your next level or a level range.'],'clan-details':['Clan Details','Verified clan profile and player donation breakdown.'],'minus-panel':['Minus Donation','Players ranked by donations recorded when they left this clan.']};function showPage(name,options={}){if(!pages.includes(name))return;if(!options.fromHistory){const routeTag=options.tag||'';const routeSection=options.section||'';const params=new URLSearchParams();if(routeTag)params.set('tag',routeTag);if(routeSection)params.set('section',routeSection);const query=params.toString();const hash='#'+name+(query?'?'+query:'');history.pushState({codPage:name,tag:routeTag,section:routeSection},'',hash);}const detail=name==='clan-details'||name==='minus-panel';document.body.classList.toggle('page-clans-active',name==='clans');const compactSeasonClock=document.getElementById('seasonClock');if(compactSeasonClock){const showSeasonClock=name==='clans';if(showSeasonClock)compactSeasonClock.removeAttribute('hidden');else compactSeasonClock.setAttribute('hidden','');compactSeasonClock.style.display=showSeasonClock?'flex':'none';}document.body.classList.toggle('api-state-hidden',name!=='clans');const apiStateEl=document.querySelector('.api-state');if(apiStateEl){apiStateEl.hidden=name!=='clans';apiStateEl.style.display=name==='clans'?'flex':'none';}document.body.classList.toggle('clan-details-open',detail);document.body.classList.toggle('detail-page-open',detail||name==='player-details');pages.forEach(p=>document.getElementById('page-'+p).classList.toggle('active',p===name));document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.page===(detail?'clans':name)));const titleName=name==='minus-panel'?'minus-panel':(detail?'clan-details':name);document.getElementById('pageTitle').innerHTML=titles[titleName][0].replace('Leaderboard','<em>Leaderboard</em>').replace('Players','<em>Players</em>').replace('History','<em>History</em>').replace('Calculator','<em>Calculator</em>');const pageDescription=document.getElementById('pageDesc');if(pageDescription)pageDescription.textContent=titles[titleName][1];if(!options.preserveScroll)window.scrollTo({top:0,behavior:'instant'});document.getElementById('mainNav').classList.remove('open');document.getElementById('quickPop').classList.remove('open');if(name==='players'||name==='levels'){if(playerRankingsLoaded)renderPlayerRankings();if(!playerInitialLoadBusy){playerInitialLoadBusy=true;loadPlayerRankings().finally(()=>{playerInitialLoadBusy=false;});}}if(name==='minus-panel'&&options.tag)loadMinusPanel(options.tag,true);if(name==='seasons'&&!seasonHistoryLoaded&&!seasonInitialLoadBusy){seasonInitialLoadBusy=true;loadSeasonHistory().finally(()=>{seasonInitialLoadBusy=false;});}}
let playerReturnPage='clans';const initialHash=location.hash.slice(1);const initialPagePart=initialHash.split('?')[0];const initialPage=pages.includes(initialPagePart)?initialPagePart:'clans';const initialParams=new URLSearchParams(initialHash.split('?')[1]||'');const initialRouteTag=initialParams.get('tag')||'';const initialRouteSection=initialParams.get('section')||'';history.replaceState({codPage:initialPage,tag:initialRouteTag,section:initialRouteSection},'','#'+initialPage+(initialParams.toString()?'?'+initialParams.toString():''));window.addEventListener('popstate',event=>{const hash=location.hash.slice(1),part=hash.split('?')[0],params=new URLSearchParams(hash.split('?')[1]||''),next=event.state?.codPage||(pages.includes(part)?part:'clans'),tag=event.state?.tag||params.get('tag')||'',section=event.state?.section||params.get('section')||'';showPage(next,{fromHistory:true});restoreRouteDetails(next,tag,section);});
// Run route initialization only after the whole app script has initialized its state.
setTimeout(()=>{if(initialPage!=='clans')showPage(initialPage,{fromHistory:true});else{document.body.classList.add('page-clans-active');const compactSeasonClock=document.getElementById('seasonClock');if(compactSeasonClock){compactSeasonClock.removeAttribute('hidden');compactSeasonClock.style.display='flex';}}if(initialPage==='profile-collection'||initialPage==='minus-panel'||initialPage==='clan-details')restoreRouteDetails(initialPage,initialRouteTag,initialRouteSection);},0);document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>{const current=document.querySelector('.page.active');if(b.dataset.page==='player-details'&&current&&current.id!=='page-player-details')playerReturnPage=current.id.replace('page-','');showPage(b.dataset.page);}));document.getElementById('navToggle').addEventListener('click',()=>{const menu=document.getElementById('quickPop');const opened=menu.classList.toggle('open');document.getElementById('navToggle').setAttribute('aria-expanded',String(opened));});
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
const apiState=document.querySelector('.api-state span'),clanRows=document.getElementById('clanRows'),clanStatus=document.getElementById('clanStatus');const CLAN_DATA_CACHE_KEY='cod:last-successful-clans:v1';let clans=[];let bannedClans=[];let clansAreStale=false;try{const saved=JSON.parse(localStorage.getItem(CLAN_DATA_CACHE_KEY)||'null');if(saved&&Array.isArray(saved.clans)&&saved.clans.length){clans=saved.clans;bannedClans=Array.isArray(saved.banned)?saved.banned:[];clansAreStale=true;}}catch{};let showingBanned=false;let activeClanType='';let activeCountry='';function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}const clanBadgeRetryTimers=new WeakMap();const clanBadgeRetryCounts=new WeakMap();function configureClanBadge(img,url,tag){if(!img)return;const rawDirect=String(url||'').trim();const direct=rawDirect.replace('/badges/200/','/badges/70/').replace('/badges/512/','/badges/70/');img.dataset.codDirect=/^https:\/\/api-assets\.clashofclans\.com\/badges\/70\/[A-Za-z0-9_-]+\.png$/.test(direct)?direct:'';const cleanTag=String(tag||'').trim();img.dataset.codProxy=cleanTag?'/api/clan-badge?tag='+encodeURIComponent(cleanTag):'';const first=img.dataset.codDirect||img.dataset.codProxy||'/clan-badge-fallback.svg';img.dataset.codStage=first==='/clan-badge-fallback.svg'?'2':(img.dataset.codDirect?'0':'1');img.dataset.codBadge='1';img.dataset.codRetrying='';const timer=clanBadgeRetryTimers.get(img);if(timer)clearTimeout(timer);clanBadgeRetryTimers.delete(img);clanBadgeRetryCounts.set(img,0);img.src=first;}function clanBadgeImg(url,tag,cls='clan-badge',label='Clan badge'){const rawDirect=String(url||'').trim();const direct=rawDirect.replace('/badges/200/','/badges/70/').replace('/badges/512/','/badges/70/');const safeDirect=/^https:\/\/api-assets\.clashofclans\.com\/badges\/70\/[A-Za-z0-9_-]+\.png$/.test(direct)?direct:'';const cleanTag=String(tag||'').trim();const proxy=cleanTag?'/api/clan-badge?tag='+encodeURIComponent(cleanTag):'';const src=safeDirect||proxy||'/clan-badge-fallback.svg';return '<img class="'+esc(cls)+'" data-cod-badge="1" data-cod-direct="'+esc(safeDirect)+'" data-cod-proxy="'+esc(proxy)+'" data-cod-stage="'+(safeDirect?'0':(proxy?'1':'2'))+'" src="'+esc(src)+'" alt="'+esc(label)+'" loading="lazy" decoding="async">';}function retryClanBadge(img){if(!img||!img.isConnected)return;const count=(clanBadgeRetryCounts.get(img)||0)+1;clanBadgeRetryCounts.set(img,count);const delay=Math.min(30000,4000*Math.pow(2,Math.min(count-1,3)));const timer=setTimeout(()=>{if(!img.isConnected)return;const next=img.dataset.codDirect||img.dataset.codProxy||'/clan-badge-fallback.svg';img.dataset.codStage=img.dataset.codDirect?'0':(img.dataset.codProxy?'1':'2');img.dataset.codRetrying='1';img.src=next;},delay);clanBadgeRetryTimers.set(img,timer);}document.addEventListener('error',function(e){const img=e.target;if(!(img instanceof HTMLImageElement)||img.dataset.codBadge!=='1')return;const stage=Number(img.dataset.codStage||0);if(stage===0&&img.dataset.codProxy){img.dataset.codStage='1';img.src=img.dataset.codProxy;return;}if(stage<2){img.dataset.codStage='2';img.src='/clan-badge-fallback.svg';return;}return;},true);document.addEventListener('load',function(e){const img=e.target;if(!(img instanceof HTMLImageElement)||img.dataset.codBadge!=='1')return;const timer=clanBadgeRetryTimers.get(img);if(timer){clearTimeout(timer);clanBadgeRetryTimers.delete(img);}if(img.dataset.codStage==='2'){clanBadgeRetryCounts.set(img,0);img.dataset.codRetrying='';}else{clanBadgeRetryCounts.set(img,0);img.dataset.codRetrying='';}},true);function num(v){return v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('de-DE') }function timeLabel(v){if(!v)return 'not available';const d=new Date(v);return Number.isNaN(d.getTime())?'not available':d.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:true})+' IST'}let latestClanSnapshotAt=null;let lastClanCheckAt=null;function relativeTimeLabel(v){if(!v)return 'time unavailable';const ms=Date.now()-new Date(v).getTime();if(!Number.isFinite(ms)||ms<0)return 'just now';const seconds=Math.floor(ms/1000);if(seconds<60)return seconds+' second'+(seconds===1?'':'s');const minutes=Math.floor(seconds/60);if(minutes<60)return minutes+' minute'+(minutes===1?'':'s');const hours=Math.floor(minutes/60);if(hours<24)return hours+' hour'+(hours===1?'':'s');const days=Math.floor(hours/24);return days+' day'+(days===1?'':'s')}function renderApiUpdateAge(){const age=document.getElementById('clanDataAge');const label=lastClanCheckAt?'Data updated · '+relativeTimeLabel(lastClanCheckAt)+' ago':'Data updated · waiting';if(apiState)apiState.textContent=label;if(age)age.textContent=label;}setInterval(renderApiUpdateAge,1000);function renderClans(){
 showingBanned=false;
 document.getElementById('bannedFilterBtn').classList.remove('active');
 let q=(document.getElementById('clanSearch').value+' '+document.getElementById('tagFilter').value).trim().toLowerCase();
 let list=clans.filter(c=>(String(c.name||'')+' '+String(c.tag||'')).toLowerCase().includes(q));
 if(activeCountry)list=list.filter(c=>String(c.country||c.countryName||c.location||'').toLowerCase()===activeCountry.toLowerCase());
 if(activeClanType)list=list.filter(c=>String(c.category||'ac').toLowerCase()===activeClanType);
 let filtersAutoCleared=false;
 if(!list.length&&clans.length&&(q||activeCountry||activeClanType)){
  document.getElementById('clanSearch').value='';
  document.getElementById('tagFilter').value='';
  activeCountry='';
  activeClanType='';
  document.querySelectorAll('.clan-type').forEach(btn=>btn.classList.remove('active'));
  list=[...clans];
  filtersAutoCleared=true;
  try{localStorage.removeItem(CLAN_SETTINGS_KEY)}catch{}
 }
 let sort=document.getElementById('clanSort').value;
 if(filtersAutoCleared&&sort==='minus_donated'){sort='donated';document.getElementById('clanSort').value='donated';}
 const minusMode=sort==='minus_donated';
 const daily=sort==='daily_donated'||sort==='daily_received';
 const primaryField=sort;
 if(minusMode)list=list.filter(c=>Math.abs(Number(c.minus_donated)||0)>0);
 list.sort((a,b)=>{
  const av=minusMode?Math.abs(Number(a.minus_donated)||0):a[primaryField];
  const bv=minusMode?Math.abs(Number(b.minus_donated)||0):b[primaryField];
  const am=av===null||av===undefined,bm=bv===null||bv===undefined;
  if(am!==bm)return am?1:-1;
  return (Number(bv)||0)-(Number(av)||0);
 });
 const donatedHeading=document.getElementById('clanMetricDonated');
 const receivedHeading=document.getElementById('clanMetricReceived');
 const receivedFirst=sort==='received'||sort==='daily_received';
 const donatedLabel=daily?'DAILY DONATED':'TOTAL DONATED';
 const receivedLabel=daily?'DAILY RECEIVED':'TOTAL RECEIVED';
 if(donatedHeading)donatedHeading.textContent=minusMode?'MINUS DONATION':(receivedFirst?receivedLabel:donatedLabel);
 if(receivedHeading)receivedHeading.textContent=minusMode?'':(receivedFirst?donatedLabel:receivedLabel);
 document.querySelector('#page-clans .table-card')?.classList.toggle('minus-mode',minusMode);
 const metricLabel=daily?'Daily':'Total';
 const metricCurrent=document.getElementById('codMetricCurrent');
 if(metricCurrent)metricCurrent.textContent=minusMode?'Minus Donation · clans ranked by departed-player donations':metricLabel+' Donation + '+metricLabel+' Received · sorted by '+(sort==='daily_received'?'Daily Received':sort==='received'?'Total Received':sort==='daily_donated'?'Daily Donation':'Total Donation');
 clanRows.innerHTML=list.length?list.map((c,i)=>{
  const donated=daily?c.daily_donated:c.donated;
  const received=daily?c.daily_received:c.received;
  const minus=Math.abs(Number(c.minus_donated)||0);const clanTotalDonation=Number(c.donated??c.total_donated??c.totalDonated??0)||0;
  const receivedFirst=sort==='received'||sort==='daily_received';
  const firstValue=receivedFirst?received:donated;
  const secondValue=receivedFirst?donated:received;
  const rankCell='<div class="cod-clan-rank"><b>'+(i+1)+'</b></div>';
  const clanCell='<div class="cod-clan-cell"><div class="cod-clan-identity">'+clanBadgeImg(c.badge_url,c.tag,'clan-badge',c.name+' clan badge')+(minusMode?'<button type="button" class="cod-clan-copy minus-clan-open" data-open-minus-panel="'+esc(c.tag)+'"><b>'+esc(c.name)+'</b><small>'+esc(c.tag)+'</small></button>':'<span class="cod-clan-copy"><b>'+esc(c.name)+'</b><small>'+esc(c.tag)+'</small></span>')+'</div></div>';
  const leaderCell='<div class="cod-clan-leader">'+esc(c.leader||'—')+'</div>';
  if(minusMode)return '<div class="clan-row" data-clan-tag="'+esc(c.tag)+'" tabindex="0" role="button" aria-label="Open '+esc(c.name)+' minus donation history">'+rankCell+clanCell+leaderCell+'<div class="cod-clan-value cod-minus-value"><span class="cod-minus-pill">-'+num(minus)+'</span></div><div class="cod-clan-value cod-minus-total">'+num(clanTotalDonation)+'</div></div>';
  return '<div class="clan-row" data-clan-tag="'+esc(c.tag)+'" tabindex="0" role="button" aria-label="Open '+esc(c.name)+' details">'+rankCell+clanCell+leaderCell+'<div class="cod-clan-value">'+num(firstValue)+'</div><div class="cod-clan-value">'+num(secondValue)+'</div></div>';
 }).join(''):'<div class="empty">No verified clan records found. Connect the official API to populate this ranking.</div>';
 clanStatus.textContent=list.length?(filtersAutoCleared?'Saved filters cleared · Showing all '+list.length+' verified clans':'Showing '+list.length+' verified clans'):(clans.length?'No clans match the selected filters':'No verified clan data connected');
 // Responsive layout is handled by the stylesheet; avoid inline table geometry
 // so desktop-site mode and narrow touch screens share one predictable layout.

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
  if(['daily_donated','daily_received','donated','received','minus_donated'].includes(saved.sort))sort.value=saved.sort;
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
let clansLoadPromise=null;async function loadClans(){if(clansLoadPromise)return clansLoadPromise;clansLoadPromise=(async()=>{if(clans.length){clansAreStale=true;latestClanSnapshotAt=clans.reduce((latest,c)=>!c.captured_at?latest:(!latest||new Date(c.captured_at)>new Date(latest)?c.captured_at:latest),null);renderApiUpdateAge();renderClans();if(apiState)apiState.textContent='Saved data · Refreshing in background…';}try{const r=await fetch('/api/clans',{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('API unavailable');const d=await r.json();if(!Array.isArray(d.clans))throw Error('Invalid clan response');lastClanCheckAt=new Date().toISOString();if(d.clans.length){clans=d.clans;bannedClans=Array.isArray(d.banned)?d.banned:bannedClans;clansAreStale=false;try{localStorage.setItem(CLAN_DATA_CACHE_KEY,JSON.stringify({clans,banned:bannedClans,savedAt:new Date().toISOString()}))}catch{};}else if(!clans.length){clans=[];bannedClans=Array.isArray(d.banned)?d.banned:[];clansAreStale=false;}const latestClanUpdate=clans.reduce((latest,c)=>!c.captured_at?latest:(!latest||new Date(c.captured_at)>new Date(latest)?c.captured_at:latest),null);latestClanSnapshotAt=latestClanUpdate;renderApiUpdateAge();if(!clans.length&&apiState)apiState.textContent=d.error||'Official API connection pending';renderClans()}catch{clansAreStale=clans.length>0;if(clans.length){latestClanSnapshotAt=clans.reduce((latest,c)=>!c.captured_at?latest:(!latest||new Date(c.captured_at)>new Date(latest)?c.captured_at:latest),null);renderApiUpdateAge();apiState.textContent='Connection issue · '+apiState.textContent}else if(apiState)apiState.textContent='Official data connection pending';renderClans()}finally{clansLoadPromise=null}})();return clansLoadPromise}
// Start the clan request immediately after the loader is defined, before optional page widgets initialize.
const startClanDataLoad=()=>{loadClans().catch(error=>{if(apiState)apiState.textContent='Clan data load failed';console.error('COD clan load failed:',error);});};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startClanDataLoad,{once:true});else startClanDataLoad();setTimeout(()=>{if(!clans.length)startClanDataLoad();},1800);
const addClanPanel=document.getElementById('addClanPanel');const clanTagInput=document.getElementById('newClanTag'),leaderTagInput=document.getElementById('leaderPlayerTag'),leaderTokenInput=document.getElementById('leaderApiToken'),submitClanBtn=document.getElementById('submitClanRequest'),verifyState=document.getElementById('verificationState'),clanTerms=document.getElementById('clanTerms');let clanVerified=false;let clanVerificationReceipt='';let requestMode='add';const clanRequestCategory=document.getElementById('clanRequestCategory');function setRequestMode(mode){requestMode=mode;clanVerified=false;document.getElementById('clanCategoryField').style.display=mode==='add'?'grid':'none';clanRequestCategory.required=mode==='add';document.getElementById('addMode').classList.toggle('active',mode==='add');document.getElementById('removeMode').classList.toggle('active',mode==='remove');document.querySelector('.add-clan-heading h3').textContent=mode==='add'?'Clan Registration':'Clan Removal Request';submitClanBtn.textContent=mode==='add'?'VERIFY & ADD CLAN':'VERIFY & REQUEST REMOVAL';document.getElementById('addClanNote').textContent=mode==='add'?'Registration requirements: Clan Level 10 or higher AND at least 100,000 total donations across current members. COD checks both against the official game API before sending any request to Admin. Your API token is verified by Supercell and is never stored.':'Only the current clan leader can request removal. The clan remains listed until COD Admin approves. Your API token is verified with Supercell and is never stored.';resetClanVerification();}document.getElementById('addMode').addEventListener('click',()=>setRequestMode('add'));document.getElementById('removeMode').addEventListener('click',()=>setRequestMode('remove'));function resetClanVerification(){clanVerified=false;clanVerificationReceipt='';submitClanBtn.textContent=requestMode==='remove'?'VERIFY & REQUEST REMOVAL':'VERIFY LEADER';submitClanBtn.disabled=!clanTerms.checked;verifyState.textContent='Not verified';verifyState.classList.remove('verified');}document.getElementById('addClanBtn').addEventListener('click',()=>{addClanPanel.hidden=!addClanPanel.hidden;document.getElementById('addClanResult').textContent='';if(!addClanPanel.hidden)addClanPanel.scrollIntoView({behavior:'smooth',block:'center'})});document.getElementById('closeAddClan').addEventListener('click',()=>addClanPanel.hidden=true);[clanTagInput,leaderTagInput,leaderTokenInput].forEach(el=>el.addEventListener('input',resetClanVerification));clanTerms.addEventListener('change',()=>{submitClanBtn.disabled=!clanTerms.checked&&!clanVerified;});async function verifyClan(showMessage=true){const out=document.getElementById('addClanResult');if(!clanTagInput.value.trim()||!leaderTagInput.value.trim()||!leaderTokenInput.value.trim()){out.textContent='Enter Clan Tag, Leader Player Tag and Leader API Token first.';return false;}submitClanBtn.disabled=true;verifyState.textContent='Checking with Supercell…';out.textContent='Verifying clan, current leader and API token…';try{const r=await fetch('/api/clan-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:requestMode==='remove'?'verify-remove':'verify',tag:clanTagInput.value,leader_player_tag:leaderTagInput.value,leader_api_token:leaderTokenInput.value}),signal:AbortSignal.timeout(35000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Verification failed.');clanVerified=true;clanVerificationReceipt=d.verification_token||'';verifyState.textContent='✓ Official player token verified';verifyState.classList.add('verified');submitClanBtn.disabled=false;submitClanBtn.textContent=requestMode==='remove'?'SUBMIT REMOVAL REQUEST':'SUBMIT CLAN REQUEST';out.textContent='Leader verified successfully. Now tap SUBMIT CLAN REQUEST to send it to COD Admin.';return true;}catch(err){resetClanVerification();out.textContent=err.message||'Verification failed. Check the details and try again.';return false;}finally{}}document.getElementById('addClanPanel').addEventListener('submit',async e=>{e.preventDefault();const out=document.getElementById('addClanResult');if(!clanTerms.checked){out.textContent='Please accept the terms and conditions first.';return;}if(!clanVerified){const verified=await verifyClan();if(!verified)return;}if(!clanVerificationReceipt){resetClanVerification();out.textContent='Verification expired. Please verify again.';return;}submitClanBtn.disabled=true;out.textContent='Sending request to COD Admin…';try{const r=await fetch('/api/clan-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:requestMode==='remove'?'remove':'submit',tag:clanTagInput.value,leader_player_tag:leaderTagInput.value,category:clanRequestCategory.value,verification_token:clanVerificationReceipt}),signal:AbortSignal.timeout(35000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Request could not be submitted.');out.textContent=d.message||(requestMode==='remove'?'Clan removal request submitted for admin review.':'Clan request saved successfully and sent to COD Admin Panel.');e.target.reset();leaderTokenInput.value='';clanTerms.checked=false;resetClanVerification();}catch(err){out.textContent=err.message||'Request service is unavailable. Please try again later.';submitClanBtn.disabled=false;}});document.getElementById('bannedFilterBtn').addEventListener('click',()=>{showingBanned=!showingBanned;document.getElementById('bannedFilterBtn').classList.toggle('active',showingBanned);if(!showingBanned){renderClans();return;}const list=bannedClans;clanRows.innerHTML=list.length?list.map((c,i)=>'<div class="clan-row cod-banned-row"><div class="cod-clan-rank"><b>—</b></div><div class="cod-clan-cell"><div class="cod-clan-identity">'+clanBadgeImg(c.badge_url,c.tag,'clan-badge',c.name+' clan badge')+'<span class="cod-clan-copy"><b>'+esc(c.name||'Removed Clan')+'</b><small>'+esc(c.tag)+'</small></span></div></div><div class="cod-clan-leader">Removed by COD Admin</div><div class="cod-clan-value">—</div><div class="cod-clan-value">—</div></div>').join(''):'<div class="empty">No clans have been removed by Admin.</div>';clanStatus.textContent=list.length?list.length+' removed clans · Clan Tags shown':'No removed clans';});
/* Minus Donation detail navigation: capture taps before nested clan controls can intercept them. */
document.addEventListener('click',e=>{
 const minusButton=e.target.closest('#clanRows [data-open-minus-panel]');
 const row=e.target.closest('#clanRows .clan-row[data-clan-tag]');
 if(minusButton){
  e.preventDefault();e.stopPropagation();
  const tag=String(minusButton.dataset.openMinusPanel||'').trim();
  if(tag)openMinusPanel(tag);
  return;
 }
 if(row&&document.querySelector('#page-clans .table-card')?.classList.contains('minus-mode')){
  e.preventDefault();e.stopPropagation();
  const tag=String(row.dataset.clanTag||'').trim();
  if(tag)openMinusPanel(tag);
 }
},true);
document.getElementById('clanRows').addEventListener('click',e=>{
 const row=e.target.closest('.clan-row[data-clan-tag]');
 if(row&&!document.querySelector('#page-clans .table-card')?.classList.contains('minus-mode'))openClanDetails(row.dataset.clanTag);
});
document.getElementById('clanRows').addEventListener('keydown',e=>{
 const row=e.target.closest('.clan-row[data-clan-tag]');
 if(row&&(e.key==='Enter'||e.key===' ')){
  e.preventDefault();
  const tag=String(row.dataset.clanTag||'').trim();
  if(document.querySelector('#page-clans .table-card')?.classList.contains('minus-mode'))openMinusPanel(tag);
  else openClanDetails(tag);
 }
});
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
const DETAIL_RANK_MODE_KEY='cod:clan-detail-rank-mode:v1';const validDetailRankModes=['hourly','daily','total'];function getSavedDetailRankMode(){try{const saved=localStorage.getItem(DETAIL_RANK_MODE_KEY);return validDetailRankModes.includes(saved)?saved:'hourly';}catch{return 'hourly';}}function setDetailRankMode(mode,save=true){const selected=validDetailRankModes.includes(mode)?mode:'hourly';document.querySelectorAll('.player-rank-tab').forEach(btn=>{const active=btn.dataset.rankMode===selected;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active));});const labels=selected==='hourly'?['HOURLY DONATED','HOURLY RECEIVED']:selected==='daily'?['DAILY DONATED','DAILY RECEIVED']:['TOTAL DONATED','TOTAL RECEIVED'];const headers=document.querySelectorAll('#page-clan-details .detail-player-table thead th');if(headers.length>=5){headers[3].textContent=labels[0];headers[4].textContent=labels[1];}if(save){try{localStorage.setItem(DETAIL_RANK_MODE_KEY,selected);}catch{}}return selected;}setDetailRankMode(getSavedDetailRankMode(),false);document.querySelectorAll('.player-rank-tab').forEach(btn=>btn.addEventListener('click',()=>{setDetailRankMode(btn.dataset.rankMode,true);if(activeDetailData)renderClanDetailPlayers(activeDetailData);}));let activeDetailTag='';let activeDetailData=null;let detailBusy=false;let detailRequestId=0;const detailCache=new Map();const minusPanelCache=new Map();const minusPanelRequests=new Map();let minusPanelReturnScrollY=0;
function openMinusPanel(tag){const clan=clans.find(c=>String(c.tag||'').toUpperCase()===String(tag||'').toUpperCase());const title=document.getElementById('minusPanelClanName');const tagEl=document.getElementById('minusPanelClanTag');if(title)title.textContent=clan?.name||'Clan Minus Panel';if(tagEl)tagEl.textContent=clan?.tag||tag;minusPanelReturnScrollY=window.scrollY||0;showPage('minus-panel',{tag,preserveScroll:true});}
function renderMinusPanel(data,tag){
 const rows=document.getElementById('minusPanelRows'),status=document.getElementById('minusPanelStatus'),total=document.getElementById('minusPanelTotal');if(!rows)return;
 const clanName=document.getElementById('minusPanelClanName'),clanTag=document.getElementById('minusPanelClanTag');
 if(clanName)clanName.textContent=data.clan?.name||'Clan Minus Panel';
 if(clanTag)clanTag.textContent=data.clan?.tag||tag||'—';
 const players=Array.isArray(data.players)?[...data.players].sort((a,b)=>(Date.parse(b.left_at||'')||0)-(Date.parse(a.left_at||'')||0)):[];
 if(total)total.textContent='-'+num(data.minus_donated||0);
 rows.innerHTML=players.length?players.map(p=>'<tr><td data-label="PLAYER NAME"><span class="minus-player-name">'+esc(p.player_name||'Unknown Player')+'</span></td><td data-label="PLAYER TAG"><span class="minus-player-tag">'+esc(p.player_tag||'—')+'</span></td><td data-label="DONATION" class="cod-minus-value">-'+num(p.minus_donated)+'</td><td data-label="LEAVE TIME">'+esc(timeLabel(p.left_at))+'</td></tr>').join(''):'<tr><td colspan="4" class="empty">No players with donations found for this clan.</td></tr>';
 if(status)status.textContent=players.length+' donating players · newest leave first';
}
async function loadMinusPanel(tag,force=false){
 const rows=document.getElementById('minusPanelRows'),status=document.getElementById('minusPanelStatus'),total=document.getElementById('minusPanelTotal');if(!rows)return;
 const key=String(tag||'').toUpperCase(),cached=minusPanelCache.get(key),now=Date.now();
 if(cached){renderMinusPanel(cached.data,tag);if(status)status.textContent=(Array.isArray(cached.data.players)?cached.data.players.length:0)+' donating players · '+(now-cached.savedAt<30000?'recently updated':'refreshing in background');if(now-cached.savedAt<30000&&!force)return;}
 else{rows.innerHTML='<tr><td colspan="4" class="empty">Loading departed players…</td></tr>';if(status)status.textContent='Loading verified leave records…';if(total)total.textContent='—';}
 if(minusPanelRequests.has(key))return minusPanelRequests.get(key);
 const task=(async()=>{
  try{
   const response=await fetch('/api/minus-donations?tag='+encodeURIComponent(tag),{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)});
   const data=await response.json();if(!response.ok||!data.ok)throw new Error(data.error||'Could not load Minus Donation history');
   minusPanelCache.set(key,{data,savedAt:Date.now()});
   if(document.getElementById('page-minus-panel').classList.contains('active')&&String(document.getElementById('minusPanelClanTag')?.textContent||'').toUpperCase()===key)renderMinusPanel(data,tag);
  }catch(error){
   if(!cached&&document.getElementById('page-minus-panel').classList.contains('active')){rows.innerHTML='<tr><td colspan="4" class="empty">'+esc(error.message||'Minus Donation data unavailable')+'</td></tr>';if(status)status.textContent='Could not load Minus Donation data';}
  }finally{minusPanelRequests.delete(key);}
 })();
 minusPanelRequests.set(key,task);return task;
}
document.getElementById('minusPanelBack')?.addEventListener('click',()=>{showPage('clans',{preserveScroll:true});requestAnimationFrame(()=>window.scrollTo({top:minusPanelReturnScrollY,behavior:'auto'}));});
document.getElementById('minusPanelRows')?.addEventListener('click',e=>{const player=e.target.closest('[data-player-tag]');if(player)openPlayerProfile(player.dataset.playerTag);});
function openClanDetails(tag){const clean=String(tag||'').trim().replace(/^#/,'').toUpperCase();if(!clean)return;showPage('clan-details',{tag:clean});activeDetailTag=clean;loadClanDetails(clean,true)}
function openPlayerProfile(tag){const current=document.querySelector('.page.active');if(current&&current.id!=='page-player-details')playerReturnPage=current.id.replace('page-','');const input=document.getElementById('profileTagSearch');if(input)input.value=tag||'';showPage('player-details',{tag});if(tag)loadPlayerProfile(tag);}
async function restoreRouteDetails(name,tag,sectionId=''){
 if(name==='clan-details'&&tag){activeDetailTag=tag;detailCache.delete(tag);loadClanDetails(tag,true);return;}
 if(name==='minus-panel'&&tag){loadMinusPanel(tag,true);return;}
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
function renderClanDetailPlayers(data,preserveOrder=false){
 const rows=document.getElementById('detailPlayerRows');
 if(!rows)return;
 const players=Array.isArray(data?.players)?data.players.filter(p=>p&&typeof p==='object'&&!Array.isArray(p)):[];
 const mode=setDetailRankMode(getSavedDetailRankMode(),false);
 const val=v=>v===null||v===undefined?'—':num(v);
 const fields=mode==='hourly'?['hourly_donated','hourly_received']:mode==='daily'?['daily_donated','daily_received']:['total_donated','total_received'];
 const labels=['HOURLY DONATED','HOURLY RECEIVED','DAILY DONATED','DAILY RECEIVED','TOTAL DONATED','TOTAL RECEIVED'];
 const headers=document.querySelectorAll('#page-clan-details .detail-player-table thead th');if(headers.length>=9){labels.forEach((label,i)=>headers[i+3].textContent=label);}
 rows.dataset.mode=mode;
 const metric=p=>p[fields[0]];
 const previousOrder=preserveOrder?[...rows.querySelectorAll('.player-profile-link[data-player-tag]')].map(el=>String(el.dataset.playerTag||'').toUpperCase()):[];
 const orderIndex=new Map(previousOrder.map((tag,index)=>[tag,index]));
 const ranked=[...players].sort((a,b)=>{
  if(preserveOrder){
   const ai=orderIndex.has(String(a.player_tag||'').toUpperCase())?orderIndex.get(String(a.player_tag||'').toUpperCase()):Number.MAX_SAFE_INTEGER;
   const bi=orderIndex.has(String(b.player_tag||'').toUpperCase())?orderIndex.get(String(b.player_tag||'').toUpperCase()):Number.MAX_SAFE_INTEGER;
   if(ai!==bi)return ai-bi;
  }
  const av=metric(a),bv=metric(b),am=av===null||av===undefined,bm=bv===null||bv===undefined;
  if(am!==bm)return am?1:-1;
  return (Number(bv)||0)-(Number(av)||0)||((Number(b.total_donated)||0)-(Number(a.total_donated)||0));
 });
 const metricConfig=mode==='hourly'?['hourly_donated','hourly_received','HOURLY DONATED','HOURLY RECEIVED']:mode==='daily'?['daily_donated','daily_received','DAILY DONATED','DAILY RECEIVED']:['total_donated','total_received','TOTAL DONATED','TOTAL RECEIVED'];const header=document.querySelectorAll('#page-clan-details .detail-player-table thead th');if(header.length===5){header[3].textContent=metricConfig[2];header[4].textContent=metricConfig[3];}rows.innerHTML=ranked.length?ranked.map((p,i)=>'<tr class="cod-player-breakdown-row"><td class="cod-pb-rank" data-label="RANK" style="display:flex!important;align-items:center!important;justify-content:center!important;box-sizing:border-box!important;width:42px!important;min-width:42px!important;height:42px!important;min-height:42px!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;overflow:visible!important"><span class="player-rank-text" style="display:grid!important;place-items:center!important;box-sizing:border-box!important;width:38px!important;height:38px!important;min-width:38px!important;min-height:38px!important;border:2px solid #75c9ed!important;border-radius:50%!important;background:#0b3b55!important;color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;font-family:Arial,system-ui,sans-serif!important;font-size:12px!important;font-weight:900!important;line-height:1!important;letter-spacing:0!important;text-align:center!important;text-indent:0!important;white-space:nowrap!important;opacity:1!important;visibility:visible!important">#'+(i+1)+'</span></td><td class="cod-pb-xp" data-label="XP LEVEL"><span class="xp-level-badge">'+esc(p.exp_level??'—')+'</span></td><td class="cod-pb-player" data-label="PLAYER"><button type="button" class="player-profile-link" data-player-tag="'+esc(p.player_tag||'')+'">'+esc(p.player_name||'Unknown player')+'</button><small>'+esc(p.player_tag||'')+'</small>'+({leader:'<span class="cod-role-badge cod-role-leader">LEADER</span>',coLeader:'<span class="cod-role-badge cod-role-coleader">CO-LEADER</span>',elder:'<span class="cod-role-badge cod-role-elder">ELDER</span>',member:'<span class="cod-role-badge cod-role-member">MEMBER</span>'}[p.role]||'')+'</td><td class="cod-pb-donated" data-label="'+metricConfig[2]+'"><span class="donation-value">'+val(p[metricConfig[0]])+'</span></td><td class="cod-pb-received" data-label="'+metricConfig[3]+'"><span class="donation-value">'+val(p[metricConfig[1]])+'</span></td></tr>').join(''):'<tr><td colspan="5" class="empty">No verified player snapshots have been collected for this clan yet.</td></tr>';
 const status=document.getElementById('detailPlayerStatus');
 if(status){const roleInfo=data?.role_debug;status.textContent=players.length+' verified players · Roles '+(roleInfo?roleInfo.matched+'/'+players.length+' ('+roleInfo.source+')':'not reported')+' · Updated '+timeLabel(data?.updated_at||data?.clan?.captured_at||null)+' · — means a reliable period baseline is not available';}
 const note=document.getElementById('detailPeriodNote');
 if(note)note.textContent='Hourly reset every hour · Daily reset 10:30 AM IST · — = baseline unavailable';
}
const detailPromises=new Map();
// Restore deep-linked clan details only after the request registry exists.
restoreRouteDetails(initialPage,initialRouteTag);
function applyClanDetailPayload(data,tag){
 const detailRows=document.getElementById('detailPlayerRows');
 const preservePlayerOrder=!!(detailRows?.dataset.loaded==='1'&&activeDetailTag===String(tag||'').trim().toUpperCase());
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
 renderClanDetailPlayers(data,preservePlayerOrder);
 if(detailRows)detailRows.dataset.loaded='1';
}
async function loadClanDetails(tag,force=false){
 const clean=String(tag||'').trim().toUpperCase();
 if(!clean)return;
 if(detailPromises.has(clean))return detailPromises.get(clean);
 const requestId=++detailRequestId;
 activeDetailTag=clean;
 detailBusy=true;
 const rows=document.getElementById('detailPlayerRows');
 const cacheKey='cod:clan-detail:v8:'+clean;
 let cached=detailCache.get(clean)||null;
 if(!cached){
  try{const saved=JSON.parse(localStorage.getItem(cacheKey)||'null');if(saved?.data?.clan&&Array.isArray(saved.data.players)&&saved.data.players.length>0)cached=saved;}catch{}
 }
 if(cached?.data){
  try{applyClanDetailPayload(cached.data,clean);}catch(error){console.warn('COD cached clan detail invalid',error);cached=null;}
 }
 if(rows&&!cached?.data){rows.dataset.loaded='';rows.innerHTML='<tr><td colspan="5" class="empty">Loading verified clan player snapshots…</td></tr>';}
 const status=document.getElementById('detailPlayerStatus');
 if(status)status.textContent=cached?.data?'Showing saved verified clan data · Checking for updates…':'Loading clan details…';
 const task=(async()=>{
  try{
   if(!force&&cached?.data&&Array.isArray(cached.data.players)&&cached.data.players.length>0&&Date.now()-cached.at<90000)return;
   const response=await fetch('/api/clan-details?tag='+encodeURIComponent(clean.startsWith('#')?clean:'#'+clean)+'&build=20261228-v9',{cache:'default',headers:{Accept:'application/json'},signal:AbortSignal.timeout(18000)});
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
    if(rows)rows.innerHTML='<tr><td colspan="5" class="empty">'+esc(error?.message||'Could not load verified clan players.')+'</td></tr>';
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
document.getElementById('clanSearchBtn').addEventListener('click',renderClans);document.getElementById('clanSearch').addEventListener('input',renderClans);document.getElementById('tagFilter').addEventListener('input',renderClans);document.getElementById('clanSort').addEventListener('change',renderClans);document.getElementById('reloadClans').addEventListener('click',loadClans);const PLAYER_RANKING_CACHE_KEY='cod:player-rankings:v6';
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
  const response=await fetch('/api/player-rankings?build=20261228-v11',{cache:'default',headers:{Accept:'application/json'},signal:controller.signal});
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
document.getElementById('levelSearchBtn').addEventListener('click',()=>{levelRankingPage=1;renderPlayerRankings();});document.getElementById('levelSearch').addEventListener('input',()=>{levelRankingPage=1;renderPlayerRankings();});document.getElementById('playerSearchBtn').addEventListener('click',()=>{playerRankingPage=1;renderPlayerRankings();});document.getElementById('playerSearch').addEventListener('input',()=>{playerRankingPage=1;renderPlayerRankings();});document.getElementById('playerSort').addEventListener('change',()=>{playerRankingPage=1;renderPlayerRankings();});let historyData={seasons:[],records:[]};async function loadSeasonHistory(){const rows=document.getElementById('historyRows');try{const r=await fetch('/api/season-history',{cache:'no-store',signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'History unavailable');historyData=d;seasonHistoryLoaded=true;const seasonSelect=document.getElementById('historySeason');if(seasonSelect){const previous=seasonSelect.value;seasonSelect.innerHTML=historyData.seasons.length?historyData.seasons.map(s=>'<option value="'+esc(s)+'">'+esc(s)+'</option>').join(''):'<option value="" selected disabled>No completed seasons yet</option>';if(historyData.seasons.includes(previous))seasonSelect.value=previous;else if(historyData.seasons.length)seasonSelect.value=historyData.seasons[0];seasonSelect.disabled=!historyData.seasons.length;}const historySearch=document.getElementById('historySearch'),historySearchBtn=document.getElementById('historySearchBtn');if(historySearch)historySearch.disabled=!historyData.seasons.length;if(historySearchBtn)historySearchBtn.disabled=!historyData.seasons.length;renderSeasonHistory();}catch{rows.innerHTML='<tr><td colspan="5" class="empty">Could not load COD tracking history. Please refresh later.</td></tr>';}}function renderSeasonHistory(){const seasonSelect=document.getElementById('historySeason');const selected=seasonSelect?.value||historyData.seasons[0]||'';const q=document.getElementById('historySearch').value.trim().toLowerCase();const list=historyData.records.filter(x=>x.season_key===selected&&(!q||(x.name+' '+x.clan_tag).toLowerCase().includes(q))).sort((a,b)=>a.rank-b.rank);document.getElementById('historyRows').innerHTML=list.length?list.map(x=>'<tr class="season-card'+(x.is_current?' current-season-row':'')+'" data-current="'+String(x.is_current===true)+'" data-season="'+esc(x.season_key)+'" data-tag="'+esc(x.clan_tag)+'" tabindex="0" role="button" aria-expanded="false" aria-label="View top players for '+esc(x.name)+'"><td data-label="RANK"><span class="rank-chip">#'+num(x.rank)+'</span></td><td data-label="CLAN"><span class="season-clan">'+clanBadgeImg(x.clan_badge_url,x.clan_tag,'season-clan-badge',x.name+' clan badge')+'<span class="season-clan-copy"><b>'+esc(x.name)+'</b><small>'+esc(x.clan_tag)+'</small></span></span></td><td data-label="LEADER"><b class="season-leader">'+esc(x.leader)+'</b></td><td data-label="DONATED"><b class="season-metric donated">'+num(x.donated)+'</b></td><td data-label="RECEIVED"><b class="season-metric received">'+num(x.received)+'</b></td></tr>').join(''):'<tr class="season-empty-row"><td colspan="5" class="season-empty-state"><span class="season-empty-icon">◷</span><b>No completed season yet</b><span>'+esc(historyData.history_note||'The current COD season is still being tracked. Its history will appear after the final snapshot is verified.')+'</span></td></tr>';const historyStatus=document.querySelector('#page-seasons .table-title p');if(historyStatus)historyStatus.textContent=historyData.history_note||((historyData.season_status?.[selected]==='In progress'?'Current COD period · live verified totals':'Completed COD tracking-period records')+' · last snapshot '+timeLabel(historyData.updated_at));}
async function openSeasonPlayers(row){if(!row)return;const next=row.nextElementSibling;if(next&&next.classList.contains('season-player-details')){next.remove();row.setAttribute('aria-expanded','false');return;}document.querySelectorAll('#historyRows .season-player-details').forEach(el=>el.remove());document.querySelectorAll('#historyRows tr.season-card').forEach(el=>el.setAttribute('aria-expanded','false'));row.setAttribute('aria-expanded','true');const detail=document.createElement('tr');detail.className='season-player-details';detail.innerHTML='<td colspan="5"><div class="season-player-panel"><b>Top Donating Players</b><small>Loading verified player snapshots…</small><div class="season-player-loading">Loading…</div></div></td>';row.after(detail);try{const url='/api/season-players?season='+encodeURIComponent(row.dataset.season)+'&clan_tag='+encodeURIComponent(row.dataset.tag);const res=await fetch(url,{cache:'default'});const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'Could not load top donors');detail.innerHTML='<td colspan="5"><div class="season-player-panel"><b>Top 10 Players</b><small>'+esc(data.metric_label||'Season totals · Donations and Received')+'</small>'+(data.players&&data.players.length?'<ol>'+data.players.map((p,i)=>'<li><span><b>#'+(i+1)+' · '+esc(p.player_name)+'</b><small>'+esc(p.player_tag)+' · Level '+num(p.exp_level)+'</small></span><strong><span>Donated: '+num(p.donations)+'</span><span>Received: '+num(p.donations_received)+'</span></strong></li>').join('')+'</ol>':'<p>No player snapshots were recorded for this clan in this month.</p>')+'</div></td>';}catch(err){detail.innerHTML='<td colspan="5"><div class="season-player-panel season-player-error"><b>Could not load top donors</b><p>'+esc(err.message||'Please tap the clan again to retry.')+'</p><button type="button" class="season-retry-btn">Retry</button></div></td>';detail.querySelector('.season-retry-btn')?.addEventListener('click',()=>{detail.remove();openSeasonPlayers(row);});}}document.getElementById('historyRows').addEventListener('click',e=>{const row=e.target.closest('tr.season-card');if(!row)return;e.preventDefault();openSeasonPlayers(row);});document.getElementById('historyRows').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr.season-card')){e.preventDefault();openSeasonPlayers(e.target);}});document.getElementById('showSeason').addEventListener('click',()=>{showPage('seasons');if(!seasonInitialLoadBusy&&!seasonHistoryLoaded){seasonInitialLoadBusy=true;loadSeasonHistory().finally(()=>{seasonInitialLoadBusy=false;});}else if(seasonHistoryLoaded)renderSeasonHistory();});document.getElementById('historySeason').addEventListener('change',renderSeasonHistory);document.getElementById('historySearchBtn').addEventListener('click',renderSeasonHistory);document.getElementById('historySearch').addEventListener('input',renderSeasonHistory);
// Refresh the open Minus Donation page every 30 seconds, bypassing client cache.
setInterval(()=>{if(document.hidden)return;const page=document.getElementById('page-minus-panel');if(page?.classList.contains('active')){const tag=String(document.getElementById('minusPanelClanTag')?.textContent||'').trim();if(tag)loadMinusPanel(tag,true);}},30000);
setInterval(renderApiUpdateAge,10000);
// Live data refresh uses the existing 90-second database-snapshot refresh loop; this local timer only updates the displayed age.
document.addEventListener('visibilitychange',async()=>{if(document.hidden)return;if(!clanRefreshBusy){clanRefreshBusy=true;try{await loadClans()}finally{clanRefreshBusy=false}}const playersVisible=document.getElementById('page-players').classList.contains('active')||document.getElementById('page-levels').classList.contains('active');if(playersVisible&&!playerRefreshBusy){playerRefreshBusy=true;try{await loadPlayerRankings()}finally{playerRefreshBusy=false}}const historyVisible=document.getElementById('page-seasons').classList.contains('active')&&!document.querySelector('#historyRows .season-player-details');if(historyVisible&&!historyRefreshBusy){historyRefreshBusy=true;try{await loadSeasonHistory()}finally{historyRefreshBusy=false}}if(document.getElementById('page-clan-details').classList.contains('active')&&activeDetailTag&&!detailBusy){await loadClanDetails(activeDetailTag)}if(document.getElementById('page-minus-panel').classList.contains('active')){const tag=String(document.getElementById('minusPanelClanTag')?.textContent||'').trim();if(tag)await loadMinusPanel(tag,true)}});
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

async function checkAdminSearch(){const value=document.getElementById('tagFilter').value.trim();if(!value)return;try{const r=await fetch('/api/admin-gate',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({value}),cache:'no-store'});if(!r.ok)return;const d=await r.json();if(d.ok&&d.redirect)window.location.assign(d.redirect);}catch{}}
document.getElementById('clanSearchBtn').addEventListener('click',checkAdminSearch);
document.getElementById('tagFilter').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();renderClans();checkAdminSearch();}});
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


/* COD paired-metric leaderboard: four ranking choices, always show the matching donated + received pair. */
(()=>{
 const switcher=document.getElementById('clanSort');
 if(!switcher)return;
 const head=document.getElementById('clanGridHeader');
 const currentMetric=document.getElementById('codMetricCurrent');
 const table=document.querySelector('#page-clans #clanRows')?.closest('.table-card');
 const labels={
  daily_donated:'Daily Donation',
  donated:'Total Donation',
  daily_received:'Daily Received',
  received:'Total Received',
  minus_donated:'Minus Donation'
 };
 let metric=['daily_donated','donated','daily_received','received','minus_donated'].includes(switcher.value)?switcher.value:'donated';
 const tabs=document.querySelector('#page-clans .cod-metric-tabs');
 if(!tabs)return;
 function applyMetric(next,refresh=true){
  if(!Object.prototype.hasOwnProperty.call(labels,next))next='donated';
  metric=next;
  switcher.value=metric;
  const daily=metric.startsWith('daily_');
  const minusMode=metric==='minus_donated';
  const donatedHead=document.getElementById('clanMetricDonated');
  const receivedHead=document.getElementById('clanMetricReceived');
  if(donatedHead)donatedHead.textContent=minusMode?'MINUS DONATION':(daily?'DAILY DONATED':'TOTAL DONATED');
  if(receivedHead)receivedHead.textContent=minusMode?'':(daily?'DAILY RECEIVED':'TOTAL RECEIVED');
  table?.classList.toggle('minus-mode',minusMode);
  if(head)head.innerHTML='<div>RANK</div><div>CLAN DETAILS</div><div>LEADER NAME</div><div id="clanMetricDonated">'+(minusMode?'MINUS DONATION':(daily?'DAILY DONATED':'TOTAL DONATED'))+'</div>'+(minusMode?'<div id="clanMetricTotal">TOTAL DONATION</div>':'<div id="clanMetricReceived">'+(daily?'DAILY RECEIVED':'TOTAL RECEIVED')+'</div>');
  if(currentMetric)currentMetric.textContent=minusMode?'Minus Donation · ranked by departed-player donations':labels[metric]+' · showing both '+(daily?'daily':'total')+' donated and received';
  tabs.querySelectorAll('button').forEach(btn=>{const active=btn.dataset.metric===metric;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active))});
  table?.setAttribute('data-leaderboard-metric',metric);
  if(refresh){saveClanSettings();renderClans();}
 }
 tabs.addEventListener('click',e=>{const btn=e.target.closest('button[data-metric]');if(btn)applyMetric(btn.dataset.metric)});
 switcher.addEventListener('change',()=>applyMetric(switcher.value));
 applyMetric(metric,false);
 function syncMinusGridWidth(){
  const header=document.getElementById('clanGridHeader');
  const rows=document.getElementById('clanRows');
  const card=rows?.closest('.table-card');
  if(!card||!rows)return;
  const viewportWidth=Math.round(window.visualViewport?.width||document.documentElement.clientWidth||window.innerWidth||1024);
  const compact=viewportWidth<=600||document.documentElement.classList.contains('cod-compact-touch');
  const columns=compact
   ? 'minmax(0,8fr) minmax(0,40fr) minmax(0,26fr) minmax(0,26fr)'
   : 'minmax(0,8fr) minmax(0,32fr) minmax(0,26fr) minmax(0,17fr) minmax(0,17fr)';
  const fullWidth=(el)=>{if(!el)return;el.style.setProperty('width','100%','important');el.style.setProperty('max-width','100%','important');el.style.setProperty('min-width','0','important');el.style.setProperty('box-sizing','border-box','important');};
  fullWidth(header);fullWidth(rows);
  header.style.setProperty('display','grid','important');
  header.style.setProperty('grid-template-columns',columns,'important');
  rows.style.setProperty('display','flex','important');
  rows.style.setProperty('flex-direction','column','important');
  rows.style.setProperty('align-items','stretch','important');
  rows.querySelectorAll(':scope > .clan-row').forEach(row=>{
   fullWidth(row);
   row.style.setProperty('display','grid','important');
   row.style.setProperty('grid-template-columns',columns,'important');
   row.style.setProperty('align-self','stretch','important');
   row.style.setProperty('flex','0 0 auto','important');
   row.style.setProperty('margin-left','0','important');
   row.style.setProperty('margin-right','0','important');
  });
 }
 let adaptiveResizeFrame=0;
 const scheduleAdaptiveGrid=()=>{
  if(adaptiveResizeFrame)return;
  adaptiveResizeFrame=requestAnimationFrame(()=>{
   adaptiveResizeFrame=0;
   syncMinusGridWidth();
  });
 };
 window.addEventListener('resize',scheduleAdaptiveGrid,{passive:true});
 window.addEventListener('orientationchange',scheduleAdaptiveGrid,{passive:true});
 window.visualViewport?.addEventListener('resize',scheduleAdaptiveGrid,{passive:true});
 const oldRender=renderClans;
 renderClans=function(){
  oldRender();
  const daily=metric.startsWith('daily_');
  const minusMode=metric==='minus_donated';
  table?.classList.toggle('minus-mode',minusMode);
  const header=document.getElementById('clanGridHeader');
  if(header){const receivedFirst=metric==='received'||metric==='daily_received';const donatedLabel=daily?'DAILY DONATED':'TOTAL DONATED';const receivedLabel=daily?'DAILY RECEIVED':'TOTAL RECEIVED';header.innerHTML='<div>RANK</div><div>CLAN DETAILS</div><div>LEADER NAME</div><div id="clanMetricDonated">'+(minusMode?'MINUS DONATION':(receivedFirst?receivedLabel:donatedLabel))+'</div>'+(minusMode?'<div id="clanMetricTotal">TOTAL DONATION</div>':'<div id="clanMetricReceived">'+(receivedFirst?donatedLabel:receivedLabel)+'</div>');}
  syncMinusGridWidth();
  tabs.querySelectorAll('button[data-metric]').forEach(btn=>{
   const active=btn.dataset.metric===metric;
   btn.classList.toggle('active',active);
   btn.setAttribute('aria-pressed',String(active));
  });
 };
 syncMinusGridWidth();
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
