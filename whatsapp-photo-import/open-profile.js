"use strict";
// Fail-closed photo opener: only the two explicitly labeled WhatsApp buttons
// verified by the on-device DOM diagnostic. No generic or coordinate clicks.
(() => {
  if(location.origin!=="https://web.whatsapp.com"||globalThis.__cmPhotoOpening)return;
  globalThis.__cmPhotoOpening=true;
  let token="",phone="",name="",canceled=false,toast=null;
  const stopAt=Date.now()+55000;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const cancel=event=>{if(event.isTrusted)canceled=true;};
  document.addEventListener("pointerdown",cancel,true);
  document.addEventListener("keydown",cancel,true);
  const clean=()=>{
    document.removeEventListener("pointerdown",cancel,true);
    document.removeEventListener("keydown",cancel,true);
    globalThis.__cmPhotoOpening=false;
  };
  function active(){
    const u=new URL(location.href),route=u.searchParams.get("phone");
    return !canceled&&Date.now()<stopAt&&u.origin==="https://web.whatsapp.com"&&(!route||!phone||route===phone);
  }
  function visible(el){
    if(!el?.isConnected||!el.getBoundingClientRect)return false;
    const r=el.getBoundingClientRect(),style=getComputedStyle(el);
    return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight&&
      style.display!=="none"&&style.visibility!=="hidden"&&Number(style.opacity)>0;
  }
  const norm=x=>String(x||"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  function phoneFromLabel(value){
    const str=String(value||"").trim();
    if(!/^\+?[\d\s().-]+$/.test(str))return "";
    let digits=str.replace(/\D/g,"");
    if(digits.startsWith("00"))digits=digits.slice(2);
    else if(!str.startsWith("+")&&/^0[1-9]\d{9}$/.test(digits))digits="91"+digits.slice(1);
    else if(!str.startsWith("+")&&/^[1-9]\d{9}$/.test(digits))digits="91"+digits;
    return digits;
  }
  const explicitInfo=/^(?:contact info|view contact info|open contact info|view profile)$/i;
  const explicitPhoto=/^(?:view|open) (?:profile )?(?:photo|picture)$/i;
  const actionAttributes=["aria-label","title","data-tooltip","data-tooltip-content","aria-description","data-icon","data-testid"];
  const forbidden=/\b(?:call|calling|calls|dial|dialer|ring|voice|video|audio|phone|telephone|search|menu|send|message|messages|invite|add|block|report|delete|mute|star|archive|forward|share|edit|close|remove|camera|microphone)\b/i;
  const placeholder=/default[-_ ]?(?:user|avatar|profile)|placeholder|no[-_ ]?(?:photo|image|avatar)|person[-_ ]?icon|empty[-_ ]?(?:avatar|photo)/i;
  const attrText=(el,attrs=actionAttributes)=>attrs.map(a=>String(el?.getAttribute?.(a)||"")).join(" ");
  const actionWords=s=>String(s||"").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[^a-z0-9]+/gi," ");
  function hasForbiddenAction(el,scope){
    // Check the target and its ancestors, plus every labeled action contained
    // by that target. A button that contains a call icon is NEVER eligible.
    if(!el||!scope?.contains(el))return true;
    for(let a=el;a&&a!==scope;a=a.parentElement){
      if(forbidden.test(actionWords(attrText(a))))return true;
      if(a.matches?.('button,[role="button"]')){
        const t=String(a.textContent||"").trim();
        if(t.length<=48&&forbidden.test(actionWords(t)))return true;
      }
    }
    for(const child of el.querySelectorAll('[aria-label],[title],[data-icon],[data-testid],button,[role="button"]')){
      if(forbidden.test(actionWords(attrText(child))))return true;
      if(child.matches?.('button,[role="button"]')&&forbidden.test(actionWords(String(child.textContent||"").trim())))return true;
    }
    return false;
  }
  function labelMatches(el,re){
    return ["aria-label","title","data-tooltip","data-tooltip-content","aria-description"].some(a=>re.test(String(el.getAttribute(a)||"").trim()));
  }
  function matchContact(scope,phoneOnly=false){
    const box=scope.getBoundingClientRect();
    for(const el of scope.querySelectorAll("h1,h2,h3,span,div,p,[title],[aria-label],[dir=auto]")){
      if(!visible(el))continue;
      const r=el.getBoundingClientRect();
      if(r.top>box.top+Math.min(430,box.height))continue;
      const body=String(el.textContent||"").trim();
      const values=[el.getAttribute("title"),el.getAttribute("aria-label"),body.length<120?body:""];
      if(values.some(v=>v&&(phoneFromLabel(v)===phone||(!phoneOnly&&name&&norm(v)===norm(name)))))return true;
    }
    return false;
  }
  function header(){
    return Array.from(document.querySelectorAll('#main header,main header,[role="main"] header,[data-testid="conversation-header"],[data-testid="conversation-panel-wrapper"] header,[data-testid="chat-header"]')).find(visible);
  }
  function safeButton(el,scope,label){
    // Only a real, enabled, positively identified semantic button. Direct
    // click is dispatched to that button itself, never to a hit-test result
    // or ancestor. WhatsApp renders the SVG photo with pointer events off.
    if(!el||!scope?.contains(el)||!visible(el)||!el.matches('button,[role="button"]')||
      !labelMatches(el,label)||hasForbiddenAction(el,scope)||el.disabled||
      el.getAttribute("aria-disabled")==="true"||
      el.closest('[hidden],[inert],[aria-hidden="true"]')||
      getComputedStyle(el).pointerEvents==="none")return false;
    if(document.visibilityState&&document.visibilityState!=="visible")return false;
    return true;
  }
  function safeHeaderControl(el,h){
    if(!safeButton(el,h,explicitInfo))return false;
    const r=el.getBoundingClientRect(),b=h.getBoundingClientRect();
    // On the user's current layout the actual Contact info button covers
    // 762/994 pixels. The size is a boundary, not a click heuristic:
    // the exact label and call-action denylist are mandatory.
    return r.left>=b.left-2&&r.left<=b.left+Math.min(24,b.width*0.08)&&
      r.right<=b.right-20&&r.top>=b.top-2&&r.bottom<=b.bottom+2&&
      r.width>=40&&r.height>=22;
  }
  function headerControl(h){
    const candidates=Array.from(h.querySelectorAll('button,[role="button"]')).filter(el=>safeHeaderControl(el,h));
    return candidates.length===1?candidates[0]:null;
  }
  function isRightDrawer(el){
    if(!visible(el))return false;
    const r=el.getBoundingClientRect();
    return r.width>=180&&r.width<=innerWidth*0.72&&r.left>=innerWidth*0.33&&r.right>=innerWidth*0.88&&r.height>=Math.min(230,innerHeight*0.4);
  }
  function drawerAncestor(node){
    for(let el=node;el&&el!==document.body;el=el.parentElement)if(isRightDrawer(el))return el;
    return null;
  }
  function panel(){
    for(const label of document.querySelectorAll('h1,h2,h3,[role="heading"],header span,header div,span,[title],[aria-label]')){
      if(!visible(label))continue;
      const r=label.getBoundingClientRect();
      if(r.left<innerWidth*0.45||r.top>150)continue;
      if(![label.textContent,label.getAttribute("title"),label.getAttribute("aria-label")].some(t=>norm(t)==="contact info"))continue;
      const p=drawerAncestor(label);
      if(p)return p;
    }
    for(const el of document.querySelectorAll('[data-testid="contact-info-drawer"],[data-testid="contact-info"],[data-testid="drawer-right"]')){
      if(isRightDrawer(el))return el;
      const p=drawerAncestor(el);if(p)return p;
    }
    return null;
  }
  function trustedPhotoSource(src){
    src=String(src||"");
    if(!src||placeholder.test(src)||/\.svg(?:[?#]|$)/i.test(src))return false;
    try{
      const u=new URL(src,location.href);
      return u.protocol==="blob:"&&u.origin==="https://web.whatsapp.com"||
        u.protocol==="https:"&&/(^|\.)whatsapp\.net$/i.test(u.hostname)&&!/^static\./i.test(u.hostname);
    }catch{return false;}
  }
  function realPhotoImage(el,minSize=60){
    if(!visible(el)||placeholder.test(attrText(el)+" "+String(el.getAttribute("alt")||"")))return false;
    const tag=String(el.tagName||"").toLowerCase(),r=el.getBoundingClientRect();
    if(r.width<minSize||r.height<minSize)return false;
    if(tag==="img"){
      return el.complete&&el.naturalWidth>=minSize&&el.naturalHeight>=minSize&&trustedPhotoSource(el.currentSrc||el.src);
    }
    if(tag==="image"&&el.namespaceURI==="http://www.w3.org/2000/svg"&&el.closest("svg")){
      // The user's actual profile photo is an SVG <image> referring to
      // WhatsApp's displayed HTTPS photo. Default-avatar paths, icons,
      // empty SVGs, data placeholders and non-WhatsApp URLs are rejected.
      return trustedPhotoSource(el.getAttribute("href")||el.getAttribute("xlink:href")||el.href?.baseVal);
    }
    return false;
  }
  function safePhotoControl(el,p){
    if(!safeButton(el,p,explicitPhoto)||!matchContact(p,true))return false;
    const r=el.getBoundingClientRect(),b=p.getBoundingClientRect(),cx=r.left+r.width/2;
    if(r.width<60||r.height<60||r.width>290||r.height>290||r.width/r.height<0.65||r.width/r.height>1.5||
      r.top<b.top||r.top>b.top+Math.min(175,b.height*0.35)||
      Math.abs(cx-(b.left+b.width/2))>Math.min(55,b.width*0.15))return false;
    const images=Array.from(el.querySelectorAll("img,svg image")).filter(img=>{
      if(!realPhotoImage(img,60))return false;
      const q=img.getBoundingClientRect();
      return q.width>=r.width*.72&&q.height>=r.height*.72&&
        Math.abs((q.left+q.width/2)-cx)<=r.width*.15&&
        Math.abs((q.top+q.height/2)-(r.top+r.height/2))<=r.height*.15;
    });
    if(images.length!==1)return false;
    // The real photo must also be above the exact selected phone number.
    return Array.from(p.querySelectorAll("span,div,p,[dir=auto],[title],[aria-label]")).some(n=>{
      if(!visible(n))return false;
      const v=[n.getAttribute("title"),n.getAttribute("aria-label"),String(n.textContent||"").trim()];
      const nr=n.getBoundingClientRect();
      return v.some(t=>t&&phoneFromLabel(t)===phone)&&nr.top>=r.bottom-8&&nr.top<=r.bottom+220;
    });
  }
  function photoControl(p){
    const matches=Array.from(p.querySelectorAll('button,[role="button"]')).filter(el=>safePhotoControl(el,p));
    // Unlabeled, absent or ambiguous photo controls stop the import.
    return matches.length===1?matches[0]:null;
  }
  function safeClick(el,scope,kind){
    // This is the ONLY code path that invokes click(). Re-check the positive
    // allowlist and denylist immediately before the actual interaction.
    if(!active()||typeof el?.click!=="function")return false;
    if(kind==="contact-info"){if(headerControl(scope)!==el)return false;}
    else if(kind==="profile-photo"){if(photoControl(scope)!==el)return false;}
    else return false;
    el.click();
    return true;
  }
  function viewerOpen(){
    return Array.from(document.querySelectorAll('[role="dialog"],[aria-modal="true"],[data-testid="media-viewer"],[data-animate-modal-popup]')).some(el=>{
      if(!visible(el))return false;
      const box=el.getBoundingClientRect();
      if(box.width<innerWidth*0.65&&box.height<innerHeight*0.65)return false;
      return Array.from(el.querySelectorAll("img,svg image")).some(img=>realPhotoImage(img,180));
    });
  }
  async function waitFor(find,deadline=stopAt){
    while(active()&&Date.now()<deadline){
      const result=find();if(result)return result;
      await delay(250);
    }
    return null;
  }
  async function authorized(){
    if(!active())return false;
    try{const r=await chrome.runtime.sendMessage({type:"recheck-profile-open",phone,token});return active()&&r?.ok===true;}catch{return false;}
  }
  const statuses={
    connected:"Safe photo opener connected",
    chat:"Opening verified Contact info",
    checking:"Checking the selected contact and visible profile photo",
    profile:"Verified View photo button and actual image - enlarging",
    opened:"Photo opened - right-click to import",
    "no-chat":"Contact info control not verified. Stopped safely.",
    "no-profile":"Contact info or photo control not verified. Stopped safely.",
    "no-photo":"No verified profile photo found. Stopped safely without clicking other controls.",
    "unsafe-control":"Unsafe or ambiguous control. Automatic opening stopped.",
    unverified:"Contact identity could not be verified. Stopped safely.",
    "not-enlarged":"Could not confirm enlargement. Open the photo yourself if desired.",
    canceled:"Auto-opening stopped because you interacted with WhatsApp."
  };
  async function stage(value){
    if(!token)return;
    if(document.body){
      if(!toast?.isConnected){
        document.querySelector("#cm-photo-auto-status")?.remove();
        toast=document.createElement("div");
        toast.id="cm-photo-auto-status";toast.setAttribute("role","status");
        Object.assign(toast.style,{position:"fixed",bottom:"14px",left:"14px",maxWidth:"340px",padding:"10px 15px",borderRadius:"8px",background:"#163e37",color:"#fff",font:"13px/1.45 system-ui,sans-serif",boxShadow:"0 2px 12px #0005",zIndex:"2147483646",pointerEvents:"none"});
        document.body.appendChild(toast);
      }
      toast.textContent="Contact Manager: "+statuses[value];
    }
    try{await chrome.runtime.sendMessage({type:"profile-stage",stage:value,token});}catch{}
    if(["opened","no-chat","no-profile","no-photo","unsafe-control","unverified","not-enlarged","canceled"].includes(value)){
      const t=toast;setTimeout(()=>t?.remove(),45000);
    }
  }
  async function run(){
    let finalStage="";
    const mark=async v=>{finalStage=v;await stage(v)};
    try{
      let auth=await chrome.runtime.sendMessage({type:"get-profile-intent"});
      for(let i=0;!auth?.ok&&i<3&&new URL(location.href).searchParams.has("phone");i++){
        await delay(600);if(canceled)return;
        auth=await chrome.runtime.sendMessage({type:"get-profile-intent"});
      }
      if(!auth?.ok)return;
      token=auth.token;phone=auth.phone;name=auth.name||"";
      if(!/^[1-9]\d{7,14}$/.test(phone)||!active())return;
      await mark("connected");
      let stable=null,stableAt=0;
      const result=await waitFor(()=>{
        const p=panel();if(p)return {p};
        const h=header();if(!h)return null;
        const el=headerControl(h);if(!el){stable=null;return null;}
        if(stable!==el){stable=el;stableAt=Date.now();return null;}
        return Date.now()-stableAt>=650?{h,el}:null;
      },Math.min(stopAt,Date.now()+24000));
      if(!result){if(!canceled)await mark("no-chat");return;}
      if(!await authorized())return;
      let p=result.p;
      if(!p){
        if(header()!==result.h||!safeHeaderControl(result.el,result.h)){await mark("unsafe-control");return;}
        await mark("chat");if(!await authorized())return;
        if(!safeClick(result.el,result.h,"contact-info")){await mark("unsafe-control");return;}
        p=await waitFor(panel,Math.min(stopAt,Date.now()+12000));
        if(!p){if(!canceled)await mark("no-profile");return;}
      }
      await mark("checking");
      if(!await waitFor(()=>matchContact(p,true),Math.min(stopAt,Date.now()+8000))){
        if(!canceled)await mark("unverified");return;
      }
      const photo=await waitFor(()=>photoControl(p),Math.min(stopAt,Date.now()+6500));
      if(!photo){if(!canceled)await mark("no-photo");return;}
      if(!await authorized())return;
      await mark("profile");
      if(!await authorized())return;
      if(panel()!==p||!safeClick(photo,p,"profile-photo")){await mark("unsafe-control");return;}
      const full=await waitFor(viewerOpen,Math.min(stopAt,Date.now()+6500));
      if(!canceled)await mark(full?"opened":"not-enlarged");
    }catch{if(token&&!canceled)await mark("unsafe-control");}
    finally{if(canceled&&token&&finalStage!=="opened")await stage("canceled");clean();}
  }
  run();
})();
