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

function makeBody(p) {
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
  const legProfile = monotone([0, 0.1, 0.3, 0.48, 0.55, 0.66, 0.75, 0.9, 1], [1, 0.98, 0.84, 0.62, 0.6, 0.65, 0.62, 0.44, 0.36]);
  const legR = (t) => thighR * legProfile(t);

  const armR = bicepC ? bicepC / TAU / 1.03 : chestC * (male ? 0.33 : 0.31) / TAU;
  // Vai tròn → bắp tay → khuỷu thon → cẳng tay → cổ tay.
  const armProfile = monotone([0, 0.08, 0.22, 0.4, 0.5, 0.58, 0.68, 0.85, 1], [0.98, 1.03, 1, 0.86, 0.74, 0.76, 0.8, 0.62, 0.5]);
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

  return { male, L, Y, Yf, H, chestC, waistC, hipC, shoulderCm, shoulderHalf, nR, chestA, hipA, zc, yMin, yMax, torsoR, legCurve, legR, thighR, armRad, armR, armCurve, handLen, armLenM };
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
    sfFrontOn: { value: 0 }, sfFrontTex: { value: EMPTY_TEX }, sfFrontBox: { value: new THREE.Vector4(0.24, 0.9, 1.4, 0) },
    sfHeat: { value: 0 }, sfHeatY: { value: new THREE.Vector4(0.85, 1.02, 1.18, 1.34) },
    sfHeatC0: { value: new THREE.Color(0x4f9e66) }, sfHeatC1: { value: new THREE.Color(0x4f9e66) },
    sfHeatC2: { value: new THREE.Color(0x4f9e66) }, sfHeatC3: { value: new THREE.Color(0x4f9e66) },
    sfHeatC4: { value: new THREE.Color(0x4f9e66) }
  };
  material.userData.sf = u;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = "varying vec3 vSfPos;\nvarying vec3 vSfNorm;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vSfPos = transformed;\n  vSfNorm = normal;");
    shader.fragmentShader = [
      "varying vec3 vSfPos;",
      "varying vec3 vSfNorm;",
      "uniform float sfStripe, sfPeriod, sfCut, sfCutY0, sfCutY1, sfCutX0, sfCutX1, sfHeat, sfWeave, sfFrontOn;",
      "uniform sampler2D sfFrontTex;",
      "uniform vec4 sfHeatY, sfFrontBox;",
      "uniform vec3 sfLineA, sfLineB, sfHeatC0, sfHeatC1, sfHeatC2, sfHeatC3, sfHeatC4;"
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
  // Vân chất liệu vải vi mô trực tiếp theo tọa độ 3D
  float weaveMod = 0.0;
  if (sfWeave > 2.5) {
    // Len / thun gân dọc mềm
    float rib = sin(atan(vSfPos.z, vSfPos.x) * 86.0);
    weaveMod = rib * 0.042;
  } else if (sfWeave > 1.5) {
    // Cotton / piqué mịn
    float wx = sin(vSfPos.x * 420.0 + vSfPos.z * 180.0);
    float wy = sin(vSfPos.y * 420.0);
    weaveMod = (wx * wy) * 0.018;
  } else if (sfWeave > 0.5) {
    // Denim / Linen dệt chéo
    float diag = sin((vSfPos.x + vSfPos.y + vSfPos.z) * 340.0);
    weaveMod = diag * 0.026;
  }
  diffuseColor.rgb = clamp(diffuseColor.rgb * (1.0 + weaveMod), 0.0, 1.0);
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
  }`);
  };
  material.customProgramCacheKey = () => `safefit-cloth-v3-${cacheTag}`;
  return material;
}

// Kiểu tóc khối tối giản phong cách manơcanh showroom (lộ gọn khuôn mặt sứ thanh lịch cho cả Nữ và Nam)
function addSculptedHair(body, group, hairMat) {
  const H = body.H;
  const hs = body.male ? 1.04 : 1;
  const headY = H - 0.064 * H * hs;
  const headZ = 0.008 * H;
  const rx = 0.0485 * H * hs;
  const ry = 0.065 * H * hs;
  const rz = 0.058 * H * hs;

  const hairGroup = new THREE.Group();
  // Chỏm tóc ôm đỉnh và gáy (góc mở < 82° + nghiêng ra sau để để lộ hoàn toàn vầng trán & khuôn mặt)
  const capGeo = new THREE.SphereGeometry(1, 32, 24, 0, TAU, 0, body.male ? Math.PI * 0.43 : Math.PI * 0.48);
  capGeo.scale(rx * 1.045, ry * 1.03, rz * 1.055);
  const cap = new THREE.Mesh(capGeo, hairMat);
  cap.position.set(0, headY + 0.006 * H, headZ - 0.008 * H);
  cap.rotation.x = body.male ? -0.34 : -0.44;
  cap.castShadow = true;
  hairGroup.add(cap);

  if (!body.male) {
    // Dáng Nữ: khối tóc ôm gọn hai bên thái dương & gáy + búi tóc thấp thanh lịch sau gáy
    const backGeo = new THREE.SphereGeometry(1, 26, 20);
    backGeo.scale(rx * 0.99, ry * 0.84, rz * 0.86);
    const back = new THREE.Mesh(backGeo, hairMat);
    back.position.set(0, headY - 0.006 * H, headZ - rz * 0.34);
    back.castShadow = true;
    hairGroup.add(back);

    const bunGeo = new THREE.SphereGeometry(0.029 * H, 22, 18);
    bunGeo.scale(1.08, 0.92, 0.84);
    const bun = new THREE.Mesh(bunGeo, hairMat);
    bun.position.set(0, headY - 0.022 * H, headZ - rz * 1.06);
    bun.castShadow = true;
    hairGroup.add(bun);
  } else {
    // Dáng Nam: khối tóc gọn phía trên đỉnh và sau đầu, không che trán
    const crownGeo = new THREE.SphereGeometry(1, 24, 16);
    crownGeo.scale(rx * 0.95, ry * 0.36, rz * 0.78);
    const crown = new THREE.Mesh(crownGeo, hairMat);
    crown.position.set(0, headY + ry * 0.72, headZ - rz * 0.04);
    crown.rotation.x = -0.18;
    crown.castShadow = true;
    hairGroup.add(crown);
  }
  group.add(hairGroup);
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

// Bàn tay kiểu mannequin: lòng bàn tay + bản ngón khép, cong nhẹ vào lòng + ngón cái tách nhẹ.
// Các khối hòa mềm vào nhau nên đầu chi tròn, không gãy/nhọn ở độ phân giải lưới.
function handParts(W, dir, side, H) {
  const out = new V3(side, 0, 0);
  const thick = out.clone().addScaledVector(dir, -out.dot(dir)).normalize();           // mu bàn tay (hướng ra ngoài)
  const across = new V3().crossVectors(dir, thick).normalize();                         // ngang bàn tay
  if (across.z < 0) across.negate();                                                     // hướng về phía trước (phía ngón cái)
  const frame = (d) => {
    const t = thick.clone().addScaledVector(d, -thick.dot(d)).normalize();
    return [d, new V3().crossVectors(d, t).normalize(), t];
  };
  const palmLen = 0.056 * H;
  const palm = makeEllipsoid(W.clone().addScaledVector(dir, palmLen * 0.48), dir, across, thick, palmLen * 0.56, 0.0215 * H, 0.0082 * H);
  const base = W.clone().addScaledVector(dir, palmLen * 0.9).addScaledVector(thick, -0.001 * H);
  const d1 = dir.clone().addScaledVector(thick, -0.2).normalize();
  const [u1, v1, w1] = frame(d1);
  const fingers = makeEllipsoid(base.clone().addScaledVector(d1, 0.021 * H), u1, v1, w1, 0.026 * H, 0.0195 * H, 0.0064 * H);
  const tipBase = base.clone().addScaledVector(d1, 0.038 * H);
  const d2 = dir.clone().addScaledVector(thick, -0.65).normalize();
  const [u2, v2, w2] = frame(d2);
  const tips = makeEllipsoid(tipBase.clone().addScaledVector(d2, 0.007 * H), u2, v2, w2, 0.0145 * H, 0.017 * H, 0.006 * H);
  // Ngón cái áp theo mép lòng bàn tay, hơi khép vào trong (không chĩa ra như móc).
  const tStart = W.clone().addScaledVector(dir, 0.022 * H).addScaledVector(across, 0.013 * H).addScaledVector(thick, -0.004 * H);
  const tDir = dir.clone().multiplyScalar(0.92).addScaledVector(across, 0.22).addScaledVector(thick, -0.32).normalize();
  const thumb = makeCone(tStart, tStart.clone().addScaledVector(tDir, 0.031 * H), 0.0068 * H, 0.0056 * H);
  return { palm, fingers: [fingers, tips, thumb] };
}

function buildBodySDF(body, arms) {
  const { H, Y, zc, torsoR, yMin, yMax } = body;
  const torsoBox = [-body.shoulderHalf - 0.02, yMin - 0.01, -0.3, body.shoulderHalf + 0.02, yMax + 0.01, 0.3];
  const groups = [];
  // Đầu trơn trung tính (không tóc / búi): hộp sọ + hàm thon, dùng chung cho Nữ và Nam.
  const hs = body.male ? 1.04 : 1, X = new V3(1, 0, 0), UP = new V3(0, 1, 0), Z = new V3(0, 0, 1);
  const headC = new V3(0, H - 0.064 * H * hs, 0.008 * H);
  const tilt = new V3(0, Math.cos(0.08), Math.sin(0.08)), tiltZ = new V3(0, -Math.sin(0.08), Math.cos(0.08));
  const headShape = makeEllipsoid(headC, X, tilt, tiltZ, 0.046 * H * hs, 0.064 * H * hs, 0.055 * H * hs);
  headShape.taper = body.male ? 0.2 : 0.26;
  groups.push({ kind: "head", items: [headShape], k: 0.03 });
  for (const arm of arms) {
    // Đầu bắp tay thu nhỏ trong vai: chỏm cầu của đoạn chi không trồi lên khỏi đường vai, phần bo mềm lo chỗ nối.
    const armSdfR = (t) => body.armRad(t) * lerp(0.6, 1, smoothstep(0, 0.12, t));
    const upper = chainCones(arm.curve, armSdfR, 0, 0.24, 6), lower = chainCones(arm.curve, body.armRad, 0.24, 1, 14);
    const { palm, fingers } = handParts(arm.W, arm.dir, arm.side, H);
    groups.push({ kind: "limbTop", items: upper, k: 0.012 });
    groups.push({ kind: "limb", items: lower, hand: { palm, fingers }, k: 0.014 });
  }
  for (const leg of body.legSides) {
    const upper = chainCones(leg.curve, body.legR, 0, 0.2, 5), lower = chainCones(leg.curve, body.legR, 0.2, 1, 18);
    const ankle = leg.curve.getPoint(1);
    const fw = new V3(Math.sin(leg.side * 0.12), 0, Math.cos(leg.side * 0.12));
    const fx = new V3().crossVectors(UP, fw).normalize();
    const foot = makeEllipsoid(new V3(ankle.x * 1.04, 0.006 * H, ankle.z + 0.03 * H), fx, UP, fw, 0.025 * H, 0.03 * H, 0.076 * H, true);
    groups.push({ kind: "limbTop", items: upper, k: 0.012 });
    groups.push({ kind: "limb", items: lower, foot, k: 0.022 });
  }
  for (const g of groups) {
    const extra = [];
    if (g.hand) extra.push(g.hand.palm, ...g.hand.fingers);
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
      for (let ii = 0; ii < items.length; ii++) { const it = items[ii]; const v = it.l2 !== undefined ? coneDist(it, x, y, z) : ellDist(it, x, y, z); if (v < gd) gd = v; }
      if (g.hand) {
        let hd = ellDist(g.hand.palm, x, y, z);
        for (const f of g.hand.fingers) hd = smin(hd, f.l2 !== undefined ? coneDist(f, x, y, z) : ellDist(f, x, y, z), 0.012);
        gd = smin(gd, hd, 0.02);
      }
      if (g.foot) gd = smin(gd, ellDist(g.foot, x, y, z), 0.02);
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

  // --- Phần dưới: quần hoặc chân váy (loại trừ nhau) ---
  let pantsUpperR = () => 0, pantsLegS = null, skirtR = () => 0, bottomTopY = 0;
  if (bottom === "pants") {
    const pw = isBottomProduct ? ratio(g.waist, body.waistC * 100, 1, 1.3, 1.03) : 1.03;
    const ph = isBottomProduct ? ratio(g.hip, body.hipC * 100, 1, 1.3, 1.06) : 1.06;
    const topY = Yf(L.waist - 0.015);
    const lengthM = isBottomProduct && Number(g.length) > 0 ? Number(g.length) / 100 : topY - Y.ankle * 0.75;
    const hemY = clamp(topY - lengthM, 0.035 * H, Yf(L.crotch - 0.05));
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
    // Tạo hình ống quần: ép nhẹ mặt trong ống quần hướng về trục giữa để 2 ống quần LUÔN tách bạch rõ nét!
    const makeLegShape = (side) => (t, a) => {
      const cosA = Math.cos(a);
      // Mặt trong của ống chân (hướng về x = 0): side = +1 thì mặt trong ở cosA < 0; side = -1 thì mặt trong ở cosA > 0
      const towardCenter = side > 0 ? Math.max(0, -cosA) : Math.max(0, cosA);
      const legCenterX = Math.abs(legSides[1].curve.getPoint(t).x);
      const curR = pantsLegR(t);
      const maxInner = Math.max(body.legR(t) + 0.008, legCenterX - 0.008);
      const innerClamp = curR > maxInner ? -((curR - maxInner) / Math.max(curR, 1e-4)) * Math.pow(towardCenter, 1.35) * smoothstep(0.05, 0.24, t) : 0;
      const frontCrease = wide ? 0.03 * gauss(angleDiff(a, Math.PI / 2), 0.2) * smoothstep(0, 0.25, t) : 0;
      return innerClamp + frontCrease;
    };
    // Hai ly xếp mỗi bên phía trước, từ cạp tỏa xuống và mờ dần trên đùi.
    const pleat = (y, phi) => {
      if (!wide) return 0;
      const fade = smoothstep(Y.crotch - 0.02, topY - 0.03, y);
      let v = 0;
      for (const c of [0.42, 0.62]) v += gauss(angleDiff(phi, Math.PI / 2 - c), 0.06) + gauss(angleDiff(phi, Math.PI / 2 + c), 0.06);
      return 0.0035 * v * fade;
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
    cloth(polarRoll(topY - 0.004, pantsUpperR, zc, 0.0065, 96), mats.pants, GAP.bottom);
    // Nút cạp quần trước cho dáng quần rõ nét hơn
    if (wide) {
      const btnGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.003, 16);
      btnGeo.rotateX(Math.PI / 2);
      const wbY = topY - 0.014;
      const btn = add(btnGeo, mats.metal);
      btn.position.set(0, wbY, zc(wbY) + pantsUpperR(wbY, Math.PI / 2) + 0.003);
    }
    // Hai ống quần độc lập bắt đầu ngay dưới đáy quần, tách rõ khe giữa 2 chân
    for (const { side, curve } of legSides) {
      const legShape = makeLegShape(side);
      cloth(ringsToGeometry(tubeRings(curve, pantsLegR, { t0: tTop, t1: tHem, steps: 56, radial: wide ? 48 : 30, shape: legShape })), mats.pants, GAP.bottom);
      cloth(ringRoll(tubeRings(curve, (t) => pantsLegR(t) - 0.001, { t0: tHem, t1: tHem, steps: 1, radial: 48, shape: legShape })[0], 0.0045), mats.pants, GAP.bottom);
    }
    bottomTopY = topY;
  } else if (bottom === "skirt") {
    // Chân váy sản phẩm (lụa dáng dài): cạp theo "Rộng eo", hông theo "Rộng hông", gấu theo "Dài chân váy".
    // Chân váy phối mặc định: dáng chữ A ngang gối.
    const silk = isBottomProduct && style === "skirt";
    const topY = waistY + (silk ? 0.01 : 0.005);
    const hemY = silk && Number(g.length) > 0 ? clamp(topY - Number(g.length) / 100, 0.07 * H, Yf(L.knee - 0.02)) : Yf(L.knee - 0.02);
    const sk = silk ? ratio(g.hip, body.hipC * 100, 1, 1.3, 1.04) : 1, wk = silk ? ratio(g.waist, body.waistC * 100, 1, 1.25, 1.02) : 1;
    const circSk = monotone([hipY, waistY], [body.hipC * sk, body.waistC * wk]);
    const upper = (y, phi) => Math.max(torsoR(y, phi) + 0.006, silk ? clothR(circSk(Math.min(y, waistY)), phi, 0.74) : 0);
    const flare = silk ? 0.36 : 0.2;
    const skirtRaw = (y, phi) => {
      if (y > topY || y < hemY) return 0;
      const inner = Math.max(torsoR(y, phi), legHullR(bodyLegS, y, phi, zc(y)));
      const u = y >= hipY ? 0 : (hipY - y) / (hipY - hemY);
      const base = y >= hipY ? upper(y, phi) : upper(hipY, phi) * (1 + flare * Math.pow(u, 1.15));
      // Nếp rủ: sóng dọc, sâu dần về phía gấu. Lụa: nếp to, mềm và thưa hơn.
      const fold = silk
        ? (0.001 + 0.017 * Math.pow(u, 1.3)) * (0.6 * Math.sin(6 * phi + 0.5) + 0.4 * Math.sin(11 * phi + 2.1 + y * 4))
        : (0.0015 + 0.011 * Math.pow(u, 1.2)) * (0.65 * Math.sin(9 * phi + 0.5) + 0.35 * Math.sin(14 * phi + 2.1 + y * 5));
      return Math.max(base + fold, inner + 0.008);
    };
    const skirtTab = tabulate(skirtRaw, hemY, topY, silk ? 140 : 80, 192);
    skirtR = (y, phi) => (y > topY || y < hemY ? 0 : skirtTab(y, phi));
    cloth(ringsToGeometry(polarRings(range(hemY, topY, silk ? 120 : 80), skirtR, zc, 128)), mats.skirt, GAP.bottom);
    cloth(polarRoll(hemY + 1e-5, skirtR, zc, 0.005), mats.skirt, GAP.bottom);
    cloth(polarRoll(topY - 0.004, skirtR, zc, 0.005, 96), mats.skirt, GAP.bottom);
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
  const sC = isTopProduct ? ratio(g.chest, body.chestC * 100, 1, 1.45, 1.08) : 1.08;
  const sW = isTopProduct ? ratio(g.waist, body.waistC * 100, 1, 1.5, 1.1) : 1.1;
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
  // Áo: gấu nằm giữa eo và dưới đáy chậu; đầm: gấu dài qua gối, tối đa tới bắp chân dưới.
  const shirtHem = isDress ? clamp(trapY - lengthM, 0.1 * H, Y.knee - 0.04) : clamp(trapY - lengthM, Yf(L.crotch - 0.11), Yf(L.waist - 0.03));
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
    // Độ rủ: phần vải dư (áo rộng hơn người) tạo nếp dọc từ dưới ngực xuống gấu và loe nhẹ ở gấu.
    const drape = smoothstep(bustY, shirtHem, y);
    const fold = (Math.min(0.0045, slack * 0.2) + 0.0008) * drape * (0.6 * Math.sin(7 * phi + y * 9) + 0.4 * Math.sin(12 * phi + 1.3 - y * 6));
    const flare = Math.min(slack, 0.02) * 0.35 * smoothstep(shirtHem + 0.07, shirtHem, y);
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
  cloth(ringsToGeometry(polarRings(range(shirtHem, shirtTop, isDress ? 150 : 90), shirtR, zc, 128)), mats.top, GAP.top);
  cloth(polarRoll(shirtHem + 1e-5, shirtR, zc, 0.0045), mats.top, GAP.top);
  if (topStyle !== "shirt" && topStyle !== "polo") cloth(polarRoll(shirtTop - 1e-5, shirtR, zc, 0.004, 96), mats.top, GAP.top);

  // Hiệu ứng vải: sọc ngang cho polo; khoét nách cho đầm sát nách; Fit Heatmap trên đúng phần sản phẩm.
  const hm = params.heatmap || {};
  const heatActive = !!hm.enabled;
  const applyHeatUniforms = (mat, on) => {
    const sf = mat?.userData?.sf;
    if (!sf) return;
    sf.sfHeat.value = on ? 1 : 0;
    if (!on) return;
    sf.sfHeatY.value.set(Y.hip, Y.waist, Y.bust, Y.shoulder);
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
    fx.sfStripe.value = !heatActive && !params.frontImageActive && topStyle === "polo" ? 1 : 0;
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

  // --- Cổ áo: cổ đức (sơ mi) hoặc cổ bẻ (polo) = chân cổ đứng ôm cổ + lá cổ lật xuống phủ lên vai áo ---
  const frontPhi = Math.PI / 2;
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
    const halfW = 0.013 / Math.max(shirtR(lerp(placketBottom, shirtTop, 0.5), frontPhi), 0.08);
    const placketRings = range(placketBottom, shirtTop - 0.002, 40).map((y) => arcRing(frontPhi - halfW, frontPhi + halfW, 6, (phi) => [y, shirtR(y, phi) + 0.0025], zc));
    cloth(ringsToGeometry(placketRings, false), mats.top, GAP.top + 0.0025);
    const buttonYs = [];
    if (polo) buttonYs.push(shirtTop - 0.035, shirtTop - 0.085);
    else for (let y = shirtTop - 0.03; y > shirtHem + 0.025; y -= 0.075) buttonYs.push(y);
    extras.push({ kind: "buttons", ys: buttonYs, R: shirtR });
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
  const sleeveLong = isTopProduct && (topStyle === "shirt" || g.sleeve === "long");
  const sSl = isTopProduct ? (sleeveLong ? clamp(sC * 1.02, 1.1, 1.35) : clamp(sC * 1.12, 1.18, 1.5)) : 1.2;
  // Độ dài tay theo bảng size (tính từ đầu vai): tay dài luôn chạm cổ tay; tay ngắn trên khuỷu.
  const sleeveFrac = Number(g.armLength) > 0 ? Number(g.armLength) / 100 / body.armLenM : null;
  const sleeveEnd = isDress ? 0 : sleeveLong ? clamp(sleeveFrac || 0.97, 0.95, 1) : clamp(sleeveFrac || 0.3, 0.22, 0.5);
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
  addSculptedHair(body, group, mats.hair);

  if (sleeveEnd > 0) for (const arm of arms) {
    cloth(ringsToGeometry(tubeRings(arm.curve, sleeveR, { t1: sleeveEnd, steps: sleeveLong ? 44 : 20, radial: 32, flat: 0.92, capStart: true })), mats.top, GAP.top);
    // Viền tay: polo có bo tay dệt trơn cùng màu cổ; sơ mi có măng sét.
    const cuffMat = topStyle === "polo" || topStyle === "shirt" ? mats.collar || mats.top : mats.top;
    if (topStyle === "polo" || sleeveLong) {
      const w = sleeveLong ? 0.06 : 0.035;
      cloth(ringsToGeometry(tubeRings(arm.curve, (t) => sleeveR(t) + 0.0015, { t0: sleeveEnd - w, t1: sleeveEnd, steps: 6, radial: 32, flat: 0.92 })), cuffMat, GAP.top + 0.0015);
    }
    cloth(ringRoll(tubeRings(arm.curve, (t) => sleeveR(t) - 0.001, { t0: sleeveEnd, t1: sleeveEnd, steps: 1, radial: 36, flat: 0.92 })[0], 0.004), cuffMat, GAP.top);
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
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);

  // Ánh sáng studio PBR mềm mịn (PMREM softbox + key/fill/rim dịu)
  const studioEnv = createStudioEnvironment(renderer);
  scene.environment = studioEnv.texture;
  if ("environmentIntensity" in scene) scene.environmentIntensity = 0.55;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xe8e2ec, 1.15));
  const key = new THREE.DirectionalLight(0xfff7ee, 1.85);
  key.position.set(1.2, 4.4, 2.9);
  key.target.position.set(0, 0.85, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.8, bottom: -1.5, near: 0.5, far: 9 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 5;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xeae6ff, 0.85); fill.position.set(-2.6, 1.9, 1.8); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xfff4f8, 0.95); rim.position.set(-0.5, 2.5, -3.1); scene.add(rim);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.12 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Bục đứng tròn phong cách showroom thời trang tối giản
  const pedestalMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.55, metalness: 0.02 });
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.028, 64), pedestalMat);
  pedestal.position.y = -0.014;
  pedestal.receiveShadow = true;
  scene.add(pedestal);
  const pedestalRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.365, 0.0035, 12, 72),
    new THREE.MeshStandardMaterial({ color: 0xddd6fa, roughness: 0.4 })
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
    skin: new THREE.MeshPhysicalMaterial({ color: 0xf0e1d4, roughness: 0.46, metalness: 0, sheen: 0.18, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xfff5ec) }),
    hair: new THREE.MeshStandardMaterial({ color: 0x524745, roughness: 0.6, metalness: 0.03 }),
    top: patchClothMaterial(new THREE.MeshStandardMaterial({ color: 0x4f9662, roughness: 0.78, side: THREE.DoubleSide }), "top"),
    collar: new THREE.MeshStandardMaterial({ color: 0x4f9662, roughness: 0.76, side: THREE.DoubleSide }),
    button: new THREE.MeshStandardMaterial({ color: 0xf7f4ef, roughness: 0.32 }),
    pants: patchClothMaterial(new THREE.MeshStandardMaterial({ color: 0x2b3431, roughness: 0.78, side: THREE.DoubleSide }), "pants"),
    skirt: patchClothMaterial(new THREE.MeshPhysicalMaterial({ color: 0x8c5e64, roughness: 0.74, side: THREE.DoubleSide }), "skirt"),
    bag: new THREE.MeshStandardMaterial({ color: 0xc49a63, roughness: 0.45 }),
    strap: new THREE.MeshStandardMaterial({ color: 0x8a6438, roughness: 0.55 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xd9c38c, roughness: 0.28, metalness: 0.82 })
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

  function rebuild() {
    for (const child of [...rig.children]) { rig.remove(child); child.traverse((o) => { if (!o.userData.cached) o.geometry?.dispose(); }); }
    const colors = params.colors || {};
    if (colors.top != null) mats.top.color.setHex(colors.top);
    mats.collar.color.setHex(colors.collar ?? colors.top ?? 0x4f9662);
    mats.button.color.setHex(colors.button ?? 0xf3efe8);
    if (colors.pants != null) mats.pants.color.setHex(colors.pants);
    if (colors.skirt != null) mats.skirt.color.setHex(colors.skirt);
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
      studioEnv.dispose();
      if (frontTexture) frontTexture.dispose();
      blobTexture.dispose();
      renderer.dispose();
    }
  };
}
