/* COD automatic screen recognizer.
   Measures the usable browser viewport in CSS pixels (not device model or physical pixels),
   then exposes a stable layout profile for responsive CSS and JS. */
(()=> {
  const root=document.documentElement;
  if(!root)return;
  let frame=0,last='';
  const apply=()=>{
    frame=0;
    const vv=window.visualViewport;
    const viewportWidth=Math.max(240,Math.round(vv?.width||root.clientWidth||window.innerWidth||360));
    const touch=Number(navigator.maxTouchPoints||0)>0;
    const coarse=!!(window.matchMedia&&window.matchMedia('(pointer: coarse)').matches);
    const mobileUA=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent||'');
    const handheld=touch||coarse||mobileUA||root.classList.contains('cod-compact-touch');
    const reportedScreenWidth=Math.max(240,Math.round(Number(screen.width)||viewportWidth));
    const dpr=Math.max(1,Number(window.devicePixelRatio)||1);
    /* Android Chrome Desktop Site reports a fake ~980 CSS px screen width.
       Only in that wide-viewport case, recover the handset CSS width from DPR. */
    const desktopSiteViewport=handheld&&viewportWidth>760&&reportedScreenWidth>760;
    const physicalWidth=Math.max(240,Math.round(desktopSiteViewport?reportedScreenWidth/dpr:reportedScreenWidth));
    const width=handheld?Math.min(viewportWidth,physicalWidth):viewportWidth;
    const height=Math.max(240,Math.round(vv?.height||window.innerHeight||640));
    if(new URLSearchParams(location.search).has('coddiag')){
      let panel=document.getElementById('cod-viewport-diagnostic');
      if(!panel){
        panel=document.createElement('div');
        panel.id='cod-viewport-diagnostic';
        panel.style.cssText='position:fixed;z-index:2147483647;left:6px;bottom:8px;max-width:calc(100vw - 12px);padding:8px 10px;border:1px solid #46caff;border-radius:8px;background:#061321;color:#e8f7ff;font:12px/1.45 monospace;white-space:pre-wrap;box-shadow:0 2px 14px #0009;pointer-events:none';
        (document.body||document.documentElement).appendChild(panel);
      }
      panel.textContent='COD VIEWPORT CHECK\\ninnerWidth: '+window.innerWidth+'\\nvisualViewport: '+Math.round(vv?.width||0)+'\\nscreen.width: '+screen.width+'\\nDPR: '+dpr+'\\nroot.clientWidth: '+root.clientWidth+'\\nmeta: '+(document.querySelector('meta[name="viewport"]')?.content||'none')+'\\nzoom: '+getComputedStyle(root).zoom;
    }
    /* The early detector sets a phone-width viewport on Android Desktop Site.
       Never apply CSS zoom here: Chrome may already scale its virtual viewport,
       and a second zoom makes the desktop-mode page visibly oversized. */
    if(handheld){
      root.dataset.codDesktopSite='phone';
      root.style.removeProperty('width');
      root.style.removeProperty('max-width');
      root.style.removeProperty('zoom');
      root.classList.remove('cod-desktop-emulated-phone');
    }else{
      root.style.removeProperty('width');
      root.style.removeProperty('max-width');
      root.style.removeProperty('zoom');
      root.classList.remove('cod-desktop-emulated-phone');
      delete root.dataset.codDesktopSite;
    }
    const profile=width<=360?'xs':width<=390?'sm':width<=480?'md':width<=760?'lg':width<=1024?'tablet':'desktop';
    const orientation=width>=height?'landscape':'portrait';
    const key=profile+'-'+orientation;
    if(key!==last){
      root.dataset.codScreen=profile;
      root.dataset.codOrientation=orientation;
      root.classList.remove('cod-screen-xs','cod-screen-sm','cod-screen-md','cod-screen-lg','cod-screen-tablet','cod-screen-desktop','cod-screen-portrait','cod-screen-landscape');
      root.classList.add('cod-screen-'+profile,'cod-screen-'+orientation);
      last=key;
    }
    root.style.setProperty('--cod-viewport-width',width+'px');
    root.style.setProperty('--cod-viewport-height',height+'px');
    root.style.setProperty('--cod-adaptive-gutter',width<=360?'9px':width<=480?'12px':width<=760?'16px':'clamp(16px,2.5vw,28px)');
  };
  const schedule=()=>{if(frame)return;frame=requestAnimationFrame(apply)};
  apply();
  window.addEventListener('resize',schedule,{passive:true});
  window.addEventListener('orientationchange',schedule,{passive:true});
  window.visualViewport?.addEventListener('resize',schedule,{passive:true});
})();