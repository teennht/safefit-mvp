// SafeFit – mannequin 3D dựng thủ tục, chạy hoàn toàn cục bộ (Three.js nằm trong extension/libs).
// Module này được content.js nạp bằng import(chrome.runtime.getURL("mannequin3d.js")).
//
// Nguyên tắc dựng hình:
// - Thân (cổ → đáy chậu) là một mặt liên tục: mỗi lát cắt ngang là một siêu-elip có bán trục
//   suy ra từ vòng ngực / eo / mông thật, nội suy đơn điệu theo chiều cao nên không có gờ nối.
// - Mọi lớp quần áo được mô tả bằng bán kính cực R(y, φ) quanh cùng trục với thân. Lớp ngoài luôn
//   lấy max(lớp của nó, lớp bên trong + khoảng hở), nên ở bất kỳ góc xoay nào cũng không lòi da
//   và không có hai lớp xuyên qua nhau.
// - Tay, chân, tay áo, ống quần là ống dọc theo cùng một đường cong; ống ngoài luôn lớn hơn ống trong.
import * as THREE from "./libs/three.module.js";

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const angleDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const gauss = (d, s) => Math.exp(-(d * d) / (s * s));

export function detectWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

// Nội suy bậc ba đơn điệu (Fritsch–Carlson): đường cong mượt nhưng không phình quá điểm khóa.
function monotone(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// Elip có chu vi C và tỉ lệ sâu/rộng k (xấp xỉ Ramanujan) → [nửa rộng, nửa sâu].
function ellipseFromCirc(C, k) {
  const f = 3 * (1 + k) - Math.sqrt((3 + k) * (1 + 3 * k));
  const a = C / (Math.PI * f);
  return [a, a * k];
}

// Mốc chiều cao theo tỉ lệ thân người (phần của chiều cao H).
const LANDMARKS = {
  female: { crotch: 0.472, lowHip: 0.497, hip: 0.523, highHip: 0.578, waist: 0.625, underbust: 0.69, bust: 0.725, armpit: 0.765, deltoid: 0.796, shoulder: 0.812, trap: 0.83, torsoTop: 0.842, knee: 0.285, ankle: 0.045 },
  male: { crotch: 0.468, lowHip: 0.49, hip: 0.515, highHip: 0.565, waist: 0.608, underbust: 0.7, bust: 0.735, armpit: 0.772, deltoid: 0.803, shoulder: 0.82, trap: 0.836, torsoTop: 0.847, knee: 0.285, ankle: 0.045 }
};

const BODY_SHAPE_CACHE = new Map();

function makeBody(p) {
  const shapeKey = JSON.stringify([p.gender, p.heightCm, p.chest, p.waist, p.hip, p.highHip, p.shoulder, p.bicep, p.armLength, p.thigh, p.legLength]);
  const hit = BODY_SHAPE_CACHE.get(shapeKey);
  if (hit) return hit;

  const male = p.gender === "male";
  const L = male ? LANDMARKS.male : LANDMARKS.female;
  const H = clamp(Number(p.heightCm) || (male ? 172 : 160), 140, 205) / 100;
  const chestC = clamp(Number(p.chest) || (male ? 96 : 86), 70, 150) / 100;
  const waistC = clamp(Number(p.waist) || (male ? 82 : 70), 52, 145) / 100;
  const hipC = clamp(Number(p.hip) || (male ? 96 : 94), 74, 155) / 100;
  const shoulderCm = clamp(Number(p.shoulder) || H * 100 * (male ? 0.25 : 0.23), 30, 58);
  // Số đo mở rộng (cm); thiếu thì giữ tỉ lệ chuẩn theo giới tính.
  const highHipC = Number(p.highHip) > 0 ? clamp(Number(p.highHip), 55, 150) / 100 : null;
  const bicepC = Number(p.bicep) > 0 ? clamp(Number(p.bicep), 16, 55) / 100 : null;
  const armLenM = Number(p.armLength) > 0 ? clamp(Number(p.armLength), 0.28 * H * 100, 0.42 * H * 100) / 100 : 0.336 * H;
  const thighC = Number(p.thigh) > 0 ? clamp(Number(p.thigh), 32, 95) / 100 : null;
  // Dài chân (ngang hông → mắt cá) so với chuẩn 0.59·H: kéo/co phần chân, thân trên tự bù để tổng chiều cao giữ nguyên.
  const legScale = Number(p.legLength) > 0 ? clamp(Number(p.legLength) / (59 * H), 0.9, 1.1) : 1;
  const crotch1 = L.crotch * legScale;
  const Yf = (f) => H * (f <= L.crotch ? f / L.crotch * crotch1 : crotch1 + (f - L.crotch) * (1 - crotch1) / (1 - L.crotch));
  const Y = Object.fromEntries(Object.entries(L).map(([k, f]) => [k, Yf(f)]));

  // Nữ: phần ngực/mông được cộng thêm bằng "bướu" nên elip nền nhỏ hơn một chút.
  const [chestA, chestB] = ellipseFromCirc(chestC * (male ? 0.99 : 0.95), male ? 0.7 : 0.66);
  const [waistA, waistB] = ellipseFromCirc(waistC, male ? 0.78 : 0.74);
  const [hipA, hipB] = ellipseFromCirc(hipC * (male ? 0.98 : 0.96), male ? 0.74 : 0.7);
  const shoulderHalf = Math.max(shoulderCm / 200, chestA * (male ? 1.1 : 1.05));
  const nR = (male ? 0.06 : 0.05) * Math.sqrt(chestC / (male ? 0.96 : 0.86)) * Math.sqrt(H / (male ? 1.74 : 1.62));

  const keys = [
    [L.crotch - 0.016, 0.012, 0.012, -0.004],
    [L.crotch - 0.009, hipA * 0.45, hipB * 0.4, -0.006],
    [L.crotch, hipA * 0.8, hipB * 0.74, -0.008],
    [L.lowHip, hipA * 0.965, hipB * 0.93, -0.009],
    [L.hip, hipA, hipB, -0.008],
    highHipC
      ? [L.highHip, ...ellipseFromCirc(highHipC * (male ? 0.99 : 0.97), lerp(male ? 0.78 : 0.74, male ? 0.74 : 0.7, 0.6)), -0.004]
      : [L.highHip, lerp(waistA, hipA, male ? 0.78 : 0.62), lerp(waistB, hipB, 0.62), -0.004],
    [L.waist, waistA, waistB, 0],
    [L.underbust, lerp(waistA, chestA, male ? 0.75 : 0.62), lerp(waistB, chestB, 0.7), 0.003],
    [L.bust, chestA, chestB, 0.004],
    [L.armpit, lerp(chestA, shoulderHalf, male ? 0.4 : 0.22), chestB * 0.95, 0],
    [L.deltoid, shoulderHalf * 0.96, chestB * 0.84, -0.006],
    [L.shoulder, shoulderHalf * (male ? 0.92 : 0.88), chestB * 0.7, -0.01],
    [lerp(L.shoulder, L.trap, 0.5), lerp(nR * 1.3, shoulderHalf, male ? 0.74 : 0.7), chestB * 0.62, -0.012],
    [L.trap, lerp(nR * 1.3, shoulderHalf, male ? 0.5 : 0.42), chestB * 0.55, -0.013],
    // Cổ liền khối với thân: thang (trapezius) uốn lõm mềm vào cổ, cổ hơi đổ về trước.
    [L.torsoTop, nR * 1.16, nR * 1.08, -0.011],
    [L.torsoTop + 0.014, nR * 1.02, nR * 0.98, -0.006],
    [0.875, nR * 0.97, nR * 0.95, 0.001],
    [0.905, nR * 0.95, nR * 0.94, 0.005]
  ];
  const ys = keys.map((k) => Yf(k[0]));
  const fa = monotone(ys, keys.map((k) => k[1]));
  const fb = monotone(ys, keys.map((k) => k[2]));
  const zc = monotone(ys, keys.map((k) => k[3]));
  const yMin = ys[0], yMax = ys[ys.length - 1];

  const bustAmp = male ? 0.007 : clamp((chestC - waistC) * 0.09 + 0.006, 0.01, 0.032);
  const bustY = Yf(L.bust + (male ? 0.006 : 0.002)), bustSig = (male ? 0.045 : 0.03) * H;
  const bustBeta = male ? 0.62 : 0.5, bustSigPhi = male ? 0.45 : 0.4;
  const buttAmp = male ? 0.01 : clamp((hipC - waistC) * 0.09 + 0.006, 0.01, 0.03);
  const buttY = Yf(L.hip + 0.004), buttSig = 0.05 * H;

  // bridged = true: vải căng ngang qua hai bên ngực (không ôm vào khe giữa) – dùng cho lớp áo.
  // bridged = false: thân trần thêm chi tiết giải phẫu tự nhiên (xương quai xanh, hõm cổ, rãnh sống lưng, xương bả vai).
  const clavY = Yf(L.torsoTop - 0.014);
  const spineLo = Yf(L.waist - 0.01), spineHi = Yf(L.shoulder + 0.006);
  function bump(y, phi, bridged) {
    let v = 0;
    const gy = gauss(y - bustY, y > bustY ? bustSig * 1.35 : bustSig * 0.85);
    if (gy > 0.01) {
      const d = Math.abs(angleDiff(phi, Math.PI / 2));
      const lobes = gauss(d - bustBeta, bustSigPhi) + gauss(d + bustBeta, bustSigPhi);
      v += bustAmp * gy * (bridged && d < bustBeta ? Math.max(lobes, 1) : lobes);
    }
    const gb = gauss(y - buttY, buttSig);
    if (gb > 0.01) {
      const d = Math.abs(angleDiff(phi, -Math.PI / 2));
      const lobes = gauss(d - 0.42, 0.5) + gauss(d + 0.42, 0.5);
      v += buttAmp * gb * (bridged && d < 0.42 ? Math.max(lobes, 1) : lobes);
    }
    if (!bridged) {
      // Xương quai xanh & hõm cổ trước (suprasternal notch)
      const gClav = gauss(y - clavY, 0.014 * H);
      if (gClav > 0.02) {
        const dFront = Math.abs(angleDiff(phi, Math.PI / 2));
        const notch = -0.0026 * gauss(dFront, 0.14);
        const ridge = 0.003 * gauss(dFront - 0.48, 0.25);
        v += gClav * (notch + ridge);
      }
      // Rãnh sống lưng & khối xương bả vai phía sau
      if (y > spineLo && y < spineHi) {
        const dBack = Math.abs(angleDiff(phi, -Math.PI / 2));
        if (dBack < 1.1) {
          const env = smoothstep(spineLo, spineLo + 0.05 * H, y) * smoothstep(spineHi, spineHi - 0.04 * H, y);
          const groove = -0.0038 * gauss(dBack, 0.14);
          const scapEnv = gauss(y - Yf(L.armpit + 0.015), 0.042 * H);
          const scap = 0.0024 * scapEnv * gauss(dBack - 0.48, 0.26);
          v += env * groove + scap;
        }
      }
      // Đường nét cơ bụng giữa nhẹ (tự nhiên khi mặc áo ngắn / croptop)
      const gMid = gauss(y - Y.waist, 0.042 * H);
      if (gMid > 0.02) {
        const dFront = Math.abs(angleDiff(phi, Math.PI / 2));
        if (dFront < 0.35) v -= 0.0014 * gMid * gauss(dFront, 0.12);
      }
    }
    return v;
  }

  // Bán kính cực của thân tại độ cao y, góc φ (φ = π/2 là phía trước).
  function torsoRaw(y, phi, bridged) {
    const a = fa(y), b = fb(y), n = 2.25;
    const c = Math.abs(Math.cos(phi)) / a, s = Math.abs(Math.sin(phi)) / b;
    return Math.pow(Math.pow(c, n) + Math.pow(s, n), -1 / n) + bump(y, phi, bridged);
  }
  // Tra bảng (bước ~3 mm × 2.8°) thay vì tính lại: các lớp vải gọi hàm này hàng trăm nghìn lần mỗi lần dựng.
  const skinTab = tabulate((y, phi) => torsoRaw(y, phi, false), yMin, yMax, 240, 128);
  const clothTab = tabulate((y, phi) => torsoRaw(y, phi, true), yMin, yMax, 240, 128);
  function torsoR(y, phi, bridged = false) {
    if (y < yMin || y > yMax) return 0;
    return (bridged ? clothTab : skinTab)(y, phi);
  }

  const thighR = (thighC || hipC * (male ? 0.55 : 0.58)) / TAU;
  // Đỉnh đùi nằm gọn trong hông (không tạo "u" hai bên hông).
  const legX = Math.max(hipA - thighR * 1.08, thighR * 0.92);
  const hipJointY = Yf(L.crotch + 0.035);
  const legCurve = (side) => new THREE.CatmullRomCurve3([
    new V3(side * legX, hipJointY, -0.006),
    new V3(side * legX * (male ? 0.9 : 0.84), Y.knee, 0.006),
    new V3(side * legX * (male ? 0.82 : 0.72), Y.ankle, -0.012)
  ]);
  // Đùi thon dần → đầu gối có khớp rõ → bắp chân cong giải phẫu → cổ chân mảnh.
  const legProfile = monotone([0, 0.1, 0.26, 0.44, 0.51, 0.57, 0.67, 0.78, 0.91, 1], [1, 0.97, 0.85, 0.63, 0.59, 0.585, 0.665, 0.595, 0.395, 0.335]);
  const legR = (t) => thighR * legProfile(t);

  const armR = bicepC ? bicepC / TAU / 1.03 : chestC * (male ? 0.33 : 0.31) / TAU;
  // Vai tròn (deltoid) → bắp tay → khuỷu thon → cẳng tay → cổ tay thanh mảnh.
  const armProfile = monotone([0, 0.08, 0.22, 0.38, 0.5, 0.58, 0.68, 0.85, 1], [0.98, 1.05, 1.01, 0.84, 0.72, 0.75, 0.79, 0.58, 0.46]);
  const armRad = (t) => armR * armProfile(t);
  const upperLen = armLenM * 0.555, foreLen = armLenM * 0.445, handLen = 0.105 * H;
  function armCurve(side, alpha) {
    const J = new V3(side * (shoulderHalf - armR * 0.9), Y.shoulder - armR * 0.8, -0.012);
    const d1 = new V3(side * Math.sin(alpha), -Math.cos(alpha), -0.03).normalize();
    const E = J.clone().addScaledVector(d1, upperLen);
    const a2 = alpha - 0.05;
    const d2 = new V3(side * Math.sin(a2), -Math.cos(a2), 0.14).normalize();
    const W = E.clone().addScaledVector(d2, foreLen);
    return { curve: new THREE.CatmullRomCurve3([J, E, W]), W, dir: d2 };
  }

  const hs = male ? 1.035 : 1;
  const headMeta = {
    headC: new V3(0, H - 0.064 * H * hs, 0.008 * H),
    hs,
    rx: 0.045 * H * hs,
    ry: 0.06 * H * hs,
    rz: 0.0545 * H * hs
  };

  const res = { male, L, Y, Yf, H, chestC, waistC, hipC, shoulderCm, shoulderHalf, nR, chestA, hipA, zc, yMin, yMax, torsoR, legCurve, legR, thighR, armRad, armR, armCurve, handLen, armLenM, headMeta };
  BODY_SHAPE_CACHE.set(shapeKey, res);
  if (BODY_SHAPE_CACHE.size > 4) BODY_SHAPE_CACHE.delete(BODY_SHAPE_CACHE.keys().next().value);
  return res;
}

// ---------- Hình học ----------

function ringsToGeometry(rings, closed = true) {
  const N = rings[0].length, M = rings.length;
  const pos = new Float32Array(N * M * 3);
  rings.forEach((ring, i) => ring.forEach((p, j) => { const k = (i * N + j) * 3; pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z; }));
  const idx = [];
  for (let i = 0; i < M - 1; i++) {
    for (let j = 0; j < (closed ? N : N - 1); j++) {
      const a = i * N + j, b = i * N + (j + 1) % N, c = (i + 1) * N + j, d = (i + 1) * N + (j + 1) % N;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Bảo đảm mặt trước hướng ra ngoài, bất kể vòng được xếp theo chiều nào.
  const mi = Math.max(0, Math.floor((M - 1) / 2)), ring = rings[mi];
  const center = ring.reduce((acc, p) => acc.add(p), new V3()).multiplyScalar(1 / N);
  const A = ring[0], C = rings[mi + 1]?.[0] || rings[mi - 1][0], B = ring[1];
  const normal = new V3().subVectors(C, A).cross(new V3().subVectors(B, A));
  if (!rings[mi + 1]) normal.negate();
  if (normal.dot(new V3().subVectors(A, center)) < 0) {
    for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return geometry;
}

function polarRings(ys, R, zc, N = 64) {
  return ys.map((y) => {
    const z0 = zc(y);
    return Array.from({ length: N }, (_, j) => {
      const phi = j / N * TAU, r = Math.max(R(y, phi), 1e-4);
      return new V3(r * Math.cos(phi), y, z0 + r * Math.sin(phi));
    });
  });
}

const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

// Vòng hở (cung) quanh trục thân: fn(φ, s) → [y, r], s ∈ [0, 1] chạy từ mép mở bên này sang mép bên kia.
function arcRing(phi0, phi1, N, fn, zc) {
  return Array.from({ length: N + 1 }, (_, j) => {
    const s = j / N, phi = lerp(phi0, phi1, s), [y, r] = fn(phi, s);
    return new V3(r * Math.cos(phi), y, zc(y) + r * Math.sin(phi));
  });
}
function openRoll(points, r) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 2, r, 6, false);
}

// ---------- Hiệu ứng vải trên GPU: sọc ngang, khoét nách, vân chất liệu vải, áp ảnh mặt trước & Bản đồ độ căng ----------
const HEAT_COLORS = {
  1: 0x4f9e66, // Vừa vặn (xanh lá)
  2: 0xe5b23c, // Hơi ôm (vàng cam)
  3: 0x4a8fd6, // Rộng (xanh dương)
  4: 0xdb564b  // Chật (đỏ)
};
function heatColorOf(code) {
  return HEAT_COLORS[code] || 0x4f9e66;
}

const EMPTY_TEX = (() => {
  const data = new Uint8Array([0, 0, 0, 0]);
  const t = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
})();

function patchClothMaterial(material, cacheTag = "std") {
  const u = {
    sfStripe: { value: 0 }, sfPeriod: { value: 0.024 }, sfLineA: { value: new THREE.Color(0xa9c6e6) }, sfLineB: { value: new THREE.Color(0xf1f3f5) },
    sfCut: { value: 0 }, sfCutY0: { value: 0 }, sfCutY1: { value: 0 }, sfCutX0: { value: 0 }, sfCutX1: { value: 0 },
    sfWeave: { value: 2 }, // 1: denim/linen chéo, 2: cotton mịn, 3: len gân dọc
    sfHemY: { value: -10 }, sfTopY: { value: 10 }, sfSeamOn: { value: 1 },
    sfFrontOn: { value: 0 }, sfFrontTex: { value: EMPTY_TEX }, sfFrontBox: { value: new THREE.Vector4(0.24, 0.9, 1.4, 0) },
    sfHeat: { value: 0 }, sfHeatY: { value: new THREE.Vector4(0.85, 1.02, 1.18, 1.34) },
    sfTight: { value: new THREE.Vector3(0, 0, 0) },
    sfHeatC0: { value: new THREE.Color(0x4f9e66) }, sfHeatC1: { value: new THREE.Color(0x4f9e66) },
    sfHeatC2: { value: new THREE.Color(0x4f9e66) }, sfHeatC3: { value: new THREE.Color(0x4f9e66) },
    sfHeatC4: { value: new THREE.Color(0x4f9e66) }
  };
  material.userData.sf = u;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = "varying vec3 vSfPos;\nvarying vec3 vSfNorm;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vSfPos = transformed;\n  vSfNorm = normalize(normal);");
    shader.fragmentShader = [
      "varying vec3 vSfPos;",
      "varying vec3 vSfNorm;",
      "uniform float sfStripe, sfPeriod, sfCut, sfCutY0, sfCutY1, sfCutX0, sfCutX1, sfHeat, sfWeave, sfFrontOn, sfHemY, sfTopY, sfSeamOn;",
      "uniform sampler2D sfFrontTex;",
      "uniform vec4 sfHeatY, sfFrontBox;",
      "uniform vec3 sfTight, sfLineA, sfLineB, sfHeatC0, sfHeatC1, sfHeatC2, sfHeatC3, sfHeatC4;"
    ].join("\n") + "\n" + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
  if (sfCut > 0.5 && vSfPos.y > sfCutY0) {
    float tCut = clamp((vSfPos.y - sfCutY0) / max(sfCutY1 - sfCutY0, 1e-4), 0.0, 1.0);
    if (abs(vSfPos.x) > sfCutX1 + (sfCutX0 - sfCutX1) * pow(1.0 - tCut, 2.4)) discard;
  }
  if (sfStripe > 0.5) {
    float f = fract(vSfPos.y / sfPeriod), w = fwidth(vSfPos.y / sfPeriod) * 1.2;
    float a = smoothstep(0.0, w, f) * (1.0 - smoothstep(0.11 - w, 0.11, f));
    float b = smoothstep(0.15, 0.15 + w, f) * (1.0 - smoothstep(0.25 - w, 0.25, f));
    diffuseColor.rgb = mix(diffuseColor.rgb, sfLineA, a);
    diffuseColor.rgb = mix(diffuseColor.rgb, sfLineB, b);
  }
  // Vân sợi vải chân thực + độ sâu nếp gấp theo độ cong bề mặt
  float weaveMod = 0.0;
  if (sfWeave > 2.5) {
    // Len / thun gân dọc nổi khối
    float rib = sin(atan(vSfPos.z, vSfPos.x) * 104.0);
    float fine = sin(vSfPos.y * 520.0) * 0.25;
    weaveMod = rib * 0.052 + fine * 0.015;
  } else if (sfWeave > 1.5) {
    // Cotton jersey / piqué dệt mắt nhỏ tự nhiên
    float wx = sin(vSfPos.x * 540.0 + vSfPos.z * 260.0);
    float wy = sin(vSfPos.y * 540.0);
    float slub = sin(vSfPos.y * 92.0 + vSfPos.x * 18.0) * 0.008;
    weaveMod = (wx * wy) * 0.022 + slub;
  } else if (sfWeave > 0.5) {
    // Denim / Linen dệt chéo (twill) rõ sợi
    float diag = sin((vSfPos.x * 1.1 + vSfPos.y * 1.25 + vSfPos.z) * 440.0);
    float warp = sin(vSfPos.x * 260.0 + vSfPos.z * 260.0) * 0.35;
    weaveMod = diag * 0.032 + warp * 0.014;
  }
  // Bóng khe nếp gấp tự nhiên (cavity shading) giúp vải sáng lẫn vải đen đều hiện rõ khối 3D
  vec3 nUnit = normalize(vSfNorm);
  float foldCurve = clamp((length(dFdx(nUnit)) + length(dFdy(nUnit))) * 1.5, 0.0, 0.16);
  // Đường chỉ may viền gấu đôi & đường may sườn tinh tế
  float stitchShade = 0.0;
  if (sfSeamOn > 0.5 && sfHeat < 0.5) {
    float hemDist = abs((vSfPos.y - sfHemY) - 0.014);
    float hemDist2 = abs((vSfPos.y - sfHemY) - 0.018);
    float dash = step(0.32, fract((vSfPos.x + vSfPos.z) * 165.0));
    if (hemDist < 0.0012 || hemDist2 < 0.001) stitchShade -= 0.085 * dash;
    // Đường may sườn hai bên thân (|z| gần trục bên)
    float sideLine = smoothstep(0.0035, 0.0006, abs(vSfPos.z)) * smoothstep(0.07, 0.13, abs(vSfPos.x));
    float sideDash = 0.55 + 0.45 * step(0.35, fract(vSfPos.y * 165.0));
    stitchShade -= sideLine * 0.065 * sideDash;
  }
  diffuseColor.rgb = clamp(diffuseColor.rgb * (1.0 + weaveMod - foldCurve * 0.48 + stitchShade), 0.0, 1.0);
  // Chiếu mượt ảnh sản phẩm người dùng tải lên vào mặt trước trang phục 3D
  if (sfFrontOn > 0.5 && vSfPos.z > 0.015 && vSfNorm.z > 0.18) {
    float u = (vSfPos.x / max(sfFrontBox.x, 0.05)) * 0.5 + 0.5;
    float v = (vSfPos.y - sfFrontBox.y) / max(sfFrontBox.z - sfFrontBox.y, 0.05);
    if (u > 0.02 && u < 0.98 && v > 0.02 && v < 0.98) {
      vec4 tex = texture2D(sfFrontTex, vec2(u, v));
      float sideFade = smoothstep(0.18, 0.58, vSfNorm.z);
      float edgeFade = smoothstep(0.02, 0.1, u) * smoothstep(0.98, 0.9, u) * smoothstep(0.02, 0.08, v) * smoothstep(0.98, 0.92, v);
      diffuseColor.rgb = mix(diffuseColor.rgb, tex.rgb, tex.a * sideFade * edgeFade * 0.92);
    }
  }
  if (sfHeat > 0.5) {
    float y = vSfPos.y;
    vec3 hc = sfHeatC0;
    hc = mix(hc, sfHeatC1, smoothstep(sfHeatY.x - 0.14, sfHeatY.x, y));
    hc = mix(hc, sfHeatC2, smoothstep(sfHeatY.x, sfHeatY.y, y));
    hc = mix(hc, sfHeatC3, smoothstep(sfHeatY.y, sfHeatY.z, y));
    hc = mix(hc, sfHeatC4, smoothstep(sfHeatY.z, sfHeatY.w, y));
    diffuseColor.rgb = mix(diffuseColor.rgb, hc, 0.86);
  } else {
    // Nếp căng nhẹ khi vùng áo/quần bị chật để dễ nhận biết ngay cả khi chưa bật Vùng ôm rộng
    float tChest = sfTight.x * exp(-pow((vSfPos.y - sfHeatY.z) / 0.09, 2.0));
    float tWaist = sfTight.y * exp(-pow((vSfPos.y - sfHeatY.y) / 0.08, 2.0));
    float tHip = sfTight.z * exp(-pow((vSfPos.y - sfHeatY.x) / 0.09, 2.0));
    float tightMask = clamp(max(tChest, max(tWaist, tHip)), 0.0, 1.0);
    if (tightMask > 0.02) {
      float pullCrease = sin(vSfPos.y * 175.0 + abs(vSfPos.x) * 32.0) * 0.065 * tightMask;
      diffuseColor.rgb = clamp(diffuseColor.rgb * (1.0 + pullCrease), 0.0, 1.0);
    }
  }`);
  };
  material.customProgramCacheKey = () => `safefit-cloth-v5-${cacheTag}`;
  return material;
}

// Shader da người tự nhiên: tạo bóng khe nhẹ (hõm xương quai xanh, kẽ ngón tay/chân, vành tai) & sắc da hồng hào
function patchSkinMaterial(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vSkinPos;\nvarying vec3 vSkinNorm;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vSkinPos = transformed;\n  vSkinNorm = normalize(normal);");
    shader.fragmentShader = "varying vec3 vSkinPos;\nvarying vec3 vSkinNorm;\n" + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
  vec3 sn = normalize(vSkinNorm);
  float crease = clamp((length(dFdx(sn)) + length(dFdy(sn))) * 1.15, 0.0, 0.14);
  // Ửng ấm nhẹ ở các vùng khe/nếp gấp (giả lập tán xạ dưới da subsurface scattering)
  vec3 warmShadow = diffuseColor.rgb * vec3(0.92, 0.83, 0.79);
  diffuseColor.rgb = mix(diffuseColor.rgb, warmShadow, crease * 2.1);
  // Hạt da cực mịn chống cảm giác nhựa phẳng
  float micro = (sin(vSkinPos.x * 900.0) * sin(vSkinPos.y * 900.0 + vSkinPos.z * 700.0)) * 0.007;
  diffuseColor.rgb = clamp(diffuseColor.rgb * (1.0 + micro), 0.0, 1.0);`);
  };
  material.customProgramCacheKey = () => "safefit-skin-v2";
  return material;
}

// Shader tóc: tạo ánh sợi dọc mềm mượt tự nhiên thay vì khối nhựa trơn
function patchHairMaterial(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vHairPos;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vHairPos = transformed;");
    shader.fragmentShader = "varying vec3 vHairPos;\n" + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
  float ang = atan(vHairPos.z, vHairPos.x);
  float strand = sin(ang * 140.0 + vHairPos.y * 32.0) * 0.075 + sin(ang * 290.0 - vHairPos.y * 18.0) * 0.04;
  diffuseColor.rgb = clamp(diffuseColor.rgb * (1.0 + strand), 0.0, 1.0);`);
  };
  material.customProgramCacheKey = () => "safefit-hair-v2";
  return material;
}

// Dò chính xác mặt bề mặt SDF theo trục Z để đặt mũi, mắt, môi bám khít 100% lên khuôn mặt
function findSurfaceZ(sdf, x, y, zStart, zMin) {
  let prevZ = zStart;
  let prevD = sdf(x, y, prevZ);
  const steps = 26;
  for (let i = 1; i <= steps; i++) {
    const z = lerp(zStart, zMin, i / steps);
    const d = sdf(x, y, z);
    if (d <= 0) {
      let lo = z, hi = prevZ;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) * 0.5;
        if (sdf(x, y, mid) <= 0) lo = mid; else hi = mid;
      }
      return (lo + hi) * 0.5;
    }
    prevZ = z;
    prevD = d;
  }
  return prevD < 0 ? zMin : zStart;
}

// Dựng khuôn mặt điêu khắc thực tế (mũi, mắt có mí/tròng, lông mày, môi tự nhiên, tai có vành & dái tai)
function addRealisticFaceAndEars(body, sdf, group, mats) {
  const H = body.H;
  const { headC, hs, rx, ry, rz } = body.headMeta;
  const male = body.male;
  const faceGroup = new THREE.Group();
  const zProbeStart = headC.z + rz * 1.45;
  const zProbeMin = headC.z - rz * 0.2;
  const surfZ = (x, y) => findSurfaceZ(sdf, x, y, zProbeStart, zProbeMin);

  const addMesh = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    faceGroup.add(m);
    return m;
  };

  // 1. Sống mũi, chóp mũi & cánh mũi điêu khắc mượt liền vào da mặt
  const noseTopY = headC.y + 0.002 * H * hs;
  const noseTipY = headC.y - 0.0175 * H * hs;
  const noseBaseY = headC.y - 0.0215 * H * hs;
  const noseCurve = new THREE.CatmullRomCurve3([
    new V3(0, noseTopY, surfZ(0, noseTopY) - 0.0018 * H),
    new V3(0, lerp(noseTopY, noseTipY, 0.48), surfZ(0, lerp(noseTopY, noseTipY, 0.48)) + 0.0028 * H * hs),
    new V3(0, noseTipY, surfZ(0, noseTipY) + (male ? 0.0082 : 0.0072) * H * hs),
    new V3(0, noseBaseY, surfZ(0, noseBaseY) + 0.0015 * H * hs)
  ]);
  const noseR = (t) => {
    const w = male ? 1.08 : 0.94;
    if (t < 0.65) return lerp(0.0036, 0.0048, t / 0.65) * H * hs * w;
    return lerp(0.0048, 0.0028, (t - 0.65) / 0.35) * H * hs * w;
  };
  addMesh(ringsToGeometry(tubeRings(noseCurve, noseR, { steps: 14, radial: 14, flat: 0.88, capStart: true, capEnd: true })), mats.skin);
  // Hai cánh mũi (nostril alae) mềm mại
  const tipZ = surfZ(0, noseTipY) + (male ? 0.0055 : 0.0046) * H * hs;
  for (const side of [-1, 1]) {
    const alaGeo = new THREE.SphereGeometry(0.0038 * H * hs, 14, 12);
    alaGeo.scale(0.95, 0.72, 1.05);
    const ala = addMesh(alaGeo, mats.skin);
    ala.position.set(side * 0.0048 * H * hs, noseTipY - 0.0016 * H * hs, tipZ - 0.0022 * H * hs);
  }

  // 2. Đôi mắt thanh tú chuẩn tỉ lệ người thật (nhãn cầu ẩn nhẹ, tròng nâu tự nhiên, mí trên & lông mi, lông mày)
  const eyeY = headC.y - 0.0005 * H * hs;
  const eyeX = 0.0168 * H * hs;
  for (const side of [-1, 1]) {
    const ez = surfZ(side * eyeX, eyeY);
    // Tròng trắng mắt (sclera) đặt ẩn nhẹ dưới mặt da tạo độ sâu tự nhiên
    const scleraGeo = new THREE.SphereGeometry(0.0056 * H * hs, 16, 12);
    scleraGeo.scale(1.15, 0.68, 0.55);
    const sclera = addMesh(scleraGeo, mats.sclera);
    sclera.position.set(side * eyeX, eyeY, ez - 0.001 * H * hs);
    sclera.rotation.y = side * 0.24;

    // Tròng đen / mống mắt nâu sẫm tự nhiên
    const irisGeo = new THREE.SphereGeometry(0.0031 * H * hs, 14, 12);
    irisGeo.scale(1.0, 0.96, 0.45);
    const iris = addMesh(irisGeo, mats.iris);
    iris.position.set(side * eyeX, eyeY - 0.0002 * H * hs, ez + 0.0012 * H * hs);
    iris.rotation.y = side * 0.22;

    // Nếp mí mắt trên (eyelid fold) bằng da thật ôm vòng cung mắt
    const lidPts = [];
    const lashPts = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const lx = side * (eyeX + lerp(-0.0068, 0.0072, u) * H * hs);
      const arch = Math.sin(u * Math.PI);
      const ly = eyeY + (0.0022 + 0.0024 * arch) * H * hs;
      const lz = surfZ(lx, ly);
      lidPts.push(new V3(lx, ly + 0.0016 * H * hs, lz + 0.0004 * H * hs));
      lashPts.push(new V3(lx, ly - 0.0004 * H * hs, lz + 0.0013 * H * hs));
    }
    addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lidPts), 12, 0.0014 * H * hs, 8, false), mats.skin);
    addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lashPts), 14, (male ? 0.00085 : 0.00105) * H * hs, 8, false), mats.brow);

    // Hàng lông mày dáng cong tự nhiên theo xương chân mày
    const browPts = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const bx = side * (eyeX + lerp(-0.0092, 0.0115, u) * H * hs);
      const peak = Math.sin(Math.pow(u, 0.82) * Math.PI);
      const by = eyeY + ((male ? 0.0085 : 0.0096) + (male ? 0.0022 : 0.0036) * peak) * H * hs;
      const bz = surfZ(bx, by) + 0.0006 * H * hs;
      browPts.push(new V3(bx, by, bz));
    }
    const browCurve = new THREE.CatmullRomCurve3(browPts);
    const browR = (t) => (male ? 0.0016 : 0.00125) * H * hs * lerp(0.85, 1.0, Math.sin(t * Math.PI)) * (1 - 0.45 * Math.pow(t, 2));
    addMesh(ringsToGeometry(tubeRings(browCurve, browR, { steps: 12, radial: 8, flat: 0.72, capStart: true, capEnd: true })), mats.brow);
  }

  // 3. Đôi môi thanh thoát có đường tim môi trên (Cupid's bow) và độ căng mềm môi dưới
  const mouthY = headC.y - 0.0325 * H * hs;
  const mouthHalfW = (male ? 0.0138 : 0.0128) * H * hs;
  const upperLipPts = [];
  const lowerLipPts = [];
  for (let i = 0; i <= 12; i++) {
    const u = i / 12;
    const s = (u - 0.5) * 2; // -1..1
    const mx = s * mouthHalfW;
    const cupid = (1 - Math.abs(s)) * 0.0012 * H * hs - Math.exp(-s * s * 22) * 0.001 * H * hs;
    const uy = mouthY + 0.0016 * H * hs + cupid - s * s * 0.0012 * H * hs;
    const ly = mouthY - 0.0021 * H * hs + s * s * 0.0015 * H * hs;
    upperLipPts.push(new V3(mx, uy, surfZ(mx, uy) + (1 - s * s * 0.7) * 0.0016 * H * hs));
    lowerLipPts.push(new V3(mx, ly, surfZ(mx, ly) + (1 - s * s * 0.65) * 0.0019 * H * hs));
  }
  const uCurve = new THREE.CatmullRomCurve3(upperLipPts);
  const lCurve = new THREE.CatmullRomCurve3(lowerLipPts);
  addMesh(ringsToGeometry(tubeRings(uCurve, (t) => (0.001 + 0.0017 * Math.sin(t * Math.PI)) * H * hs, { steps: 16, radial: 10, flat: 0.72, capStart: true, capEnd: true })), mats.lip);
  addMesh(ringsToGeometry(tubeRings(lCurve, (t) => (0.001 + 0.0022 * Math.sin(t * Math.PI)) * H * hs, { steps: 16, radial: 10, flat: 0.78, capStart: true, capEnd: true })), mats.lip);

  // 4. Hai tai giải phẫu hai bên (vành tai chữ C + loa tai + dái tai)
  const earY = headC.y - 0.008 * H * hs;
  const earZ = headC.z - 0.003 * H * hs;
  for (const side of [-1, 1]) {
    const earG = new THREE.Group();
    earG.position.set(side * rx * 0.94, earY, earZ);
    earG.rotation.y = side * -0.34;
    earG.rotation.z = side * -0.1;

    // Đĩa loa tai
    const shellGeo = new THREE.SphereGeometry(0.0115 * H * hs, 16, 12);
    shellGeo.scale(0.32, 1.38, 0.78);
    const shell = new THREE.Mesh(shellGeo, mats.skin);
    shell.castShadow = true; shell.receiveShadow = true;
    earG.add(shell);

    // Vành tai cong (helix) chạy quanh rìa trên và sau tai
    const helixPts = [];
    for (let i = 0; i <= 12; i++) {
      const a = lerp(-0.55, Math.PI * 1.18, i / 12);
      helixPts.push(new V3(side * 0.0022 * H * hs, Math.sin(a) * 0.0155 * H * hs, -Math.cos(a) * 0.0088 * H * hs));
    }
    const helix = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), 16, 0.0022 * H * hs, 8, false), mats.skin);
    helix.castShadow = true; helix.receiveShadow = true;
    earG.add(helix);

    // Dái tai mềm phía dưới
    const lobeGeo = new THREE.SphereGeometry(0.0046 * H * hs, 12, 10);
    lobeGeo.scale(0.65, 1.08, 0.85);
    const lobe = new THREE.Mesh(lobeGeo, mats.skin);
    lobe.position.set(side * 0.0012 * H * hs, -0.0135 * H * hs, 0.0015 * H * hs);
    lobe.castShadow = true; lobe.receiveShadow = true;
    earG.add(lobe);

    faceGroup.add(earG);
  }

  group.add(faceGroup);
}

// Kiểu tóc điêu khắc nhiều lớp tự nhiên (phân ngôi, lọn tóc ôm thái dương & búi thấp xoắn cho Nữ; tóc tỉa layer rẽ ngôi gọn cho Nam)
function addRealisticHair(body, group, hairMat) {
  const H = body.H;
  const { headC, hs, rx, ry, rz } = body.headMeta;
  const headY = headC.y, headZ = headC.z;
  const hairGroup = new THREE.Group();
  const addHairMesh = (geo) => {
    const m = new THREE.Mesh(geo, hairMat);
    m.castShadow = true;
    m.receiveShadow = true;
    hairGroup.add(m);
    return m;
  };

  // Lớp nền ôm sát da đầu (nghiêng ra sau để lộ tự nhiên đường chân tóc & trán)
  const capGeo = new THREE.SphereGeometry(1, 36, 26, 0, TAU, 0, body.male ? Math.PI * 0.5 : Math.PI * 0.54);
  capGeo.scale(rx * (body.male ? 1.055 : 1.07), ry * (body.male ? 1.035 : 1.045), rz * (body.male ? 1.06 : 1.075));
  const cap = addHairMesh(capGeo);
  cap.position.set(0, headY + (body.male ? 0.003 : 0.006) * H * hs, headZ - (body.male ? 0.006 : 0.007) * H * hs);
  cap.rotation.x = body.male ? -0.26 : -0.4;

  if (!body.male) {
    // Nữ: tóc rẽ ngôi lệch mềm + các dải tóc ôm thái dương vén gọn sau tai + búi chignon xoắn nhiều lọn ở gáy (không đè cổ áo!)
    const partX = 0.008 * H * hs;
    for (const side of [-1, 1]) {
      // 3 lớp lọn tóc chính mỗi bên chạy từ ngôi đỉnh đầu → thái dương → sau tai → chụm về gáy
      for (let layer = 0; layer < 3; layer++) {
        const zOff = (-0.006 - layer * 0.016) * H * hs;
        const yOff = (0.004 - layer * 0.003) * H * hs;
        const xSpread = 1.05 + layer * 0.03;
        const curve = new THREE.CatmullRomCurve3([
          new V3(partX * (1 - layer * 0.35), headY + ry * 0.99 + yOff, headZ + rz * 0.25 + zOff),
          new V3(side * rx * (0.78 + layer * 0.08), headY + ry * 0.72 + yOff, headZ + rz * 0.42 + zOff * 0.8),
          new V3(side * rx * xSpread, headY + ry * 0.18, headZ + rz * (0.14 - layer * 0.16)),
          new V3(side * rx * 0.94, headY - ry * 0.28, headZ - rz * (0.46 + layer * 0.1)),
          new V3(side * rx * 0.22, headY - ry * 0.38, headZ - rz * 1.03)
        ]);
        const rFn = (t) => (0.0115 + 0.0045 * Math.sin(t * Math.PI)) * H * hs * (1 - layer * 0.08);
        addHairMesh(ringsToGeometry(tubeRings(curve, rFn, { steps: 20, radial: 12, flat: 0.56, capStart: true, capEnd: true })));
      }
      // Lọn tóc mai mảnh rủ nhẹ bên thái dương
      const wisp = new THREE.CatmullRomCurve3([
        new V3(side * rx * 0.76, headY + ry * 0.42, headZ + rz * 0.52),
        new V3(side * rx * 0.96, headY + ry * 0.06, headZ + rz * 0.28),
        new V3(side * rx * 0.93, headY - ry * 0.34, headZ + rz * 0.04)
      ]);
      addHairMesh(ringsToGeometry(tubeRings(wisp, (t) => lerp(0.0045, 0.0018, t) * H * hs, { steps: 10, radial: 8, flat: 0.65, capStart: true, capEnd: true })));
    }

    // Khối tóc sau đầu ôm trọn hộp sọ
    const backGeo = new THREE.SphereGeometry(1, 28, 22);
    backGeo.scale(rx * 1.03, ry * 0.86, rz * 0.88);
    const back = addHairMesh(backGeo);
    back.position.set(0, headY - 0.005 * H * hs, headZ - rz * 0.34);

    // Búi chignon thấp sau gáy gồm 3 vòng tóc xoắn đan nhau chân thực
    const bunC = new V3(0, headY - 0.022 * H * hs, headZ - rz * 1.07);
    const coreGeo = new THREE.SphereGeometry(0.026 * H * hs, 20, 16);
    coreGeo.scale(1.12, 0.9, 0.84);
    const core = addHairMesh(coreGeo);
    core.position.copy(bunC);
    for (let k = 0; k < 3; k++) {
      const coilPts = [];
      const phase = k * (TAU / 3);
      for (let i = 0; i <= 18; i++) {
        const a = (i / 18) * TAU + phase;
        const rr = 0.021 * H * hs;
        coilPts.push(new V3(
          bunC.x + Math.cos(a) * rr * 1.15,
          bunC.y + Math.sin(a) * rr * 0.88,
          bunC.z - 0.008 * H * hs + Math.sin(a * 2 + phase) * 0.005 * H * hs
        ));
      }
      addHairMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts, true), 28, 0.0078 * H * hs, 10, true));
    }
  } else {
    // Nam: kiểu tóc ngắn rẽ ngôi 7/3 tự nhiên phong cách Hàn/editorial (ôm sát đầu, gọn gáy & mai tai, mái phẩy nhẹ mềm mại)
    // 1. Khối tóc gáy ôm gọn đầu (taper fade sạch sẽ sau tai & gáy)
    const backTaper = new THREE.SphereGeometry(1, 28, 20);
    backTaper.scale(rx * 1.0, ry * 0.72, rz * 0.86);
    const bt = addHairMesh(backTaper);
    bt.position.set(0, headY - 0.005 * H * hs, headZ - rz * 0.24);

    // 2. Hai khối mái rẽ ngôi 7/3 ôm mượt dáng hộp sọ (không phồng cao hay nhô ra trước trán)
    const majorGeo = new THREE.SphereGeometry(1, 28, 18, 0, TAU, 0, Math.PI * 0.56);
    majorGeo.scale(rx * 0.8, ry * 0.34, rz * 0.84);
    const major = addHairMesh(majorGeo);
    major.position.set(rx * 0.23, headY + ry * 0.72, headZ + rz * 0.03);
    major.rotation.set(0.06, 0, -0.26);

    const minorGeo = new THREE.SphereGeometry(1, 24, 16, 0, TAU, 0, Math.PI * 0.52);
    minorGeo.scale(rx * 0.52, ry * 0.28, rz * 0.76);
    const minor = addHairMesh(minorGeo);
    minor.position.set(-rx * 0.45, headY + ry * 0.66, headZ + rz * 0.0);
    minor.rotation.set(0.05, 0, 0.34);

    // 3. Các lọn mái phẩy mềm bám sát đường cong trán (tạo độ tự nhiên ở chân tóc trước)
    const partX = -rx * 0.32;
    const bangsSpecs = [
      // Bên phần mái lớn (70%) rủ nhẹ chéo sang phải
      { x0: partX + rx * 0.04, x1: rx * 0.16, x2: rx * 0.42, yEnd: 0.46, zEnd: 0.82, r: 0.0054 },
      { x0: partX + rx * 0.16, x1: rx * 0.42, x2: rx * 0.68, yEnd: 0.43, zEnd: 0.70, r: 0.0056 },
      { x0: partX + rx * 0.32, x1: rx * 0.64, x2: rx * 0.88, yEnd: 0.38, zEnd: 0.50, r: 0.0052 },
      // Bên phần mái nhỏ (30%) ôm nhẹ sang thái dương trái
      { x0: partX - rx * 0.04, x1: -rx * 0.58, x2: -rx * 0.84, yEnd: 0.42, zEnd: 0.60, r: 0.0052 },
      { x0: partX - rx * 0.14, x1: -rx * 0.72, x2: -rx * 0.94, yEnd: 0.34, zEnd: 0.42, r: 0.0048 }
    ];
    for (const b of bangsSpecs) {
      const curve = new THREE.CatmullRomCurve3([
        new V3(b.x0, headY + ry * 0.94, headZ + rz * 0.28),
        new V3(b.x1, headY + ry * 0.76, headZ + rz * (b.zEnd + 0.05)),
        new V3(b.x2, headY + ry * b.yEnd, headZ + rz * b.zEnd)
      ]);
      const rFn = (t) => b.r * H * hs * lerp(1.05, 0.36, Math.pow(t, 1.35));
      addHairMesh(ringsToGeometry(tubeRings(curve, rFn, { steps: 12, radial: 10, flat: 0.46, capStart: true, capEnd: true })));
    }

    // 4. Lọn tóc đỉnh đầu vuốt xuôi nhẹ về sau tạo khối layer mềm khi nhìn nghiêng & sau
    for (let i = 0; i < 4; i++) {
      const u = i / 3;
      const sx = lerp(-rx * 0.22, rx * 0.52, u);
      const curve = new THREE.CatmullRomCurve3([
        new V3(sx, headY + ry * 0.94, headZ + rz * 0.22),
        new V3(sx * 1.05, headY + ry * 0.96, headZ - rz * 0.22),
        new V3(sx * 0.92, headY + ry * 0.68, headZ - rz * 0.74)
      ]);
      addHairMesh(ringsToGeometry(tubeRings(curve, (t) => (0.0052 + 0.0018 * Math.sin(t * Math.PI)) * H * hs, { steps: 12, radial: 8, flat: 0.48, capStart: true, capEnd: true })));
    }

    // 5. Phần mai tóc ôm sát thái dương nối liền mượt xuống trước tai (không tách rời)
    for (const side of [-1, 1]) {
      const templeGeo = new THREE.SphereGeometry(1, 16, 12);
      templeGeo.scale(rx * 0.14, ry * 0.36, rz * 0.22);
      const temple = addHairMesh(templeGeo);
      temple.position.set(side * rx * 0.91, headY + ry * 0.18, headZ + rz * 0.12);
      temple.rotation.z = side * 0.12;
      temple.rotation.y = side * -0.18;
    }
  }
  group.add(hairGroup);
}

// Dựng bàn tay thật 5 ngón tách rõ (lòng bàn tay giải phẫu + ngón cái đối diện + 4 ngón cong tự nhiên có khớp & móng tay)
function addRealisticHands(body, arms, group, mats) {
  const H = body.H;
  const wristR = body.armRad(1);
  const handsGroup = new THREE.Group();
  const addPart = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    handsGroup.add(m);
    return m;
  };

  for (const arm of arms) {
    const side = arm.side;
    const W = arm.W;
    const dir = arm.dir.clone().normalize();
    const out = new V3(side, 0, 0);
    const thick = out.clone().addScaledVector(dir, -out.dot(dir)).normalize(); // mu bàn tay (hướng ra ngoài)
    const across = new V3().crossVectors(dir, thick).normalize();               // chiều ngang bàn tay
    if (across.z < 0) across.negate();                                          // +across hướng ra trước (phía ngón cái)

    const pt = (d, a, t) => W.clone().addScaledVector(dir, d).addScaledVector(across, a).addScaledVector(thick, t);

    // 1. Lòng bàn tay & mu bàn tay nối mượt từ cổ tay (lồng sâu 1.2cm vào cổ tay SDF để không hở khớp)
    const palmLen = 0.052 * H;
    const palmRings = [];
    const nLen = 14, nRad = 24;
    for (let i = 0; i <= nLen; i++) {
      const u = i / nLen;
      const d = lerp(-0.012 * H, palmLen, u);
      // Chiều rộng ngang (across) nở từ cổ tay ra khớp đốt bàn ngón
      const halfW = lerp(wristR * 1.02, 0.022 * H, smoothstep(0.05, 0.85, u)) * (u > 0.88 ? lerp(1, 0.91, (u - 0.88) / 0.12) : 1);
      // Độ dày mu-lòng (thick) dẹt dần từ cổ tay tròn sang lòng bàn tay thanh thoát
      const halfT = lerp(wristR * 0.95, 0.0076 * H, smoothstep(0.0, 0.78, u)) * (u > 0.88 ? lerp(1, 0.82, (u - 0.88) / 0.12) : 1);
      const ring = [];
      for (let j = 0; j < nRad; j++) {
        const ang = (j / nRad) * TAU;
        const ca = Math.cos(ang), st = Math.sin(ang); // ca: along across (+thumb, -pinky); st: along thick (+dorsal, -palm)
        // Gò ngón cái (thenar eminence) đầy nhẹ ở phía +across, -thick
        const thenar = Math.max(0, ca) * Math.max(0, -st) * Math.sin(clamp(u * 1.25, 0, 1) * Math.PI) * 0.0042 * H;
        // Hõm nhẹ giữa lòng bàn tay (palmar cup)
        const cup = -Math.max(0, -st) * (1 - ca * ca) * smoothstep(0.25, 0.75, u) * 0.0018 * H;
        // Khớp đốt bàn ngón (knuckles) nổi nhẹ ở mu bàn tay gần u = 0.9
        const knuckle = Math.max(0, st) * Math.exp(-Math.pow((u - 0.9) / 0.09, 2)) * (0.5 + 0.5 * Math.cos(ca * Math.PI * 3.5)) * 0.0012 * H;
        const aPos = ca * halfW;
        const tPos = st * halfT - thenar + cup + knuckle;
        // Đỉnh khớp ngón hơi vòm tự nhiên (ngón giữa nhô xa nhất, ngón út thụt nhẹ)
        const archD = u > 0.5 ? (u - 0.5) * 2 * (0.0025 * H * (1 - Math.pow(ca - 0.1, 2)) - 0.003 * H * Math.max(0, -ca)) : 0;
        ring.push(pt(d + archD, aPos, tPos));
      }
      palmRings.push(ring);
    }
    // Nắp bo tròn cuối lòng bàn tay để không bị hở giữa các khe ngón
    palmRings.push(Array.from({ length: nRad }, (_, j) => {
      const ang = (j / nRad) * TAU;
      return pt(palmLen + 0.002 * H, Math.cos(ang) * 0.014 * H, Math.sin(ang) * 0.003 * H);
    }));
    addPart(ringsToGeometry(palmRings, true), mats.skin);

    // Hàm tạo 1 ngón tay gồm 3 đốt cong tự nhiên + móng tay ở đầu đốt cuối
    const buildFinger = (baseD, baseA, baseT, len, baseR, curls, fanAcross, hasNail = true) => {
      const p0 = pt(baseD - 0.005 * H, baseA, baseT);
      const p1 = pt(baseD + len * 0.08, baseA + fanAcross * 0.001 * H, baseT);
      let cur = p1.clone();
      const segs = [0.42, 0.32, 0.26];
      const pts = [p0, p1];
      let fDir = dir.clone().addScaledVector(across, fanAcross).normalize();
      for (let s = 0; s < 3; s++) {
        fDir = fDir.clone().addScaledVector(thick, -curls[s]).normalize();
        cur = cur.clone().addScaledVector(fDir, len * segs[s]);
        pts.push(cur.clone());
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const radAt = (t) => {
        const taper = lerp(1.06, 0.72, Math.pow(t, 0.9));
        // Nổi nhẹ ở khớp PIP (t≈0.48) và DIP (t≈0.76)
        const j1 = 0.075 * Math.exp(-Math.pow((t - 0.48) / 0.08, 2));
        const j2 = 0.055 * Math.exp(-Math.pow((t - 0.76) / 0.07, 2));
        return baseR * (taper + j1 + j2);
      };
      addPart(ringsToGeometry(tubeRings(curve, radAt, { steps: 16, radial: 12, flat: 0.94, capStart: true, capEnd: true })), mats.skin);
      if (hasNail) {
        const tipP = curve.getPoint(0.93);
        const tipT = curve.getTangent(0.93).normalize();
        const nailN = thick.clone().addScaledVector(tipT, -thick.dot(tipT)).normalize();
        const nailR = radAt(0.93);
        const nailGeo = new THREE.SphereGeometry(nailR * 0.76, 10, 8);
        nailGeo.scale(0.85, 1.35, 0.35);
        const nail = addPart(nailGeo, mats.nail);
        nail.position.copy(tipP).addScaledVector(nailN, nailR * 0.72);
        const nailX = new V3().crossVectors(tipT, nailN).normalize();
        nail.setRotationFromMatrix(new THREE.Matrix4().makeBasis(nailX, tipT, nailN));
      }
    };

    // 2. Bốn ngón tay (Trỏ, Giữa, Áp út, Út) với tỉ lệ độ dài & độ cong thả lỏng tự nhiên như người thật
    const fingerSpecs = [
      { a: +0.0156 * H, d: palmLen * 0.95, len: 0.044 * H, r: 0.0046 * H, curls: [0.14, 0.24, 0.22], fan: +0.065 }, // Trỏ
      { a: +0.0052 * H, d: palmLen * 1.00, len: 0.049 * H, r: 0.0048 * H, curls: [0.18, 0.30, 0.26], fan: +0.015 }, // Giữa
      { a: -0.0050 * H, d: palmLen * 0.96, len: 0.045 * H, r: 0.0045 * H, curls: [0.22, 0.36, 0.30], fan: -0.032 }, // Áp út
      { a: -0.0144 * H, d: palmLen * 0.87, len: 0.035 * H, r: 0.0038 * H, curls: [0.26, 0.42, 0.34], fan: -0.085 }  // Út
    ];
    for (const f of fingerSpecs) buildFinger(f.d, f.a, -0.0005 * H, f.len, f.r, f.curls, f.fan, true);

    // 3. Ngón cái (Thumb) tách tự nhiên ở phía trước lòng bàn tay, hơi khép nhẹ
    const t0 = pt(0.014 * H, 0.012 * H, -0.0035 * H);
    const td1 = dir.clone().multiplyScalar(0.76).addScaledVector(across, 0.56).addScaledVector(thick, -0.32).normalize();
    const t1 = t0.clone().addScaledVector(td1, 0.019 * H);
    const td2 = dir.clone().multiplyScalar(0.84).addScaledVector(across, 0.34).addScaledVector(thick, -0.42).normalize();
    const t2 = t1.clone().addScaledVector(td2, 0.017 * H);
    const td3 = dir.clone().multiplyScalar(0.86).addScaledVector(across, 0.14).addScaledVector(thick, -0.49).normalize();
    const t3 = t2.clone().addScaledVector(td3, 0.014 * H);
    const thumbCurve = new THREE.CatmullRomCurve3([t0, t1, t2, t3]);
    const thumbRad = (t) => lerp(0.0074, 0.0046, Math.pow(t, 0.85)) * H * (1 + 0.07 * Math.exp(-Math.pow((t - 0.58) / 0.09, 2)));
    addPart(ringsToGeometry(tubeRings(thumbCurve, thumbRad, { steps: 14, radial: 12, flat: 0.92, capStart: true, capEnd: true })), mats.skin);
    // Móng ngón cái
    const tTip = thumbCurve.getPoint(0.92), tTan = thumbCurve.getTangent(0.92).normalize();
    const tNailN = across.clone().multiplyScalar(0.6).addScaledVector(thick, 0.8).normalize();
    const tNailNOrth = tNailN.addScaledVector(tTan, -tNailN.dot(tTan)).normalize();
    const tNailGeo = new THREE.SphereGeometry(0.0042 * H, 10, 8);
    tNailGeo.scale(0.95, 1.32, 0.34);
    const tNail = addPart(tNailGeo, mats.nail);
    tNail.position.copy(tTip).addScaledVector(tNailNOrth, 0.0036 * H);
    const tNailX = new V3().crossVectors(tTan, tNailNOrth).normalize();
    tNail.setRotationFromMatrix(new THREE.Matrix4().makeBasis(tNailX, tTan, tNailNOrth));
  }

  group.add(handsGroup);
}

// Dựng bàn chân giải phẫu chi tiết (cổ chân có 2 mắt cá, gót chân, vòm gan bàn chân cong tự nhiên, mu bàn chân & 5 ngón chân có móng)
function addRealisticFeet(body, group, mats) {
  const H = body.H;
  const ankleR = body.legR(1);
  const feetGroup = new THREE.Group();
  const addPart = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    feetGroup.add(m);
    return m;
  };

  for (const leg of body.legSides) {
    const side = leg.side;
    const ankle = leg.curve.getPoint(1);
    const yaw = side * 0.105; // mũi chân hơi mở tự nhiên ~6 độ
    const fw = new V3(Math.sin(yaw), 0, Math.cos(yaw));
    // +lat luôn hướng ra mép ngoài (phía ngón út); -lat hướng vào mép trong (phía ngón cái & vòm chân)
    const lat = new V3(side * Math.cos(yaw), 0, -side * Math.sin(yaw));
    const base = new V3(ankle.x, 0, ankle.z);
    const fp = (s, l, y) => base.clone().addScaledVector(fw, s).addScaledVector(lat, l).add(new V3(0, y, 0));

    // 1. Khối chuyển tiếp cổ chân + 2 mắt cá chân (mắt cá trong cao hơn mắt cá ngoài đúng giải phẫu)
    const collarGeo = new THREE.CylinderGeometry(ankleR * 0.99, ankleR * 1.06, 0.026 * H, 20);
    const collar = addPart(collarGeo, mats.skin);
    collar.position.copy(fp(-0.001 * H, 0, body.Y.ankle - 0.008 * H));

    const medMalGeo = new THREE.SphereGeometry(0.0078 * H, 12, 10);
    medMalGeo.scale(0.68, 1.05, 1.15);
    const medMal = addPart(medMalGeo, mats.skin);
    medMal.position.copy(fp(-0.002 * H, -(ankleR * 0.86), body.Y.ankle * 0.92));

    const latMalGeo = new THREE.SphereGeometry(0.0072 * H, 12, 10);
    latMalGeo.scale(0.65, 1.0, 1.12);
    const latMal = addPart(latMalGeo, mats.skin);
    latMal.position.copy(fp(-0.005 * H, ankleR * 0.84, body.Y.ankle * 0.78));

    // 2. Thân bàn chân từ gót (s = -0.026*H) tới khớp bàn ngón (s = +0.068*H), có vòm gan chân phía trong
    const sStart = -0.026 * H, sEnd = 0.068 * H;
    const footRings = [];
    const nS = 18, nR = 26;
    for (let i = 0; i <= nS; i++) {
      const u = i / nS;
      const s = lerp(sStart, sEnd, u);
      // Chiều rộng mép trong (-lat) và mép ngoài (+lat) bất đối xứng tự nhiên
      const heelEnv = Math.pow(Math.sin(clamp(u / 0.16, 0, 1) * Math.PI * 0.5), 0.75);
      const frontEnv = u > 0.86 ? lerp(1, 0.88, (u - 0.86) / 0.14) : 1;
      const wIn = lerp(0.0155, 0.0218, smoothstep(0.18, 0.84, u)) * H * heelEnv * frontEnv;
      const wOut = lerp(0.0155, 0.0235, smoothstep(0.16, 0.82, u)) * H * heelEnv * frontEnv;
      // Độ cao mu bàn chân (dorsal): cao nhất ở cổ chân u≈0.26, dốc mượt về đầu ngón
      const topY = (u < 0.28
        ? lerp(0.016, 0.044, smoothstep(0.0, 0.28, u))
        : lerp(0.044, 0.0155, Math.pow((u - 0.28) / 0.72, 0.82))) * H;
      // Vòm gan chân (medial plantar arch): nhấc cong lên ~8mm ở mép trong giữa bàn chân
      const archLift = Math.sin(clamp((u - 0.22) / 0.52, 0, 1) * Math.PI) * 0.0075 * H;
      const ring = [];
      for (let j = 0; j < nR; j++) {
        const ang = (j / nR) * TAU;
        const cl = Math.cos(ang), sy = Math.sin(ang); // cl < 0: medial (-lat), cl > 0: lateral (+lat)
        const lPos = cl < 0 ? cl * wIn : cl * wOut;
        const baseY = 0.001 + (cl < 0 ? archLift * Math.pow(-cl, 0.85) : 0.0008 * H * Math.sin(clamp((u - 0.25) / 0.45, 0, 1) * Math.PI));
        const midY = (baseY + topY) * 0.5;
        const halfH = Math.max((topY - baseY) * 0.5, 0.002 * H);
        // Phần đáy bàn chân ép phẳng hơn khi chạm đất; phần mu tròn mượt
        const shapedSy = sy < 0 ? -Math.pow(-sy, 0.65) : Math.pow(sy, 0.9);
        const yPos = Math.max(0.0008, midY + shapedSy * halfH);
        // Mép mũi bàn chân vát xéo tự nhiên (phía ngón cái dài hơn phía ngón út)
        const sSkew = u > 0.65 ? (u - 0.65) / 0.35 * (-cl * 0.0065 * H) : 0;
        ring.push(fp(s + sSkew, lPos, yPos));
      }
      footRings.push(ring);
    }
    // Đóng kín mũi bàn chân ở mặt trước khớp ngón
    footRings.push(Array.from({ length: nR }, (_, j) => {
      const ang = (j / nR) * TAU;
      const cl = Math.cos(ang);
      return fp(sEnd + 0.003 * H - cl * 0.005 * H, cl * 0.014 * H, 0.008 * H + Math.sin(ang) * 0.004 * H);
    }));
    addPart(ringsToGeometry(footRings, true), mats.skin);

    // 3. Năm ngón chân (ngón cái đầy đặn → 4 ngón tiếp theo nhỏ dần theo đường cong giải phẫu + móng chân)
    const toeSpecs = [
      { s0: 0.068 * H, l: -0.0140 * H, len: 0.0255 * H, r: 0.0070 * H, yawIn: +0.02 }, // Ngón cái
      { s0: 0.068 * H, l: -0.0038 * H, len: 0.0245 * H, r: 0.0046 * H, yawIn: -0.01 }, // Ngón 2
      { s0: 0.065 * H, l: +0.0048 * H, len: 0.0215 * H, r: 0.0042 * H, yawIn: -0.04 }, // Ngón 3
      { s0: 0.060 * H, l: +0.0124 * H, len: 0.0185 * H, r: 0.0038 * H, yawIn: -0.08 }, // Ngón 4
      { s0: 0.054 * H, l: +0.0186 * H, len: 0.0148 * H, r: 0.0035 * H, yawIn: -0.14 }  // Ngón út
    ];
    for (const toe of toeSpecs) {
      const yBase = toe.r * 1.05 + 0.001;
      const tPts = [
        fp(toe.s0 - 0.005 * H, toe.l, yBase + 0.0005 * H),
        fp(toe.s0 + toe.len * 0.36, toe.l + toe.yawIn * toe.len * 0.3, yBase + 0.0012 * H),
        fp(toe.s0 + toe.len * 0.74, toe.l + toe.yawIn * toe.len * 0.65, toe.r * 0.95 + 0.0008),
        fp(toe.s0 + toe.len, toe.l + toe.yawIn * toe.len, toe.r * 0.88 + 0.0008)
      ];
      const tCurve = new THREE.CatmullRomCurve3(tPts);
      const tRad = (t) => toe.r * lerp(1.02, 0.86, t) * (1 + 0.08 * Math.exp(-Math.pow((t - 0.88) / 0.14, 2)));
      addPart(ringsToGeometry(tubeRings(tCurve, tRad, { steps: 10, radial: 10, flat: 0.92, capStart: true, capEnd: true })), mats.skin);
      // Móng chân nhỏ gọn trên mặt mu đầu ngón
      const tipP = tCurve.getPoint(0.88);
      const nailGeo = new THREE.SphereGeometry(toe.r * 0.68, 8, 6);
      nailGeo.scale(0.95, 0.34, 1.05);
      const nail = addPart(nailGeo, mats.nail);
      nail.position.copy(tipP).add(new V3(0, toe.r * 0.72, 0));
      nail.rotation.y = yaw + toe.yawIn * 0.5;
    }
  }

  group.add(feetGroup);
}

// Tạo bản đồ ánh sáng môi trường Studio mềm (PMREM) chạy 100% cục bộ không cần HDR bên ngoài
function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xf7f5f2);

  const panel = (color, w, h, x, y, z, rx, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    envScene.add(m);
  };
  // Đèn softbox chính ấm nhẹ + đèn phụ ánh lạnh pastel + đèn trần sáng
  panel(0xfff9f0, 6, 5, 3.5, 3, 3.5, 0, -Math.PI / 4);
  panel(0xf0eaff, 5, 5, -4, 2.2, 2.5, 0, Math.PI / 3);
  panel(0xffffff, 8, 8, 0, 5.5, 0, Math.PI / 2, 0);
  panel(0xeaf8f2, 6, 4, 0, 2, -4.5, 0, 0);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt;
}

// shape(t, a): độ lệch bán kính theo góc quanh ống (a = π/2 là phía trước) – dùng cho ly/nếp gấp ống quần.
function tubeRings(curve, radiusAt, { t0 = 0, t1 = 1, steps = 48, radial = 28, flat = 1, capStart = false, capEnd = false, shape = null } = {}) {
  const Z = new V3(0, 0, 1);
  const frame = (t) => {
    const P = curve.getPoint(t), T = curve.getTangent(t).normalize();
    const U = new V3().crossVectors(T, Z);
    if (U.lengthSq() < 1e-8) U.set(1, 0, 0);
    U.normalize();
    return { P, T, U, V: new V3().crossVectors(U, T).normalize() };
  };
  const ring = (P, U, V, r, t) => Array.from({ length: radial }, (_, j) => {
    const a = j / radial * TAU, rr = shape && t !== undefined ? r * (1 + shape(t, a)) : r;
    return P.clone().addScaledVector(U, Math.cos(a) * rr * flat).addScaledVector(V, Math.sin(a) * rr);
  });
  const rings = [], capSeg = 6;
  if (capStart) {
    const f = frame(t0), r0 = radiusAt(t0);
    for (let i = capSeg; i >= 1; i--) {
      const b = i / capSeg * Math.PI / 2;
      rings.push(ring(f.P.clone().addScaledVector(f.T, -r0 * Math.sin(b)), f.U, f.V, Math.max(r0 * Math.cos(b), 1e-4)));
    }
  }
  for (let i = 0; i <= steps; i++) {
    const t = lerp(t0, t1, i / steps), f = frame(t);
    rings.push(ring(f.P, f.U, f.V, radiusAt(t), t));
  }
  if (capEnd) {
    const f = frame(t1), r1 = radiusAt(t1);
    for (let i = 1; i <= capSeg; i++) {
      const b = i / capSeg * Math.PI / 2;
      rings.push(ring(f.P.clone().addScaledVector(f.T, r1 * Math.sin(b)), f.U, f.V, Math.max(r1 * Math.cos(b), 1e-4)));
    }
  }
  return rings;
}

// Mẫu (y, x, z, r) dọc một ống chân để tính bao lồi của hai chân theo góc cực.
function sampleLeg(curve, radiusAt, tEnd = 1, n = 80) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = tEnd * i / n, p = curve.getPoint(t);
    return { y: p.y, x: Math.abs(p.x), z: p.z, r: radiusAt(t) };
  });
}

function hullPolar(phi, cx, cz, r) {
  const dx = Math.cos(phi), dz = Math.sin(phi);
  let best = 0;
  for (const sx of [cx, -cx]) {
    const dc = dx * sx + dz * cz, disc = r * r - (sx * sx + cz * cz - dc * dc);
    if (disc >= 0) best = Math.max(best, dc + Math.sqrt(disc));
  }
  if (Math.abs(dz) > 1e-6) {
    for (const zl of [cz + r, cz - r]) {
      const t = zl / dz;
      if (t > 0 && Math.abs(t * dx) <= cx) best = Math.max(best, t);
    }
  }
  return best;
}

function legHullR(S, y, phi, zc) {
  if (!S) return 0;
  const top = S[0], last = S[S.length - 1];
  let x, z, r;
  if (y > top.y) {
    if (S.openTop) return 0;
    if (S.extendTop) return y <= S.extendTop ? hullPolar(phi, top.x, top.z - zc, top.r) : 0;
    const dy = y - top.y;
    if (dy >= top.r) return 0;
    r = Math.sqrt(top.r * top.r - dy * dy); x = top.x; z = top.z;
  } else {
    if (y < last.y) return 0;
    let i = 0;
    while (i < S.length - 2 && S[i + 1].y > y) i++;
    const A = S[i], B = S[i + 1], t = clamp((A.y - y) / ((A.y - B.y) || 1), 0, 1);
    x = lerp(A.x, B.x, t); z = lerp(A.z, B.z, t); r = lerp(A.r, B.r, t);
  }
  return hullPolar(phi, x, z - zc, r);
}

function tAtY(curve, y) {
  let best = 1, bestD = Infinity;
  for (let i = 0; i <= 200; i++) { const t = i / 200, d = Math.abs(curve.getPoint(t).y - y); if (d < bestD) { bestD = d; best = t; } }
  return best;
}

// Bảng tra 2D (y, φ) nội suy song tuyến – để tính các lớp lồng nhau nhanh và làm mượt.
function tabulate(fn, y0, y1, ny = 120, nphi = 128) {
  const data = new Float32Array((ny + 1) * nphi), dy = (y1 - y0) / ny;
  for (let i = 0; i <= ny; i++) for (let j = 0; j < nphi; j++) data[i * nphi + j] = fn(y0 + i * dy, j / nphi * TAU);
  return tableLookup(data, y0, y1, ny, nphi);
}

// Như tabulate nhưng lọc mượt (nhị thức 1-4-6-4-1, tách trục): strideY/strideP = số ô giữa hai mẫu của bộ lọc.
function tabulateSmooth(fn, y0, y1, ny, nphi, strideY, strideP) {
  const src = new Float32Array((ny + 1) * nphi), dy = (y1 - y0) / ny;
  for (let i = 0; i <= ny; i++) for (let j = 0; j < nphi; j++) src[i * nphi + j] = fn(y0 + i * dy, j / nphi * TAU);
  const w = [1, 4, 6, 4, 1], tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let i = 0; i <= ny; i++) for (let j = 0; j < nphi; j++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) s += w[k + 2] * src[i * nphi + (((j + k * strideP) % nphi) + nphi) % nphi];
    tmp[i * nphi + j] = s / 16;
  }
  for (let i = 0; i <= ny; i++) for (let j = 0; j < nphi; j++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) s += w[k + 2] * tmp[clamp(i + k * strideY, 0, ny) * nphi + j];
    out[i * nphi + j] = s / 16;
  }
  return tableLookup(out, y0, y1, ny, nphi);
}

function tableLookup(data, y0, y1, ny, nphi) {
  const dy = (y1 - y0) / ny, invDy = 1 / dy, perRad = nphi / TAU;
  return (y, phi) => {
    let fy = (y - y0) * invDy;
    if (fy < 0) fy = 0; else if (fy > ny) fy = ny;
    let i = fy | 0;
    if (i >= ny) i = ny - 1;
    const ty = fy - i;
    let fp = phi * perRad;
    fp -= Math.floor(fp / nphi) * nphi;
    let j = fp | 0;
    const tp = fp - j;
    if (j >= nphi) j -= nphi;
    const j2 = j + 1 === nphi ? 0 : j + 1, r0 = i * nphi, r1 = r0 + nphi;
    const a = data[r0 + j] + (data[r0 + j2] - data[r0 + j]) * tp;
    const b = data[r1 + j] + (data[r1 + j2] - data[r1 + j]) * tp;
    return a + (b - a) * ty;
  };
}

// Viền gấu / viền cổ / viền tay áo: một ống tròn nhỏ chạy dọc mép vải để mép trông mềm, có độ dày.
function polarRoll(y, R, zc, r, N = 128) {
  const z0 = zc(y);
  const pts = Array.from({ length: N }, (_, j) => {
    const phi = j / N * TAU, rr = Math.max(R(y, phi), 1e-3) - r * 0.25;
    return new V3(rr * Math.cos(phi), y, z0 + rr * Math.sin(phi));
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), N, r, 8, true);
}
function ringRoll(ring, r) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring, true), ring.length * 2, r, 8, true);
}

// Bán kính cực của một ống vải tiết diện elip có chu vi C (m).
const ELLIPSE_F = new Map();
function clothR(C, phi, k = 0.72) {
  let f = ELLIPSE_F.get(k);
  if (f === undefined) { f = 3 * (1 + k) - Math.sqrt((3 + k) * (1 + 3 * k)); ELLIPSE_F.set(k, f); }
  const a = C / (Math.PI * f), b = a * k, c = Math.cos(phi) * b, s = Math.sin(phi) * a;
  return (a * b) / Math.sqrt(c * c + s * s);
}

function roundedBoxGeometry(w, h, d, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const bevel = Math.min(0.008, d / 3);
  const geometry = new THREE.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  geometry.center();
  geometry.computeVertexNormals();
  return geometry;
}

// ---------- Thân liền khối: trường khoảng cách (SDF) + lưới "surface nets" ----------
// Thân, đầu, tay, bàn tay, chân, bàn chân được hợp nhất mềm (smooth union) thành MỘT bề mặt kín,
// rồi lưới hóa và tính pháp tuyến liên tục → không có khớp nối hay đường ráp giữa các bộ phận.

function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function makeCone(a, b, r1, r2) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z, l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2;
  const pad = Math.max(r1, r2);
  return {
    ax: a.x, ay: a.y, az: a.z, bax, bay, baz, l2, rr, a2: l2 - rr * rr, il2: 1 / l2, r1, r2,
    box: [Math.min(a.x, b.x) - pad, Math.min(a.y, b.y) - pad, Math.min(a.z, b.z) - pad, Math.max(a.x, b.x) + pad, Math.max(a.y, b.y) + pad, Math.max(a.z, b.z) + pad]
  };
}

// Khoảng cách tới "nón bo tròn" (Inigo Quilez) – đoạn chi có bán kính thay đổi.
function coneDist(c, px, py, pz) {
  const pax = px - c.ax, pay = py - c.ay, paz = pz - c.az;
  const y = pax * c.bax + pay * c.bay + paz * c.baz, z = y - c.l2;
  const qx = pax * c.l2 - c.bax * y, qy = pay * c.l2 - c.bay * y, qz = paz * c.l2 - c.baz * y;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = y * y * c.l2, z2 = z * z * c.l2;
  const k = Math.sign(c.rr) * c.rr * c.rr * x2;
  if (Math.sign(z) * c.a2 * z2 > k) return Math.sqrt(x2 + z2) * c.il2 - c.r2;
  if (Math.sign(y) * c.a2 * y2 < k) return Math.sqrt(x2 + y2) * c.il2 - c.r1;
  return (Math.sqrt(x2 * c.a2 * c.il2) + y * c.rr) * c.il2 - c.r1;
}

// Elip xoay tùy ý (trục u, v, w trực chuẩn), khoảng cách xấp xỉ.
function makeEllipsoid(center, u, v, w, rx, ry, rz, cutFloor = false) {
  const pad = Math.max(rx, ry, rz);
  return { c: center, u, v, w, rx, ry, rz, cutFloor, box: [center.x - pad, center.y - pad, center.z - pad, center.x + pad, center.y + pad, center.z + pad] };
}
function ellDist(e, px, py, pz) {
  const dx = px - e.c.x, dy = py - e.c.y, dz = pz - e.c.z;
  let lx = (dx * e.u.x + dy * e.u.y + dz * e.u.z) / e.rx, ly = (dx * e.v.x + dy * e.v.y + dz * e.v.z) / e.ry, lz = (dx * e.w.x + dy * e.w.y + dz * e.w.z) / e.rz;
  // "Quả trứng": nửa dưới thon dần về phía cằm (dùng cho đầu trơn trung tính).
  if (e.taper && ly < 0) { const t = 1 - e.taper * Math.min(1, -ly) ** 2; lx /= t; lz /= 1 - (1 - t) * 0.45; }
  const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
  const k1 = Math.sqrt((lx / e.rx) ** 2 + (ly / e.ry) ** 2 + (lz / e.rz) ** 2) || 1e-9;
  const d = k0 * (k0 - 1) / k1;
  return e.cutFloor ? Math.max(d, -py) : d;
}

function boxDist(b, px, py, pz) {
  const dx = Math.max(b[0] - px, 0, px - b[3]), dy = Math.max(b[1] - py, 0, py - b[4]), dz = Math.max(b[2] - pz, 0, pz - b[5]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
const groupBox = (items) => items.reduce((b, it) => [Math.min(b[0], it.box[0]), Math.min(b[1], it.box[1]), Math.min(b[2], it.box[2]), Math.max(b[3], it.box[3]), Math.max(b[4], it.box[4]), Math.max(b[5], it.box[5])], [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);

function chainCones(curve, radiusAt, t0, t1, n) {
  const cones = [];
  let prevP = curve.getPoint(t0), prevR = radiusAt(t0);
  for (let i = 1; i <= n; i++) {
    const t = lerp(t0, t1, i / n), p = curve.getPoint(t), r = radiusAt(t);
    cones.push(makeCone(prevP, p, prevR, r));
    prevP = p; prevR = r;
  }
  return cones;
}

function buildBodySDF(body, arms) {
  const { H, Y, zc, torsoR, yMin, yMax } = body;
  const torsoBox = [-body.shoulderHalf - 0.02, yMin - 0.01, -0.3, body.shoulderHalf + 0.02, yMax + 0.01, 0.3];
  const groups = [];
  // Đầu điêu khắc (hộp sọ + quai hàm & cằm thật hòa mượt), sau đó gắn thêm mặt/tai/tóc độ phân giải cao.
  const hs = body.male ? 1.035 : 1, X = new V3(1, 0, 0), UP = new V3(0, 1, 0);
  const headC = new V3(0, H - 0.064 * H * hs, 0.008 * H);
  const tilt = new V3(0, Math.cos(0.07), Math.sin(0.07)), tiltZ = new V3(0, -Math.sin(0.07), Math.cos(0.07));
  const rx = 0.045 * H * hs, ry = 0.06 * H * hs, rz = 0.0545 * H * hs;
  const headShape = makeEllipsoid(headC, X, tilt, tiltZ, rx, ry, rz);
  headShape.taper = body.male ? 0.16 : 0.22;
  const jawC = new V3(0, headC.y - 0.029 * H * hs, headC.z + 0.011 * H * hs);
  const jawShape = makeEllipsoid(jawC, X, tilt, tiltZ, (body.male ? 0.032 : 0.029) * H * hs, 0.032 * H * hs, 0.038 * H * hs);
  jawShape.taper = body.male ? 0.26 : 0.36;
  body.headMeta = { headC, hs, rx, ry, rz };
  groups.push({ kind: "head", items: [headShape, jawShape], blendItems: 0.022, k: 0.028 });
  for (const arm of arms) {
    // Đầu bắp tay thu nhỏ trong vai; kết thúc gọn ở cổ tay để bàn tay 5 ngón độ phân giải cao gắn khít.
    const armSdfR = (t) => body.armRad(t) * lerp(0.6, 1, smoothstep(0, 0.12, t));
    const upper = chainCones(arm.curve, armSdfR, 0, 0.24, 6), lower = chainCones(arm.curve, body.armRad, 0.24, 1, 14);
    groups.push({ kind: "limbTop", items: upper, k: 0.012 });
    groups.push({ kind: "limb", items: lower, k: 0.014 });
  }
  for (const leg of body.legSides) {
    const upper = chainCones(leg.curve, body.legR, 0, 0.2, 5), lower = chainCones(leg.curve, body.legR, 0.2, 1, 18);
    // Đệm gót nhỏ ẩn trong cổ chân để hòa mượt sang bàn chân 5 ngón độ phân giải cao và giữ gấu quần không lẹm
    const ankle = leg.curve.getPoint(1);
    const heelCap = makeEllipsoid(new V3(ankle.x, 0.024 * H, ankle.z), X, UP, new V3(0, 0, 1), body.legR(1) * 0.96, 0.022 * H, body.legR(1) * 1.05, true);
    groups.push({ kind: "limbTop", items: upper, k: 0.012 });
    groups.push({ kind: "limb", items: lower, foot: heelCap, k: 0.02 });
  }
  for (const g of groups) {
    const extra = [];
    if (g.foot) extra.push(g.foot);
    g.box = groupBox([...g.items, ...extra]);
  }

  const torsoDist = (x, y, z) => {
    const yc = clamp(y, yMin + 1e-4, yMax - 1e-4), z0 = zc(yc), dz = z - z0;
    const r = Math.sqrt(x * x + dz * dz), phi = Math.atan2(dz, x), h = 0.004;
    const R = torsoR(yc, phi), dR = (torsoR(Math.min(yc + h, yMax - 1e-4), phi) - torsoR(Math.max(yc - h, yMin + 1e-4), phi)) / (2 * h);
    let d = (r - R) / Math.sqrt(1 + dR * dR);
    if (y < yMin) d = Math.max(d, yMin - y);
    if (y > yMax) d = Math.max(d, y - yMax);
    return d;
  };

  const sdf = (x, y, z) => {
    const tb = boxDist(torsoBox, x, y, z);
    let d = tb > 0.05 ? 0.05 + tb : torsoDist(x, y, z);
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      if (boxDist(g.box, x, y, z) > d + g.k) continue;
      let gd = Infinity;
      const items = g.items;
      for (let ii = 0; ii < items.length; ii++) {
        const it = items[ii];
        const v = it.l2 !== undefined ? coneDist(it, x, y, z) : ellDist(it, x, y, z);
        gd = g.blendItems && ii > 0 ? smin(gd, v, g.blendItems) : Math.min(gd, v);
      }
      if (g.foot) gd = smin(gd, ellDist(g.foot, x, y, z), 0.016);
      d = g.kind === "limb" ? Math.min(d, gd) : smin(d, gd, g.k);
    }
    return d;
  };

  // Lưới đều, bỏ qua các khối 4×4×4 nằm xa bề mặt.
  const s = clamp(H / 190, 0.0075, 0.0098);
  const all = groupBox([{ box: torsoBox }, ...groups]);
  const ox = all[0] - 2 * s, oy = Math.max(all[1] - 2 * s, -2 * s), oz = all[2] - 2 * s;
  const nx = Math.ceil((all[3] - ox) / s) + 3, ny = Math.ceil((all[4] - oy) / s) + 3, nz = Math.ceil((all[5] - oz) / s) + 3;
  const field = new Float32Array(nx * ny * nz);
  const B = 4, reach = B * s * 0.87 * 1.6 + 0.006;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const ci = Math.min(bi + B / 2, nx - 1), cj = Math.min(bj + B / 2, ny - 1), ck = Math.min(bk + B / 2, nz - 1);
    const dc = sdf(ox + ci * s, oy + cj * s, oz + ck * s);
    const far = Math.abs(dc) > reach;
    for (let k = bk; k < Math.min(bk + B, nz); k++) for (let j = bj; j < Math.min(bj + B, ny); j++) for (let i = bi; i < Math.min(bi + B, nx); i++) {
      field[i + nx * (j + ny * k)] = far ? dc : sdf(ox + i * s, oy + j * s, oz + k * s);
    }
  }
  // Ước lượng nhanh khoảng cách (nội suy lưới đã tính) để bỏ qua các điểm chắc chắn ở xa da.
  const far = new Uint8Array(Math.ceil(nx / B) * Math.ceil(ny / B) * Math.ceil(nz / B));
  for (let bk = 0, n = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B, n++) {
    const ci = Math.min(bi + B / 2, nx - 1), cj = Math.min(bj + B / 2, ny - 1), ck = Math.min(bk + B / 2, nz - 1);
    far[n] = Math.abs(field[ci + nx * (cj + ny * ck)]) > reach ? 1 : 0;
  }
  const nbx = Math.ceil(nx / B), nby = Math.ceil(ny / B);
  const lowerBound = (x, y, z) => {
    const fx = (x - ox) / s, fy = (y - oy) / s, fz = (z - oz) / s;
    if (fx < 0 || fy < 0 || fz < 0 || fx >= nx - 1 || fy >= ny - 1 || fz >= nz - 1) return Infinity;
    const i = fx | 0, j = fy | 0, k = fz | 0;
    const blk = far[((i / B) | 0) + nbx * (((j / B) | 0) + nby * ((k / B) | 0))];
    if (blk) return field[i + nx * (j + ny * k)] - B * s;   // khối xa: chỉ lưu giá trị tâm khối
    const tx = fx - i, ty = fy - j, tz = fz - k, at = (a, b, c) => field[a + nx * (b + ny * c)];
    const c00 = at(i, j, k) + (at(i + 1, j, k) - at(i, j, k)) * tx, c10 = at(i, j + 1, k) + (at(i + 1, j + 1, k) - at(i, j + 1, k)) * tx;
    const c01 = at(i, j, k + 1) + (at(i + 1, j, k + 1) - at(i, j, k + 1)) * tx, c11 = at(i, j + 1, k + 1) + (at(i + 1, j + 1, k + 1) - at(i, j + 1, k + 1)) * tx;
    const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty;
    return c0 + (c1 - c0) * tz - s * 0.5;
  };
  return { sdf, lowerBound, mesh: surfaceNets(field, nx, ny, nz, ox, oy, oz, s, sdf) };
}

function surfaceNets(field, nx, ny, nz, ox, oy, oz, s, sdf) {
  const strides = [1, nx, nx * ny];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cell = new Int32Array(nx * ny * nz);
  const pos = [], idx = [], vals = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const base = i + nx * (j + ny * k);
    let mask = 0;
    for (let c = 0; c < 8; c++) { const v = field[base + corner[c]]; vals[c] = v; if (v < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = vals[a] / (vals[a] - vals[b]);
      sx += (a & 1) + t * ((b & 1) - (a & 1));
      sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
      sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
      n++;
    }
    cell[base] = pos.length / 3;
    pos.push(ox + (i + sx / n) * s, oy + (j + sy / n) * s, oz + (k + sz / n) * s);
    const ijk = [i, j, k];
    for (let d = 0; d < 3; d++) {
      if ((mask & 1) === ((mask >> (1 << d)) & 1)) continue;
      const u = (d + 1) % 3, v = (d + 2) % 3;
      if (ijk[u] === 0 || ijk[v] === 0) continue;
      const du = strides[u], dv = strides[v];
      const a = cell[base], b = cell[base - du], c = cell[base - du - dv], e = cell[base - dv];
      if (mask & 1) idx.push(a, b, c, a, c, e); else idx.push(a, e, c, a, c, b);
    }
  }
  // Kéo từng đỉnh về đúng mặt cong (một bước Newton theo gradient của SDF) cho bề mặt trơn.
  const h = s * 0.5;
  for (let p = 0; p < pos.length; p += 3) {
    const x = pos[p], y = pos[p + 1], z = pos[p + 2], d = sdf(x, y, z);
    const gx = sdf(x + h, y, z) - d, gy = sdf(x, y + h, z) - d, gz = sdf(x, y, z + h) - d;
    const g2 = (gx * gx + gy * gy + gz * gz) / (h * h);
    if (g2 < 1e-6) continue;
    const step = clamp(d / g2, -s, s) / h;
    pos[p] = x - step * gx; pos[p + 1] = Math.max(0, y - step * gy); pos[p + 2] = z - step * gz;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return geometry;
}

const BODY_CACHE = new Map();

// Khoảng đệm tối thiểu giữa da và mặt trong của vải (m). Áo lớn hơn quần/váy để luôn phủ ra ngoài lớp dưới.
const GAP = { bottom: 0.0055, top: 0.0085 };

// Đẩy điểm p ra ngoài da tới khoảng cách gap theo gradient của SDF (2 vòng lặp là đủ hội tụ).
function pushOut(sdf, p, gap, maxDepth = 0.03) {
  for (let it = 0; it < 2; it++) {
    const d = sdf(p.x, p.y, p.z);
    if (d >= gap || d < -maxDepth) return false;
    const h = 0.002, gx = sdf(p.x + h, p.y, p.z) - d, gy = sdf(p.x, p.y + h, p.z) - d, gz = sdf(p.x, p.y, p.z + h) - d;
    const len = Math.hypot(gx, gy, gz);
    if (len < 1e-9) return false;
    const k = (gap - d) / len;
    p.x += gx * k; p.y += gy * k; p.z += gz * k;
  }
  return true;
}

// Va chạm vải–da: mọi đỉnh của lớp vải nằm sát/dưới da được đẩy ra theo pháp tuyến của da.
// Bỏ qua đỉnh ở sâu trong thân (vd. gốc tay áo nằm khuất trong vai) để không tạo mảng vải thừa.
function projectCloth(geometry, body, gap) {
  const pos = geometry.attributes.position, p = new V3(), sdf = body.sdf;
  let moved = 0;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    if (body.lowerBound(p.x, p.y, p.z) > gap) continue;
    if (pushOut(sdf, p, gap, 0.02)) { pos.setXYZ(i, p.x, p.y, p.z); moved++; }
  }
  if (moved) { pos.needsUpdate = true; geometry.computeVertexNormals(); geometry.computeBoundingSphere(); }
  return moved;
}

// ---------- Dựng toàn bộ người + trang phục ----------

function buildFigure(params, mats) {
  const body = makeBody(params);
  const { L, Y, Yf, H, torsoR, zc } = body;
  const group = new THREE.Group();
  const add = (geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  // Lớp vải: sau khi có thân SDF, từng đỉnh được đẩy ra ngoài da tối thiểu `gap` (xem projectCloth).
  const clothMeshes = [];
  const cloth = (geometry, material, gap) => { const mesh = add(geometry, material); clothMeshes.push({ mesh, gap }); return mesh; };
  const g = params.garment || {};
  // Kiểu trang phục: shirt (sơ mi cổ đức tay dài), polo (cổ bẻ tay ngắn, sọc ngang), dress (đầm sát nách),
  // pants (quần ống suông), skirt (chân váy dài), tee (áo phối mặc định khi sản phẩm là đồ phần dưới).
  const style = g.style || (g.kind === "bottom" ? "pants" : "tee");
  const isBottomProduct = g.kind === "bottom";
  const isDress = g.kind === "dress";
  const bottom = isDress ? "none" : isBottomProduct ? (style === "skirt" ? "skirt" : "pants") : params.bottom === "skirt" ? "skirt" : "pants";
  const topStyle = isBottomProduct ? "tee" : style;
  const ratio = (garment, bodyC, lo, hi, fallback) => Number(garment) > 0 && bodyC > 0 ? clamp(Number(garment) / bodyC, lo, hi) : fallback;
  const hipY = Y.hip, waistY = Y.waist;
  // Vải rủ xuống: không thể ôm ngược vào phần lõm dưới chỗ nhô (dưới ngực, dưới mông).
  const draped = (fn, y, phi) => {
    let R = fn(y, phi);
    for (let k = 1; k <= 6; k++) {
      const d = k * 0.012, above = fn(y + d, phi);
      if (above > 0) R = Math.max(R, above - d * 0.55);
    }
    return R;
  };

  // Thân trần được dựng liền khối (SDF) sau khi đã biết góc tay – xem cuối hàm.
  const legSides = [-1, 1].map((side) => ({ side, curve: body.legCurve(side) }));
  body.legSides = legSides;
  const bodyLegS = sampleLeg(legSides[1].curve, body.legR);

  const frontPhi = Math.PI / 2;
  // --- Phần dưới: quần hoặc chân váy (loại trừ nhau) ---
  let pantsUpperR = () => 0, pantsLegS = null, skirtR = () => 0, bottomTopY = 0;
  let pantsHemY = 0, skirtHemY = 0;
  if (bottom === "pants") {
    const pw = isBottomProduct ? ratio(g.waist, body.waistC * 100, 1, 1.3, 1.03) : 1.03;
    const ph = isBottomProduct ? ratio(g.hip, body.hipC * 100, 1, 1.3, 1.06) : 1.06;
    const topY = Yf(L.waist - 0.015);
    const lengthM = isBottomProduct && Number(g.length) > 0 ? Number(g.length) / 100 : topY - Y.ankle * 0.75;
    const hemY = clamp(topY - lengthM, 0.035 * H, Yf(L.crotch - 0.05));
    pantsHemY = hemY;
    // Vải quần: ống elip theo chu vi eo/mông của size; chỗ nào người lớn hơn thì vải căng theo người.
    const circAt = monotone([hipY, waistY], [body.hipC * ph, body.waistC * pw]);
    const crotchY = Y.crotch, lowHipY = Y.lowHip;
    // Quần ống suông / ống rộng (sản phẩm): tách rõ 2 ống quần có khe hở giữa 2 chân (không dính thành chân váy!)
    const wide = isBottomProduct && style === "pants";
    const isBarrel = wide && Number(g.thigh) > 64;
    let rT = wide
      ? Math.max(Number(g.thigh) > 0 ? clamp(Number(g.thigh), 42, 92) / 100 / TAU : 0, body.thighR * 1.06) + 0.005
      : body.thighR * ph + 0.005;
    if (wide) rT = Math.min(rT, 0.112);
    if (wide) rT = Math.max(rT, Math.min(0.108, (clothR(body.hipC * ph, 0, 0.74) - Math.abs(legSides[1].curve.getPoint(0).x)) + 0.002));
    const pantsLegR = wide
      ? (t) => {
          const barrelBulge = isBarrel ? Math.sin(t * Math.PI) * 0.014 : 0;
          return Math.max(body.legR(t) * 1.05 + 0.008, rT * lerp(1, isBarrel ? 0.84 : 0.88, smoothstep(0, 1, t)) + barrelBulge);
        }
      : (t) => Math.max(body.legR(t) * 1.04 + 0.008, rT * (t < 0.45 ? lerp(1, 0.84, t / 0.45) : lerp(0.84, 0.8, (t - 0.45) / 0.55)));
    // Tạo hình ống quần: ép nhẹ mặt trong ống quần hướng về trục giữa + ly đứng & nếp rủ tự nhiên ở đầu gối/cổ chân!
    const makeLegShape = (side) => (t, a) => {
      const cosA = Math.cos(a);
      const towardCenter = side > 0 ? Math.max(0, -cosA) : Math.max(0, cosA);
      const legCenterX = Math.abs(legSides[1].curve.getPoint(t).x);
      const curR = pantsLegR(t);
      const maxInner = Math.max(body.legR(t) + 0.008, legCenterX - 0.008);
      const innerClamp = curR > maxInner ? -((curR - maxInner) / Math.max(curR, 1e-4)) * Math.pow(towardCenter, 1.35) * smoothstep(0.05, 0.24, t) : 0;
      const frontCrease = wide ? 0.032 * gauss(angleDiff(a, Math.PI / 2), 0.19) * smoothstep(0, 0.25, t) : 0.012 * gauss(angleDiff(a, Math.PI / 2), 0.24) * smoothstep(0.1, 0.35, t);
      // Nếp gấp vải nhẹ sau khoeo gối & gần gấu quần
      const kneeFold = 0.014 * Math.exp(-Math.pow((t - 0.52) / 0.075, 2)) * Math.sin(t * 58 + a * 2) * smoothstep(0.1, 0.7, Math.max(0, -Math.sin(a)));
      const hemDrape = 0.01 * smoothstep(0.76, 1.0, t) * Math.sin(a * 4 + t * 18);
      return innerClamp + frontCrease + kneeFold + hemDrape;
    };
    // Hai ly xếp mỗi bên phía trước, từ cạp tỏa xuống và mờ dần trên đùi.
    const pleat = (y, phi) => {
      if (!wide) return 0;
      const fade = smoothstep(Y.crotch - 0.02, topY - 0.03, y);
      let v = 0;
      for (const c of [0.42, 0.62]) v += gauss(angleDiff(phi, Math.PI / 2 - c), 0.06) + gauss(angleDiff(phi, Math.PI / 2 + c), 0.06);
      return 0.0038 * v * fade;
    };
    const tHem = tAtY(legSides[1].curve, hemY), tTop = tAtY(legSides[1].curve, crotchY + 0.004 * H);
    // Bao của hai ống quần, kéo dài thẳng lên trên đáy quần: phần thân quần chuyển mượt từ mông xuống hai ống.
    pantsLegS = sampleLeg(legSides[1].curve, pantsLegR, tHem).filter((s) => s.y <= crotchY + 0.004 * H);
    pantsLegS.openTop = true;
    const seatBottom = crotchY - 0.004 * H, seatBlendTop = lowHipY + 0.01 * H;
    const pantsLegExt = Object.assign([...pantsLegS], { extendTop: seatBlendTop });
    const pantsRaw = (y, phi) => {
      if (y > topY || y < seatBottom) return 0;
      const legs = legHullR(pantsLegExt, y, phi, zc(y)) + 0.002 * smoothstep(seatBottom, seatBottom + 0.03, y);
      const thighs = legHullR(bodyLegS, y, phi, zc(y)) + 0.0075;
      const fitted = Math.max(torsoR(y, phi, true) + 0.006, thighs);
      const cloth = Math.max(fitted, clothR(circAt(Math.max(y, hipY)), phi, 0.74));
      return Math.max(lerp(legs, cloth, smoothstep(seatBottom, seatBlendTop, y)), thighs, torsoR(y, phi, true) + 0.006) + pleat(y, phi);
    };
    const pantsTab = tabulate((y, phi) => draped(pantsRaw, y, phi), seatBottom, topY, 80, wide ? 160 : 96);
    pantsUpperR = (y, phi) => (y > topY || y < seatBottom ? 0 : pantsTab(y, phi));
    const seatYs = [seatBottom - 0.003, ...range(seatBottom, topY, 80)];
    cloth(ringsToGeometry(polarRings(seatYs, (y, phi) => (y < seatBottom ? 0.001 : pantsUpperR(y, phi)), zc, wide ? 160 : 96)), mats.pants, GAP.bottom);
    // Đai cạp quần nổi khối (waistband ~3.4 cm) + viền may trên dưới
    const wbBottom = topY - 0.034;
    cloth(ringsToGeometry(polarRings(range(wbBottom, topY, 6), (y, phi) => pantsUpperR(y, phi) + 0.0022, zc, 96)), mats.pants, GAP.bottom + 0.0015);
    cloth(polarRoll(topY - 0.003, (y, phi) => pantsUpperR(y, phi) + 0.002, zc, 0.0042, 96), mats.pants, GAP.bottom + 0.0015);
    cloth(polarRoll(wbBottom, (y, phi) => pantsUpperR(y, phi) + 0.0022, zc, 0.0018, 96), mats.pants, GAP.bottom + 0.0015);

    // 5 đỉa quần (belt loops) ôm dọc quanh cạp quần
    const loopPhis = [frontPhi - 0.46, frontPhi + 0.46, 0.08, Math.PI - 0.08, -Math.PI / 2];
    for (const lp of loopPhis) {
      const lPts = range(wbBottom - 0.002, topY + 0.001, 5).map((y) => {
        const rr = pantsUpperR(Math.min(y, topY - 1e-4), lp) + 0.0046;
        return new V3(rr * Math.cos(lp), y, zc(y) + rr * Math.sin(lp));
      });
      cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lPts), 8, 0.0032, 6, false), mats.pants, GAP.bottom + 0.0025);
    }

    // Nút cạp quần kim loại + đường moi quần hình chữ J (fly placket)
    const btnGeo = new THREE.CylinderGeometry(0.0066, 0.0066, 0.0032, 16);
    btnGeo.rotateX(Math.PI / 2);
    const wbMidY = topY - 0.017;
    const btn = add(btnGeo, mats.metal);
    btn.position.set(0, wbMidY, zc(wbMidY) + pantsUpperR(wbMidY, frontPhi) + 0.0055);
    const flyBot = Math.max(crotchY + 0.025, wbBottom - 0.13);
    const flyPts = range(0, 1, 14).map((u) => {
      const y = lerp(wbBottom, flyBot, u);
      const phi = frontPhi - 0.11 * (1 - Math.pow(Math.max(0, (u - 0.72) / 0.28), 1.6));
      const rr = pantsUpperR(y, phi) + 0.0028;
      return new V3(rr * Math.cos(phi), y, zc(y) + rr * Math.sin(phi));
    });
    cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(flyPts), 16, 0.0018, 6, false), mats.pants, GAP.bottom + 0.002);

    // Miệng túi quần trước cong hai bên hông & đường viền túi sau tinh tế
    for (const side of [-1, 1]) {
      const fPocketPts = range(0, 1, 12).map((u) => {
        const phi = frontPhi + side * lerp(0.54, 1.32, u);
        const y = lerp(wbBottom - 0.004, wbBottom - 0.095, Math.pow(u, 0.85));
        const rr = pantsUpperR(y, phi) + 0.0026;
        return new V3(rr * Math.cos(phi), y, zc(y) + rr * Math.sin(phi));
      });
      cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fPocketPts), 14, 0.002, 6, false), mats.pants, GAP.bottom + 0.002);

      // Viền túi sau (welt / patch pocket)
      const bpY = lerp(hipY, wbBottom, 0.56);
      const bPocketPts = range(0, 1, 10).map((u) => {
        const phi = -Math.PI / 2 + side * lerp(0.18, 0.74, u);
        const rr = pantsUpperR(bpY, phi) + 0.0028;
        return new V3(rr * Math.cos(phi), bpY, zc(bpY) + rr * Math.sin(phi));
      });
      cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bPocketPts), 12, 0.0022, 6, false), mats.pants, GAP.bottom + 0.002);
    }

    // Hai ống quần độc lập bắt đầu ngay dưới đáy quần, tách rõ khe giữa 2 chân
    for (const { side, curve } of legSides) {
      const legShape = makeLegShape(side);
      cloth(ringsToGeometry(tubeRings(curve, pantsLegR, { t0: tTop, t1: tHem, steps: 64, radial: wide ? 48 : 34, shape: legShape })), mats.pants, GAP.bottom);
      cloth(ringRoll(tubeRings(curve, (t) => pantsLegR(t) - 0.0005, { t0: tHem, t1: tHem, steps: 1, radial: 48, shape: legShape })[0], 0.0048), mats.pants, GAP.bottom);
    }
    bottomTopY = topY;
  } else if (bottom === "skirt") {
    // Chân váy sản phẩm (lụa dáng dài): cạp theo "Rộng eo", hông theo "Rộng hông", gấu theo "Dài chân váy".
    // Chân váy phối mặc định: dáng chữ A ngang gối.
    const silk = isBottomProduct && style === "skirt";
    const topY = waistY + (silk ? 0.01 : 0.005);
    const hemY = silk && Number(g.length) > 0 ? clamp(topY - Number(g.length) / 100, 0.07 * H, Yf(L.knee - 0.02)) : Yf(L.knee - 0.02);
    skirtHemY = hemY;
    const sk = silk ? ratio(g.hip, body.hipC * 100, 1, 1.3, 1.04) : 1, wk = silk ? ratio(g.waist, body.waistC * 100, 1, 1.25, 1.02) : 1;
    const circSk = monotone([hipY, waistY], [body.hipC * sk, body.waistC * wk]);
    const upper = (y, phi) => Math.max(torsoR(y, phi) + 0.006, silk ? clothR(circSk(Math.min(y, waistY)), phi, 0.74) : 0);
    const flare = silk ? 0.36 : 0.22;
    const skirtRaw = (y, phi) => {
      if (y > topY || y < hemY) return 0;
      const inner = Math.max(torsoR(y, phi), legHullR(bodyLegS, y, phi, zc(y)));
      const u = y >= hipY ? 0 : (hipY - y) / (hipY - hemY);
      const base = y >= hipY ? upper(y, phi) : upper(hipY, phi) * (1 + flare * Math.pow(u, 1.15));
      // Nếp rủ đa tần sâu tự nhiên về phía gấu
      const fold = silk
        ? (0.0014 + 0.021 * Math.pow(u, 1.25)) * (0.58 * Math.sin(6 * phi + 0.5) + 0.42 * Math.sin(11 * phi + 2.1 + y * 4))
        : (0.0018 + 0.014 * Math.pow(u, 1.18)) * (0.62 * Math.sin(9 * phi + 0.5) + 0.38 * Math.sin(15 * phi + 2.1 + y * 5));
      return Math.max(base + fold, inner + 0.008);
    };
    const skirtTab = tabulate(skirtRaw, hemY, topY, silk ? 140 : 88, 192);
    skirtR = (y, phi) => (y > topY || y < hemY ? 0 : skirtTab(y, phi));
    cloth(ringsToGeometry(polarRings(range(hemY, topY, silk ? 124 : 84), skirtR, zc, 136)), mats.skirt, GAP.bottom);
    cloth(polarRoll(hemY + 1e-5, skirtR, zc, 0.0046), mats.skirt, GAP.bottom);
    // Đai cạp váy sắc nét
    const skWbBot = topY - 0.028;
    cloth(ringsToGeometry(polarRings(range(skWbBot, topY, 5), (y, phi) => skirtR(y, phi) + 0.002, zc, 96)), mats.skirt, GAP.bottom + 0.0015);
    cloth(polarRoll(topY - 0.003, (y, phi) => skirtR(y, phi) + 0.002, zc, 0.004, 96), mats.skirt, GAP.bottom + 0.0015);
    cloth(polarRoll(skWbBot, (y, phi) => skirtR(y, phi) + 0.002, zc, 0.0016, 96), mats.skirt, GAP.bottom + 0.0015);
    bottomTopY = topY;
  }
  const bottomR = (y, phi) => Math.max(pantsUpperR(y, phi), legHullR(pantsLegS, y, phi, zc(y)), skirtR(y, phi));
  // Lớp trong mà áo phủ lên. Ngay trên cạp quần/váy, áo được đỡ chuyển tiếp mềm (không tạo gờ bậc thang).
  const innerOfTop = (y, phi) => {
    let inner = Math.max(torsoR(y, phi, true), legHullR(bodyLegS, y, phi, zc(y)), bottomR(y, phi));
    if (bottomTopY && y > bottomTopY && y < bottomTopY + 0.06) {
      const t = smoothstep(bottomTopY, bottomTopY + 0.06, y);
      inner = Math.max(inner, lerp(bottomR(bottomTopY - 1e-4, phi), torsoR(y, phi, true), t));
    }
    return inner;
  };

  // --- Áo: co giãn từng vùng theo bảng size (vai, ngực, eo, mông, dài) ---
  const isTopProduct = !isBottomProduct;
  const sC = isTopProduct ? ratio(g.chest, body.chestC * 100, 1, 1.36, 1.08) : 1.08;
  const sW = isTopProduct ? ratio(g.waist, body.waistC * 100, 1, 1.38, 1.1) : 1.1;
  // Đầm chữ A: "Rộng hông" lớn là độ xòe của tà – ở ngang hông chỉ nới vừa phải, phần dư dồn xuống gấu.
  const sHraw = isTopProduct ? ratio(g.hip, body.hipC * 100, 1, 1.6, 1.08) : 1.08;
  const sH = isDress ? Math.min(sHraw, 1.1) : Math.min(sHraw, 1.45);
  const dressFlare = isDress ? clamp(0.22 + (sHraw - sH) * 1.1, 0.22, 0.7) : 0;
  const sSh = isTopProduct ? ratio(g.shoulder, body.shoulderCm, 1, 1.3, 1) : 1;
  const armpitY = Y.armpit, shoulderY = Y.shoulder, trapY = Y.trap, bustY = Y.bust;
  // Chu vi thân áo theo độ cao lấy từ bảng size; vải hoặc căng theo người (chật) hoặc buông theo chu vi áo (rộng).
  const circAt = monotone([hipY, waistY, bustY, armpitY], [body.hipC * sH, body.waistC * sW, body.chestC * sC, body.chestC * sC]);
  const shoulderBlendTop = lerp(shoulderY, trapY, 0.5);
  // Đầm sát nách: cổ thuyền hơi khoét thấp hơn cổ áo.
  const shirtTop = Yf(L.torsoTop - (isDress ? 0.012 : 0.005));
  const lengthM = isTopProduct && Number(g.length) > 0 ? Number(g.length) / 100 : trapY - Yf(L.highHip - 0.02);
  // Áo: gấu nằm giữa eo và dưới đáy chậu (áo khoác hoặc áo thun dáng ngắn / mini có thể lên sát eo); đầm: gấu dài qua gối.
  const maxTopHem = (topStyle === "jacket" || topStyle === "tee") ? Yf(L.waist + 0.015) : Yf(L.waist - 0.03);
  const shirtHem = isDress ? clamp(trapY - lengthM, 0.1 * H, Y.knee - 0.04) : clamp(trapY - lengthM, Yf(L.crotch - 0.11), maxTopHem);
  const legsInside = (y, phi) => legHullR(bodyLegS, y, phi, zc(y));
  const shirtOwn = (y, phi) => {
    if (y > shirtTop || y < shirtHem) return 0;
    const yy = Math.max(y, hipY);
    const fitted = torsoR(yy, phi, true) * (1 + (sSh - 1) * 0.35 * smoothstep(armpitY, shoulderY, yy) * Math.cos(phi) ** 2) + 0.005;
    const loose = clothR(circAt(Math.min(yy, armpitY)), phi);
    let own = Math.max(fitted, lerp(loose, fitted, smoothstep(armpitY, shoulderBlendTop, yy)));
    const slack = Math.max(0, loose - fitted);
    if (isDress) {
      // Thân đầm chữ A: từ hông tà xòe dần xuống gấu, nếp rủ mềm sâu dần; luôn bao ngoài hai chân.
      const u = y >= hipY ? 0 : (hipY - y) / (hipY - shirtHem);
      const fold = (0.0012 + 0.014 * Math.pow(u, 1.2)) * (0.62 * Math.sin(8 * phi + 0.4) + 0.38 * Math.sin(13 * phi + 2.3 + y * 5));
      own = own * (1 + dressFlare * Math.pow(u, 1.1)) + fold + Math.min(0.004, slack * 0.15) * smoothstep(bustY, hipY, y) * Math.sin(7 * phi + y * 9);
      return Math.max(own, legsInside(y, phi) + 0.01);
    }
    // Độ rủ tự nhiên: vải dư tạo nếp rủ mềm theo trọng lực + nếp nhẹ dưới ngực & hai bên eo
    const drape = smoothstep(bustY + 0.02, shirtHem, y);
    const fold = (Math.min(0.0058, slack * 0.24) + 0.0014) * drape * (0.58 * Math.sin(7 * phi + y * 9.5) + 0.42 * Math.sin(12 * phi + 1.3 - y * 6.5));
    const flare = Math.min(slack, 0.022) * 0.35 * smoothstep(shirtHem + 0.07, shirtHem, y);
    return own + fold + flare;
  };
  // Vải áo không ôm vào khe/lõm của lớp bên trong: lấy bao "căng ngang" theo góc (gần với bao lồi) và rủ thẳng xuống.
  const innerTab = tabulate(innerOfTop, shirtHem - 0.02, shirtTop + 0.08);
  const ownTab = tabulate((y, phi) => (y > shirtTop || y < shirtHem ? 0 : draped(shirtOwn, y, phi)), shirtHem, shirtTop);
  const spannedTab = tabulate((y, phi) => {
    let R = 0;
    for (const d of [-0.32, -0.16, 0, 0.16, 0.32]) R = Math.max(R, innerTab(y, phi + d) * Math.cos(d));
    return R;
  }, shirtHem - 0.02, shirtTop + 0.08);
  const underTab = tabulate((y, phi) => draped(spannedTab, y, phi), shirtHem, shirtTop);
  // Làm mượt mặt áo (lọc Gauss theo độ cao và góc): xóa các nếp gãy chữ V do lớp trong tạo ra.
  // Chỗ nào bộ lọc làm vải lún vào da thì bước projectCloth sẽ đẩy ra lại.
  const smoothNy = isDress ? 170 : 110, cellY = (shirtTop - shirtHem) / smoothNy;
  const smoothTab = tabulateSmooth((y, phi) => Math.max(ownTab(y, phi), underTab(y, phi) + 0.008), shirtHem, shirtTop, smoothNy, 128, Math.max(1, Math.round(0.013 / cellY)), 1);
  const shirtR = (y, phi) => (y > shirtTop || y < shirtHem ? 0 : Math.max(smoothTab(y, phi), underTab(y, phi) + 0.004));
  cloth(ringsToGeometry(polarRings(range(shirtHem, shirtTop, isDress ? 150 : 96), shirtR, zc, 136)), mats.top, GAP.top);
  cloth(polarRoll(shirtHem + 1e-5, shirtR, zc, 0.0045), mats.top, GAP.top);
  if (topStyle !== "shirt" && topStyle !== "polo" && topStyle !== "jacket") {
    // Cổ áo thun / đầm bo gân dẹt cao ~1.6cm ôm tự nhiên quanh chân cổ + đường viền chỉ nổi tinh tế
    const ribBot = shirtTop - 0.015;
    const ribTop = shirtTop + (isDress ? 0.002 : 0.006);
    const ribRings = range(0, 1, 5).map((v) => {
      const y = lerp(ribBot, ribTop, v);
      const rOff = 0.0024 * Math.sin(v * Math.PI) + 0.0014;
      const z0 = zc(y);
      return Array.from({ length: 96 }, (_, j) => {
        const phi = (j / 96) * TAU;
        const baseR = y <= shirtTop ? shirtR(y, phi) : Math.max(torsoR(y, phi, true) + 0.006, shirtR(shirtTop - 1e-4, phi) * lerp(1, 0.94, (y - shirtTop) / 0.008));
        const rr = Math.max(baseR + rOff, 1e-3);
        return new V3(rr * Math.cos(phi), y, z0 + rr * Math.sin(phi));
      });
    });
    cloth(ringsToGeometry(ribRings, true), mats.top, GAP.top + 0.001);
    cloth(polarRoll(ribBot, (y, phi) => shirtR(y, phi) + 0.0018, zc, 0.0015, 96), mats.top, GAP.top + 0.001);
  }
  // Cập nhật tọa độ mép gấu cho shader đường chỉ may viền gấu đôi (topstitching)
  if (mats.top?.userData?.sf) { mats.top.userData.sf.sfHemY.value = shirtHem; mats.top.userData.sf.sfTopY.value = shirtTop; }
  if (mats.pants?.userData?.sf) { mats.pants.userData.sf.sfHemY.value = pantsHemY; mats.pants.userData.sf.sfTopY.value = bottomTopY; }
  if (mats.skirt?.userData?.sf) { mats.skirt.userData.sf.sfHemY.value = skirtHemY; mats.skirt.userData.sf.sfTopY.value = bottomTopY; }

  // Hiệu ứng vải: sọc ngang cho polo; khoét nách cho đầm sát nách; Fit Heatmap & nếp căng trên đúng phần sản phẩm.
  const hm = params.heatmap || {};
  const heatActive = !!hm.enabled;
  const applyHeatUniforms = (mat, on) => {
    const sf = mat?.userData?.sf;
    if (!sf) return;
    sf.sfHeat.value = on ? 1 : 0;
    sf.sfHeatY.value.set(Y.hip, Y.waist, Y.bust, Y.shoulder);
    sf.sfTight.value.set(
      hm.chest === 4 ? 1 : hm.chest === 2 ? 0.35 : 0,
      hm.waist === 4 ? 1 : hm.waist === 2 ? 0.35 : 0,
      hm.hip === 4 ? 1 : hm.hip === 2 ? 0.35 : 0
    );
    if (!on) return;
    sf.sfHeatC0.value.setHex(heatColorOf(hm.thigh));
    sf.sfHeatC1.value.setHex(heatColorOf(hm.hip));
    sf.sfHeatC2.value.setHex(heatColorOf(hm.waist));
    sf.sfHeatC3.value.setHex(heatColorOf(hm.chest));
    sf.sfHeatC4.value.setHex(heatColorOf(hm.shoulder));
  };
  applyHeatUniforms(mats.top, heatActive && !isBottomProduct);
  applyHeatUniforms(mats.pants, heatActive && isBottomProduct && style === "pants");
  applyHeatUniforms(mats.skirt, heatActive && isBottomProduct && style === "skirt");
  if (heatActive && !isBottomProduct) mats.collar.color.setHex(heatColorOf(hm.shoulder));

  const weaveCode = params.fabric === "high" ? 3 : params.fabric === "none" ? 1 : 2;
  for (const m of [mats.top, mats.pants, mats.skirt]) {
    if (m?.userData?.sf) m.userData.sf.sfWeave.value = weaveCode;
  }

  const fx = mats.top.userData.sf;
  if (fx) {
    fx.sfStripe.value = !heatActive && !params.frontImageActive && !!params.striped ? 1 : 0;
    fx.sfCut.value = isDress ? 1 : 0;
    fx.sfFrontOn.value = !heatActive && !isBottomProduct && params.frontImageActive ? 1 : 0;
    fx.sfFrontBox.value.set(Math.max(body.chestA * 1.18, 0.19), shirtHem, Math.min(shirtTop, Y.shoulder + 0.01), 0);
    if (isDress) {
      fx.sfCutY0.value = armpitY - 0.03;
      fx.sfCutY1.value = lerp(shoulderY, trapY, 0.5);
      fx.sfCutX0.value = body.chestA * 1.35;
      fx.sfCutX1.value = clamp(Number(g.shoulder) > 0 ? Number(g.shoulder) / 200 : lerp(body.nR, body.shoulderHalf, 0.6), body.nR + 0.03, body.shoulderHalf * 0.82);
    }
  }

  // --- Cổ áo & chi tiết may đo: sơ mi (cổ đức + nẹp + túi ngực + đường cầu vai sau), polo (cổ bẻ + nẹp), áo khoác (cổ đứng + áo lót trong + khóa kéo + túi xéo + bo gấu) ---
  const extras = [];   // nẹp, cúc… đặt sau khi vải đã được đẩy ra khỏi da
  if (topStyle === "shirt" || topStyle === "polo") {
    const polo = topStyle === "polo";
    const collarMat = mats.collar || mats.top;
    const yBase = shirtTop - 0.006, standH = polo ? 0.024 : 0.028, yTop = yBase + standH;
    const rStand = (phi) => torsoR(yBase, phi, true) + 0.009;
    const standOpen = polo ? 0.16 : 0.06;
    const standRings = range(0, 1, 8).map((v) => arcRing(frontPhi + standOpen, frontPhi + TAU - standOpen, 72, (phi) => [lerp(yBase, yTop, v), rStand(phi) * (1 - 0.05 * v)], zc));
    cloth(ringsToGeometry(standRings, false), collarMat, GAP.top + 0.003);
    // Lá cổ: mép trước mở rộng dần xuống dưới; sơ mi có hai đầu nhọn dài hơn.
    const fallH = polo ? 0.04 : 0.048, pointy = polo ? 0.35 : 0.75;
    const fallAt = (u, phi, sNorm) => {
      const e = Math.min(sNorm, 1 - sNorm), edge = Math.exp(-(e * e) / 0.0036);
      const y = yTop + 0.002 - u * fallH * (1 + pointy * edge);
      const base = rStand(phi) * 0.95 + 0.006;
      const under = y <= shirtTop ? shirtR(y, phi) + 0.006 : 0;
      return [y, Math.max(lerp(base, base + 0.028, Math.pow(u, 0.8)), under)];
    };
    const fallRings = range(0, 1, 12).map((u) => {
      const open = (polo ? 0.2 : 0.09) + u * (polo ? 0.22 : 0.42);
      return arcRing(frontPhi + open, frontPhi + TAU - open, 96, (phi, sn) => fallAt(u, phi, sn), zc);
    });
    cloth(ringsToGeometry(fallRings, false), collarMat, GAP.top + 0.006);
    cloth(openRoll(fallRings[fallRings.length - 1], 0.0022), collarMat, GAP.top + 0.006);
    cloth(openRoll(fallRings[0], 0.0028), collarMat, GAP.top + 0.005);
    // Nẹp áo phía trước: sơ mi chạy suốt thân, polo chỉ ở phần cổ.
    const placketBottom = polo ? Math.max(shirtTop - 0.13, shirtHem + 0.05) : shirtHem + 0.004;
    const halfW = 0.014 / Math.max(shirtR(lerp(placketBottom, shirtTop, 0.5), frontPhi), 0.08);
    const placketRings = range(placketBottom, shirtTop - 0.002, 40).map((y) => arcRing(frontPhi - halfW, frontPhi + halfW, 6, (phi) => [y, shirtR(y, phi) + 0.0028], zc));
    cloth(ringsToGeometry(placketRings, false), mats.top, GAP.top + 0.0028);
    // Túi ngực trái may nổi + đường cầu vai sau cho áo sơ mi
    if (!polo) {
      const pkTop = Y.bust + 0.032, pkBot = Y.bust - 0.052;
      const pkPhi0 = frontPhi - 0.52, pkPhi1 = frontPhi - 0.17;
      if (pkBot > shirtHem + 0.04) {
        const pkRings = range(pkBot, pkTop, 10).map((y) => arcRing(pkPhi0, pkPhi1, 8, (phi) => [y, shirtR(y, phi) + 0.003], zc));
        cloth(ringsToGeometry(pkRings, false), mats.top, GAP.top + 0.003);
        cloth(openRoll(pkRings[pkRings.length - 1], 0.0018), mats.top, GAP.top + 0.0035);
      }
      // Đường cầu vai ngang lưng (back yoke seam)
      const yokeY = Y.armpit + 0.018;
      const yokePts = range(0, 1, 20).map((u) => {
        const phi = lerp(-Math.PI + 0.38, -0.38, u);
        const rr = shirtR(yokeY, phi) + 0.0022;
        return new V3(rr * Math.cos(phi), yokeY, zc(yokeY) + rr * Math.sin(phi));
      });
      cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(yokePts), 22, 0.0016, 6, false), mats.top, GAP.top + 0.002);
    }
    const buttonYs = [];
    if (polo) buttonYs.push(shirtTop - 0.035, shirtTop - 0.085);
    else for (let y = shirtTop - 0.03; y > shirtHem + 0.025; y -= 0.075) buttonYs.push(y);
    extras.push({ kind: "buttons", ys: buttonYs, R: shirtR });
  } else if (topStyle === "jacket") {
    // Áo khoác kéo khóa: cổ đứng gọn, áo thun lót trắng lộ nhẹ ở khe cổ, khóa kéo kim loại, túi xéo hai bên & bo gấu dày
    const collarMat = mats.collar || mats.top;
    const yBase = shirtTop - 0.006, standH = 0.038, yTop = yBase + standH;
    const rStand = (phi) => torsoR(yBase, phi, true) + 0.013;
    const standRings = range(0, 1, 8).map((v) => arcRing(frontPhi + 0.12, frontPhi + TAU - 0.12, 72, (phi) => [lerp(yBase, yTop, v), rStand(phi) * (1 - 0.03 * v)], zc));
    cloth(ringsToGeometry(standRings, false), collarMat, GAP.top + 0.004);
    cloth(openRoll(standRings[standRings.length - 1], 0.0034), collarMat, GAP.top + 0.005);
    // Lớp áo thun lót bên trong lộ nhẹ ở cổ áo khoác cho cảm giác phối lớp chân thực
    const innerRings = range(0, 1, 5).map((v) => arcRing(frontPhi - 0.55, frontPhi + 0.55, 18, (phi) => {
      const y = lerp(yBase - 0.015, yBase + 0.012, v);
      return [y, torsoR(y, phi, true) + 0.0065];
    }, zc));
    cloth(ringsToGeometry(innerRings, false), mats.innerTee, GAP.bottom + 0.002);
    // Bo gấu áo khoác dày (ribbed hem band ~4.2cm)
    const hemBandTop = Math.min(shirtHem + 0.042, shirtTop - 0.1);
    cloth(ringsToGeometry(polarRings(range(shirtHem, hemBandTop, 6), (y, phi) => shirtR(y, phi) + 0.0026, zc, 96)), collarMat, GAP.top + 0.002);
    cloth(polarRoll(hemBandTop, (y, phi) => shirtR(y, phi) + 0.0026, zc, 0.0018, 96), collarMat, GAP.top + 0.002);
    // Đường khóa kéo kim loại chạy từ cổ xuống gấu áo + nẹp khóa 2 bên
    const zipPts = range(shirtHem + 0.008, yTop - 0.006, 38).map((y) => {
      const r = y <= shirtTop ? shirtR(y, frontPhi) + 0.004 : rStand(frontPhi) + 0.002;
      return new V3(0, y, zc(y) + r);
    });
    cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zipPts), 42, 0.0038, 8, false), mats.metal, GAP.top + 0.0045);
    // Tay cầm khóa kéo kim loại gần cổ áo
    const pullGeo = new THREE.BoxGeometry(0.0085, 0.023, 0.0045);
    const pullY = shirtTop - 0.022;
    const pull = add(pullGeo, mats.metal);
    pull.position.set(0, pullY, zc(pullY) + shirtR(pullY, frontPhi) + 0.01);
    // Hai túi xéo hai bên hông áo khoác (welt pockets)
    const jPkBot = Math.max(shirtHem + 0.055, Y.waist - 0.04);
    const jPkTop = Math.min(jPkBot + 0.115, Y.bust - 0.03);
    if (jPkTop > jPkBot + 0.03) {
      for (const side of [-1, 1]) {
        const weltPts = range(0, 1, 10).map((u) => {
          const y = lerp(jPkBot, jPkTop, u);
          const phi = frontPhi + side * lerp(0.72, 0.42, u);
          const rr = shirtR(y, phi) + 0.0042;
          return new V3(rr * Math.cos(phi), y, zc(y) + rr * Math.sin(phi));
        });
        cloth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(weltPts), 14, 0.0038, 8, false), collarMat, GAP.top + 0.0035);
      }
    }
  }

  const outerTab = tabulate((y, phi) => Math.max(innerOfTop(y, phi), shirtR(y, phi)), Y.knee, Y.torsoTop + 0.02, 140, 128);
  const outerR = (y, phi) => outerTab(y, phi);

  // --- Túi đeo chéo (tùy chọn) ---
  const bagW = 0.15 * H / 1.65, bagH = 0.11 * H / 1.65, bagD = 0.045;
  const phiB = Math.PI - 0.78;
  const bagY = Yf(L.highHip - 0.005);
  const bagR = outerR(bagY, phiB);
  const bagSpan = (bagW / 2 + 0.03) / Math.max(bagR, 0.05);

  // --- Tay: góc dang (A-pose) tự nới ra đến khi không chạm thân/áo/váy/túi ---
  const sleeveFrac = Number(g.armLength) > 0 ? Number(g.armLength) / 100 / body.armLenM : null;
  // Tự động nhận diện áo tay dài kể cả với áo thun / polo nếu số đo dài tay >= 72% tay thật (vd. Áo Thun Mini tay dài)
  const sleeveLong = isTopProduct && (topStyle === "shirt" || topStyle === "jacket" || g.sleeve === "long" || (sleeveFrac !== null && sleeveFrac >= 0.72));
  const sSl = isTopProduct ? (sleeveLong ? clamp(sC * 1.02, 1.1, 1.32) : clamp(sC * 1.1, 1.16, 1.42)) : 1.2;
  // Độ dài tay theo bảng size (tính từ đầu vai): tay dài chạm cổ tay; tay ngắn trên khuỷu.
  const sleeveEnd = isDress
    ? (sleeveLong ? clamp(sleeveFrac || 0.94, 0.78, 1) : 0)
    : sleeveLong
      ? clamp(sleeveFrac || 0.96, 0.78, 1)
      : clamp(sleeveFrac || 0.3, 0.22, 0.56);
  const sleeveR = (t) => {
    const ease = lerp(1.08, lerp(sSl, sleeveLong ? 1.22 : sSl, t), smoothstep(0, 0.14, t));
    let r = Math.max(body.armRad(t) * ease, body.armRad(t) + 0.007) + 0.004;
    // Măng sét: tay sơ mi thu gọn lại ở cổ tay.
    if (sleeveLong) r = lerp(r, body.armRad(t) * 1.12 + 0.009, smoothstep(sleeveEnd - 0.09, sleeveEnd - 0.03, t));
    return r;
  };
  const margin = params.bag ? 0.02 : 0.01;
  const clear = (p, r, side) => {
    const z0 = zc(p.y), dx = p.x, dz = p.z - z0, dist = Math.hypot(dx, dz), phi = Math.atan2(dz, dx);
    let need = outerR(p.y, phi) + margin;
    if (params.bag && side < 0 && p.y < bagY + bagH / 2 + 0.03 && p.y > bagY - bagH / 2 - 0.03 && Math.abs(angleDiff(phi, phiB)) < bagSpan) need = bagR + bagD + 0.012;
    return dist - r >= need;
  };
  const arms = [-1, 1].map((side) => {
    let alpha = body.male ? 0.12 : 0.1, arm = body.armCurve(side, alpha);
    for (; alpha < 0.6; alpha += 0.015) {
      arm = body.armCurve(side, alpha);
      let ok = true;
      // Bắp tay trên được phép tựa vào sườn; từ khuỷu trở xuống phải tách khỏi lớp ngoài cùng.
      for (let i = 0; i <= 14 && ok; i++) {
        const t = 0.55 + 0.45 * i / 14;
        ok = clear(arm.curve.getPoint(t), t <= sleeveEnd ? sleeveR(t) : body.armRad(t), side);
      }
      for (const k of [0.35, 0.7, 1]) if (ok) ok = clear(arm.W.clone().addScaledVector(arm.dir, body.handLen * k), 0.014 * H, side);
      if (ok) break;
    }
    // Lượng tử hóa góc tay (làm tròn lên) để các size gần nhau dùng chung thân đã dựng sẵn.
    const snapped = Math.min(0.6, Math.ceil(alpha / 0.04 - 1e-6) * 0.04);
    return { side, alpha: snapped, ...body.armCurve(side, snapped) };
  });
  // Thân mannequin liền khối – dùng lại khi chỉ đổi size/trang phục mà dáng người và góc tay không đổi.
  const bodyKey = JSON.stringify([params.gender, params.heightCm, params.chest, params.waist, params.hip, params.highHip, params.shoulder, params.bicep, params.armLength, params.thigh, params.legLength, arms.map((a) => a.alpha.toFixed(3))]);
  let cached = BODY_CACHE.get(bodyKey);
  if (!cached) {
    cached = buildBodySDF(body, arms);
    BODY_CACHE.set(bodyKey, cached);
    if (BODY_CACHE.size > 4) { const [oldKey, old] = BODY_CACHE.entries().next().value; BODY_CACHE.delete(oldKey); old.mesh.dispose(); }
  }
  const skinGeometry = cached.mesh;
  const skin = new THREE.Mesh(skinGeometry, mats.skin);
  skin.castShadow = true; skin.receiveShadow = true; skin.userData.cached = true;
  group.add(skin);
  // Gắn chi tiết giải phẫu người thật: khuôn mặt & tai, tóc nhiều lớp, bàn tay 5 ngón, bàn chân 5 ngón
  addRealisticFaceAndEars(body, cached.sdf, group, mats);
  addRealisticHair(body, group, mats.hair);
  addRealisticHands(body, arms, group, mats);
  addRealisticFeet(body, group, mats);

  // Nếp nhăn tự nhiên dọc ống tay áo (gấp nhẹ ở khuỷu tay & cổ tay) để tay áo trông như vải thật
  const sleeveShape = (t, a) => {
    const elbowCrease = sleeveLong ? 0.028 * Math.exp(-Math.pow((t - 0.52) / 0.08, 2)) * Math.sin(t * 62 + a * 2) : 0;
    const cuffGather = sleeveLong ? 0.022 * Math.exp(-Math.pow((t - (sleeveEnd - 0.08)) / 0.055, 2)) * Math.sin(a * 5 + t * 24) : 0;
    const softDrape = 0.012 * smoothstep(0.12, 0.35, t) * Math.sin(a * 3 + t * 14);
    return elbowCrease + cuffGather + softDrape;
  };
  if (sleeveEnd > 0) for (const arm of arms) {
    cloth(ringsToGeometry(tubeRings(arm.curve, sleeveR, { t1: sleeveEnd, steps: sleeveLong ? 48 : 22, radial: 34, flat: 0.92, capStart: true, shape: sleeveShape })), mats.top, GAP.top);
    // Viền đường may vòng nách nhẹ (armhole seam)
    const armholeRing = tubeRings(arm.curve, (t) => sleeveR(t) + 0.001, { t0: 0.06, t1: 0.06, steps: 1, radial: 28, flat: 0.92 })[0];
    cloth(ringRoll(armholeRing, 0.0018), mats.top, GAP.top + 0.001);
    // Viền tay: polo & jacket có bo tay; sơ mi có măng sét + khuy cổ tay.
    const cuffMat = topStyle === "polo" || topStyle === "shirt" || topStyle === "jacket" ? mats.collar || mats.top : mats.top;
    if (topStyle === "polo" || sleeveLong) {
      const w = sleeveLong ? 0.068 : 0.036;
      cloth(ringsToGeometry(tubeRings(arm.curve, (t) => sleeveR(t) + 0.0018, { t0: sleeveEnd - w, t1: sleeveEnd, steps: 6, radial: 34, flat: 0.92 })), cuffMat, GAP.top + 0.0018);
      if (topStyle === "shirt" && sleeveLong) {
        const cPt = arm.curve.getPoint(sleeveEnd - 0.032);
        const cBtnGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.0024, 12);
        cBtnGeo.rotateZ(Math.PI / 2);
        const cBtn = add(cBtnGeo, mats.button);
        cBtn.position.set(cPt.x + arm.side * (sleeveR(sleeveEnd - 0.032) + 0.002), cPt.y, cPt.z - 0.006);
      }
    }
    cloth(ringRoll(tubeRings(arm.curve, (t) => sleeveR(t) - 0.0008, { t0: sleeveEnd, t1: sleeveEnd, steps: 1, radial: 36, flat: 0.92 })[0], 0.0042), cuffMat, GAP.top);
  }

  if (params.bag) {
    const dir = new V3(Math.cos(phiB), 0, Math.sin(phiB));
    const tangent = new V3(-Math.sin(phiB), 0, Math.cos(phiB));
    const center = new V3(0, bagY, zc(bagY)).addScaledVector(dir, bagR + bagD / 2 + 0.004);
    const bag = add(roundedBoxGeometry(bagW, bagH, bagD, 0.018), mats.bag);
    bag.position.copy(center);
    bag.rotation.y = Math.PI / 2 - phiB;
    const flap = add(roundedBoxGeometry(bagW * 0.96, bagH * 0.45, 0.006, 0.012), mats.strap);
    flap.position.copy(center).addScaledVector(dir, bagD / 2 + 0.002).add(new V3(0, bagH * 0.22, 0));
    flap.rotation.y = bag.rotation.y;
    const clasp = add(new THREE.SphereGeometry(0.007, 12, 8), mats.metal);
    clasp.position.copy(center).addScaledVector(dir, bagD / 2 + 0.007);

    // Dây đeo: vắt qua vai bên kia, chạy trên bề mặt lớp ngoài cùng ở cả mặt trước và sau.
    const xs = lerp(body.nR, body.shoulderHalf, 0.5);
    let ySurf = shoulderY;
    for (let y = Y.torsoTop; y > armpitY; y -= 0.002) if (outerR(y, 0) >= xs) { ySurf = y; break; }
    const y0 = ySurf - 0.015;
    let phi0 = 0.9;
    for (let ph = 0; ph < Math.PI / 2; ph += 0.02) if (outerR(y0, ph) * Math.cos(ph) <= xs) { phi0 = ph; break; }
    const top = center.y + bagH / 2;
    const onSurface = (y, phi) => new V3(0, y, zc(y)).addScaledVector(new V3(Math.cos(phi), 0, Math.sin(phi)), outerR(y, phi) + 0.009);
    const front = [], back = [];
    for (let i = 0; i <= 28; i++) {
      const u = i / 28, y = lerp(y0, top + 0.01, u);
      front.push(onSurface(y, lerp(phi0, phiB - 0.16, u)));
      back.push(onSurface(y, lerp(-phi0, phiB + 0.16 - TAU, u * u)));
    }
    const cornerFront = center.clone().addScaledVector(tangent, -(bagW / 2 - 0.02)).add(new V3(0, bagH / 2, 0));
    const cornerSide = center.clone().addScaledVector(tangent, bagW / 2 - 0.02).add(new V3(0, bagH / 2, 0));
    const points = [cornerSide, ...back.reverse(), new V3(xs, ySurf + 0.012, zc(ySurf)), ...front, cornerFront];
    // Dây luôn nằm trên mặt áo (áo đã được đẩy ra khỏi da ít nhất GAP.top).
    for (const p of points.slice(1, -1)) pushOut(cached.sdf, p, GAP.top + 0.011);
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 160, 0.005, 6, false), mats.strap);
  }

  for (const { mesh, gap } of clothMeshes) projectCloth(mesh.geometry, cached, gap);

  // Cúc áo: đặt sau cùng, luôn nằm trên mặt nẹp (đã đẩy khỏi da).
  for (const extra of extras) {
    if (extra.kind !== "buttons") continue;
    const geo = new THREE.CylinderGeometry(0.0052, 0.0052, 0.0028, 16);
    geo.rotateX(Math.PI / 2);
    for (const y of extra.ys) {
      const p = new V3(0, y, zc(y) + extra.R(y, frontPhi) + 0.0055);
      pushOut(cached.sdf, p, GAP.top + 0.008);
      const button = add(geo, mats.button);
      button.position.copy(p);
    }
  }
  return { group, H };
}

// ---------- Khung nhìn ----------

export function createMannequinView(canvas, { onContextLost, onError } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  if (!renderer.getContext()) throw new Error("Không tạo được ngữ cảnh WebGL.");
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);

  // Ánh sáng studio thời trang 3 điểm có độ tương phản sâu để nổi khối nếp vải, xương quai xanh và chi tiết tay chân
  const studioEnv = createStudioEnvironment(renderer);
  scene.environment = studioEnv.texture;
  if ("environmentIntensity" in scene) scene.environmentIntensity = 0.42;

  scene.add(new THREE.HemisphereLight(0xfffdf9, 0xd8d0ca, 0.72));
  const key = new THREE.DirectionalLight(0xfff5ea, 2.15);
  key.position.set(2.1, 3.9, 2.5);
  key.target.position.set(0, 0.85, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.8, bottom: -1.5, near: 0.5, far: 9 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xe6e4f8, 0.56); fill.position.set(-2.7, 1.8, 1.6); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xfff6fa, 1.15); rim.position.set(-0.9, 2.6, -2.9); scene.add(rim);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.14 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Bục đứng tròn phong cách showroom thời trang tối giản
  const pedestalMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.55, metalness: 0.02 });
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.028, 64), pedestalMat);
  pedestal.position.y = -0.014;
  pedestal.receiveShadow = true;
  scene.add(pedestal);
  const pedestalRingMat = new THREE.MeshStandardMaterial({ color: 0xddd6fa, roughness: 0.4 });
  const pedestalRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.365, 0.0035, 12, 72),
    pedestalRingMat
  );
  pedestalRing.rotation.x = Math.PI / 2;
  pedestalRing.position.y = 0.0;
  scene.add(pedestalRing);

  // Bóng tiếp xúc mềm ngay dưới chân.
  const blobCanvas = document.createElement("canvas");
  blobCanvas.width = blobCanvas.height = 128;
  const ctx = blobCanvas.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(35,30,52,0.24)"); grad.addColorStop(0.55, "rgba(35,30,52,0.08)"); grad.addColorStop(1, "rgba(35,30,52,0)");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 128, 128);
  const blobTexture = new THREE.CanvasTexture(blobCanvas);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), new THREE.MeshBasicMaterial({ map: blobTexture, transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.002;
  scene.add(blob);

  const rig = new THREE.Group();
  scene.add(rig);

  const mats = {
    skin: patchSkinMaterial(new THREE.MeshPhysicalMaterial({ color: 0xecd0bc, roughness: 0.48, metalness: 0, sheen: 0.24, sheenRoughness: 0.62, sheenColor: new THREE.Color(0xffd2ba), clearcoat: 0.04, clearcoatRoughness: 0.68 })),
    hair: patchHairMaterial(new THREE.MeshPhysicalMaterial({ color: 0x2c221e, roughness: 0.46, metalness: 0.04, sheen: 0.55, sheenRoughness: 0.38, sheenColor: new THREE.Color(0x6e5648) })),
    brow: new THREE.MeshStandardMaterial({ color: 0x352924, roughness: 0.78 }),
    sclera: new THREE.MeshStandardMaterial({ color: 0xf7f5f2, roughness: 0.22 }),
    iris: new THREE.MeshPhysicalMaterial({ color: 0x2b1d17, roughness: 0.14, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
    lip: new THREE.MeshPhysicalMaterial({ color: 0xd6968c, roughness: 0.44, sheen: 0.2, sheenColor: new THREE.Color(0xffc9be) }),
    nail: new THREE.MeshPhysicalMaterial({ color: 0xf4dfd6, roughness: 0.24, clearcoat: 0.65, clearcoatRoughness: 0.22 }),
    innerTee: new THREE.MeshStandardMaterial({ color: 0xf0eee8, roughness: 0.82, side: THREE.DoubleSide }),
    top: patchClothMaterial(new THREE.MeshPhysicalMaterial({ color: 0x4f9662, roughness: 0.76, sheen: 0.26, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff), side: THREE.DoubleSide }), "top"),
    collar: new THREE.MeshPhysicalMaterial({ color: 0x4f9662, roughness: 0.75, sheen: 0.22, sheenRoughness: 0.7, side: THREE.DoubleSide }),
    button: new THREE.MeshPhysicalMaterial({ color: 0xf7f4ef, roughness: 0.28, clearcoat: 0.35 }),
    pants: patchClothMaterial(new THREE.MeshPhysicalMaterial({ color: 0x2b3431, roughness: 0.76, sheen: 0.18, sheenRoughness: 0.75, side: THREE.DoubleSide }), "pants"),
    skirt: patchClothMaterial(new THREE.MeshPhysicalMaterial({ color: 0x8c5e64, roughness: 0.72, side: THREE.DoubleSide }), "skirt"),
    bag: new THREE.MeshStandardMaterial({ color: 0xc49a63, roughness: 0.45 }),
    strap: new THREE.MeshStandardMaterial({ color: 0x8a6438, roughness: 0.55 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xd9c38c, roughness: 0.24, metalness: 0.86 })
  };

  let lastBuildMs = 0, figureH = 1.65, lastKey = "", params = null, frame = 0, dirty = false, disposed = false;
  let zoomLevel = 1.0;
  let frontTexture = null;

  function frameCamera() {
    const ref = Math.max(figureH + 0.14, 1.82);
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distV = (ref * 0.56) / half;
    const distW = 0.55 / (half * Math.max(camera.aspect, 0.1));
    const baseDist = Math.max(distV, distW) + 0.28;
    const dist = baseDist / clamp(zoomLevel, 0.75, 1.75);
    // Khi phóng to, nâng điểm nhìn nhẹ lên vùng ngực/eo để soi độ vừa rõ hơn
    const zoomBias = clamp((zoomLevel - 1) * 0.18, 0, 0.16);
    const ty = ref * (0.5 + zoomBias) - 0.05;
    camera.position.set(0, ty + 0.1, dist);
    camera.lookAt(0, ty, 0);
  }

  function tuneStudioClothColor(hex) {
    const col = new THREE.Color(hex);
    // Lưu ý: Three.js lưu col.r/g/b ở không gian LINEAR (xanh coban #1e3a7a có linear r=0.013, g=0.042, b=0.195 -> lum chỉ ~0.05!).
    // Chỉ nâng nhẹ sàn đen cho màu ĐEN thuần không sắc độ (tránh làm xám bạc màu xanh coban, navy, đỏ đô, xanh rêu).
    const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
    const maxCh = Math.max(col.r, col.g, col.b);
    const minCh = Math.min(col.r, col.g, col.b);
    const chroma = maxCh - minCh;
    if (maxCh < 0.032 && chroma < 0.012) {
      // Đen thuần: nâng nhẹ lên đen than để vẫn thấy rõ nếp gấp vải
      col.setRGB(Math.max(col.r, 0.024), Math.max(col.g, 0.025), Math.max(col.b, 0.028));
    } else if (maxCh < 0.16 && chroma >= 0.012) {
      // Màu đậm có sắc độ (xanh coban, navy, đỏ rượu, rêu đậm): nhân tỉ lệ đều 3 kênh để giữ nguyên 100% độ rực màu
      const boost = Math.min(1.35, 0.18 / Math.max(maxCh, 0.04));
      col.multiplyScalar(boost);
    } else if (lum > 0.88) {
      col.multiplyScalar(0.88 / lum);
    }
    return { col, lum, maxCh };
  }

  function rebuild() {
    for (const child of [...rig.children]) { rig.remove(child); child.traverse((o) => { if (!o.userData.cached) o.geometry?.dispose(); }); }
    const isMale = params.gender === "male";
    mats.lip.color.setHex(isMale ? 0xc79284 : 0xd9968c);
    mats.skin.color.setHex(isMale ? 0xe5c3aa : 0xeed1bd);
    const colors = params.colors || {};
    let topLum = 0.5;
    if (colors.top != null) {
      const tuned = tuneStudioClothColor(colors.top);
      mats.top.color.copy(tuned.col);
      topLum = tuned.lum;
      // Pha màu ánh vải (sheenColor) theo đúng tông màu áo để không tạo lớp sương trắng/xám trên vải xanh đậm hay đỏ đô
      mats.top.sheenColor.copy(tuned.col).lerp(new THREE.Color(0xffffff), 0.32);
      mats.top.sheen = tuned.maxCh < 0.06 ? 0.28 : 0.18;
    }
    const collarTuned = tuneStudioClothColor(colors.collar ?? colors.top ?? 0x4f9662);
    mats.collar.color.copy(collarTuned.col);
    mats.collar.sheenColor.copy(collarTuned.col).lerp(new THREE.Color(0xffffff), 0.32);
    mats.button.color.setHex(colors.button ?? 0xf3efe8);
    // Khi áo màu tối (Đen/Navy/Coban đậm) và quần là quần phối mặc định, tự đổi quần phối sang tông xám đá sáng để tách rõ gấu áo
    const isTopItem = params.garment?.kind !== "bottom";
    const defaultPantsHex = colors.pants === 0x2b3431 && isTopItem && topLum < 0.16 ? 0xb5b2ab : colors.pants;
    if (defaultPantsHex != null) {
      const pTuned = tuneStudioClothColor(defaultPantsHex);
      mats.pants.color.copy(pTuned.col);
      mats.pants.sheenColor.copy(pTuned.col).lerp(new THREE.Color(0xffffff), 0.28);
    }
    if (colors.skirt != null) mats.skirt.color.copy(tuneStudioClothColor(colors.skirt).col);
    const silk = params.garment?.kind === "bottom" && params.garment?.style === "skirt";
    mats.skirt.roughness = silk ? 0.55 : 0.8;
    mats.skirt.sheen = silk ? 0.4 : 0;
    mats.skirt.sheenRoughness = 0.45;
    mats.skirt.sheenColor.setHex(silk ? 0x8a8a8a : 0x000000);
    const t0 = performance.now();
    const { group, H } = buildFigure(params, mats);
    lastBuildMs = performance.now() - t0;
    rig.add(group);
    if (Math.abs(H - figureH) > 1e-3) { figureH = H; frameCamera(); }
  }

  function requestRender() {
    if (frame || disposed) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (disposed) return;
      try {
        if (dirty && params) { dirty = false; rebuild(); }
        renderer.render(scene, camera);
      } catch (error) {
        onError?.(error);
      }
    });
  }

  function resize() {
    const host = canvas.parentElement || canvas;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width / rect.height;
    camera.updateProjectionMatrix();
    frameCamera();
    requestRender();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas.parentElement || canvas);

  const lost = (event) => { event.preventDefault(); onContextLost?.(new Error("Mất ngữ cảnh WebGL.")); };
  canvas.addEventListener("webglcontextlost", lost);

  frameCamera();
  resize();

  return {
    update(next) {
      const key = JSON.stringify(next);
      if (key === lastKey) { requestRender(); return; }
      lastKey = key; params = next; dirty = true;
      requestRender();
    },
    setRotation(degrees) {
      rig.rotation.y = THREE.MathUtils.degToRad(Number(degrees) || 0);
      requestRender();
    },
    setZoom(level) {
      zoomLevel = clamp(Number(level) || 1, 0.75, 1.75);
      frameCamera();
      requestRender();
    },
    setFrontImage(sourceCanvasOrImg) {
      if (frontTexture) { frontTexture.dispose(); frontTexture = null; }
      const sf = mats.top?.userData?.sf;
      if (!sf) return;
      if (sourceCanvasOrImg) {
        frontTexture = new THREE.CanvasTexture(sourceCanvasOrImg);
        frontTexture.colorSpace = THREE.SRGBColorSpace;
        frontTexture.needsUpdate = true;
        sf.sfFrontTex.value = frontTexture;
      } else {
        sf.sfFrontTex.value = EMPTY_TEX;
      }
      requestRender();
    },
    resize,
    render: requestRender,
    stats: () => ({ buildMs: Math.round(lastBuildMs) }),
    dispose() {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      rig.traverse((o) => { if (!o.userData.cached) o.geometry?.dispose(); });
      for (const entry of BODY_CACHE.values()) entry.mesh.dispose();
      BODY_CACHE.clear();
      Object.values(mats).forEach((m) => m.dispose());
      pedestalMat.dispose();
      pedestalRingMat.dispose();
      studioEnv.dispose();
      if (frontTexture) frontTexture.dispose();
      blobTexture.dispose();
      renderer.dispose();
    }
  };
}
