"use strict";
// Injected only into an explicitly tracked WhatsApp tab. Request the
// phone and token from the extension, not from WhatsApp's transient URL.
(() => {
  if (location.origin !== "https://web.whatsapp.com" || globalThis.__cmPhotoOpening) return;
  globalThis.__cmPhotoOpening = true;
  const initial = new URL(location.href);
  let phone = "", token = "", name = "";
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stopAt = Date.now() + 60000;
  let canceled = false;
  const cancel = event => {
    if (event.isTrusted) canceled = true;
  };
  // Stop if the user interacts with WhatsApp, so we never fight manual navigation.
  document.addEventListener("pointerdown", cancel, true);
  document.addEventListener("keydown", cancel, true);
  const clean = () => {
    document.removeEventListener("pointerdown", cancel, true);
    document.removeEventListener("keydown", cancel, true);
    globalThis.__cmPhotoOpening = false;
  };
  function active() {
    const current = new URL(location.href);
    return !canceled && Date.now() < stopAt && current.origin === initial.origin &&
      (!current.searchParams.has("phone") || current.searchParams.get("phone") === phone);
  }

  function visible(node) {
    if (!node?.isConnected || !node.getBoundingClientRect) return false;
    const r = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 &&
      r.left < innerWidth && r.top < innerHeight &&
      style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
  }

  function avatarCandidates(scope, minSize, maxSize) {
    return Array.from(scope.querySelectorAll("img")).filter(img => {
      if (!visible(img) || !img.complete || img.naturalWidth < 20 || img.naturalHeight < 20) return false;
      const r = img.getBoundingClientRect();
      if (Math.min(r.width,r.height) < minSize || Math.max(r.width,r.height) > maxSize ||
          r.width / r.height < 0.55 || r.width / r.height > 1.8) return false;
      const x = Math.max(0,Math.min(innerWidth - 1,r.left + r.width/2));
      const y = Math.max(0,Math.min(innerHeight - 1,r.top + r.height/2));
      const hit = document.elementFromPoint(x,y);
      // Exclude hidden/covered avatars. The clickable visible wrapper may be
      // above the image itself, so also allow its containing element.
      return !!hit && (hit === img || img.contains(hit) ||
        (hit.contains(img) && hit !== document.body && hit !== document.documentElement));
    });
  }

  function normalizedName(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
  }
  function phoneFromLabel(value) {
    const str = String(value || "").trim();
    if (!/^\+?[\d\s().-]+$/.test(str)) return "";
    let digits = str.replace(/\D/g,"");
    if (digits.startsWith("00")) digits = digits.slice(2);
    else if (!str.startsWith("+") && /^0[1-9]\d{9}$/.test(digits)) digits = "91"+digits.slice(1);
    else if (!str.startsWith("+") && /^[1-9]\d{9}$/.test(digits)) digits = "91"+digits;
    return digits;
  }
  // Compare only visible header/profile labels, never message bodies.
  function matchesContact(scope, name) {
    const expected = normalizedName(name);
    for (const element of scope.querySelectorAll("[title], [aria-label], h1, h2, h3, span, [dir=auto]")) {
      if (!visible(element)) continue;
      const values = [element.getAttribute("title"),element.getAttribute("aria-label")];
      if (!element.children.length) values.push(element.textContent);
      if (values.some(v => v && (phoneFromLabel(v) === phone || (expected && normalizedName(v) === expected)))) return true;
    }
    return false;
  }
  function header() {
    return Array.from(document.querySelectorAll(
      '#main header, main header, [role="main"] header, [data-testid="conversation-header"], [data-testid="conversation-panel-wrapper"] header, [data-testid="chat-header"]'
    )).find(visible);
  }
  function directPhoneStillPresent() {
    return new URL(location.href).searchParams.get("phone") === phone;
  }
  // Click the actual visible control, not an arbitrary hidden image element.
  function clickVisible(node, scope) {
    if (!visible(node) || !scope.contains(node)) return false;
    const r=node.getBoundingClientRect();
    const hit=document.elementFromPoint(Math.max(0,Math.min(innerWidth-1,r.left+r.width/2)),Math.max(0,Math.min(innerHeight-1,r.top+r.height/2)));
    if (!hit || !scope.contains(hit)) return false;
    let target=hit;
    for (let el=hit;el && el!==scope;el=el.parentElement) {
      const action=el.matches?.('button,[role="button"],[tabindex="0"]') || getComputedStyle(el).cursor==="pointer";
      if (action && visible(el)) {target=el;break;}
    }
    if (typeof target.click !== "function") return false;
    target.click();
    return true;
  }

  function headerInfoControl(h) {
    const named=Array.from(h.querySelectorAll('[title],[aria-label]')).find(el=>{
      if(!visible(el))return false;
      return [el.getAttribute("title"),el.getAttribute("aria-label")].some(v=>/^(contact info|view contact info|view profile)$/i.test(String(v||"").trim()));
    });
    if(named)return named;
    // If saved names differ, use the visible text label (not call/menu icons)
    // to open Contact info and verify its phone number before enlarging.
    const box=h.getBoundingClientRect();
    const labels=Array.from(h.querySelectorAll('[dir="auto"], span[title], [role="heading"]')).filter(el=>{
      if(!visible(el))return false;
      const r=el.getBoundingClientRect();
      const text=(el.getAttribute("title")||el.textContent||"").trim();
      return text.length>0&&text.length<120&&r.left<box.left+box.width*0.65&&
        !/^(online|last seen|typing|search|menu|video call|voice call|click here|click to view)/i.test(text);
    });
    return labels[0]||null;
  }

  function panel() {
    const strongCandidates = document.querySelectorAll(
      '[data-testid="contact-info-drawer"], [data-testid="contact-info"], [data-testid="drawer-right"], aside, [role="complementary"]'
    );
    for (const candidate of strongCandidates) {
      if (!visible(candidate)) continue;
      const r=candidate.getBoundingClientRect();
      if(r.width >= 180 && r.width <= innerWidth*0.75 && r.left > innerWidth*0.25) return candidate;
    }
    // A visible "Contact info" heading provides a layout-independent fallback.
    // Walk up only to the narrow right-hand drawer, not the message area.
    for (const label of document.querySelectorAll('h1,h2,h3,[role="heading"],span,[title],[aria-label]')) {
      if (!visible(label) || label.children.length > 2) continue;
      const texts = [label.textContent,label.getAttribute("title"),label.getAttribute("aria-label")];
      if (!texts.some(t => normalizedName(t) === "contact info")) continue;
      for (let el = label.parentElement, i = 0; el && i < 7; el = el.parentElement, i++) {
        const r = el.getBoundingClientRect();
        if (r.width >= 180 && r.width <= innerWidth * 0.75 && r.left >= innerWidth * 0.25 && r.height>150 &&
            (avatarCandidates(el,56,600).length||r.height>innerHeight*0.45)) return el;
      }
    }
    return null;
  }

  function viewerOpen() {
    const viewers = document.querySelectorAll(
      '[role="dialog"], [aria-modal="true"], [data-testid="media-viewer"], [data-animate-modal-popup]'
    );
    return Array.from(viewers).some(el => visible(el) && avatarCandidates(el,180,Math.max(innerWidth,innerHeight)*1.2).some(img => {
      const r=img.getBoundingClientRect(), outer=el.getBoundingClientRect();
      return (outer.width >= innerWidth*0.75 || outer.height >= innerHeight*0.75) &&
        r.left+r.width/2 >= innerWidth*0.25 && r.left+r.width/2 <= innerWidth*0.75;
    }));
  }

  async function waitFor(find, deadline = stopAt) {
    while (active() && Date.now() < deadline) {
      const result = find();
      if (result) return result;
      await delay(200);
    }
    return null;
  }
  async function authorized(token) {
    if (!active()) return false;
    try {
      const result = await chrome.runtime.sendMessage({type:"recheck-profile-open",phone,token});
      return active() && result?.ok === true;
    } catch { return false; }
  }
  const statusText={
    connected:"Auto-opener connected - waiting for selected chat",
    chat:"Chat found - opening the profile",
    checking:"Checking the selected contact's profile",
    profile:"Profile image found - enlarging",
    opened:"Photo opened - right-click to import",
    "no-chat":"Chat header not found. Please open the photo manually.",
    "no-profile":"Profile control not found. Click the photo manually.",
    unverified:"Contact could not be verified. Check the contact before importing.",
    "not-enlarged":"Could not confirm enlargement. Click the profile photo if needed.",
    canceled:"Auto-opening stopped because you used WhatsApp."
  };
  let toast;
  async function stage(value) {
    if (!token) return;
    if (document.body) {
      if (!toast?.isConnected) {
        document.querySelector("#cm-photo-auto-status")?.remove();
        toast=document.createElement("div");
        toast.id="cm-photo-auto-status";
        toast.setAttribute("role","status");
        Object.assign(toast.style,{position:"fixed",bottom:"14px",left:"14px",maxWidth:"310px",padding:"10px 15px",borderRadius:"8px",background:"#163e37",color:"#fff",font:"13px/1.45 system-ui,sans-serif",boxShadow:"0 2px 12px #0005",zIndex:"2147483646",pointerEvents:"none"});
        document.body.appendChild(toast);
      }
      toast.textContent="Contact Manager: "+statusText[value];
    }
    try {await chrome.runtime.sendMessage({type:"profile-stage",stage:value,token});} catch {}
    if (["opened","no-chat","no-profile","unverified","not-enlarged","canceled"].includes(value)) {
      const currentToast=toast;
      setTimeout(()=>currentToast?.remove(),10000);
    }
  }
  function topProfilePhoto(p) {
    const box=p.getBoundingClientRect();
    return avatarCandidates(p,56,600).filter(img=>{
      const r=img.getBoundingClientRect();
      return r.top>=box.top&&r.top<box.top+Math.min(450,box.height*0.65);
    }).sort((a,b)=>b.getBoundingClientRect().width-a.getBoundingClientRect().width)[0];
  }

  async function run() {
    let last="";
    const mark=async value=>{last=value;await stage(value)};
    try {
      const permission=await chrome.runtime.sendMessage({type:"get-profile-intent"});
      if(!permission?.ok)return;
      phone=permission.phone;token=permission.token;name=permission.name;
      if(!/^[1-9]\d{7,14}$/.test(phone)||!active())return;
      await mark("connected");
      // Wait for a stable chat header, not the URL query which the SPA can drop.
      // Prefer matching the contact manager's name/number; otherwise open the
      // chat's Contact info text and match the displayed phone there.
      let stable=null,stableAt=0;
      const selected=await waitFor(()=>{
        const h=header();
        if(!h){stable=null;return null;}
        const verified=matchesContact(h,name)||directPhoneStillPresent();
        const img=avatarCandidates(h,18,140)[0];
        const control=verified&&img?img:headerInfoControl(h);
        if(!control){stable=null;return null;}
        if(stable!==control){stable=control;stableAt=Date.now();return null;}
        return Date.now()-stableAt>=1000?{h,control,verified}:null;
      });
      if(!selected){if(!canceled)await mark("no-chat");return;}
      if(!await authorized(token)||header()!==selected.h||!visible(selected.control))return;
      await mark(selected.verified?"chat":"checking");
      if(!active())return;
      if(!await authorized(token))return;
      // Re-evaluate the direct contact header after awaiting async extension operations.
      const currentlyVerified=matchesContact(selected.h,name)||directPhoneStillPresent();
      const control=currentlyVerified?(avatarCandidates(selected.h,18,140)[0]||headerInfoControl(selected.h)):headerInfoControl(selected.h);
      if(!control||!clickVisible(control,selected.h)){await mark("no-profile");return;}

      // Some WhatsApp layouts show a viewer directly; others open the contact
      // information drawer. Inspect only that visible drawer, not messages.
      const next=await waitFor(()=>{
        if(viewerOpen())return {viewer:true};
        const p=panel();
        if(!p)return null;
        const photo=topProfilePhoto(p);
        return photo?{p,photo}:null;
      },Math.min(stopAt,Date.now()+14000));
      if(canceled)return;
      if(!next){await mark("no-profile");return;}
      if(next.viewer){await mark(currentlyVerified?"opened":"unverified");return;}
      if(!currentlyVerified&&!matchesContact(next.p,name)){
        // The phone may render shortly after the drawer image.
        const identified=await waitFor(()=>matchesContact(next.p,name),Math.min(stopAt,Date.now()+6000));
        if(!identified){await mark("unverified");return;}
      }
      if(!await authorized(token)||!visible(next.photo))return;
      await mark("profile");
      if(!await authorized(token)||!clickVisible(next.photo,next.p)){await mark("no-profile");return;}
      const full=await waitFor(()=>viewerOpen(),Math.min(stopAt,Date.now()+8000));
      if(canceled)return;
      await mark(full?"opened":"not-enlarged");
    } catch {
      if(token&&!canceled)await mark("no-profile");
    } finally {
      if(canceled&&token&&last!=="opened")await stage("canceled");
      clean();
    }
  }
  run();
})();
