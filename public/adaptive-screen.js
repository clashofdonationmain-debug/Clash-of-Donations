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
    const ua=String(navigator.userAgent||'');
    const uaMobile=navigator.userAgentData&&typeof navigator.userAgentData.mobile==='boolean'?navigator.userAgentData.mobile:null;
    const touchDevice=Number(navigator.maxTouchPoints||0)>0;
  const wideTouchViewport=touchDevice&&(Number(window.innerWidth)||0)>760&&(Number(screen.width)||9999)<=600;
  const desktopSite=wideTouchViewport||uaMobile===false&&((Number(window.innerWidth)||0)>760||!/Mobile/i.test(ua));
    if(desktopSite){
      root.classList.add('cod-desktop-site-mode');
      root.classList.remove('cod-mobile-breakdown','cod-force-phone-layout','cod-compact-touch','cod-desktop-emulated-phone');
      const viewport=document.querySelector('meta[name="viewport"]');
      if(viewport)viewport.setAttribute('content','width=1280,initial-scale=1,viewport-fit=cover');
      root.style.removeProperty('width');root.style.removeProperty('max-width');
      root.style.removeProperty('margin-left');root.style.removeProperty('margin-right');root.style.removeProperty('zoom');
    }
    const touch=Number(navigator.maxTouchPoints||0)>0;
    const coarse=!!(window.matchMedia&&window.matchMedia('(pointer: coarse)').matches);
    const mobileUA=/Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const handheld=!desktopSite&&(touch||coarse||mobileUA||root.classList.contains('cod-compact-touch'));
    /* screen.width is already expressed in CSS pixels. Do not divide it by DPR:
       Android reports screen.width as the handset CSS width even when Chrome's
       Desktop Site expands innerWidth to a ~980px virtual viewport. */
    const physicalWidth=Math.max(240,Math.round(Number(screen.width)||viewportWidth));
    const width=handheld?Math.min(viewportWidth,physicalWidth):viewportWidth;
    const height=Math.max(240,Math.round(vv?.height||window.innerHeight||640));
    /* Match the phone canvas to the handset CSS width in Desktop Site mode.
       Chrome then scales this canvas to the same physical width as normal mode. */
    const desktopVirtualViewport=!desktopSite&&handheld&&viewportWidth>physicalWidth*1.35;
    if(desktopVirtualViewport){
      const scale=(viewportWidth/physicalWidth)*0.80;
      root.dataset.codDesktopSite='phone';
      root.style.setProperty('width',physicalWidth+'px','important');
      root.style.setProperty('max-width','none','important');
      root.style.setProperty('margin-left','auto','important');
      root.style.setProperty('margin-right','auto','important');
      root.style.setProperty('zoom',String(scale),'important');
      root.classList.add('cod-desktop-emulated-phone');
    }else{
      root.style.removeProperty('width');
      root.style.removeProperty('max-width');
      root.style.removeProperty('margin-left');
      root.style.removeProperty('margin-right');
      root.style.removeProperty('zoom');
      root.classList.remove('cod-desktop-emulated-phone');
      if(handheld)root.dataset.codDesktopSite='phone';
      else delete root.dataset.codDesktopSite;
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