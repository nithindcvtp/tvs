TVS Contact Manager - Photo Import (v1.3.0)

SAFETY UPDATE
Versions 1.2.x must not use automatic photo opening. Version 1.3.0
removes all generic button and image fallbacks. It only chooses a verified
Contact info control/contact name and an explicitly labeled View photo
control containing a real, visible profile image. If no such image or
control exists, it stops. The normal manual right-click import is unchanged.

Update:
1. Replace the unpacked extension files (or download/extract this ZIP).
2. Reload the extension in chrome://extensions or edge://extensions and
   confirm version 1.3.0. Refresh Contact Manager with Ctrl+F5.
3. Edit the contact and click Import WhatsApp Photo.
4. If the photo is safely identified it opens. If unavailable or uncertain,
   the opener stops. You can open an available visible photo manually and
   right-click to import it. Verify the preview and save.

The extension never intentionally clicks Voice, Video, Call, Search, Send or
other unrelated controls, and does not use hidden data or WhatsApp APIs.
The website disables auto-opening for older extension versions. No new
browser permissions are needed. Import only photos you may store/share.
