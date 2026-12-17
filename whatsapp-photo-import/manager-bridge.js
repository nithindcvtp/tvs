"use strict";
(() => {
  // A tiny bridge on the contact manager only. No WhatsApp data is read here.
  if (location.origin !== "https://nithindcvtp.github.io" || location.pathname !== "/tvs/phone.html") return;
  document.documentElement.dataset.cmPhotoBridge = "1.3";
  document.documentElement.dataset.cmPhotoExtensionVersion = "1.3.0";
  const current = () => {
    const field = document.getElementById("waPhotoTransfer");
    const form = document.getElementById("formOverlay");
    if (!form?.classList.contains("open") || !field?.dataset.importToken ||
        field.dataset.importSafeVersion !== "1.3.0") return null;
    return {token:field.dataset.importToken,phone:field.dataset.importPhone};
  };
  function status(token, text, error=false) {
    if (current()?.token !== token) return;
    const el = document.getElementById("waPhotoStatus");
    if (!el) return;
    el.textContent = text;
    el.dataset.error = error ? "true" : "false";
  }
  document.addEventListener("cm-photo-open", async () => {
    const request = current();
    if (!request || !/^[1-9]\d{7,14}$/.test(request.phone || "")) return;
    try {
      const result = await chrome.runtime.sendMessage({type:"start-profile-open",...request});
      if (!result?.ok) status(request.token,result?.message || "Could not open automatically. Use Open selected contact.",true);
    } catch {
      status(request.token,"Extension is not responding. Reload the extension and this page, or use Open selected contact.",true);
    }
  });
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "profile-progress") status(message.token,message.text,!!message.error);
  });
})();
