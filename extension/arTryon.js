// SafeFit: Bộ ướm thử Camera AR thế hệ mới xử lý 100% trên thiết bị
// Hỗ trợ MediaPipe Pose Landmarker offline, tách nền đa điểm, uốn lưới 6x6 theo dáng,
// vẽ trang phục giải phẫu có tay áo cử động theo khuỷu tay và hòa trộn ánh sáng tự nhiên.

const STATUS_COLORS = {
  fit: "#43a35d",
  close: "#e5a92e",
  roomy: "#6b5ce0",
  poor: "#dc564a"
};

let sharedLandmarkerPromise = null;
let cachedModuleFactory = null;

async function getPoseLandmarker() {
  if (!sharedLandmarkerPromise) {
    sharedLandmarkerPromise = (async () => {
      const bundleUrl = new URL("./libs/mediapipe/vision_bundle.mjs", import.meta.url).href;
      const wasmDir = new URL("./libs/mediapipe/wasm", import.meta.url).href;
      const wasmBinUrl = new URL("./libs/mediapipe/wasm/vision_wasm_internal.wasm", import.meta.url).href;
      const modelUrl = new URL("./libs/mediapipe/pose_landmarker_lite.task", import.meta.url).href;

      const [vision] = await Promise.all([
        import(bundleUrl)
      ]);

      // Lưu lại ModuleFactory đã nạp sẵn từ thẻ <script> để tránh lỗi nạp script crossOrigin trên MV3
      if (!cachedModuleFactory) {
        cachedModuleFactory = globalThis.__SF_MP_FACTORY || globalThis.ModuleFactory || null;
        if (cachedModuleFactory) globalThis.__SF_MP_FACTORY = cachedModuleFactory;
      }

      const buildFileset = async () => {
        if (cachedModuleFactory) {
          globalThis.ModuleFactory = cachedModuleFactory;
          return { wasmLoaderPath: "", wasmBinaryPath: wasmBinUrl };
        }
        return await vision.FilesetResolver.forVisionTasks(wasmDir);
      };

      // Dùng HTMLCanvasElement riêng thay vì OffscreenCanvas mặc định + dùng modelAssetPath (nạp qua MEMFS ổn định hơn buffer)
      const makeOpts = (delegate) => {
        const mpCanvas = document.createElement("canvas");
        mpCanvas.width = 256;
        mpCanvas.height = 256;
        return {
          baseOptions: { modelAssetPath: modelUrl, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.25,
          minPosePresenceConfidence: 0.25,
          minTrackingConfidence: 0.25,
          canvas: mpCanvas
        };
      };

      try {
        return await vision.PoseLandmarker.createFromOptions(await buildFileset(), makeOpts("CPU"));
      } catch (cpuErr) {
        console.warn("[SafeFit Pose] CPU delegate failed, trying GPU:", cpuErr);
        return await vision.PoseLandmarker.createFromOptions(await buildFileset(), makeOpts("GPU"));
      }
    })().catch((err) => {
      console.warn("[SafeFit Pose] Không khởi tạo được nhận diện khung xương:", err);
      sharedLandmarkerPromise = null;
      throw err;
    });
  }
  return sharedLandmarkerPromise;
}

// Chuyển hex sang RGB & tạo sắc độ sáng/tối cho bóng đổ 3D tự nhiên
function hexToRgb(hex) {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [168, 158, 226];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shadeRgb([r, g, b], factor, alpha = 1) {
  const cl = (v) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgba(${cl(r)}, ${cl(g)}, ${cl(b)}, ${alpha})`;
}

// Tách nền ảnh sản phẩm đa điểm (16 mẫu viền ngoài + làm mềm mép + khử viền trắng + cắt sát trang phục)
export function processProductCutout(img, tolerance = 44) {
  const maxDim = 540;
  const nw = img.naturalWidth || img.width || 1;
  const nh = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * scale));
  const h = Math.max(1, Math.round(nh * scale));

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);

  let imgData;
  try {
    imgData = ctx.getImageData(0, 0, w, h);
  } catch {
    return { canvas: null, dominantHex: null };
  }
  const d = imgData.data;

  // Kiểm tra ảnh PNG đã trong suốt sẵn hay chưa
  let transparentEdge = 0;
  const edgeChecks = [
    0, (w - 1) * 4, ((h - 1) * w) * 4, ((h - 1) * w + (w - 1)) * 4,
    Math.floor(w / 2) * 4, ((h - 1) * w + Math.floor(w / 2)) * 4
  ];
  for (const idx of edgeChecks) if (d[idx + 3] < 40) transparentEdge++;

  if (transparentEdge < 4) {
    // Lấy 12 mẫu màu nền quanh toàn bộ 4 viền để xử lý tốt nền studio chuyển sắc nhẹ
    const sampleCoords = [
      [0, 0], [w - 4, 0], [0, h - 4], [w - 4, h - 4],
      [Math.floor(w * 0.25), 0], [Math.floor(w * 0.75), 0],
      [0, Math.floor(h * 0.3)], [w - 4, Math.floor(h * 0.3)],
      [0, Math.floor(h * 0.7)], [w - 4, Math.floor(h * 0.7)],
      [Math.floor(w * 0.25), h - 4], [Math.floor(w * 0.75), h - 4]
    ];
    const rawSeeds = sampleCoords.map(([cx, cy]) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = Math.max(0, cy); y < Math.min(h, cy + 4); y++) {
        for (let x = Math.max(0, cx); x < Math.min(w, cx + 4); x++) {
          const p = (y * w + x) * 4;
          r += d[p]; g += d[p + 1]; b += d[p + 2]; n++;
        }
      }
      return [r / n, g / n, b / n];
    });

    // Giữ các mẫu tương đồng với 4 góc chính (tránh lấy nhầm gấu quần/ống tay chạm mép)
    const cornerAvg = [0, 1, 2, 3].reduce((acc, i) => [acc[0] + rawSeeds[i][0] / 4, acc[1] + rawSeeds[i][1] / 4, acc[2] + rawSeeds[i][2] / 4], [0, 0, 0]);
    const bgSeeds = rawSeeds.filter(([r, g, b], idx) => {
      if (idx < 4) return true;
      const dr = r - cornerAvg[0], dg = g - cornerAvg[1], db = b - cornerAvg[2];
      return dr * dr + dg * dg + db * db < 65 * 65;
    });

    const tolSq = tolerance * tolerance;
    const softSpan = 24;
    const softTolSq = (tolerance + softSpan) * (tolerance + softSpan);
    const minDistSq = (r, g, b) => {
      let best = Infinity;
      for (const [sr, sg, sb] of bgSeeds) {
        const dr = r - sr, dg = g - sg, db = b - sb;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < best) best = dist;
      }
      return best;
    };

    const visited = new Uint8Array(w * h);
    const isBg = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;

    const trySeed = (x, y) => {
      const idx = y * w + x;
      if (visited[idx]) return;
      const p = idx * 4;
      if (minDistSq(d[p], d[p + 1], d[p + 2]) <= tolSq) {
        visited[idx] = 1;
        isBg[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < w; x++) { trySeed(x, 0); trySeed(x, h - 1); }
    for (let y = 0; y < h; y++) { trySeed(0, y); trySeed(w - 1, y); }

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < w ? cur + 1 : -1,
        cy > 0 ? cur - w : -1,
        cy + 1 < h ? cur + w : -1
      ];
      for (const nb of neighbors) {
        if (nb < 0 || visited[nb]) continue;
        visited[nb] = 1;
        const p = nb * 4;
        const dist = minDistSq(d[p], d[p + 1], d[p + 2]);
        if (dist <= tolSq) {
          isBg[nb] = 1;
          queue[tail++] = nb;
        } else if (dist <= softTolSq) {
          const alpha = Math.round(((Math.sqrt(dist) - tolerance) / softSpan) * 255);
          d[p + 3] = Math.min(d[p + 3], Math.max(0, Math.min(255, alpha)));
        }
      }
    }

    for (let i = 0; i < w * h; i++) {
      if (isBg[i]) d[i * 4 + 3] = 0;
    }

    // Khử nhẹ viền sáng thừa sát mép nền (anti-halo)
    const alphaCopy = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) alphaCopy[i] = d[i * 4 + 3];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (alphaCopy[i] === 0) continue;
        const hasBgNeighbor = alphaCopy[i - 1] === 0 || alphaCopy[i + 1] === 0 || alphaCopy[i - w] === 0 || alphaCopy[i + w] === 0;
        if (hasBgNeighbor) {
          d[i * 4 + 3] = Math.round(alphaCopy[i] * 0.65);
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  // Tìm khung bao sát trang phục, nhận diện ảnh có người mẫu, phân tích màu chủ đạo (gồm trắng/đen) & dáng trang phục
  let minX = w, minY = h, maxX = 0, maxY = 0;
  let headRegionPx = 0, headSkinPx = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (d[p + 3] > 60) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        const r = d[p], g = d[p + 1], b = d[p + 2];
        const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
        const isSkin = r > 75 && r > g && g > b * 0.72 && cb >= 77 && cb <= 128 && cr >= 133 && cr <= 176;
        if (y >= h * 0.04 && y <= h * 0.26 && x >= w * 0.32 && x <= w * 0.68) {
          headRegionPx++;
          if (isSkin) headSkinPx++;
        }
      }
    }
  }
  const hasModelPerson = headRegionPx > 60 && (headSkinPx / headRegionPx) > 0.18;

  const bx0 = maxX > minX + 12 ? minX : 0;
  const by0 = maxY > minY + 12 ? minY : 0;
  const bw = Math.max(1, (maxX > minX + 12 ? maxX - minX + 1 : w));
  const bh = Math.max(1, (maxY > minY + 12 ? maxY - minY + 1 : h));

  // Gom cụm màu chủ đạo trong vùng thân trang phục (giữ được cả áo trắng & quần đen nhờ đã tách nền alpha)
  const bins = new Map();
  const sampleX0 = Math.floor(bx0 + bw * 0.22);
  const sampleX1 = Math.ceil(bx0 + bw * 0.78);
  const sampleY0 = Math.floor(by0 + bh * (hasModelPerson ? 0.28 : 0.2));
  const sampleY1 = Math.ceil(by0 + bh * (hasModelPerson ? 0.7 : 0.78));
  for (let y = sampleY0; y < Math.min(h, sampleY1); y++) {
    for (let x = sampleX0; x < Math.min(w, sampleX1); x++) {
      const p = (y * w + x) * 4;
      if (d[p + 3] < 180) continue;
      const r = d[p], g = d[p + 1], b = d[p + 2];
      if (hasModelPerson) {
        const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
        if (r > 75 && r > g && g > b * 0.72 && cb >= 77 && cb <= 128 && cr >= 133 && cr <= 176) continue;
      }
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      let entry = bins.get(key);
      if (!entry) { entry = { n: 0, r: 0, g: 0, b: 0 }; bins.set(key, entry); }
      entry.n++; entry.r += r; entry.g += g; entry.b += b;
    }
  }
  let bestBin = null;
  for (const entry of bins.values()) {
    if (!bestBin || entry.n > bestBin.n) bestBin = entry;
  }

  let dominantHex = null;
  let colorName = null;
  if (bestBin && bestBin.n > 15) {
    const mr = Math.round(bestBin.r / bestBin.n);
    const mg = Math.round(bestBin.g / bestBin.n);
    const mb = Math.round(bestBin.b / bestBin.n);
    const toHex = (v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0");
    dominantHex = `#${toHex(mr)}${toHex(mg)}${toHex(mb)}`;
    colorName = classifyColorName(mr, mg, mb);
  }

  // Phân tích tự động loại trang phục & độ dài tay áo từ hình dáng đã tách nền (cho ảnh sản phẩm trải phẳng)
  let detectedCategory = null;
  let detectedSleeve = null;
  if (!hasModelPerson && bw >= 24 && bh >= 24) {
    const isOpaque = (x, y) => {
      const xi = Math.max(0, Math.min(w - 1, Math.round(x)));
      const yi = Math.max(0, Math.min(h - 1, Math.round(y)));
      return d[(yi * w + xi) * 4 + 3] > 110;
    };
    const rowWidthFrac = (yFrac) => {
      const y = by0 + bh * yFrac;
      let lx = bw, rx = 0;
      for (let x = 0; x < bw; x++) {
        if (isOpaque(bx0 + x, y)) {
          if (x < lx) lx = x;
          if (x > rx) rx = x;
        }
      }
      return rx > lx ? (rx - lx) / bw : 0;
    };
    const regionOpacity = (x0f, x1f, y0f, y1f) => {
      let tot = 0, hit = 0;
      for (let y = by0 + Math.floor(bh * y0f); y < by0 + Math.ceil(bh * y1f); y += 2) {
        for (let x = bx0 + Math.floor(bw * x0f); x < bx0 + Math.ceil(bw * x1f); x += 2) {
          tot++;
          if (isOpaque(x, y)) hit++;
        }
      }
      return tot ? hit / tot : 0;
    };

    const ar = bh / bw;
    const topW = (rowWidthFrac(0.16) + rowWidthFrac(0.24)) / 2;
    const midW = (rowWidthFrac(0.45) + rowWidthFrac(0.55)) / 2;
    const botW = (rowWidthFrac(0.8) + rowWidthFrac(0.88)) / 2;
    const centerGap = regionOpacity(0.46, 0.54, 0.58, 0.92);
    const leftLeg = regionOpacity(0.16, 0.42, 0.58, 0.92);
    const rightLeg = regionOpacity(0.58, 0.84, 0.58, 0.92);

    if (centerGap < 0.26 && leftLeg > 0.34 && rightLeg > 0.34 && ar > 0.85) {
      detectedCategory = "pants";
    } else if (ar >= 1.38 && centerGap > 0.55) {
      detectedCategory = "dress";
    } else if (botW > topW * 1.18 && topW < 0.72 && centerGap > 0.6 && ar >= 0.75) {
      detectedCategory = "skirt";
    } else {
      // Là nhóm áo: kiểm tra độ dài tay áo ở 2 bên rìa ngoài (x < 20% và x > 80%)
      let lowestSleeveY = 0;
      for (let yf = 0.2; yf <= 0.96; yf += 0.04) {
        const outerL = regionOpacity(0.02, 0.18, yf - 0.02, yf + 0.02);
        const outerR = regionOpacity(0.82, 0.98, yf - 0.02, yf + 0.02);
        if (outerL > 0.22 || outerR > 0.22) lowestSleeveY = yf;
      }
      detectedSleeve = lowestSleeveY >= 0.62 ? "long" : "short";

      // Kiểm tra có nẹp cúc / khóa kéo dọc giữa thân hay không (phân biệt áo sơ mi/khoác với áo thun)
      let seamDiff = 0, seamCnt = 0;
      for (let y = by0 + Math.floor(bh * 0.22); y < by0 + Math.floor(bh * 0.8); y += 3) {
        const cx = Math.round(bx0 + bw * 0.5);
        const lx = Math.round(bx0 + bw * 0.38);
        const rx = Math.round(bx0 + bw * 0.62);
        const pc = (y * w + cx) * 4, pl = (y * w + lx) * 4, pr = (y * w + rx) * 4;
        if (d[pc + 3] > 180 && d[pl + 3] > 180 && d[pr + 3] > 180) {
          const lc = d[pc] * 0.299 + d[pc + 1] * 0.587 + d[pc + 2] * 0.114;
          const ls = ((d[pl] + d[pr]) * 0.5) * 0.299 + ((d[pl + 1] + d[pr + 1]) * 0.5) * 0.587 + ((d[pl + 2] + d[pr + 2]) * 0.5) * 0.114;
          seamDiff += Math.abs(lc - ls);
          seamCnt++;
        }
      }
      const avgSeam = seamCnt ? seamDiff / seamCnt : 0;
      if (avgSeam > 18 && detectedSleeve === "long") {
        detectedCategory = ar < 0.92 ? "jacket" : "shirt";
      } else {
        detectedCategory = "tee";
      }
    }
  }

  if (maxX > minX + 12 && maxY > minY + 12) {
    const pad = 4;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);
    const trimmed = document.createElement("canvas");
    trimmed.width = sw;
    trimmed.height = sh;
    trimmed.getContext("2d").drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
    return { canvas: trimmed, dominantHex, colorName, hasModelPerson, detectedCategory, detectedSleeve };
  }

  return { canvas: c, dominantHex, colorName, hasModelPerson, detectedCategory, detectedSleeve };
}

export function classifyColorName(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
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

export function extractDominantColor(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        resolve(processProductCutout(img).dominantHex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Vẽ 1 tam giác ánh xạ affine từ ảnh nguồn (u,v) sang tọa độ khung hình (x,y),
// nới nhẹ 0.65px quanh trọng tâm để khử hoàn toàn khe hở giữa các tam giác lưới.
function drawTexturedTriangle(ctx, img, u0, v0, u1, v1, u2, v2, x0, y0, x1, y1, x2, y2) {
  const denom = (u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1));
  if (Math.abs(denom) < 1e-4) return;

  const cx = (x0 + x1 + x2) / 3;
  const cy = (y0 + y1 + y2) / 3;
  const exp = (x, y) => {
    const dx = x - cx, dy = y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * 0.65, y + (dy / len) * 0.65];
  };
  const [ex0, ey0] = exp(x0, y0);
  const [ex1, ey1] = exp(x1, y1);
  const [ex2, ey2] = exp(x2, y2);

  const m11 = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / denom;
  const m12 = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / denom;
  const m13 = (x0 * (u1 * v2 - u2 * v1) + x1 * (u2 * v0 - u0 * v2) + x2 * (u0 * v1 - u1 * v0)) / denom;
  const m21 = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / denom;
  const m22 = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / denom;
  const m23 = (y0 * (u1 * v2 - u2 * v1) + y1 * (u2 * v0 - u0 * v2) + y2 * (u0 * v1 - u1 * v0)) / denom;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(m11, m21, m12, m22, m13, m23);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

export function createArTryon({ video, canvas, onStatus, onBlocked, onDropImage } = {}) {
  const ctx = canvas.getContext("2d");

  // Buffer 64x48 dùng vừa đo ánh sáng phòng vừa tự động dò mặt/vai thời gian thực khi MediaPipe chưa bắt kịp
  const lightProbe = document.createElement("canvas");
  lightProbe.width = 64;
  lightProbe.height = 48;
  const lightCtx = lightProbe.getContext("2d", { willReadFrequently: true });

  const garmentBuf = document.createElement("canvas");
  const garmentCtx = garmentBuf.getContext("2d");

  let stream = null;
  let rafId = 0;
  let mode = "idle"; // "idle" | "camera" | "sim"
  let product = null;
  let rawGarmentImg = null;
  let cutoutCanvas = null;
  let cutoutHasModel = false;
  let cutoutDominantHex = null;
  let garmentImgUrl = "";
  let removeBg = true;
  let showSkeleton = false; // Mặc định ẩn khung xương để gương thử đồ sạch kiểu Anywear
  let landmarker = null;
  let aiStatus = "idle"; // "idle" | "loading" | "ready" | "fallback"
  let lastVideoTime = -1;
  let lastDetectTs = 0;
  let hasLivePose = false;
  let lowerBodyVisible = false;
  let torsoYaw = 0;
  let frameCounter = 0;
  let ambientLight = 1.0;

  // Lớp phủ trang phục 3D thật (Three.js PBR)
  let ar3d = null;
  let ar3dState = "idle"; // "idle" | "loading" | "ready" | "unavailable"
  let use3dOverlay = true;

  function ensure3dOverlay() {
    if (ar3dState !== "idle") return;
    ar3dState = "loading";
    const url = new URL("./ar3dOverlay.js", import.meta.url).href;
    import(url).then((mod) => {
      ar3d = mod.createAr3dOverlay();
      ar3dState = ar3d ? "ready" : "unavailable";
    }).catch((err) => {
      console.warn("[SafeFit AR 3D] Chuyển về chế độ uốn lưới 2D:", err);
      ar3dState = "unavailable";
    });
  }

  // Độ dịch chuyển do người dùng kéo tay trên khung Camera (theo tỷ lệ khung hình)
  let offsetX = 0;
  let offsetY = 0;

  // Khung xương chuẩn hóa [0..1] đã làm mượt thích ứng (tay thả tự nhiên sát thân, không giơ ngang cứng)
  const pose = {
    head: { x: 0.5, y: 0.22 },
    lShoulder: { x: 0.34, y: 0.38 },
    rShoulder: { x: 0.66, y: 0.38 },
    lElbow: { x: 0.29, y: 0.56 },
    rElbow: { x: 0.71, y: 0.56 },
    lWrist: { x: 0.28, y: 0.72 },
    rWrist: { x: 0.72, y: 0.72 },
    lHip: { x: 0.39, y: 0.66 },
    rHip: { x: 0.61, y: 0.66 },
    lKnee: { x: 0.42, y: 0.86 },
    rKnee: { x: 0.58, y: 0.86 }
  };

  // Bộ lọc làm mượt thích ứng: đứng yên cực êm (không rung), di chuyển nhanh bám kịp ngay
  function smoothPoint(target, nx, ny) {
    const speed = Math.hypot(nx - target.x, ny - target.y);
    const alpha = Math.max(0.16, Math.min(0.54, 0.16 + speed * 3.8));
    target.x += (nx - target.x) * alpha;
    target.y += (ny - target.y) * alpha;
  }

  function ensureVideoDecodable() {
    if (!video) return;
    video.hidden = false;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("muted", "");
    video.style.cssText = "position:absolute;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;";
  }

  function loadProductImage(url) {
    if (!url) {
      garmentImgUrl = "";
      rawGarmentImg = null;
      cutoutCanvas = null;
      cutoutHasModel = false;
      cutoutDominantHex = null;
      return;
    }
    if (url === garmentImgUrl) return;
    garmentImgUrl = url;
    rawGarmentImg = null;
    cutoutCanvas = null;
    cutoutHasModel = false;
    cutoutDominantHex = null;

    const tryLoad = (useCors) => {
      const img = new Image();
      if (useCors) img.crossOrigin = "anonymous";
      img.onload = () => {
        if (url !== garmentImgUrl) return;
        rawGarmentImg = img;
        try {
          const res = processProductCutout(img);
          cutoutCanvas = res.canvas;
          cutoutHasModel = !!res.hasModelPerson;
          cutoutDominantHex = res.dominantHex || null;
        } catch {
          cutoutCanvas = null;
          cutoutHasModel = false;
        }
      };
      img.onerror = () => {
        if (url !== garmentImgUrl) return;
        if (useCors) tryLoad(false);
        else { rawGarmentImg = null; cutoutCanvas = null; cutoutHasModel = false; }
      };
      img.src = url;
    };
    tryLoad(!url.startsWith("data:"));
  }

  function resizeCanvas() {
    const rect = canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect?.width || 380));
    const h = Math.max(360, Math.round(rect?.height || 460));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (garmentBuf.width !== w || garmentBuf.height !== h) {
      garmentBuf.width = w;
      garmentBuf.height = h;
    }
  }

  // Kéo thả trực tiếp trang phục trên khung Camera để tinh chỉnh vị trí
  let dragStart = null;
  canvas.style.cursor = "grab";
  canvas.addEventListener("pointerdown", (e) => {
    if (mode === "idle") return;
    dragStart = { x: e.clientX, y: e.clientY, ox: offsetX, oy: offsetY };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragStart) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    offsetX = Math.max(-0.35, Math.min(0.35, dragStart.ox + (e.clientX - dragStart.x) / rect.width));
    offsetY = Math.max(-0.35, Math.min(0.35, dragStart.oy + (e.clientY - dragStart.y) / rect.height));
  });
  const endCanvasDrag = () => { dragStart = null; canvas.style.cursor = "grab"; };
  canvas.addEventListener("pointerup", endCanvasDrag);
  canvas.addEventListener("pointercancel", endCanvasDrag);

  // Cho phép kéo thả ảnh quần áo thẳng vào khung Camera giống Anywear!
  canvas.addEventListener("dragover", (e) => { e.preventDefault(); });
  canvas.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          loadProductImage(reader.result);
          onDropImage?.(reader.result, file.name);
        }
      };
      reader.readAsDataURL(file);
      return;
    }
    const url = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "";
    if (/^https?:\/\/.+\.(png|jpe?g|webp|avif)/i.test(url.trim())) {
      loadProductImage(url.trim());
      onDropImage?.(url.trim(), "Ảnh kéo thả");
    }
  });

  // Bộ đo ánh sáng phòng + dò tự động khuôn mặt & bờ vai thật (chạy siêu nhẹ < 1ms trên Canvas 64x48,
  // đảm bảo áo LUÔN khớp đúng dưới cổ và trải rộng đúng 2 vai ngay cả khi ngồi sát webcam hoặc MediaPipe bị chặn!)
  function sampleLightAndSilhouette(w, h) {
    if (mode !== "camera" || !video || video.readyState < 2 || !video.videoWidth) {
      ambientLight += (1.0 - ambientLight) * 0.1;
      return;
    }
    try {
      const pw = lightProbe.width, ph = lightProbe.height;
      // Vẽ khung hình đã lật gương & cover-crop giống hệt khung hiển thị chính
      const vw = video.videoWidth, vh = video.videoHeight;
      const sc = Math.max(pw / vw, ph / vh);
      const dw = vw * sc, dh = vh * sc;
      lightCtx.save();
      lightCtx.translate(pw, 0);
      lightCtx.scale(-1, 1);
      lightCtx.drawImage(video, (pw - dw) / 2, (ph - dh) / 2, dw, dh);
      lightCtx.restore();

      const data = lightCtx.getImageData(0, 0, pw, ph).data;

      // 1) Đo ánh sáng trung bình vùng giữa
      let lSum = 0, lCount = 0;
      for (let y = 12; y < 36; y++) {
        for (let x = 16; x < 48; x++) {
          const i = (y * pw + x) * 4;
          lSum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          lCount++;
        }
      }
      const avg = lSum / Math.max(1, lCount) / 255;
      ambientLight += (Math.max(0.72, Math.min(1.16, 0.62 + avg * 0.78)) - ambientLight) * 0.12;

      // 2) Nếu MediaPipe đã bắt được khung xương sống thì không cần dò dự phòng
      if (hasLivePose) return;

      // Dò vùng da khuôn mặt (YCbCr chuẩn da người) ở nửa trên khung hình
      let sx = 0, sy = 0, sCount = 0, maxSkinY = 0, minSkinX = pw, maxSkinX = 0;
      for (let y = 2; y < Math.floor(ph * 0.62); y++) {
        for (let x = 8; x < pw - 8; x++) {
          const i = (y * pw + x) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma > 45 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
            sx += x; sy += y; sCount++;
            if (y > maxSkinY) maxSkinY = y;
            if (x < minSkinX) minSkinX = x;
            if (x > maxSkinX) maxSkinX = x;
          }
        }
      }
      if (sCount < 18) return;

      const faceCx = (sx / sCount) / pw;
      const faceCy = (sy / sCount) / ph;
      const chinY = Math.min(0.62, maxSkinY / ph);
      const faceW = Math.max(0.14, Math.min(0.36, (maxSkinX - minSkinX) / pw));

      // Lấy màu nền đại diện từ 2 góc trên cùng để tách đường viền 2 bên vai
      const bgSamples = [[2, 2], [pw - 3, 2], [2, 10], [pw - 3, 10]].map(([bx, by]) => {
        const i = (by * pw + bx) * 4;
        return [data[i], data[i + 1], data[i + 2]];
      });
      const isForeground = (x, y) => {
        const i = (y * pw + x) * 4;
        let minD = Infinity;
        for (const [br, bg, bb] of bgSamples) {
          const d = (data[i] - br) ** 2 + (data[i + 1] - bg) ** 2 + (data[i + 2] - bb) ** 2;
          if (d < minD) minD = d;
        }
        return minD > 34 * 34;
      };

      // Quét bờ vai trái & phải ở vùng dưới cằm
      const shRow = Math.min(ph - 4, Math.max(10, Math.round((chinY + faceW * 0.42) * ph)));
      const centerCol = Math.round(faceCx * pw);
      let leftEdge = centerCol - Math.round(faceW * pw * 0.9);
      let rightEdge = centerCol + Math.round(faceW * pw * 0.9);
      for (let x = centerCol; x >= 2; x--) {
        if (isForeground(x, shRow)) leftEdge = x;
        else if (centerCol - x > faceW * pw * 0.7) break;
      }
      for (let x = centerCol; x < pw - 2; x++) {
        if (isForeground(x, shRow)) rightEdge = x;
        else if (x - centerCol > faceW * pw * 0.7) break;
      }

      // Chừa biên nhẹ 8% vào khớp xương vai thật
      const rawSpan = Math.max(faceW * 2.1, Math.min(0.76, (rightEdge - leftEdge) / pw));
      const shHalf = rawSpan * 0.44;
      const shY = Math.min(0.72, chinY + faceW * 0.36);
      const midX = Math.max(0.25, Math.min(0.75, faceCx));
      const hipY = shY + shHalf * 2.15;

      smoothPoint(pose.head, midX, faceCy);
      smoothPoint(pose.lShoulder, Math.max(0.06, midX - shHalf), shY);
      smoothPoint(pose.rShoulder, Math.min(0.94, midX + shHalf), shY);
      smoothPoint(pose.lElbow, Math.max(0.03, midX - shHalf * 1.15), shY + shHalf * 1.15);
      smoothPoint(pose.rElbow, Math.min(0.97, midX + shHalf * 1.15), shY + shHalf * 1.15);
      smoothPoint(pose.lWrist, Math.max(0.02, midX - shHalf * 1.18), shY + shHalf * 2.05);
      smoothPoint(pose.rWrist, Math.min(0.98, midX + shHalf * 1.18), shY + shHalf * 2.05);
      smoothPoint(pose.lHip, midX - shHalf * 0.82, hipY);
      smoothPoint(pose.rHip, midX + shHalf * 0.82, hipY);
      smoothPoint(pose.lKnee, midX - shHalf * 0.72, hipY + shHalf * 1.6);
      smoothPoint(pose.rKnee, midX + shHalf * 0.72, hipY + shHalf * 1.6);
    } catch { /* giữ giá trị trước */ }
  }

  function updatePoseFromMediaPipe() {
    if (!landmarker || !video || video.readyState < 2 || !video.videoWidth) return;
    if (video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    try {
      const nowMs = Math.max(lastDetectTs + 1, Math.round(performance.now()));
      lastDetectTs = nowMs;
      const result = landmarker.detectForVideo(video, nowMs);
      const lm = result?.landmarks?.[0];
      if (!lm || lm.length < 25) {
        hasLivePose = false;
        return;
      }
      hasLivePose = true;

      // Ước tính góc xoay 3D trái/phải của thân người từ worldLandmarks (nếu có)
      const wlm = result?.worldLandmarks?.[0];
      if (wlm && wlm.length > 12) {
        const dz = (wlm[12].z ?? 0) - (wlm[11].z ?? 0);
        const dx = Math.abs((wlm[11].x ?? 0) - (wlm[12].x ?? 0)) + 0.08;
        const targetYaw = Math.max(-0.58, Math.min(0.58, Math.atan2(dz, dx) * 0.85));
        torsoYaw += (targetYaw - torsoYaw) * 0.22;
      } else {
        torsoYaw *= 0.9;
      }

      const w = canvas.width, h = canvas.height;
      const vw = video.videoWidth, vh = video.videoHeight;
      const coverScale = Math.max(w / vw, h / vh);
      const dw = vw * coverScale, dh = vh * coverScale;
      const padX = (dw - w) / 2;
      const padY = (dh - h) / 2;
      const mapPt = (p) => ({
        x: ((1 - p.x) * dw - padX) / w,
        y: (p.y * dh - padY) / h
      });

      const head = mapPt(lm[0]);
      const lSh = mapPt(lm[12]);
      const rSh = mapPt(lm[11]);
      const lEl = mapPt(lm[14]);
      const rEl = mapPt(lm[13]);
      const lWr = mapPt(lm[16]);
      const rWr = mapPt(lm[15]);
      const lHi = mapPt(lm[24]);
      const rHi = mapPt(lm[23]);
      const lKn = lm[26] ? mapPt(lm[26]) : { x: lHi.x, y: lHi.y + 0.3 };
      const rKn = lm[25] ? mapPt(lm[25]) : { x: rHi.x, y: rHi.y + 0.3 };

      smoothPoint(pose.head, head.x, head.y);
      smoothPoint(pose.lShoulder, lSh.x, lSh.y);
      smoothPoint(pose.rShoulder, rSh.x, rSh.y);

      const shSpan = Math.max(0.14, Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y));
      const lElVis = (lm[14]?.visibility ?? 0) > 0.35 && lEl.y < 1.15;
      const rElVis = (lm[13]?.visibility ?? 0) > 0.35 && rEl.y < 1.15;
      if (lElVis) smoothPoint(pose.lElbow, lEl.x, lEl.y);
      else smoothPoint(pose.lElbow, lSh.x - shSpan * 0.16, lSh.y + shSpan * 0.62);
      if (rElVis) smoothPoint(pose.rElbow, rEl.x, rEl.y);
      else smoothPoint(pose.rElbow, rSh.x + shSpan * 0.16, rSh.y + shSpan * 0.62);

      const lWrVis = (lm[16]?.visibility ?? 0) > 0.35 && lWr.y < 1.2;
      const rWrVis = (lm[15]?.visibility ?? 0) > 0.35 && rWr.y < 1.2;
      if (lWrVis) smoothPoint(pose.lWrist, lWr.x, lWr.y);
      else smoothPoint(pose.lWrist, pose.lElbow.x - shSpan * 0.06, pose.lElbow.y + shSpan * 0.55);
      if (rWrVis) smoothPoint(pose.rWrist, rWr.x, rWr.y);
      else smoothPoint(pose.rWrist, pose.rElbow.x + shSpan * 0.06, pose.rElbow.y + shSpan * 0.55);

      // Khi ngồi gần webcam laptop (hông nằm dưới mép dưới khung hình), tự nội suy thân theo bề rộng vai thật
      const hipVisible = (lm[23]?.visibility ?? 0) > 0.35 && (lm[24]?.visibility ?? 0) > 0.35 && lHi.y < 1.08 && rHi.y < 1.08;
      lowerBodyVisible = hipVisible;
      if (hipVisible) {
        smoothPoint(pose.lHip, lHi.x, lHi.y);
        smoothPoint(pose.rHip, rHi.x, rHi.y);
      } else {
        const midX = (lSh.x + rSh.x) / 2;
        const hipY = (lSh.y + rSh.y) / 2 + shSpan * 1.12;
        smoothPoint(pose.lHip, midX - shSpan * 0.42, hipY);
        smoothPoint(pose.rHip, midX + shSpan * 0.42, hipY);
      }

      const kneeVisible = (lm[25]?.visibility ?? 0) > 0.35 && (lm[26]?.visibility ?? 0) > 0.35 && lKn.y < 1.25 && rKn.y < 1.25;
      if (kneeVisible) {
        smoothPoint(pose.lKnee, lKn.x, lKn.y);
        smoothPoint(pose.rKnee, rKn.x, rKn.y);
      } else {
        smoothPoint(pose.lKnee, pose.lHip.x + shSpan * 0.04, pose.lHip.y + shSpan * 0.95);
        smoothPoint(pose.rKnee, pose.rHip.x - shSpan * 0.04, pose.rHip.y + shSpan * 0.95);
      }
    } catch (err) {
      console.warn("[SafeFit Pose] Frame error:", err);
    }
  }

  function getScreenLandmarks(w, h, t) {
    const breathe = mode === "sim" ? Math.sin(t * 0.0022) * 0.004 : 0;
    const sway = mode === "sim" ? Math.sin(t * 0.0014) * 0.009 : 0;
    const armWave = mode === "sim" ? Math.sin(t * 0.0018) * 0.008 : 0;
    const ox = offsetX * w;
    const oy = offsetY * h;
    const toPx = (pt, ax = 0, ay = 0) => ({ x: (pt.x + sway + ax) * w, y: (pt.y + breathe + ay) * h });

    const head = toPx(pose.head);
    const lShoulder = toPx(pose.lShoulder);
    const rShoulder = toPx(pose.rShoulder);
    const lElbow = toPx(pose.lElbow, -armWave, 0);
    const rElbow = toPx(pose.rElbow, armWave, 0);
    const lWrist = toPx(pose.lWrist, -armWave * 1.4, 0);
    const rWrist = toPx(pose.rWrist, armWave * 1.4, 0);
    const lHip = toPx(pose.lHip);
    const rHip = toPx(pose.rHip);
    const lKnee = toPx(pose.lKnee);
    const rKnee = toPx(pose.rKnee);

    const cx = (lShoulder.x + rShoulder.x) / 2;
    const sy = (lShoulder.y + rShoulder.y) / 2;
    const hy = (lHip.y + rHip.y) / 2;
    const wy = sy + (hy - sy) * 0.64;
    const sw = Math.max(32, Math.hypot(rShoulder.x - lShoulder.x, rShoulder.y - lShoulder.y) / 2);
    const tilt = Math.atan2(rShoulder.y - lShoulder.y, rShoulder.x - lShoulder.x);

    return {
      head, lShoulder, rShoulder, lElbow, rElbow, lWrist, rWrist, lHip, rHip, lKnee, rKnee,
      lWaist: { x: lShoulder.x + (lHip.x - lShoulder.x) * 0.64 + sw * 0.07, y: wy },
      rWaist: { x: rShoulder.x + (rHip.x - rShoulder.x) * 0.64 - sw * 0.07, y: wy },
      neck: { x: cx, y: sy - sw * 0.16 },
      cx, sw, sy, wy, hy, ky: (lKnee.y + rKnee.y) / 2, tilt, ox, oy
    };
  }

  // Nền phòng gương studio hiện đại cho chế độ Dáng mẫu (sạch, tinh tế kiểu Anywear)
  function drawSimBackground(w, h, lm) {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, 18, w * 0.5, h * 0.45, Math.max(w, h) * 0.78);
    bg.addColorStop(0, "#2a2838");
    bg.addColorStop(0.55, "#1b1a25");
    bg.addColorStop(1, "#121118");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Ánh sáng phản chiếu mềm dưới chân
    const floorGlow = ctx.createRadialGradient(lm.cx, lm.ky + h * 0.1, 6, lm.cx, lm.ky + h * 0.1, w * 0.38);
    floorGlow.addColorStop(0, "rgba(221, 214, 250, 0.16)");
    floorGlow.addColorStop(1, "rgba(221, 214, 250, 0)");
    ctx.fillStyle = floorGlow;
    ctx.fillRect(0, lm.ky - 20, w, h - lm.ky + 40);

    // Dáng người mẫu mượt có đầu, cổ, cánh tay, thân và chân (tỷ lệ giải phẫu chuẩn)
    const u = Math.min(w, h);
    const bodyGrad = ctx.createLinearGradient(lm.cx - lm.sw * 1.4, lm.sy, lm.cx + lm.sw * 1.4, lm.sy);
    bodyGrad.addColorStop(0, "rgba(218, 212, 232, 0.18)");
    bodyGrad.addColorStop(0.45, "rgba(245, 242, 252, 0.28)");
    bodyGrad.addColorStop(1, "rgba(196, 190, 214, 0.16)");
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = bodyGrad;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Cánh tay trái & phải
    ctx.lineWidth = Math.max(12, lm.sw * 0.34);
    ctx.beginPath(); ctx.moveTo(lm.lShoulder.x, lm.lShoulder.y + 4); ctx.quadraticCurveTo(lm.lElbow.x, lm.lElbow.y, lm.lWrist.x, lm.lWrist.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(lm.rShoulder.x, lm.rShoulder.y + 4); ctx.quadraticCurveTo(lm.rElbow.x, lm.rElbow.y, lm.rWrist.x, lm.rWrist.y); ctx.stroke();

    // Đùi & chân trái phải
    ctx.lineWidth = Math.max(16, lm.sw * 0.44);
    ctx.beginPath(); ctx.moveTo(lm.lHip.x + lm.sw * 0.12, lm.lHip.y); ctx.lineTo(lm.lKnee.x, lm.lKnee.y + h * 0.08); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(lm.rHip.x - lm.sw * 0.12, lm.rHip.y); ctx.lineTo(lm.rKnee.x, lm.rKnee.y + h * 0.08); ctx.stroke();

    // Cổ
    ctx.lineWidth = Math.max(14, lm.sw * 0.36);
    ctx.beginPath(); ctx.moveTo(lm.cx, lm.head.y + u * 0.05); ctx.lineTo(lm.cx, lm.sy + 4); ctx.stroke();

    // Đầu
    ctx.beginPath();
    ctx.ellipse(lm.head.x, lm.head.y, u * 0.064, u * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();

    // Thân người bo cong mềm mại
    ctx.beginPath();
    ctx.moveTo(lm.lShoulder.x, lm.lShoulder.y);
    ctx.quadraticCurveTo(lm.cx, lm.sy - 6, lm.rShoulder.x, lm.rShoulder.y);
    ctx.quadraticCurveTo(lm.rWaist.x + 3, lm.wy, lm.rHip.x, lm.rHip.y);
    ctx.quadraticCurveTo(lm.cx, lm.hy + 12, lm.lHip.x, lm.lHip.y);
    ctx.quadraticCurveTo(lm.lWaist.x - 3, lm.wy, lm.lShoulder.x, lm.lShoulder.y);
    ctx.closePath();
    ctx.fill();
  }

  // Vẽ ảnh sản phẩm thật bằng lưới tam giác 6x6 uốn theo vai, eo, hông, tay + hòa trộn ánh sáng 3D
  function drawWarpedImageMesh(gCtx, sourceImg, w, h, lm, cat, scale) {
    const iw = sourceImg.naturalWidth || sourceImg.width || 1;
    const ih = sourceImg.naturalHeight || sourceImg.height || 1;
    const isBottom = cat === "pants" || cat === "skirt";
    const isDress = cat === "dress";

    const torsoH = Math.max(60, lm.hy - lm.sy);
    const ox = lm.ox, oy = lm.oy;

    // Tính khung biên ngang theo từng tầng cơ thể (vai -> ngực -> eo -> hông -> gấu)
    const shHalf = lm.sw * (isBottom ? 0.96 : 1.32) * scale;
    const midHalf = lm.sw * (isBottom ? 1.06 : 1.24) * scale;
    const hipHalf = lm.sw * (isDress ? 1.42 : isBottom ? 1.15 : 1.16) * scale;

    const naturalH = (shHalf * 2) * (ih / iw);
    const targetH = torsoH * (isDress ? 1.92 : isBottom ? 1.62 : 1.26) * scale;
    const totalH = Math.max(targetH * 0.82, Math.min(targetH * 1.28, naturalH));

    // Dịch chuyển nhẹ mép tay áo theo vị trí khuỷu tay thật của người dùng
    const lArmPullX = (lm.lElbow.x - (lm.lShoulder.x - lm.sw * 0.25)) * 0.24;
    const rArmPullX = (lm.rElbow.x - (lm.rShoulder.x + lm.sw * 0.25)) * 0.24;
    const lArmPullY = (lm.lElbow.y - (lm.lShoulder.y + torsoH * 0.5)) * 0.14;
    const rArmPullY = (lm.rElbow.y - (lm.rShoulder.y + torsoH * 0.5)) * 0.14;

    const topCenterX = (isBottom ? (lm.lWaist.x + lm.rWaist.x) / 2 : lm.cx) + ox;
    const topCenterY = (isBottom ? lm.wy - torsoH * 0.08 : lm.sy - torsoH * 0.14) + oy;
    const botCenterX = (isBottom ? (lm.lKnee.x + lm.rKnee.x) / 2 : (lm.lHip.x + lm.rHip.x) / 2) + ox;
    const tilt = Math.max(-0.34, Math.min(0.34, lm.tilt));
    const cosT = Math.cos(tilt), sinT = Math.sin(tilt);

    const COLS = 6, ROWS = 6;
    const gx = [];
    const gy = [];

    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS;
      gx[r] = [];
      gy[r] = [];

      // Đường cong bề rộng theo tầng cơ thể
      let halfW;
      if (v < 0.45) {
        const k = v / 0.45;
        halfW = shHalf * (1 - k) + midHalf * k;
      } else {
        const k = (v - 0.45) / 0.55;
        halfW = midHalf * (1 - k) + hipHalf * k;
      }

      const rowCx = topCenterX * (1 - v) + botCenterX * v;
      const rowCy = topCenterY + v * totalH;

      for (let c = 0; c <= COLS; c++) {
        const u = c / COLS;
        const normX = (u - 0.5) * 2; // [-1 .. +1]
        // Độ phồng 3D phần ngực và võng nhẹ cổ áo ở hàng trên cùng
        const collarDip = (!isBottom && r === 0) ? (1 - normX * normX) * torsoH * 0.09 : 0;
        const hemCurve = (r === ROWS) ? (1 - normX * normX) * torsoH * 0.045 : 0;

        // Kéo phần ngoài của hàng trên/giữa theo chuyển động tay áo
        const armWeight = (!isBottom && v < 0.65) ? Math.pow(Math.abs(normX), 1.8) * (1 - v / 0.65) : 0;
        const armDx = normX < 0 ? lArmPullX * armWeight : rArmPullX * armWeight;
        const armDy = normX < 0 ? lArmPullY * armWeight : rArmPullY * armWeight;

        const lx = normX * halfW;
        const ly = collarDip + hemCurve;
        // Xoay theo độ nghiêng vai
        gx[r][c] = rowCx + lx * cosT - ly * sinT + armDx;
        gy[r][c] = rowCy + lx * sinT + ly * cosT + armDy;
      }
    }

    // Vẽ toàn bộ 72 tam giác lưới
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const u0 = (c / COLS) * iw, u1 = ((c + 1) / COLS) * iw;
        const v0 = (r / ROWS) * ih, v1 = ((r + 1) / ROWS) * ih;
        drawTexturedTriangle(gCtx, sourceImg, u0, v0, u1, v0, u1, v1, gx[r][c], gy[r][c], gx[r][c + 1], gy[r][c + 1], gx[r + 1][c + 1], gy[r + 1][c + 1]);
        drawTexturedTriangle(gCtx, sourceImg, u0, v0, u1, v1, u0, v1, gx[r][c], gy[r][c], gx[r + 1][c + 1], gy[r + 1][c + 1], gx[r + 1][c], gy[r + 1][c]);
      }
    }

    // Tạo hiệu ứng khối 3D + hòa trộn ánh sáng môi trường ngay trên phần ảnh đã cắt (source-atop)
    gCtx.save();
    gCtx.globalCompositeOperation = "source-atop";
    const cyl = gCtx.createLinearGradient(topCenterX - shHalf, topCenterY, topCenterX + shHalf, topCenterY);
    cyl.addColorStop(0, "rgba(18, 16, 26, 0.24)");
    cyl.addColorStop(0.24, "rgba(255, 255, 255, 0.06)");
    cyl.addColorStop(0.5, "rgba(255, 255, 255, 0.11)");
    cyl.addColorStop(0.76, "rgba(255, 255, 255, 0.04)");
    cyl.addColorStop(1, "rgba(18, 16, 26, 0.26)");
    gCtx.fillStyle = cyl;
    gCtx.fillRect(0, 0, w, h);

    // Điều chỉnh sáng tối theo ánh sáng phòng thật của webcam
    if (ambientLight < 0.98) {
      gCtx.fillStyle = `rgba(12, 12, 18, ${Math.min(0.32, (1 - ambientLight) * 0.9)})`;
      gCtx.fillRect(0, 0, w, h);
    }
    gCtx.restore();
  }

  // Vẽ trang phục 2.5D giải phẫu khi chưa có ảnh sản phẩm: có cổ áo, tay áo cử động theo khuỷu tay,
  // nếp gấp vải, cúc áo/đường ly và đổ bóng khối trụ (TUYỆT ĐỐI không còn là khối hình vuông!)
  function drawTailoredGarment(gCtx, w, h, lm, cat, scale, hexColor) {
    const rgb = hexToRgb(hexColor);
    const L = ambientLight;
    const ox = lm.ox, oy = lm.oy;
    const torsoH = Math.max(60, lm.hy - lm.sy);
    const sw = lm.sw * scale;

    const pt = (p, dx = 0, dy = 0) => ({ x: p.x + ox + dx, y: p.y + oy + dy });
    const lSh = pt(lm.lShoulder, -sw * 0.14, -torsoH * 0.05);
    const rSh = pt(lm.rShoulder, sw * 0.14, -torsoH * 0.05);
    const lWa = pt(lm.lWaist, -sw * 0.16, 0);
    const rWa = pt(lm.rWaist, sw * 0.16, 0);
    const lHi = pt(lm.lHip, -sw * 0.2, torsoH * 0.12);
    const rHi = pt(lm.rHip, sw * 0.2, torsoH * 0.12);
    const lEl = pt(lm.lElbow);
    const rEl = pt(lm.rElbow);
    const lWr = pt(lm.lWrist);
    const rWr = pt(lm.rWrist);
    const lKn = pt(lm.lKnee);
    const rKn = pt(lm.rKnee);
    const neckX = lm.cx + ox;
    const neckY = lm.sy + oy - torsoH * 0.04;

    const cylGrad = (xL, xR) => {
      const g = gCtx.createLinearGradient(xL, neckY, xR, neckY);
      g.addColorStop(0, shadeRgb(rgb, 0.72 * L));
      g.addColorStop(0.22, shadeRgb(rgb, 0.98 * L));
      g.addColorStop(0.48, shadeRgb(rgb, 1.1 * L));
      g.addColorStop(0.76, shadeRgb(rgb, 0.94 * L));
      g.addColorStop(1, shadeRgb(rgb, 0.68 * L));
      return g;
    };

    // Hàm vẽ 1 ống tay áo uốn theo khớp vai -> khuỷu -> cổ tay
    const drawSleeve = (p0, p1, p2, isLong, w0, w1, w2) => {
      const end = isLong ? p2 : { x: p0.x + (p1.x - p0.x) * 0.72, y: p0.y + (p1.y - p0.y) * 0.72 };
      const mid = isLong ? p1 : { x: (p0.x + end.x) / 2, y: (p0.y + end.y) / 2 };
      const perp = (a, b, r) => {
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        return { x: (-dy / len) * r, y: (dx / len) * r };
      };
      const n0 = perp(p0, mid, w0);
      const n1 = perp(p0, end, w1);
      const n2 = perp(mid, end, w2);

      gCtx.fillStyle = cylGrad(Math.min(p0.x, end.x) - w0, Math.max(p0.x, end.x) + w0);
      gCtx.beginPath();
      gCtx.moveTo(p0.x + n0.x, p0.y + n0.y);
      gCtx.quadraticCurveTo(mid.x + n1.x, mid.y + n1.y, end.x + n2.x, end.y + n2.y);
      gCtx.lineTo(end.x - n2.x, end.y - n2.y);
      gCtx.quadraticCurveTo(mid.x - n1.x, mid.y - n1.y, p0.x - n0.x, p0.y - n0.y);
      gCtx.closePath();
      gCtx.fill();

      // Đường viền gấu tay áo
      gCtx.strokeStyle = shadeRgb(rgb, 0.56 * L, 0.6);
      gCtx.lineWidth = 1.6;
      gCtx.beginPath();
      gCtx.moveTo(end.x + n2.x, end.y + n2.y);
      gCtx.lineTo(end.x - n2.x, end.y - n2.y);
      gCtx.stroke();
    };

    if (cat === "pants") {
      const waistL = pt(lm.lWaist, -sw * 0.08, -torsoH * 0.05);
      const waistR = pt(lm.rWaist, sw * 0.08, -torsoH * 0.05);
      const crotch = { x: (lm.lHip.x + lm.rHip.x) / 2 + ox, y: lm.hy + oy + torsoH * 0.14 };
      const lAnk = { x: lKn.x - sw * 0.06, y: lKn.y + torsoH * 0.56 * scale };
      const rAnk = { x: rKn.x + sw * 0.06, y: rKn.y + torsoH * 0.56 * scale };
      const legW = sw * 0.34;

      gCtx.fillStyle = cylGrad(waistL.x - legW, waistR.x + legW);
      gCtx.beginPath();
      gCtx.moveTo(waistL.x, waistL.y);
      gCtx.lineTo(waistR.x, waistR.y);
      gCtx.quadraticCurveTo(rHi.x + sw * 0.06, rHi.y, rKn.x + legW, rKn.y);
      gCtx.lineTo(rAnk.x + legW * 0.88, rAnk.y);
      gCtx.lineTo(rAnk.x - legW * 0.72, rAnk.y);
      gCtx.lineTo(rKn.x - legW * 0.68, rKn.y);
      gCtx.quadraticCurveTo(crotch.x + 4, crotch.y, crotch.x, crotch.y);
      gCtx.quadraticCurveTo(crotch.x - 4, crotch.y, lKn.x + legW * 0.68, lKn.y);
      gCtx.lineTo(lAnk.x + legW * 0.72, lAnk.y);
      gCtx.lineTo(lAnk.x - legW * 0.88, lAnk.y);
      gCtx.lineTo(lKn.x - legW, lKn.y);
      gCtx.quadraticCurveTo(lHi.x - sw * 0.06, lHi.y, waistL.x, waistL.y);
      gCtx.closePath();
      gCtx.fill();

      // Cạp quần + đường ly giữa ống
      gCtx.fillStyle = shadeRgb(rgb, 0.82 * L);
      gCtx.fillRect(waistL.x, waistL.y, waistR.x - waistL.x, Math.max(8, torsoH * 0.1));
      gCtx.strokeStyle = shadeRgb(rgb, 1.22 * L, 0.35);
      gCtx.lineWidth = 1.6;
      gCtx.beginPath(); gCtx.moveTo((waistL.x + crotch.x) / 2, waistL.y + 12); gCtx.lineTo(lAnk.x, lAnk.y - 4); gCtx.stroke();
      gCtx.beginPath(); gCtx.moveTo((waistR.x + crotch.x) / 2, waistR.y + 12); gCtx.lineTo(rAnk.x, rAnk.y - 4); gCtx.stroke();
      return;
    }

    if (cat === "skirt") {
      const waistL = pt(lm.lWaist, -sw * 0.06, -torsoH * 0.05);
      const waistR = pt(lm.rWaist, sw * 0.06, -torsoH * 0.05);
      const hemY = lm.ky + oy + torsoH * 0.25 * scale;
      const hemL = lm.lKnee.x + ox - sw * 0.45;
      const hemR = lm.rKnee.x + ox + sw * 0.45;

      gCtx.fillStyle = cylGrad(hemL, hemR);
      gCtx.beginPath();
      gCtx.moveTo(waistL.x, waistL.y);
      gCtx.lineTo(waistR.x, waistR.y);
      gCtx.quadraticCurveTo(rHi.x + sw * 0.16, rHi.y, hemR, hemY);
      gCtx.quadraticCurveTo(neckX, hemY + 12, hemL, hemY);
      gCtx.quadraticCurveTo(lHi.x - sw * 0.16, lHi.y, waistL.x, waistL.y);
      gCtx.closePath();
      gCtx.fill();

      // Nếp rủ mềm trên chân váy
      for (const f of [-0.45, -0.15, 0.15, 0.45]) {
        const tx = neckX + f * (waistR.x - waistL.x) * 0.8;
        const bx = neckX + f * (hemR - hemL) * 0.82;
        gCtx.strokeStyle = f > 0 ? shadeRgb(rgb, 0.72 * L, 0.34) : shadeRgb(rgb, 1.18 * L, 0.28);
        gCtx.lineWidth = 2.2;
        gCtx.beginPath(); gCtx.moveTo(tx, waistL.y + 8); gCtx.quadraticCurveTo((tx + bx) / 2, lm.hy + oy, bx, hemY + 2); gCtx.stroke();
      }
      gCtx.fillStyle = shadeRgb(rgb, 0.8 * L);
      gCtx.fillRect(waistL.x, waistL.y, waistR.x - waistL.x, Math.max(7, torsoH * 0.09));
      return;
    }

    // Áo sơ mi / Polo / Thun / Đầm liền
    const isDress = cat === "dress";
    const isShirt = cat === "shirt";
    const isPolo = cat === "polo";

    // Vẽ tay áo cử động trước (riêng đầm sát nách không vẽ tay dài)
    if (!isDress) {
      const shW = Math.max(13, sw * (isShirt ? 0.3 : 0.28));
      drawSleeve(lSh, lEl, lWr, isShirt, shW, shW * 0.85, shW * (isShirt ? 0.65 : 0.82));
      drawSleeve(rSh, rEl, rWr, isShirt, shW, shW * 0.85, shW * (isShirt ? 0.65 : 0.82));
    }

    // Thân áo / Đầm
    const hemY = isDress ? (lm.ky + oy + torsoH * 0.28 * scale) : (lm.hy + oy + torsoH * 0.22 * scale);
    const hemHalf = isDress ? sw * 1.48 : sw * 1.04;
    const hemL = { x: (lm.lHip.x + lm.rHip.x) / 2 + ox - hemHalf, y: hemY };
    const hemR = { x: (lm.lHip.x + lm.rHip.x) / 2 + ox + hemHalf, y: hemY };

    const neckHalf = sw * (isDress ? 0.42 : 0.34);
    const neckDepth = torsoH * (isDress ? 0.22 : isShirt || isPolo ? 0.16 : 0.14);

    gCtx.fillStyle = cylGrad(Math.min(lSh.x, hemL.x), Math.max(rSh.x, hemR.x));
    gCtx.beginPath();
    gCtx.moveTo(neckX - neckHalf, neckY);
    gCtx.quadraticCurveTo(neckX, neckY + neckDepth, neckX + neckHalf, neckY);
    gCtx.lineTo(rSh.x, rSh.y);
    gCtx.quadraticCurveTo(rWa.x + (isDress ? -sw * 0.05 : sw * 0.04), rWa.y, hemR.x, hemR.y);
    gCtx.quadraticCurveTo(neckX, hemY + (isDress ? 14 : 9), hemL.x, hemL.y);
    gCtx.quadraticCurveTo(lWa.x - (isDress ? -sw * 0.05 : sw * 0.04), lWa.y, lSh.x, lSh.y);
    gCtx.closePath();
    gCtx.fill();

    // Đường viền tinh tế + nếp vải 3D
    gCtx.strokeStyle = shadeRgb(rgb, 0.62 * L, 0.42);
    gCtx.lineWidth = 1.4;
    gCtx.stroke();

    // Nếp rủ nhẹ theo dáng
    for (const f of [-0.42, 0.42]) {
      gCtx.strokeStyle = shadeRgb(rgb, 0.72 * L, 0.22);
      gCtx.lineWidth = 2;
      gCtx.beginPath();
      gCtx.moveTo(neckX + f * sw * 0.7, neckY + torsoH * 0.28);
      gCtx.quadraticCurveTo(neckX + f * sw * 0.78, lm.wy + oy, neckX + f * hemHalf * 0.68, hemY - 6);
      gCtx.stroke();
    }

    // Chi tiết cổ áo riêng theo từng loại trang phục
    if (isShirt || isPolo) {
      // Hai lá cổ bẻ
      gCtx.fillStyle = shadeRgb(rgb, 1.06 * L);
      gCtx.strokeStyle = shadeRgb(rgb, 0.58 * L, 0.55);
      gCtx.lineWidth = 1.2;
      // Lá trái
      gCtx.beginPath();
      gCtx.moveTo(neckX - neckHalf, neckY);
      gCtx.lineTo(neckX, neckY + neckDepth * 0.95);
      gCtx.lineTo(neckX - neckHalf * 0.72, neckY + neckDepth * 1.45);
      gCtx.lineTo(neckX - neckHalf * 1.08, neckY + neckDepth * 0.55);
      gCtx.closePath();
      gCtx.fill(); gCtx.stroke();
      // Lá phải
      gCtx.beginPath();
      gCtx.moveTo(neckX + neckHalf, neckY);
      gCtx.lineTo(neckX, neckY + neckDepth * 0.95);
      gCtx.lineTo(neckX + neckHalf * 0.72, neckY + neckDepth * 1.45);
      gCtx.lineTo(neckX + neckHalf * 1.08, neckY + neckDepth * 0.55);
      gCtx.closePath();
      gCtx.fill(); gCtx.stroke();

      // Nẹp nút dọc thân áo
      const placketEnd = isShirt ? hemY - 6 : neckY + torsoH * 0.46;
      gCtx.strokeStyle = shadeRgb(rgb, 0.64 * L, 0.45);
      gCtx.lineWidth = 1.2;
      gCtx.beginPath(); gCtx.moveTo(neckX, neckY + neckDepth); gCtx.lineTo(neckX, placketEnd); gCtx.stroke();

      const btnCount = isShirt ? 5 : 2;
      gCtx.fillStyle = "rgba(255, 252, 245, 0.85)";
      for (let i = 0; i < btnCount; i++) {
        const by = neckY + neckDepth + 14 + i * ((placketEnd - (neckY + neckDepth + 18)) / Math.max(1, btnCount - 1));
        gCtx.beginPath(); gCtx.arc(neckX, by, 2.2, 0, Math.PI * 2); gCtx.fill();
      }
    } else {
      // Bo cổ tròn mượt cho áo thun & đầm
      gCtx.strokeStyle = shadeRgb(rgb, 0.66 * L, 0.65);
      gCtx.lineWidth = 2.6;
      gCtx.beginPath();
      gCtx.moveTo(neckX - neckHalf, neckY);
      gCtx.quadraticCurveTo(neckX, neckY + neckDepth, neckX + neckHalf, neckY);
      gCtx.stroke();
    }
  }

  function drawGarmentOverlay(w, h, lm) {
    if (!product) return;
    const scale = product.scale || 1;
    const opacity = product.opacity || 0.92;
    const cat = product.category || "tee";
    const sourceImg = removeBg && cutoutCanvas ? cutoutCanvas : rawGarmentImg;

    // Ưu tiên lớp phủ trang phục 3D thật (Three.js PBR có độ nổi, cổ áo 3D, tay áo 3D xoay theo khuỷu tay)
    if (use3dOverlay) {
      ensure3dOverlay();
      if (ar3dState === "ready" && ar3d) {
        // Nếu ảnh shop có người mẫu mặc sẵn, ưu tiên phom 3D sạch lấy đúng màu chủ đạo (không dính mặt/tay mẫu lên người bạn)
        const cleanFront = cutoutHasModel ? null : (sourceImg || null);
        ar3d.setGarment({
          category: cat,
          fabric: product.fabric || "medium",
          colorHex: (cutoutHasModel && cutoutDominantHex) ? cutoutDominantHex : (product.colorHex || "#c5bbf5"),
          frontCanvas: cleanFront
        });
        const simYaw = mode === "sim" ? Math.sin(performance.now() * 0.0011) * 0.22 : torsoYaw;
        const glCanvas = ar3d.render(w, h, lm, {
          category: cat,
          scale,
          fitScaleX: product.fitScaleX || 1,
          fitScaleY: product.fitScaleY || 1,
          ambientLight,
          yaw: simYaw
        });
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.shadowColor = "rgba(10, 10, 18, 0.3)";
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 5;
        ctx.drawImage(glCanvas, 0, 0, w, h);
        ctx.restore();
        return;
      }
    }

    garmentCtx.clearRect(0, 0, w, h);
    if (!cutoutHasModel && sourceImg && (sourceImg.width || sourceImg.naturalWidth)) {
      drawWarpedImageMesh(garmentCtx, sourceImg, w, h, lm, cat, scale * (product.fitScaleX || 1));
    } else {
      drawTailoredGarment(garmentCtx, w, h, lm, cat, scale * (product.fitScaleX || 1), (cutoutHasModel && cutoutDominantHex) ? cutoutDominantHex : (product.colorHex || "#c5bbf5"));
    }

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.shadowColor = "rgba(10, 10, 18, 0.34)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(garmentBuf, 0, 0);
    ctx.restore();
  }

  function drawSkeletonAndFitTags(w, h, lm) {
    ctx.save();
    if (showSkeleton) {
      const pairs = [
        [lm.lShoulder, lm.rShoulder],
        [lm.lShoulder, lm.lElbow], [lm.lElbow, lm.lWrist],
        [lm.rShoulder, lm.rElbow], [lm.rElbow, lm.rWrist],
        [lm.lShoulder, lm.lHip], [lm.rShoulder, lm.rHip],
        [lm.lHip, lm.rHip]
      ];
      ctx.strokeStyle = hasLivePose ? "rgba(159, 226, 183, 0.82)" : "rgba(221, 214, 250, 0.68)";
      ctx.lineWidth = 2;
      for (const [a, b] of pairs) {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (const j of [lm.lShoulder, lm.rShoulder, lm.lElbow, lm.rElbow, lm.lHip, lm.rHip]) {
        ctx.beginPath();
        ctx.arc(j.x, j.y, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#141414";
        ctx.stroke();
      }

      // Nhãn chi tiết từng vùng chỉ hiện khi bật Khung dáng để giữ gương thử đồ sạch kiểu Anywear
      const anchors = {
        shoulder: { x: lm.rShoulder.x + 12, y: lm.rShoulder.y - 4 },
        chest: { x: lm.rShoulder.x + 10, y: lm.sy + (lm.wy - lm.sy) * 0.42 },
        waist: { x: lm.rWaist.x + 14, y: lm.wy },
        hip: { x: lm.rHip.x + 14, y: lm.hy },
        thigh: { x: lm.rKnee.x + 16, y: (lm.hy + lm.ky) * 0.55 }
      };
      const parts = (product?.parts || []).filter((p) => anchors[p.key]).slice(0, 4);
      ctx.font = "600 10.5px Inter, system-ui, sans-serif";
      for (const p of parts) {
        const pt = anchors[p.key];
        const text = `${p.label}: ${p.text}`;
        const tw = ctx.measureText(text).width + 16;
        const bx = Math.min(w - tw - 8, Math.max(8, pt.x));
        const by = Math.max(54, Math.min(h - 98, pt.y - 10));
        ctx.fillStyle = "rgba(20, 20, 24, 0.84)";
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 21, 999);
        ctx.fill();
        ctx.fillStyle = STATUS_COLORS[p.status] || "#43a35d";
        ctx.beginPath();
        ctx.arc(bx + 8, by + 10.5, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f5f5f7";
        ctx.fillText(text, bx + 16, by + 14);
      }
    }

    // Nhãn trạng thái gọn tối giản ở góc trên trái (ngay dưới badge Size)
    const isBottomCat = product?.category === "pants" || product?.category === "skirt";
    const labelText = mode === "camera"
      ? (isBottomCat && !lowerBodyVisible
        ? "● Đang quay nửa thân trên · Lùi xa thêm hoặc bấm Thử đồ AI"
        : aiStatus === "ready" && hasLivePose
          ? "● Đang bám khớp 3D trực tiếp · Không lưu ảnh"
          : "● Đang tự cân vai 3D trực tiếp · Kéo áo để tinh chỉnh")
      : "● Chế độ gương mẫu · Kéo áo hoặc thả ảnh áo vào đây";
    ctx.font = "700 9.5px Inter, system-ui, sans-serif";
    const lw = ctx.measureText(labelText).width + 18;
    ctx.fillStyle = "rgba(20, 20, 24, 0.78)";
    ctx.beginPath();
    ctx.roundRect(12, 48, lw, 22, 999);
    ctx.fill();
    ctx.fillStyle = hasLivePose ? "#9fe2b7" : "#eafbd0";
    ctx.fillText(labelText, 21, 62);
    ctx.restore();
  }

  function loop(t) {
    if (mode === "idle") return;
    frameCounter++;
    resizeCanvas();
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (mode === "camera" && video && video.readyState >= 2 && video.videoWidth > 0) {
      if (aiStatus === "ready") updatePoseFromMediaPipe();
      if (frameCounter % 3 === 0) sampleLightAndSilhouette(w, h);
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      const vw = video.videoWidth, vh = video.videoHeight;
      const scale = Math.max(w / vw, h / vh);
      const dw = vw * scale, dh = vh * scale;
      ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    } else if (mode === "camera") {
      ctx.fillStyle = "#18181d";
      ctx.fillRect(0, 0, w, h);
    }

    const lm = getScreenLandmarks(w, h, t);
    if (mode === "sim") drawSimBackground(w, h, lm);
    drawGarmentOverlay(w, h, lm);
    drawSkeletonAndFitTags(w, h, lm);

    rafId = requestAnimationFrame(loop);
  }

  async function initPoseAiInBackground() {
    if (aiStatus === "ready" || aiStatus === "loading") return;
    aiStatus = "loading";
    try {
      landmarker = await getPoseLandmarker();
      aiStatus = "ready";
      if (mode === "camera") onStatus?.("Camera đang bật · Áo tự bám chuyển động ngay trên máy", true);
    } catch {
      aiStatus = "fallback";
      if (mode === "camera") onStatus?.("Camera đang bật · Kéo trực tiếp trang phục để căn chỉnh", true);
    }
  }

  async function startCamera() {
    stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      onBlocked?.("unsupported");
      startSimulation("Trình duyệt chưa hỗ trợ Camera. Đã chuyển sang chế độ gương mẫu.");
      return;
    }
    ensureVideoDecodable();
    onStatus?.("Đang mở Camera trên thiết bị của bạn…", false);
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 960 } },
          audio: false
        });
      } catch (err) {
        if (err?.name === "OverconstrainedError" || err?.name === "ConstraintNotSatisfiedError") {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw err;
        }
      }

      video.srcObject = stream;
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          video.removeEventListener("loadedmetadata", done);
          video.removeEventListener("canplay", done);
          resolve();
        };
        const timer = setTimeout(done, 2500);
        if (video.readyState >= 1) done();
        else {
          video.addEventListener("loadedmetadata", done);
          video.addEventListener("canplay", done);
        }
      });
      await video.play();

      mode = "camera";
      lastVideoTime = -1;
      hasLivePose = false;
      onStatus?.("Camera đang bật · Đang khởi động bám dáng trên máy…", true);
      rafId = requestAnimationFrame(loop);
      initPoseAiInBackground();
    } catch (err) {
      const name = err?.name || "";
      let errMsg = "Chưa bật được Camera. Đã chuyển sang chế độ gương mẫu để bạn xem trước.";
      if (name === "NotAllowedError" || name === "SecurityError") {
        errMsg = "Trang web hoặc trình duyệt đang chặn quyền Camera. Hãy cấp quyền Camera hoặc mở trên Web SafeFit.";
        onBlocked?.("permission");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        errMsg = "Không tìm thấy Webcam trên máy này. Đã chuyển sang chế độ gương mẫu.";
        onBlocked?.("notfound");
      } else if (name === "NotReadableError") {
        errMsg = "Camera đang được ứng dụng khác sử dụng. Hãy tắt ứng dụng kia rồi thử lại.";
        onBlocked?.("busy");
      } else {
        onBlocked?.("other");
      }
      startSimulation(errMsg);
    }
  }

  function startSimulation(customStatus = null) {
    stop();
    mode = "sim";
    hasLivePose = false;
    onStatus?.(customStatus || "Gương mẫu · Kéo áo để căn, thả ảnh áo vào hoặc bấm Bật Camera", false);
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (stream) {
      stream.getTracks().forEach((tr) => tr.stop());
      stream = null;
    }
    if (video) {
      try { video.pause(); } catch { /* bỏ qua */ }
      video.srcObject = null;
    }
    mode = "idle";
    hasLivePose = false;
    onStatus?.("Đã tắt Camera · Không có ảnh nào được lưu lại", false);
  }

  return {
    setProduct(next) {
      product = next;
      loadProductImage(next?.image || "");
    },
    setRemoveBg(on) { removeBg = !!on; },
    setShowSkeleton(on) { showSkeleton = !!on; },
    setUse3dOverlay(on) { use3dOverlay = !!on; },
    resetOffset() { offsetX = 0; offsetY = 0; },
    getVideoElement: () => video,
    startCamera,
    startSimulation,
    stop,
    isRunning: () => mode !== "idle",
    getMode: () => mode
  };
}
