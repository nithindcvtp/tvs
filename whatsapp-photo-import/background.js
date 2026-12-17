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
      !/^[1-9]\d{7,14}$/.test(field.dataset.importPhone || "")) return null;
  const started = Number(field.dataset.importStarted);
  if (!Number.isFinite(started) || started > Date.now() || Date.now() - started > 120000) return null;
  return {token:field.dataset.importToken,phone:field.dataset.importPhone,name:field.dataset.importName || ""};
}

// Authorize only a direct link for the exact selected phone number, and only
// while one contact form is waiting for the photo. Recheck before each click.
async function authorizeProfileOpen(message, sender) {
  if (!sender.tab?.id || sender.frameId !== 0) return {ok:false};
  let url;
  try { url = new URL(sender.url); } catch { return {ok:false}; }
  if (url.origin !== "https://web.whatsapp.com" ||
      !/^[1-9]\d{7,14}$/.test(message.phone || "")) return {ok:false};
  const isFirst = message.type === "authorize-profile-open";
  if (isFirst && (!/^\/send\/?$/.test(url.pathname) ||
      url.searchParams.get("phone") !== message.phone)) return {ok:false};
  if (!isFirst && url.searchParams.has("phone") &&
      url.searchParams.get("phone") !== message.phone) return {ok:false};
  const tabs = await chrome.tabs.query({url:MANAGER_PATTERN});
  const ready = [];
  for (const tab of tabs) {
    try {
      const request = await runInTab(tab.id, pendingAutoImport);
      if (request?.token) ready.push(request);
    } catch { /* No manager import is active in this tab. */ }
  }
  if (ready.length !== 1 || ready[0].phone !== message.phone ||
      (!isFirst && ready[0].token !== message.token)) return {ok:false};
  return {ok:true,token:ready[0].token,name:ready[0].name};
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || !["authorize-profile-open","recheck-profile-open"].includes(message.type)) return;
  authorizeProfileOpen(message,sender).then(respond, () => respond({ok:false}));
  return true;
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
