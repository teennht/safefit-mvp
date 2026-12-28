// SafeFit – Bộ phân tích kích cỡ, ước tính số đo và chuẩn bị tham số mô hình 3D.
// Dùng cho tính năng tự nhập sản phẩm & thông số size trên Nền tảng cá nhân SafeFit.
(() => {
  "use strict";
  if (globalThis.SafeFitEngine) return;

  const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL"];
  const LABELS = {
    shoulder: "Vai",
    chest: "Ngực",
    waist: "Eo",
    highHip: "Hông",
    hip: "Mông",
    bicep: "Bắp tay",
    armLength: "Dài tay",
    thigh: "Đùi",
    length: "Chiều dài"
  };
  const CIRCUMFERENCE_KEYS = ["chest", "waist", "hip", "thigh", "highHip", "bicep"];
  const FLAT_LIMIT = { chest: 60, waist: 45, hip: 60, thigh: 36, highHip: 55, bicep: 18 };
  const MAX_FLAT = { chest: 74, waist: 58, hip: 74, highHip: 70, thigh: 46, bicep: 24 };
  const COMFORT = {
    chest: [6, 18, 16],
    waist: [4, 12, 16],
    hip: [4, 12, 16],
    highHip: [4, 12, 16],
    shoulder: [0, 5, 8],
    length: [-4, 4, 10],
    bicep: [2, 8, 8],
    thigh: [2, 10, 10],
    armLength: [0, 3, 8]
  };

  const FABRIC_META = {
    none: { label: "Không co giãn (Denim, Linen, Lụa…)", deltaLower: 1.5, deltaUpper: 2.5, tol: -1, note: "Chất vải ít co giãn nên ưu tiên độ rộng thoải mái để không bị kích." },
    medium: { label: "Co giãn nhẹ (Cotton, Twill, Piqué…)", deltaLower: 0, deltaUpper: 0, tol: 0, note: "Chất vải đàn hồi nhẹ, theo chuẩn độ cử động thông thường." },
    high: { label: "Co giãn nhiều (Thun, Jersey, Len…)", deltaLower: -2.5, deltaUpper: -1, tol: 2, note: "Chất vải co giãn tốt nên có thể mặc ôm gọn mà vẫn thoải mái." }
  };

  const PREF_META = {
    slim: { label: "Ôm gọn", lower: -2.5, upper: -3.5 },
    regular: { label: "Vừa vặn", lower: 0, upper: 0 },
    relaxed: { label: "Rộng rãi", lower: 2.5, upper: 5 }
  };

  const GARMENT_TYPES = {
    shirt: {
      kind: "top",
      label: "Áo sơ mi",
      lengthLabel: "Dài áo",
      lengthRatio: 0.36,
      columns: ["shoulder", "chest", "waist", "length", "armLength"],
      ease: { chest: [10, 28, 16], waist: [8, 22, 16], shoulder: [2, 10, 8], length: [-5, 5, 10], armLength: [-3, 4, 8] },
      sample: [
        { size: "S", shoulder: 42, chest: 96, waist: 90, length: 62, armLength: 56 },
        { size: "M", shoulder: 44, chest: 102, waist: 96, length: 64, armLength: 57.5 },
        { size: "L", shoulder: 46, chest: 108, waist: 102, length: 66, armLength: 59 },
        { size: "XL", shoulder: 48, chest: 114, waist: 108, length: 68, armLength: 60.5 }
      ]
    },
    polo: {
      kind: "top",
      label: "Áo polo",
      lengthLabel: "Dài áo",
      lengthRatio: 0.41,
      columns: ["shoulder", "chest", "waist", "length"],
      ease: { chest: [6, 20, 16], waist: [6, 18, 16], shoulder: [0, 9, 8], length: [-5, 5, 10], armLength: null },
      sample: [
        { size: "S", shoulder: 43, chest: 96, waist: 92, length: 65 },
        { size: "M", shoulder: 45, chest: 102, waist: 98, length: 67.5 },
        { size: "L", shoulder: 47, chest: 108, waist: 104, length: 70 },
        { size: "XL", shoulder: 49, chest: 114, waist: 110, length: 72.5 }
      ]
    },
    tee: {
      kind: "top",
      label: "Áo thun",
      lengthLabel: "Dài áo",
      lengthRatio: 0.39,
      columns: ["shoulder", "chest", "waist", "length"],
      ease: { length: [-5, 5, 10] },
      sample: [
        { size: "S", shoulder: 42, chest: 94, waist: 90, length: 63 },
        { size: "M", shoulder: 44, chest: 100, waist: 96, length: 65.5 },
        { size: "L", shoulder: 46, chest: 106, waist: 102, length: 68 },
        { size: "XL", shoulder: 48, chest: 112, waist: 108, length: 70.5 }
      ]
    },
    jacket: {
      kind: "top",
      label: "Áo khoác",
      lengthLabel: "Dài áo",
      lengthRatio: 0.37,
      columns: ["shoulder", "chest", "waist", "length", "armLength"],
      ease: { chest: [14, 34, 18], waist: [12, 30, 18], shoulder: [3, 12, 10], length: [-6, 6, 10], armLength: [-3, 5, 8] },
      sample: [
        { size: "S", shoulder: 45, chest: 106, waist: 102, length: 58, armLength: 57 },
        { size: "M", shoulder: 47, chest: 112, waist: 108, length: 60, armLength: 58.5 },
        { size: "L", shoulder: 49, chest: 118, waist: 114, length: 62, armLength: 60 },
        { size: "XL", shoulder: 51, chest: 124, waist: 120, length: 64, armLength: 61.5 }
      ]
    },
    dress: {
      kind: "dress",
      label: "Đầm liền",
      lengthLabel: "Dài đầm",
      lengthRatio: 0.66,
      columns: ["shoulder", "chest", "waist", "hip", "length"],
      ease: { chest: [0, 10, 12], waist: [2, 12, 14], shoulder: [-4, 3, 8], hip: [8, 40, 20], length: [-8, 8, 12] },
      sample: [
        { size: "S", shoulder: 35, chest: 86, waist: 72, hip: 104, length: 106 },
        { size: "M", shoulder: 36, chest: 90, waist: 76, hip: 108, length: 108 },
        { size: "L", shoulder: 37.5, chest: 95, waist: 81, hip: 114, length: 110 },
        { size: "XL", shoulder: 39, chest: 100, waist: 86, hip: 120, length: 112 }
      ]
    },
    pants: {
      kind: "bottom",
      label: "Quần dài",
      lengthLabel: "Dài quần",
      lengthRatio: 0.615,
      columns: ["waist", "hip", "thigh", "length"],
      ease: { waist: [0, 6, 10], hip: [4, 14, 14], thigh: [3, 14, 12], length: [-4, 6, 10] },
      sample: [
        { size: "S", waist: 66, hip: 94, thigh: 58, length: 98 },
        { size: "M", waist: 70, hip: 98, thigh: 60, length: 100 },
        { size: "L", waist: 74, hip: 102, thigh: 62, length: 102 },
        { size: "XL", waist: 78, hip: 106, thigh: 64, length: 104 }
      ]
    },
    skirt: {
      kind: "bottom",
      label: "Chân váy",
      lengthLabel: "Dài váy",
      lengthRatio: 0.53,
      columns: ["waist", "hip", "length"],
      ease: { waist: [-3, 5, 10], hip: [4, 18, 16], length: [-8, 8, 12] },
      sample: [
        { size: "S", waist: 65, hip: 94, length: 84 },
        { size: "M", waist: 69, hip: 98, length: 86 },
        { size: "L", waist: 73, hip: 102, length: 88 },
        { size: "XL", waist: 77, hip: 106, length: 90 }
      ]
    }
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
    [/dai\s*tay|tay\s*ao|sleeve/i, "armLength"],
    [/dai|length|chieu\s*cao\s*san\s*pham/i, "length"],
    [/vai|shoulder/i, "shoulder"],
    [/bap\s*tay|bicep/i, "bicep"],
    [/dui|thigh/i, "thigh"],
    [/rong\s*than|nguc|chest|bust/i, "chest"],
    [/eo|waist/i, "waist"],
    [/hong|mong|hip/i, "hip"]
  ];
  const VALID_SIZE_TOKEN = /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|XXXL|2XS|F|FREE|ONESIZE|\d{1,2}(INCH|IN)?|\d{2,3}[A-Z]?)$/i;
  const STATUS = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng", poor: "Chật" };
  const LENGTH_STATUS = { fit: "Vừa vặn", close: "Hơi ngắn", roomy: "Hơi dài", poor: "Ngắn" };

  function normalizeSizeLabel(text) {
    const t = String(text || "").trim().toUpperCase().replace(/\s+/g, "");
    return ({ "2XL": "XXL", "XXXL": "3XL", "2XS": "XXS" })[t] || t;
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

  function guessCategory(item) {
    const raw = `${item?.name || ""} ${item?.id || ""}`.trim();
    const norm = stripAccents(raw).toLowerCase();
    // 1. Ưu tiên nhận diện rõ các dòng Áo trước để tránh tên như "Áo khoác jean" hay "Áo chạy bộ" bị nhận nhầm thành Quần
    if (/ao\s*khoac|khoac|jacket|blazer|hoodie|cardigan|coat|bomber|parka|windbreaker|chong\s*nang|gile\b/i.test(norm)) return "jacket";
    if (/\bpolo\b/i.test(norm)) return "polo";
    if (/ao\s*thun|ao\s*phong|t[\s-]*shirt|\btee\b|ao\s*chay\s*bo|ao\s*the\s*thao|ao\s*giu\s*nhiet|heattech|ao\s*ba\s*lo|tank\s*top|singlet|ao\s*len|sweater|sweatshirt|pullover|croptop|crop\s*top|ao\s*kieu|blouse/i.test(norm)) return "tee";
    if (/so\s*mi|(?<![a-z])shirt\b|oxford|flannel/i.test(norm)) return "shirt";
    if (/\bdam\b|vay\s*lien|\bdress\b|jumpsuit|maxi/i.test(norm)) return "dress";
    if (/chan\s*vay|\bskirt\b|\bvay\b/i.test(norm)) return "skirt";
    if (/\bquan\b|\bpants?\b|\bjeans?\b|\btrousers?\b|\bshorts?\b|\bjogger\b|\blegging\b|\bchino\b|\bculottes?\b|\bbaggy\b|\bcargo\b/i.test(norm)) return "pants";
    if (/\bao\b|\btop\b/i.test(norm)) return "tee";
    // 2. Chỉ suy đoán "pants" từ bảng số đo khi bảng THỰC SỰ có dòng số đo và hoàn toàn không có ngực/vai mà có eo/mông/đùi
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

  function feelLabel(key, status, delta, comfort) {
    if ((key === "length" || key === "armLength") && (delta < 0 || status === "roomy")) {
      return LENGTH_STATUS[status];
    }
    if (status === "fit" && Array.isArray(comfort) && CIRCUMFERENCE_KEYS.includes(key)) {
      const span = Math.max(2, comfort[1] - comfort[0]);
      const pos = (delta - comfort[0]) / span;
      if (pos <= 0.34) return "Vừa gọn";
      if (pos >= 0.58) return "Vừa thoải mái";
      return "Vừa vặn";
    }
    return STATUS[status];
  }

  function statusLabel(key, status, delta, comfort = null) {
    return feelLabel(key, status, delta, comfort);
  }

  function typeOf(category) {
    return GARMENT_TYPES[category] || GARMENT_TYPES.tee;
  }

  function labelFor(key, category) {
    return key === "length" ? typeOf(category).lengthLabel : (LABELS[key] || key);
  }

  function sizesOf(sizesObj) {
    const keys = Object.keys(sizesObj || {});
    return [...SIZE_ORDER.filter((s) => keys.includes(s)), ...keys.filter((s) => !SIZE_ORDER.includes(s))];
  }

  function normalizeRowsToSizes(rows, isFlat = false) {
    const sizes = {};
    for (const row of rows || []) {
      const label = normalizeSizeLabel(row.size);
      if (!label) continue;
      const out = {};
      for (const [k, rawVal] of Object.entries(row)) {
        if (k === "size" || k.startsWith("_")) continue;
        let v = parseNumber(rawVal);
        if (!(v > 0)) continue;
        // Bảo vệ tránh nhân đôi nhầm các số đo đã ở dạng vòng thân (vd. ngực 96 cm không thể là đo phẳng 1 mặt)
        if (CIRCUMFERENCE_KEYS.includes(k)) {
          const canDouble = isFlat ? v < (MAX_FLAT[k] || 74) : v < FLAT_LIMIT[k];
          if (canDouble) v = Math.round(v * 20) / 10;
        }
        out[k] = v;
      }
      if (Object.keys(out).length) sizes[label] = out;
    }
    return sizes;
  }

  function parsePastedTable(rawText, forceFlat = false, opts = {}) {
    const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const split = (line) => {
      if (line.includes("\t")) return line.split("\t").map((c) => c.trim()).filter((c, i, a) => c !== "" || i < a.length - 1);
      if (line.includes("|")) return line.split("|").map((c) => c.trim()).filter((c, i, a) => c || (i > 0 && i < a.length - 1));
      if (line.includes(",")) return line.split(",").map((c) => c.trim());
      if (/\s{2,}/.test(line)) return line.split(/\s{2,}/).map((c) => c.trim());
      // Nếu dòng là hàng dữ liệu OCR phân tách bằng 1 khoảng trắng (vd. "XS 46.5 34 36.5")
      const parts = line.split(/\s+/).filter(Boolean);
      if (parts.length >= 2 && VALID_SIZE_TOKEN.test(normalizeSizeLabel(parts[0])) && parts.slice(1).some((p) => /\d/.test(p))) {
        return parts;
      }
      return [line];
    };
    const grid = lines.map(split).filter((r) => r.length >= 2);
    const keyOf = (label) => {
      const norm = stripAccents(label);
      for (const [re, k] of HEADER_RULES) if (re.test(norm)) return k;
      return null;
    };
    const headIdx = grid.findIndex((cells) => cells.slice(1).some((c) => keyOf(c)));
    if (headIdx < 0) return null;

    const headCells = [...grid[headIdx]];
    // Nếu dòng ngay sau tiêu đề bị xuống dòng do OCR (không bắt đầu bằng size & không có nhiều số), bỏ qua khi duyệt hàng size
    const isInchGlobal = !!opts.isInch || /\b(inch|inches)\b|\(in\)/i.test(rawText);
    const headers = headCells.slice(1).map((label) => {
      const norm = stripAccents(label);
      const key = keyOf(label);
      return {
        key,
        flat: forceFlat || /do\s*phang|flat|rong\s*than|1\/2|nua/i.test(norm),
        inch: isInchGlobal || /\b(inch|inches)\b|\(in\)|"/i.test(label),
        fromCenterBack: key === "armLength" && /giua\s*sau|center\s*back|\bcb\b/i.test(norm)
      };
    });

    const rows = [];
    const seenCols = new Set();
    let circCells = 0, rangeCells = 0;
    for (const cells of grid.slice(headIdx + 1)) {
      const size = normalizeSizeLabel(cells[0]);
      if (!size || size.length > 8 || !VALID_SIZE_TOKEN.test(size)) continue;
      const obj = { size };
      const ranges = {};
      let sleeveCB = null;
      headers.forEach((h, i) => {
        if (!h.key) return;
        const rawCell = String(cells[i + 1] ?? "").replace(/(?<=\d)[oO](?=\d|\b)/g, "0").replace(/(?<=\b)[oO](?=\d)/g, "0");
        const parsed = parseRange(rawCell);
        if (!parsed || !(parsed.mid > 0)) return;
        let { min, max, mid, isRange } = parsed;
        const cellInch = h.inch || /"|\bin\b/i.test(rawCell);
        if (cellInch) {
          min *= 2.54; max *= 2.54; mid *= 2.54;
        }
        if (CIRCUMFERENCE_KEYS.includes(h.key)) {
          circCells++;
          if (isRange) rangeCells++;
          const canDouble = h.flat ? mid < (MAX_FLAT[h.key] || 74) : (!cellInch && mid < FLAT_LIMIT[h.key]);
          if (!isRange && opts.chartType !== "body" && canDouble) {
            min *= 2; max *= 2; mid *= 2;
          }
        }
        const rounded = Math.round(mid * 10) / 10;
        if (h.fromCenterBack) {
          sleeveCB = rounded;
        } else {
          obj[h.key] = rounded;
          if (LABELS[h.key]) seenCols.add(h.key);
        }
        if (isRange) ranges[h.key] = [Math.round(min * 10) / 10, Math.round(max * 10) / 10];
      });
      if (sleeveCB) {
        obj.armLength = Math.round((sleeveCB - (obj.shoulder ? obj.shoulder / 2 : 22)) * 10) / 10;
        seenCols.add("armLength");
      }
      if (obj.inseam && !obj.length) {
        obj.length = Math.round((obj.inseam + (obj.rise || 28)) * 10) / 10;
        seenCols.add("length");
      }
      if (Object.keys(ranges).length) obj._ranges = ranges;
      if (Object.keys(obj).some((k) => k !== "size" && !k.startsWith("_"))) rows.push(obj);
    }
    if (!rows.length) return null;
    rows._chartType = opts.chartType || (circCells > 0 && rangeCells >= circCells * 0.5 ? "body" : "garment");
    const colOrder = ["shoulder", "chest", "waist", "highHip", "hip", "thigh", "bicep", "armLength", "length"];
    rows._columns = colOrder.filter((k) => seenCols.has(k));
    return rows;
  }

  function serializeRowsToText(rows, category = "tee", columns = null) {
    const cols = (columns && columns.length) ? columns : (typeOf(category).columns || ["shoulder", "chest", "waist", "length"]);
    const header = ["Size", ...cols.map((k) => labelFor(k, category))].join(", ");
    const body = (rows || [])
      .filter((r) => r && r.size)
      .map((r) => [r.size, ...cols.map((k) => {
        if (r._ranges?.[k]) return `${r._ranges[k][0]} - ${r._ranges[k][1]}`;
        return r[k] ?? "";
      })].join(", "));
    return [header, ...body].join("\n");
  }

  function comfortFor(key, category, fabric = "medium", fitPref = "regular") {
    const ease = typeOf(category).ease;
    let base;
    if (key in ease) {
      if (ease[key] === null) return null;
      base = [...ease[key], COMFORT[key]?.[2] ?? 12].slice(0, 3);
    } else {
      base = [...(COMFORT[key] || COMFORT.length)];
    }
    if (CIRCUMFERENCE_KEYS.includes(key)) {
      const fab = FABRIC_META[fabric] || FABRIC_META.medium;
      const pref = PREF_META[fitPref] || PREF_META.regular;
      const lo = base[0] + fab.deltaLower + pref.lower;
      const hi = Math.max(lo + 4, base[1] + fab.deltaUpper + pref.upper);
      const tol = Math.max(6, base[2] + fab.tol);
      return [lo, hi, tol];
    }
    return base;
  }

  function estimateBody(profile, genderOverride = null) {
    const gender = genderOverride || (profile?.gender === "male" ? "male" : "female");
    const male = gender === "male";
    const m = profile?.measurements || {};
    const height = Number(profile?.height) || (male ? 172 : 162);
    const weight = Number(profile?.weight) || (male ? 66 : 53);
    const ratio = male ? { waist: 0.86, hip: 1.0 } : { waist: 0.81, hip: 1.09 };
    const measured = (k) => (Number(m[k]) > 0 ? Number(m[k]) : null);
    const values = {}, estimated = new Set();
    const set = (k, real, guess) => {
      if (real) { values[k] = real; return; }
      if (guess && Number.isFinite(guess)) { values[k] = Math.round(guess * 10) / 10; estimated.add(k); }
    };
    const estChest = Math.round(0.48 * height + 0.12 * weight + 1);
    let chest = measured("chest");
    if (!chest) chest = measured("waist") ? measured("waist") / ratio.waist : measured("hip") ? measured("hip") / ratio.hip : estChest;
    set("chest", measured("chest"), chest);
    set("waist", measured("waist"), values.chest * ratio.waist);
    set("hip", measured("hip"), values.chest * ratio.hip);
    set("highHip", measured("highHip"), values.waist + (values.hip - values.waist) * (male ? 0.6 : 0.55));
    set("shoulder", measured("shoulder"), Math.round(height * (male ? 0.25 : 0.23)));
    set("bicep", measured("bicep"), values.chest * (male ? 0.33 : 0.31));
    set("armLength", measured("armLength"), height * (male ? 0.35 : 0.345));
    set("thigh", measured("thigh"), values.hip * (male ? 0.56 : 0.58));
    set("legLength", measured("legLength"), height * 0.59);
    return { values, estimated, heightCm: height };
  }

  function fitStatus(key, delta, category, fabric, fitPref) {
    const [lower, upper] = comfortFor(key, category, fabric, fitPref) || COMFORT.length;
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

  function scoreBodyPart(key, gVal, bVal, range, fabric, fitPref) {
    const prefShift = fitPref === "slim" ? -1.5 : fitPref === "relaxed" ? 2.0 : 0;
    const fabShift = fabric === "none" ? 0.5 : fabric === "high" ? -0.5 : 0;
    const target = bVal + (CIRCUMFERENCE_KEYS.includes(key) ? prefShift + fabShift : 0);
    const lo = Array.isArray(range) ? range[0] : gVal - 3;
    const hi = Array.isArray(range) ? range[1] : gVal + 3;
    const mid = (lo + hi) / 2;
    const hw = Math.max(2, (hi - lo) / 2);
    const delta = Math.round((mid - bVal) * 10) / 10;

    if (target >= lo && target <= hi) {
      const centerRatio = Math.abs(target - mid) / hw;
      return { status: "fit", score: Math.round(100 - centerRatio * 4), delta, dist: Math.abs(target - mid) * 0.25, range: [lo, hi] };
    }
    if (target > hi) {
      const over = target - hi;
      const status = over <= 3 ? "close" : "poor";
      const score = Math.max(8, Math.round(92 / (1 + Math.pow(over / 7, 1.35))));
      return { status, score, delta, dist: over, range: [lo, hi] };
    }
    const under = lo - target;
    const status = under <= 2 ? "fit" : "roomy";
    const score = Math.max(12, Math.round(94 / (1 + Math.pow(under / 9, 1.3))));
    return { status, score, delta, dist: under, range: [lo, hi] };
  }

  function evaluateSize(product, sizeName, profile, fitPrefOverride = null) {
    const category = product.category || guessCategory(product);
    const fabric = product.fabric || "medium";
    const fitPref = fitPrefOverride || profile?.fitPreference || "regular";
    const garment = product.sizes?.[sizeName] || {};
    const sizeRanges = product.ranges?.[sizeName] || {};
    const isBodyChart = product.chartType === "body"
      || Object.keys(sizeRanges).some((k) => CIRCUMFERENCE_KEYS.includes(k));
    const { values, estimated, heightCm } = estimateBody(profile);
    const m = profile?.measurements || {};
    const type = typeOf(category);

    const isCropped = type.kind === "top" && /dáng\s*ngắn|mini|crop/i.test(String(product.name || ""));
    const effectiveLenRatio = isCropped ? Math.min(type.lengthRatio, 0.33) : type.lengthRatio;
    const targets = {
      shoulder: { value: values.shoulder, estimated: estimated.has("shoulder") },
      chest: { value: values.chest, estimated: estimated.has("chest") },
      waist: { value: values.waist, estimated: estimated.has("waist") },
      highHip: { value: values.highHip, estimated: estimated.has("highHip") },
      hip: { value: values.hip, estimated: estimated.has("hip") },
      bicep: { value: values.bicep, estimated: estimated.has("bicep") },
      armLength: { value: values.armLength, estimated: estimated.has("armLength") },
      thigh: { value: values.thigh, estimated: estimated.has("thigh") },
      length: category === "pants" && m.legLength && profile?.height
        ? { value: Math.round(m.legLength + profile.height * 0.03), estimated: false }
        : { value: Math.round(heightCm * effectiveLenRatio), estimated: true }
    };

    const keys = Object.keys(LABELS).filter((k) => Number(garment[k]) > 0 && comfortFor(k, category, fabric, fitPref) !== null);
    const parts = keys.map((key) => {
      const gVal = Number(garment[key]);
      const bVal = targets[key]?.value;
      const comfort = comfortFor(key, category, fabric, fitPref);
      if (!gVal || !bVal || !comfort) return { key, label: labelFor(key, category), value: null, estimated: !!targets[key]?.estimated };

      if (isBodyChart && (CIRCUMFERENCE_KEYS.includes(key) || sizeRanges[key])) {
        const res = scoreBodyPart(key, gVal, bVal, sizeRanges[key], fabric, fitPref);
        return {
          key,
          label: labelFor(key, category),
          garmentValue: gVal,
          bodyValue: Math.round(bVal * 10) / 10,
          estimated: !!targets[key]?.estimated,
          bodyChart: true,
          range: res.range,
          value: { status: res.status, score: res.score, delta: res.delta, dist: res.dist, text: statusLabel(key, res.status, res.delta) }
        };
      }

      const delta = gVal - bVal;
      const status = fitStatus(key, delta, category, fabric, fitPref);
      const [lo, hi, tol] = comfort;
      const span = Math.max(2, hi - lo);
      const prefAnchor = fitPref === "slim" ? 0.22 : fitPref === "relaxed" ? 0.74 : 0.5;
      const ideal = lo + span * prefAnchor;
      let dist = 0;
      let score = 100;
      if (delta >= lo && delta <= hi) {
        const idealOffset = Math.abs(delta - ideal);
        const maxSide = Math.max(ideal - lo, hi - ideal, 1);
        score = Math.round(100 - (idealOffset / maxSide) * 12);
        dist = idealOffset * 0.25;
      } else {
        dist = delta < lo ? lo - delta : delta - hi;
        score = Math.max(8, Math.round(88 / (1 + Math.pow(dist / tol, 1.35) * 0.85)));
      }
      return {
        key,
        label: labelFor(key, category),
        garmentValue: gVal,
        bodyValue: Math.round(bVal * 10) / 10,
        estimated: !!targets[key]?.estimated,
        value: { status, score, delta, dist, text: statusLabel(key, status, delta, comfort) }
      };
    });

    const ringPriority = !!(m.chest && m.waist && m.hip);
    const allScored = parts.filter((p) => p.value);
    const prioritized = allScored.filter((p) => !ringPriority || ["chest", "waist", "hip"].includes(p.key) || !p.estimated);
    const scored = prioritized.length ? prioritized : allScored;
    const score = scored.length ? Math.round(scored.reduce((s, p) => s + p.value.score, 0) / scored.length) : null;
    const avgDist = scored.length ? scored.reduce((s, p) => s + (p.value.dist ?? 0), 0) / scored.length : Infinity;
    const tightCount = scored.filter((p) => p.value.status === "poor").length;
    const rank = { fit: 0, close: 1, roomy: 2, poor: 3 };
    const worst = scored.reduce((cur, p) => (rank[p.value.status] > rank[cur] ? p.value.status : cur), "fit");
    return { size: sizeName, score, avgDist, tightCount, worst, isBodyChart, parts };
  }

  function rankSizes(product, profile, fitPrefOverride = null) {
    return sizesOf(product.sizes)
      .map((s) => evaluateSize(product, s, profile, fitPrefOverride))
      .sort((a, b) => {
        const scoreDiff = (b.score || 0) - (a.score || 0);
        if (scoreDiff !== 0) return scoreDiff;
        const distDiff = (a.avgDist ?? Infinity) - (b.avgDist ?? Infinity);
        if (Math.abs(distDiff) > 0.05) return distDiff;
        return (a.tightCount || 0) - (b.tightCount || 0);
      });
  }

  function buildFitSummary(product, currentEval, rankedList, fitPref = "regular") {
    const best = rankedList?.[0];
    if (!currentEval || currentEval.score == null || !best || best.score == null) {
      return "Nhập thêm số đo để chấm điểm chính xác hơn.";
    }
    const prefName = (PREF_META[fitPref]?.label || "Vừa vặn").toLowerCase();
    const allSizes = sizesOf(product?.sizes || {});
    const curIdx = allSizes.indexOf(currentEval.size);
    const bestIdx = allSizes.indexOf(best.size);
    const mainPart = currentEval.parts.find((p) => p.value && ["chest", "waist", "hip"].includes(p.key))
      || currentEval.parts.find((p) => p.value);
    const mainDetail = mainPart?.value
      ? (mainPart.bodyChart && Array.isArray(mainPart.range)
        ? `${mainPart.label.toLowerCase()} chuẩn khoảng ${mainPart.range[0]} đến ${mainPart.range[1]} cm`
        : mainPart.value.delta >= 0
          ? `${mainPart.label.toLowerCase()} dư ${mainPart.value.delta.toFixed(1)} cm`
          : `${mainPart.label.toLowerCase()} nhỏ hơn ${Math.abs(mainPart.value.delta).toFixed(1)} cm`)
      : "";
    const tightParts = currentEval.parts.filter((p) => p.value?.status === "poor" && !["length", "armLength"].includes(p.key));

    if (currentEval.size === best.size) {
      let msg = `Khớp nhất với gu ${prefName} của bạn${mainDetail ? ` (${mainDetail})` : ""}.`;
      const alt = rankedList[1];
      if (alt && alt.score >= 85 && alt.size !== best.size) {
        const altIdx = allSizes.indexOf(alt.size);
        if (altIdx > bestIdx) msg += ` Thích thoải mái hơn có thể xem Size ${alt.size} (${alt.score}%).`;
        else if (altIdx >= 0 && altIdx < bestIdx) msg += ` Thích ôm sát hơn có thể xem Size ${alt.size} (${alt.score}%).`;
      }
      return msg;
    }

    if (tightParts.length) {
      const names = tightParts.map((p) => p.label.toLowerCase()).join(", ");
      return `Size ${currentEval.size} bị chật ở ${names}. Nên lên Size ${best.size} (${best.score}%) để mặc dễ chịu đúng gu ${prefName}.`;
    }

    if (curIdx > bestIdx) {
      return currentEval.score >= 85
        ? `Size ${currentEval.size} vẫn mặc vừa nhưng dáng sẽ thoải mái hơn gu ${prefName}${mainDetail ? ` (${mainDetail})` : ""}. Chọn Size ${best.size} (${best.score}%) sẽ sát gu ${prefName} hơn.`
        : `Size ${currentEval.size} hơi rộng so với gu ${prefName}${mainDetail ? ` (${mainDetail})` : ""}. Nên xuống Size ${best.size} (${best.score}%).`;
    }
    return `Size ${currentEval.size} sẽ ôm sát hơn so với gu ${prefName}${mainDetail ? ` (${mainDetail})` : ""}. Chọn Size ${best.size} (${best.score}%) sẽ cân đối hơn.`;
  }

  function computeArFitScale(product, sizeName, profile) {
    const category = product?.category || guessCategory(product);
    const type = typeOf(category);
    const garment = product?.sizes?.[sizeName] || {};
    const { values, heightCm } = estimateBody(profile);
    const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let fitScaleX = 1.0;
    let fitScaleY = 1.0;
    if (type.kind === "bottom") {
      const refHip = (values.hip || 94) + 8;
      if (Number(garment.hip) > 0) fitScaleX = clampN(Number(garment.hip) / refHip, 0.84, 1.24);
      else if (Number(garment.waist) > 0) fitScaleX = clampN(Number(garment.waist) / ((values.waist || 70) + 4), 0.84, 1.24);
      const refLen = heightCm * type.lengthRatio;
      if (Number(garment.length) > 0 && refLen > 0) fitScaleY = clampN(Number(garment.length) / refLen, 0.8, 1.22);
    } else {
      const baseEase = category === "jacket" ? 22 : category === "shirt" ? 16 : 12;
      const refChest = (values.chest || 86) + baseEase;
      if (Number(garment.chest) > 0) fitScaleX = clampN(Number(garment.chest) / refChest, 0.84, 1.26);
      const refLen = heightCm * type.lengthRatio;
      if (Number(garment.length) > 0 && refLen > 0) fitScaleY = clampN(Number(garment.length) / refLen, 0.78, 1.24);
    }
    return {
      fitScaleX: Math.round(fitScaleX * 1000) / 1000,
      fitScaleY: Math.round(fitScaleY * 1000) / 1000
    };
  }

  function hexNumber(hex, fallback) {
    return /^#?[0-9a-f]{6}$/i.test(String(hex || "")) ? parseInt(String(hex).replace("#", ""), 16) : fallback;
  }

  function build3DParams(product, sizeName, profile, opts = {}) {
    const gender = opts.gender || (profile?.gender === "male" ? "male" : "female");
    const { values, heightCm } = estimateBody(profile, gender);
    const type = typeOf(product.category);
    const style = product.category || "tee";
    const size = product.sizes?.[sizeName] || {};
    const num = (v) => Number(v) || 0;
    const color = hexNumber(product.colorHex, 0x4f9662);

    const garment = {
      kind: type.kind,
      style,
      shoulder: num(size.shoulder),
      chest: num(size.chest),
      waist: num(size.waist),
      hip: num(size.hip),
      length: num(size.length),
      highHip: num(size.highHip),
      bicep: num(size.bicep),
      armLength: num(size.armLength),
      thigh: num(size.thigh),
      sleeve: opts.sleeve ? opts.sleeve : inferSleeve(product.name, style, num(size.armLength))
    };
    if (type.kind !== "bottom" && garment.chest) {
      if (!garment.waist) garment.waist = type.kind === "dress" ? Math.round(garment.chest * 1.04) : garment.chest;
      if (!garment.hip) garment.hip = garment.chest;
    }

    const evalRes = evaluateSize(product, sizeName, profile, opts.fitPref);
    const code = { fit: 1, close: 2, roomy: 3, poor: 4 };
    const map = {};
    for (const p of evalRes.parts) if (p.value?.status) map[p.key] = code[p.value.status] || 1;
    const fb = map.chest || map.waist || map.hip || 1;

    return {
      gender,
      heightCm,
      chest: Math.round(values.chest),
      waist: Math.round(values.waist),
      hip: Math.round(values.hip),
      highHip: Math.round(values.highHip * 10) / 10,
      shoulder: Math.round(values.shoulder * 10) / 10,
      bicep: Math.round(values.bicep * 10) / 10,
      armLength: Math.round(values.armLength * 10) / 10,
      thigh: Math.round(values.thigh * 10) / 10,
      legLength: Math.round(values.legLength * 10) / 10,
      garment,
      fabric: product.fabric || "medium",
      frontImageActive: !!opts.frontImageActive,
      heatmap: {
        enabled: !!opts.heatmap,
        shoulder: map.shoulder || map.chest || fb,
        chest: map.chest || fb,
        waist: map.waist || map.chest || map.hip || fb,
        hip: map.hip || map.highHip || map.waist || fb,
        thigh: map.thigh || map.hip || fb
      },
      bottom: opts.bottom === "skirt" ? "skirt" : "pants",
      bag: !!opts.bag,
      colors: {
        top: type.kind === "bottom" ? 0xefeee8 : color,
        collar: style === "polo" ? color : undefined,
        button: 0xf7f3ee,
        pants: style === "pants" ? color : 0x2b3431,
        skirt: style === "skirt" ? color : 0x8c5e64
      }
    };
  }

  globalThis.SafeFitEngine = {
    LABELS,
    FABRIC_META,
    PREF_META,
    GARMENT_TYPES,
    STATUS,
    typeOf,
    guessCategory,
    parseRange,
    labelFor,
    sizesOf,
    normalizeRowsToSizes,
    parsePastedTable,
    serializeRowsToText,
    estimateBody,
    evaluateSize,
    rankSizes,
    buildFitSummary,
    computeArFitScale,
    build3DParams
  };
})();
