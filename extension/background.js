// SafeFit – Background Service Worker (Manifest V3).
// Điều phối mở nền tảng Web cá nhân (Dashboard) và tiêm SafeFit theo yêu cầu trên trang mua sắm bất kỳ.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return;

  if (message.type === "OPEN_DASHBOARD") {
    const tab = message.tab ? `#${encodeURIComponent(message.tab)}` : "";
    const url = chrome.runtime.getURL(`dashboard.html${tab}`);
    chrome.tabs.query({ url: chrome.runtime.getURL("dashboard.html") + "*" }, (tabs) => {
      if (tabs && tabs.length) {
        const existing = tabs[0];
        chrome.tabs.update(existing.id, { active: true, url });
        if (existing.windowId) chrome.windows.update(existing.windowId, { focused: true });
      } else {
        chrome.tabs.create({ url });
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === "INJECT_ACTIVE_TAB") {
    const tabId = message.tabId || sender?.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false, error: "Không xác định được tab hiện tại." });
      return;
    }
    chrome.scripting.insertCSS({ target: { tabId }, files: ["content.css"] })
      .then(() => chrome.scripting.executeScript({ target: { tabId }, files: ["libs/mediapipe/wasm/vision_wasm_internal.js", "storage.js", "aiTryon.js", "content.js"] }))
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Không thể kích hoạt trên trang này." }));
    return true;
  }

  // Cầu nối mạng cho tính năng Thử đồ AI khi chạy trên trang mua sắm (tránh lỗi CORS của Content Script)
  if (message.type === "SAFEFIT_AI_NET") {
    const url = String(message.url || "");
    if (!/^https:\/\//i.test(url)) {
      sendResponse({ ok: false, status: 400, error: "URL không hợp lệ." });
      return true;
    }

    (async () => {
      try {
        if (message.op === "ocr") {
          const fd = new FormData();
          fd.append("apikey", "helloworld");
          fd.append("base64Image", String(message.dataUrl || ""));
          fd.append("OCREngine", "2");
          fd.append("isTable", "true");
          fd.append("isOverlayRequired", "true");
          fd.append("scale", "true");
          const resp = await fetch(url, { method: "POST", body: fd });
          const text = await resp.text();
          sendResponse({ ok: resp.ok, status: resp.status, text });
          return;
        }

        if (message.op === "upload") {
          const m = String(message.dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
          if (!m) throw new Error("Dữ liệu ảnh không hợp lệ.");
          const bin = atob(m[2]);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const blob = new Blob([bytes], { type: m[1] || "image/jpeg" });
          const fd = new FormData();
          fd.append("files", blob, message.filename || "image.jpg");
          const resp = await fetch(url, { method: "POST", body: fd });
          const text = await resp.text();
          sendResponse({ ok: resp.ok, status: resp.status, text });
          return;
        }

        if (message.op === "dataurl") {
          const resp = await fetch(url);
          if (!resp.ok) throw new Error(`Không tải được ảnh (${resp.status}).`);
          const buf = new Uint8Array(await resp.arrayBuffer());
          const mime = resp.headers.get("content-type")?.split(";")[0] || "image/jpeg";
          let bin = "";
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
          }
          sendResponse({ ok: true, status: resp.status, dataUrl: `data:${mime};base64,${btoa(bin)}` });
          return;
        }

        const resp = await fetch(url, {
          method: message.method || "GET",
          headers: message.headers || undefined,
          body: message.body ?? undefined
        });
        const text = await resp.text();
        sendResponse({ ok: resp.ok, status: resp.status, text });
      } catch (err) {
        sendResponse({ ok: false, status: 0, error: err?.message || "Lỗi kết nối mạng." });
      }
    })();
    return true;
  }
});
