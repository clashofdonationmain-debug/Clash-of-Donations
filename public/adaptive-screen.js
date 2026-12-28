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
    /* Chrome Desktop Site may keep a ~980px virtual viewport and shrink the
       whole page to fit a phone. Emulate the normal phone canvas and scale that
       canvas back to the virtual width, so both browser modes have equal visual size. */
    if(handheld){
      root.dataset.codDesktopSite='phone';
      const desktopVirtualViewport=desktopSiteViewport||viewportWidth>physicalWidth*1.35;
      if(desktopVirtualViewport){
        const zoom=Math.min(3.2,Math.max(1,viewportWidth/physicalWidth));
        root.style.setProperty('width',physicalWidth+'px','important');
        root.style.setProperty('max-width','none','important');
        root.style.setProperty('zoom',String(zoom),'important');
        root.classList.add('cod-desktop-emulated-phone');
      }else{
        root.style.removeProperty('width');
        root.style.removeProperty('max-width');
        root.style.removeProperty('zoom');
        root.classList.remove('cod-desktop-emulated-phone');
      }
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