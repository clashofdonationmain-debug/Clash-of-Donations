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
    const physicalWidth=Math.max(240,Math.round(Number(screen.width)||viewportWidth));
    const width=handheld?Math.min(viewportWidth,physicalWidth):viewportWidth;
    const height=Math.max(240,Math.round(vv?.height||window.innerHeight||640));
    /* Do not apply CSS zoom: Chrome already scales its desktop-site viewport.
       Keep the page at normal scale and force the phone breakpoint classes. */
    if(handheld){
      root.style.removeProperty('width');
      root.style.removeProperty('max-width');
      root.style.removeProperty('zoom');
      root.dataset.codDesktopSite='phone';
      const meta=document.querySelector('meta[name="viewport"]');
      if(meta)meta.setAttribute('content','width='+Math.min(physicalWidth,760)+',initial-scale=1,viewport-fit=cover');
    }else{
      root.style.removeProperty('width');
      root.style.removeProperty('max-width');
      root.style.removeProperty('zoom');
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