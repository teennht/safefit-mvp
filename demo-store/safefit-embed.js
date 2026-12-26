// SafeFit B2B Embed Widget – Bản mẫu nhúng trực tiếp cho website Local Brand (không cần cài Extension).
// Minh họa dòng doanh thu B2B và giải pháp Mobile Web/Widget (Mục 7 BMC & Mục 8.3.2 Báo cáo).
(() => {
  "use strict";
  const STORAGE_KEY = "safefitEmbedProfileV1";

  function readProfile() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch { return null; }
  }
  function saveProfile(p) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  }

  function evaluateSize(sizeRow, profile, fabric = "medium") {
    const chestBody = Number(profile.chest) || (profile.height && profile.weight ? Math.round(0.48 * profile.height + 0.12 * profile.weight + 1) : 86);
    const waistBody = Number(profile.waist) || Math.round(chestBody * 0.81);
    const shift = fabric === "none" ? 2 : fabric === "high" ? -2 : 0;
    const checks = [];
    if (sizeRow.chest) {
      const d = sizeRow.chest - chestBody;
      const lo = 6 + shift, hi = 18 + shift;
      const dist = d < lo ? lo - d : d > hi ? d - hi : 0;
      const status = d < 0 ? "Chật" : d < lo ? "Hơi ôm" : d > hi ? "Rộng" : "Vừa vặn";
      checks.push({ label: "Ngực", delta: d, status, score: Math.max(30, Math.round(100 - dist * 3.5)) });
    }
    if (sizeRow.waist) {
      const d = sizeRow.waist - waistBody;
      const lo = 4 + shift, hi = 12 + shift;
      const dist = d < lo ? lo - d : d > hi ? d - hi : 0;
      const status = d < 0 ? "Chật" : d < lo ? "Hơi ôm" : d > hi ? "Rộng" : "Vừa vặn";
      checks.push({ label: "Eo", delta: d, status, score: Math.max(30, Math.round(100 - dist * 3.8)) });
    }
    const score = checks.length ? Math.round(checks.reduce((s, c) => s + c.score, 0) / checks.length) : 85;
    return { score, checks };
  }

  function mount(host) {
    const config = JSON.parse(host.dataset.safefitProduct || "{}");
    const sizes = config.sizes || {};
    const profile = readProfile() || { height: 163, weight: 53, chest: 86, waist: 68 };

    const wrap = document.createElement("div");
    wrap.style.cssText = "border:1px solid #cfe0cf;border-radius:14px;background:#f4f9f3;padding:14px;font:13px/1.45 Inter,system-ui,sans-serif;color:#1f2e24;margin-top:12px";
    wrap.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
        <strong style="color:#1d513a">✦ Gợi ý chọn size cùng SafeFit</strong>
        <span style="font-size:10.5px;color:#4e6d56;background:#e4f0e3;padding:2px 8px;border-radius:999px;font-weight:700">Riêng tư trên máy bạn</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px">
        <label style="font-size:10.5px;font-weight:650">Cao (cm)<input data-f="height" type="number" value="${profile.height}" style="width:100%;height:30px;margin-top:2px;border:1px solid #d5e0d4;border-radius:7px;padding:0 6px"></label>
        <label style="font-size:10.5px;font-weight:650">Nặng (kg)<input data-f="weight" type="number" value="${profile.weight}" style="width:100%;height:30px;margin-top:2px;border:1px solid #d5e0d4;border-radius:7px;padding:0 6px"></label>
        <label style="font-size:10.5px;font-weight:650">Ngực (cm)<input data-f="chest" type="number" value="${profile.chest}" style="width:100%;height:30px;margin-top:2px;border:1px solid #d5e0d4;border-radius:7px;padding:0 6px"></label>
        <label style="font-size:10.5px;font-weight:650">Eo (cm)<input data-f="waist" type="number" value="${profile.waist}" style="width:100%;height:30px;margin-top:2px;border:1px solid #d5e0d4;border-radius:7px;padding:0 6px"></label>
      </div>
      <div class="sf-embed-out" style="background:#fff;border:1px solid #e1eae0;border-radius:10px;padding:10px"></div>`;

    const out = wrap.querySelector(".sf-embed-out");
    function render() {
      const p = {
        height: Number(wrap.querySelector('[data-f="height"]').value) || 163,
        weight: Number(wrap.querySelector('[data-f="weight"]').value) || 53,
        chest: Number(wrap.querySelector('[data-f="chest"]').value) || 0,
        waist: Number(wrap.querySelector('[data-f="waist"]').value) || 0
      };
      saveProfile(p);
      const ranked = Object.entries(sizes).map(([size, row]) => ({ size, ...evaluateSize(row, p, config.fabric) })).sort((a, b) => b.score - a.score);
      const best = ranked[0];
      if (!best) { out.textContent = "Chưa có dữ liệu bảng size."; return; }
      out.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px">
          <strong style="font-size:15px;color:#1d513a">Gợi ý tốt nhất: Size ${best.size}</strong>
          <span style="font-size:12px;font-weight:750;color:#3d8452">Độ vừa ${best.score}%</span>
        </div>
        <div style="display:grid;gap:3px;font-size:12px;color:#516153">
          ${best.checks.map((c) => `<div style="display:flex;justify-content:space-between"><span>${c.label}</span><b>${c.delta > 0 ? `rộng hơn ${c.delta.toFixed(1)} cm` : c.delta < 0 ? `nhỏ hơn ${Math.abs(c.delta).toFixed(1)} cm` : "bằng số đo"} (${c.status})</b></div>`).join("")}
        </div>
        <div style="margin-top:7px;font-size:10.5px;color:#788778">Tích hợp trực tiếp cho website Local Brand trên cả máy tính lẫn điện thoại di động.</div>`;
    }
    wrap.addEventListener("input", render);
    render();
    host.append(wrap);
  }

  document.querySelectorAll("[data-safefit-product]").forEach(mount);
})();
