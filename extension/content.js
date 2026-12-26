(() => {
  "use strict";
  if (document.getElementById("safefit-widget")) return;

  const Store = window.SafeFitStore;
  const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL"];
  const LABELS = { shoulder: "Vai", chest: "Ngực", waist: "Eo", highHip: "Hông", hip: "Mông", bicep: "Bắp tay", armLength: "Dài tay", thigh: "Đùi", length: "Chiều dài" };
  const EXTENDED = [["highHip", "Hông"], ["shoulder", "Vai"], ["bicep", "Bắp tay"], ["armLength", "Dài tay"], ["thigh", "Đùi"], ["legLength", "Dài chân"]];
  const CHART_ALIASES = { armLength: ["armLength", "sleeve", "sleeveLength"], highHip: ["highHip", "upperHip"], thigh: ["thigh"], bicep: ["bicep", "upperArm"] };
  const COMFORT = { chest: [6, 18, 16], waist: [4, 12, 16], hip: [4, 12, 16], highHip: [4, 12, 16], shoulder: [0, 5, 8], length: [0, 3, 12], bicep: [2, 8, 8], thigh: [2, 10, 10], armLength: [0, 3, 8] };

  // Biến số chất liệu vải (Mục 8.3.1): ảnh hưởng biên độ cử động theo từng loại vải.
  const FABRIC_META = {
    none: { label: "Không co giãn (Denim / Linen / Lụa)", deltaLower: 1.5, deltaUpper: 2.5, tol: -1, note: "Vải ít/không co giãn: ưu tiên dư cử động để tránh kích vai, ngực hoặc eo." },
    medium: { label: "Co giãn nhẹ (Cotton / Twill / Piqué)", deltaLower: 0, deltaUpper: 0, tol: 0, note: "Vải độ đàn hồi vừa phải: bám sát chuẩn cử động thông thường." },
    high: { label: "Co giãn nhiều (Jersey / Len / Thun)", deltaLower: -2.5, deltaUpper: -1, tol: 2, note: "Vải co giãn tốt: có thể mặc ôm sát hơn mà vẫn dễ chịu." }
  };
  // Sở thích mặc cá nhân (Gu mặc): dịch chuyển dải tối ưu theo nhu cầu ôm / vừa / rộng.
  const PREF_META = {
    slim: { label: "Ôm gọn", lower: -2.5, upper: -3.5 },
    regular: { label: "Vừa vặn", lower: 0, upper: 0 },
    relaxed: { label: "Rộng rãi", lower: 2.5, upper: 5 }
  };

  const GARMENT_TYPES = {
    shirt: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.325, ease: { chest: [18, 36, 18], shoulder: [6, 16, 10], length: [-4, 4, 10], armLength: [-3, 4, 8] } },
    polo: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.42, ease: { chest: [6, 20, 16], shoulder: [0, 9, 8], length: [-5, 5, 10], armLength: null } },
    tee: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.39, ease: {} },
    dress: { kind: "dress", lengthLabel: "Dài đầm", lengthRatio: 0.67, ease: { chest: [0, 10, 12], shoulder: [-6, 2, 8], hip: [10, 45, 20], length: [-8, 8, 12] } },
    pants: { kind: "bottom", lengthLabel: "Dài quần", lengthRatio: 0.615, ease: { waist: [0, 6, 10], hip: [4, 14, 14], thigh: [3, 14, 12], length: [-4, 6, 10] } },
    skirt: { kind: "bottom", lengthLabel: "Dài váy", lengthRatio: 0.53, ease: { waist: [-3, 5, 10], hip: [4, 16, 16], length: [-8, 8, 12] } }
  };

  const HEADER_RULES = [
    [/lót|lining/i, "liningLength"],
    [/đáy\s*quần|front\s*rise|\brise\b/i, "rise"],
    [/giàng\s*quần|đũng|inseam|dài\s*trong/i, "inseam"],
    [/rộng\s*gấu|gấu\s*quần|leg\s*opening|hem\s*width/i, "hemWidth"],
    [/dài\s*tay|tay\s*áo|sleeve/i, "sleeve"],
    [/dài|length|chiều\s*cao\s*sản\s*phẩm/i, "length"],
    [/vai|shoulder/i, "shoulder"],
    [/bắp\s*tay|bicep/i, "bicep"],
    [/đùi|thigh/i, "thigh"],
    [/rộng\s*thân|ngực|chest|bust/i, "chest"],
    [/eo|waist/i, "waist"],
    [/hông|mông|hip/i, "hip"]
  ];
  const FLAT_HEADER = /đo\s*phẳng|flat|rộng\s*thân|½|1\/2|nửa/i;
  const CIRCUMFERENCE_KEYS = ["chest", "waist", "hip", "thigh", "highHip", "bicep"];
  const FLAT_LIMIT = { chest: 60, waist: 45, hip: 60, thigh: 40, highHip: 55, bicep: 18 };

  function detectFabricStretch(text) {
    const s = String(text || "").toLowerCase();
    if (/jersey|spandex|elastane|co\s*giãn\s*(nhiều|tốt|4\s*chiều)|len\b|knit|rib|thun\s*gân|bozip/i.test(s)) return "high";
    if (/denim|jean|linen|đũi|lụa|satin|oxford|kaki|tuyết\s*mưa|thô|không\s*co\s*giãn/i.test(s)) return "none";
    return "medium";
  }

  function parseNumber(text) {
    const clean = String(text ?? "").replace(/,/g, ".");
    const span = clean.match(/(\d+(?:\.\d+)?)\s*[-–~]\s*(\d+(?:\.\d+)?)/);
    if (span) return (Number(span[1]) + Number(span[2])) / 2;
    const one = clean.match(/\d+(?:\.\d+)?/);
    return one ? Number(one[0]) : null;
  }
  function normalizeSizeLabel(text) {
    const t = String(text || "").trim().toUpperCase().replace(/\s+/g, "");
    return ({ "2XL": "XXL", "XXXL": "3XL", "2XS": "XXS" })[t] || t;
  }
  function headerKey(label) {
    for (const [pattern, key] of HEADER_RULES) if (pattern.test(label)) return key;
    return null;
  }
  function normalizeChart(headers, rows) {
    const columns = headers.slice(1).map((label) => {
      const key = headerKey(label);
      return { label: String(label).trim(), key, flat: FLAT_HEADER.test(label), fromCenterBack: key === "sleeve" && /giữa\s*sau|center\s*back|\bcb\b/i.test(label) };
    });
    const sizes = {}, chartRows = [];
    for (const row of rows) {
      const size = normalizeSizeLabel(row[0]);
      if (!size || size.length > 8) continue;
      const out = {};
      columns.forEach((column, i) => {
        let value = parseNumber(row[i + 1]);
        if (!column.key || !(value > 0)) return;
        if (CIRCUMFERENCE_KEYS.includes(column.key) && (column.flat || value < FLAT_LIMIT[column.key])) value *= 2;
        if (column.key === "sleeve") out[column.fromCenterBack ? "sleeveCB" : "armLength"] = value;
        else out[column.key] = value;
      });
      if (out.sleeveCB) out.armLength = Math.round((out.sleeveCB - (out.shoulder ? out.shoulder / 2 : 22)) * 10) / 10;
      // Nếu bảng size ghi Dài giàng quần (inseam) + Đáy quần (rise) như Uniqlo, tự cộng thành tổng Dài quần chuẩn
      if (out.inseam && !out.length) {
        out.length = Math.round((out.inseam + (out.rise || 28)) * 10) / 10;
      }
      if (Object.keys(out).length) { sizes[size] = out; chartRows.push([size, ...row.slice(1).map((v) => String(v ?? "").trim())]); }
    }
    return Object.keys(sizes).length ? { sizes, chart: { columns: columns.map((c) => c.label), rows: chartRows } } : null;
  }
  function parseSizeTable(table) {
    const rows = [...table.querySelectorAll("tr")].map((tr) => [...tr.children].map((cell) => cell.textContent.replace(/\s+/g, " ").trim()));
    const headIndex = rows.findIndex((cells) => cells.length > 1 && cells.slice(1).some((c) => headerKey(c)));
    if (headIndex < 0) return null;
    return normalizeChart(rows[headIndex], rows.slice(headIndex + 1).filter((cells) => cells.length === rows[headIndex].length));
  }
  function parsePastedSizeText(rawText) {
    const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const splitLine = (line) => {
      if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
      if (line.includes("|")) return line.split("|").map((c) => c.trim()).filter((c, i, a) => c || (i > 0 && i < a.length - 1));
      if (line.includes(",")) return line.split(",").map((c) => c.trim());
      return line.split(/\s{2,}/).map((c) => c.trim());
    };
    const rows = lines.map(splitLine).filter((r) => r.length >= 2);
    const headIndex = rows.findIndex((cells) => cells.slice(1).some((c) => headerKey(c)));
    if (headIndex < 0) return null;
    return normalizeChart(rows[headIndex], rows.slice(headIndex + 1));
  }
  function guessCategory(item) {
    const text = `${item.id || ""} ${item.name || ""}`;
    if (/polo/i.test(text)) return "polo";
    if (/sơ\s*mi|shirt/i.test(text)) return "shirt";
    if (/đầm|dress/i.test(text)) return "dress";
    if (/chân\s*váy|skirt|váy/i.test(text)) return "skirt";
    if (/quần|pants|jean|trouser/i.test(text)) return "pants";
    return Object.values(item.sizes || {}).every((s) => !Number(s.chest) && !Number(s.shoulder)) ? "pants" : "tee";
  }
  const typeOf = (item) => GARMENT_TYPES[item?.category] || GARMENT_TYPES[guessCategory(item || {})] || GARMENT_TYPES.tee;

  const CATALOG = [
    { id: "ao1", name: "Áo Sơ Mi Dáng Ngắn", category: "shirt", fabric: "none", colors: [{ name: "Hồng phấn", hex: "#F2C6D0" }],
      headers: ["Size", "Dài thân", "Chiều rộng vai", "Rộng thân (đo phẳng)", "Dài tay từ giữa sau"],
      rows: [["XS", 50, 47, 56, 76], ["S", 51, 48, 58, 78], ["M", 52, 49, 60, 80], ["L", 53, 50, 62, 81.5], ["XL", 54, 51.5, 65, 82.5], ["XXL", 55, 52.5, 68, 83]] },
    { id: "ao2", name: "Áo Polo Kẻ Ngang", category: "polo", fabric: "medium", colors: [{ name: "Xám than sọc ngang", hex: "#4A4E54" }],
      headers: ["Size", "Dài thân", "Chiều rộng vai", "Rộng thân (đo phẳng)", "Dài tay từ giữa sau"],
      rows: [["XS", 64.5, 45.5, 49.5, 45], ["S", 66.5, 47, 52.5, 46], ["M", 69.5, 48.5, 55.5, 48], ["L", 72.5, 50, 58.5, 50], ["XL", 75.5, 52, 62.5, 52], ["XXL", 78, 54, 66.5, 53]] },
    { id: "dam1", name: "Đầm Sát Nách Dáng Suông", category: "dress", fabric: "high", colors: [{ name: "Xanh rêu", hex: "#4F6358" }],
      headers: ["Size", "Dài thân", "Chiều rộng vai", "Rộng thân (đo phẳng)", "Rộng hông"],
      rows: [["XS", 105.5, 33, 39, 120], ["S", 107.5, 34, 41.5, 124.5], ["M", 109, 35, 44, 129], ["L", 111, 36, 46.5, 133.5]] },
    { id: "quan1", name: "Quần Ống Suông Xếp Ly", category: "pants", fabric: "medium", colors: [{ name: "Xám rêu", hex: "#5B6460" }],
      headers: ["Size", "Eo", "Hông", "Đùi", "Dài quần"],
      rows: [["XS", 62, 92, 58, 97], ["S", 66, 96, 60, 99], ["M", 70, 100, 62, 101], ["L", 74, 104, 64, 103], ["XL", 78, 108, 66, 105]] },
    { id: "vay1", name: "Chân Váy Lụa Dáng Dài", category: "skirt", fabric: "none", colors: [{ name: "Đỏ rượu", hex: "#9E474E" }, { name: "Xanh cổ vịt", hex: "#1E5B70" }],
      headers: ["Size", "Rộng eo (đo êm)", "Rộng hông", "Dài chân váy", "Dài chân váy lót"],
      rows: [["XS", 61, 92, 85, 62], ["S", 65, 96, 87, 64], ["M", 69, 100, 87, 64], ["L", 73, 104, 89, 66]] }
  ].map(({ headers, rows, ...item }) => ({ ...item, ...normalizeChart(headers, rows), sample: true }));

  const CHART_COLUMNS = [["shoulder", "Vai"], ["chest", "Ngực"], ["waist", "Eo"], ["highHip", "Hông"], ["hip", "Mông"], ["armLength", "Dài tay"], ["thigh", "Đùi"], ["length", "Dài"]];
  const STATUS = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng / form thụng", poor: "Chật" };
  const LENGTH_STATUS = { fit: "Vừa vặn", close: "Hơi ngắn", roomy: "Dài hơn chuẩn", poor: "Ngắn" };
  const statusLabel = (key, status, delta) => (key === "length" || key === "armLength") && (delta < 0 || status === "roomy") ? LENGTH_STATUS[status] : STATUS[status];

  function shopNameOf() {
    const brandEl = document.querySelector("[data-shop-name], .brand, meta[property='og:site_name']");
    if (brandEl) {
      const val = brandEl.dataset?.shopName || brandEl.content || brandEl.textContent;
      if (val && val.trim()) return val.trim().slice(0, 48);
    }
    return (document.title.split("|")[0] || location.hostname || "Cửa hàng").trim().slice(0, 48);
  }

  function openDashboard(tab = "profile") {
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD", tab });
    }
  }

  // ---- Widget nổi ----
  const widget = document.createElement("aside");
  widget.id = "safefit-widget";
  widget.setAttribute("aria-label", "Tư vấn chọn size SafeFit");
  widget.innerHTML = `
    <div class="sf-head">
      <div class="sf-brand"><span class="sf-mark">S</span><strong>SafeFit</strong></div>
      <span class="sf-pill-info" aria-live="polite"></span>
      <button class="sf-toggle" type="button" aria-label="Mở SafeFit" title="Mở SafeFit" aria-expanded="false">+</button>
    </div>
    <div class="sf-body">
      <div class="sf-empty" hidden><div class="sf-empty-icon">↗</div><strong>Tạo hồ sơ để bắt đầu</strong>
        <p>Nhập số đo một lần, dữ liệu chỉ lưu riêng tư trên máy của bạn.</p>
        <button class="sf-primary sf-open-dashboard" data-dash-tab="profile" type="button">Tạo hồ sơ ngay ↗</button>
        <small>Hoặc bấm biểu tượng SafeFit trên thanh công cụ trình duyệt.</small>
      </div>
      <div class="sf-insufficient" hidden>Hãy điền thêm thông tin để SafeFit đưa ra kết quả chính xác hơn nhé!</div>
      <div class="sf-history" hidden></div>
      <div class="sf-result" hidden>
        <div class="sf-product"></div>
        <div class="sf-recommend"><div><small>KẾT QUẢ SIZE ĐANG CHỌN</small><div class="sf-best-line"><strong class="sf-best-size"></strong><span class="sf-score"></span></div><div class="sf-suggestion"></div></div><span class="sf-star">✦</span></div>
        <div class="sf-context-row">
          <label>Chất liệu vải
            <select class="sf-fabric-select" aria-label="Độ co giãn vải">
              <option value="none">Không co giãn</option>
              <option value="medium">Co giãn nhẹ</option>
              <option value="high">Co giãn nhiều</option>
            </select>
          </label>
          <label>Gu mặc
            <select class="sf-pref-select" aria-label="Sở thích mặc">
              <option value="slim">Ôm dáng</option>
              <option value="regular">Vừa chuẩn</option>
              <option value="relaxed">Rộng rãi</option>
            </select>
          </label>
        </div>
        <div class="sf-label">Thử size khác</div><div class="sf-sizes" role="group" aria-label="Chọn size để xem thử"></div>
        <div class="sf-action-grid">
          <button class="sf-tryon-open" type="button">✦ Ướm thử đồ</button>
          <button class="sf-save-journal" type="button">★ Lưu nhật ký</button>
        </div>
        <div class="sf-sub-actions">
          <button class="sf-link-btn sf-open-chart-editor" type="button">⌗ Nhập / sửa bảng size</button>
          <button class="sf-link-btn sf-open-dashboard" data-dash-tab="journal" type="button">Nhật ký (<span class="sf-journal-count">0</span>) ↗</button>
        </div>
        <div class="sf-toast" aria-live="polite" hidden></div>
        <div class="sf-map-heading"><strong>Độ vừa từng vùng</strong><span>THEO SỐ ĐO VÀ VẢI</span></div>
        <div class="sf-map" aria-live="polite"></div>
        <div class="sf-legend"><span><i class="sf-dot fit"></i>Vừa vặn</span><span><i class="sf-dot close"></i>Hơi ôm</span><span><i class="sf-dot roomy"></i>Rộng</span><span><i class="sf-dot poor"></i>Chật</span></div>
        <div class="sf-note">≈ là số đo ước tính.</div>
      </div>
    </div>
    <div class="sf-foot"><span>●</span> Riêng tư · Dữ liệu chỉ lưu trên máy của bạn</div>`;
  widget.classList.add("collapsed");
  document.documentElement.append(widget);

  // ---- Modal Phòng thử ảo (Avatar 3D + Heatmap + Camera AR + Quét/Chỉnh bảng size) ----
  const modal = document.createElement("div");
  modal.id = "safefit-tryon";
  modal.dataset.bottom = "pants";
  modal.dataset.bag = "false";
  modal.dataset.mode = "3d";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="sf-modal-backdrop" data-close-modal></div>
    <section class="sf-modal-card" role="dialog" aria-modal="true" aria-labelledby="sf-modal-title">
      <header class="sf-modal-head">
        <div>
          <span class="sf-modal-kicker">SAFEFIT · PHÒNG THỬ ĐỒ ẢO</span>
          <h2 id="sf-modal-title">Ướm thử trực quan</h2>
        </div>
        <div class="sf-mode-tabs" role="tablist" aria-label="Chế độ ướm thử">
          <button type="button" class="sf-mode-tab active" role="tab" data-mode="3d" aria-selected="true">Người mẫu 3D</button>
          <button type="button" class="sf-mode-tab" role="tab" data-mode="ar" aria-selected="false">Thử qua Camera</button>
        </div>
        <button class="sf-modal-close" type="button" aria-label="Đóng">×</button>
      </header>
      <div class="sf-tryon-layout">
        <div class="sf-mannequin-stage">
          <div class="sf-model-badge"><i></i><span class="sf-model-status">Size M</span></div>
          <div class="sf-stage-top-right">
            <button type="button" class="sf-heatmap-toggle" aria-pressed="false" title="Hiển thị màu cho biết vùng nào vừa, ôm hay rộng">Vùng ôm rộng</button>
            <div class="sf-gender-switch" role="group" aria-label="Chọn giới tính người mẫu"><button type="button" data-gender="female">Nữ</button><button type="button" data-gender="male">Nam</button></div>
          </div>
          <div class="sf-stage-profile-name"></div>

          <!-- Chế độ 3D -->
          <div class="sf-stage-3d-wrap">
            <canvas class="sf-three-canvas" aria-label="Mô hình mannequin 3D SafeFit" hidden></canvas>
            <div class="sf-3d-notice" role="status" hidden></div>
            <div class="sf-css-mannequin" role="img" aria-label="Mannequin 3D minh họa SafeFit">
              <i class="sf-part sf-head"></i><i class="sf-part sf-neck"></i>
              <i class="sf-part sf-arm left"></i><i class="sf-part sf-arm right"></i>
              <i class="sf-part sf-body-chest"></i><i class="sf-part sf-body-waist"></i><i class="sf-part sf-body-hips"></i>
              <i class="sf-part sf-cloth-chest"></i><i class="sf-part sf-cloth-waist"></i>
              <i class="sf-part sf-pants"></i><i class="sf-part sf-skirt" hidden></i>
              <i class="sf-part sf-leg left"></i><i class="sf-part sf-leg right"></i>
              <i class="sf-part sf-bag" hidden></i>
            </div>
            <div class="sf-heatmap-legend" hidden>
              <span><i style="background:#4f9e66"></i>Vừa</span>
              <span><i style="background:#e5b23c"></i>Hơi ôm</span>
              <span><i style="background:#4a8fd6"></i>Rộng</span>
              <span><i style="background:#db564b"></i>Chật</span>
            </div>
            <div class="sf-stage-caption">Kéo để xoay 360°</div>
          </div>

          <!-- Chế độ Camera AR -->
          <div class="sf-stage-ar-wrap" hidden>
            <video class="sf-ar-video" playsinline muted></video>
            <canvas class="sf-ar-canvas" aria-label="Thử đồ qua Camera ngay trên máy"></canvas>
            <div class="sf-ar-overlay-bar">
              <span class="sf-ar-status">Chưa bật camera · Không lưu hay gửi ảnh</span>
              <div class="sf-ar-btns">
                <button type="button" class="sf-ar-ai-open" title="Chụp ảnh từ Camera hoặc tải ảnh của bạn để AI mặc thử như ảnh thật"><svg class="sf-ico" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z"/></svg><span>Thử đồ AI</span></button>
                <label class="sf-ar-pick-img" title="Chọn ảnh sản phẩm để ướm thử">Ảnh áo<input type="file" class="sf-ar-file" accept="image/*" hidden></label>
                <button type="button" class="sf-ar-cutout active" aria-pressed="true" title="Tự động tách nền ảnh sản phẩm">Tách nền</button>
                <button type="button" class="sf-ar-skeleton" aria-pressed="false" title="Hiện đường khung dáng">Khung dáng</button>
                <button type="button" class="sf-ar-reset" title="Căn lại vị trí áo">Căn lại</button>
                <button type="button" class="sf-ar-start">Bật Camera</button>
                <button type="button" class="sf-ar-sim">Dáng mẫu</button>
                <button type="button" class="sf-ar-open-web sf-open-dashboard" data-dash-tab="tryon" hidden>Mở trên Web SafeFit ↗</button>
                <button type="button" class="sf-ar-stop" hidden>Tắt</button>
              </div>
            </div>
            <div class="sf-ar-sliders">
              <label>Cỡ trang phục <input type="range" class="sf-ar-scale" min="65" max="145" value="100"></label>
              <label>Độ rõ ướm thử <input type="range" class="sf-ar-opacity" min="35" max="100" value="92"></label>
            </div>
          </div>
        </div>

        <div class="sf-tryon-controls">
          <div class="sf-control-block sf-garment-block"><label>Trang phục <small class="sf-garment-source"></small></label><div class="sf-garment-options" role="group" aria-label="Chọn nhanh sản phẩm"></div><div class="sf-color-options" role="group" aria-label="Chọn màu" hidden></div></div>
          <div class="sf-control-block sf-rot-block">
            <div class="sf-rot-head">
              <label for="sf-rotation">Xoay mô hình <strong class="sf-rotation-value">0°</strong></label>
              <div class="sf-rot-quick">
                <button type="button" class="sf-angle-btn active" data-sf-angle="0">Trước</button>
                <button type="button" class="sf-angle-btn" data-sf-angle="42">Nghiêng</button>
                <button type="button" class="sf-angle-btn" data-sf-angle="180">Sau</button>
                <button type="button" class="sf-zoom-btn" data-sf-zoom="-0.16" title="Thu nhỏ" aria-label="Thu nhỏ">−</button>
                <button type="button" class="sf-zoom-btn" data-sf-zoom="0.16" title="Phóng to" aria-label="Phóng to">＋</button>
              </div>
            </div>
            <input id="sf-rotation" class="sf-rotation" type="range" min="0" max="360" step="1" value="0">
          </div>
          <div class="sf-control-block">
            <div class="sf-size-head-row">
              <label for="sf-size-range">Size <strong class="sf-range-value"></strong></label>
              <button type="button" class="sf-mini-pill sf-toggle-chart-editor">⌗ Nhập / sửa bảng size</button>
            </div>
            <input id="sf-size-range" class="sf-size-range" type="range" min="0" max="3" step="1">
            <div class="sf-range-labels"></div>
            <table class="sf-chart" aria-label="Bảng size (cm), bấm để chọn size"></table>
          </div>

          <!-- Khung xem ảnh bảng size & chỉnh nhanh thông số -->
          <div class="sf-chart-editor" hidden>
            <div class="sf-ce-head">
              <strong>Nhập hoặc chỉnh sửa bảng size</strong>
              <button type="button" class="sf-ce-close" aria-label="Đóng khung sửa">×</button>
            </div>
            <p class="sf-ce-hint">Cửa hàng chỉ đăng ảnh bảng size? Mở ảnh để nhìn đối chiếu và nhập nhanh thông số bên dưới.</p>
            <div class="sf-ce-upload-row">
              <label class="sf-ce-file-btn">Chọn ảnh bảng size<input type="file" class="sf-ce-file" accept="image/*"></label>
              <button type="button" class="sf-ce-page-img" hidden>Xem ảnh bảng size của shop</button>
            </div>
            <div class="sf-ce-preview" hidden>
              <img class="sf-ce-img" alt="Ảnh bảng size tham chiếu">
              <small class="sf-ce-ocr-status"></small>
            </div>
            <label class="sf-ce-text-label">Bảng thông số (mỗi dòng 1 size, cách nhau bằng dấu phẩy)
              <textarea class="sf-ce-textarea" rows="5" placeholder="Size, Vai, Ngực, Eo, Dài&#10;S, 44, 96, 88, 65&#10;M, 46, 102, 94, 68&#10;L, 48, 108, 100, 71"></textarea>
            </label>
            <div class="sf-ce-actions">
              <button type="button" class="sf-ce-apply">Áp dụng bảng size này</button>
            </div>
          </div>

          <div class="sf-live-fit"><i></i><span class="sf-live-fit-text"></span></div>
          <div class="sf-fabric-hint"></div>
          <div class="sf-score-incomplete" hidden><span>Cần ít nhất 2 số đo để chấm điểm.</span><button type="button" class="sf-open-dashboard" data-dash-tab="profile">Bổ sung số đo ↗</button></div>
          <section class="sf-differences"><strong>Đối chiếu số đo</strong><div class="sf-difference-list"></div><details class="sf-body-details"><summary>Số đo dùng cho mô hình</summary><div class="sf-body-measures"></div></details></section>
          <div class="sf-outfit-block"><label>Phối thử cùng</label><div class="sf-outfit-options"><button type="button" class="sf-outfit-option" data-outfit="pants"><span class="sf-outfit-swatch pants-swatch"></span>Quần đen</button><button type="button" class="sf-outfit-option" data-outfit="skirt"><span class="sf-outfit-swatch skirt-swatch"></span>Chân váy</button><button type="button" class="sf-outfit-option" data-outfit="bag"><span class="sf-outfit-swatch bag-swatch">＋</span>Túi nhỏ</button></div><small class="sf-outfit-note" hidden></small></div>
          <div class="sf-modal-actions-bar">
            <button type="button" class="sf-modal-save-journal">★ Lưu vào nhật ký thử đồ</button>
            <button type="button" class="sf-modal-open-journal sf-open-dashboard" data-dash-tab="journal">So sánh sản phẩm ↗</button>
          </div>
          <div class="sf-tryon-privacy">Mọi bước ướm thử diễn ra ngay trên máy bạn · Không chụp lưu hay gửi ảnh ra ngoài</div>
        </div>
      </div>

      <!-- Hộp thoại Thử đồ như ảnh thật (đồng bộ với Web SafeFit) -->
      <div class="sf-ai-overlay" hidden>
        <div class="sf-ai-backdrop" data-close-sf-ai></div>
        <div class="sf-ai-box" role="dialog" aria-modal="true" aria-label="Thử đồ như ảnh thật">
          <button type="button" class="sf-ai-close" data-close-sf-ai aria-label="Đóng">×</button>
          <h3>Thử đồ <em class="sf-serif-italic">như ảnh thật</em></h3>
          <div class="sf-ai-source-row">
            <button type="button" class="sf-ai-mini-btn sf-ai-snap">Chụp lại từ Camera</button>
            <label class="sf-ai-mini-btn" style="cursor:pointer">Hoặc tải ảnh của bạn<input type="file" class="sf-ai-person-file" accept="image/*" hidden></label>
          </div>
          <div class="sf-ai-stage">
            <div class="sf-ai-empty">
              <strong>Chưa có ảnh chụp của bạn</strong>
              <p>Hãy bật Camera rồi bấm <b>Chụp lại từ Camera</b>, hoặc bấm <b>Hoặc tải ảnh của bạn</b> ở trên nhé.</p>
            </div>
            <img class="sf-ai-img" alt="Ảnh mặc thử AI" hidden>
            <div class="sf-ai-loading" hidden>
              <div class="sf-ai-spinner"></div>
              <strong class="sf-ai-loading-text">AI đang mặc thử trang phục lên ảnh của bạn…</strong>
              <small>Chế độ miễn phí thường mất khoảng 15 đến 35 giây</small>
            </div>
            <div class="sf-ai-compare" hidden>
              <button type="button" class="sf-ai-cmp active" data-sf-ai-view="result">Ảnh mặc thử AI</button>
              <button type="button" class="sf-ai-cmp" data-sf-ai-view="original">Ảnh gốc</button>
            </div>
          </div>
          <p class="sf-ai-msg" role="status"></p>
          <div class="sf-ai-actions">
            <button type="button" class="sf-ai-generate"><svg class="sf-ico" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z"/></svg><span>Tạo ảnh mặc thử AI ↗</span></button>
            <a class="sf-ai-download" download="safefit-ai-tryon.png" hidden>Tải ảnh về</a>
          </div>
          <details class="sf-ai-more">
            <summary>Tùy chọn nâng cao</summary>
            <div class="sf-ai-more-body">
              <div class="sf-ai-more-grid">
                <label>Chế độ AI
                  <select class="sf-ai-provider">
                    <option value="free" selected>Miễn phí (không cần khóa)</option>
                    <option value="gemini">Google Gemini (khóa riêng)</option>
                    <option value="fashn">FASHN AI (khóa riêng)</option>
                  </select>
                </label>
                <label>Khóa riêng
                  <input type="password" class="sf-ai-key" placeholder="Bỏ trống nếu dùng miễn phí…" autocomplete="off">
                </label>
              </div>
              <div class="sf-ai-more-foot">
                <small>Chỉ gửi 1 ảnh chụp khi bạn chủ động bấm nút Tạo ảnh.</small>
                <button type="button" class="sf-ai-mini-btn sf-ai-save-key">Lưu tùy chọn</button>
              </div>
            </div>
          </details>
        </div>
      </div>
    </section>`;
  document.documentElement.append(modal);

  const $ = (selector) => widget.querySelector(selector);
  let product = null;
  let profile = null;
  let profiles = [];
  let selectedSize = null;
  let selectedProductId = null;
  let products = [];
  let journalCount = 0;
  let heatmapOn = false;
  const chosenColor = {};
  const chosenFabric = {};
  const customCharts = {};
  const customImages = {};
  let viewPrefOverride = null;

  let mannequinView = null;
  let mannequinState = "idle";
  let mannequinZoom = 1;
  let arController = null;
  let arRemoveBg = true;
  let arShowSkeleton = false;
  let viewGender = null;
  let genderSyncKey = "";

  function currentGender() {
    return viewGender || (profile?.gender === "male" ? "male" : "female");
  }
  function currentFabric(item = product) {
    if (!item) return "medium";
    return chosenFabric[item.id] || item.fabric || detectFabricStretch(`${item.name} ${item.desc || ""}`);
  }
  function currentPref() {
    return viewPrefOverride || profile?.fitPreference || "regular";
  }

  function showToast(text) {
    const el = $(".sf-toast");
    el.textContent = text;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function setStageNotice(text, kind = "info") {
    const notice = modal.querySelector(".sf-3d-notice");
    notice.textContent = text || "";
    notice.dataset.kind = kind;
    notice.hidden = !text;
  }

  function useCssFallback(reason) {
    mannequinState = "fallback";
    try { mannequinView?.dispose(); } catch { /* bỏ qua */ }
    mannequinView = null;
    modal.querySelector(".sf-three-canvas").hidden = true;
    modal.querySelector(".sf-css-mannequin").hidden = false;
    setStageNotice("Trình duyệt chưa bật được WebGL nên SafeFit đang hiển thị mô hình 2D giản lược. Số đo và đối chiếu size vẫn chính xác.", "warn");
    console.warn("[SafeFit] Không khởi tạo được mannequin 3D, chuyển sang mô hình 2D:", reason);
  }

  async function initThreeView() {
    if (mannequinState === "ready" || mannequinState === "loading") return;
    mannequinState = "loading";
    setStageNotice("Đang dựng mô hình 3D…", "loading");
    try {
      const api = await import(chrome.runtime.getURL("mannequin3d.js"));
      if (!api.detectWebGL()) throw new Error("Trình duyệt không cấp được ngữ cảnh WebGL.");
      const canvas = modal.querySelector(".sf-three-canvas");
      canvas.hidden = false;
      mannequinView = api.createMannequinView(canvas, { onContextLost: useCssFallback, onError: useCssFallback });
      mannequinState = "ready";
      modal.querySelector(".sf-css-mannequin").hidden = true;
      setStageNotice("");
      mannequinView.setRotation(Number(modal.dataset.rotation || 0));
      applyThreeFit();
    } catch (error) {
      useCssFallback(error);
    }
  }

  async function ensureArController() {
    if (arController) return arController;
    const mod = await import(chrome.runtime.getURL("arTryon.js"));
    arController = mod.createArTryon({
      video: modal.querySelector(".sf-ar-video"),
      canvas: modal.querySelector(".sf-ar-canvas"),
      onStatus: (text, active) => {
        modal.querySelector(".sf-ar-status").textContent = text;
        modal.querySelector(".sf-ar-stop").hidden = !active;
        modal.querySelector(".sf-ar-start").hidden = active;
        if (active) modal.querySelector(".sf-ar-open-web").hidden = true;
      },
      onBlocked: () => {
        modal.querySelector(".sf-ar-open-web").hidden = false;
      },
      onDropImage: (src) => {
        if (!product || !src) return;
        customImages[product.id] = src;
        render();
        showToast("Đã nhận ảnh sản phẩm để ướm thử trên Camera!");
      }
    });
    arController.setRemoveBg(arRemoveBg);
    arController.setShowSkeleton(arShowSkeleton);
    return arController;
  }

  function syncArContext() {
    if (!arController || !product || !selectedSize) return;
    const result = evaluate(selectedSize);
    arController.setProduct({
      name: product.name,
      category: product.category || guessCategory(product),
      fabric: currentFabric(),
      size: selectedSize,
      score: result.score,
      image: product.image,
      colorHex: colorOf(product)?.hex || "#c5bbf5",
      parts: result.parts.filter((p) => p.value).map((p) => ({
        key: p.key,
        label: labelFor(p.key),
        status: p.value.status,
        delta: p.value.delta,
        text: statusLabel(p.key, p.value.status, p.value.delta)
      })),
      scale: Number(modal.querySelector(".sf-ar-scale").value) / 100,
      opacity: Number(modal.querySelector(".sf-ar-opacity").value) / 100
    });
  }

  function setModalMode(mode) {
    const next = mode === "ar" ? "ar" : "3d";
    modal.dataset.mode = next;
    modal.querySelectorAll(".sf-mode-tab").forEach((b) => {
      const on = b.dataset.mode === next;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
    modal.querySelector(".sf-stage-3d-wrap").hidden = next !== "3d";
    modal.querySelector(".sf-stage-ar-wrap").hidden = next !== "ar";
    modal.querySelector(".sf-stage-top-right").hidden = next !== "3d";
    modal.querySelector(".sf-rot-block").hidden = next !== "3d";
    if (next === "ar") {
      ensureArController().then((ctrl) => {
        syncArContext();
        if (!ctrl.isRunning()) ctrl.startSimulation();
      }).catch((err) => {
        modal.querySelector(".sf-ar-status").textContent = `Không thể khởi tạo AR: ${err.message}`;
      });
    } else {
      arController?.stop();
      if (mannequinState === "ready") { mannequinView.resize(); applyThreeFit(); }
      else initThreeView();
    }
  }

  const isBottomProduct = (item) => !!item && typeOf(item).kind === "bottom";
  const isDressProduct = (item) => !!item && typeOf(item).kind === "dress";
  const sizesOf = (item) => {
    const keys = Object.keys(item?.sizes || {});
    return [...SIZE_ORDER.filter((size) => keys.includes(size)), ...keys.filter((size) => !SIZE_ORDER.includes(size))];
  };
  const colorIndexOf = (item) => Math.min(Math.max(0, chosenColor[item?.id] ?? item?.colorIndex ?? 0), Math.max(0, (item?.colors?.length || 1) - 1));
  const colorOf = (item) => item?.colors?.[colorIndexOf(item)] || null;
  const hexNumber = (hex, fallback) => /^#?[0-9a-f]{6}$/i.test(String(hex || "")) ? parseInt(String(hex).replace("#", ""), 16) : fallback;

  function modelBody(gender) {
    const male = gender === "male";
    const clampN = (value, low, high) => Math.max(low, Math.min(high, value));
    const height = clampN(Number(profile?.height) || (male ? 172 : 160), 140, 205);
    const { values } = estimateBody(gender, height);
    const chest = values.chest || (male ? 96 : 86) * Math.sqrt(height / (male ? 172 : 160));
    const ratio = male ? { waist: 0.86, hip: 1.0 } : { waist: 0.81, hip: 1.09 };
    const waist = values.waist || chest * ratio.waist, hip = values.hip || chest * ratio.hip;
    const fallback = estimateBody(gender, height, { chest, waist, hip }).values;
    const pick = (key) => Math.round((values[key] || fallback[key]) * 10) / 10;
    return {
      heightCm: height,
      chest: Math.round(chest), waist: Math.round(waist), hip: Math.round(hip),
      highHip: pick("highHip"), shoulder: pick("shoulder"), bicep: pick("bicep"),
      armLength: pick("armLength"), thigh: pick("thigh"), legLength: pick("legLength")
    };
  }

  function buildHeatmapZones() {
    const code = { fit: 1, close: 2, roomy: 3, poor: 4 };
    const res = evaluate(selectedSize);
    const map = {};
    for (const p of res.parts) {
      if (p.value?.status) map[p.key] = code[p.value.status] || 0;
    }
    const fallback = map.chest || map.waist || map.hip || 1;
    return {
      enabled: heatmapOn,
      shoulder: map.shoulder || map.chest || fallback,
      chest: map.chest || fallback,
      waist: map.waist || map.chest || map.hip || fallback,
      hip: map.hip || map.highHip || map.waist || fallback,
      thigh: map.thigh || map.hip || fallback
    };
  }

  function buildModelParams() {
    const gender = currentGender();
    const size = product.sizes[selectedSize] || {};
    const type = typeOf(product), style = product.category || guessCategory(product);
    const num = (value) => Number(value) || 0;
    const defaultBottomHex = /jean|denim/i.test(`${product.name || ""} ${product.desc || ""}`) ? 0x4b6282 : 0x3b4248;
    const fallbackHex = type.kind === "bottom" ? (style === "skirt" ? 0x8c5e64 : defaultBottomHex) : 0xc5bbf5;
    const color = hexNumber(colorOf(product)?.hex, fallbackHex);
    const garment = {
      kind: type.kind, style,
      shoulder: num(size.shoulder), chest: num(size.chest), waist: num(size.waist), hip: num(size.hip), length: num(size.length),
      highHip: num(chartValue(size, "highHip")), bicep: num(chartValue(size, "bicep")), armLength: num(chartValue(size, "armLength")), thigh: num(chartValue(size, "thigh")),
      sleeve: style === "shirt" ? "long" : "short"
    };
    if (type.kind !== "bottom" && garment.chest) {
      if (!garment.waist) garment.waist = type.kind === "dress" ? Math.round(garment.chest * 1.04) : garment.chest;
      if (!garment.hip) garment.hip = garment.chest;
    }
    return {
      gender,
      ...modelBody(gender),
      garment,
      fabric: currentFabric(),
      heatmap: buildHeatmapZones(),
      bottom: modal.dataset.bottom === "skirt" ? "skirt" : "pants",
      bag: modal.dataset.bag === "true",
      colors: {
        top: type.kind === "bottom" ? 0xefeee8 : color,
        collar: style === "polo" ? 0x3e4248 : undefined,
        button: style === "polo" ? 0x34373c : 0xf7f3ee,
        pants: style === "pants" ? color : 0x2b3431,
        skirt: style === "skirt" ? color : 0x8c5e64
      }
    };
  }

  function applyThreeFit() {
    if (!mannequinView || modal.hidden || !profile || !selectedSize || !product) return;
    try {
      mannequinView.update(buildModelParams());
    } catch (error) {
      useCssFallback(error);
    }
  }

  function setPillInfo(text, kind) {
    const info = $(".sf-pill-info");
    info.textContent = text;
    info.dataset.kind = kind;
  }
  function setCollapsed(collapsed) {
    widget.classList.toggle("collapsed", collapsed);
    const button = $(".sf-toggle");
    button.textContent = collapsed ? "+" : "−";
    button.title = collapsed ? "Mở SafeFit" : "Thu gọn";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", String(!collapsed));
  }

  function extractPageProduct() {
    let title = "";
    const h1 = [...document.querySelectorAll("h1")].find((el) => !el.closest("#safefit-widget, #safefit-tryon") && el.textContent.trim().length > 2);
    title = h1?.textContent?.trim()
      || document.querySelector('meta[property="og:title"]')?.content?.trim()
      || document.title?.trim()
      || "";
    title = title.replace(/\s*[|·•–—-]\s*[^|·•–—-]{2,40}$/, "").trim().slice(0, 56);

    let image = null;
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const raw = JSON.parse(s.textContent || "");
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const item of arr) {
          const t = String(item?.["@type"] || "");
          if (/Product/i.test(t) && item.image) {
            const first = Array.isArray(item.image) ? item.image[0] : item.image;
            const url = typeof first === "string" ? first : first?.url;
            if (url && /^https?:\/\//i.test(url)) { image = url; break; }
          }
        }
        if (image) break;
      } catch { /* bỏ qua JSON-LD lỗi */ }
    }
    if (!image) {
      const og = document.querySelector('meta[property="og:image"]')?.content || document.querySelector('meta[name="twitter:image"]')?.content;
      if (og && /^https?:\/\//i.test(og)) image = og;
    }
    if (!image) {
      let bestScore = 0;
      for (const img of document.querySelectorAll("img")) {
        if (img.closest("#safefit-widget, #safefit-tryon, header, nav, footer")) continue;
        const rect = img.getBoundingClientRect();
        const w = Math.max(rect.width, img.naturalWidth || 0);
        const h = Math.max(rect.height, img.naturalHeight || 0);
        if (w < 180 || h < 200) continue;
        const ratio = w / h;
        if (ratio > 1.85 || ratio < 0.35) continue;
        const src = img.currentSrc || img.src || "";
        if (!src || /^data:image\/svg/i.test(src)) continue;
        const area = w * h;
        if (area > bestScore) { bestScore = area; image = src; }
      }
    }
    return { title, image };
  }

  function findProducts() {
    const found = [];
    const push = (item) => {
      if (found.some((other) => other.id === item.id)) return;
      const override = customCharts[item.id];
      const merged = override ? { ...item, sizes: override.sizes, chart: override.chart, customChart: true } : item;
      const imgOverride = customImages[merged.id];
      found.push({
        ...merged,
        image: imgOverride || merged.image || null,
        category: merged.category || guessCategory(merged)
      });
    };
    for (const card of document.querySelectorAll("[data-product]")) {
      let meta;
      try { meta = JSON.parse(card.dataset.product); } catch { continue; }
      if (!meta?.name) continue;
      const table = card.querySelector("table");
      const parsed = table ? parseSizeTable(table) : null;
      const sizes = parsed?.sizes || meta.sizes;
      const sizeChartImg = card.querySelector("[data-size-chart-image]")?.src || meta.sizeChartImage || null;
      const desc = card.querySelector(".desc")?.textContent?.trim() || meta.desc || "";
      const img = card.querySelector("img");
      const id = meta.id || `item-${found.length}`;
      if ((!sizes || !Object.keys(sizes).length) && !customCharts[id] && !sizeChartImg) continue;
      push({
        ...meta,
        id,
        desc,
        fabric: meta.fabric || detectFabricStretch(`${meta.name} ${desc}`),
        sizes: sizes || CATALOG[0].sizes,
        chart: parsed?.chart || null,
        sizeChartImg,
        imageChartOnly: (!sizes || !Object.keys(sizes).length) && !!sizeChartImg,
        image: img?.currentSrc || img?.src || null,
        colorIndex: Number(card.dataset.color) || 0
      });
    }
    const pageMeta = !found.length ? extractPageProduct() : null;
    if (!found.length) {
      document.querySelectorAll("table").forEach((table, i) => {
        if (table.closest("#safefit-widget, #safefit-tryon")) return;
        const parsed = parseSizeTable(table);
        if (!parsed || Object.keys(parsed.sizes).length < 2) return;
        const heading = table.closest("section, article, main, body")?.querySelector("h1, h2, h3")?.textContent?.trim() || pageMeta?.title || document.title || `Sản phẩm ${i + 1}`;
        push({
          id: `table-${i}`,
          name: heading.slice(0, 60),
          desc: document.body.innerText.slice(0, 500),
          image: pageMeta?.image || null,
          ...parsed
        });
      });
    }
    if (!found.length) {
      if (pageMeta?.image) {
        const guessedCat = guessCategory({ name: pageMeta.title, desc: document.body.innerText.slice(0, 400) });
        const template = CATALOG.find((c) => c.category === guessedCat) || CATALOG[0];
        push({
          ...template,
          id: "page-live-product",
          name: pageMeta.title || "Sản phẩm trên trang này",
          image: pageMeta.image,
          category: guessedCat,
          sample: true
        });
      }
      for (const it of CATALOG) push(it);
    }
    return found;
  }
  function findProduct() {
    products = findProducts();
    return products.find((item) => item.id === selectedProductId) || products[0] || null;
  }
  const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function renderGarmentPicker() {
    const srcTag = product.customChart ? "· bảng size đã tinh chỉnh" : product.imageChartOnly ? "· bảng size dạng ảnh (bấm quét/sửa)" : product.sample ? "· bảng size mẫu" : "";
    modal.querySelector(".sf-garment-source").textContent = srcTag;
    modal.querySelector(".sf-garment-options").innerHTML = products.map((item) => {
      const active = item.id === product.id;
      const sizes = sizesOf(item);
      const swatch = colorOf(item)?.hex || "#7fa889";
      const thumb = item.image ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy">` : "";
      return `<button type="button" class="sf-garment${active ? " active" : ""}" data-product-id="${escapeHtml(item.id)}" aria-pressed="${active}" title="${escapeHtml(item.name)}"><span class="sf-garment-thumb" style="background:${escapeHtml(swatch)}">${thumb}</span><span class="sf-garment-text"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(sizes.length > 1 ? `${sizes[0]} đến ${sizes[sizes.length - 1]}` : sizes[0] || "")}</small></span></button>`;
    }).join("");
    const colorHost = modal.querySelector(".sf-color-options");
    const colors = product.colors || [];
    colorHost.hidden = colors.length < 2;
    colorHost.innerHTML = colors.length < 2 ? "" : `<span>Màu</span>${colors.map((c, i) => {
      const active = i === colorIndexOf(product);
      return `<button type="button" class="sf-color${active ? " active" : ""}" data-color-index="${i}" aria-pressed="${active}"><i style="background:${escapeHtml(c.hex)}"></i>${escapeHtml(c.name)}</button>`;
    }).join("")}`;
    const sizes = sizesOf(product);
    let head, body;
    if (product.chart) {
      const rows = Object.fromEntries(product.chart.rows.map((row) => [normalizeSizeLabel(row[0]), row.slice(1)]));
      head = product.chart.columns.map((label) => `<th>${escapeHtml(label)}</th>`).join("");
      body = (size) => (rows[size] || []).map((value) => `<td>${escapeHtml(value || "...")}</td>`).join("");
    } else {
      const cols = CHART_COLUMNS.filter(([key]) => sizes.some((size) => chartValue(product.sizes[size], key)));
      head = cols.map(([, label]) => `<th>${label}</th>`).join("");
      body = (size) => cols.map(([key]) => `<td>${chartValue(product.sizes[size], key) || "..."}</td>`).join("");
    }
    modal.querySelector(".sf-chart").innerHTML = `<thead><tr><th>Size</th>${head}</tr></thead><tbody>${sizes.map((size) => `<tr data-chart-size="${escapeHtml(size)}" class="${size === selectedSize ? "active" : ""}" tabindex="0" aria-selected="${size === selectedSize}"><th>${escapeHtml(size)}</th>${body(size)}</tr>`).join("")}</tbody>`;
  }

  function estimateChest(height, weight) { return height && weight ? Math.round(0.48 * height + 0.12 * weight + 1) : null; }
  function estimateShoulder(height, gender = "female") { return height ? Math.round(Number(height) * (gender === "male" ? 0.25 : 0.23)) : null; }
  function targetLength(height, item) { return height ? Math.round(height * typeOf(item).lengthRatio) : null; }

  // Độ cử động kết hợp loại trang phục + biến số chất liệu vải + gu mặc cá nhân.
  function comfortFor(key, item = product) {
    const ease = typeOf(item).ease;
    let base;
    if (key in ease) {
      if (ease[key] === null) return null;
      base = [...ease[key], COMFORT[key]?.[2] ?? 12].slice(0, 3);
    } else {
      base = [...(COMFORT[key] || COMFORT.length)];
    }
    if (CIRCUMFERENCE_KEYS.includes(key)) {
      const fab = FABRIC_META[currentFabric(item)] || FABRIC_META.medium;
      const pref = PREF_META[currentPref()] || PREF_META.regular;
      const lo = base[0] + fab.deltaLower + pref.lower;
      const hi = Math.max(lo + 4, base[1] + fab.deltaUpper + pref.upper);
      const tol = Math.max(6, base[2] + fab.tol);
      return [lo, hi, tol];
    }
    return base;
  }
  const easeMid = (key, item = product) => { const c = comfortFor(key, item); return c ? (c[0] + c[1]) / 2 : 0; };

  function estimateBody(gender = profile?.gender, heightOverride = null, seed = null) {
    const m = profile?.measurements || {};
    const male = gender === "male";
    const height = Number(profile?.height) || heightOverride || null;
    const weight = Number(profile?.weight) || null;
    const ratio = male ? { waist: 0.86, hip: 1.0 } : { waist: 0.81, hip: 1.09 };
    const usual = product && !isBottomProduct(product) ? product.sizes?.[profile?.usualSize] : null;
    const usualChest = usual?.chest ? usual.chest - easeMid("chest") : null;
    const measured = (key) => Number(m[key]) > 0 ? Number(m[key]) : null;
    const values = {}, estimated = new Set();
    const set = (key, real, guess) => {
      if (real) { values[key] = real; return; }
      if (guess && Number.isFinite(guess)) { values[key] = Math.round(guess * 10) / 10; estimated.add(key); }
    };
    let chest = measured("chest") || seed?.chest || null;
    if (!chest) chest = usualChest || estimateChest(height, weight) || (measured("waist") ? measured("waist") / ratio.waist : measured("hip") ? measured("hip") / ratio.hip : null);
    set("chest", measured("chest") || seed?.chest, chest);
    set("waist", measured("waist") || seed?.waist, chest ? chest * ratio.waist : null);
    set("hip", measured("hip") || seed?.hip, chest ? chest * ratio.hip : (values.waist ? values.waist / ratio.waist * ratio.hip : null));
    const w = values.waist, h = values.hip;
    set("highHip", measured("highHip"), w && h ? w + (h - w) * (male ? 0.6 : 0.55) : null);
    set("shoulder", measured("shoulder"), estimateShoulder(height, gender) || (values.chest ? values.chest * (male ? 0.46 : 0.44) : null));
    set("bicep", measured("bicep"), values.chest ? values.chest * (male ? 0.33 : 0.31) * (weight && height ? Math.max(0.9, Math.min(1.15, Math.sqrt(weight / ((height / 100) ** 2) / 21.5))) : 1) : null);
    set("armLength", measured("armLength"), height ? height * (male ? 0.35 : 0.345) : null);
    set("thigh", measured("thigh"), h ? h * (male ? 0.56 : 0.58) : null);
    set("legLength", measured("legLength"), height ? height * 0.59 : null);
    return { values, estimated };
  }

  function chartValue(size, key) {
    for (const name of CHART_ALIASES[key] || [key]) if (Number(size?.[name]) > 0) return Number(size[name]);
    return null;
  }

  function getTargets() {
    const m = profile?.measurements || {};
    const hasThreeMeasures = !!(m.chest && m.waist && m.hip);
    const usualGarment = hasThreeMeasures ? {} : (product.sizes[profile?.usualSize] || {});
    const { values, estimated } = estimateBody(profile?.gender);
    const flagged = (key, value) => ({ value, estimated: !m[key] && estimated.has(key) });
    const lengthTarget = product.category === "pants" && m.legLength && profile?.height
      ? { value: Math.round(m.legLength + profile.height * 0.03), estimated: false }
      : { value: targetLength(profile?.height, product), estimated: true };
    if (isBottomProduct(product)) return {
      waist: m.waist ? flagged("waist", m.waist) : usualGarment.waist ? { value: usualGarment.waist - easeMid("waist"), estimated: true } : flagged("waist", values.waist),
      highHip: flagged("highHip", values.highHip),
      hip: flagged("hip", values.hip),
      thigh: flagged("thigh", values.thigh),
      length: lengthTarget
    };
    return {
      shoulder: m.shoulder ? flagged("shoulder", m.shoulder) : { value: estimateShoulder(profile?.height, profile?.gender) || values.shoulder, estimated: true },
      chest: m.chest ? flagged("chest", m.chest) : usualGarment.chest ? { value: usualGarment.chest - easeMid("chest"), estimated: true } : { value: estimateChest(profile?.height, profile?.weight), estimated: true },
      waist: flagged("waist", values.waist),
      highHip: flagged("highHip", values.highHip),
      hip: flagged("hip", values.hip),
      bicep: flagged("bicep", values.bicep),
      armLength: flagged("armLength", values.armLength),
      length: lengthTarget
    };
  }

  function compare(key, garment, body) {
    const dimension = Number(garment);
    if (!Number.isFinite(dimension) || dimension <= 0 || !body) return null;
    const delta = dimension - Number(body);
    const comfort = comfortFor(key);
    if (!comfort) return null;
    const status = fitStatus(key, delta);
    const [lowerComfort, upperComfort, tolerance] = comfort;
    const distance = delta < lowerComfort ? lowerComfort - delta : delta > upperComfort ? delta - upperComfort : 0;
    const score = Math.max(25, Math.round(100 - Math.min(75, distance / tolerance * 55)));
    return { status, score, delta };
  }

  function fitStatus(key, delta) {
    const [lower, upper] = comfortFor(key) || COMFORT.length;
    if (lower < 0) {
      if (delta < lower - 4) return "poor";
      if (delta < lower) return "close";
    } else {
      if (delta < 0) return "poor";
      if (delta < lower) return "close";
    }
    if (delta > upper) return "roomy";
    return "fit";
  }
  const relevantKeys = (garment) => Object.keys(LABELS).filter((key) => chartValue(garment, key) && comfortFor(key) !== null);
  const labelFor = (key) => key === "length" ? typeOf(product).lengthLabel : LABELS[key];

  function evaluate(size) {
    const garment = product.sizes[size] || {};
    const targets = getTargets();
    const parts = relevantKeys(garment).map((key) => ({ key, value: compare(key, chartValue(garment, key), targets[key]?.value), estimated: !!targets[key]?.estimated }));
    const ringPriority = profile?.measurements?.chest && profile?.measurements?.waist && profile?.measurements?.hip;
    const measurable = parts.filter((part) => part.value && (!ringPriority || ["chest", "waist", "hip"].includes(part.key) || !part.estimated));
    const inputCount = [profile?.measurements?.chest, profile?.measurements?.waist, profile?.measurements?.hip, profile?.height, profile?.weight, profile?.usualSize].filter(Boolean).length;
    return { score: inputCount >= 2 && measurable.length >= 1 ? Math.round(measurable.reduce((sum, part) => sum + part.value.score, 0) / measurable.length) : null, parts, measurable };
  }

  function bestSize() {
    return sizesOf(product).map((size) => ({ size, ...evaluate(size) })).sort((a, b) => (b.score || 0) - (a.score || 0))[0];
  }

  function render() {
    product = findProduct();
    renderHistory();
    $(".sf-journal-count").textContent = String(journalCount);
    if (!profile || !product) {
      setPillInfo("Tạo hồ sơ", "muted");
      $(".sf-empty").hidden = false;
      $(".sf-result").hidden = true;
      $(".sf-insufficient").hidden = true;
      return;
    }
    const best = bestSize();
    const availableInputs = [profile.measurements?.chest, profile.measurements?.waist, profile.measurements?.hip, profile.height, profile.weight, profile.usualSize].filter(Boolean).length;
    const enoughData = availableInputs >= 2;
    if (!best) {
      setPillInfo("Cần thêm số đo", "muted");
      $(".sf-empty").hidden = true;
      $(".sf-result").hidden = true;
      $(".sf-insufficient").hidden = false;
      $(".sf-insufficient").innerHTML = `<strong>Chưa đủ thông tin để chấm điểm</strong><p>Hãy điền thêm thông tin để SafeFit đưa ra kết quả chính xác hơn nhé!</p><button class="sf-primary sf-open-dashboard" data-dash-tab="profile" type="button">Bổ sung số đo trên Web SafeFit ↗</button>`;
      return;
    }
    const hasScore = enoughData && Number.isFinite(best.score);
    $(".sf-insufficient").hidden = true;
    if (!product.sizes[selectedSize]) selectedSize = best.size || sizesOf(product)[0];
    $(".sf-empty").hidden = true;
    $(".sf-result").hidden = false;
    const colorName = product.colors?.length > 1 ? ` · ${colorOf(product)?.name}` : "";
    const chartBadge = product.customChart ? " · bảng tùy chỉnh" : product.imageChartOnly ? " · bảng size ảnh" : product.sample ? " · bảng size mẫu" : "";
    $(".sf-product").textContent = `${product.name}${colorName}${chartBadge}`;
    $(".sf-fabric-select").value = currentFabric();
    $(".sf-pref-select").value = currentPref();

    const selectedResult = evaluate(selectedSize);
    setPillInfo(hasScore ? `Size ${selectedSize} · ${selectedResult.score}%` : `Size ${selectedSize} · cần thêm số đo`, hasScore ? "ok" : "muted");
    $(".sf-best-size").textContent = `Size ${selectedSize}`;
    $(".sf-recommend").classList.toggle("incomplete", !hasScore);
    modal.dataset.gender = currentGender();
    modal.classList.toggle("sf-gender-male", modal.dataset.gender === "male");
    modal.classList.toggle("sf-gender-female", modal.dataset.gender === "female");
    modal.querySelector(".sf-stage-profile-name").textContent = `Hồ sơ: ${profile.name || "Đang chọn"} · Gu ${PREF_META[currentPref()].label}`;
    modal.style.setProperty("--sf-gender-shoulder", modal.dataset.gender === "male" ? "1.12" : "0.96");
    modal.style.setProperty("--sf-gender-waist", modal.dataset.gender === "male" ? "1.12" : "0.9");
    modal.style.setProperty("--sf-gender-hip", modal.dataset.gender === "male" ? "0.91" : "1.08");
    modal.querySelectorAll("[data-gender]").forEach((button) => {
      const active = button.dataset.gender === modal.dataset.gender;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    $(".sf-score").textContent = hasScore ? `Độ vừa vặn ${selectedResult.score}%` : "Chưa đủ số đo để chấm điểm";
    const prefText = PREF_META[currentPref()].label.toLowerCase();
    $(".sf-suggestion").textContent = hasScore ? `Gợi ý tối ưu (${prefText}): size ${best.size} · ${best.score}%` : "Hãy bổ sung thêm thông số bên dưới";
    $(".sf-sizes").innerHTML = sizesOf(product).map((size) => `<button type="button" class="sf-size ${size === selectedSize ? "active" : ""}" data-size="${size}" aria-pressed="${size === selectedSize}">${size}</button>`).join("");
    $(".sf-map").innerHTML = selectedResult.parts.map(({ key, value, estimated }) => `<div class="sf-map-row"><span class="sf-map-name"${estimated ? ' title="Ước tính"' : ""}>${estimated ? "≈ " : ""}${labelFor(key)}</span><span class="sf-meter"><i class="${value?.status || "na"}" style="width:${value ? Math.max(12, value.score) : 0}%"></i></span><span class="sf-status ${value?.status || "na"}">${value ? statusLabel(key, value.status, value.delta) : key === "length" && !profile.height ? "Chưa có chiều cao" : "Chưa có số đo"}</span></div>`).join("");
    updateTryon();
  }

  function updateTryon() {
    if (!product || !profile || !selectedSize) return;
    const sizes = sizesOf(product);
    const slider = modal.querySelector(".sf-size-range");
    const sliderIndex = Math.max(0, sizes.indexOf(selectedSize));
    slider.max = String(Math.max(0, sizes.length - 1));
    slider.value = String(sliderIndex);
    modal.querySelector(".sf-range-value").textContent = selectedSize;
    modal.querySelector(".sf-range-labels").innerHTML = sizes.map((size) => `<span class="${size === selectedSize ? "active" : ""}">${escapeHtml(size)}</span>`).join("");
    renderGarmentPicker();
    const result = evaluate(selectedSize);
    const enoughToScore = Number.isFinite(result.score);
    renderTryonDifferences(enoughToScore);
    const worst = enoughToScore ? result.measurable.reduce((status, part) => {
      if (!part.value) return status;
      const rank = { fit: 0, close: 1, roomy: 2, poor: 3 };
      return rank[part.value.status] > rank[status] ? part.value.status : status;
    }, "fit") : null;
    const fitBanner = modal.querySelector(".sf-live-fit");
    fitBanner.classList.toggle("incomplete", !enoughToScore);
    modal.querySelector(".sf-live-fit-text").textContent = enoughToScore ? `Độ vừa vặn ${result.score}% · ${STATUS[worst]}` : "Chưa đủ số đo để chấm điểm";
    modal.querySelector(".sf-fabric-hint").textContent = `${FABRIC_META[currentFabric()].label}. ${FABRIC_META[currentFabric()].note}`;
    modal.querySelector(".sf-model-status").textContent = `Size ${selectedSize}${heatmapOn ? " · Vùng ôm" : ""}`;
    modal.classList.remove("fit", "close", "roomy", "poor");
    if (worst) modal.classList.add(worst);
    modal.dataset.fit = worst || "none";
    modal.querySelector(".sf-score-incomplete").hidden = enoughToScore;

    const m = profile.measurements || {};
    const baseChest = Number(m.chest) || (profile.height && profile.weight ? estimateChest(profile.height, profile.weight) : null);
    const chestRatio = baseChest && product.sizes[selectedSize]?.chest ? product.sizes[selectedSize].chest / (baseChest + (easeMid("chest") || 12)) : 1;
    const waistRatio = m.waist && product.sizes[selectedSize]?.waist ? product.sizes[selectedSize].waist / (m.waist + 8) : chestRatio;
    const hipRatio = m.hip && product.sizes[selectedSize]?.hip ? product.sizes[selectedSize].hip / (m.hip + 8) : waistRatio;
    const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
    const male = currentGender() === "male";
    const shoulderFrame = male ? 1.14 : 0.96, waistFrame = male ? 1.12 : 0.9, hipFrame = male ? 0.91 : 1.08;
    modal.style.setProperty("--sf-body-chest-width", (clamp((Number(m.chest) || 86) / 86, 0.82, 1.2) * shoulderFrame).toFixed(3));
    modal.style.setProperty("--sf-body-waist-width", (clamp((Number(m.waist) || 70) / 70, 0.82, 1.2) * waistFrame).toFixed(3));
    modal.style.setProperty("--sf-body-hip-width", (clamp((Number(m.hip) || 94) / 94, 0.82, 1.2) * hipFrame).toFixed(3));
    modal.style.setProperty("--sf-chest-width", clamp(chestRatio * shoulderFrame, 0.88, 1.22).toFixed(3));
    modal.style.setProperty("--sf-hip-width", clamp(hipRatio * hipFrame, 0.88, 1.22).toFixed(3));
    modal.style.setProperty("--sf-waist-width", clamp(waistRatio * waistFrame, 0.86, 1.22).toFixed(3));
    modal.style.setProperty("--sf-body-height", profile.height ? clamp(Number(profile.height) / 165, 0.9, 1.1).toFixed(3) : "1");
    modal.style.setProperty("--sf-garment-width", clamp(1 + (sliderIndex - (sizes.length - 1) / 2) * 0.035, 0.92, 1.08).toFixed(3));
    modal.style.setProperty("--sf-garment-length", clamp(1 + (sliderIndex - (sizes.length - 1) / 2) * 0.02, 0.94, 1.06).toFixed(3));

    const bottomProduct = isBottomProduct(product), dressProduct = isDressProduct(product);
    const lockedBottom = bottomProduct || dressProduct;
    const bottom = lockedBottom ? "product" : modal.dataset.bottom === "skirt" ? "skirt" : "pants";
    const hasBag = modal.dataset.bag === "true";
    const note = modal.querySelector(".sf-outfit-note");
    note.hidden = !lockedBottom;
    note.textContent = dressProduct ? "Đầm liền, không phối thêm quần hay chân váy."
      : bottomProduct ? `Mô hình đang mặc ${product.category === "skirt" ? "chân váy" : "quần"} theo size đã chọn, phối cùng áo thun trơn.` : "";
    const cssSkirt = bottom === "skirt" || dressProduct || product.category === "skirt";
    modal.querySelectorAll(".sf-skirt").forEach((el) => { el.hidden = !cssSkirt; });
    modal.querySelectorAll(".sf-pants").forEach((el) => { el.hidden = cssSkirt; });
    modal.querySelectorAll(".sf-bag").forEach((el) => { el.hidden = !hasBag; });
    modal.querySelectorAll(".sf-outfit-option").forEach((button) => {
      const isBagButton = button.dataset.outfit === "bag";
      const active = isBagButton ? hasBag : button.dataset.outfit === bottom;
      button.disabled = lockedBottom && !isBagButton;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    modal.querySelector(".sf-ce-page-img").hidden = !product.sizeChartImg;
    applyThreeFit();
    syncArContext();
  }

  function renderTryonDifferences(enoughToScore) {
    const size = product?.sizes?.[selectedSize] || {};
    const targets = getTargets();
    const keys = relevantKeys(size);
    modal.querySelector(".sf-difference-list").innerHTML = keys.map((key) => {
      const label = labelFor(key);
      const body = targets[key]?.value, garment = chartValue(size, key);
      const tag = targets[key]?.estimated ? `<small>(Ước tính)</small>` : "";
      if (key === "length" && !body) return `<div><span>${label}</span><em>Chưa có chiều cao</em></div>`;
      if (!body || !garment) return `<div><span>${label}</span><em>Chưa có số đo</em></div>`;
      const delta = garment - Number(body);
      const diffText = delta > 0 ? `rộng hơn ${delta.toFixed(1)} cm` : delta < 0 ? `nhỏ hơn ${Math.abs(delta).toFixed(1)} cm` : "bằng số đo";
      if (!enoughToScore) return `<div><span>${label}</span><strong class="unknown">${diffText}${tag}</strong></div>`;
      const status = fitStatus(key, delta);
      return `<div><span>${label}</span><strong class="${status}">${diffText} (${statusLabel(key, status, delta)})${tag}</strong></div>`;
    }).join("");
    const { values, estimated } = estimateBody(profile?.gender);
    modal.querySelector(".sf-body-measures").innerHTML = EXTENDED.map(([key, label]) => {
      const value = values[key];
      return `<div><span>${label}</span><b>${value ? `${Math.round(value)} cm` : "Chưa có"}${value && estimated.has(key) ? "<i>(Ước tính)</i>" : ""}</b></div>`;
    }).join("");
  }

  // ---- Lưu Nhật ký thử đồ ----
  async function saveCurrentToJournal() {
    if (!product || !profile || !selectedSize) return;
    const res = evaluate(selectedSize);
    const best = bestSize();
    const entry = {
      productId: product.id,
      productName: product.name,
      shopName: shopNameOf(),
      shopHost: location.hostname,
      url: location.href,
      image: product.image,
      category: product.category || guessCategory(product),
      colorName: colorOf(product)?.name || "",
      colorHex: colorOf(product)?.hex || "#7fa889",
      fabricStretch: currentFabric(),
      selectedSize,
      recommendedSize: best?.size || selectedSize,
      score: res.score,
      profileId: profile.id,
      profileName: profile.name,
      fitPreference: currentPref(),
      parts: res.parts.filter((p) => p.value).map((p) => ({
        key: p.key,
        label: labelFor(p.key),
        delta: p.value.delta,
        status: p.value.status,
        statusText: statusLabel(p.key, p.value.status, p.value.delta)
      }))
    };
    const { list } = await Store.addJournalEntry(entry);
    journalCount = list.length;
    $(".sf-journal-count").textContent = String(journalCount);
    showToast(`Đã lưu "${product.name}" (Size ${selectedSize}) vào nhật ký thử đồ!`);
    const btn = modal.querySelector(".sf-modal-save-journal");
    if (btn) {
      btn.textContent = "✓ Đã lưu vào nhật ký";
      setTimeout(() => { btn.textContent = "★ Lưu vào nhật ký thử đồ"; }, 2200);
    }
  }

  // ---- Khung Quét ảnh bảng size (OCR cục bộ) & Chỉnh nhanh thông số ----
  function serializeProductChart(item) {
    if (item?.chart) {
      return [["Size", ...item.chart.columns].join(", "), ...item.chart.rows.map((r) => r.join(", "))].join("\n");
    }
    const sizes = sizesOf(item);
    const cols = CHART_COLUMNS.filter(([k]) => sizes.some((s) => chartValue(item.sizes[s], k)));
    return [
      ["Size", ...cols.map(([, l]) => l)].join(", "),
      ...sizes.map((s) => [s, ...cols.map(([k]) => chartValue(item.sizes[s], k) || "")].join(", "))
    ].join("\n");
  }

  function openChartEditor(preloadPageImg = false) {
    const editor = modal.querySelector(".sf-chart-editor");
    editor.hidden = false;
    modal.querySelector(".sf-ce-textarea").value = serializeProductChart(product);
    if (preloadPageImg && product?.sizeChartImg) {
      loadChartPreview(product.sizeChartImg);
    }
  }

  async function loadChartPreview(src) {
    const preview = modal.querySelector(".sf-ce-preview");
    const img = modal.querySelector(".sf-ce-img");
    const status = modal.querySelector(".sf-ce-ocr-status");
    preview.hidden = false;
    img.src = src;
    status.textContent = "Đang đọc bảng size từ ảnh ngay trên máy…";
    await new Promise((r) => { img.onload = r; img.onerror = r; });
    if ("TextDetector" in window) {
      try {
        const detector = new window.TextDetector();
        const blocks = await detector.detect(img);
        if (blocks?.length) {
          const text = blocks.map((b) => b.rawValue).join("\n");
          modal.querySelector(".sf-ce-textarea").value = text;
          status.textContent = "Đã đọc chữ từ ảnh ngay trên máy. Bạn kiểm tra nhanh các con số bên dưới rồi bấm Áp dụng nhé.";
          return;
        }
      } catch { /* rơi về chế độ đối chiếu trực quan */ }
    }
    status.textContent = "Bạn có thể nhìn trực tiếp ảnh này để chỉnh nhanh các con số ở khung bên dưới.";
  }

  function renderHistory() {
    const host = $(".sf-history");
    host.hidden = profiles.length === 0;
    host.innerHTML = profiles.length ? `<label>Hồ sơ của bạn<select class="sf-profile-select">${profiles.map((p) => `<option value="${p.id}" ${p.id === profile?.id ? "selected" : ""}>${String(p.name || "Hồ sơ").replace(/[&<>"']/g, "")}</option>`).join("")}</select></label><div class="sf-profile-actions"><button type="button" class="sf-open-dashboard" data-dash-tab="profile">Quản lý / sửa hồ sơ ↗</button><button type="button" class="sf-delete-profile">Xóa hồ sơ này</button></div>` : "";
  }

  async function readProfile() {
    try {
      const [pRes, jList] = await Promise.all([Store.loadProfiles(), Store.loadJournal()]);
      profiles = pRes.profiles;
      profile = profiles.find((p) => p.id === pRes.activeId) || profiles[0] || null;
      journalCount = jList.length;
      const syncKey = profile ? `${profile.id}:${profile.gender}:${profile.fitPreference}` : "";
      if (syncKey !== genderSyncKey) {
        genderSyncKey = syncKey;
        viewGender = null;
        viewPrefOverride = null;
      }
    } catch {
      profile = null;
      profiles = [];
    }
    render();
  }

  function openTryonModal(showEditor = false) {
    modal.hidden = false;
    document.documentElement.classList.add("sf-modal-open");
    updateTryon();
    if (showEditor) openChartEditor(!!product?.sizeChartImg);
    if (modal.dataset.mode === "3d") {
      if (mannequinState === "ready") { mannequinView.resize(); applyThreeFit(); }
      else initThreeView();
    } else {
      setModalMode("ar");
    }
    modal.querySelector(".sf-modal-close").focus();
  }

  function closeTryon() {
    modal.hidden = true;
    modal.querySelector(".sf-ai-overlay").hidden = true;
    document.documentElement.classList.remove("sf-modal-open");
    arController?.stop();
  }

  // ---- Hộp thoại Thử đồ như ảnh thật (đồng bộ từ Web SafeFit sang Extension) ----
  const sfAiState = { personDataUrl: null, resultDataUrl: null, view: "result", busy: false };

  function compressPersonFile(file, maxSide = 896) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error("Không đọc được tệp ảnh này."));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Tệp không phải ảnh hợp lệ."));
        img.onload = () => {
          const sc = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * sc));
          const h = Math.max(1, Math.round(img.height * sc));
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL("image/jpeg", 0.9));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function renderSfAiPreview() {
    const emptyEl = modal.querySelector(".sf-ai-empty");
    const imgEl = modal.querySelector(".sf-ai-img");
    const cmpBar = modal.querySelector(".sf-ai-compare");
    const dlBtn = modal.querySelector(".sf-ai-download");
    const shown = sfAiState.resultDataUrl && sfAiState.view === "result" ? sfAiState.resultDataUrl : sfAiState.personDataUrl;
    emptyEl.hidden = !!shown;
    imgEl.hidden = !shown;
    if (shown) imgEl.src = shown;
    cmpBar.hidden = !sfAiState.resultDataUrl;
    dlBtn.hidden = !sfAiState.resultDataUrl;
    if (sfAiState.resultDataUrl) dlBtn.href = sfAiState.resultDataUrl;
    modal.querySelectorAll("[data-sf-ai-view]").forEach((b) => b.classList.toggle("active", b.dataset.sfAiView === sfAiState.view));
  }

  async function waitForSfVideoFrame(videoEl, timeoutMs = 1800) {
    const start = performance.now();
    while (performance.now() - start < timeoutMs) {
      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) return true;
      await new Promise((r) => setTimeout(r, 120));
    }
    return !!(videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0);
  }

  async function captureSfAiSnapshot(autoStartCamera = false) {
    const msg = modal.querySelector(".sf-ai-msg");
    msg.classList.remove("error");
    try {
      const aiApi = globalThis.SafeFitAI;
      if (!aiApi) throw new Error("Hãy nhấn F5 tải lại trang web sau khi cập nhật tiện ích SafeFit nhé.");
      let videoEl = arController?.getVideoElement?.() || modal.querySelector(".sf-ar-video");
      let ready = !!(videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0);
      if (!ready && autoStartCamera) {
        msg.textContent = "Đang bật Camera để chụp ảnh của bạn…";
        const ctrl = await ensureArController();
        syncArContext();
        await ctrl.startCamera();
        videoEl = ctrl.getVideoElement?.() || modal.querySelector(".sf-ar-video");
        ready = await waitForSfVideoFrame(videoEl, 2000);
      }
      if (ready && videoEl) {
        sfAiState.personDataUrl = aiApi.captureCleanVideoFrame(videoEl);
        sfAiState.resultDataUrl = null;
        sfAiState.view = "original";
        renderSfAiPreview();
        msg.textContent = "Đã chụp khung hình sạch từ Camera. Bấm Tạo ảnh mặc thử AI để xem kết quả nhé!";
      } else {
        msg.textContent = "Chưa bật được Camera trên trang này. Bạn hãy cấp quyền Camera hoặc bấm Hoặc tải ảnh của bạn ở trên nhé.";
      }
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
  }

  async function openSfAiModal() {
    const cfg = await Store.loadAiConfig();
    modal.querySelector(".sf-ai-provider").value = cfg.provider || "free";
    modal.querySelector(".sf-ai-key").value = cfg.apiKey || "";
    modal.querySelector(".sf-ai-msg").textContent = "";
    modal.querySelector(".sf-ai-overlay").hidden = false;
    const videoEl = arController?.getVideoElement?.() || modal.querySelector(".sf-ar-video");
    const camLive = arController?.getMode?.() === "camera" || (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0);
    if (camLive) {
      await captureSfAiSnapshot(false);
    } else {
      renderSfAiPreview();
    }
  }

  async function runSfAiGenerate() {
    if (sfAiState.busy || !product) return;
    const msg = modal.querySelector(".sf-ai-msg");
    msg.classList.remove("error");
    const provider = modal.querySelector(".sf-ai-provider").value || "free";
    const apiKey = modal.querySelector(".sf-ai-key").value.trim();
    if (provider !== "free" && !apiKey) {
      msg.classList.add("error");
      msg.textContent = "Bạn đang chọn chế độ khóa riêng nhưng chưa nhập khóa, hoặc hãy chuyển về Miễn phí mặc định nhé.";
      return;
    }
    if (!sfAiState.personDataUrl) {
      msg.classList.add("error");
      msg.textContent = "Hãy chụp ảnh từ Camera hoặc tải 1 ảnh của bạn trước nhé.";
      return;
    }

    await Store.saveAiConfig({ provider, apiKey });
    sfAiState.busy = true;
    const loadingEl = modal.querySelector(".sf-ai-loading");
    const loadingText = modal.querySelector(".sf-ai-loading-text");
    const genBtn = modal.querySelector(".sf-ai-generate");
    loadingText.textContent = "AI đang mặc thử trang phục lên ảnh của bạn…";
    loadingEl.hidden = false;
    genBtn.disabled = true;
    msg.textContent = "";

    try {
      const aiApi = globalThis.SafeFitAI;
      if (!aiApi) throw new Error("Hãy nhấn F5 tải lại trang web sau khi cập nhật tiện ích SafeFit nhé.");
      const res = evaluate(selectedSize || sizesOf(product)[0]);
      const fitSummary = res.parts
        .filter((p) => p.value)
        .map((p) => `${labelFor(p.key)}: ${statusLabel(p.key, p.value.status, p.value.delta)} (${p.value.delta >= 0 ? "+" : ""}${p.value.delta.toFixed(1)} cm)`)
        .join(", ");

      const out = await aiApi.generatePhotorealisticTryOn({
        provider,
        apiKey,
        personDataUrl: sfAiState.personDataUrl,
        product: {
          name: product.name,
          category: product.category || guessCategory(product),
          fabric: currentFabric(),
          colorHex: colorOf(product)?.hex || "#c5bbf5",
          image: product.image,
          size: selectedSize || sizesOf(product)[0] || "M"
        },
        fitSummary,
        onProgress: (text) => { loadingText.textContent = text; }
      });
      sfAiState.resultDataUrl = out.imageDataUrl;
      sfAiState.view = "result";
      renderSfAiPreview();
      msg.textContent = out.note;
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message || "Không thể tạo ảnh mặc thử AI lúc này.";
    } finally {
      sfAiState.busy = false;
      loadingEl.hidden = true;
      genBtn.disabled = false;
    }
  }

  // ---- Sự kiện Widget ----
  widget.addEventListener("click", async (event) => {
    const sizeButton = event.target.closest("[data-size]");
    if (sizeButton) { selectedSize = sizeButton.dataset.size; render(); return; }
    if (event.target.closest(".sf-toggle") || (widget.classList.contains("collapsed") && event.target.closest(".sf-head"))) {
      setCollapsed(!widget.classList.contains("collapsed"));
      return;
    }
    if (event.target.closest(".sf-tryon-open")) { openTryonModal(false); return; }
    if (event.target.closest(".sf-open-chart-editor")) { openTryonModal(true); return; }
    if (event.target.closest(".sf-save-journal")) { await saveCurrentToJournal(); return; }
    const dashBtn = event.target.closest(".sf-open-dashboard");
    if (dashBtn) { openDashboard(dashBtn.dataset.dashTab || "profile"); return; }
    if (event.target.closest(".sf-delete-profile")) {
      const remaining = profiles.filter((p) => p.id !== profile?.id);
      await Store.saveProfiles(remaining, remaining[0]?.id || null);
      await readProfile();
      return;
    }
  });

  widget.addEventListener("change", async (event) => {
    if (event.target.matches(".sf-profile-select")) {
      await Store.setActiveProfile(event.target.value);
      await readProfile();
      return;
    }
    if (event.target.matches(".sf-fabric-select") && product) {
      chosenFabric[product.id] = event.target.value;
      render();
      return;
    }
    if (event.target.matches(".sf-pref-select")) {
      viewPrefOverride = event.target.value;
      selectedSize = null;
      render();
    }
  });

  // ---- Sự kiện Modal ----
  modal.addEventListener("click", async (event) => {
    if (event.target.closest(".sf-modal-close") || event.target.closest("[data-close-modal]")) { closeTryon(); return; }
    const dashBtn = event.target.closest(".sf-open-dashboard");
    if (dashBtn) { openDashboard(dashBtn.dataset.dashTab || "profile"); return; }
    const modeBtn = event.target.closest(".sf-mode-tab");
    if (modeBtn) { setModalMode(modeBtn.dataset.mode); return; }
    if (event.target.closest(".sf-heatmap-toggle")) {
      heatmapOn = !heatmapOn;
      const btn = modal.querySelector(".sf-heatmap-toggle");
      btn.classList.toggle("active", heatmapOn);
      btn.setAttribute("aria-pressed", String(heatmapOn));
      modal.querySelector(".sf-heatmap-legend").hidden = !heatmapOn;
      updateTryon();
      return;
    }
    if (event.target.closest(".sf-ar-ai-open")) { await openSfAiModal(); return; }
    if (event.target.closest("[data-close-sf-ai]")) { modal.querySelector(".sf-ai-overlay").hidden = true; return; }
    if (event.target.closest(".sf-ai-snap")) { await captureSfAiSnapshot(true); return; }
    if (event.target.closest(".sf-ai-generate")) { await runSfAiGenerate(); return; }
    if (event.target.closest(".sf-ai-save-key")) {
      const provider = modal.querySelector(".sf-ai-provider").value;
      const apiKey = modal.querySelector(".sf-ai-key").value.trim();
      await Store.saveAiConfig({ provider, apiKey });
      const msg = modal.querySelector(".sf-ai-msg");
      msg.classList.remove("error");
      msg.textContent = "Đã lưu tùy chọn dịch vụ AI trên máy của bạn.";
      return;
    }
    const aiViewBtn = event.target.closest("[data-sf-ai-view]");
    if (aiViewBtn) { sfAiState.view = aiViewBtn.dataset.sfAiView; renderSfAiPreview(); return; }
    if (event.target.closest(".sf-ar-start")) {
      const ctrl = await ensureArController();
      syncArContext();
      await ctrl.startCamera();
      return;
    }
    if (event.target.closest(".sf-ar-sim")) {
      const ctrl = await ensureArController();
      syncArContext();
      ctrl.startSimulation();
      return;
    }
    if (event.target.closest(".sf-ar-cutout")) {
      arRemoveBg = !arRemoveBg;
      const btn = modal.querySelector(".sf-ar-cutout");
      btn.classList.toggle("active", arRemoveBg);
      btn.setAttribute("aria-pressed", String(arRemoveBg));
      arController?.setRemoveBg(arRemoveBg);
      return;
    }
    if (event.target.closest(".sf-ar-skeleton")) {
      arShowSkeleton = !arShowSkeleton;
      const btn = modal.querySelector(".sf-ar-skeleton");
      btn.classList.toggle("active", arShowSkeleton);
      btn.setAttribute("aria-pressed", String(arShowSkeleton));
      arController?.setShowSkeleton(arShowSkeleton);
      return;
    }
    if (event.target.closest(".sf-ar-reset")) { arController?.resetOffset(); return; }
    if (event.target.closest(".sf-ar-stop")) { arController?.stop(); return; }
    if (event.target.closest(".sf-toggle-chart-editor")) {
      const editor = modal.querySelector(".sf-chart-editor");
      if (editor.hidden) openChartEditor(!!product?.sizeChartImg);
      else editor.hidden = true;
      return;
    }
    if (event.target.closest(".sf-ce-close")) { modal.querySelector(".sf-chart-editor").hidden = true; return; }
    if (event.target.closest(".sf-ce-page-img") && product?.sizeChartImg) { loadChartPreview(product.sizeChartImg); return; }
    if (event.target.closest(".sf-ce-apply") && product) {
      const parsed = parsePastedSizeText(modal.querySelector(".sf-ce-textarea").value);
      if (!parsed) {
        alert("Chưa nhận diện được bảng size. Hãy đảm bảo dòng đầu là tiêu đề cột (Size, Vai, Ngực, Eo, Hông, Dài...) và mỗi size một dòng.");
        return;
      }
      customCharts[product.id] = parsed;
      selectedSize = null;
      modal.querySelector(".sf-chart-editor").hidden = true;
      render();
      showToast("Đã cập nhật bảng size mới cho sản phẩm!");
      return;
    }
    if (event.target.closest(".sf-modal-save-journal")) { await saveCurrentToJournal(); return; }
    const garmentButton = event.target.closest("[data-product-id]");
    if (garmentButton) { selectedProductId = garmentButton.dataset.productId; selectedSize = null; render(); return; }
    const colorButton = event.target.closest("[data-color-index]");
    if (colorButton && product) { chosenColor[product.id] = Number(colorButton.dataset.colorIndex) || 0; render(); return; }
    const chartRow = event.target.closest("[data-chart-size]");
    if (chartRow) { selectedSize = chartRow.dataset.chartSize; render(); return; }
    const outfitButton = event.target.closest("[data-outfit]");
    if (outfitButton && !outfitButton.disabled) {
      if (outfitButton.dataset.outfit === "bag") modal.dataset.bag = modal.dataset.bag === "true" ? "false" : "true";
      else modal.dataset.bottom = outfitButton.dataset.outfit;
      updateTryon();
      return;
    }
    const angleBtn = event.target.closest("[data-sf-angle]");
    if (angleBtn) { setRotation(Number(angleBtn.dataset.sfAngle)); return; }
    const zoomBtn = event.target.closest("[data-sf-zoom]");
    if (zoomBtn) {
      mannequinZoom = Math.max(0.75, Math.min(1.75, mannequinZoom + Number(zoomBtn.dataset.sfZoom)));
      mannequinView?.setZoom?.(mannequinZoom);
      return;
    }
    const genderButton = event.target.closest("[data-gender]");
    if (genderButton) {
      const gender = genderButton.dataset.gender === "male" ? "male" : "female";
      viewGender = gender === (profile?.gender === "male" ? "male" : "female") ? null : gender;
      render();
    }
  });

  modal.querySelector(".sf-ce-file").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadChartPreview(reader.result);
    reader.readAsDataURL(file);
  });

  modal.querySelector(".sf-ar-file").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file || !product) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      customImages[product.id] = reader.result;
      render();
      showToast("Đã tải ảnh sản phẩm vào gương thử đồ!");
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  });

  modal.querySelector(".sf-ai-person-file").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const msg = modal.querySelector(".sf-ai-msg");
    msg.classList.remove("error");
    try {
      sfAiState.personDataUrl = await compressPersonFile(file, 896);
      sfAiState.resultDataUrl = null;
      sfAiState.view = "original";
      renderSfAiPreview();
      msg.textContent = "Đã tải ảnh của bạn. Bấm Tạo ảnh mặc thử AI để xem kết quả!";
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
    event.target.value = "";
  });

  modal.querySelector(".sf-ar-scale").addEventListener("input", syncArContext);
  modal.querySelector(".sf-ar-opacity").addEventListener("input", syncArContext);
  modal.querySelector(".sf-size-range").addEventListener("input", (event) => {
    const sizes = sizesOf(product);
    selectedSize = sizes[Number(event.target.value)] || selectedSize;
    render();
  });

  const rotation = modal.querySelector(".sf-rotation");
  function setRotation(value) {
    const raw = Number(value) || 0;
    const degrees = raw >= 0 && raw <= 360 ? raw : ((raw % 360) + 360) % 360;
    rotation.value = String(Math.round(degrees));
    modal.querySelector(".sf-rotation-value").textContent = `${Math.round(degrees)}°`;
    modal.querySelectorAll("[data-sf-angle]").forEach((b) => {
      const target = Number(b.dataset.sfAngle);
      const diff = Math.min(Math.abs(degrees - target), 360 - Math.abs(degrees - target));
      b.classList.toggle("active", diff < 12);
    });
    modal.querySelector(".sf-css-mannequin").style.setProperty("--sf-rotation", `${degrees}deg`);
    modal.dataset.rotation = String(degrees);
    mannequinView?.setRotation(degrees);
  }
  rotation.addEventListener("input", (event) => setRotation(event.target.value));
  const stage = modal.querySelector(".sf-mannequin-stage");
  let dragX = null;
  stage.addEventListener("pointerdown", (event) => {
    if (modal.dataset.mode !== "3d" || event.target.closest("button, a, input, select")) return;
    dragX = event.clientX;
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("dragging");
  });
  stage.addEventListener("pointermove", (event) => {
    if (dragX === null) return;
    const delta = event.clientX - dragX;
    dragX = event.clientX;
    setRotation(Number(rotation.value) + delta * 1.4);
  });
  const endDrag = () => { dragX = null; stage.classList.remove("dragging"); };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("wheel", (event) => {
    if (modal.dataset.mode !== "3d") return;
    event.preventDefault();
    mannequinZoom = Math.max(0.75, Math.min(1.75, mannequinZoom + (event.deltaY < 0 ? 0.1 : -0.1)));
    mannequinView?.setZoom?.(mannequinZoom);
  }, { passive: false });

  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) closeTryon(); });
  modal.addEventListener("keydown", (event) => {
    const row = event.target.closest?.("[data-chart-size]");
    if (row && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); selectedSize = row.dataset.chartSize; render(); modal.querySelector(`[data-chart-size="${selectedSize}"]`)?.focus(); }
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest?.("#safefit-widget, #safefit-tryon")) return;
    const card = event.target.closest?.("[data-product]");
    if (!card) return;
    let id = null;
    try { id = JSON.parse(card.dataset.product)?.id || null; } catch { return; }
    if (!id) return;
    if (event.target.closest("[data-color-index]")) chosenColor[id] = Number(card.dataset.color) || 0;
    if (id !== selectedProductId) { selectedProductId = id; selectedSize = null; }
    render();
  });
  document.addEventListener("safefit:color", (event) => {
    const card = event.target.closest?.("[data-product]");
    if (!card) return;
    try { const id = JSON.parse(card.dataset.product)?.id; if (id) { chosenColor[id] = Number(card.dataset.color) || 0; render(); } } catch { /* bỏ qua */ }
  });

  let flashTimer = 0;
  Store.onStorageChange((changes) => {
    if (!(changes[Store.KEYS.PROFILES] || changes[Store.KEYS.ACTIVE] || changes[Store.KEYS.JOURNAL])) return;
    readProfile();
    widget.classList.add("sf-updated");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => widget.classList.remove("sf-updated"), 1200);
  });
  readProfile();
})();
