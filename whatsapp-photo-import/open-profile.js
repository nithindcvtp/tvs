"use strict";
// Fail-closed photo opener. Only explicit contact controls and verified
// actual image elements. No arbitrary button, pointer or coordinate clicks.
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
  function ownContactLabel(el){
    const vals=[el.getAttribute("title"),el.getAttribute("aria-label"),String(el.textContent||"").trim()];
    return vals.some(t=>t&&(phoneFromLabel(t)===phone||(name&&norm(t)===norm(name))));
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
  function covered(el){
    const r=el.getBoundingClientRect();
    const x=Math.max(0,Math.min(innerWidth-1,r.left+r.width/2));
    const y=Math.max(0,Math.min(innerHeight-1,r.top+r.height/2));
    const hit=document.elementFromPoint(x,y);
    return !hit||!(hit===el||el.contains(hit)||hit.contains(el)&&hit!==document.body&&hit!==document.documentElement);
  }
  // An actual image is eligible only in the exact avatar region, never by
  // the dimensions of a generic button. Inspect its enclosing action wrappers
  // for incompatible call icons/labels, including sibling icons.
  function safeImageTarget(el,scope,minSize){
    if(!scope?.contains(el)||!realPhotoImage(el,minSize)||covered(el)||hasForbiddenAction(el,scope))return false;
    for(let a=el.parentElement;a&&a!==scope;a=a.parentElement){
      // The ancestor can receive the bubbling click. Reject any action wrapper
      // with call-related children, even if the image itself has no label.
      const r=a.getBoundingClientRect(),i=el.getBoundingClientRect();
      const tightlyWraps=r.width<=i.width+35&&r.height<=i.height+35;
      if((tightlyWraps||a.matches?.('button,[role="button"],[tabindex="0"]'))&&hasForbiddenAction(a,scope))return false;
    }
    return true;
  }
  function headerAvatar(el,h){
    if(!safeImageTarget(el,h,20))return false;
    const r=el.getBoundingClientRect(),b=h.getBoundingClientRect();
    const cx=r.left+r.width/2,cy=r.top+r.height/2;
    return r.width>=20&&r.width<=75&&r.height>=20&&r.height<=75&&
      r.width/r.height>=0.75&&r.width/r.height<=1.33&&
      cx>=b.left&&cx<=b.left+Math.min(100,b.width*0.25)&&
      Math.abs(cy-(b.top+b.height/2))<=Math.max(10,b.height*0.22);
  }
  function safeHeaderControl(el,h){
    if(!visible(el)||!h.contains(el)||hasForbiddenAction(el,h)||covered(el))return false;
    if(el.tagName==="IMG")return headerAvatar(el,h);
    const r=el.getBoundingClientRect(),box=h.getBoundingClientRect();
    // Only the positively labeled Contact info control OR the exact selected
    // contact's own visible name/number. No generic header buttons/icons.
    if(labelMatches(el,explicitInfo))return r.width<=box.width*0.75;
    if(!ownContactLabel(el))return false;
    if(!/^(SPAN|DIV|H1|H2|H3|P|BUTTON)$/.test(el.tagName||""))return false;
    return r.width>0&&r.width<=Math.min(360,box.width*0.65)&&r.height<=Math.max(66,box.height)&&
      r.left>=box.left&&r.left<box.left+box.width*0.65&&!el.querySelector('button,[role="button"],[data-icon]');
  }
  function headerControl(h){
    const candidates=Array.from(h.querySelectorAll('[aria-label],[title],[data-tooltip],[data-tooltip-content],[aria-description],span[dir="auto"],span[title],span,div[dir="auto"],h1,h2,h3'));
    const explicit=candidates.find(el=>labelMatches(el,explicitInfo)&&safeHeaderControl(el,h));
    if(explicit)return explicit;
    const avatars=Array.from(h.querySelectorAll("img")).filter(el=>headerAvatar(el,h));
    // Click the IMG itself; never climb to a button. The drawer's exact
    // phone number is checked before allowing enlargement.
    if(avatars.length===1)return avatars[0];
    return candidates.find(el=>ownContactLabel(el)&&safeHeaderControl(el,h))||null;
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
  function realPhotoImage(el,minSize=48){
    if(!visible(el)||el.tagName!=="IMG"||!el.complete||el.naturalWidth<minSize||el.naturalHeight<minSize)return false;
    const r=el.getBoundingClientRect();
    if(r.width<minSize||r.height<minSize||placeholder.test(attrText(el)+" "+String(el.getAttribute("alt")||"")))return false;
    const src=String(el.currentSrc||el.src||"");
    if(!src||placeholder.test(src)||/\.svg(?:[?#]|$)/i.test(src))return false;
    // Actual displayed WhatsApp photos are loaded image blobs or HTTPS media.
    // SVG/default/data placeholders and unknown sources are not eligible.
    try{
      const u=new URL(src,location.href);
      return u.protocol==="blob:"&&u.origin==="https://web.whatsapp.com"||
        u.protocol==="https:"&&/(^|\.)whatsapp\.net$/i.test(u.hostname)&&!/^static\./i.test(u.hostname);
    }catch{return false;}
  }
  function safePhotoControl(el,p){
    // Photo stage accepts IMG elements only. Voice, Video and Search
    // buttons (even if large and centered) are never click targets.
    if(!safeImageTarget(el,p,60))return false;
    const r=el.getBoundingClientRect(),b=p.getBoundingClientRect(),cx=r.left+r.width/2;
    if(r.width>290||r.height>290||r.width/r.height<0.65||r.width/r.height>1.5||
      r.top<b.top||r.top>b.top+Math.min(175,b.height*0.35)||
      Math.abs(cx-(b.left+b.width/2))>Math.min(55,b.width*0.15))return false;
    // Confirm the image is above the displayed number, not a media thumbnail
    // or an unrelated action. The phone is the source of truth across apps.
    const number=Array.from(p.querySelectorAll("span,div,p,[dir=auto],[title],[aria-label]")).find(n=>{
      if(!visible(n))return false;
      const v=[n.getAttribute("title"),n.getAttribute("aria-label"),String(n.textContent||"").trim()];
      return v.some(t=>t&&phoneFromLabel(t)===phone)&&n.getBoundingClientRect().top>=r.bottom-8&&n.getBoundingClientRect().top<=r.bottom+220;
    });
    return !!number;
  }
  function photoControl(p){
    const imgs=Array.from(p.querySelectorAll("img")).filter(el=>safePhotoControl(el,p));
    // No generic control fallback, even if no photo or an ambiguous match.
    return imgs.length===1?imgs[0]:null;
  }
  function safeClick(el,scope,kind){
    // This is the ONLY code path that invokes click(). Re-check the positive
    // allowlist and denylist immediately before the actual interaction.
    if(!active()||typeof el?.click!=="function")return false;
    if(kind==="contact-info"){if(!safeHeaderControl(el,scope))return false;}
    else if(kind==="profile-photo"){if(!safePhotoControl(el,scope)||!matchContact(scope,true))return false;}
    else return false;
    el.click();
    return true;
  }
  function viewerOpen(){
    return Array.from(document.querySelectorAll('[role="dialog"],[aria-modal="true"],[data-testid="media-viewer"],[data-animate-modal-popup]')).some(el=>{
      if(!visible(el))return false;
      const box=el.getBoundingClientRect();
      if(box.width<innerWidth*0.65&&box.height<innerHeight*0.65)return false;
      return Array.from(el.querySelectorAll("img")).some(img=>visible(img)&&img.getBoundingClientRect().width>=180&&img.getBoundingClientRect().height>=180);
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
    profile:"Verified actual profile image - enlarging",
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
