(() => {
  "use strict";
  if (document.getElementById("safefit-widget")) return;

  const Store = window.SafeFitStore;
  const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL"];
  const LABELS = { shoulder: "Vai", chest: "Ngực", waist: "Eo", highHip: "Hông", hip: "Mông", bicep: "Bắp tay", armLength: "Dài tay", thigh: "Đùi", length: "Chiều dài" };
  const EXTENDED = [["highHip", "Hông"], ["shoulder", "Vai"], ["bicep", "Bắp tay"], ["armLength", "Dài tay"], ["thigh", "Đùi"], ["legLength", "Dài chân"]];
  const CHART_ALIASES = { armLength: ["armLength", "sleeve", "sleeveLength"], highHip: ["highHip", "upperHip"], thigh: ["thigh"], bicep: ["bicep", "upperArm"] };
  const COMFORT = { chest: [6, 18, 16], waist: [4, 12, 16], hip: [4, 12, 16], highHip: [4, 12, 16], shoulder: [0, 5, 8], length: [-4, 4, 10], bicep: [2, 8, 8], thigh: [2, 10, 10], armLength: [0, 3, 8] };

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
    shirt: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.36, ease: { chest: [10, 28, 16], waist: [8, 22, 16], shoulder: [2, 10, 8], length: [-5, 5, 10], armLength: [-3, 4, 8] } },
    polo: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.42, ease: { chest: [6, 20, 16], shoulder: [0, 9, 8], length: [-5, 5, 10], armLength: null } },
    tee: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.39, ease: { length: [-5, 5, 10] } },
    jacket: { kind: "top", lengthLabel: "Dài áo", lengthRatio: 0.37, ease: { chest: [14, 34, 18], waist: [12, 30, 18], shoulder: [3, 12, 10], length: [-6, 6, 10], armLength: [-3, 5, 8] } },
    dress: { kind: "dress", lengthLabel: "Dài đầm", lengthRatio: 0.67, ease: { chest: [0, 10, 12], shoulder: [-6, 2, 8], hip: [10, 45, 20], length: [-8, 8, 12] } },
    pants: { kind: "bottom", lengthLabel: "Dài quần", lengthRatio: 0.615, ease: { waist: [0, 6, 10], hip: [4, 14, 14], thigh: [3, 14, 12], length: [-4, 6, 10] } },
    skirt: { kind: "bottom", lengthLabel: "Dài váy", lengthRatio: 0.53, ease: { waist: [-3, 5, 10], hip: [4, 16, 16], length: [-8, 8, 12] } }
  };

  function stripAccents(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d");
  }
  const HEADER_RULES = [
    [/lot|lining/i, "liningLength"],
    [/day\s*quan|front\s*rise|\brise\b/i, "rise"],
    [/giang\s*quan|dung|inseam|dai\s*trong/i, "inseam"],
    [/rong\s*gau|gau\s*quan|leg\s*opening|hem\s*width/i, "hemWidth"],
    [/dai\s*tay|tay\s*ao|sleeve/i, "sleeve"],
    [/dai|length|chieu\s*cao\s*san\s*pham/i, "length"],
    [/vai|shoulder/i, "shoulder"],
    [/bap\s*tay|bicep/i, "bicep"],
    [/dui|thigh/i, "thigh"],
    [/rong\s*than|nguc|chest|bust/i, "chest"],
    [/eo|waist/i, "waist"],
    [/hong|mong|hip/i, "hip"]
  ];
  const FLAT_HEADER = /do\s*phang|flat|rong\s*than|½|1\/2|nua/i;
  const VALID_SIZE_TOKEN = /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|XXXL|2XS|F|FREE|ONESIZE|\d{1,2}(INCH|IN)?|\d{2,3}[A-Z]?)$/i;
  const CIRCUMFERENCE_KEYS = ["chest", "waist", "hip", "thigh", "highHip", "bicep"];
  const FLAT_LIMIT = { chest: 60, waist: 45, hip: 60, thigh: 40, highHip: 55, bicep: 18 };
  const MAX_FLAT = { chest: 74, waist: 58, hip: 74, highHip: 70, thigh: 46, bicep: 24 };

  function detectFabricStretch(nameText, descText = "") {
    const title = String(nameText || "").toLowerCase();
    const body = String(descText || "").toLowerCase();
    const check = (s) => {
      if (/jersey|spandex|elastane|modal|ex-?warm|heattech|dry-?ex|airism|chạy\s*bộ|thể\s*thao|running|active|co\s*giãn\s*(nhiều|tốt|4\s*chiều)|len\b|knit|rib|thun\s*gân|bozip/i.test(s)) return "high";
      if (/denim|jean|linen|đũi|lụa|satin|oxford|kaki|tuyết\s*mưa|thô|không\s*co\s*giãn/i.test(s)) return "none";
      return null;
    };
    const fromTitle = check(title);
    if (fromTitle) return fromTitle;
    if (/áo\s*thun|t-?shirt|\btee\b|polo|cotton/i.test(title)) return "medium";
    return check(body) || "medium";
  }

  function parseRange(text) {
    const clean = String(text ?? "").replace(/,/g, ".");
    const span = clean.match(/(\d+(?:\.\d+)?)\s*[-–~]\s*(\d+(?:\.\d+)?)/);
    if (span) {
      const a = Number(span[1]), b = Number(span[2]);
      const lo = Math.min(a, b), hi = Math.max(a, b);
      return { min: lo, max: hi, mid: (lo + hi) / 2, isRange: true };
    }
    const one = clean.match(/\d+(?:\.\d+)?/);
    if (!one) return null;
    const v = Number(one[0]);
    return { min: v, max: v, mid: v, isRange: false };
  }
  function parseNumber(text) {
    const r = parseRange(text);
    return r ? r.mid : null;
  }
  function normalizeSizeLabel(text) {
    const t = String(text || "").trim().toUpperCase().replace(/\s+/g, "");
    return ({ "2XL": "XXL", "XXXL": "3XL", "2XS": "XXS" })[t] || t;
  }
  function headerKey(label) {
    const norm = stripAccents(label);
    for (const [pattern, key] of HEADER_RULES) if (pattern.test(norm)) return key;
    return null;
  }
  function isTableVisible(table) {
    if (!table || !table.isConnected) return false;
    const rect = table.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 20) return false;
    let cur = table;
    while (cur && cur !== document.documentElement) {
      const st = getComputedStyle(cur);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity || 1) < 0.05) return false;
      cur = cur.parentElement;
    }
    return true;
  }
  function detectTableContext(table) {
    const scope = table.closest("[role='dialog'], .modal, [class*='modal'], [class*='size'], section, article, main") || table.parentElement || document.body;
    let isInch = false;
    let chartType = null;

    // 1. Kiểm tra radio / nút đơn vị Inch đang được chọn trong khung bảng size
    const checkedRadios = scope.querySelectorAll("input[type='radio']:checked");
    for (const r of checkedRadios) {
      const lbl = r.closest("label")?.textContent || (r.id ? scope.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.textContent : "") || r.parentElement?.textContent || r.value || "";
      if (/\binch(es)?\b/i.test(lbl) && !/\bcm\b/i.test(lbl)) isInch = true;
    }
    // 2. Kiểm tra tab đang mở (ví dụ MUJI/Uniqlo: "Số đo cơ thể" vs "Kích cỡ sản phẩm")
    const activeTabs = scope.querySelectorAll("[aria-selected='true'], [role='tab'].active, [role='tab'].selected, button.active, button.selected, li.active, [class*='active'][class*='tab'], [class*='selected'][class*='tab']");
    for (const t of activeTabs) {
      const txt = (t.textContent || "").trim();
      if (/số\s*đo\s*cơ\s*thể|body\s*(measurement|size)|kích\s*thước\s*cơ\s*thể/i.test(txt)) chartType = "body";
      else if (/kích\s*cỡ\s*sản\s*phẩm|kích\s*thước\s*sản\s*phẩm|garment|product\s*size|finished\s*size/i.test(txt)) chartType = "garment";
      if (/\binch(es)?\b/i.test(txt) && !/\bcm\b/i.test(txt)) isInch = true;
    }
    const capText = `${table.querySelector("caption")?.textContent || ""} ${table.previousElementSibling?.textContent || ""}`;
    if (!chartType && /số\s*đo\s*cơ\s*thể|body\s*(measurement|size)|kích\s*thước\s*cơ\s*thể/i.test(capText)) chartType = "body";
    if (/\binch(es)?\b|\(in\)/i.test(capText) && !/\bcm\b/i.test(capText)) isInch = true;
    return { isInch, chartType };
  }
  function normalizeChart(headers, rows, opts = {}) {
    const isInchGlobal = !!opts.isInch;
    const columns = headers.slice(1).map((label) => {
      const key = headerKey(label);
      const norm = stripAccents(label);
      return {
        label: String(label).trim(),
        key,
        flat: FLAT_HEADER.test(norm),
        inch: isInchGlobal || /\binch(es)?\b|\(in\)|"/i.test(label),
        fromCenterBack: key === "sleeve" && /giua\s*sau|center\s*back|\bcb\b/i.test(norm)
      };
    });
    const sizes = {}, ranges = {}, chartRows = [];
    let circCells = 0, rangeCells = 0;
    for (const row of rows) {
      const size = normalizeSizeLabel(row[0]);
      if (!size || size.length > 8 || !VALID_SIZE_TOKEN.test(size)) continue;
      const out = {}, outRanges = {};
      columns.forEach((column, i) => {
        const rawCell = String(row[i + 1] ?? "").replace(/(?<=\d)[oO](?=\d|\b)/g, "0").replace(/(?<=\b)[oO](?=\d)/g, "0");
        const parsed = parseRange(rawCell);
        if (!column.key || !parsed || !(parsed.mid > 0)) return;
        let { min, max, mid, isRange } = parsed;
        const cellInch = column.inch || /"|\bin\b/i.test(rawCell);
        if (cellInch) {
          min *= 2.54; max *= 2.54; mid *= 2.54;
        }
        if (CIRCUMFERENCE_KEYS.includes(column.key)) {
          circCells++;
          if (isRange) rangeCells++;
          const canDouble = column.flat ? mid < (MAX_FLAT[column.key] || 74) : (!cellInch && mid < FLAT_LIMIT[column.key]);
          if (!isRange && opts.chartType !== "body" && canDouble) {
            min *= 2; max *= 2; mid *= 2;
          }
        }
        const roundedMid = Math.round(mid * 10) / 10;
        const targetKey = column.key === "sleeve" ? (column.fromCenterBack ? "sleeveCB" : "armLength") : column.key;
        out[targetKey] = roundedMid;
        if (isRange) outRanges[targetKey] = [Math.round(min * 10) / 10, Math.round(max * 10) / 10];
      });
      if (out.sleeveCB) out.armLength = Math.round((out.sleeveCB - (out.shoulder ? out.shoulder / 2 : 22)) * 10) / 10;
      // Nếu bảng size ghi Dài giàng quần (inseam) + Đáy quần (rise) như Uniqlo, tự cộng thành tổng Dài quần chuẩn
      if (out.inseam && !out.length) {
        out.length = Math.round((out.inseam + (out.rise || 28)) * 10) / 10;
      }
      if (Object.keys(out).length) {
        sizes[size] = out;
        if (Object.keys(outRanges).length) ranges[size] = outRanges;
        chartRows.push([size, ...row.slice(1).map((v) => String(v ?? "").trim())]);
      }
    }
    const inferredType = opts.chartType || (circCells > 0 && rangeCells >= circCells * 0.5 ? "body" : "garment");
    return Object.keys(sizes).length
      ? { sizes, ranges, chartType: inferredType, unit: isInchGlobal ? "inch" : "cm", chart: { columns: columns.map((c) => c.label), rows: chartRows } }
      : null;
  }
  function parseSizeTable(table) {
    const rows = [...table.querySelectorAll("tr")].map((tr) => [...tr.children].map((cell) => cell.textContent.replace(/\s+/g, " ").trim()));
    const headIndex = rows.findIndex((cells) => cells.length > 1 && cells.slice(1).some((c) => headerKey(c)));
    if (headIndex < 0) return null;
    const ctx = detectTableContext(table);
    return normalizeChart(rows[headIndex], rows.slice(headIndex + 1).filter((cells) => cells.length === rows[headIndex].length), ctx);
  }
  function parsePastedSizeText(rawText) {
    const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const splitLine = (line) => {
      if (line.includes("\t")) return line.split("\t").map((c) => c.trim()).filter((c, i, a) => c !== "" || i < a.length - 1);
      if (line.includes("|")) return line.split("|").map((c) => c.trim()).filter((c, i, a) => c || (i > 0 && i < a.length - 1));
      if (line.includes(",")) return line.split(",").map((c) => c.trim());
      if (/\s{2,}/.test(line)) return line.split(/\s{2,}/).map((c) => c.trim());
      const parts = line.split(/\s+/).filter(Boolean);
      if (parts.length >= 2 && VALID_SIZE_TOKEN.test(normalizeSizeLabel(parts[0])) && parts.slice(1).some((p) => /\d/.test(p))) {
        return parts;
      }
      return [line];
    };
    const rows = lines.map(splitLine).filter((r) => r.length >= 2);
    const headIndex = rows.findIndex((cells) => cells.slice(1).some((c) => headerKey(c)));
    if (headIndex < 0) return null;
    const isInch = /\b(inch|inches)\b|\(in\)/i.test(rawText);
    const chartType = /so\s*do\s*co\s*the|body\s*(measurement|size)/i.test(stripAccents(rawText)) ? "body" : null;
    return normalizeChart(rows[headIndex], rows.slice(headIndex + 1), { isInch, chartType });
  }
  function guessCategory(item) {
    const raw = `${item?.name || ""} ${item?.id || ""}`.trim();
    const norm = stripAccents(raw).toLowerCase();
    // 1. Ưu tiên nhận diện rõ các dòng Áo trước (tránh "Áo khoác jean" hay "Áo thun chạy bộ" bị nhận nhầm thành Quần)
    if (/ao\s*khoac|khoac|jacket|blazer|hoodie|cardigan|coat|bomber|parka|windbreaker|chong\s*nang|gile\b/i.test(norm)) return "jacket";
    if (/\bpolo\b/i.test(norm)) return "polo";
    if (/ao\s*thun|ao\s*phong|t[\s-]*shirt|\btee\b|ao\s*chay\s*bo|ao\s*the\s*thao|ao\s*giu\s*nhiet|heattech|ao\s*ba\s*lo|tank\s*top|singlet|ao\s*len|sweater|sweatshirt|pullover|croptop|crop\s*top|ao\s*kieu|blouse/i.test(norm)) return "tee";
    if (/so\s*mi|(?<![a-z])shirt\b|oxford|flannel/i.test(norm)) return "shirt";
    if (/\bdam\b|vay\s*lien|\bdress\b|jumpsuit|maxi/i.test(norm)) return "dress";
    if (/chan\s*vay|\bskirt\b|\bvay\b/i.test(norm)) return "skirt";
    if (/\bquan\b|\bpants?\b|\bjeans?\b|\btrousers?\b|\bshorts?\b|\bjogger\b|\blegging\b|\bchino\b|\bculottes?\b|\bbaggy\b|\bcargo\b/i.test(norm)) return "pants";
    if (/\bao\b|\btop\b/i.test(norm)) return "tee";
    // 2. Chỉ suy đoán "pants" từ bảng số đo khi bảng có dòng số đo thực và không có ngực/vai mà có eo/mông/đùi
    const sizeRows = Object.values(item?.sizes || {});
    if (sizeRows.length > 0 && sizeRows.every((s) => !Number(s.chest) && !Number(s.shoulder) && (Number(s.waist) || Number(s.hip) || Number(s.thigh)))) {
      return "pants";
    }
    return "tee";
  }
  function inferSleeve(name, style, armLenVal) {
    const norm = stripAccents(name || "").toLowerCase();
    if (/ngan\s*tay|tay\s*ngan|coc\s*tay|short\s*sleeve|ba\s*lo|sat\s*nach|sleeveless/i.test(norm)) return "short";
    if (/dai\s*tay|tay\s*dai|long\s*sleeve|giu\s*nhiet|heattech|sweater|hoodie|cardigan|len\s*dai/i.test(norm)) return "long";
    if (armLenVal >= 42 || style === "shirt" || style === "jacket") return "long";
    return "short";
  }
  const typeOf = (item) => GARMENT_TYPES[item?.category] || GARMENT_TYPES[guessCategory(item || {})] || GARMENT_TYPES.tee;

  const CATALOG = [
    { id: "thun1", name: "Áo Thun Cơ Bản", category: "tee", fabric: "medium", colors: [{ name: "Xanh dương", hex: "#3b69a8" }],
      headers: ["Size", "Vai", "Ngực", "Dài áo"],
      rows: [["XS", 40, 88, 60], ["S", 42, 94, 63], ["M", 44, 100, 66], ["L", 46, 106, 69], ["XL", 48, 112, 72], ["XXL", 50, 118, 74], ["3XL", 52, 124, 76]] },
    { id: "khoac1", name: "Áo Khoác Cơ Bản", category: "jacket", fabric: "none", colors: [{ name: "Xám đậm", hex: "#454c57" }],
      headers: ["Size", "Vai", "Ngực", "Dài áo", "Dài tay"],
      rows: [["XS", 43, 100, 56, 56], ["S", 45, 106, 58, 57.5], ["M", 47, 112, 61, 59], ["L", 49, 118, 64, 60.5], ["XL", 51, 124, 67, 62], ["XXL", 53, 130, 69, 63]] },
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
  const STATUS = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng", poor: "Chật" };
  const LENGTH_STATUS = { fit: "Vừa vặn", close: "Hơi ngắn", roomy: "Hơi dài", poor: "Ngắn" };
  const statusLabel = (key, status, delta, comfort = null) => {
    if ((key === "length" || key === "armLength") && (delta < 0 || status === "roomy")) return LENGTH_STATUS[status];
    if (status === "fit" && Array.isArray(comfort) && CIRCUMFERENCE_KEYS.includes(key)) {
      const span = Math.max(2, comfort[1] - comfort[0]);
      const pos = (delta - comfort[0]) / span;
      if (pos <= 0.34) return "Vừa gọn";
      if (pos >= 0.58) return "Vừa thoải mái";
      return "Vừa vặn";
    }
    return STATUS[status];
  };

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
              <option value="slim">Ôm gọn</option>
              <option value="regular">Vừa vặn</option>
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
  const customColorHex = {};
  const chosenFabric = {};
  const customCharts = {};
  const customImages = {};
  const extractedColors = {};
  const chipColorCache = {};
  let lastTableSignature = "";
  let lastRenderSignature = "";
  let lastShopColorSig = "";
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
    return chosenFabric[item.id] || item.fabric || detectFabricStretch(item.name, item.desc);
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
    const sizeData = product.sizes?.[selectedSize] || {};
    const targets = getTargets();
    const cat = product.category || guessCategory(product);
    const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let fitScaleX = 1.0, fitScaleY = 1.0;
    if (product.chartType !== "body") {
      if (isBottomProduct(product)) {
        const refHip = (targets.hip?.value || 94) + 8;
        if (Number(sizeData.hip) > 0) fitScaleX = clampN(Number(sizeData.hip) / refHip, 0.84, 1.24);
        else if (Number(sizeData.waist) > 0) fitScaleX = clampN(Number(sizeData.waist) / ((targets.waist?.value || 70) + 4), 0.84, 1.24);
      } else {
        const baseEase = cat === "jacket" ? 22 : cat === "shirt" ? 16 : 12;
        const refChest = (targets.chest?.value || 86) + baseEase;
        if (Number(sizeData.chest) > 0) fitScaleX = clampN(Number(sizeData.chest) / refChest, 0.84, 1.26);
      }
      if (Number(sizeData.length) > 0 && targets.length?.value > 0) {
        fitScaleY = clampN(Number(sizeData.length) / targets.length.value, 0.78, 1.24);
      }
    }
    const autoColor = product.image && extractedColors[product.image];
    const resolvedHex = customColorHex[product.id] || colorOf(product)?.hex || autoColor || "#c5bbf5";
    arController.setProduct({
      name: product.name,
      category: cat,
      fabric: currentFabric(),
      size: selectedSize,
      score: result.score,
      image: product.image,
      colorHex: resolvedHex,
      fitScaleX: Math.round(fitScaleX * 1000) / 1000,
      fitScaleY: Math.round(fitScaleY * 1000) / 1000,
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

  // Tự trích màu chủ đạo từ ảnh sản phẩm trên shop (tách màu nền viền trước để giữ chuẩn cả đồ trắng và đen)
  function ensureShopProductColor(imgUrl) {
    if (!imgUrl || imgUrl in extractedColors) return;
    extractedColors[imgUrl] = null;
    const sampleFromDataUrl = (src) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const w = 64, h = 80;
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, w, h);
          const d = ctx.getImageData(0, 0, w, h).data;
          // Lấy màu nền từ 4 góc ảnh
          const corners = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]].map(([cx, cy]) => {
            const p = (cy * w + cx) * 4;
            return [d[p], d[p + 1], d[p + 2]];
          });
          const bg = [0, 1, 2].map((k) => corners.reduce((s, col) => s + col[k], 0) / 4);
          const bins = new Map();
          for (let y = Math.floor(h * 0.28); y < Math.floor(h * 0.72); y++) {
            for (let x = Math.floor(w * 0.25); x < Math.floor(w * 0.75); x++) {
              const p = (y * w + x) * 4;
              if (d[p + 3] < 150) continue;
              const r = d[p], g = d[p + 1], b = d[p + 2];
              // Bỏ qua màu nền trùng sát 4 góc ảnh và tông màu da người mẫu
              const bgDist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
              if (bgDist < 22) continue;
              const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
              const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
              if (r > 75 && r > g && g > b * 0.72 && cb >= 77 && cb <= 128 && cr >= 133 && cr <= 176) continue;
              const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
              let entry = bins.get(key);
              if (!entry) { entry = { n: 0, r: 0, g: 0, b: 0 }; bins.set(key, entry); }
              entry.n++; entry.r += r; entry.g += g; entry.b += b;
            }
          }
          let best = null;
          for (const entry of bins.values()) if (!best || entry.n > best.n) best = entry;
          if (best && best.n > 15) {
            const hex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
            extractedColors[imgUrl] = `#${hex(best.r / best.n)}${hex(best.g / best.n)}${hex(best.b / best.n)}`;
            if (!modal.hidden && product) renderGarmentPicker();
            applyThreeFit();
            syncArContext();
          }
        } catch { /* bỏ qua ảnh bị taint */ }
      };
      img.src = src;
    };
    if (imgUrl.startsWith("data:")) { sampleFromDataUrl(imgUrl); return; }
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage && /^https:\/\//i.test(imgUrl)) {
      chrome.runtime.sendMessage({ type: "SAFEFIT_AI_NET", op: "dataurl", url: imgUrl }, (res) => {
        if (!chrome.runtime.lastError && res?.ok && res.dataUrl) sampleFromDataUrl(res.dataUrl);
      });
    } else {
      sampleFromDataUrl(imgUrl);
    }
  }

  function buildModelParams() {
    const gender = currentGender();
    const size = product.sizes[selectedSize] || {};
    const type = typeOf(product), style = product.category || guessCategory(product);
    const num = (value) => Number(value) || 0;
    const defaultBottomHex = /jean|denim/i.test(`${product.name || ""} ${product.desc || ""}`) ? 0x4b6282 : 0x3b4248;
    const defaultTopHex = style === "jacket" ? 0x454c57 : 0xc5bbf5;
    const fallbackHex = type.kind === "bottom" ? (style === "skirt" ? 0x8c5e64 : defaultBottomHex) : defaultTopHex;
    if (product.image && !customColorHex[product.id] && !colorOf(product)?.hex) ensureShopProductColor(product.image);
    const autoColorHex = product.image ? extractedColors[product.image] : null;
    const color = hexNumber(customColorHex[product.id] || colorOf(product)?.hex || autoColorHex, fallbackHex);
    const armLenVal = num(chartValue(size, "armLength"));
    const garment = {
      kind: type.kind, style,
      shoulder: num(size.shoulder), chest: num(size.chest), waist: num(size.waist), hip: num(size.hip), length: num(size.length),
      highHip: num(chartValue(size, "highHip")), bicep: num(chartValue(size, "bicep")), armLength: armLenVal, thigh: num(chartValue(size, "thigh")),
      sleeve: inferSleeve(product.name, style, armLenVal)
    };
    if (type.kind !== "bottom" && garment.chest) {
      if (!garment.waist) garment.waist = type.kind === "dress" ? Math.round(garment.chest * 1.04) : garment.chest;
      if (!garment.hip) garment.hip = garment.chest;
    }
    const isStriped = /kẻ\s*ngang|sọc|stripe/i.test(product.name || "");
    return {
      gender,
      ...modelBody(gender),
      garment,
      fabric: currentFabric(),
      striped: isStriped,
      heatmap: buildHeatmapZones(),
      bottom: modal.dataset.bottom === "skirt" ? "skirt" : "pants",
      bag: modal.dataset.bag === "true",
      colors: {
        top: type.kind === "bottom" ? 0xefeee8 : color,
        collar: style === "polo" ? (isStriped ? 0x3e4248 : color) : undefined,
        button: style === "polo" && isStriped ? 0x34373c : 0xf7f3ee,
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

  function classifyColorVi(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2, d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (l >= 0.88 && s < 0.18) return "Trắng";
    if (l <= 0.16) return "Đen";
    if (s < 0.14) return l > 0.65 ? "Xám sáng" : l > 0.35 ? "Xám" : "Xám đậm";
    let h = 0;
    if (d > 0) {
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    if (h < 15 || h >= 342) return l < 0.42 ? "Đỏ đô" : l > 0.72 ? "Hồng phấn" : "Đỏ";
    if (h < 38) return l > 0.72 ? "Kem / Be" : l < 0.38 ? "Nâu" : "Cam đất";
    if (h < 62) return l > 0.72 ? "Vàng kem" : "Vàng";
    if (h < 160) return l < 0.38 ? "Xanh rêu" : l > 0.72 ? "Xanh pastel" : "Xanh lá";
    if (h < 205) return "Xanh ngọc";
    if (h < 250) return l < 0.35 ? "Xanh navy" : l > 0.72 ? "Xanh dương nhạt" : "Xanh dương";
    if (h < 295) return l > 0.72 ? "Tím pastel" : "Tím";
    return l > 0.72 ? "Hồng pastel" : "Hồng";
  }

  function rgbToHex(cssColor) {
    const m = String(cssColor || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    if (m[4] !== undefined && Number(m[4]) < 0.4) return null;
    const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
    const h = (v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0");
    return { hex: `#${h(r)}${h(g)}${h(b)}`, r, g, b };
  }

  const NAMED_COLOR_MAP = [
    [/off\s*white|trắng\s*kem|trắng\s*ngà|cream|ivory|natural/i, "Trắng kem", "#f3efe6"],
    [/white|trắng/i, "Trắng", "#f4f4f2"],
    [/black|đen/i, "Đen", "#222428"],
    [/dark\s*gray|dark\s*grey|charcoal|anthracite|graphite|xám\s*đậm|xám\s*chì|xám\s*tiêu|than/i, "Xám đậm", "#494d54"],
    [/light\s*gray|light\s*grey|xám\s*nhạt|xám\s*sáng/i, "Xám sáng", "#c4c6cc"],
    [/gray|grey|xám|ghi/i, "Xám", "#8b8f97"],
    [/wine|burgundy|maroon|đỏ\s*đô|đỏ\s*rượu/i, "Đỏ đô", "#8e2c32"],
    [/cam\s*đất|gạch|terracotta|rust|đỏ\s*gạch/i, "Cam đất", "#c25c3c"],
    [/\bred\b|đỏ/i, "Đỏ", "#b8352f"],
    [/hồng\s*phấn|baby\s*pink|pastel\s*pink/i, "Hồng phấn", "#f0bfd0"],
    [/hồng\s*đất|dusty\s*pink|mauve/i, "Hồng đất", "#c98895"],
    [/pink|rose|hồng/i, "Hồng", "#e5a3be"],
    [/coban|cobalt|xanh\s*bích|royal\s*blue/i, "Xanh coban", "#2453a6"],
    [/navy|tím\s*than|xanh\s*than|xanh\s*navy|xanh\s*đen/i, "Xanh navy", "#25344f"],
    [/xanh\s*cổ\s*vịt|teal|petrol/i, "Xanh cổ vịt", "#1e5b70"],
    [/xanh\s*ngọc|turquoise|aqua|cyan/i, "Xanh ngọc", "#4aa6a8"],
    [/xanh\s*da\s*trời|xanh\s*biển|sky\s*blue|light\s*blue|xanh\s*nhạt/i, "Xanh dương nhạt", "#6ea8d8"],
    [/olive|khaki|rêu|dark\s*green|xanh\s*rêu/i, "Xanh rêu", "#495b49"],
    [/mint|bạc\s*hà|xanh\s*bơ|sage|avocado/i, "Xanh mint", "#7fb593"],
    [/green|xanh\s*lá/i, "Xanh lá", "#4f8d63"],
    [/blue|denim|xanh\s*dương|xanh\s*lam|xanh\b/i, "Xanh dương", "#3b69a8"],
    [/beige|sand|tan|\bbe\b|kem/i, "Be", "#d8c8b0"],
    [/brown|coffee|chocolate|mocha|espresso|cà\s*phê|nâu/i, "Nâu", "#6d4c3d"],
    [/yellow|mustard|mù\s*tạt|vàng/i, "Vàng", "#dfc05b"],
    [/orange|coral|cam/i, "Cam", "#d97542"],
    [/purple|lavender|violet|tím/i, "Tím", "#9882c8"]
  ];

  function colorFromName(label) {
    const s = String(label || "").trim();
    if (!s) return null;
    for (const [re, viName, hex] of NAMED_COLOR_MAP) {
      if (re.test(s)) return { name: viName, hex };
    }
    return null;
  }

  function extractBgImageUrl(el) {
    const bg = getComputedStyle(el).backgroundImage || "";
    const m = bg.match(/url\(["']?([^"')]+)["']?\)/i);
    if (!m) return null;
    const url = m[1];
    if (!url || /^data:image\/svg/i.test(url)) return null;
    try { return new URL(url, location.href).href; } catch { return url; }
  }

  function ensureChipColor(chipUrl) {
    if (!chipUrl || chipUrl in chipColorCache) return;
    chipColorCache[chipUrl] = null;
    const sampleDataUrl = (src) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const w = 32, h = 32;
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, w, h);
          const d = ctx.getImageData(8, 8, 16, 16).data;
          const bins = new Map();
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 160) continue;
            const r = d[i], g = d[i + 1], b = d[i + 2];
            const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
            let e = bins.get(key);
            if (!e) { e = { n: 0, r: 0, g: 0, b: 0 }; bins.set(key, e); }
            e.n++; e.r += r; e.g += g; e.b += b;
          }
          let best = null;
          for (const e of bins.values()) if (!best || e.n > best.n) best = e;
          if (best && best.n > 6) {
            const mr = Math.round(best.r / best.n), mg = Math.round(best.g / best.n), mb = Math.round(best.b / best.n);
            const h2 = (v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0");
            chipColorCache[chipUrl] = { hex: `#${h2(mr)}${h2(mg)}${h2(mb)}`, name: classifyColorVi(mr, mg, mb) };
            render();
          }
        } catch { /* bỏ qua ảnh bị taint */ }
      };
      img.src = src;
    };
    if (chipUrl.startsWith("data:")) { sampleDataUrl(chipUrl); return; }
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage && /^https?:\/\//i.test(chipUrl)) {
      chrome.runtime.sendMessage({ type: "SAFEFIT_AI_NET", op: "dataurl", url: chipUrl }, (res) => {
        if (!chrome.runtime.lastError && res?.ok && res.dataUrl) sampleDataUrl(res.dataUrl);
      });
    } else {
      sampleDataUrl(chipUrl);
    }
  }

  // Chuẩn hóa URL ảnh chip khi khử trùng lặp: giữ lại tham số phân biệt ảnh (như ?url=... của Next.js /_next/image trên Coolmate) và chỉ bỏ tham số kích thước
  function normalizeChipUrlKey(rawUrl) {
    if (!rawUrl) return "";
    try {
      const u = new URL(rawUrl, location.href);
      for (const k of ["w", "width", "h", "height", "q", "quality", "imwidth", "dpr", "auto", "format"]) {
        u.searchParams.delete(k);
      }
      return `${u.origin}${u.pathname}${u.search}`;
    } catch {
      return rawUrl;
    }
  }

  // Tìm vùng chọn màu đa brand dựa trên text node ngữ nghĩa ("Màu sắc:", "Màu:", "Color:") -> hoạt động chung cho Uniqlo, Coolmate, MUJI, Shopee, Zara, Local Brand
  function findSemanticColorGroup() {
    const labelRe = /^(mau\s*sac|mau|color|colour|phan\s*loai\s*mau)\s*[:：]?\s*(.*)$/i;
    const isVisibleEl = (node) => {
      if (!node || !node.isConnected) return false;
      const r = node.getBoundingClientRect();
      if (r.width < 10 || r.height < 8) return false;
      const st = getComputedStyle(node);
      return st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity || 1) > 0.05;
    };

    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    const labelHits = [];
    const seenLabelEls = new Set();
    let tn;
    while ((tn = walker.nextNode())) {
      const rawVal = (tn.nodeValue || "").replace(/\s+/g, " ").trim();
      if (!rawVal || rawVal.length > 56) continue;
      const normVal = stripAccents(rawVal).toLowerCase();
      if (!labelRe.test(normVal)) continue;
      const el = tn.parentElement;
      if (!el || seenLabelEls.has(el)) continue;
      if (el.closest("#safefit-widget, #safefit-tryon, header, nav, footer, script, style, noscript")) continue;
      if (!isVisibleEl(el)) continue;
      seenLabelEls.add(el);
      labelHits.push({ el, rawVal });
    }

    let fallbackActiveText = "";
    for (const { el, rawVal } of labelHits) {
      const rect = el.getBoundingClientRect();
      // Lấy tên màu đang chọn: từ cùng text node ("Màu sắc: Xanh Coban"), hoặc từ phần tử kế bên / cha ("<span>Màu sắc:</span><b>Xanh Coban</b>")
      let activeText = "";
      const afterColon = (str) => {
        const idx = str.search(/[:：]/);
        return idx >= 0 ? str.slice(idx + 1).replace(/^[\s-]+/, "").trim() : "";
      };
      activeText = afterColon(rawVal);
      if (!activeText) {
        const parentTxt = (el.parentElement?.textContent || "").replace(/\s+/g, " ").trim();
        if (parentTxt.length <= 64) activeText = afterColon(parentTxt);
      }
      if (!activeText && el.nextElementSibling) {
        const sibTxt = (el.nextElementSibling.textContent || "").replace(/\s+/g, " ").trim();
        if (sibTxt && sibTxt.length <= 36 && !/^(kích\s*cỡ|size)/i.test(sibTxt)) activeText = sibTxt;
      }
      if (activeText && !fallbackActiveText) fallbackActiveText = activeText;

      // Dò lên tối đa 4 cấp cha để tìm hàng nút/ô chọn màu nằm ngay dưới dòng "Màu sắc:"
      let container = el.parentElement;
      for (let depth = 0; depth < 4 && container && container !== document.body; depth++) {
        const rawCandidates = [...container.querySelectorAll("button, label, a, [role='radio'], [role='option'], li, input[type='radio'], img, [class*='swatch' i], [class*='chip' i], div, span")];
        const items = rawCandidates.filter((item) => {
          if (item === el || item.contains(el)) return false;
          if (item.closest("#safefit-widget, #safefit-tryon")) return false;
          const r = item.getBoundingClientRect();
          if (r.width < 12 || r.height < 12 || r.width > 120 || r.height > 64) return false;
          // Chỉ lấy các ô nằm ngay cạnh hoặc ngay dưới dòng "Màu sắc:" (trong khoảng 140px)
          if (r.top < rect.top - 16 || r.top > rect.bottom + 140) return false;
          const st = getComputedStyle(item);
          if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity || 1) < 0.08) return false;
          const t = (item.textContent || "").replace(/\s+/g, " ").trim();
          const hasImg = item.tagName === "IMG" || !!item.querySelector("img");
          const hasBgImg = !!extractBgImageUrl(item);
          // Loại bỏ nút kích cỡ (XS, S, M, L, XL, 2XL, 3XL...) & nút tăng giảm số lượng
          if (t && /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|F|FREE|\d{1,2}(INCH)?|\+|-|−)$/i.test(t) && !hasImg && !hasBgImg) return false;
          if (t && /bảng\s*size|gợi\s*ý|thêm\s*vào|mua\s*ngay|kích\s*cỡ/i.test(t)) return false;

          const bg = rgbToHex(st.backgroundColor);
          const hasSolidColor = !!(bg && bg.hex !== "#ffffff" && bg.hex !== "#fafafa" && bg.hex !== "#f5f5f5" && bg.hex !== "#f4f4f4");
          if (item.tagName === "IMG") {
            const src = item.currentSrc || item.src || "";
            return !!(src && !/^data:image\/svg/i.test(src));
          }
          const isInteractive = /^(BUTTON|LABEL|A|LI|INPUT)$/.test(item.tagName) || item.getAttribute("role") === "radio" || item.getAttribute("role") === "option" || /swatch|chip/i.test(String(item.className || ""));
          if (isInteractive) return hasImg || hasBgImg || hasSolidColor || (t.length > 0 && t.length <= 24 && !!colorFromName(t));
          // Với <div>/<span> (Coolmate, Next.js/Tailwind...): nhận khi có ảnh chip, background-image, hoặc màu nền đặc
          if (t.length > 24) return false;
          return hasBgImg || hasSolidColor || (hasImg && (st.cursor === "pointer" || parseFloat(st.borderRadius) >= 4 || r.width <= 84));
        });

        // Khử trùng lặp theo vị trí hình học (mỗi ô màu chỉ giữ 1 phần tử đại diện tốt nhất: ưu tiên thẻ bấm ngoài có viền/aria-label, chứa ảnh/màu bên trong)
        const rankItem = (it) => {
          let score = 0;
          if (/^(BUTTON|LABEL|A)$/.test(it.tagName) || it.getAttribute("role") === "radio") score += 4;
          if (it.getAttribute("aria-label") || it.getAttribute("title")) score += 2;
          if (it.tagName === "IMG" || extractBgImageUrl(it)) score += 1;
          return score;
        };
        const clusters = [];
        for (const it of items) {
          const r = it.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const existing = clusters.find((c) => Math.abs(c.cx - cx) <= 14 && Math.abs(c.cy - cy) <= 14);
          if (!existing) {
            clusters.push({ el: it, cx, cy, top: r.top, left: r.left, score: rankItem(it) });
          } else if (rankItem(it) > existing.score) {
            existing.el = it;
            existing.score = rankItem(it);
          }
        }
        clusters.sort((a, b) => (Math.abs(a.top - b.top) > 14 ? a.top - b.top : a.left - b.left));
        if (clusters.length >= 2) {
          const baseTop = clusters[0].top;
          const sameGroup = clusters.filter((c) => Math.abs(c.top - baseTop) <= 88).map((c) => c.el);
          if (sameGroup.length >= 2 && sameGroup.length <= 16) {
            return { items: sameGroup, activeText: activeText || fallbackActiveText };
          }
        }
        container = container.parentElement;
      }
    }
    return { items: [], activeText: fallbackActiveText };
  }

  // Tự động quét danh sách các màu sản phẩm đang có trên trang mua sắm (Uniqlo, Coolmate, MUJI, Shopee, Zara, Local Brand...)
  function extractPageColors() {
    const semantic = findSemanticColorGroup();
    const activeColorText = semantic.activeText || "";
    const candidates = semantic.items.length
      ? semantic.items
      : [...document.querySelectorAll(
          "[class*='color' i] button, [class*='color' i] label, [class*='color' i] [role='radio'], "
          + "[class*='swatch' i], [class*='chip' i] button, [class*='chip' i] label, "
          + "input[type='radio'][name*='color' i], [data-color]"
        )];

    const colors = [];
    const seenKeys = new Set();
    let activeIndex = 0;
    let foundExplicitActive = false;

    for (const el of candidates) {
      if (colors.length >= 10) break;
      if (el.closest("#safefit-widget, #safefit-tryon, header, nav, footer")) continue;
      const box = el.tagName === "INPUT" ? (el.closest("label") || el.parentElement) : el;
      if (!box) continue;
      const rect = box.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12 || rect.width > 130 || rect.height > 70) continue;

      const labelText = (
        el.getAttribute("aria-label")
        || el.getAttribute("title")
        || box.getAttribute("aria-label")
        || box.getAttribute("title")
        || box.querySelector("img")?.getAttribute("alt")
        || box.textContent
        || ""
      ).replace(/\s+/g, " ").trim();

      // Loại bỏ nút kích cỡ nếu rơi vào nhánh quét rộng
      if (labelText && /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|F|FREE)$/i.test(labelText)) continue;

      const inp = el.tagName === "INPUT" ? el : box.querySelector("input[type='radio'], input[type='checkbox']");
      const stBox = getComputedStyle(box);
      const stParent = box.parentElement ? getComputedStyle(box.parentElement) : null;
      const hasRing = (st) => {
        if (!st) return false;
        const bw = parseFloat(st.borderWidth) || 0;
        const bc = rgbToHex(st.borderColor);
        const darkBorder = bw >= 1.5 && bc && (bc.r + bc.g + bc.b) / 3 < 150;
        const ringShadow = st.boxShadow && st.boxShadow !== "none" && /0px 0px 0px [1-4]px/i.test(st.boxShadow);
        return darkBorder || ringShadow || (parseFloat(st.outlineWidth) >= 1 && st.outlineStyle !== "none");
      };
      const isSelected = Boolean(
        el.checked
        || inp?.checked
        || el.getAttribute("aria-checked") === "true"
        || el.getAttribute("aria-pressed") === "true"
        || box.getAttribute("aria-checked") === "true"
        || box.getAttribute("aria-pressed") === "true"
        || /\b(active|selected|checked|current)\b/i.test(`${el.className || ""} ${box.className || ""} ${box.parentElement?.className || ""}`)
        || hasRing(stBox)
        || hasRing(stParent)
      );

      // 1) Ưu tiên ảnh chip màu (Uniqlo, Coolmate, MUJI, Shopee...) từ <img> hoặc CSS background-image
      const subNodes = [box, ...box.querySelectorAll("span, i, div, img")].slice(0, 8);
      let chipImg = null;
      for (const node of subNodes) {
        if (node.tagName === "IMG") {
          const s = node.currentSrc || node.src || "";
          if (s && !/^data:image\/svg/i.test(s)) { chipImg = s; break; }
        }
        const bgUrl = extractBgImageUrl(node);
        if (bgUrl) { chipImg = bgUrl; break; }
      }

      let hex = null, name = null;
      const cleanLabel = /^\d+$/.test(labelText) ? "" : labelText;
      if (chipImg) {
        const cached = chipColorCache[chipImg];
        if (cached) {
          hex = cached.hex;
          name = colorFromName(cleanLabel)?.name || (isSelected && activeColorText ? (colorFromName(activeColorText)?.name || activeColorText) : null) || cached.name;
        } else {
          ensureChipColor(chipImg);
          const byLabel = colorFromName(cleanLabel) || (isSelected ? colorFromName(activeColorText) : null);
          hex = byLabel?.hex || "#d8d6cf";
          name = byLabel?.name || (isSelected && activeColorText ? activeColorText : null) || (cleanLabel && cleanLabel.length <= 24 ? cleanLabel : `Màu ${colors.length + 1}`);
        }
      } else {
        // 2) Không có ảnh chip -> đọc màu nền CSS thực (ưu tiên lõi màu thật bên trong nếu nút ngoài có nền trắng làm viền ring)
        let firstBg = null;
        let vividBg = null;
        for (const node of subNodes) {
          const bg = rgbToHex(getComputedStyle(node).backgroundColor);
          if (!bg) continue;
          if (!firstBg) firstBg = bg;
          if (bg.hex !== "#ffffff" && bg.hex !== "#fafafa" && bg.hex !== "#f5f5f5") {
            vividBg = bg;
            break;
          }
        }
        const pickedBg = vividBg || firstBg;
        if (pickedBg) {
          const byName = colorFromName(cleanLabel) || (isSelected ? colorFromName(activeColorText) : null);
          if (pickedBg.hex === "#ffffff" && byName && byName.hex !== "#f4f4f2") {
            hex = byName.hex;
            name = isSelected && activeColorText ? activeColorText : byName.name;
          } else {
            hex = pickedBg.hex;
            name = (isSelected && activeColorText) ? activeColorText : (byName?.name || classifyColorVi(pickedBg.r, pickedBg.g, pickedBg.b));
          }
        }
        // 3) Nút chỉ có chữ tên màu (ví dụ Shopee)
        if (!hex) {
          const byName = colorFromName(cleanLabel);
          if (byName) { hex = byName.hex; name = byName.name; }
        }
      }

      if (!hex || !name) continue;
      // Chuẩn hóa khóa khử trùng lặp: giữ tham số phân biệt ảnh (như ?url= của Next.js /_next/image) để không gộp nhầm nhiều màu thành 1
      const chipPath = chipImg ? normalizeChipUrlKey(chipImg) : "";
      const dedupeKey = chipPath ? `img:${chipPath}` : `col:${hex.toLowerCase()}|${name}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      if (isSelected) {
        activeIndex = colors.length;
        foundExplicitActive = true;
      }
      colors.push({ name, hex, chipImg });
    }

    // Nếu không bắt được trạng thái checked qua CSS nhưng có dòng "Màu sắc: 68 BLUE" / "Màu sắc: Nâu", đối chiếu tên màu đang chọn
    if (!foundExplicitActive && activeColorText && colors.length) {
      const targetColor = colorFromName(activeColorText);
      const normActive = stripAccents(activeColorText).toLowerCase();
      const idx = colors.findIndex((c) => {
        const cn = stripAccents(c.name).toLowerCase();
        return (targetColor && c.name === targetColor.name) || normActive.includes(cn) || cn.includes(normActive);
      });
      if (idx >= 0) activeIndex = idx;
    }

    // Nếu trang có dòng "Màu sắc: Xanh Coban" mà chưa quét ra nút màu nào, tạo ít nhất 1 màu đúng theo tên
    if (!colors.length && activeColorText) {
      const byActive = colorFromName(activeColorText);
      if (byActive) colors.push({ name: activeColorText, hex: byActive.hex });
    }

    return { colors, activeIndex, activeColorText };
  }

  function extractProductDesc() {
    const selectors = [
      "[itemprop='description']",
      "[class*='description' i]",
      "[class*='detail' i]",
      "[class*='material' i]",
      "[class*='composition' i]",
      "[class*='fabric' i]"
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (el.closest("#safefit-widget, #safefit-tryon, header, nav, footer")) continue;
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (txt.length >= 20 && txt.length <= 2000) return txt.slice(0, 600);
      }
    }
    return "";
  }

  function extractPageSizeChartImage() {
    const sizeImgRe = /size[-_\s]?chart|bang[-_\s]?size|kich[-_\s]?co|thong[-_\s]?so|huong[-_\s]?dan[-_\s]?(chon[-_\s]?)?size|measurement/i;
    for (const img of document.querySelectorAll("img")) {
      if (img.closest("#safefit-widget, #safefit-tryon, header, nav, footer")) continue;
      const src = img.currentSrc || img.src || "";
      if (!src || /^data:image\/svg/i.test(src)) continue;
      const hint = stripAccents(`${img.alt || ""} ${img.title || ""} ${src}`);
      if (!sizeImgRe.test(hint)) continue;
      const w = Math.max(img.naturalWidth || 0, img.getBoundingClientRect().width || 0);
      if (w >= 200) return src;
    }
    return null;
  }

  function extractPageAvailableSizes() {
    const foundSizes = [];
    const seen = new Set();
    const sizeLabelRe = /^(kích\s*cỡ|kích\s*thước|size)\s*[:：]?/i;
    const nodes = document.querySelectorAll("div, span, p, dt, label, h2, h3, h4, strong");
    for (const el of nodes) {
      if (el.closest("#safefit-widget, #safefit-tryon, header, nav, footer")) continue;
      if (el.children.length > 3) continue;
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt || txt.length > 40 || !sizeLabelRe.test(txt)) continue;
      let container = el.parentElement;
      for (let d = 0; d < 3 && container && container !== document.body; d++) {
        const btns = [...container.querySelectorAll("button, label, a, [role='radio'], li")];
        for (const b of btns) {
          if (b === el || b.contains(el) || el.contains(b)) continue;
          const t = normalizeSizeLabel((b.textContent || "").trim());
          if (t && /^(XXS|XS|S|M|L|XL|XXL|3XL|\d{2}(INCH)?)$/i.test(t) && !seen.has(t)) {
            seen.add(t);
            foundSizes.push(t);
          }
        }
        if (foundSizes.length >= 2) return foundSizes;
        container = container.parentElement;
      }
    }
    return foundSizes;
  }

  function parseRoleTable(tableEl) {
    const rowEls = [...tableEl.querySelectorAll("[role='row']")];
    if (rowEls.length < 3) return null;
    const rows = rowEls.map((r) => [...r.querySelectorAll("[role='columnheader'], [role='rowheader'], [role='cell']")].map((c) => c.textContent.replace(/\s+/g, " ").trim()));
    const headIndex = rows.findIndex((cells) => cells.length > 1 && cells.slice(1).some((c) => headerKey(c)));
    if (headIndex < 0) return null;
    const ctx = detectTableContext(tableEl);
    return normalizeChart(rows[headIndex], rows.slice(headIndex + 1).filter((cells) => cells.length === rows[headIndex].length), ctx);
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
    // Ưu tiên ảnh sản phẩm lớn đang hiển thị trực tiếp ở vùng thư viện ảnh chính (tự đổi theo màu đang chọn)
    let bestScore = 0;
    for (const img of document.querySelectorAll("img")) {
      if (img.closest("#safefit-widget, #safefit-tryon, header, nav, footer, [role='dialog'], .modal, [class*='modal']")) continue;
      const st = getComputedStyle(img);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity || 1) < 0.1) continue;
      const rect = img.getBoundingClientRect();
      if (rect.width < 150 || rect.height < 160) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight * 2.2) continue;
      const ratio = rect.width / rect.height;
      if (ratio > 1.75 || ratio < 0.35) continue;
      const src = img.currentSrc || img.src || "";
      if (!src || /^data:image\/svg/i.test(src) || /logo|icon|banner|badge|avatar|size.?chart/i.test(src)) continue;
      const inViewBoost = rect.top >= -40 && rect.top < window.innerHeight * 0.9 ? 1.5 : 1.0;
      const leftGalleryBoost = rect.left < window.innerWidth * 0.55 ? 1.25 : 1.0;
      const area = rect.width * rect.height * inViewBoost * leftGalleryBoost;
      if (area > bestScore) { bestScore = area; image = src; }
    }
    if (!image) {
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
    }
    if (!image) {
      const og = document.querySelector('meta[property="og:image"]')?.content || document.querySelector('meta[name="twitter:image"]')?.content;
      if (og && /^https?:\/\//i.test(og)) image = og;
    }
    const { colors, activeIndex, activeColorText } = extractPageColors();
    const desc = extractProductDesc();
    const sizeChartImg = extractPageSizeChartImage();
    const availableSizes = extractPageAvailableSizes();
    return { title, image, colors, colorIndex: activeIndex, activeColorText, desc, sizeChartImg, availableSizes };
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
      const visibleEntries = [];
      const hiddenEntries = [];
      const genericModalTitle = /^(hướng dẫn|bảng\s*size|kích\s*cỡ|size\s*(guide|chart)|đo\s*kích)/i;
      const tableCandidates = [
        ...[...document.querySelectorAll("table")].map((el) => ({ el, isRole: false })),
        ...[...document.querySelectorAll("[role='table']")].map((el) => ({ el, isRole: true }))
      ];
      tableCandidates.forEach(({ el: table, isRole }, i) => {
        if (table.closest("#safefit-widget, #safefit-tryon")) return;
        const parsed = isRole ? parseRoleTable(table) : parseSizeTable(table);
        if (!parsed || Object.keys(parsed.sizes).length < 2) return;
        const rawHeading = table.closest("section, article, main, body")?.querySelector("h1, h2, h3")?.textContent?.trim() || "";
        const titleCandidate = (!rawHeading || genericModalTitle.test(rawHeading)) ? (pageMeta?.title || document.title) : rawHeading;
        const entry = {
          id: `table-${i}`,
          name: (titleCandidate || `Sản phẩm ${i + 1}`).slice(0, 60),
          desc: pageMeta?.desc || "",
          image: pageMeta?.image || null,
          colors: pageMeta?.colors?.length ? pageMeta.colors : undefined,
          colorIndex: pageMeta?.colorIndex || 0,
          activeColorText: pageMeta?.activeColorText || "",
          sizeChartImg: pageMeta?.sizeChartImg || null,
          ...parsed
        };
        if (isTableVisible(table)) visibleEntries.push(entry);
        else hiddenEntries.push(entry);
      });
      const chosenTables = visibleEntries.length ? visibleEntries : hiddenEntries;
      for (const entry of chosenTables) push(entry);
    }
    if (!found.length) {
      // Chỉ hiển thị duy nhất sản phẩm trên trang mua sắm đang xem (ẩn toàn bộ các bản thử mẫu khỏi danh sách)
      const guessedCat = guessCategory({ name: pageMeta?.title || document.title, desc: pageMeta?.desc || "" });
      const template = CATALOG.find((c) => c.category === guessedCat) || CATALOG[0];
      let refSizes = template.sizes;
      let refChart = template.chart;
      if (pageMeta?.availableSizes?.length >= 2) {
        const filteredSizes = {};
        for (const sz of pageMeta.availableSizes) {
          if (template.sizes[sz]) filteredSizes[sz] = template.sizes[sz];
        }
        if (Object.keys(filteredSizes).length >= 2) {
          refSizes = filteredSizes;
          refChart = template.chart
            ? { columns: template.chart.columns, rows: template.chart.rows.filter((r) => filteredSizes[normalizeSizeLabel(r[0])]) }
            : null;
        }
      }
      push({
        id: "page-live-product",
        name: pageMeta?.title || document.title?.slice(0, 56) || "Sản phẩm trên trang này",
        desc: pageMeta?.desc || "",
        image: pageMeta?.image || null,
        colors: pageMeta?.colors?.length ? pageMeta.colors : undefined,
        colorIndex: pageMeta?.colorIndex || 0,
        activeColorText: pageMeta?.activeColorText || "",
        sizeChartImg: pageMeta?.sizeChartImg || null,
        imageChartOnly: !!pageMeta?.sizeChartImg,
        category: guessedCat,
        sizes: refSizes,
        chart: refChart,
        sample: true
      });
    }
    return found;
  }
  function findProduct() {
    products = findProducts();
    return products.find((item) => item.id === selectedProductId) || products[0] || null;
  }
  const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function renderGarmentPicker() {
    const srcTag = product.customChart
      ? "· bảng size đã nhập"
      : product.imageChartOnly
        ? "· thấy ảnh bảng size (bấm Nhập / sửa để tự đọc)"
        : product.sample
          ? "· bảng tham khảo (mở bảng size shop để đọc số đo thật)"
          : "";
    modal.querySelector(".sf-garment-source").textContent = srcTag;
    const gHost = modal.querySelector(".sf-garment-options");
    gHost.classList.toggle("single", products.length <= 1);
    gHost.innerHTML = products.map((item) => {
      const active = item.id === product.id;
      const sizes = sizesOf(item);
      const swatch = colorOf(item)?.hex || "#7fa889";
      const thumb = item.image ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy">` : "";
      return `<button type="button" class="sf-garment${active ? " active" : ""}" data-product-id="${escapeHtml(item.id)}" aria-pressed="${active}" title="${escapeHtml(item.name)}"><span class="sf-garment-thumb" style="background:${escapeHtml(swatch)}">${thumb}</span><span class="sf-garment-text"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(sizes.length > 1 ? `${sizes[0]} đến ${sizes[sizes.length - 1]}` : sizes[0] || "")}</small></span></button>`;
    }).join("");
    const colorHost = modal.querySelector(".sf-color-options");
    const detectedHex = product.image ? extractedColors[product.image] : null;
    const baseColors = product.colors?.length
      ? product.colors
      : (detectedHex ? [{ name: "Màu sản phẩm", hex: detectedHex }] : []);
    const activeCustomHex = customColorHex[product.id];
    const activeCol = colorOf(product);
    const activeName = activeCustomHex ? "Màu tùy chọn" : (activeCol?.name || product.activeColorText || "Màu sản phẩm");
    const pickerValue = activeCustomHex || activeCol?.hex || detectedHex || "#c5bbf5";
    colorHost.hidden = false;
    const countText = baseColors.length > 1 ? ` <small>(${baseColors.length} màu)</small>` : "";
    const heatHint = heatmapOn ? `<span class="sf-color-heat-note">Đang hiện Vùng ôm rộng</span>` : "";
    const dotsHtml = baseColors.map((c, i) => {
      const active = !activeCustomHex && i === colorIndexOf(product);
      const chipBg = c.chipImg ? `;background-image:url('${escapeHtml(c.chipImg)}')` : "";
      return `<button type="button" class="sf-swatch${active ? " active" : ""}" data-color-index="${i}" aria-pressed="${active}" title="${escapeHtml(c.name)}" aria-label="Chọn màu ${escapeHtml(c.name)}" style="background-color:${escapeHtml(c.hex)}${chipBg}"></button>`;
    }).join("");
    colorHost.innerHTML = `<div class="sf-color-head"><span>Màu sắc: <b>${escapeHtml(activeName)}</b>${countText}</span>${heatHint}</div><div class="sf-swatch-row">${dotsHtml}<label class="sf-color-picker" title="Chọn màu bất kỳ cho người mẫu 3D"><input type="color" class="sf-custom-color" value="${escapeHtml(pickerValue)}"><span>Màu khác</span></label></div>`;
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
    const bestObj = bestSize();
    const bestSizeName = Number.isFinite(bestObj?.score) ? bestObj.size : null;
    modal.querySelector(".sf-chart").innerHTML = `<thead><tr><th>Size</th>${head}</tr></thead><tbody>${sizes.map((size) => `<tr data-chart-size="${escapeHtml(size)}" class="${size === selectedSize ? "active" : ""}${size === bestSizeName ? " best" : ""}" tabindex="0" aria-selected="${size === selectedSize}"><th>${escapeHtml(size)}</th>${body(size)}</tr>`).join("")}</tbody>`;
  }

  function estimateChest(height, weight) { return height && weight ? Math.round(0.48 * height + 0.12 * weight + 1) : null; }
  function estimateShoulder(height, gender = "female") { return height ? Math.round(Number(height) * (gender === "male" ? 0.25 : 0.23)) : null; }
  function targetLength(height, item) {
    if (!height) return null;
    const type = typeOf(item);
    const isCropped = type.kind === "top" && /dáng\s*ngắn|mini|crop/i.test(String(item?.name || ""));
    const ratio = isCropped ? Math.min(type.lengthRatio, 0.33) : type.lengthRatio;
    return Math.round(height * ratio);
  }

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

  function compare(key, garment, body, range = null) {
    const dimension = Number(garment);
    if (!Number.isFinite(dimension) || dimension <= 0 || !body) return null;
    const bVal = Number(body);
    const isBodyChart = product?.chartType === "body" || (Array.isArray(range) && range.length === 2);

    if (isBodyChart && (CIRCUMFERENCE_KEYS.includes(key) || Array.isArray(range))) {
      const pref = currentPref();
      const fab = currentFabric();
      const prefShift = pref === "slim" ? -1.5 : pref === "relaxed" ? 2.0 : 0;
      const fabShift = fab === "none" ? 0.5 : fab === "high" ? -0.5 : 0;
      const target = bVal + (CIRCUMFERENCE_KEYS.includes(key) ? prefShift + fabShift : 0);
      const lo = Array.isArray(range) ? range[0] : dimension - 3;
      const hi = Array.isArray(range) ? range[1] : dimension + 3;
      const mid = (lo + hi) / 2;
      const hw = Math.max(2, (hi - lo) / 2);
      const delta = Math.round((mid - bVal) * 10) / 10;
      if (target >= lo && target <= hi) {
        const centerRatio = Math.abs(target - mid) / hw;
        return { status: "fit", score: Math.round(100 - centerRatio * 4), delta, dist: Math.abs(target - mid) * 0.25, bodyChart: true, range: [lo, hi] };
      }
      if (target > hi) {
        const over = target - hi;
        const status = over <= 3 ? "close" : "poor";
        const score = Math.max(8, Math.round(92 / (1 + Math.pow(over / 7, 1.35))));
        return { status, score, delta, dist: over, bodyChart: true, range: [lo, hi] };
      }
      const under = lo - target;
      const status = under <= 2 ? "fit" : "roomy";
      const score = Math.max(12, Math.round(94 / (1 + Math.pow(under / 9, 1.3))));
      return { status, score, delta, dist: under, bodyChart: true, range: [lo, hi] };
    }

    const delta = dimension - bVal;
    const comfort = comfortFor(key);
    if (!comfort) return null;
    const status = fitStatus(key, delta);
    const [lowerComfort, upperComfort, tolerance] = comfort;
    const span = Math.max(2, upperComfort - lowerComfort);
    const pref = currentPref();
    const prefAnchor = pref === "slim" ? 0.22 : pref === "relaxed" ? 0.74 : 0.5;
    const ideal = lowerComfort + span * prefAnchor;
    let distance = 0;
    let score = 100;
    if (delta >= lowerComfort && delta <= upperComfort) {
      const idealOffset = Math.abs(delta - ideal);
      const maxSide = Math.max(ideal - lowerComfort, upperComfort - ideal, 1);
      score = Math.round(100 - (idealOffset / maxSide) * 12);
      distance = idealOffset * 0.25;
    } else {
      distance = delta < lowerComfort ? lowerComfort - delta : delta - upperComfort;
      score = Math.max(8, Math.round(88 / (1 + Math.pow(distance / tolerance, 1.35) * 0.85)));
    }
    return { status, score, delta, dist: distance, comfort };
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
    const sizeRanges = product.ranges?.[size] || {};
    const targets = getTargets();
    const parts = relevantKeys(garment).map((key) => ({ key, value: compare(key, chartValue(garment, key), targets[key]?.value, sizeRanges[key] || null), estimated: !!targets[key]?.estimated }));
    const ringPriority = profile?.measurements?.chest && profile?.measurements?.waist && profile?.measurements?.hip;
    const measurable = parts.filter((part) => part.value && (!ringPriority || ["chest", "waist", "hip"].includes(part.key) || !part.estimated));
    const inputCount = [profile?.measurements?.chest, profile?.measurements?.waist, profile?.measurements?.hip, profile?.height, profile?.weight, profile?.usualSize].filter(Boolean).length;
    const score = inputCount >= 2 && measurable.length >= 1 ? Math.round(measurable.reduce((sum, part) => sum + part.value.score, 0) / measurable.length) : null;
    const avgDist = measurable.length ? measurable.reduce((sum, part) => sum + (part.value.dist ?? 0), 0) / measurable.length : Infinity;
    const tightCount = measurable.filter((part) => part.value.status === "poor").length;
    return { score, avgDist, tightCount, parts, measurable };
  }

  function rankAllSizes() {
    return sizesOf(product)
      .map((size) => ({ size, ...evaluate(size) }))
      .sort((a, b) => {
        const scoreDiff = (b.score || 0) - (a.score || 0);
        if (scoreDiff !== 0) return scoreDiff;
        const distDiff = (a.avgDist ?? Infinity) - (b.avgDist ?? Infinity);
        if (Math.abs(distDiff) > 0.05) return distDiff;
        return (a.tightCount || 0) - (b.tightCount || 0);
      });
  }

  function bestSize() {
    return rankAllSizes()[0];
  }

  function buildExtensionFitSummary(sizeName, currentEval, rankedList) {
    const best = rankedList?.[0];
    if (!currentEval || currentEval.score == null || !best || best.score == null) {
      return "Hãy bổ sung thêm thông số bên dưới";
    }
    const prefName = PREF_META[currentPref()].label.toLowerCase();
    const allSizes = sizesOf(product);
    const curIdx = allSizes.indexOf(sizeName);
    const bestIdx = allSizes.indexOf(best.size);
    const mainPart = currentEval.parts.find((p) => p.value && ["chest", "waist", "hip"].includes(p.key))
      || currentEval.parts.find((p) => p.value);
    const mainDetail = mainPart?.value
      ? (mainPart.value.bodyChart && Array.isArray(mainPart.value.range)
        ? `${labelFor(mainPart.key).toLowerCase()} chuẩn khoảng ${mainPart.value.range[0]} đến ${mainPart.value.range[1]} cm`
        : mainPart.value.delta >= 0
          ? `${labelFor(mainPart.key).toLowerCase()} dư ${mainPart.value.delta.toFixed(1)} cm`
          : `${labelFor(mainPart.key).toLowerCase()} nhỏ hơn ${Math.abs(mainPart.value.delta).toFixed(1)} cm`)
      : "";
    const tightParts = currentEval.parts.filter((p) => p.value?.status === "poor" && !["length", "armLength"].includes(p.key));

    if (sizeName === best.size) {
      let msg = `Khớp nhất gu ${prefName}${mainDetail ? ` (${mainDetail})` : ""}.`;
      const alt = rankedList[1];
      if (alt && alt.score >= 85 && alt.size !== best.size) {
        const altIdx = allSizes.indexOf(alt.size);
        if (altIdx > bestIdx) msg += ` Thích thoải mái hơn xem Size ${alt.size} (${alt.score}%).`;
        else if (altIdx >= 0 && altIdx < bestIdx) msg += ` Thích ôm sát hơn xem Size ${alt.size} (${alt.score}%).`;
      }
      return msg;
    }
    if (tightParts.length) {
      const names = tightParts.map((p) => labelFor(p.key).toLowerCase()).join(", ");
      return `Size ${sizeName} bị chật ở ${names}. Nên lên Size ${best.size} (${best.score}%) đúng gu ${prefName}.`;
    }
    if (curIdx > bestIdx) {
      return currentEval.score >= 85
        ? `Size ${sizeName} mặc vừa nhưng thoải mái hơn gu ${prefName}${mainDetail ? ` (${mainDetail})` : ""}. Size ${best.size} (${best.score}%) sát gu hơn.`
        : `Size ${sizeName} hơi rộng so với gu ${prefName}. Nên xuống Size ${best.size} (${best.score}%).`;
    }
    return `Size ${sizeName} ôm sát hơn gu ${prefName}${mainDetail ? ` (${mainDetail})` : ""}. Size ${best.size} (${best.score}%) cân đối hơn.`;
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
    const ranked = rankAllSizes();
    const best = ranked[0];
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
    const shopColorSig = `${product.activeColorText || ""}|${product.colorIndex ?? 0}|${product.colors?.length || 0}`;
    if (lastShopColorSig && shopColorSig !== lastShopColorSig) {
      delete chosenColor[product.id];
      delete customColorHex[product.id];
    }
    lastShopColorSig = shopColorSig;
    const sig = `${product.id}|${product.chartType || ""}|${product.unit || ""}|${JSON.stringify(product.sizes)}`;
    if (sig !== lastTableSignature) {
      lastTableSignature = sig;
      selectedSize = null;
    }
    lastRenderSignature = `${sig}|${product.image || ""}|${shopColorSig}`;
    const hasScore = enoughData && Number.isFinite(best.score);
    $(".sf-insufficient").hidden = true;
    if (!product.sizes[selectedSize]) selectedSize = best.size || sizesOf(product)[0];
    $(".sf-empty").hidden = true;
    $(".sf-result").hidden = false;
    const colorName = product.colors?.length > 1 ? ` · ${colorOf(product)?.name}` : "";
    const chartBadge = product.customChart
      ? " · bảng tùy chỉnh"
      : product.imageChartOnly
        ? " · bảng size ảnh"
        : product.sample
          ? " · bảng size mẫu"
          : product.chartType === "body"
            ? " · bảng số đo cơ thể"
            : "";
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
    $(".sf-suggestion").textContent = hasScore ? buildExtensionFitSummary(selectedSize, selectedResult, ranked) : "Hãy bổ sung thêm thông số bên dưới";
    $(".sf-sizes").innerHTML = sizesOf(product).map((size) => `<button type="button" class="sf-size${size === selectedSize ? " active" : ""}${hasScore && size === best.size ? " best" : ""}" data-size="${size}" aria-pressed="${size === selectedSize}">${size}</button>`).join("");
    $(".sf-map").innerHTML = selectedResult.parts.map(({ key, value, estimated }) => `<div class="sf-map-row"><span class="sf-map-name"${estimated ? ' title="Ước tính"' : ""}>${estimated ? "≈ " : ""}${labelFor(key)}</span><span class="sf-meter"><i class="${value?.status || "na"}" style="width:${value ? Math.max(12, value.score) : 0}%"></i></span><span class="sf-status ${value?.status || "na"}">${value ? statusLabel(key, value.status, value.delta, value.comfort) : key === "length" && !profile.height ? "Chưa có chiều cao" : "Chưa có số đo"}</span></div>`).join("");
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
    const modalRanked = rankAllSizes();
    const modalBest = modalRanked[0];
    modal.querySelector(".sf-range-labels").innerHTML = sizes.map((size) => `<span class="${size === selectedSize ? "active" : ""}${Number.isFinite(modalBest?.score) && size === modalBest.size ? " best" : ""}">${escapeHtml(size)}</span>`).join("");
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
    modal.querySelector(".sf-live-fit-text").textContent = enoughToScore
      ? `Độ vừa vặn ${result.score}% · ${buildExtensionFitSummary(selectedSize, result, modalRanked)}`
      : "Chưa đủ số đo để chấm điểm";
    modal.querySelector(".sf-fabric-hint").textContent = `${FABRIC_META[currentFabric()].label}. ${FABRIC_META[currentFabric()].note}`;
    modal.querySelector(".sf-model-status").textContent = `Size ${selectedSize}`;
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
    const sizeRanges = product?.ranges?.[selectedSize] || {};
    const targets = getTargets();
    const keys = relevantKeys(size);
    modal.querySelector(".sf-difference-list").innerHTML = keys.map((key) => {
      const label = labelFor(key);
      const body = targets[key]?.value, garment = chartValue(size, key);
      const tag = targets[key]?.estimated ? `<small>(Ước tính)</small>` : "";
      if (key === "length" && !body) return `<div><span>${label}</span><em>Chưa có chiều cao</em></div>`;
      if (!body || !garment) return `<div><span>${label}</span><em>Chưa có số đo</em></div>`;
      const cmp = compare(key, garment, body, sizeRanges[key] || null);
      const delta = cmp ? cmp.delta : garment - Number(body);
      const diffText = cmp?.bodyChart && Array.isArray(cmp.range)
        ? `khuyến nghị ${cmp.range[0]} đến ${cmp.range[1]} cm`
        : delta > 0 ? `rộng hơn ${delta.toFixed(1)} cm` : delta < 0 ? `nhỏ hơn ${Math.abs(delta).toFixed(1)} cm` : "bằng số đo";
      if (!enoughToScore) return `<div><span>${label}</span><strong class="unknown">${diffText}${tag}</strong></div>`;
      const status = cmp?.status || fitStatus(key, delta);
      return `<div><span>${label}</span><strong class="${status}">${diffText} (${statusLabel(key, status, delta, cmp?.comfort)})${tag}</strong></div>`;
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
    const ranked = rankAllSizes();
    const best = ranked[0];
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
    const textarea = modal.querySelector(".sf-ce-textarea");
    preview.hidden = false;
    img.src = src;
    status.textContent = "Đang tự động đọc bảng size từ ảnh…";
    await new Promise((r) => { img.onload = r; img.onerror = r; });

    try {
      const aiApi = globalThis.SafeFitAI;
      if (aiApi?.extractSizeChartFromImage) {
        const cfg = await Store.loadAiConfig();
        const ocr = await aiApi.extractSizeChartFromImage(src, cfg);
        const parsed = parsePastedSizeText(ocr.text);
        if (parsed && product) {
          customCharts[product.id] = parsed;
          selectedSize = null;
          render();
          textarea.value = serializeProductChart(product);
          status.textContent = `Đã đọc ${Object.keys(parsed.sizes).length} dòng size từ ảnh và đồng bộ thẳng vào bảng! Bạn có thể sửa nhanh bên dưới nếu cần.`;
          return;
        }
        textarea.value = ocr.text;
        status.textContent = "Đã đọc chữ từ ảnh xuống khung bên dưới. Hãy chỉnh lại tiêu đề cột rồi bấm Áp dụng nhé.";
        return;
      }
    } catch { /* rơi về chế độ đối chiếu trực quan */ }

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
    if (colorButton && product) {
      delete customColorHex[product.id];
      chosenColor[product.id] = Number(colorButton.dataset.colorIndex) || 0;
      if (heatmapOn) {
        heatmapOn = false;
        const hb = modal.querySelector(".sf-heatmap-toggle");
        hb.classList.remove("active");
        hb.setAttribute("aria-pressed", "false");
        modal.querySelector(".sf-heatmap-legend").hidden = true;
      }
      render();
      return;
    }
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

  let ceLiveTimer = 0;
  modal.querySelector(".sf-ce-textarea").addEventListener("input", (event) => {
    clearTimeout(ceLiveTimer);
    ceLiveTimer = setTimeout(() => {
      if (!product) return;
      const parsed = parsePastedSizeText(event.target.value);
      if (!parsed) return;
      customCharts[product.id] = parsed;
      selectedSize = null;
      render();
    }, 350);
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

  modal.addEventListener("input", (event) => {
    if (event.target.matches?.(".sf-custom-color") && product) {
      customColorHex[product.id] = event.target.value;
      if (heatmapOn) {
        heatmapOn = false;
        const hb = modal.querySelector(".sf-heatmap-toggle");
        hb.classList.remove("active");
        hb.setAttribute("aria-pressed", "false");
        modal.querySelector(".sf-heatmap-legend").hidden = true;
      }
      applyThreeFit();
      syncArContext();
    }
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
    if (!card) { scheduleTableRescan(); return; }
    let id = null;
    try { id = JSON.parse(card.dataset.product)?.id || null; } catch { return; }
    if (!id) return;
    if (event.target.closest("[data-color-index]")) chosenColor[id] = Number(card.dataset.color) || 0;
    if (id !== selectedProductId) { selectedProductId = id; selectedSize = null; }
    render();
  });
  document.addEventListener("safefit:color", (event) => {
    const card = event.target.closest?.("[data-product]");
    if (!card) { scheduleTableRescan(); return; }
    try { const id = JSON.parse(card.dataset.product)?.id; if (id) { chosenColor[id] = Number(card.dataset.color) || 0; render(); } } catch { /* bỏ qua */ }
  });

  // Tự động quét lại khi trang mua sắm mở modal bảng size hoặc người dùng bấm chuyển tab (Số đo cơ thể / Inch)
  let domScanTimer = 0;
  function scheduleTableRescan() {
    clearTimeout(domScanTimer);
    domScanTimer = setTimeout(() => {
      if (!profile) return;
      const before = lastRenderSignature;
      const nextList = findProducts();
      const nextProd = nextList.find((it) => it.id === selectedProductId) || nextList[0];
      const nextSig = nextProd ? `${nextProd.id}|${nextProd.chartType || ""}|${nextProd.unit || ""}|${JSON.stringify(nextProd.sizes)}|${nextProd.image || ""}|${nextProd.activeColorText || ""}|${nextProd.colorIndex ?? 0}` : "";
      if (nextSig && nextSig !== before) render();
    }, 260);
  }
  const pageObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      const t = m.target;
      if (t && t.nodeType === 1 && t.closest?.("#safefit-widget, #safefit-tryon")) continue;
      scheduleTableRescan();
      return;
    }
  });
  if (document.body) pageObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "aria-selected", "aria-checked", "aria-pressed", "hidden", "src"] });
  document.addEventListener("change", (event) => {
    if (event.target.closest?.("#safefit-widget, #safefit-tryon")) return;
    if (event.target.matches?.("input[type='radio'], select")) scheduleTableRescan();
  }, true);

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
