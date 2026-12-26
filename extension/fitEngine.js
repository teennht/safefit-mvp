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
  const COMFORT = {
    chest: [6, 18, 16],
    waist: [4, 12, 16],
    hip: [4, 12, 16],
    highHip: [4, 12, 16],
    shoulder: [0, 5, 8],
    length: [0, 3, 12],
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
      ease: { chest: [10, 26, 16], waist: [8, 22, 16], shoulder: [2, 10, 8], length: [-5, 5, 10], armLength: [-3, 4, 8] },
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
      ease: {},
      sample: [
        { size: "S", shoulder: 42, chest: 94, waist: 90, length: 63 },
        { size: "M", shoulder: 44, chest: 100, waist: 96, length: 65.5 },
        { size: "L", shoulder: 46, chest: 106, waist: 102, length: 68 },
        { size: "XL", shoulder: 48, chest: 112, waist: 108, length: 70.5 }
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

  const HEADER_RULES = [
    [/dài\s*tay|tay\s*áo|sleeve/i, "armLength"],
    [/dài|length/i, "length"],
    [/đáy\s*quần|front\s*rise|\brise\b/i, "rise"],
    [/giàng\s*quần|đũng|inseam|dài\s*trong/i, "inseam"],
    [/vai|shoulder/i, "shoulder"],
    [/bắp\s*tay|bicep/i, "bicep"],
    [/đùi|thigh/i, "thigh"],
    [/rộng\s*thân|ngực|chest|bust/i, "chest"],
    [/eo|waist/i, "waist"],
    [/hông|mông|hip/i, "hip"]
  ];
  const STATUS = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng rãi", poor: "Hơi chật" };
  const LENGTH_STATUS = { fit: "Vừa vặn", close: "Hơi ngắn", roomy: "Hơi dài", poor: "Ngắn" };

  function normalizeSizeLabel(text) {
    const t = String(text || "").trim().toUpperCase().replace(/\s+/g, "");
    return ({ "2XL": "XXL", "XXXL": "3XL", "2XS": "XXS" })[t] || t;
  }

  function parseNumber(text) {
    const clean = String(text ?? "").replace(/,/g, ".");
    const span = clean.match(/(\d+(?:\.\d+)?)\s*[-–~]\s*(\d+(?:\.\d+)?)/);
    if (span) return (Number(span[1]) + Number(span[2])) / 2;
    const one = clean.match(/\d+(?:\.\d+)?/);
    return one ? Number(one[0]) : null;
  }

  function statusLabel(key, status, delta) {
    return (key === "length" || key === "armLength") && (delta < 0 || status === "roomy")
      ? LENGTH_STATUS[status]
      : STATUS[status];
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
        if (k === "size") continue;
        let v = parseNumber(rawVal);
        if (!(v > 0)) continue;
        if (CIRCUMFERENCE_KEYS.includes(k) && (isFlat || v < FLAT_LIMIT[k])) v = Math.round(v * 20) / 10;
        out[k] = v;
      }
      if (Object.keys(out).length) sizes[label] = out;
    }
    return sizes;
  }

  function parsePastedTable(rawText, forceFlat = false) {
    const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const split = (line) => {
      if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
      if (line.includes("|")) return line.split("|").map((c) => c.trim()).filter((c, i, a) => c || (i > 0 && i < a.length - 1));
      if (line.includes(",")) return line.split(",").map((c) => c.trim());
      return line.split(/\s{2,}/).map((c) => c.trim());
    };
    const grid = lines.map(split).filter((r) => r.length >= 2);
    const keyOf = (label) => {
      for (const [re, k] of HEADER_RULES) if (re.test(label)) return k;
      return null;
    };
    const headIdx = grid.findIndex((cells) => cells.slice(1).some((c) => keyOf(c)));
    if (headIdx < 0) return null;
    const headers = grid[headIdx].slice(1).map((label) => ({
      key: keyOf(label),
      flat: forceFlat || /đo\s*phẳng|flat|rộng\s*thân|1\/2|nửa/i.test(label)
    }));
    const rows = [];
    for (const cells of grid.slice(headIdx + 1)) {
      const size = normalizeSizeLabel(cells[0]);
      if (!size || size.length > 6) continue;
      const obj = { size };
      headers.forEach((h, i) => {
        if (!h.key) return;
        let v = parseNumber(cells[i + 1]);
        if (!(v > 0)) return;
        if (CIRCUMFERENCE_KEYS.includes(h.key) && (h.flat || v < FLAT_LIMIT[h.key])) v = Math.round(v * 20) / 10;
        obj[h.key] = v;
      });
      if (Object.keys(obj).length > 1) rows.push(obj);
    }
    return rows.length ? rows : null;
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

  function evaluateSize(product, sizeName, profile, fitPrefOverride = null) {
    const category = product.category || "tee";
    const fabric = product.fabric || "medium";
    const fitPref = fitPrefOverride || profile?.fitPreference || "regular";
    const garment = product.sizes?.[sizeName] || {};
    const { values, estimated, heightCm } = estimateBody(profile);
    const m = profile?.measurements || {};
    const type = typeOf(category);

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
        : { value: Math.round(heightCm * type.lengthRatio), estimated: true }
    };

    const keys = Object.keys(LABELS).filter((k) => Number(garment[k]) > 0 && comfortFor(k, category, fabric, fitPref) !== null);
    const parts = keys.map((key) => {
      const gVal = Number(garment[key]);
      const bVal = targets[key]?.value;
      const comfort = comfortFor(key, category, fabric, fitPref);
      if (!gVal || !bVal || !comfort) return { key, label: labelFor(key, category), value: null, estimated: !!targets[key]?.estimated };
      const delta = gVal - bVal;
      const status = fitStatus(key, delta, category, fabric, fitPref);
      const [lo, hi, tol] = comfort;
      const dist = delta < lo ? lo - delta : delta > hi ? delta - hi : 0;
      const score = Math.max(25, Math.round(100 - Math.min(75, (dist / tol) * 55)));
      return {
        key,
        label: labelFor(key, category),
        garmentValue: gVal,
        bodyValue: Math.round(bVal * 10) / 10,
        estimated: !!targets[key]?.estimated,
        value: { status, score, delta, text: statusLabel(key, status, delta) }
      };
    });

    const scored = parts.filter((p) => p.value);
    const score = scored.length ? Math.round(scored.reduce((s, p) => s + p.value.score, 0) / scored.length) : null;
    const rank = { fit: 0, close: 1, roomy: 2, poor: 3 };
    const worst = scored.reduce((cur, p) => (rank[p.value.status] > rank[cur] ? p.value.status : cur), "fit");
    return { size: sizeName, score, worst, parts };
  }

  function rankSizes(product, profile, fitPrefOverride = null) {
    return sizesOf(product.sizes)
      .map((s) => evaluateSize(product, s, profile, fitPrefOverride))
      .sort((a, b) => (b.score || 0) - (a.score || 0));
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
      sleeve: style === "shirt" ? "long" : "short"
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
    labelFor,
    sizesOf,
    normalizeRowsToSizes,
    parsePastedTable,
    estimateBody,
    evaluateSize,
    rankSizes,
    build3DParams
  };
})();
