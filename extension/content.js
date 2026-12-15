(() => {
  "use strict";

  const PROFILE_KEY = "safefitProfiles";
  const ACTIVE_KEY = "safefitActiveProfile";
  const LEGACY_KEY = "safefitProfile";
  const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL"];
  const LABELS = { shoulder: "Vai", chest: "Ngực", waist: "Eo", highHip: "Hông", hip: "Mông", bicep: "Bắp tay", armLength: "Dài tay", thigh: "Đùi", length: "Chiều dài" };
  // Số đo mở rộng trong hồ sơ (cm). "hip" = Mông (vòng 3), "highHip" = Hông (ngang xương chậu).
  const EXTENDED = [["highHip", "Hông"], ["shoulder", "Vai"], ["bicep", "Bắp tay"], ["armLength", "Dài tay"], ["thigh", "Đùi"], ["legLength", "Dài chân"]];
  // Bảng size có thể dùng tên khác cho cùng một số đo.
  const CHART_ALIASES = { armLength: ["armLength", "sleeve", "sleeveLength"], highHip: ["highHip", "upperHip"], thigh: ["thigh"], bicep: ["bicep", "upperArm"] };
  // [độ cử động tối thiểu, tối đa, dung sai chấm điểm] theo cm.
  const COMFORT = { chest: [6, 18, 16], waist: [4, 12, 16], hip: [4, 12, 16], highHip: [4, 12, 16], shoulder: [0, 5, 8], length: [0, 3, 12], bicep: [2, 8, 8], thigh: [2, 10, 10], armLength: [0, 3, 8] };
  // Từng loại trang phục có độ cử động thiết kế riêng (sơ mi oversize rộng hơn polo, đầm chữ A rộng hông…).
  // lengthRatio: chiều dài chuẩn của loại đồ so với chiều cao người mặc. ease[key] = null → không chấm số đo đó.
  const GARMENT_TYPES = {
    shirt: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.325, ease: { chest: [18, 36, 18], shoulder: [6, 16, 10], length: [-4, 4, 10], armLength: [-3, 4, 8] } },
    polo: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.42, ease: { chest: [6, 20, 16], shoulder: [0, 9, 8], length: [-5, 5, 10], armLength: null } },
    tee: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.39, ease: {} },
    dress: { kind: "dress", lengthLabel: "Dài đầm", lengthRatio: 0.67, ease: { chest: [0, 10, 12], shoulder: [-6, 2, 8], hip: [10, 45, 20], length: [-8, 8, 12] } },
    pants: { kind: "bottom", lengthLabel: "Dài quần", lengthRatio: 0.615, ease: { waist: [0, 6, 10], hip: [4, 14, 14], thigh: [3, 14, 12], length: [-4, 6, 10] } },
    skirt: { kind: "bottom", lengthLabel: "Dài váy", lengthRatio: 0.53, ease: { waist: [-3, 5, 10], hip: [4, 16, 16], length: [-8, 8, 12] } }
  };

  // ---- Bộ đọc bảng size: nhận diện cột theo tiêu đề tiếng Việt / tiếng Anh ----
  // Thứ tự quan trọng: "Dài chân váy lót" trước "Dài", "Dài tay" trước "Dài", "Rộng eo" trước "Hông"…
  const HEADER_RULES = [
    [/lót|lining/i, "liningLength"],
    [/dài\s*tay|tay\s*áo|sleeve/i, "sleeve"],
    [/dài|length|chiều\s*cao\s*sản\s*phẩm/i, "length"],
    [/vai|shoulder/i, "shoulder"],
    [/bắp\s*tay|bicep/i, "bicep"],
    [/đùi|thigh/i, "thigh"],
    [/rộng\s*thân|ngực|chest|bust/i, "chest"],
    [/eo|waist/i, "waist"],
    [/hông|mông|hip/i, "hip"]
  ];
  // Số đo phẳng (đo một mặt) cần nhân 2 để ra chu vi: "Rộng thân", "(đo phẳng)", "1/2 …".
  const FLAT_HEADER = /đo\s*phẳng|flat|rộng\s*thân|½|1\/2|nửa/i;
  const CIRCUMFERENCE_KEYS = ["chest", "waist", "hip", "thigh", "highHip", "bicep"];
  // Ngưỡng nhận diện số đo phẳng khi tiêu đề không ghi rõ (chu vi người lớn không thể nhỏ hơn).
  const FLAT_LIMIT = { chest: 60, waist: 45, hip: 60, thigh: 36, highHip: 55, bicep: 18 };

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
  // headers: tiêu đề cột (cột đầu là Size); rows: [[size, giá trị…]] → { sizes chuẩn hóa (chu vi, cm), chart hiển thị }.
  function normalizeChart(headers, rows) {
    const columns = headers.slice(1).map((label) => {
      const key = headerKey(label);
      return { label: String(label).trim(), key, flat: FLAT_HEADER.test(label), fromCenterBack: key === "sleeve" && /giữa\s*sau|center\s*back|\bcb\b/i.test(label) };
    });
    const sizes = {}, chartRows = [];
    for (const row of rows) {
      const size = normalizeSizeLabel(row[0]);
      if (!size || size.length > 6) continue;
      const out = {};
      columns.forEach((column, i) => {
        let value = parseNumber(row[i + 1]);
        if (!column.key || !(value > 0)) return;
        if (CIRCUMFERENCE_KEYS.includes(column.key) && (column.flat || value < FLAT_LIMIT[column.key])) value *= 2;
        if (column.key === "sleeve") out[column.fromCenterBack ? "sleeveCB" : "armLength"] = value;
        else out[column.key] = value;
      });
      // "Dài tay từ giữa sau" = nửa rộng vai + dài tay từ đầu vai → quy về dài tay để so với số đo tay.
      if (out.sleeveCB) out.armLength = Math.round((out.sleeveCB - (out.shoulder ? out.shoulder / 2 : 22)) * 10) / 10;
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

  // Bộ 5 sản phẩm CHẠM. STUDIO – dùng làm bảng mẫu khi trang không công bố bảng size.
  const CATALOG = [
    { id: "ao1", name: "Áo Sơ Mi Dáng Ngắn", category: "shirt", colors: [{ name: "Hồng phấn", hex: "#F2C6D0" }],
      headers: ["Size", "Dài thân", "Chiều rộng vai", "Rộng thân (đo phẳng)", "Dài tay từ giữa sau"],
      rows: [["XS", 50, 47, 56, 76], ["S", 51, 48, 58, 78], ["M", 52, 49, 60, 80], ["L", 53, 50, 62, 81.5], ["XL", 54, 51.5, 65, 82.5], ["XXL", 55, 52.5, 68, 83]] },
    { id: "ao2", name: "Áo Polo Kẻ Ngang", category: "polo", colors: [{ name: "Xám than sọc ngang", hex: "#4A4E54" }],
      headers: ["Size", "Dài thân", "Chiều rộng vai", "Rộng thân (đo phẳng)", "Dài tay từ giữa sau"],
      rows: [["XS", 64.5, 45.5, 49.5, 45], ["S", 66.5, 47, 52.5, 46], ["M", 69.5, 48.5, 55.5, 48], ["L", 72.5, 50, 58.5, 50], ["XL", 75.5, 52, 62.5, 52], ["XXL", 78, 54, 66.5, 53]] },
    { id: "dam1", name: "Đầm Sát Nách Dáng Suông", category: "dress", colors: [{ name: "Xanh rêu", hex: "#4F6358" }],
      headers: ["Size", "Dài thân", "Chiều rộng vai", "Rộng thân (đo phẳng)", "Rộng hông"],
      rows: [["XS", 105.5, 33, 39, 120], ["S", 107.5, 34, 41.5, 124.5], ["M", 109, 35, 44, 129], ["L", 111, 36, 46.5, 133.5]] },
    { id: "quan1", name: "Quần Ống Suông Xếp Ly", category: "pants", colors: [{ name: "Xám rêu", hex: "#5B6460" }],
      headers: ["Size", "Eo", "Hông", "Đùi", "Dài quần"],
      rows: [["XS", 62, 92, 58, 97], ["S", 66, 96, 60, 99], ["M", 70, 100, 62, 101], ["L", 74, 104, 64, 103], ["XL", 78, 108, 66, 105]] },
    { id: "vay1", name: "Chân Váy Lụa Dáng Dài", category: "skirt", colors: [{ name: "Đỏ rượu", hex: "#9E474E" }, { name: "Xanh cổ vịt", hex: "#1E5B70" }],
      headers: ["Size", "Rộng eo (đo êm)", "Rộng hông", "Dài chân váy", "Dài chân váy lót"],
      rows: [["XS", 61, 92, 85, 62], ["S", 65, 96, 87, 64], ["M", 69, 100, 87, 64], ["L", 73, 104, 89, 66]] }
  ].map(({ headers, rows, ...item }) => ({ ...item, ...normalizeChart(headers, rows), sample: true }));
  // Cột hiển thị khi sản phẩm chỉ có số đo chuẩn hóa (không kèm bảng size gốc).
  const CHART_COLUMNS = [["shoulder", "Vai"], ["chest", "Ngực"], ["waist", "Eo"], ["highHip", "Hông"], ["hip", "Mông"], ["armLength", "Dài tay"], ["thigh", "Đùi"], ["length", "Dài"]];
  const STATUS = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng / form thụng", poor: "Chật" };
  const LENGTH_STATUS = { fit: "Vừa vặn", close: "Hơi ngắn", roomy: "Dài hơn chuẩn", poor: "Ngắn" };
  const statusLabel = (key, status, delta) => (key === "length" || key === "armLength") && (delta < 0 || status === "roomy") ? LENGTH_STATUS[status] : STATUS[status];

  if (document.getElementById("safefit-widget")) return;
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
        <p>Số đo của bạn được lưu cục bộ trên thiết bị.</p>
        <button class="sf-primary sf-open-popup" type="button">Mở SafeFit để nhập số đo</button>
        <small>Mở biểu tượng SafeFit trên thanh công cụ Chrome.</small>
      </div>
      <div class="sf-insufficient" hidden>Hãy điền thêm thông tin để SafeFit đưa ra kết quả chính xác hơn nhé!</div>
      <div class="sf-history" hidden></div>
      <div class="sf-result" hidden>
        <div class="sf-product"></div>
        <div class="sf-recommend"><div><small>KẾT QUẢ SIZE ĐANG CHỌN</small><div class="sf-best-line"><strong class="sf-best-size"></strong><span class="sf-score"></span></div><div class="sf-suggestion"></div></div><span class="sf-star">✦</span></div>
        <div class="sf-label">Thử size khác</div><div class="sf-sizes" role="group" aria-label="Chọn size để xem thử"></div>
        <button class="sf-tryon-open" type="button">♧ &nbsp; Ướm thử ẩn danh</button>
        <div class="sf-map-heading"><strong>Bản đồ độ vừa</strong><span>THEO SỐ ĐO</span></div>
        <div class="sf-map" aria-live="polite"></div>
        <div class="sf-legend"><span><i class="sf-dot fit"></i>Vừa vặn</span><span><i class="sf-dot close"></i>Hơi ôm</span><span><i class="sf-dot roomy"></i>Rộng</span><span><i class="sf-dot poor"></i>Chật</span></div>
        <div class="sf-note">≈ là số đo ước tính.</div>
      </div>
    </div>
    <div class="sf-foot"><span>●</span> Bảo mật cục bộ · Không gửi dữ liệu</div>`;
  // Mặc định là thẻ pill nhỏ ở góc dưới phải (không đè lên popup của tiện ích); bấm để mở rộng.
  widget.classList.add("collapsed");
  document.documentElement.append(widget);

  const modal = document.createElement("div");
  modal.id = "safefit-tryon";
  modal.dataset.bottom = "pants";
  modal.dataset.bag = "false";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="sf-modal-backdrop" data-close-modal></div>
    <section class="sf-modal-card" role="dialog" aria-modal="true" aria-labelledby="sf-modal-title">
      <header class="sf-modal-head"><div><span class="sf-modal-kicker">SAFEFIT · PHÒNG THỬ ẢO</span><h2 id="sf-modal-title">Ướm thử ẩn danh</h2></div><button class="sf-modal-close" type="button" aria-label="Đóng">×</button></header>
      <div class="sf-tryon-layout">
        <div class="sf-mannequin-stage"><div class="sf-model-badge"><i></i><span class="sf-model-status">Đang xem size M</span></div><div class="sf-gender-switch" role="group" aria-label="Chọn giới tính mannequin"><span>Giới tính</span><button type="button" data-gender="female">Nữ</button><button type="button" data-gender="male">Nam</button></div><div class="sf-stage-profile-name"></div><canvas class="sf-three-canvas" aria-label="Mô hình mannequin 3D SafeFit" hidden></canvas><div class="sf-3d-notice" role="status" hidden></div>
          <div class="sf-css-mannequin" role="img" aria-label="Mannequin 3D minh họa SafeFit">
            <i class="sf-part sf-head"></i><i class="sf-part sf-neck"></i>
            <i class="sf-part sf-arm left"></i><i class="sf-part sf-arm right"></i>
            <i class="sf-part sf-body-chest"></i><i class="sf-part sf-body-waist"></i><i class="sf-part sf-body-hips"></i>
            <i class="sf-part sf-cloth-chest"></i><i class="sf-part sf-cloth-waist"></i>
            <i class="sf-part sf-pants"></i><i class="sf-part sf-skirt" hidden></i>
            <i class="sf-part sf-leg left"></i><i class="sf-part sf-leg right"></i>
            <i class="sf-part sf-bag" hidden></i>
          </div>
          <div class="sf-stage-caption">Kéo để xoay 360°</div>
        </div>
        <div class="sf-tryon-controls">
          <div class="sf-control-block sf-garment-block"><label>Trang phục <small class="sf-garment-source"></small></label><div class="sf-garment-options" role="group" aria-label="Chọn nhanh sản phẩm"></div><div class="sf-color-options" role="group" aria-label="Chọn màu" hidden></div></div>
          <div class="sf-control-block"><label for="sf-rotation">Xoay mô hình <strong class="sf-rotation-value">0°</strong></label><input id="sf-rotation" class="sf-rotation" type="range" min="0" max="360" step="1" value="0"></div>
          <div class="sf-control-block"><label for="sf-size-range">Size <strong class="sf-range-value"></strong></label><input id="sf-size-range" class="sf-size-range" type="range" min="0" max="3" step="1"><div class="sf-range-labels"></div><table class="sf-chart" aria-label="Bảng size (cm) – bấm để chọn size"></table></div>
          <div class="sf-live-fit"><i></i><span class="sf-live-fit-text"></span></div>
          <div class="sf-score-incomplete" hidden><span>Cần ít nhất 2 số đo để chấm điểm.</span><button type="button" class="sf-add-measurements">Bổ sung số đo</button></div>
          <section class="sf-differences"><strong>Đối chiếu số đo</strong><div class="sf-difference-list"></div><details class="sf-body-details"><summary>Số đo dùng cho mô hình</summary><div class="sf-body-measures"></div></details></section>
          <div class="sf-outfit-block"><label>Phối thử cùng</label><div class="sf-outfit-options"><button type="button" class="sf-outfit-option" data-outfit="pants"><span class="sf-outfit-swatch pants-swatch"></span>Quần đen</button><button type="button" class="sf-outfit-option" data-outfit="skirt"><span class="sf-outfit-swatch skirt-swatch"></span>Chân váy</button><button type="button" class="sf-outfit-option" data-outfit="bag"><span class="sf-outfit-swatch bag-swatch">＋</span>Túi nhỏ</button></div><small class="sf-outfit-note" hidden></small></div>
          <div class="sf-tryon-privacy">Dựng ngay trên thiết bị · không dùng ảnh hay camera</div>
        </div>
      </div>
    </section>`;
  document.documentElement.append(modal);

  const $ = (selector) => widget.querySelector(selector);
  let product = null;
  let profile = null;
  let selectedSize = null;
  let selectedProductId = null;
  let products = [];
  const chosenColor = {};   // id sản phẩm → chỉ số màu đang chọn (từ thẻ sản phẩm hoặc phòng thử)
  // ---- Mannequin 3D (Three.js cục bộ trong extension/libs, không gọi CDN) ----
  // Trạng thái: idle → loading → ready | fallback. Mọi lỗi đều chuyển sang mô hình 2D kèm thông báo rõ ràng.
  let mannequinView = null;
  let mannequinState = "idle";
  let viewGender = null;
  let genderSyncKey = "";

  function currentGender() {
    return viewGender || (profile?.gender === "male" ? "male" : "female");
  }

  function setStageNotice(text, kind = "info") {
    const notice = modal.querySelector(".sf-3d-notice");
    notice.textContent = text || "";
    notice.dataset.kind = kind;
    notice.hidden = !text;
  }

  function useCssFallback(reason) {
    mannequinState = "fallback";
    try { mannequinView?.dispose(); } catch { /* đã hỏng sẵn, bỏ qua */ }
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
      if (!api.detectWebGL()) throw new Error("Trình duyệt không cấp được ngữ cảnh WebGL (có thể đã tắt tăng tốc phần cứng).");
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

  const isBottomProduct = (item) => !!item && typeOf(item).kind === "bottom";
  const isDressProduct = (item) => !!item && typeOf(item).kind === "dress";
  const sizesOf = (item) => {
    const keys = Object.keys(item?.sizes || {});
    return [...SIZE_ORDER.filter((size) => keys.includes(size)), ...keys.filter((size) => !SIZE_ORDER.includes(size))];
  };
  const colorIndexOf = (item) => Math.min(Math.max(0, chosenColor[item?.id] ?? item?.colorIndex ?? 0), Math.max(0, (item?.colors?.length || 1) - 1));
  const colorOf = (item) => item?.colors?.[colorIndexOf(item)] || null;
  const hexNumber = (hex, fallback) => /^#?[0-9a-f]{6}$/i.test(String(hex || "")) ? parseInt(String(hex).replace("#", ""), 16) : fallback;

  // Số đo cơ thể dùng để dựng hình: số đo thật → ước tính từ dữ liệu có sẵn → dáng chuẩn theo giới tính.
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

  // Tham số dựng hình: số đo cơ thể + số đo size đang chọn (chu vi, cm) + kiểu dáng & màu thật của sản phẩm.
  function buildModelParams() {
    const gender = currentGender();
    const size = product.sizes[selectedSize] || {};
    const type = typeOf(product), style = product.category || guessCategory(product);
    const num = (value) => Number(value) || 0;
    const color = hexNumber(colorOf(product)?.hex, 0x7f9a86);
    const garment = {
      kind: type.kind, style,
      shoulder: num(size.shoulder), chest: num(size.chest), waist: num(size.waist), hip: num(size.hip), length: num(size.length),
      highHip: num(chartValue(size, "highHip")), bicep: num(chartValue(size, "bicep")), armLength: num(chartValue(size, "armLength")), thigh: num(chartValue(size, "thigh")),
      sleeve: style === "shirt" ? "long" : "short"
    };
    // Áo/đầm chỉ công bố "Rộng thân": thân áo đứng phom (eo, mông = ngực); đầm chữ A loe dần từ ngực tới hông.
    if (type.kind !== "bottom" && garment.chest) {
      if (!garment.waist) garment.waist = type.kind === "dress" ? Math.round(garment.chest * 1.04) : garment.chest;
      if (!garment.hip) garment.hip = garment.chest;
    }
    return {
      gender,
      ...modelBody(gender),
      garment,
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

  // Mọi sản phẩm có bảng size trên trang. Thẻ [data-product] cung cấp tên/loại/màu; số đo đọc trực tiếp từ
  // bảng size hiển thị trong thẻ (nguồn duy nhất), JSON "sizes" cũ vẫn được hỗ trợ. Không có gì → bộ 5 sản phẩm mẫu.
  function findProducts() {
    const found = [];
    const push = (item) => { if (!found.some((other) => other.id === item.id)) found.push({ ...item, category: item.category || guessCategory(item) }); };
    for (const card of document.querySelectorAll("[data-product]")) {
      let meta;
      try { meta = JSON.parse(card.dataset.product); } catch { continue; }
      if (!meta?.name) continue;
      const table = card.querySelector("table");
      const parsed = table ? parseSizeTable(table) : null;
      const sizes = parsed?.sizes || meta.sizes;
      if (!sizes || !Object.keys(sizes).length) continue;
      const img = card.querySelector("img");
      push({ ...meta, id: meta.id || `item-${found.length}`, sizes, chart: parsed?.chart || null, image: img?.currentSrc || img?.src || null, colorIndex: Number(card.dataset.color) || 0 });
    }
    // Trang không gắn data-product: thử mọi bảng có cột Size và ít nhất một cột số đo nhận diện được.
    if (!found.length) {
      document.querySelectorAll("table").forEach((table, i) => {
        if (table.closest("#safefit-widget, #safefit-tryon")) return;
        const parsed = parseSizeTable(table);
        if (!parsed || Object.keys(parsed.sizes).length < 2) return;
        const heading = table.closest("section, article, main, body")?.querySelector("h1, h2, h3")?.textContent?.trim() || document.title || `Sản phẩm ${i + 1}`;
        push({ id: `table-${i}`, name: heading.slice(0, 60), ...parsed });
      });
    }
    return found.length ? found : CATALOG;
  }
  function findProduct() {
    products = findProducts();
    return products.find((item) => item.id === selectedProductId) || products[0] || null;
  }
  const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  // Bộ chọn nhanh sản phẩm (ảnh thu nhỏ + tên + dải size), chọn màu, và bảng size đúng như cửa hàng công bố.
  function renderGarmentPicker() {
    modal.querySelector(".sf-garment-source").textContent = product.sample ? "· bảng size mẫu" : "";
    modal.querySelector(".sf-garment-options").innerHTML = products.map((item) => {
      const active = item.id === product.id;
      const sizes = sizesOf(item);
      const swatch = colorOf(item)?.hex || "#7fa889";
      const thumb = item.image ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy">` : "";
      return `<button type="button" class="sf-garment${active ? " active" : ""}" data-product-id="${escapeHtml(item.id)}" aria-pressed="${active}" title="${escapeHtml(item.name)}"><span class="sf-garment-thumb" style="background:${escapeHtml(swatch)}">${thumb}</span><span class="sf-garment-text"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(sizes.length > 1 ? `${sizes[0]}–${sizes[sizes.length - 1]}` : sizes[0] || "")}</small></span></button>`;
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
      // Hiển thị đúng số liệu và tên cột như bảng size gốc (vd. "Rộng thân (đo phẳng)" giữ nguyên số đo phẳng).
      const rows = Object.fromEntries(product.chart.rows.map((row) => [normalizeSizeLabel(row[0]), row.slice(1)]));
      head = product.chart.columns.map((label) => `<th>${escapeHtml(label)}</th>`).join("");
      body = (size) => (rows[size] || []).map((value) => `<td>${escapeHtml(value || "—")}</td>`).join("");
    } else {
      const cols = CHART_COLUMNS.filter(([key]) => sizes.some((size) => chartValue(product.sizes[size], key)));
      head = cols.map(([, label]) => `<th>${label}</th>`).join("");
      body = (size) => cols.map(([key]) => `<td>${chartValue(product.sizes[size], key) || "—"}</td>`).join("");
    }
    modal.querySelector(".sf-chart").innerHTML = `<thead><tr><th>Size</th>${head}</tr></thead><tbody>${sizes.map((size) => `<tr data-chart-size="${escapeHtml(size)}" class="${size === selectedSize ? "active" : ""}" tabindex="0" aria-selected="${size === selectedSize}"><th>${escapeHtml(size)}</th>${body(size)}</tr>`).join("")}</tbody>`;
  }

  function estimateChest(height, weight) {
    return height && weight ? Math.round(0.48 * height + 0.12 * weight + 1) : null;
  }
  function estimateShoulder(height, gender = "female") { return height ? Math.round(Number(height) * (gender === "male" ? 0.25 : 0.23)) : null; }
  // Chiều dài "chuẩn" của loại đồ theo chiều cao (áo crop, polo, đầm qua gối, quần dài chấm gót, váy midi…).
  function targetLength(height, item) { return height ? Math.round(height * typeOf(item).lengthRatio) : null; }
  // Độ cử động theo loại đồ (rơi về chuẩn chung khi loại đồ không quy định riêng). null = không chấm số đo này.
  function comfortFor(key, item = product) {
    const ease = typeOf(item).ease;
    if (key in ease) return ease[key] && [...ease[key], COMFORT[key]?.[2] ?? 12].slice(0, 3);
    return COMFORT[key] || COMFORT.length;
  }
  const easeMid = (key, item = product) => { const c = comfortFor(key, item); return c ? (c[0] + c[1]) / 2 : 0; };

  // Số đo thật + ước tính cho phần còn thiếu, kèm danh sách khóa là ước tính (để gắn nhãn "(Ước tính)").
  // seed cho phép truyền 3 vòng giả định (dùng khi dựng mannequin cho hồ sơ gần như trống).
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

  // Giá trị cơ thể dùng để đối chiếu với bảng size + cờ ước tính cho từng vùng.
  function getTargets() {
    const m = profile?.measurements || {};
    const hasThreeMeasures = !!(m.chest && m.waist && m.hip);
    const usualGarment = hasThreeMeasures ? {} : (product.sizes[profile?.usualSize] || {});
    const { values, estimated } = estimateBody(profile?.gender);
    const flagged = (key, value) => ({ value, estimated: !m[key] && estimated.has(key) });
    // Chiều dài: quần dài đo từ cạp → so với dài chân thật (+ đoạn eo–hông) nếu có; còn lại theo chiều cao.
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

  // Ngực và eo cần thêm độ cử động; vai và chiều dài đối chiếu trực tiếp.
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
      // Loại đồ cho phép nhỏ hơn số đo (cạp chun, dây vai đầm, áo crop…): chỉ chật/ngắn khi vượt quá mức cho phép.
      if (delta < lower - 4) return "poor";
      if (delta < lower) return "close";
    } else {
      if (delta < 0) return "poor";
      if (delta < lower) return "close";
    }
    if (delta > upper) return "roomy";
    return "fit";
  }
  // Các số đo được đối chiếu: có trong bảng size và được chấm cho loại đồ này.
  const relevantKeys = (garment) => Object.keys(LABELS).filter((key) => chartValue(garment, key) && comfortFor(key) !== null);
  const labelFor = (key) => key === "length" ? typeOf(product).lengthLabel : LABELS[key];

  function evaluate(size) {
    const garment = product.sizes[size] || {};
    const targets = getTargets();
    const parts = relevantKeys(garment).map((key) => ({ key, value: compare(key, chartValue(garment, key), targets[key]?.value), estimated: !!targets[key]?.estimated }));
    const ringPriority = profile?.measurements?.chest && profile?.measurements?.waist && profile?.measurements?.hip;
    // Đủ 3 vòng: chấm theo 3 vòng + các số đo mở rộng người dùng tự đo; ngược lại dùng cả giá trị ước tính.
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
      $(".sf-insufficient").innerHTML = `<strong>Chưa đủ thông tin để chấm điểm</strong><p>Hãy điền thêm thông tin để SafeFit đưa ra kết quả chính xác hơn nhé!</p><button class="sf-primary sf-open-popup" type="button">Bổ sung số đo</button>`;
      return;
    }
    const hasScore = enoughData && Number.isFinite(best.score);
    $(".sf-insufficient").hidden = true;
    if (!product.sizes[selectedSize]) selectedSize = best.size || sizesOf(product)[0];
    $(".sf-empty").hidden = true;
    $(".sf-result").hidden = false;
    const colorName = product.colors?.length > 1 ? ` · ${colorOf(product)?.name}` : "";
    $(".sf-product").textContent = product.sample ? `${product.name}${colorName} · bảng size mẫu` : `${product.name}${colorName}`;
    const selectedResult = evaluate(selectedSize);
    setPillInfo(hasScore ? `Size ${selectedSize} · ${selectedResult.score}%` : `Size ${selectedSize} · cần thêm số đo`, hasScore ? "ok" : "muted");
    $(".sf-best-size").textContent = `Size ${selectedSize}`;
    $(".sf-recommend").classList.toggle("incomplete", !hasScore);
    modal.dataset.gender = currentGender();
    modal.classList.toggle("sf-gender-male", modal.dataset.gender === "male");
    modal.classList.toggle("sf-gender-female", modal.dataset.gender === "female");
    modal.querySelector(".sf-stage-profile-name").textContent = `Hồ sơ: ${profile.name || "Đang chọn"}`;
    modal.style.setProperty("--sf-gender-shoulder", modal.dataset.gender === "male" ? "1.12" : "0.96");
    modal.style.setProperty("--sf-gender-waist", modal.dataset.gender === "male" ? "1.12" : "0.9");
    modal.style.setProperty("--sf-gender-hip", modal.dataset.gender === "male" ? "0.91" : "1.08");
    modal.querySelectorAll("[data-gender]").forEach((button) => {
      const active = button.dataset.gender === modal.dataset.gender;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    $(".sf-score").textContent = hasScore ? `\u0110\u1ed9 v\u1eeba v\u1eb7n ${selectedResult.score}%` : "Ch\u01b0a \u0111\u1ee7 s\u1ed1 \u0111o \u0111\u1ec3 ch\u1ea5m \u0111i\u1ec3m";
    $(".sf-suggestion").textContent = hasScore ? `G\u1ee3i \u00fd t\u1ed1t nh\u1ea5t: size ${best.size} \u00b7 ${best.score}%` : "H\u00e3y b\u1ed5 sung th\u00eam th\u00f4ng s\u1ed1 b\u00ean d\u01b0\u1edbi";
    $(".sf-sizes").innerHTML = sizesOf(product).map((size) => `<button type="button" class="sf-size ${size === selectedSize ? "active" : ""}" data-size="${size}" aria-pressed="${size === selectedSize}">${size}</button>`).join("");
    $(".sf-map").innerHTML = evaluate(selectedSize).parts.map(({ key, value, estimated }) => `<div class="sf-map-row"><span class="sf-map-name"${estimated ? ' title="Ước tính"' : ""}>${estimated ? "≈ " : ""}${labelFor(key)}</span><span class="sf-meter"><i class="${value?.status || "na"}" style="width:${value ? Math.max(12, value.score) : 0}%"></i></span><span class="sf-status ${value?.status || "na"}">${value ? statusLabel(key, value.status, value.delta) : key === "length" && !profile.height ? "Chưa có chiều cao" : "Chưa có số đo"}</span></div>`).join("");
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
    // Nhãn dưới thanh trượt theo đúng các size sản phẩm có (vd. XS–L hoặc XS–XXL).
    modal.querySelector(".sf-range-labels").innerHTML = sizes.map((size) => `<span class="${size === selectedSize ? "active" : ""}">${escapeHtml(size)}</span>`).join("");
    renderGarmentPicker();
    const result = evaluate(selectedSize);
    const enoughToScore = Number.isFinite(result.score);
    renderTryonDifferences(enoughToScore);
    // Trạng thái tổng chỉ lấy từ các số đo đã dùng để tính % (khớp với con số hiển thị).
    const worst = enoughToScore ? result.measurable.reduce((status, part) => {
      if (!part.value) return status;
      const rank = { fit: 0, close: 1, roomy: 2, poor: 3 };
      return rank[part.value.status] > rank[status] ? part.value.status : status;
    }, "fit") : null;
    const fitBanner = modal.querySelector(".sf-live-fit");
    fitBanner.classList.toggle("incomplete", !enoughToScore);
    modal.querySelector(".sf-live-fit-text").textContent = enoughToScore
      ? `Độ vừa vặn ${result.score}% · ${STATUS[worst]}`
      : "Chưa đủ số đo để chấm điểm";
    modal.querySelector(".sf-model-status").textContent = `Đang xem size ${selectedSize}`;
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
    const shoulderFrame = male ? 1.14 : .96, waistFrame = male ? 1.12 : .9, hipFrame = male ? .91 : 1.08;
    modal.style.setProperty("--sf-body-chest-width", (clamp((Number(m.chest) || 86) / 86, .82, 1.2) * shoulderFrame).toFixed(3));
    modal.style.setProperty("--sf-body-waist-width", (clamp((Number(m.waist) || 70) / 70, .82, 1.2) * waistFrame).toFixed(3));
    modal.style.setProperty("--sf-body-hip-width", (clamp((Number(m.hip) || 94) / 94, .82, 1.2) * hipFrame).toFixed(3));
    modal.style.setProperty("--sf-chest-width", clamp(chestRatio * shoulderFrame, .88, 1.22).toFixed(3));
    modal.style.setProperty("--sf-hip-width", clamp(hipRatio * hipFrame, .88, 1.22).toFixed(3));
    modal.style.setProperty("--sf-waist-width", clamp(waistRatio * waistFrame, .86, 1.22).toFixed(3));
    modal.style.setProperty("--sf-body-height", profile.height ? clamp(Number(profile.height) / 165, .9, 1.1).toFixed(3) : "1");
    modal.style.setProperty("--sf-garment-width", clamp(1 + (sliderIndex - (sizes.length - 1) / 2) * .035, .92, 1.08).toFixed(3));
    modal.style.setProperty("--sf-garment-length", clamp(1 + (sliderIndex - (sizes.length - 1) / 2) * .02, .94, 1.06).toFixed(3));
    // "Quần đen" và "Chân váy" loại trừ nhau; khi sản phẩm là quần/chân váy/đầm thì phần dưới chính là sản phẩm.
    // "Túi nhỏ" luôn bật/tắt độc lập.
    const bottomProduct = isBottomProduct(product), dressProduct = isDressProduct(product);
    const lockedBottom = bottomProduct || dressProduct;
    const bottom = lockedBottom ? "product" : modal.dataset.bottom === "skirt" ? "skirt" : "pants";
    const hasBag = modal.dataset.bag === "true";
    const note = modal.querySelector(".sf-outfit-note");
    note.hidden = !lockedBottom;
    note.textContent = dressProduct ? "Đầm liền – không phối thêm quần/chân váy."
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
    applyThreeFit();
  }
  function renderTryonDifferences(enoughToScore) {
    const size = product?.sizes?.[selectedSize] || {};
    const targets = getTargets();
    // Chỉ đối chiếu các số đo có trong bảng size của sản phẩm (và được chấm với loại đồ này).
    const keys = relevantKeys(size);
    modal.querySelector(".sf-difference-list").innerHTML = keys.map((key) => {
      const label = labelFor(key);
      const body = targets[key]?.value, garment = chartValue(size, key);
      const tag = targets[key]?.estimated ? `<small>(Ước tính)</small>` : "";
      if (key === "length" && !body) return `<div><span>${label}</span><em>Chưa có chiều cao</em></div>`;
      if (!body || !garment) return `<div><span>${label}</span><em>Chưa có số đo</em></div>`;
      const delta = garment - Number(body);
      const sign = delta > 0 ? "+" : "";
      if (!enoughToScore) return `<div><span>${label}</span><strong class="unknown">${sign}${delta.toFixed(1)} cm${tag}</strong></div>`;
      const status = fitStatus(key, delta);
      return `<div><span>${label}</span><strong class="${status}">${sign}${delta.toFixed(1)} cm (${statusLabel(key, status, delta)})${tag}</strong></div>`;
    }).join("");
    // Số đo mở rộng dùng để dựng mannequin (luôn hiện, đánh dấu rõ giá trị ước tính).
    const { values, estimated } = estimateBody(profile?.gender);
    modal.querySelector(".sf-body-measures").innerHTML = EXTENDED.map(([key, label]) => {
      const value = values[key];
      return `<div><span>${label}</span><b>${value ? `${Math.round(value)} cm` : "—"}${value && estimated.has(key) ? "<i>(Ước tính)</i>" : ""}</b></div>`;
    }).join("");
  }
  function normalizeProfile(source) {
    const raw = source || {};
    const saved = raw.measurements && typeof raw.measurements === "object" ? raw.measurements : {};
    const pick = (...values) => values.find((value) => value !== undefined && value !== null && value !== "") ?? null;
    const numberOrNull = (value) => value === null ? null : (Number.isFinite(Number(value)) ? Number(value) : null);
    const genderValue = String(raw.gender || raw.sex || "female").toLowerCase();
    return {
      ...raw,
      id: raw.id || crypto.randomUUID(),
      name: raw.name || "Hồ sơ",
      gender: ["male", "man", "nam", "m"].includes(genderValue) ? "male" : "female",
      height: numberOrNull(pick(raw.height, raw.heightCm, saved.height, saved.heightCm)),
      weight: numberOrNull(pick(raw.weight, raw.weightKg, saved.weight, saved.weightKg)),
      measurements: {
        ...saved,
        shoulder: numberOrNull(pick(saved.shoulder, raw.shoulder)),
        chest: numberOrNull(pick(saved.chest, saved.bust, raw.chest, raw.bust)),
        waist: numberOrNull(pick(saved.waist, raw.waist)),
        hip: numberOrNull(pick(saved.hip, saved.hips, raw.hip, raw.hips)),
        highHip: numberOrNull(pick(saved.highHip, raw.highHip)),
        bicep: numberOrNull(pick(saved.bicep, raw.bicep)),
        armLength: numberOrNull(pick(saved.armLength, saved.sleeve, raw.armLength)),
        thigh: numberOrNull(pick(saved.thigh, raw.thigh)),
        legLength: numberOrNull(pick(saved.legLength, saved.inseam, raw.legLength))
      }
    };
  }
  let profiles = [];
  function renderHistory() {
    const host = $(".sf-history");
    host.hidden = profiles.length === 0;
    host.innerHTML = profiles.length ? `<label>Hồ sơ của bạn<select class="sf-profile-select">${profiles.map((p) => `<option value="${p.id}" ${p.id === profile?.id ? "selected" : ""}>${String(p.name || "Hồ sơ").replace(/[&<>"']/g, "")}</option>`).join("")}</select></label><div class="sf-profile-actions"><button type="button" class="sf-manage-profiles">Quản lý / sửa</button><button type="button" class="sf-delete-profile">Xóa hồ sơ này</button></div>` : "";
  }
  function readProfile() {
    chrome.storage.local.get([PROFILE_KEY, ACTIVE_KEY, LEGACY_KEY], (result) => {
      if (chrome.runtime.lastError) { profile = null; profiles = []; }
      else {
        const rawProfiles = Array.isArray(result[PROFILE_KEY]) ? result[PROFILE_KEY] : result[LEGACY_KEY] ? [result[LEGACY_KEY]] : [];
        profiles = rawProfiles.map(normalizeProfile);
        profile = profiles.find((p) => p.id === result[ACTIVE_KEY]) || profiles[0] || null;
        const syncKey = profile ? `${profile.id}:${profile.gender}` : "";
        if (syncKey !== genderSyncKey) { genderSyncKey = syncKey; viewGender = null; }
      }
      render();
    });
  }

  widget.addEventListener("click", (event) => {
    const sizeButton = event.target.closest("[data-size]");
    if (sizeButton) { selectedSize = sizeButton.dataset.size; render(); return; }
    if (event.target.closest(".sf-toggle") || (widget.classList.contains("collapsed") && event.target.closest(".sf-head"))) {
      setCollapsed(!widget.classList.contains("collapsed"));
    }
    if (event.target.closest(".sf-tryon-open")) {
      modal.hidden = false;
      updateTryon();
      if (mannequinState === "ready") { mannequinView.resize(); applyThreeFit(); }
      else initThreeView();
      modal.querySelector(".sf-modal-close").focus();
      document.documentElement.classList.add("sf-modal-open");
    }
  });
  widget.addEventListener("change", (event) => {
    if (!event.target.matches(".sf-profile-select")) return;
    chrome.storage.local.set({ [ACTIVE_KEY]: event.target.value });
  });
  widget.addEventListener("click", (event) => {
    if (event.target.closest(".sf-delete-profile")) {
      const remaining = profiles.filter((p) => p.id !== profile?.id);
      const next = remaining[0]?.id || null;
      chrome.storage.local.set({ [PROFILE_KEY]: remaining, [ACTIVE_KEY]: next });
      return;
    }
    if (event.target.closest(".sf-manage-profiles")) {
      $(".sf-note").textContent = "Mở SafeFit trên thanh công cụ để sửa hoặc xóa từng hồ sơ.";
    }
    if (event.target.closest(".sf-open-popup")) {
      event.target.closest(".sf-open-popup").textContent = "Mở biểu tượng SafeFit trên thanh công cụ Chrome để bổ sung số đo";
    }
  });
  function closeTryon() {
    modal.hidden = true;
    document.documentElement.classList.remove("sf-modal-open");
  }
  modal.addEventListener("click", (event) => {
    if (event.target.closest(".sf-modal-close") || event.target.closest("[data-close-modal]")) { closeTryon(); return; }
    const viewButton = event.target.closest("[data-view]");
    if (viewButton) {
      modal.querySelectorAll("[data-view]").forEach((button) => button.classList.toggle("active", button === viewButton));
      modal.querySelectorAll(".sf-model").forEach((model) => { model.hidden = !model.classList.contains(`sf-view-${viewButton.dataset.view}`); });
      return;
    }
    const garmentButton = event.target.closest("[data-product-id]");
    if (garmentButton) {
      selectedProductId = garmentButton.dataset.productId;
      selectedSize = null;
      render();
      return;
    }
    const colorButton = event.target.closest("[data-color-index]");
    if (colorButton && product) {
      chosenColor[product.id] = Number(colorButton.dataset.colorIndex) || 0;
      render();
      return;
    }
    const chartRow = event.target.closest("[data-chart-size]");
    if (chartRow) { selectedSize = chartRow.dataset.chartSize; render(); return; }
    const outfitButton = event.target.closest("[data-outfit]");
    if (outfitButton) {
      if (outfitButton.disabled) return;
      if (outfitButton.dataset.outfit === "bag") modal.dataset.bag = modal.dataset.bag === "true" ? "false" : "true";
      else modal.dataset.bottom = outfitButton.dataset.outfit;
      updateTryon();
    }
    const genderButton = event.target.closest("[data-gender]");
    if (genderButton) {
      // Chỉ đổi phom mannequin để xem nhanh; không ghi đè hồ sơ và không làm đổi kết quả chấm size.
      const gender = genderButton.dataset.gender === "male" ? "male" : "female";
      viewGender = gender === (profile?.gender === "male" ? "male" : "female") ? null : gender;
      render();
    }
    if (event.target.closest(".sf-add-measurements")) $(".sf-note").textContent = "Mở SafeFit trên thanh công cụ để bổ sung số đo vào hồ sơ.";
    if (event.target.closest(".sf-open-popup")) $(".sf-note").textContent = "Mở biểu tượng SafeFit trên thanh công cụ để bổ sung số đo.";
  });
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
    modal.querySelector(".sf-css-mannequin").style.setProperty("--sf-rotation", `${degrees}deg`);
    modal.dataset.rotation = String(degrees);
    mannequinView?.setRotation(degrees);
  }
  rotation.addEventListener("input", (event) => setRotation(event.target.value));
  const stage = modal.querySelector(".sf-mannequin-stage");
  let dragX = null;
  stage.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button, a, input, select")) return;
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
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) closeTryon(); });
  modal.addEventListener("keydown", (event) => {
    const row = event.target.closest?.("[data-chart-size]");
    if (row && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); selectedSize = row.dataset.chartSize; render(); modal.querySelector(`[data-chart-size="${selectedSize}"]`)?.focus(); }
  });
  // Bấm vào một thẻ sản phẩm trên trang → SafeFit chuyển sang tư vấn sản phẩm đó; đổi màu trên thẻ → đồng bộ màu ướm thử.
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
  // Thẻ sản phẩm phát "safefit:color" sau khi đổi màu (thuộc tính data-color của thẻ là nguồn tin cậy).
  document.addEventListener("safefit:color", (event) => {
    const card = event.target.closest?.("[data-product]");
    if (!card) return;
    try { const id = JSON.parse(card.dataset.product)?.id; if (id) { chosenColor[id] = Number(card.dataset.color) || 0; render(); } } catch { /* bỏ qua */ }
  });
  // Lưu / đổi / xóa hồ sơ ở popup → widget và phòng thử cập nhật ngay, không cần tải lại trang.
  let flashTimer = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(changes[PROFILE_KEY] || changes[ACTIVE_KEY] || changes[LEGACY_KEY])) return;
    readProfile();
    widget.classList.add("sf-updated");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => widget.classList.remove("sf-updated"), 1200);
  });
  readProfile();
})();
