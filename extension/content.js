(() => {
  "use strict";

  const PROFILE_KEY = "safefitProfiles";
  const ACTIVE_KEY = "safefitActiveProfile";
  const LEGACY_KEY = "safefitProfile";
  const SIZE_ORDER = ["S", "M", "L", "XL"];
  const LABELS = { shoulder: "Vai", chest: "Ngực", waist: "Eo", hip: "Mông", length: "Chiều dài" };
  const STATUS = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng / form thụng", poor: "Chật" };

  if (document.getElementById("safefit-widget")) return;
  const widget = document.createElement("aside");
  widget.id = "safefit-widget";
  widget.setAttribute("aria-label", "Tư vấn chọn size SafeFit");
  widget.innerHTML = `
    <div class="sf-head">
      <div class="sf-brand"><span class="sf-mark">S</span><span><strong>SafeFit</strong><small>Chọn size vừa vặn</small></span></div>
      <button class="sf-toggle" type="button" aria-label="Thu gọn SafeFit" title="Thu gọn">−</button>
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
        <div class="sf-note">Ước tính từ số đo hồ sơ và bảng size sản phẩm.</div>
      </div>
    </div>
    <div class="sf-foot"><span>●</span> Bảo mật cục bộ · Không gửi dữ liệu</div>`;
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
      <p class="sf-modal-subtitle">Mô hình minh họa theo hồ sơ, không dùng ảnh hay camera.</p>
      <div class="sf-tryon-layout">
        <div class="sf-mannequin-stage"><div class="sf-model-badge"><i></i><span class="sf-model-status">Đang xem size M</span></div><div class="sf-gender-switch" role="group" aria-label="Chọn giới tính mannequin"><span>Giới tính</span><button type="button" data-gender="female">Nữ</button><button type="button" data-gender="male">Nam</button></div><div class="sf-stage-profile-name"></div><canvas class="sf-three-canvas" aria-label="Mô hình mannequin 3D SafeFit" hidden></canvas>
          <div class="sf-css-mannequin" role="img" aria-label="Mannequin 3D minh họa SafeFit">
            <i class="sf-part sf-head"></i><i class="sf-part sf-neck"></i>
            <i class="sf-part sf-arm left"></i><i class="sf-part sf-arm right"></i>
            <i class="sf-part sf-body-chest"></i><i class="sf-part sf-body-waist"></i><i class="sf-part sf-body-hips"></i>
            <i class="sf-part sf-cloth-chest"></i><i class="sf-part sf-cloth-waist"></i>
            <i class="sf-part sf-pants"></i><i class="sf-part sf-skirt" hidden></i>
            <i class="sf-part sf-leg left"></i><i class="sf-part sf-leg right"></i>
            <i class="sf-part sf-bag" hidden></i>
          </div>
          <div class="sf-stage-caption">Kéo hoặc dùng thanh trượt để xoay · Mô hình minh họa</div>
        </div>
        <div class="sf-tryon-controls">
          <div class="sf-control-block"><label for="sf-rotation">Xoay mô hình <strong class="sf-rotation-value">0°</strong></label><input id="sf-rotation" class="sf-rotation" type="range" min="0" max="360" step="1" value="0"></div>
          <div class="sf-control-block"><label for="sf-size-range">Size <strong class="sf-range-value"></strong></label><input id="sf-size-range" class="sf-size-range" type="range" min="0" max="3" step="1"><div class="sf-range-labels"><span>S</span><span>M</span><span>L</span><span>XL</span></div></div>
          <div class="sf-live-fit"><i></i><span class="sf-live-fit-text"></span></div>
          <div class="sf-score-incomplete" hidden><strong>Chưa đủ thông tin để chấm điểm</strong><span>Hãy bổ sung ít nhất hai số đo để SafeFit đối chiếu size chính xác hơn.</span><button type="button" class="sf-add-measurements">Bổ sung số đo</button></div>
          <section class="sf-differences"><strong>Đối chiếu với size đang chọn</strong><div class="sf-difference-list"></div><small>Mô phỏng tham khảo theo số đo bạn đã nhập và bảng size sản phẩm.</small></section>
          <div class="sf-outfit-block"><label>Phối thử cùng</label><div class="sf-outfit-options"><button type="button" class="sf-outfit-option" data-outfit="pants"><span class="sf-outfit-swatch pants-swatch"></span>Quần đen</button><button type="button" class="sf-outfit-option" data-outfit="skirt"><span class="sf-outfit-swatch skirt-swatch"></span>Chân váy</button><button type="button" class="sf-outfit-option" data-outfit="bag"><span class="sf-outfit-swatch bag-swatch">＋</span>Túi nhỏ</button></div><small class="sf-outfit-note">Đồ phối chỉ để minh họa trên mô hình.</small></div>
          <div class="sf-tryon-privacy">♧ &nbsp; Mô hình được dựng ngay trên thiết bị của bạn.</div>
        </div>
      </div>
    </section>`;
  document.documentElement.append(modal);

  const $ = (selector) => widget.querySelector(selector);
  let product = null;
  let profile = null;
  let selectedSize = null;
  let three = null;
  let threeView = null;
  let threeFrame = 0;

  async function initThreeView() {
    if (threeView) return threeView;
    try {
      three = await loadThreeLibrary();
      const canvas = modal.querySelector(".sf-three-canvas");
      const renderer = new three.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = three.PCFSoftShadowMap;
      const scene = new three.Scene(); scene.background = new three.Color(0xf4f7f1);
      const camera = new three.PerspectiveCamera(30, 1, 0.1, 100); camera.position.set(0, 0.48, 6.8); camera.lookAt(0, 0.42, 0);
      scene.add(new three.HemisphereLight(0xffffff, 0x849080, 2.1));
      const keyLight = new three.DirectionalLight(0xfff3df, 3.2); keyLight.position.set(-3, 5, 5); keyLight.castShadow = true; keyLight.shadow.mapSize.set(1024, 1024); keyLight.shadow.radius = 4; scene.add(keyLight);
      const fillLight = new three.DirectionalLight(0xdcecff, 1.2); fillLight.position.set(4, 2, -3); scene.add(fillLight);
      const floor = new three.Mesh(new three.PlaneGeometry(20, 20), new three.ShadowMaterial({ opacity: 0.13 }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -1.15; floor.receiveShadow = true; scene.add(floor);
      const rig = new three.Group(); scene.add(rig);
      const torso = new three.Group(); rig.add(torso);
      const legs = new three.Group(); rig.add(legs);
      const skin = new three.MeshStandardMaterial({ color: 0xd3a184, roughness: 0.82 });
      const clothes = new three.MeshStandardMaterial({ color: 0x4f9662, roughness: 0.72 });
      const pantsMaterial = new three.MeshStandardMaterial({ color: 0x283532, roughness: 0.76 });
      const skirtMaterial = new three.MeshStandardMaterial({ color: 0x8c5e64, roughness: 0.76 });
      const accessoryMaterial = new three.MeshStandardMaterial({ color: 0xc59b64, roughness: 0.62 });
      const addSphere = (parent, name, material, xyz, scale) => {
        const mesh = new three.Mesh(new three.SphereGeometry(1, 32, 24), material);
        mesh.name = name; mesh.position.set(...xyz); mesh.scale.set(...scale); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
      };
      const addCylinder = (parent, name, material, xyz, top, bottom, height) => {
        const mesh = new three.Mesh(new three.CylinderGeometry(top, bottom, height, 32), material);
        mesh.name = name; mesh.position.set(...xyz); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
      };
      const addCapsule = (parent, name, material, xyz, radius, length) => {
        const mesh = new three.Mesh(new three.CapsuleGeometry(radius, length, 5, 24), material);
        mesh.name = name; mesh.position.set(...xyz); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
      };
      const profileGeometry = (points) => new three.SplineCurve(points.map(([x, y]) => new three.Vector2(x, y))).getPoints(32);
      const chestProfile = profileGeometry([[0.1,-0.55],[0.35,-0.5],[0.46,-0.33],[0.43,-0.12],[0.48,0.04],[0.55,0.2],[0.53,0.36],[0.43,0.49],[0.23,0.56],[0.1,0.55]]);
      const waistProfile = profileGeometry([[0.16,-0.5],[0.31,-0.43],[0.38,-0.25],[0.35,-0.05],[0.35,0.16],[0.39,0.34],[0.31,0.47],[0.15,0.5]]);
      const hipProfile = profileGeometry([[0.15,-0.45],[0.37,-0.42],[0.52,-0.28],[0.58,-0.1],[0.57,0.08],[0.5,0.25],[0.39,0.4],[0.18,0.46]]);
      const addLathe = (parent, name, material, xyz, curve, scale = [1,1,1]) => {
        const geometry = new three.LatheGeometry(curve, 48);
        const mesh = new three.Mesh(geometry, material); mesh.name = name; mesh.position.set(...xyz); mesh.scale.set(...scale); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
      };
      const chest = addLathe(torso, "body-chest", skin, [0, 0.57, 0], chestProfile, [1, 1, 0.65]);
      const waist = addLathe(torso, "body-waist", skin, [0, 0.02, 0], waistProfile, [1, 1, 0.62]);
      const hips = addLathe(torso, "body-hips", skin, [0, -0.38, 0], hipProfile, [1, 1, 0.67]);
      addCylinder(torso, "neck", skin, [0, 1.2, 0], 0.16, 0.17, 0.34);
      addSphere(torso, "head", skin, [0, 1.65, 0], [0.34, 0.43, 0.32]);
      for (const side of [-1, 1]) {
        const arm = addCapsule(torso, `arm-${side}`, skin, [side * 0.62, 0.43, 0], 0.14, 0.58); arm.rotation.z = -side * 0.08;
        const forearm = addCapsule(torso, `forearm-${side}`, skin, [side * 0.68, -0.12, 0], 0.12, 0.42); forearm.rotation.z = -side * 0.04;
        addSphere(torso, `hand-${side}`, skin, [side * 0.7, -0.49, 0], [0.11, 0.15, 0.1]);
        addCapsule(legs, `leg-${side}`, skin, [side * 0.22, -0.48, 0], 0.18, 0.56);
        addSphere(legs, `foot-${side}`, skin, [side * 0.22, -1.02, 0.13], [0.14, 0.09, 0.27]);
      }
      const garments = new three.Group(); rig.add(garments);
      const shirtChest = addLathe(garments, "shirt-chest", clothes, [0, 0.57, 0], chestProfile, [1.08, 1.08, 0.72]);
      const shirtWaist = addLathe(garments, "shirt-waist", clothes, [0, 0.02, 0], waistProfile, [1.1, 1.06, 0.69]);
      const pantsHip = addLathe(garments, "pants-hips", pantsMaterial, [0, -0.38, 0], hipProfile, [1.08, 1.04, 0.74]);
      const garmentLegs = [-1, 1].map((side) => addCylinder(garments, `garment-leg-${side}`, pantsMaterial, [side * 0.22, -0.78, 0], 0.21, 0.24, 0.9));
      const skirt = addLathe(garments, "skirt", skirtMaterial, [0, -0.56, 0], hipProfile, [1.2, 1.3, 0.78]);
      const bag = addSphere(garments, "bag", accessoryMaterial, [0.69, 0.34, 0.2], [0.2, 0.26, 0.12]);
      const resize = () => { const rect = canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return; renderer.setSize(rect.width, rect.height, false); camera.aspect = rect.width / rect.height; camera.updateProjectionMatrix(); };
      const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
      const draw = () => { if (modal.hidden) { threeFrame = 0; return; } threeFrame = requestAnimationFrame(draw); renderer.render(scene, camera); };
      threeView = { renderer, scene, camera, rig, torso, legs, chest, waist, hips, shirtChest, shirtWaist, pantsHip, garmentLegs, skirt, bag, clothes, observer };
      canvas.hidden = false; modal.querySelector(".sf-css-mannequin").hidden = true; resize();
      applyThreeFit();
      draw();
      return threeView;
    } catch {
      modal.querySelector(".sf-three-canvas").hidden = true;
      modal.querySelector(".sf-css-mannequin").hidden = false;
      return null;
    }
  }

  async function loadThreeLibrary() {
    if (globalThis.THREE?.WebGLRenderer) return globalThis.THREE;
    const moduleUrl = chrome.runtime.getURL("libs/three.module.js");
    try {
      const moduleApi = await import(moduleUrl);
      if (moduleApi.WebGLRenderer && moduleApi.CapsuleGeometry) return moduleApi;
    } catch { /* Thử định dạng script thường ở dưới. */ }
    for (const file of ["libs/three.min.js", "libs/three.js"]) {
      try {
        await import(chrome.runtime.getURL(file));
        if (globalThis.THREE?.WebGLRenderer) return globalThis.THREE;
      } catch { /* Tệp định dạng này không có, thử tệp kế tiếp. */ }
    }
    throw new Error("Không tìm thấy bản Three.js có WebGLRenderer.");
  }

  function applyThreeFit() {
    if (!threeView || !profile || !selectedSize || !product) return;
    const v = threeView, m = profile.measurements || {}, size = product.sizes[selectedSize] || {};
    const male = profile.gender === "male";
    const scaleFor = (actual, reference, low = 0.82, high = 1.2) => actual ? Math.max(low, Math.min(high, Number(actual) / reference)) : 1;
    const easeRatio = (actual, garment, ease) => actual && garment ? Math.max(0.82, Math.min(1.2, Number(garment) / (Number(actual) + ease))) : 1;
    const chestShape = scaleFor(m.chest, 86), waistShape = scaleFor(m.waist, 70), hipShape = scaleFor(m.hip, 94);
    const shoulderFrame = male ? 1.14 : 0.96, waistFrame = male ? 1.12 : 0.9, hipFrame = male ? 0.91 : 1.08;
    v.chest.scale.set(chestShape * shoulderFrame, 1, 0.66 * chestShape);
    v.waist.scale.set(waistShape * waistFrame, 1, 0.64 * waistShape);
    v.hips.scale.set(hipShape * hipFrame, 1, 0.68 * hipShape);
    for (const side of [-1, 1]) {
      const arm = v.torso.getObjectByName(`arm-${side}`);
      const forearm = v.torso.getObjectByName(`forearm-${side}`);
      arm.position.x = side * (male ? 0.69 : 0.59);
      forearm.position.x = side * (male ? 0.74 : 0.65);
    }
    const heightScale = profile.height ? Math.max(0.9, Math.min(1.1, Number(profile.height) / 165)) : 1;
    v.legs.scale.y = heightScale;
    const chestFit = easeRatio(m.chest, size.chest, 12), waistFit = easeRatio(m.waist, size.waist, 8), hipFit = easeRatio(m.hip, size.hip, 8);
    const garmentChest = Math.max(1.1 * chestFit * shoulderFrame, chestShape * shoulderFrame * 1.08);
    const garmentWaist = Math.max(1.1 * waistFit * waistFrame, waistShape * waistFrame * 1.08);
    const garmentHip = Math.max(1.08 * hipFit * hipFrame, hipShape * hipFrame * 1.08);
    v.shirtChest.scale.set(garmentChest, 1.08 * heightScale, 0.72 * garmentChest);
    v.shirtWaist.scale.set(garmentWaist, 1.06 * heightScale, 0.69 * garmentWaist);
    v.pantsHip.scale.set(garmentHip, 1.04, 0.74 * garmentHip);
    v.garmentLegs.forEach((mesh) => { mesh.scale.y = heightScale; });
    v.rig.rotation.y = Number(modal.dataset.rotation || 0) * Math.PI / 180;
    const isSkirt = modal.dataset.bottom === "skirt";
    v.skirt.visible = isSkirt; v.pantsHip.visible = !isSkirt; v.garmentLegs.forEach((mesh) => { mesh.visible = !isSkirt; });
    v.bag.visible = modal.dataset.bag === "true";
    v.clothes.color.set(modal.classList.contains("poor") ? 0xcf5b50 : modal.classList.contains("close") ? 0xd4a438 : 0x4f9662);
  }

  function findProduct() {
    const card = document.querySelector("[data-product]");
    if (!card) return null;
    try {
      const value = JSON.parse(card.dataset.product);
      return value && value.sizes && value.name ? value : null;
    } catch { return null; }
  }

  function estimateChest(height, weight) {
    return height && weight ? Math.round(0.48 * height + 0.12 * weight + 1) : null;
  }
  function estimateShoulder(height, gender = "female") { return height ? Math.round(Number(height) * (gender === "male" ? 0.25 : 0.23)) : null; }
  function estimateInseam(height) { return height ? Math.round(height * 0.59) : null; }
  function estimateGarmentLength(height, productId) { return height ? Math.round(height * (productId === "pants-straight" ? 0.59 : 0.39)) : null; }

  function getTargets() {
    const m = profile?.measurements || {};
    const hasThreeMeasures = !!(m.chest && m.waist && m.hip);
    const usualGarment = hasThreeMeasures ? {} : (product.sizes[profile?.usualSize] || {});
    if (product.id === "pants-straight") return {
      waist: m.waist || (usualGarment.waist ? usualGarment.waist - 8 : null),
      hip: m.hip || null,
      length: estimateGarmentLength(profile?.height, product.id)
    };
    return {
      shoulder: m.shoulder || estimateShoulder(profile?.height, profile?.gender),
      chest: m.chest || (usualGarment.chest ? usualGarment.chest - 12 : estimateChest(profile?.height, profile?.weight)),
      waist: m.waist || null,
      hip: m.hip || null,
      length: estimateGarmentLength(profile?.height, product.id)
    };
  }

  // Ngực và eo cần thêm độ cử động; vai và chiều dài đối chiếu trực tiếp.
  function compare(key, garment, body) {
    const dimension = Number(garment);
    if (!Number.isFinite(dimension) || dimension <= 0 || !body) return null;
    const delta = dimension - Number(body);
    const status = fitStatus(key, delta);
    const lowerComfort = key === "chest" ? 6 : key === "waist" || key === "hip" ? 4 : 0;
    const upperComfort = key === "length" ? 3 : key === "chest" ? 18 : key === "waist" || key === "hip" ? 12 : 5;
    const tolerance = key === "shoulder" ? 8 : key === "length" ? 12 : 16;
    const distance = delta < lowerComfort ? lowerComfort - delta : delta > upperComfort ? delta - upperComfort : 0;
    const score = Math.max(25, Math.round(100 - Math.min(75, distance / tolerance * 55)));
    return { status, score, delta };
  }

  function fitStatus(key, delta) {
    if (delta < 0) return "poor";
    const lower = key === "chest" ? 6 : key === "waist" || key === "hip" ? 4 : 0;
    const upper = key === "length" ? 3 : key === "chest" ? 18 : key === "waist" || key === "hip" ? 12 : 5;
    if (delta < lower) return "close";
    if (delta > upper) return "roomy";
    return "fit";
  }

  function evaluate(size) {
    const garment = product.sizes[size] || {};
    const targets = getTargets();
    const parts = Object.keys(LABELS).map((key) => ({ key, value: compare(key, garment[key], targets[key]) }));
    const ringPriority = profile?.measurements?.chest && profile?.measurements?.waist && profile?.measurements?.hip;
    const measurable = parts.filter((part) => part.value && (!ringPriority || ["chest", "waist", "hip"].includes(part.key)));
    const inputCount = [profile?.measurements?.chest, profile?.measurements?.waist, profile?.measurements?.hip, profile?.height, profile?.weight, profile?.usualSize].filter(Boolean).length;
    return { score: inputCount >= 2 && measurable.length >= 1 ? Math.round(measurable.reduce((sum, part) => sum + part.value.score, 0) / measurable.length) : null, parts };
  }

  function bestSize() {
    return SIZE_ORDER.filter((size) => product.sizes[size]).map((size) => ({ size, ...evaluate(size) })).sort((a, b) => (b.score || 0) - (a.score || 0))[0];
  }

  function render() {
    product = findProduct();
    renderHistory();
    if (!profile || !product) {
      $(".sf-empty").hidden = false;
      $(".sf-result").hidden = true;
      $(".sf-insufficient").hidden = true;
      return;
    }
    const best = bestSize();
    const availableInputs = [profile.measurements?.chest, profile.measurements?.waist, profile.measurements?.hip, profile.height, profile.weight, profile.usualSize].filter(Boolean).length;
    const enoughData = availableInputs >= 2;
    if (!best) {
      $(".sf-empty").hidden = true;
      $(".sf-result").hidden = true;
      $(".sf-insufficient").hidden = false;
      $(".sf-insufficient").innerHTML = `<strong>Chưa đủ thông tin để chấm điểm</strong><p>Hãy điền thêm thông tin để SafeFit đưa ra kết quả chính xác hơn nhé!</p><button class="sf-primary sf-open-popup" type="button">Bổ sung số đo</button>`;
      return;
    }
    const hasScore = enoughData && Number.isFinite(best.score);
    $(".sf-insufficient").hidden = true;
    if (!product.sizes[selectedSize]) selectedSize = best.size || SIZE_ORDER.find((size) => product.sizes[size]);
    $(".sf-empty").hidden = true;
    $(".sf-result").hidden = false;
    $(".sf-product").textContent = product.name;
    const selectedResult = evaluate(selectedSize);
    $(".sf-best-size").textContent = `Size ${selectedSize}`;
    $(".sf-recommend").classList.toggle("incomplete", !hasScore);
    modal.dataset.gender = profile.gender === "male" ? "male" : "female";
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
    $(".sf-sizes").innerHTML = SIZE_ORDER.filter((size) => product.sizes[size]).map((size) => `<button type="button" class="sf-size ${size === selectedSize ? "active" : ""}" data-size="${size}" aria-pressed="${size === selectedSize}">${size}</button>`).join("");
    $(".sf-map").innerHTML = evaluate(selectedSize).parts.map(({ key, value }) => `<div class="sf-map-row"><span class="sf-map-name">${LABELS[key]}</span><span class="sf-meter"><i class="${value?.status || "na"}" style="width:${value ? Math.max(12, value.score) : 0}%"></i></span><span class="sf-status ${value?.status || "na"}">${value ? STATUS[value.status] : key === "length" && !profile.height ? "Chưa có chiều cao" : "Chưa có số đo"}</span></div>`).join("");
    updateTryon();
  }

  function updateTryon() {
    if (!product || !profile || !selectedSize) return;
    const sizes = SIZE_ORDER.filter((size) => product.sizes[size]);
    const slider = modal.querySelector(".sf-size-range");
    const sliderIndex = Math.max(0, sizes.indexOf(selectedSize));
    slider.max = String(Math.max(0, sizes.length - 1));
    slider.value = String(sliderIndex);
    modal.querySelector(".sf-range-value").textContent = selectedSize;
    const result = evaluate(selectedSize);
    const enoughToScore = Number.isFinite(result.score);
    renderTryonDifferences(enoughToScore);
    const worst = enoughToScore ? result.parts.reduce((status, part) => {
      if (!part.value) return status;
      const rank = { fit: 0, close: 1, roomy: 2, poor: 3 };
      return rank[part.value.status] > rank[status] ? part.value.status : status;
    }, "fit") : null;
    const fitBanner = modal.querySelector(".sf-live-fit");
    fitBanner.classList.toggle("incomplete", !enoughToScore);
    modal.querySelector(".sf-live-fit-text").textContent = enoughToScore
      ? `Độ vừa vặn ${result.score}% · ${STATUS[worst]}`
      : "Chưa đủ số đo để chấm điểm — Hãy bổ sung thêm thông số bên dưới";
    modal.querySelector(".sf-model-status").textContent = `Đang xem size ${selectedSize}`;
    modal.classList.remove("fit", "close", "roomy", "poor");
    if (worst) modal.classList.add(worst);
    const m = profile.measurements || {};
    const baseChest = Number(m.chest) || (profile.height && profile.weight ? estimateChest(profile.height, profile.weight) : null);
    const chestRatio = baseChest && product.sizes[selectedSize]?.chest ? product.sizes[selectedSize].chest / (baseChest + 12) : 1;
    const waistRatio = m.waist && product.sizes[selectedSize]?.waist ? product.sizes[selectedSize].waist / (m.waist + 8) : chestRatio;
    const hipRatio = m.hip && product.sizes[selectedSize]?.hip ? product.sizes[selectedSize].hip / (m.hip + 8) : waistRatio;
    const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
    const male = profile.gender === "male";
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
    const bottom = modal.dataset.bottom || "pants";
    const hasBag = modal.dataset.bag === "true";
    modal.querySelectorAll(".sf-skirt").forEach((el) => { el.hidden = bottom !== "skirt"; });
    modal.querySelectorAll(".sf-pants").forEach((el) => { el.hidden = bottom !== "pants"; });
    modal.querySelectorAll(".sf-bag").forEach((el) => { el.hidden = !hasBag; });
    modal.querySelectorAll(".sf-outfit-option").forEach((button) => {
      const active = button.dataset.outfit === bottom || (button.dataset.outfit === "bag" && hasBag);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    applyThreeFit();
  }
  function renderTryonDifferences(enoughToScore) {
    const size = product?.sizes?.[selectedSize] || {};
    const m = profile?.measurements || {};
    const bodyLength = estimateGarmentLength(profile.height, product.id);
    const shoulder = m.shoulder || estimateShoulder(profile.height, profile.gender);
    const dimensions = [
      ["Vai", shoulder, size.shoulder, "shoulder", m.shoulder ? "" : "Ước tính theo chiều cao"],
      ["Ngực", m.chest, size.chest, "chest", ""],
      ["Eo", m.waist, size.waist, "waist", ""],
      ["Mông", m.hip, size.hip, "hip", ""],
      ["Chiều dài", bodyLength, size.length, "length", "Ước tính theo chiều cao"]
    ];
    modal.querySelector(".sf-difference-list").innerHTML = dimensions.map(([label, body, garment, key, note]) => {
      if (key === "length" && !profile.height) return `<div><span>${label}</span><em>Chưa có chiều cao để đối chiếu</em></div>`;
      if (!body || !Number(garment)) return `<div><span>${label}</span><em>Chưa có số đo ${label.toLowerCase()} để so sánh</em></div>`;
      const delta = Number(garment) - Number(body);
      const sign = delta > 0 ? "+" : "";
      if (!enoughToScore) return `<div><span>${label}</span><strong class="unknown">${sign}${delta.toFixed(1)} cm (Chưa đủ dữ liệu để đánh giá)</strong></div>`;
      const status = fitStatus(key, delta);
      return `<div><span>${label}</span><strong class="${status}">${sign}${delta.toFixed(1)} cm (${STATUS[status]})${note ? `<small>${note}</small>` : ""}</strong></div>`;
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
        hip: numberOrNull(pick(saved.hip, saved.hips, raw.hip, raw.hips))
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
      }
      render();
    });
  }

  widget.addEventListener("click", (event) => {
    const sizeButton = event.target.closest("[data-size]");
    if (sizeButton) { selectedSize = sizeButton.dataset.size; render(); return; }
    if (event.target.closest(".sf-toggle")) {
      widget.classList.toggle("collapsed");
      const button = $(".sf-toggle");
      button.textContent = widget.classList.contains("collapsed") ? "+" : "−";
      button.title = widget.classList.contains("collapsed") ? "Mở SafeFit" : "Thu gọn";
    }
    if (event.target.closest(".sf-tryon-open")) {
      modal.hidden = false;
      updateTryon();
      if (threeView) { const draw = () => { if (modal.hidden) { threeFrame = 0; return; } threeFrame = requestAnimationFrame(draw); threeView.renderer.render(threeView.scene, threeView.camera); }; draw(); }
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
    const outfitButton = event.target.closest("[data-outfit]");
    if (outfitButton) {
      if (outfitButton.dataset.outfit === "bag") modal.dataset.bag = modal.dataset.bag === "true" ? "false" : "true";
      else modal.dataset.bottom = outfitButton.dataset.outfit;
      updateTryon();
    }
    const genderButton = event.target.closest("[data-gender]");
    if (genderButton) {
      const gender = genderButton.dataset.gender === "male" ? "male" : "female";
      profile = { ...profile, gender };
      profiles = profiles.map((item) => item.id === profile.id ? profile : item);
      chrome.storage.local.set({ [PROFILE_KEY]: profiles });
      render();
    }
    if (event.target.closest(".sf-add-measurements")) $(".sf-note").textContent = "Mở SafeFit trên thanh công cụ để bổ sung số đo vào hồ sơ.";
    if (event.target.closest(".sf-open-popup")) $(".sf-note").textContent = "Mở biểu tượng SafeFit trên thanh công cụ để bổ sung số đo.";
  });
  modal.querySelector(".sf-size-range").addEventListener("input", (event) => {
    const sizes = SIZE_ORDER.filter((size) => product?.sizes[size]);
    selectedSize = sizes[Number(event.target.value)] || selectedSize;
    render();
  });
  const rotation = modal.querySelector(".sf-rotation");
  function setRotation(value) {
    const degrees = Math.max(0, Math.min(360, Number(value)));
    rotation.value = String(Math.round(degrees));
    modal.querySelector(".sf-rotation-value").textContent = `${Math.round(degrees)}°`;
    modal.querySelector(".sf-css-mannequin").style.setProperty("--sf-rotation", `${degrees}deg`);
    modal.dataset.rotation = String(degrees);
    if (threeView) threeView.rig.rotation.y = degrees * Math.PI / 180;
  }
  rotation.addEventListener("input", (event) => setRotation(event.target.value));
  const stage = modal.querySelector(".sf-mannequin-stage");
  let dragX = null;
  stage.addEventListener("pointerdown", (event) => { dragX = event.clientX; stage.setPointerCapture(event.pointerId); });
  stage.addEventListener("pointermove", (event) => {
    if (dragX === null) return;
    const delta = event.clientX - dragX;
    dragX = event.clientX;
    setRotation(Number(rotation.value) + delta * 1.4);
  });
  const endDrag = () => { dragX = null; };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) closeTryon(); });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && (changes[PROFILE_KEY] || changes[ACTIVE_KEY] || changes[LEGACY_KEY])) readProfile(); });
  readProfile();
})();
