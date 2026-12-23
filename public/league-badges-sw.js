/* COD official Clash of Clans league badge cache.
 * Official Supercell league images are downloaded once per browser and then
 * served from Cache Storage through same-origin /league-assets/<id>.png URLs.
 */
const CACHE='cod-official-league-badges-v1';
const ROOT='/league-assets/';
const OFFICIAL={
 29000000:'https://api-assets.clashofclans.com/leagues/72/e--YMyIexEQQhE4imLoJcwhYn6Uy8KqlgyY3_kFV6t4.png',
 29000001:'https://api-assets.clashofclans.com/leagues/288/uUJDLEdAh7Lwf6YOHmXfNM586ZlEvMju54bTlt2u6EE.png',
 29000002:'https://api-assets.clashofclans.com/leagues/288/U2acNDRaR5rQDu4Z6pQKaGcjWm9dkSnHMAPZCXrHPB4.png',
 29000003:'https://api-assets.clashofclans.com/leagues/288/SZIXZHZxfHTmgseKCH6T5hvMQ3JQM-Js2QfpC9A3ya0.png',
 29000004:'https://api-assets.clashofclans.com/leagues/288/QcFBfoArnafaXCnB5OfI7vESpQEBuvWtzOyLq8gJzVc.png',
 29000005:'https://api-assets.clashofclans.com/leagues/288/8OhXcwDJkenBH2kPH73eXftFOpHHRF-b32n0yrTqC44.png',
 29000006:'https://api-assets.clashofclans.com/leagues/288/nvrBLvCK10elRHmD1g9w5UU1flDRMhYAojMB2UbYfPs.png',
 29000007:'https://api-assets.clashofclans.com/leagues/288/vd4Lhz5b2I1P0cLH25B6q63JN3Wt1j2NTMhOYpMPQ4M.png',
 29000008:'https://api-assets.clashofclans.com/leagues/288/Y6CveuHmPM_oiOic2Yet0rYL9AFRYW0WA0u2e44-YbM.png',
 29000009:'https://api-assets.clashofclans.com/leagues/288/CorhMY9ZmQvqXTZ4VYVuUgPNGSHsO0cEXEL5WYRmB2Y.png',
 29000010:'https://api-assets.clashofclans.com/leagues/288/Hyqco7bHh0Q81xB8mSF_ZhjKnKcTmJ9QEq9QGlsxiKE.png',
 29000011:'https://api-assets.clashofclans.com/leagues/288/jhP36EhAA9n1ADafdQtCP-ztEAQjoRpY7cT8sU7SW8A.png',
 29000012:'https://api-assets.clashofclans.com/leagues/288/kSfTyNNVSvogX3dMvpFUTt72VW74w6vEsEFuuOV4osQ.png',
 29000013:'https://api-assets.clashofclans.com/leagues/288/pSXfKvBKSgtvfOY3xKkgFaRQi0WcE28s3X35ywbIluY.png',
 29000014:'https://api-assets.clashofclans.com/leagues/288/4wtS1stWZQ-1VJ5HaCuDPfdhTWjeZs_jPar_YPzK6Lg.png',
 29000015:'https://api-assets.clashofclans.com/leagues/288/olUfFb1wscIH8hqECAdWbdB6jPm9R8zzEyHIzyBgRXc.png',
 29000016:'https://api-assets.clashofclans.com/leagues/288/JmmTbspV86xBigM7OP5_SjsEDPuE7oXjZC9aOy8xO3s.png',
 29000017:'https://api-assets.clashofclans.com/leagues/288/kLWSSyq7vJiRiCantiKCoFuSJOxief6R1ky6AyfB8q0.png',
 29000018:'https://api-assets.clashofclans.com/leagues/288/9v_04LHmd1LWq7IoY45dAdGhrBkrc2ZFMZVhe23PdCE.png',
 29000019:'https://api-assets.clashofclans.com/leagues/288/L-HrwYpFbDwWjdmhJQiZiTRa_zXPPOgUTdmbsaq4meo.png',
 29000020:'https://api-assets.clashofclans.com/leagues/288/llpWocHlOoFliwyaEx5Z6dmoZG4u4NmxwpF-Jg7su7Q.png',
 29000021:'https://api-assets.clashofclans.com/leagues/288/qVCZmeYH0lS7Gaa6YoB7LrNly7bfw7fV_d4Vp2CU-gk.png',
 29000022:'https://api-assets.clashofclans.com/leagues/288/R2zmhyqQ0_lKcDR5EyghXCxgyC9mm_mVMIjAbmGoZtw.png'
};
async function cacheOne(id,url){
 const cache=await caches.open(CACHE);
 const key=new Request(new URL(ROOT+id+'.png',self.location.origin));
 if(await cache.match(key))return;
 try{
  const response=await fetch(url,{mode:'no-cors',cache:'force-cache'});
  if(response&&(response.ok||response.type==='opaque'))await cache.put(key,response);
 }catch(_){}
}
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  await Promise.allSettled(Object.entries(OFFICIAL).map(([id,url])=>cacheOne(id,url)));
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{await self.clients.claim();})());
});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(url.origin!==self.location.origin||!url.pathname.startsWith(ROOT))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  const hit=await cache.match(event.request);
  if(hit)return hit;
  const id=url.pathname.slice(ROOT.length).replace(/\\.png$/,'');
  const source=OFFICIAL[id];
  if(!source)return new Response('',{status:404});
  await cacheOne(id,source);
  return (await cache.match(event.request))||new Response('',{status:404});
 })());
});

self.addEventListener('message',event=>{
 const data=event.data||{};
 if(data.type!=='CACHE_LEAGUE_BADGE'||!/^\\d{1,12}$/.test(String(data.id||''))||typeof data.url!=='string'||!/^https:\/\/api-assets\\.clashofclans\\.com\//.test(data.url))return;
 const reply=event.ports&&event.ports[0];
 event.waitUntil((async()=>{
  try{
   const cache=await caches.open(CACHE);
   const key=new Request(new URL(ROOT+data.id+'.png',self.location.origin));
   const response=await fetch(data.url,{mode:'no-cors',cache:'force-cache'});
   if(response&&(response.ok||response.type==='opaque'))await cache.put(key,response);
   const ok=Boolean(await cache.match(key));
   reply&&reply.postMessage({ok});
  }catch(_){reply&&reply.postMessage({ok:false});}
 })());
});
