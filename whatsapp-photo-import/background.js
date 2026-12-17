"use strict";
const MENU_ID = "import-contact-photo";
const MANAGER_PATTERN = "https://nithindcvtp.github.io/tvs/phone.html*";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Import into Contact Manager",
      contexts: ["image"],
      documentUrlPatterns: ["https://web.whatsapp.com/*"]
    });
  });
});

// Import reads only the selected visible image. The separate profile opener
// can navigate the visible UI after a matching, user-initiated import request.
// No cookies, chat text, internal WhatsApp objects or private endpoints are read.

function pendingImport() {
  if (location.origin !== "https://nithindcvtp.github.io" ||
      location.pathname !== "/tvs/phone.html") return null;
  const form = document.getElementById("formOverlay");
  const field = document.getElementById("waPhotoTransfer");
  return form?.classList.contains("open") && field?.dataset.importToken || null;
}

function pendingAutoImport() {
  if (location.origin !== "https://nithindcvtp.github.io" ||
      location.pathname !== "/tvs/phone.html") return null;
  const form = document.getElementById("formOverlay");
  const field = document.getElementById("waPhotoTransfer");
  if (!form?.classList.contains("open") || !field?.dataset.importToken ||
      field.dataset.importSafeVersion !== "1.3.0" ||
      !/^[1-9]\d{7,14}$/.test(field.dataset.importPhone || "")) return null;
  const started = Number(field.dataset.importStarted);
  if (!Number.isFinite(started) || started > Date.now() || Date.now() - started > 120000) return null;
  return {token:field.dataset.importToken,phone:field.dataset.importPhone,name:field.dataset.importName || ""};
}

const profileKey = id => "cm-profile-tab-" + id;
const MAX_AGE = 120000;
function managerUrl(url) {
  try {const u = new URL(url); return u.origin === "https://nithindcvtp.github.io" && u.pathname === "/tvs/phone.html";} catch {return false;}
}
function whatsappUrl(url) {
  try {return new URL(url).origin === "https://web.whatsapp.com";} catch {return false;}
}
async function getIntent(tabId) {
  const key = profileKey(tabId);
  const intent = (await chrome.storage.session.get(key))[key];
  if (!intent || Date.now() - intent.started > MAX_AGE) return null;
  return intent;
}
async function saveIntent(tabId,intent) {
  await chrome.storage.session.set({[profileKey(tabId)]:intent});
}
async function isCurrent(intent) {
  try {
    const active = await runInTab(intent.managerId,pendingAutoImport);
    return active?.token === intent.token && active.phone === intent.phone;
  } catch {return false;}
}
async function progress(intent,text,error=false) {
  try {await chrome.tabs.sendMessage(intent.managerId,{type:"profile-progress",token:intent.token,text,error});} catch {}
}
async function startProfileOpen(message,sender) {
  if (!sender.tab?.id || sender.frameId !== 0 || !managerUrl(sender.url)) return {ok:false};
  const active = await runInTab(sender.tab.id,pendingAutoImport);
  if (!active || active.token !== message.token || active.phone !== message.phone) return {ok:false,message:"The selected contact changed."};
  // Create a known tab first. Do not depend on the WhatsApp URL retaining the
  // phone query after the app redirects from /send to its main single-page UI.
  const already = await chrome.storage.session.get(null);
  for (const [key,old] of Object.entries(already)) {
    if (!key.startsWith("cm-profile-tab-")) continue;
    if (old?.managerId === sender.tab.id && old.token === active.token && Date.now()-old.started<MAX_AGE) return {ok:true};
    if (Date.now()-old.started>MAX_AGE) await chrome.storage.session.remove(key);
  }
  const target = await chrome.tabs.create({url:"about:blank",active:true,windowId:sender.tab.windowId,openerTabId:sender.tab.id});
  if (!target.id) return {ok:false};
  const intent={managerId:sender.tab.id,token:active.token,phone:active.phone,name:active.name,started:Date.now(),finished:false};
  await saveIntent(target.id,intent);
  try {
    await chrome.tabs.update(target.id,{url:"https://web.whatsapp.com/send?phone="+encodeURIComponent(active.phone)});
    await progress(intent,"WhatsApp tab opened. Waiting for the profile photo…");
    return {ok:true};
  } catch {
    await chrome.storage.session.remove(profileKey(target.id));
    return {ok:false,message:"Could not open WhatsApp. Use Open selected contact."};
  }
}
async function findSinglePending() {
  const managerTabs = await chrome.tabs.query({url:MANAGER_PATTERN});
  const pending=[];
  for (const tab of managerTabs) {
    try {
      const active=await runInTab(tab.id,pendingAutoImport);
      if(active?.token)pending.push({managerId:tab.id,token:active.token,phone:active.phone,name:active.name,started:Date.now(),finished:false});
    } catch {}
  }
  return pending.length===1?pending[0]:null;
}

async function getProfileAuthorization(message,sender) {
  if (!sender.tab?.id || sender.frameId !== 0 || !whatsappUrl(sender.url)) return {ok:false};
  const url=new URL(sender.url);
  let intent=await getIntent(sender.tab.id);
  // If the site used its direct-link fallback instead of the manager bridge,
  // recover ONLY the exact phone from the initial /send URL and one matching
  // pending manager form (or its explicitly identified opener tab).
  if (!intent && message.type==="get-profile-intent") {
    const pending=await findSinglePending();
    const urlPhone=url.searchParams.get("phone");
    const exactRoute=/^\/send\/?$/.test(url.pathname)&&urlPhone===pending?.phone;
    const linkedOpener=sender.tab.openerTabId===pending?.managerId;
    if(pending && (exactRoute||linkedOpener) && (!urlPhone||urlPhone===pending.phone)) {
      intent=pending;
      await saveIntent(sender.tab.id,intent);
    }
  }
  if (!intent || intent.finished || !await isCurrent(intent)) return {ok:false};
  if (url.searchParams.has("phone") && url.searchParams.get("phone") !== intent.phone) return {ok:false};
  if (message.type==="recheck-profile-open" && message.token !== intent.token) return {ok:false};
  return {ok:true,token:intent.token,phone:intent.phone,name:intent.name};
}
const STATUS = {
  "connected":"Auto-opener connected to WhatsApp.",
  "chat":"Chat header found. Opening the profile…",
  "checking":"Checking the visible contact info…",
  "profile":"Profile image found. Enlarging it…",
  "opened":"Profile photo opened. Right-click it to import.",
  "no-chat":"The chat header could not be found. Open the photo manually.",
  "no-profile":"No verified profile photo control was found. Automatic opening stopped.",
  "no-photo":"No visible profile photo was found. Nothing was clicked in the Contact info panel.",
  "unsafe-control":"The control could not be verified safely. Automatic opening stopped.",
  "unverified":"Could not verify the selected contact. Check the contact and open the photo manually.",
  "not-enlarged":"Could not confirm the enlarged photo. Click the visible profile photo if needed.",
  "canceled":"Automatic opening stopped because you interacted with WhatsApp."
};
async function receiveStatus(message,sender) {
  if (!sender.tab?.id || sender.frameId !== 0 || !whatsappUrl(sender.url)) return {ok:false};
  const intent=await getIntent(sender.tab.id), text=STATUS[message.stage];
  if (!intent || !text || intent.token !== message.token || !await isCurrent(intent)) return {ok:false};
  const done=["opened","no-chat","no-profile","no-photo","unsafe-control","unverified","not-enlarged","canceled"].includes(message.stage);
  if (done) await saveIntent(sender.tab.id,{...intent,finished:true});
  await progress(intent,text,done && message.stage!=="opened");
  return {ok:true};
}
chrome.runtime.onMessage.addListener((message,sender,respond) => {
  if (!message) return;
  let task;
  if (message.type==="start-profile-open") task=startProfileOpen(message,sender);
  else if (["get-profile-intent","recheck-profile-open"].includes(message.type)) task=getProfileAuthorization(message,sender);
  else if (message.type==="profile-stage") task=receiveStatus(message,sender);
  else return;
  task.then(respond,()=>respond({ok:false,message:"Extension could not connect."}));
  return true;
});
async function injectProfileOpener(tabId,tab) {
  if (!whatsappUrl(tab?.url)) return;
  const intent=await getIntent(tabId);
  if (!intent || intent.finished || !await isCurrent(intent)) return;
  try {
    await chrome.scripting.executeScript({target:{tabId},files:["open-profile.js"]});
  } catch {
    await progress(intent,"Waiting for WhatsApp's page script to start…");
  }
}
// Only tabs created by an explicit Contact Manager request are eligible.
chrome.tabs.onUpdated.addListener((tabId,change,tab) => {
  if ((change.status === "complete" || change.url) && whatsappUrl(tab.url)) injectProfileOpener(tabId,tab).catch(()=>{});
});
chrome.tabs.onRemoved.addListener(tabId=>{chrome.storage.session.remove(profileKey(tabId)).catch(()=>{});});

// Toolbar button is a manual retry on the same tracked tab. It does not
// search unrelated chats, and still verifies the selected contact.
chrome.action.onClicked.addListener(async tab => {
  try {
    if (!tab?.id || !whatsappUrl(tab.url)) return;
    let intent=await getIntent(tab.id);
    if (!intent || !await isCurrent(intent)) {
      // An explicit retry on the current WhatsApp tab can recover a lost
      // navigation event, but still requires a single active selected contact.
      intent=await findSinglePending();
      if(!intent){
        await runInTab(tab.id,()=>alert("Open Import WhatsApp Photo from Contact Manager first."));
        return;
      }
    }
    await saveIntent(tab.id,{...intent,finished:false});
    await injectProfileOpener(tab.id,tab);
  } catch {}
});

function readSelectedPhoto(srcUrl) {
  if (location.origin !== "https://web.whatsapp.com") throw new Error("Open WhatsApp Web first.");
  // Only an image explicitly chosen in the native context menu is read.
  // It must still be rendered and visible. Do not request a hidden original.
  const img = Array.from(document.images).find(image => {
    if ((image.currentSrc || image.src) !== srcUrl && image.src !== srcUrl) return false;
    const r = image.getBoundingClientRect();
    const style = getComputedStyle(image);
    return image.complete && image.naturalWidth > 0 && image.naturalHeight > 0 &&
      r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 &&
      r.left < innerWidth && r.top < innerHeight &&
      style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
  });
  if (!img) throw new Error("Open the visible profile photo, then right-click directly on it.");
  const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Photo conversion is unavailable.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  try {
    const data = canvas.toDataURL("image/jpeg", 0.92);
    if (!data.startsWith("data:image/jpeg;base64,") || data.length > 7 * 1024 * 1024) {
      throw new Error("This photo is too large to import.");
    }
    return data;
  } catch (error) {
    if (error.name === "SecurityError") {
      throw new Error("This image cannot be exported by the browser. Use a photo file you have permission to upload.");
    }
    throw error;
  }
}

function attachPhoto(token, data) {
  if (location.origin !== "https://nithindcvtp.github.io" ||
      location.pathname !== "/tvs/phone.html") return false;
  const form = document.getElementById("formOverlay");
  const field = document.getElementById("waPhotoTransfer");
  if (!form?.classList.contains("open") || field?.dataset.importToken !== token ||
      typeof data !== "string" || !data.startsWith("data:image/jpeg;base64,") ||
      data.length > 7 * 1024 * 1024) return false;
  const binary = atob(data.slice("data:image/jpeg;base64,".length));
  if (binary.length > 5 * 1024 * 1024) return false;
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const file = new File([bytes], "whatsapp-profile-photo.jpg", {type:"image/jpeg"});
  const transfer = new DataTransfer();
  transfer.items.add(file);
  field.files = transfer.files;
  field.dispatchEvent(new Event("change", {bubbles:true}));
  return true;
}

async function runInTab(tabId, func, args = []) {
  const result = await chrome.scripting.executeScript({target:{tabId},func,args});
  return result[0]?.result;
}

async function notifyError(tabId, message) {
  try {
    await runInTab(tabId, (text) => alert("Contact Manager: " + text), [message]);
  } catch {
    // A navigation may have revoked activeTab. Keep the error on the icon.
    await chrome.action.setBadgeText({text:"!"});
    await chrome.action.setTitle({title:"Photo import: " + message});
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.id || !info.srcUrl ||
      (info.frameId != null && info.frameId !== 0)) return;
  try {
    if (new URL(info.pageUrl).origin !== "https://web.whatsapp.com") return;
    const all = await chrome.tabs.query({url:MANAGER_PATTERN});
    const ready = [];
    for (const candidate of all) {
      try {
        const token = await runInTab(candidate.id, pendingImport);
        if (typeof token === "string" && token) ready.push({tab:candidate,token});
      } catch { /* Not an available manager form. */ }
    }
    if (ready.length !== 1) {
      throw new Error(ready.length === 0 ?
        "Open a contact in the Contact Manager, click Edit and Import WhatsApp Photo first." :
        "More than one contact is waiting for a photo. Cancel the other import and retry.");
    }
    const data = await runInTab(tab.id, readSelectedPhoto, [info.srcUrl]);
    if (!data) throw new Error("The selected photo is not available to import.");
    const target = ready[0];
    const accepted = await runInTab(target.tab.id, attachPhoto, [target.token, data]);
    if (!accepted) throw new Error("The contact import was canceled or changed. Start a new import.");
    await chrome.action.setBadgeText({text:""});
    await chrome.action.setTitle({title:"Contact Manager Photo Import"});
    // Returning to the manager shows the pending preview; only the user's Save
    // button uploads the photo using the site's existing storage flow.
    await chrome.tabs.update(target.tab.id,{active:true});
    await chrome.windows.update(target.tab.windowId,{focused:true});
  } catch (error) {
    await notifyError(tab.id, error?.message || "Could not import the selected photo.");
  }
});
