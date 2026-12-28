// SafeFit: Lớp phủ trang phục 3D thật (Three.js PBR) đặt trực tiếp lên khung Camera live.
// Đồng bộ chính xác từng pixel theo khớp vai, khuỷu tay, hông, độ xoay 3D của cơ thể và ánh sáng phòng.

import * as THREE from "./libs/three.module.js";

function createStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new THREE.Scene();
  env.background = new THREE.Color(0xdcdde6);
  const panel = (color, pos, scale, rx, ry) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
    m.position.set(...pos);
    m.scale.set(...scale);
    m.rotation.set(rx, ry, 0);
    env.add(m);
  };
  panel(0xffffff, [2.6, 2.2, 3.2], [4, 4, 1], 0.25, -0.5);
  panel(0xf4f0ff, [-3.0, 1.4, 2.2], [3.8, 3.8, 1], 0.1, 0.7);
  panel(0xfff8f0, [0, 3.6, 0.5], [4.5, 4.5, 1], Math.PI / 2, 0);
  panel(0xe8f5ee, [0, -2.8, 1.5], [4.5, 4.5, 1], -Math.PI / 2, 0);
  const rt = pmrem.fromScene(env, 0.04);
  pmrem.dispose();
  return rt.texture;
}

// Shader mở rộng vật liệu PBR: vân dệt vải theo chất liệu + chiếu ảnh sản phẩm thật lên mặt trước áo 3D
function patchArClothMaterial(mat, state) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.sfWeave = { value: state.weave };
    shader.uniforms.sfFrontOn = { value: state.frontOn ? 1 : 0 };
    shader.uniforms.sfFrontTex = { value: state.frontTex };
    shader.uniforms.sfFrontBox = { value: state.frontBox };
    mat.userData.shader = shader;
    shader.vertexShader = `varying vec3 sfLocalPos;\nvarying vec3 sfLocalNorm;\n${shader.vertexShader}`
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nsfLocalPos = position;\nsfLocalNorm = normal;"
      );
    shader.fragmentShader = `
      uniform float sfWeave;
      uniform float sfFrontOn;
      uniform sampler2D sfFrontTex;
      uniform vec4 sfFrontBox;
      varying vec3 sfLocalPos;
      varying vec3 sfLocalNorm;
      ${shader.fragmentShader}
    `.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      if (sfWeave > 0.5) {
        float w = 0.0;
        if (sfWeave < 1.5) {
          float diag = sin((sfLocalPos.x * 42.0 + sfLocalPos.y * 42.0) * 6.2831);
          w = diag * 0.032;
        } else if (sfWeave < 2.5) {
          float gx = sin(sfLocalPos.x * 78.0 * 6.2831);
          float gy = sin(sfLocalPos.y * 78.0 * 6.2831);
          w = (gx * gy) * 0.022;
        } else {
          float rib = sin(sfLocalPos.x * 30.0 * 6.2831);
          w = rib * 0.038;
        }
        diffuseColor.rgb = clamp(diffuseColor.rgb * (1.0 + w), 0.0, 1.0);
      }
      if (sfFrontOn > 0.5 && sfLocalNorm.z > 0.08) {
        vec2 fuv = vec2(
          (sfLocalPos.x - sfFrontBox.x) / max(0.001, sfFrontBox.z),
          (sfLocalPos.y - sfFrontBox.y) / max(0.001, sfFrontBox.w)
        );
        if (fuv.x >= 0.0 && fuv.x <= 1.0 && fuv.y >= 0.0 && fuv.y <= 1.0) {
          vec4 fcol = texture2D(sfFrontTex, fuv);
          float facing = smoothstep(0.08, 0.36, sfLocalNorm.z);
          float edge = smoothstep(0.0, 0.05, fuv.x) * smoothstep(1.0, 0.95, fuv.x)
                     * smoothstep(0.0, 0.05, fuv.y) * smoothstep(1.0, 0.95, fuv.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, fcol.rgb, fcol.a * facing * edge * 0.96);
        }
      }`
    );
  };
  mat.customProgramCacheKey = () => "safefit-ar-3d-cloth-v1";
  return mat;
}

// Tạo lưới thân áo / đầm / chân váy 3D chuẩn hóa theo đơn vị vai = 1 (nửa vai = 0.5)
// Tọa độ y: 0 là đường ngang vai, âm đi xuống eo/hông/đầu gối.
function buildLoftMesh(profileFn, { radSeg = 44, ySeg = 26, yTop = 0.06, yBot = -1.25, neckScoop = 0.14 } = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= ySeg; iy++) {
    const v = iy / ySeg; // 0 = top, 1 = bottom
    const yBase = yTop + (yBot - yTop) * v;
    const { rx, rz, foldAmp = 0.015, foldFreq = 6 } = profileFn(v);

    for (let ix = 0; ix <= radSeg; ix++) {
      const u = ix / radSeg;
      const a = u * Math.PI * 2; // 0 = +Z (front center), PI = -Z (back)
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);

      // Tạo nếp gấp vải dọc tự nhiên tăng dần về gấu áo/váy
      const fold = Math.sin(a * foldFreq + v * 1.4) * foldAmp * (0.2 + 0.8 * v);
      // Hơi dẹt hơn một chút phía lưng, phồng tự nhiên phía ngực
      const frontBulge = cosA > 0 ? Math.pow(cosA, 2) * (0.045 * Math.sin(Math.min(1, v * 1.6) * Math.PI)) : 0;

      const x = sinA * (rx + fold);
      const z = cosA * (rz + fold) + frontBulge;

      // Khoét cổ áo tròn/chữ V ở hàng trên cùng phía trước để lộ cổ thật của người mặc!
      let y = yBase;
      if (neckScoop > 0 && v < 0.22 && cosA > 0) {
        const topFactor = 1 - v / 0.22;
        const centerFactor = Math.pow(cosA, 2.2);
        y -= neckScoop * topFactor * centerFactor;
      }
      // Bo nhẹ đường gấu dưới hơi cong tự nhiên
      if (v > 0.85) {
        const hemFactor = (v - 0.85) / 0.15;
        y -= Math.cos(a) * 0.025 * hemFactor;
      }

      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  const stride = radSeg + 1;
  for (let iy = 0; iy < ySeg; iy++) {
    for (let ix = 0; ix < radSeg; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Tạo 1 ống tay áo 3D (có phần chỏm vai bo tròn + ống tay thon dần) hướng dọc xuống -Y từ gốc vai (0,0,0)
function buildSleeveGeo(length, topR, botR) {
  const geo = new THREE.CylinderGeometry(topR, botR, length, 24, 10, true);
  geo.translate(0, -length * 0.5, 0);
  // Nắn nhẹ ống tay hơi bầu ở bắp tay
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.min(1, Math.max(0, -y / length));
    const puff = 1 + Math.sin(t * Math.PI) * 0.08;
    pos.setX(i, pos.getX(i) * puff);
    pos.setZ(i, pos.getZ(i) * puff * 0.92);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildPantsLegGeo(length, topR, botR) {
  const geo = new THREE.CylinderGeometry(topR, botR, length, 24, 12, true);
  geo.translate(0, -length * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Tạo nhẹ đường ly trước ống quần
    const crease = z > 0 ? Math.exp(-Math.abs(x) * 14) * 0.025 : 0;
    pos.setZ(i, z + crease);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createAr3dOverlay() {
  const canvas = document.createElement("canvas");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.environment = createStudioEnv(renderer);

  // OrthographicCamera khớp 1:1 với tọa độ pixel của khung Camera AR
  const camera = new THREE.OrthographicCamera(-200, 200, 250, -250, -1000, 1000);
  camera.position.set(0, 0, 500);
  camera.lookAt(0, 0, 0);

  const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0xc8cce0, 0.85);
  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.15);
  keyLight.position.set(220, 320, 420);
  const fillLight = new THREE.DirectionalLight(0xe6e8ff, 0.55);
  fillLight.position.set(-260, 140, 240);
  const rimLight = new THREE.DirectionalLight(0xffffff, 0.45);
  rimLight.position.set(0, 220, -320);
  scene.add(hemiLight, keyLight, fillLight, rimLight);

  // Texture placeholder 1x1 trong suốt cho ảnh mặt trước
  const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  dummyTex.needsUpdate = true;

  const shaderState = {
    weave: 2,
    frontOn: false,
    frontTex: dummyTex,
    frontBox: new THREE.Vector4(-0.55, -1.18, 1.1, 1.24)
  };

  const frontMat = patchArClothMaterial(new THREE.MeshPhysicalMaterial({
    color: 0xc5bbf5,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffffff),
    side: THREE.FrontSide
  }), shaderState);

  // Lớp vải mặt trong tối hơn một chút để nhìn thấy chiều sâu thật trong cổ áo & gấu tay
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x56506c,
    roughness: 0.92,
    side: THREE.BackSide
  });

  const detailMat = new THREE.MeshStandardMaterial({
    color: 0xf7f5ef,
    roughness: 0.38,
    metalness: 0.08
  });

  const root = new THREE.Group();
  scene.add(root);

  let builtCategory = null;
  let garmentGroup = null;
  let leftPivot = null;
  let rightPivot = null;
  let userFrontTex = null;
  let curFrontSource = null;

  function disposeGroup(grp) {
    if (!grp) return;
    grp.traverse((obj) => {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
    root.remove(grp);
  }

  function buildGarmentRig(category) {
    disposeGroup(garmentGroup);
    garmentGroup = new THREE.Group();
    leftPivot = null;
    rightPivot = null;
    builtCategory = category;

    const addCloth = (geo, parent = garmentGroup) => {
      const outer = new THREE.Mesh(geo, frontMat);
      const inner = new THREE.Mesh(geo, innerMat);
      parent.add(outer, inner);
      return outer;
    };

    if (category === "pants") {
      // Cạp quần & phần hông 3D
      const pelvisGeo = buildLoftMesh((v) => ({
        rx: 0.44 + v * 0.09,
        rz: 0.25 + v * 0.05,
        foldAmp: 0.008,
        foldFreq: 4
      }), { yTop: 0.06, yBot: -0.42, neckScoop: 0 });
      addCloth(pelvisGeo);

      // Ống quần trái & phải gắn khớp xoay độc lập tại hông
      leftPivot = new THREE.Group();
      leftPivot.position.set(-0.24, -0.34, 0);
      addCloth(buildPantsLegGeo(1.22, 0.24, 0.2), leftPivot);

      rightPivot = new THREE.Group();
      rightPivot.position.set(0.24, -0.34, 0);
      addCloth(buildPantsLegGeo(1.22, 0.24, 0.2), rightPivot);

      garmentGroup.add(leftPivot, rightPivot);
      shaderState.frontBox.set(-0.56, -1.52, 1.12, 1.56);
    } else if (category === "skirt") {
      const skirtGeo = buildLoftMesh((v) => ({
        rx: 0.42 + Math.pow(v, 0.9) * 0.44,
        rz: 0.25 + Math.pow(v, 0.95) * 0.26,
        foldAmp: 0.042,
        foldFreq: 10
      }), { yTop: 0.06, yBot: -1.32, neckScoop: 0 });
      addCloth(skirtGeo);
      shaderState.frontBox.set(-0.75, -1.32, 1.5, 1.38);
    } else {
      const isDress = category === "dress";
      const isShirt = category === "shirt";
      const isPolo = category === "polo";
      const isJacket = category === "jacket";

      // Thân áo / Đầm 3D có độ phồng ngực, thắt eo tự nhiên và khoét cổ hở để lộ cổ thật
      const torsoGeo = buildLoftMesh((v) => {
        if (isDress) {
          const waistCurve = v < 0.36 ? 0.52 - v * 0.24 : 0.43 + Math.pow((v - 0.36) / 0.64, 1.15) * 0.42;
          const depthCurve = v < 0.36 ? 0.27 - v * 0.06 : 0.25 + Math.pow((v - 0.36) / 0.64, 1.1) * 0.2;
          return { rx: waistCurve, rz: depthCurve, foldAmp: v > 0.38 ? 0.034 : 0.01, foldFreq: 9 };
        }
        const boxy = isJacket ? 0.04 : 0;
        const rx = 0.52 + boxy - Math.sin(v * Math.PI) * (isJacket ? 0.015 : 0.04) + v * 0.01;
        const rz = 0.28 + boxy * 0.55 - Math.sin(v * Math.PI) * 0.02;
        return { rx, rz, foldAmp: isJacket ? 0.01 : 0.014, foldFreq: 6 };
      }, {
        yTop: 0.02,
        yBot: isDress ? -1.82 : isJacket ? -1.16 : -1.22,
        neckScoop: isDress ? 0.22 : isShirt || isPolo ? 0.18 : isJacket ? 0.14 : 0.15
      });
      addCloth(torsoGeo);

      // Cổ áo 3D ôm mượt sát cổ, tuyệt đối không nhô khối vuông lên mặt
      if (isShirt || isPolo) {
        // Viền cổ đứng thấp ôm quanh hõm cổ
        const collarBand = new THREE.CylinderGeometry(0.21, 0.23, 0.075, 28, 1, true, -Math.PI * 0.72, Math.PI * 1.44);
        collarBand.rotateY(Math.PI);
        const bandOuter = new THREE.Mesh(collarBand, frontMat);
        const bandInner = new THREE.Mesh(collarBand, innerMat);
        bandOuter.position.set(0, 0.01, -0.01);
        bandInner.position.set(0, 0.01, -0.01);
        garmentGroup.add(bandOuter, bandInner);

        // Hai ve cổ bẻ thanh mảnh nằm áp sát ngực trên
        const lapelShape = new THREE.Shape();
        lapelShape.moveTo(0, 0);
        lapelShape.lineTo(0.14, 0.04);
        lapelShape.lineTo(0.11, -0.10);
        lapelShape.lineTo(0.01, -0.05);
        lapelShape.closePath();
        const lapelGeo = new THREE.ExtrudeGeometry(lapelShape, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });

        const rLapel = new THREE.Mesh(lapelGeo, frontMat);
        rLapel.position.set(0.02, -0.06, 0.265);
        rLapel.rotation.set(0.08, 0.28, -0.06);
        const lLapel = new THREE.Mesh(lapelGeo, frontMat);
        lLapel.scale.x = -1;
        lLapel.position.set(-0.02, -0.06, 0.265);
        lLapel.rotation.set(0.08, -0.28, 0.06);
        garmentGroup.add(lLapel, rLapel);

        // Nẹp nút 3D + hàng cúc ngọc
        const btnCount = isShirt ? 5 : 2;
        const btnGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.012, 14);
        btnGeo.rotateX(Math.PI / 2);
        for (let i = 0; i < btnCount; i++) {
          const btn = new THREE.Mesh(btnGeo, detailMat);
          btn.position.set(0, -0.20 - i * (isShirt ? 0.20 : 0.14), 0.305);
          garmentGroup.add(btn);
        }
      } else if (isJacket) {
        // Cổ đứng áo khoác + khóa kéo kim loại dọc giữa thân
        const collarBand = new THREE.CylinderGeometry(0.225, 0.245, 0.10, 28, 1, true, -Math.PI * 0.78, Math.PI * 1.56);
        collarBand.rotateY(Math.PI);
        const bandOuter = new THREE.Mesh(collarBand, frontMat);
        const bandInner = new THREE.Mesh(collarBand, innerMat);
        bandOuter.position.set(0, 0.015, -0.005);
        bandInner.position.set(0, 0.015, -0.005);
        garmentGroup.add(bandOuter, bandInner);

        const zipGeo = new THREE.BoxGeometry(0.026, 1.04, 0.016);
        const zipMesh = new THREE.Mesh(zipGeo, detailMat);
        zipMesh.position.set(0, -0.62, 0.325);
        garmentGroup.add(zipMesh);
      } else {
        // Viền bo cổ tròn 3D ôm gọn
        const ribGeo = new THREE.TorusGeometry(isDress ? 0.24 : 0.21, 0.02, 10, 30);
        ribGeo.rotateX(Math.PI * 0.5);
        const rib = new THREE.Mesh(ribGeo, frontMat);
        rib.position.set(0, -0.03, 0.01);
        garmentGroup.add(rib);
      }

      // Tay áo 3D ôm liền vai gọn gàng, xoay theo khớp khuỷu tay thật
      if (!isDress) {
        const isLongSleeve = isShirt || isJacket;
        const sLen = isLongSleeve ? 0.96 : 0.42;
        const sTopR = isJacket ? 0.18 : isShirt ? 0.165 : 0.16;
        const sBotR = isJacket ? 0.132 : isShirt ? 0.118 : 0.145;

        const makeArm = (side) => {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.48, -0.08, 0);
          const cap = new THREE.Mesh(new THREE.SphereGeometry(sTopR * 0.98, 18, 14), frontMat);
          cap.scale.set(0.95, 0.72, 0.88);
          pivot.add(cap);
          addCloth(buildSleeveGeo(sLen, sTopR, sBotR), pivot);
          return pivot;
        };
        leftPivot = makeArm(-1);
        rightPivot = makeArm(1);
        garmentGroup.add(leftPivot, rightPivot);
      }

      shaderState.frontBox.set(-0.56, isDress ? -1.82 : -1.22, 1.12, isDress ? 1.88 : 1.28);
    }

    root.add(garmentGroup);
  }

  function setGarment({ category = "shirt", fabric = "medium", colorHex = "#c5bbf5", frontCanvas = null } = {}) {
    if (category !== builtCategory) buildGarmentRig(category);

    // Cập nhật màu áo & mặt trong
    const col = new THREE.Color(/^#?[0-9a-f]{6}$/i.test(String(colorHex)) ? colorHex : "#c5bbf5");
    frontMat.color.copy(col);
    innerMat.color.copy(col).multiplyScalar(0.45);

    // Cập nhật vân vải & độ nhám theo chất liệu
    const weaveCode = fabric === "none" ? 1 : fabric === "high" ? 3 : 2;
    shaderState.weave = weaveCode;
    frontMat.roughness = fabric === "none" ? 0.86 : fabric === "high" ? 0.72 : 0.78;

    // Chiếu ảnh sản phẩm thật lên mặt trước áo 3D nếu có
    if (frontCanvas !== curFrontSource) {
      curFrontSource = frontCanvas;
      if (userFrontTex) { userFrontTex.dispose(); userFrontTex = null; }
      if (frontCanvas && (frontCanvas.width || frontCanvas.naturalWidth)) {
        userFrontTex = new THREE.Texture(frontCanvas);
        userFrontTex.colorSpace = THREE.SRGBColorSpace;
        userFrontTex.needsUpdate = true;
        shaderState.frontTex = userFrontTex;
        shaderState.frontOn = true;
      } else {
        shaderState.frontTex = dummyTex;
        shaderState.frontOn = false;
      }
    }

    const sh = frontMat.userData.shader;
    if (sh) {
      sh.uniforms.sfWeave.value = shaderState.weave;
      sh.uniforms.sfFrontOn.value = shaderState.frontOn ? 1 : 0;
      sh.uniforms.sfFrontTex.value = shaderState.frontTex;
      sh.uniforms.sfFrontBox.value.copy(shaderState.frontBox);
    }
  }

  function render(w, h, lm, opts = {}) {
    if (!garmentGroup) buildGarmentRig(opts.category || "shirt");

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rw = Math.round(w * dpr), rh = Math.round(h * dpr);
    if (canvas.width !== rw || canvas.height !== rh) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
    }
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.updateProjectionMatrix();

    // Điều chỉnh ánh sáng studio theo ánh sáng thực của phòng từ webcam
    const amb = opts.ambientLight ?? 1.0;
    keyLight.intensity = 1.15 * amb;
    hemiLight.intensity = 0.85 * amb;

    const scale = opts.scale || 1;
    const isBottom = builtCategory === "pants" || builtCategory === "skirt";
    const torsoH = Math.max(60, lm.hy - lm.sy);
    const shoulderSpan = Math.max(68, lm.sw * 2);

    // Quy đổi tọa độ pixel (0..w, 0..h) sang tọa độ Three.js (gốc giữa màn hình, +Y hướng lên)
    const toWorldX = (px) => px - w / 2;
    const toWorldY = (py) => h / 2 - py;

    const anchorX = (isBottom ? (lm.lWaist.x + lm.rWaist.x) / 2 : lm.cx) + (lm.ox || 0);
    const anchorY = (isBottom ? lm.wy : lm.sy + torsoH * 0.04) + (lm.oy || 0);

    root.position.set(toWorldX(anchorX), toWorldY(anchorY), 0);

    // Tỷ lệ ngang khớp chính xác bề rộng vai thật, co giãn theo đúng thông số Size đang chọn!
    const fitX = Math.max(0.82, Math.min(1.28, opts.fitScaleX || 1));
    const fitY = Math.max(0.78, Math.min(1.26, opts.fitScaleY || 1));
    const sx = shoulderSpan * (isBottom ? 0.94 : 1.12) * scale * fitX;
    const sy = (isBottom ? torsoH * 1.12 : torsoH * 1.04) * scale * fitY;
    const sz = sx * 0.85;
    root.scale.set(sx, sy, sz);

    // Nghiêng theo vai (Roll) + Xoay 3D trái/phải theo độ sâu vai (Yaw từ MediaPipe)
    const roll = -Math.max(-0.36, Math.min(0.36, lm.tilt || 0));
    const yaw = Math.max(-0.65, Math.min(0.65, opts.yaw || 0));
    root.rotation.set(0.06, yaw, roll);

    // Xoay 2 ống tay áo / 2 ống quần 3D theo khớp khuỷu tay / đầu gối thật!
    if (leftPivot && rightPivot) {
      if (builtCategory === "pants") {
        const lAng = Math.atan2(lm.lKnee.x - lm.lHip.x, Math.max(20, lm.lKnee.y - lm.lHip.y));
        const rAng = Math.atan2(lm.rKnee.x - lm.rHip.x, Math.max(20, lm.rKnee.y - lm.rHip.y));
        leftPivot.rotation.z = Math.max(-0.45, Math.min(0.45, lAng));
        rightPivot.rotation.z = Math.max(-0.45, Math.min(0.45, rAng));
      } else {
        // Góc tay hướng xuống: 0 là thẳng đứng xuống dưới (-Y)
        const lAng = Math.atan2(lm.lElbow.x - lm.lShoulder.x, Math.max(12, lm.lElbow.y - lm.lShoulder.y));
        const rAng = Math.atan2(lm.rElbow.x - lm.rShoulder.x, Math.max(12, lm.rElbow.y - lm.rShoulder.y));
        leftPivot.rotation.z = Math.max(-1.2, Math.min(0.35, lAng - roll));
        rightPivot.rotation.z = Math.max(-0.35, Math.min(1.2, rAng - roll));
      }
    }

    renderer.render(scene, camera);
    return canvas;
  }

  function dispose() {
    disposeGroup(garmentGroup);
    if (userFrontTex) userFrontTex.dispose();
    dummyTex.dispose();
    frontMat.dispose();
    innerMat.dispose();
    detailMat.dispose();
    renderer.dispose();
  }

  return { canvas, setGarment, render, dispose };
}
