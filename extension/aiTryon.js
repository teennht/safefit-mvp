// SafeFit: Module chụp khung hình Camera và mặc thử AI chân thực KHÔNG CẦN API KEY.
// Mặc định kết nối trực tiếp mô hình Virtual Try-On công khai miễn phí (OOTDiffusion & IDM-VTON)
// và vẫn hỗ trợ tùy chọn nâng cao Google Gemini / FASHN AI nếu người dùng muốn dùng khóa riêng.
(() => {
  "use strict";
  if (globalThis.SafeFitAI) return;

const CATEGORY_EN = {
  shirt: "button-down collared shirt",
  polo: "polo shirt",
  tee: "t-shirt",
  dress: "one-piece dress",
  pants: "trousers / pants",
  skirt: "skirt"
};

const FABRIC_EN = {
  none: "structured non-stretch woven fabric (like denim, linen, or crisp poplin)",
  medium: "medium-weight breathable cotton twill fabric",
  high: "soft stretchy jersey knit fabric"
};

// Chụp 1 khung hình sạch từ webcam (đã lật gương tự nhiên, không dính nút hay nhãn HUD)
function captureCleanVideoFrame(video, maxDim = 896) {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new Error("Camera chưa sẵn sàng. Bạn hãy bật Camera trước rồi bấm chụp nhé.");
  }
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.9);
}

// Tạo ảnh sản phẩm nền trắng chuẩn phòng chụp nếu người dùng chưa tải ảnh áo riêng
function synthesizeGarmentPhoto(product) {
  const w = 512, h = 640;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  const hex = /^#?[0-9a-f]{6}$/i.test(String(product?.colorHex || "")) ? product.colorHex : "#c5bbf5";
  const clean = hex.replace("#", "");
  const n = parseInt(clean, 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const shade = (f) => `rgb(${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * f)))).join(",")})`;

  const grad = ctx.createLinearGradient(96, 0, 416, 0);
  grad.addColorStop(0, shade(0.84));
  grad.addColorStop(0.45, shade(1.04));
  grad.addColorStop(1, shade(0.8));

  const cat = product?.category || "shirt";
  ctx.fillStyle = grad;
  ctx.strokeStyle = shade(0.65);
  ctx.lineWidth = 3;

  if (cat === "pants") {
    ctx.beginPath();
    ctx.moveTo(156, 70); ctx.lineTo(356, 70);
    ctx.lineTo(382, 570); ctx.lineTo(276, 570);
    ctx.lineTo(256, 235); ctx.lineTo(236, 570);
    ctx.lineTo(130, 570); ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (cat === "skirt") {
    ctx.beginPath();
    ctx.moveTo(176, 95); ctx.lineTo(336, 95);
    ctx.quadraticCurveTo(388, 320, 424, 555);
    ctx.quadraticCurveTo(256, 580, 88, 555);
    ctx.quadraticCurveTo(124, 320, 176, 95);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (cat === "dress") {
    ctx.beginPath();
    ctx.moveTo(186, 85); ctx.quadraticCurveTo(256, 145, 326, 85);
    ctx.lineTo(366, 125); ctx.quadraticCurveTo(340, 260, 342, 300);
    ctx.quadraticCurveTo(405, 440, 424, 570);
    ctx.quadraticCurveTo(256, 592, 88, 570);
    ctx.quadraticCurveTo(107, 440, 170, 300);
    ctx.quadraticCurveTo(172, 260, 146, 125);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else {
    const isLong = cat === "shirt";
    ctx.beginPath();
    ctx.moveTo(192, 105);
    ctx.quadraticCurveTo(256, 155, 320, 105);
    ctx.lineTo(385, 130);
    if (isLong) {
      ctx.lineTo(458, 435); ctx.lineTo(405, 450); ctx.lineTo(356, 235);
    } else {
      ctx.lineTo(445, 255); ctx.lineTo(388, 286); ctx.lineTo(352, 222);
    }
    ctx.lineTo(356, 535);
    ctx.quadraticCurveTo(256, 552, 156, 535);
    ctx.lineTo(160, 222);
    if (isLong) {
      ctx.lineTo(107, 450); ctx.lineTo(54, 435); ctx.lineTo(127, 130);
    } else {
      ctx.lineTo(124, 286); ctx.lineTo(67, 255); ctx.lineTo(127, 130);
    }
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    if (cat === "shirt" || cat === "polo") {
      ctx.beginPath(); ctx.moveTo(256, 146); ctx.lineTo(256, cat === "shirt" ? 536 : 275); ctx.stroke();
      ctx.fillStyle = "#f9f8f4";
      for (let i = 0; i < (cat === "shirt" ? 5 : 2); i++) {
        ctx.beginPath(); ctx.arc(256, 185 + i * 74, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  return c.toDataURL("image/jpeg", 0.92);
}

function splitDataUrl(dataUrl) {
  const m = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], base64: m[2] };
}

async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return await res.blob();
}

function useBgProxy() {
  return typeof location !== "undefined"
    && location.protocol !== "chrome-extension:"
    && typeof chrome !== "undefined"
    && !!chrome.runtime?.sendMessage;
}

function sendBgNet(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: "SAFEFIT_AI_NET", ...payload }, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message || "Không kết nối được dịch vụ nền SafeFit."));
        return;
      }
      resolve(res || { ok: false, status: 0, error: "Không có phản hồi." });
    });
  });
}

async function netFetchText(url, opts = {}) {
  if (useBgProxy()) {
    const res = await sendBgNet({
      op: "fetch",
      url,
      method: opts.method || "GET",
      headers: opts.headers,
      body: opts.body
    });
    if (!res.ok && res.error) throw new Error(res.error);
    return { ok: !!res.ok, status: res.status || 0, text: res.text || "" };
  }
  const resp = await fetch(url, opts);
  return { ok: resp.ok, status: resp.status, text: await resp.text() };
}

async function ensureDataUrl(src) {
  if (!src) return null;
  if (src.startsWith("data:")) return src;
  if (useBgProxy()) {
    const res = await sendBgNet({ op: "dataurl", url: src });
    if (res.ok && res.dataUrl) return res.dataUrl;
    throw new Error(res.error || "Không tải được ảnh sản phẩm để gửi sang AI.");
  }
  const res = await fetch(src);
  if (!res.ok) throw new Error("Không tải được ảnh sản phẩm để gửi sang AI.");
  const blob = await res.blob();
  return await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error("Không đọc được dữ liệu ảnh sản phẩm."));
    fr.readAsDataURL(blob);
  });
}

// Gọi Gradio Public API (OOTDiffusion / IDM-VTON trên Hugging Face Spaces — HOÀN TOÀN MIỄN PHÍ, KHÔNG CẦN API KEY)
async function uploadToGradio(baseUrl, apiPrefix, dataUrl, filename) {
  const uploadUrl = `${baseUrl}${apiPrefix}/upload`;
  let ok, status, text;
  if (useBgProxy()) {
    const res = await sendBgNet({ op: "upload", url: uploadUrl, dataUrl, filename });
    if (!res.ok && res.error) throw new Error(res.error);
    ok = !!res.ok; status = res.status; text = res.text || "";
  } else {
    const blob = await dataUrlToBlob(dataUrl);
    const fd = new FormData();
    fd.append("files", blob, filename);
    const resp = await fetch(uploadUrl, { method: "POST", body: fd });
    ok = resp.ok; status = resp.status; text = await resp.text();
  }
  if (!ok) throw new Error(`Không tải ảnh lên máy chủ AI miễn phí (${status}).`);
  const paths = JSON.parse(text);
  const path = Array.isArray(paths) ? paths[0] : paths?.path;
  if (!path) throw new Error("Máy chủ AI không trả về đường dẫn ảnh tải lên.");
  return { path, orig_name: filename, meta: { _type: "gradio.FileData" } };
}

async function callGradioEndpoint(baseUrl, apiPrefix, endpoint, dataPayload, onProgress) {
  const callRes = await netFetchText(`${baseUrl}${apiPrefix}/call/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: dataPayload })
  });
  if (!callRes.ok) throw new Error(`Máy chủ AI miễn phí đang bận (${callRes.status}).`);
  const { event_id: eventId } = JSON.parse(callRes.text || "{}");
  if (!eventId) throw new Error("Không nhận được mã hàng chờ từ máy chủ AI.");

  onProgress?.("Đang xử lý ảnh mặc thử trên GPU miễn phí (khoảng 15 đến 35 giây)…");
  const sseRes = await netFetchText(`${baseUrl}${apiPrefix}/call/${endpoint}/${encodeURIComponent(eventId)}`);
  if (!sseRes.ok) throw new Error(`Lỗi kết nối nhận ảnh từ AI (${sseRes.status}).`);
  const text = sseRes.text;

  // Tách sự kiện complete hoặc error trong luồng SSE của Gradio
  const blocks = text.split(/\r?\n\r?\n/);
  for (const blk of blocks) {
    const evMatch = blk.match(/^event:\s*(.+)$/m);
    const dataMatch = blk.match(/^data:\s*(.+)$/m);
    const ev = evMatch?.[1]?.trim();
    if (ev === "error") {
      throw new Error("Hàng chờ GPU miễn phí đang quá tải. Bạn vui lòng bấm thử lại sau vài giây nhé.");
    }
    if (ev === "complete" && dataMatch) {
      const parsed = JSON.parse(dataMatch[1]);
      // Trích URL ảnh đầu tiên trong mảng kết quả của Gradio (Image hoặc Gallery)
      const findImgUrl = (val) => {
        if (!val) return null;
        if (typeof val === "string" && /^https?:\/\//i.test(val)) return val;
        if (Array.isArray(val)) {
          for (const item of val) {
            const found = findImgUrl(item);
            if (found) return found;
          }
          return null;
        }
        if (typeof val === "object") {
          if (val.image) return findImgUrl(val.image);
          if (val.url && /^https?:\/\//i.test(val.url)) return val.url;
          if (val.path) return `${baseUrl}${apiPrefix}/file=${val.path}`;
        }
        return null;
      };
      const outUrl = findImgUrl(parsed);
      if (outUrl) return outUrl;
    }
  }
  throw new Error("AI chưa trả về ảnh kết quả. Bạn hãy thử bấm tạo lại nhé.");
}

async function runFreePublicTryOn({ personDataUrl, garmentDataUrl, product, onProgress }) {
  const cat = product?.category || "shirt";
  const isUpper = cat === "shirt" || cat === "polo" || cat === "tee";

  // 1) Ưu tiên OOTDiffusion (hỗ trợ cả áo, quần/váy và đầm liền)
  try {
    const base = "https://levihsu-ootdiffusion.hf.space";
    const prefix = "/gradio_api";
    onProgress?.("Đang gửi ảnh tới AI mặc thử miễn phí (OOTDiffusion)…");
    const [pFile, gFile] = await Promise.all([
      uploadToGradio(base, prefix, personDataUrl, "person.jpg"),
      uploadToGradio(base, prefix, garmentDataUrl, "garment.jpg")
    ]);
    const endpoint = isUpper ? "process_hd" : "process_dc";
    const dcCategory = cat === "dress" ? "Dress" : isUpper ? "Upper-body" : "Lower-body";
    const payload = isUpper
      ? [pFile, gFile, 1, 20, 2.0, -1]
      : [pFile, gFile, dcCategory, 1, 20, 2.0, -1];
    const resultUrl = await callGradioEndpoint(base, prefix, endpoint, payload, onProgress);
    const dataUrl = await ensureDataUrl(resultUrl).catch(() => resultUrl);
    return { imageDataUrl: dataUrl, note: "Đã tạo ảnh mặc thử AI miễn phí thành công!" };
  } catch (err1) {
    console.warn("[SafeFit Free AI] OOTDiffusion fallback:", err1);
  }

  // 2) Tự động dự phòng sang IDM-VTON miễn phí
  try {
    const base = "https://yisol-idm-vton.hf.space";
    const prefix = "";
    onProgress?.("Đang chuyển sang máy chủ AI dự phòng miễn phí (IDM VTON)…");
    const [pFile, gFile] = await Promise.all([
      uploadToGradio(base, prefix, personDataUrl, "person.jpg"),
      uploadToGradio(base, prefix, garmentDataUrl, "garment.jpg")
    ]);
    const desc = `${CATEGORY_EN[cat] || "garment"} ${product?.name || ""}`.trim();
    const editorObj = { background: pFile, layers: [], composite: null };
    const resultUrl = await callGradioEndpoint(base, prefix, "tryon", [editorObj, gFile, desc, true, false, 25, 42], onProgress);
    const dataUrl = await ensureDataUrl(resultUrl).catch(() => resultUrl);
    return { imageDataUrl: dataUrl, note: "Đã tạo ảnh mặc thử AI miễn phí thành công!" };
  } catch (err2) {
    console.warn("[SafeFit Free AI] IDM-VTON fallback failed:", err2);
    throw new Error("Máy chủ AI miễn phí công cộng hiện đang đông người dùng. Bạn hãy thử bấm lại sau ít phút hoặc bật Tùy chọn nâng cao bên dưới để dùng khóa AI riêng nhé.");
  }
}

function buildTryOnPrompt(product, fitSummary) {
  const catName = CATEGORY_EN[product?.category] || "garment";
  const fabricDesc = FABRIC_EN[product?.fabric] || FABRIC_EN.medium;
  const fitLine = fitSummary
    ? `Fit profile for Size ${product?.size || "M"}: ${fitSummary}. Render realistic fabric drape, ease, and wrinkles matching this exact fit.`
    : "Render natural, well-proportioned fabric drape and realistic wrinkles.";
  return [
    "You are a professional virtual try-on photography engine.",
    "Image 1 is a photo of a real person. Image 2 is the target clothing item.",
    `Dress the person in Image 1 wearing the exact ${catName} shown in Image 2 (${product?.name || ""}, ${fabricDesc}).`,
    "Completely replace their original conflicting garment cleanly with natural neck, shoulder, collar, sleeve, and hem transitions.",
    fitLine,
    "Keep the person's face, expression, hair, skin tone, body pose, hands, lighting, and room background 100% identical to Image 1.",
    "Output a single photorealistic photograph with no text, watermarks, or overlays."
  ].join(" ");
}

async function runGeminiTryOn({ apiKey, personDataUrl, garmentDataUrl, prompt }) {
  const person = splitDataUrl(personDataUrl);
  if (!person) throw new Error("Ảnh chụp chưa đúng định dạng.");
  const parts = [
    { text: prompt },
    { inlineData: { mimeType: person.mimeType, data: person.base64 } }
  ];
  const garment = splitDataUrl(garmentDataUrl);
  if (garment) parts.push({ inlineData: { mimeType: garment.mimeType, data: garment.base64 } });

  const models = ["gemini-2.5-flash-image", "gemini-2.0-flash-exp-image-generation"];
  let lastErr = null;
  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await netFetchText(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseModalities: ["IMAGE", "TEXT"] }
      })
    });
    let json = {};
    try { json = JSON.parse(resp.text || "{}"); } catch { /* bỏ qua */ }
    if (!resp.ok) {
      const msg = json?.error?.message || `Lỗi dịch vụ Gemini (${resp.status})`;
      lastErr = new Error(msg);
      if (resp.status === 404 || /not found|not supported/i.test(msg)) continue;
      throw lastErr;
    }
    for (const cand of json?.candidates || []) {
      for (const p of cand?.content?.parts || []) {
        const inline = p.inlineData || p.inline_data;
        if (inline?.data) {
          const mime = inline.mimeType || inline.mime_type || "image/png";
          return { imageDataUrl: `data:${mime};base64,${inline.data}`, note: "Đã tạo ảnh mặc thử chân thực bằng Google Gemini" };
        }
      }
    }
    lastErr = new Error("AI chưa trả về ảnh kết quả. Bạn hãy thử chụp lại ở nơi đủ sáng hơn nhé.");
  }
  throw lastErr || new Error("Không thể tạo ảnh thử đồ AI lúc này.");
}

async function runFashnTryOn({ apiKey, personDataUrl, garmentDataUrl, category }) {
  const fashnCat = category === "dress" ? "one-pieces" : (category === "pants" || category === "skirt") ? "bottoms" : "tops";
  const runResp = await netFetchText("https://api.fashn.ai/v1/run", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model_name: "tryon-v1.6",
      inputs: { model_image: personDataUrl, garment_image: garmentDataUrl, category: fashnCat }
    })
  });
  let runJson = {};
  try { runJson = JSON.parse(runResp.text || "{}"); } catch { /* bỏ qua */ }
  if (!runResp.ok || !runJson.id) {
    throw new Error(runJson?.error?.message || runJson?.message || `Không gọi được FASHN AI (${runResp.status}).`);
  }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const stResp = await netFetchText(`https://api.fashn.ai/v1/status/${encodeURIComponent(runJson.id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    let stJson = {};
    try { stJson = JSON.parse(stResp.text || "{}"); } catch { /* bỏ qua */ }
    if (stJson.status === "completed") {
      const out = Array.isArray(stJson.output) ? stJson.output[0] : stJson.output;
      if (!out) throw new Error("FASHN AI không trả về đường dẫn ảnh kết quả.");
      return { imageDataUrl: out, note: "Đã tạo ảnh mặc thử chân thực bằng FASHN AI" };
    }
    if (stJson.status === "failed" || stJson.error) {
      throw new Error(stJson?.error?.message || "FASHN AI xử lý không thành công.");
    }
  }
  throw new Error("Quá thời gian chờ phản hồi từ FASHN AI.");
}

async function generatePhotorealisticTryOn({ provider = "free", apiKey = "", personDataUrl, product, fitSummary = "", onProgress } = {}) {
  if (!personDataUrl) throw new Error("Chưa có ảnh chụp của bạn để mặc thử.");

  const garmentDataUrl = product?.image
    ? await ensureDataUrl(product.image)
    : synthesizeGarmentPhoto(product);

  const cleanKey = String(apiKey || "").trim();
  if (provider === "free" || !cleanKey) {
    return runFreePublicTryOn({ personDataUrl, garmentDataUrl, product, onProgress });
  }
  if (provider === "fashn") {
    return runFashnTryOn({ apiKey: cleanKey, personDataUrl, garmentDataUrl, category: product?.category });
  }
  return runGeminiTryOn({ apiKey: cleanKey, personDataUrl, garmentDataUrl, prompt: buildTryOnPrompt(product, fitSummary) });
}

globalThis.SafeFitAI = {
  captureCleanVideoFrame,
  synthesizeGarmentPhoto,
  generatePhotorealisticTryOn
};
})();
