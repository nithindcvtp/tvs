"use strict";
// A direct /send link is only a signal to check for a corresponding user
// request. The script otherwise exits without reading the WhatsApp UI.
(() => {
  const initial = new URL(location.href);
  const phone = initial.searchParams.get("phone") || "";
  if (location.origin !== "https://web.whatsapp.com" ||
      !/^\/send\/?$/.test(initial.pathname) || !/^[1-9]\d{7,14}$/.test(phone)) return;

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stopAt = Date.now() + 45000;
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
    return Array.from(document.querySelectorAll("#main header, main header")).find(visible);
  }
  function directPhoneStillPresent() {
    return new URL(location.href).searchParams.get("phone") === phone;
  }
  function panel() {
    const strongCandidates = document.querySelectorAll(
      '[data-testid="contact-info-drawer"], [data-testid="contact-info"], [data-testid="drawer-right"], aside, [role="complementary"]'
    );
    for (const candidate of strongCandidates) {
      if (visible(candidate) && avatarCandidates(candidate,72,520).length) return candidate;
    }
    // A visible "Contact info" heading provides a layout-independent fallback.
    // Walk up only to the narrow right-hand drawer, not the message area.
    for (const label of document.querySelectorAll('h1,h2,h3,[role="heading"],span,[title],[aria-label]')) {
      if (!visible(label) || label.children.length > 2) continue;
      const texts = [label.textContent,label.getAttribute("title"),label.getAttribute("aria-label")];
      if (!texts.some(t => normalizedName(t) === "contact info")) continue;
      for (let el = label.parentElement, i = 0; el && i < 7; el = el.parentElement, i++) {
        const r = el.getBoundingClientRect();
        if (r.width >= 200 && r.width <= innerWidth * 0.65 && r.left >= innerWidth * 0.35 &&
            avatarCandidates(el,72,520).length) return el;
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
  async function run() {
    try {
      const permission = await chrome.runtime.sendMessage({type:"authorize-profile-open",phone});
      if (!permission?.ok || !active()) return;
      const token = permission.token;
      const name = permission.name;
      // A matching visible contact label is preferred. When the direct phone
      // route is still present, it also establishes the requested chat target.
      let stableAvatar = null, stableSince = 0;
      const selected = await waitFor(() => {
        const h = header();
        if (!h || (!matchesContact(h,name) && !directPhoneStillPresent())) {
          stableAvatar = null;
          return null;
        }
        const img = avatarCandidates(h,20,130)[0];
        if (!img) { stableAvatar = null; return null; }
        if (stableAvatar !== img) { stableAvatar = img; stableSince=Date.now(); return null; }
        return Date.now() - stableSince >= 700 ? {header:h,img} : null;
      });
      if (!selected || !await authorized(token) || !visible(selected.img) ||
          header() !== selected.header || (!matchesContact(selected.header,name) && !directPhoneStillPresent())) return;
      const headerWasVerified = matchesContact(selected.header,name) || directPhoneStillPresent();
      // The actual displayed chat avatar is the same control the user clicks.
      // No image bytes are read here. React/DOM event bubbling handles the click.
      selected.img.click();

      const next = await waitFor(() => {
        if (viewerOpen()) return {viewer:true};
        const p = panel();
        if (!p) return null;
        const box = p.getBoundingClientRect();
        const photos = avatarCandidates(p,72,520).filter(img => {
          const r = img.getBoundingClientRect();
          return r.top >= box.top && r.top < box.top + Math.min(420, box.height*0.55);
        }).sort((a,b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
        if (!photos[0]) return null;
        return {panel:p,img:photos[0]};
      },Math.min(stopAt,Date.now()+6500));
      // Some WhatsApp layouts enlarge directly from the avatar. Others open
      // Contact info first; in that case click its top visible profile image.
      if (!next || next.viewer) return;
      if (!await authorized(token) || viewerOpen() || !visible(next.img) ||
          (!headerWasVerified && !matchesContact(next.panel,name))) return;
      next.img.click();
      // Import remains a separate, explicit right-click action.
    } catch {
      // If WhatsApp changes the layout, leave the normal interface untouched
      // and allow the user to open the profile photo manually.
    } finally { clean(); }
  }
  run();
})();
