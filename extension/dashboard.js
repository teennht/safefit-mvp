(() => {
  "use strict";
  const Store = window.SafeFitStore;
  const Engine = window.SafeFitEngine;
  const EXTENDED_KEYS = ["highHip", "shoulder", "bicep", "armLength", "thigh", "legLength"];
  const PREF_LABEL = { slim: "Ôm gọn", regular: "Vừa vặn", relaxed: "Rộng rãi" };
  const STRETCH_LABEL = { none: "Không co giãn", medium: "Co giãn nhẹ", high: "Co giãn nhiều" };
  const STATUS_LABEL = { fit: "Vừa vặn", close: "Hơi ôm", roomy: "Rộng", poor: "Chật" };

  let profiles = [];
  let activeId = null;
  let editingId = null;
  let journal = [];
  let account = null;
  const compareIds = new Set();

  const studio = {
    mode: "3d",
    category: "tee",
    detectedSleeve: null,
    userEditedTable: false,
    tableColumns: null,
    chartType: "garment",
    activeChartTab: "garment",
    savedCharts: { garment: null, body: null },
    refChartImages: [],
    expandedChartImgId: null,
    fabric: "medium",
    colorHex: "#c5bbf5",
    imageDataUrl: null,
    imageName: "",
    cutoutCanvas: null,
    frontImageOn: false,
    rows: [],
    selectedSize: null,
    fitPrefOverride: null,
    genderOverride: null,
    heatmap: false,
    bottom: "pants",
    bag: false,
    rotation: 0,
    zoom: 1,
    arRemoveBg: true,
    arShowSkeleton: false,
    arModule: null,
    mannequinView: null,
    mannequinState: "idle",
    arController: null
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function moduleUrl(file) {
    if (typeof chrome !== "undefined" && chrome.runtime?.getURL) return chrome.runtime.getURL(file);
    return new URL(`./${file}`, location.href).href;
  }

  function activeProfile() {
    return profiles.find((p) => p.id === activeId) || profiles[0] || {
      id: "guest",
      name: "Dáng chuẩn gợi ý",
      gender: "female",
      fitPreference: "regular",
      height: 162,
      weight: 52,
      measurements: { chest: 85, waist: 67, hip: 93 }
    };
  }

  // ---- Điều hướng 5 Tab (Trang chủ Landing Page + 4 khu vực ứng dụng) ----
  function switchTab(name) {
    const valid = ["home", "tryon", "profile", "journal", "about"].includes(name) ? name : "home";
    document.querySelectorAll(".tab").forEach((btn) => {
      const on = btn.dataset.tab === valid;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== valid;
    });
    if (location.hash !== `#${valid}`) history.replaceState(null, "", `#${valid}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (valid === "tryon") {
      Store.hasSeenGuide().then((seen) => { if (!seen) openGuideModal(); });
      setTimeout(() => {
        if (studio.mode === "3d") {
          if (studio.mannequinState === "ready") { studio.mannequinView.resize(); updateStudio(); }
          else initStudio3D();
        }
      }, 20);
    } else {
      studio.arController?.stop();
    }
  }
  document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go-tab]");
    if (go) switchTab(go.dataset.goTab);
  });
  window.addEventListener("hashchange", () => {
    const hash = location.hash.replace(/^#/, "");
    if (hash === "google") { openGoogleModal("login"); return; }
    if (hash === "guide") { openGuideModal(); return; }
    switchTab(hash);
  });

  // =====================================================================
  // HƯỚNG DẪN TRƯỚC KHI SỬ DỤNG & TÀI KHOẢN GOOGLE
  // =====================================================================
  const guideModal = document.getElementById("guide-modal");
  const googleModal = document.getElementById("google-modal");
  const measureModal = document.getElementById("measure-guide-modal");

  const stepLogin = document.getElementById("google-step-login");
  const stepSetup = document.getElementById("google-step-setup");

  function openGuideModal() {
    guideModal.hidden = false;
  }
  async function closeGuideModal() {
    guideModal.hidden = true;
    await Store.markGuideSeen(true);
  }
  function openMeasureModal() {
    if (measureModal) measureModal.hidden = false;
  }
  function closeMeasureModal() {
    if (measureModal) measureModal.hidden = true;
  }
  function openGoogleModal(step) {
    const mode = step === "setup" ? "setup" : "login";
    document.getElementById("google-form-msg").textContent = "";
    document.getElementById("google-setup-msg").textContent = "";
    stepLogin.hidden = mode !== "login";
    stepSetup.hidden = mode !== "setup";
    googleModal.hidden = false;
    if (mode === "setup") {
      document.getElementById("google-setup-email").textContent = `Đã đăng nhập: ${account?.email || ""}`;
      stepSetup.querySelector('input[name="name"]').focus();
    } else {
      stepLogin.querySelector('input[name="email"]').focus();
    }
  }
  function closeGoogleModal() {
    googleModal.hidden = true;
  }

  document.getElementById("open-guide-btn").addEventListener("click", openGuideModal);
  document.getElementById("guide-start-btn").addEventListener("click", closeGuideModal);
  guideModal.addEventListener("click", (e) => { if (e.target.closest("[data-close-guide]")) closeGuideModal(); });
  document.getElementById("guide-google-btn").addEventListener("click", async () => {
    await closeGuideModal();
    openGoogleModal();
  });

  document.getElementById("header-google-btn").addEventListener("click", () => openGoogleModal("login"));
  document.getElementById("lp-google-btn")?.addEventListener("click", () => openGoogleModal("login"));
  document.getElementById("profile-google-btn").addEventListener("click", () => openGoogleModal("login"));
  googleModal.addEventListener("click", (e) => { if (e.target.closest("[data-close-google]")) closeGoogleModal(); });
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-open-measure-guide]")) { openMeasureModal(); return; }
    if (e.target.closest("[data-close-measure]")) { closeMeasureModal(); return; }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (measureModal && !measureModal.hidden) closeMeasureModal();
      else if (!googleModal.hidden) closeGoogleModal();
      else if (!guideModal.hidden) closeGuideModal();
    }
  });

  function renderAccountUI() {
    const btn = document.getElementById("header-google-btn");
    const startBtn = document.getElementById("header-start-btn");
    const chip = document.getElementById("header-account-chip");
    const callout = document.getElementById("profile-google-callout");
    if (account) {
      btn.hidden = true;
      if (startBtn) startBtn.hidden = true;
      chip.hidden = false;
      const displayName = account.name || account.email.split("@")[0];
      const initials = displayName.trim().charAt(0).toUpperCase();
      document.getElementById("acc-avatar").textContent = initials;
      document.getElementById("acc-name").textContent = displayName;
      document.getElementById("acc-email").textContent = account.email;
      callout.innerHTML = account.profileCompleted
        ? `<span>✓ Đang lưu hồ sơ và nhật ký với tài khoản <b>${esc(account.email)}</b></span>`
        : `<span>Đã đăng nhập <b>${esc(account.email)}</b> · Chưa hoàn tất tên tài khoản.</span><button type="button" class="mini-btn" id="complete-acc-btn">Hoàn tất ngay</button>`;
      callout.querySelector("#complete-acc-btn")?.addEventListener("click", () => openGoogleModal("setup"));
    } else {
      btn.hidden = false;
      if (startBtn) startBtn.hidden = false;
      chip.hidden = true;
      callout.innerHTML = `<span>Đăng nhập tài khoản Google để lưu hồ sơ và nhật ký an toàn.</span><button type="button" class="mini-btn" id="profile-google-btn">Đăng nhập Google</button>`;
      callout.querySelector("#profile-google-btn")?.addEventListener("click", () => openGoogleModal("login"));
    }
  }

  document.getElementById("google-signin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = document.getElementById("google-form-msg");
    msg.classList.remove("error");
    const fd = new FormData(e.target);
    try {
      const res = await Store.signInGoogleAccount({ email: fd.get("email"), password: fd.get("password") });
      account = res.account;
      e.target.reset();
      await refreshAll();
      if (res.needsSetup) {
        openGoogleModal("setup");
      } else {
        closeGoogleModal();
      }
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
  });

  document.getElementById("google-setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = document.getElementById("google-setup-msg");
    msg.classList.remove("error");
    const fd = new FormData(e.target);
    try {
      const name = String(fd.get("name") || "").trim();
      account = await Store.completeAccountSetup({ name });
      const num = (k) => (fd.get(k) ? Number(fd.get(k)) : null);
      const height = num("height"), weight = num("weight");
      const chest = num("chest"), waist = num("waist"), hip = num("hip");
      if (height || weight || chest || waist || hip) {
        const prof = Store.normalizeProfile({
          name,
          gender: fd.get("gender") === "male" ? "male" : "female",
          fitPreference: fd.get("fitPreference") || "regular",
          height,
          weight,
          measurements: { chest, waist, hip }
        });
        profiles.unshift(prof);
        activeId = prof.id;
        await Store.saveProfiles(profiles, activeId);
      }
      e.target.reset();
      closeGoogleModal();
      await refreshAll();
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
  });

  document.getElementById("google-setup-skip").addEventListener("click", closeGoogleModal);

  document.getElementById("header-signout-btn").addEventListener("click", async () => {
    await Store.signOutAccount();
    account = null;
    renderAccountUI();
  });

  // =====================================================================
  // TAB 1: TỰ NHẬP SẢN PHẨM & ƯỚM THỬ (AVATAR 3D + PHÂN TÍCH + CAMERA)
  // =====================================================================
  const DEFAULT_TITLES = {
    shirt: "Áo Sơ Mi Dáng Rộng",
    polo: "Áo Polo Cổ Bẻ",
    tee: "Áo Thun Cơ Bản",
    jacket: "Áo Khoác Dáng Ngắn",
    dress: "Đầm Liền Dáng Suông",
    pants: "Quần Ống Suông",
    skirt: "Chân Váy Dáng Dài"
  };

  function activeTableColumns() {
    if (Array.isArray(studio.tableColumns) && studio.tableColumns.length) return studio.tableColumns;
    return Engine.typeOf(studio.category).columns || ["shoulder", "chest", "waist", "length"];
  }

  function syncTextFromTable(force = false) {
    const pasteEl = document.getElementById("paste-size-text");
    if (!pasteEl) return;
    if (!force && document.activeElement === pasteEl) return;
    pasteEl.value = Engine.serializeRowsToText(studio.rows, studio.category, activeTableColumns());
  }

  function loadSampleRows(category) {
    const type = Engine.typeOf(category);
    studio.rows = (type.sample || []).map((r) => ({ ...r }));
    studio.tableColumns = null;
    studio.chartType = "garment";
    studio.activeChartTab = "garment";
    studio.savedCharts = { garment: null, body: null };
    studio.userEditedTable = false;
    syncChartTabBar();
    renderSizeInputTable();
  }

  function renderSizeInputTable(syncText = true) {
    const cols = activeTableColumns();
    document.getElementById("custom-size-thead").innerHTML = `<tr>
      <th>Size</th>
      ${cols.map((k) => `<th>${esc(Engine.labelFor(k, studio.category))}</th>`).join("")}
      <th></th>
    </tr>`;
    document.getElementById("custom-size-tbody").innerHTML = studio.rows.map((row, idx) => `
      <tr data-row-idx="${idx}">
        <td><input type="text" class="size-code" data-col="size" value="${esc(row.size || "")}" maxlength="8" placeholder="M"></td>
        ${cols.map((k) => {
          const rng = row._ranges?.[k];
          const tip = rng ? ` title="Khoảng khuyến nghị: ${rng[0]} đến ${rng[1]} cm"` : "";
          return `<td><input type="number" step="0.5" min="10" max="220" data-col="${esc(k)}" value="${row[k] ?? ""}" placeholder="..."${tip}></td>`;
        }).join("")}
        <td><button type="button" class="row-del-btn" data-del-row="${idx}" title="Xóa dòng size">×</button></td>
      </tr>`).join("");
    if (syncText) syncTextFromTable(false);
  }

  function readRowsFromTable() {
    const prevRows = studio.rows || [];
    const rows = [];
    document.querySelectorAll("#custom-size-tbody tr").forEach((tr, idx) => {
      const obj = {};
      const prevRow = prevRows[idx];
      if (prevRow?._ranges) obj._ranges = { ...prevRow._ranges };
      tr.querySelectorAll("input[data-col]").forEach((inp) => {
        const col = inp.dataset.col;
        const val = inp.value.trim();
        if (col === "size") obj.size = val.toUpperCase();
        else if (val !== "") {
          const numVal = Number(val);
          obj[col] = numVal;
          if (obj._ranges?.[col] && prevRow?.[col] !== numVal) delete obj._ranges[col];
        }
      });
      if (obj._ranges && !Object.keys(obj._ranges).length) delete obj._ranges;
      if (obj.size) rows.push(obj);
    });
    studio.rows = rows;
    if (studio.savedCharts[studio.activeChartTab]) {
      studio.savedCharts[studio.activeChartTab] = {
        rows: rows.map((r) => ({ ...r, ...(r._ranges ? { _ranges: { ...r._ranges } } : {}) })),
        columns: activeTableColumns()
      };
    }
    syncTextFromTable(false);
    return rows;
  }

  function buildCustomProduct() {
    const isFlat = document.getElementById("custom-flat-mode").checked && studio.chartType !== "body";
    const sizes = Engine.normalizeRowsToSizes(studio.rows, isFlat);
    const ranges = {};
    for (const row of studio.rows || []) {
      if (row.size && row._ranges) ranges[row.size] = row._ranges;
    }
    return {
      id: "custom-studio-item",
      name: document.getElementById("custom-name").value.trim() || "Sản phẩm tự nhập",
      shopName: document.getElementById("custom-shop").value.trim() || "Tự nhập trên SafeFit",
      category: studio.category,
      fabric: studio.fabric,
      colorHex: studio.colorHex,
      image: studio.imageDataUrl,
      chartType: studio.chartType || (Object.keys(ranges).length ? "body" : "garment"),
      ranges,
      sizes
    };
  }

  function compressImageFile(file, maxSide = 680) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Không đọc được tệp ảnh này."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Tệp không phải định dạng ảnh hợp lệ."));
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", 0.86));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function loadArModule() {
    if (!studio.arModule) studio.arModule = await import(moduleUrl("arTryon.js"));
    return studio.arModule;
  }

  function loadImageEl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Không mở được ảnh sản phẩm."));
      img.src = src;
    });
  }

  function syncFrontImageButton() {
    const btn = document.getElementById("studio-front-img-btn");
    if (!btn) return;
    const hasImg = !!studio.cutoutCanvas;
    btn.hidden = !hasImg;
    btn.classList.toggle("active", hasImg && studio.frontImageOn);
    btn.setAttribute("aria-pressed", String(hasImg && studio.frontImageOn));
  }

  function applyImageAnalysis(processed, noteEl) {
    studio.cutoutCanvas = processed?.canvas || null;
    if (processed?.dominantHex) {
      studio.colorHex = processed.dominantHex;
      document.getElementById("custom-color-input").value = studio.colorHex;
      document.querySelectorAll("#custom-swatches .swatch").forEach((b) => {
        b.classList.toggle("active", (b.dataset.hex || "").toLowerCase() === studio.colorHex.toLowerCase());
      });
    }
    if (processed?.detectedCategory && Engine.GARMENT_TYPES[processed.detectedCategory]) {
      const prevCat = studio.category;
      studio.category = processed.detectedCategory;
      studio.detectedSleeve = processed.detectedSleeve || null;
      document.getElementById("custom-category").value = studio.category;
      const nameEl = document.getElementById("custom-name");
      const curName = nameEl.value.trim();
      if (!curName || curName === "Sản phẩm tự nhập" || Object.values(DEFAULT_TITLES).includes(curName)) {
        const sleeveLabel = studio.category === "tee" && studio.detectedSleeve === "long" ? "Áo Thun Tay Dài" : DEFAULT_TITLES[studio.category];
        nameEl.value = sleeveLabel || "Sản phẩm tự nhập";
      }
      if (prevCat !== studio.category && !studio.userEditedTable) {
        loadSampleRows(studio.category);
        studio.selectedSize = null;
      }
    } else if (processed?.detectedSleeve) {
      studio.detectedSleeve = processed.detectedSleeve;
    }
    if (studio.mannequinView && studio.cutoutCanvas) {
      studio.mannequinView.setFrontImage(studio.cutoutCanvas);
    }
    if (noteEl) {
      const catText = processed?.detectedCategory
        ? `${Engine.typeOf(processed.detectedCategory).label}${processed.detectedSleeve === "long" && processed.detectedCategory === "tee" ? " tay dài" : ""}`
        : null;
      const colorText = processed?.colorName ? `màu ${processed.colorName.toLowerCase()}` : null;
      const summary = [catText, colorText].filter(Boolean).join(" · ");
      noteEl.textContent = summary ? `Đã tự nhận diện: ${summary}` : "Đã tách nền cho Camera và tự lấy màu cho 3D";
    }
  }

  async function handleProductImage(file) {
    if (!file) return;
    const msg = document.getElementById("custom-form-msg");
    msg.classList.remove("error");
    try {
      const dataUrl = await compressImageFile(file);
      studio.imageDataUrl = dataUrl;
      studio.imageName = file.name || "Ảnh sản phẩm";
      document.getElementById("custom-img-preview").src = dataUrl;
      document.getElementById("custom-img-name").textContent = studio.imageName;
      document.getElementById("upload-empty-state").hidden = true;
      document.getElementById("upload-preview-state").hidden = false;
      const noteEl = document.getElementById("custom-img-note");
      if (noteEl) noteEl.textContent = "Đang phân tích loại trang phục và màu sắc…";

      try {
        const [arMod, imgEl] = await Promise.all([loadArModule(), loadImageEl(dataUrl)]);
        const processed = arMod.processProductCutout(imgEl, 42);
        applyImageAnalysis(processed, noteEl);
      } catch {
        studio.cutoutCanvas = null;
        if (noteEl) noteEl.textContent = "Đã sẵn sàng thử trên Camera";
      }
      syncFrontImageButton();
      updateStudio();
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
  }

  function clearProductImage() {
    studio.imageDataUrl = null;
    studio.imageName = "";
    studio.cutoutCanvas = null;
    studio.detectedSleeve = null;
    studio.frontImageOn = false;
    studio.mannequinView?.setFrontImage(null);
    document.getElementById("custom-product-image").value = "";
    document.getElementById("upload-empty-state").hidden = false;
    document.getElementById("upload-preview-state").hidden = true;
    syncFrontImageButton();
    updateStudio();
  }

  async function initStudio3D() {
    if (studio.mannequinState === "ready" || studio.mannequinState === "loading") return;
    studio.mannequinState = "loading";
    const notice = document.getElementById("studio-3d-fallback");
    notice.textContent = "Đang dựng người mẫu 3D…";
    notice.hidden = false;
    try {
      const api = await import(moduleUrl("mannequin3d.js"));
      if (!api.detectWebGL()) throw new Error("No WebGL");
      const canvas = document.getElementById("studio-three-canvas");
      studio.mannequinView = api.createMannequinView(canvas, {
        onContextLost: () => showStudio3DFallback("Mất kết nối đồ họa 3D, bạn hãy tải lại trang nhé."),
        onError: () => showStudio3DFallback("Không hiển thị được đồ họa 3D trên trình duyệt này. Phần phân tích số đo và Camera vẫn hoạt động bình thường.")
      });
      studio.mannequinState = "ready";
      notice.hidden = true;
      studio.mannequinView.setRotation(studio.rotation);
      studio.mannequinView.setZoom?.(studio.zoom);
      if (studio.cutoutCanvas) studio.mannequinView.setFrontImage?.(studio.cutoutCanvas);
      updateStudio();
    } catch {
      showStudio3DFallback("Trình duyệt chưa bật được đồ họa 3D. Bạn vẫn có thể xem phân tích số đo và dùng Thử qua Camera.");
    }
  }

  function showStudio3DFallback(text) {
    studio.mannequinState = "fallback";
    try { studio.mannequinView?.dispose(); } catch { /* bỏ qua */ }
    studio.mannequinView = null;
    const notice = document.getElementById("studio-3d-fallback");
    notice.textContent = text;
    notice.hidden = false;
  }

  async function ensureStudioAr() {
    if (studio.arController) return studio.arController;
    const mod = await loadArModule();
    studio.arController = mod.createArTryon({
      video: document.getElementById("studio-ar-video"),
      canvas: document.getElementById("studio-ar-canvas"),
      onStatus: (text, active) => {
        document.getElementById("studio-ar-status").textContent = text;
        document.getElementById("studio-ar-stop").hidden = !active;
        document.getElementById("studio-ar-start").hidden = active;
      },
      onDropImage: async (src, name) => {
        if (!src) return;
        studio.imageDataUrl = src;
        studio.imageName = name || "Ảnh kéo thả";
        document.getElementById("custom-img-preview").src = src;
        document.getElementById("custom-img-name").textContent = studio.imageName;
        document.getElementById("upload-empty-state").hidden = true;
        document.getElementById("upload-preview-state").hidden = false;
        try {
          const imgEl = await loadImageEl(src);
          const processed = mod.processProductCutout(imgEl, 44);
          applyImageAnalysis(processed, document.getElementById("custom-img-note"));
        } catch { /* giữ nguyên ảnh đã tải */ }
        syncFrontImageButton();
        updateStudio();
      }
    });
    studio.arController.setRemoveBg(studio.arRemoveBg);
    studio.arController.setShowSkeleton(studio.arShowSkeleton);
    return studio.arController;
  }

  function setStudioMode(mode) {
    studio.mode = mode === "ar" ? "ar" : "3d";
    document.querySelectorAll("[data-studio-mode]").forEach((btn) => {
      const on = btn.dataset.studioMode === studio.mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });
    document.getElementById("studio-3d-layer").hidden = studio.mode !== "3d";
    document.getElementById("studio-ar-layer").hidden = studio.mode !== "ar";
    document.getElementById("studio-3d-controls").hidden = studio.mode !== "3d";
    document.getElementById("studio-3d-toolbar").hidden = studio.mode !== "3d";
    if (studio.mode === "ar") {
      ensureStudioAr().then((ctrl) => {
        syncStudioAr();
        if (!ctrl.isRunning()) ctrl.startSimulation();
      });
    } else {
      studio.arController?.stop();
      if (studio.mannequinState === "ready") { studio.mannequinView.resize(); updateStudio(); }
      else initStudio3D();
    }
  }

  function syncStudioAr(productArg, evalArg) {
    if (!studio.arController) return;
    const prod = productArg || buildCustomProduct();
    const prof = activeProfile();
    const sizeName = studio.selectedSize || Engine.sizesOf(prod.sizes)[0];
    if (!sizeName) return;
    const evalRes = evalArg || Engine.evaluateSize(prod, sizeName, prof, studio.fitPrefOverride || prof.fitPreference);
    const { fitScaleX, fitScaleY } = Engine.computeArFitScale(prod, sizeName, prof);
    studio.arController.setProduct({
      name: prod.name,
      category: prod.category,
      fabric: prod.fabric,
      size: sizeName,
      score: evalRes.score,
      image: prod.image,
      colorHex: prod.colorHex,
      fitScaleX,
      fitScaleY,
      parts: evalRes.parts.filter((p) => p.value).map((p) => ({
        key: p.key,
        label: p.label,
        status: p.value.status,
        delta: p.value.delta,
        text: p.value.text
      })),
      scale: Number(document.getElementById("studio-ar-scale").value) / 100,
      opacity: Number(document.getElementById("studio-ar-opacity").value) / 100
    });
  }

  function renderProfileStrip() {
    const sel = document.getElementById("tryon-profile-select");
    const prof = activeProfile();
    if (!profiles.length) {
      sel.innerHTML = `<option value="guest">Dáng chuẩn gợi ý</option>`;
    } else {
      sel.innerHTML = profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === activeId ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    }
    const pref = studio.fitPrefOverride || prof.fitPreference || "regular";
    document.getElementById("tryon-pref-select").value = pref;
    document.getElementById("tryon-profile-summary").textContent = summaryLine(prof);
  }

  function updateStudio() {
    const msg = document.getElementById("custom-form-msg");
    msg.classList.remove("error");
    const prod = buildCustomProduct();
    const allSizes = Engine.sizesOf(prod.sizes);
    if (!allSizes.length) {
      msg.classList.add("error");
      msg.textContent = "Hãy nhập ít nhất 1 dòng size kèm số đo (cm) nhé.";
      return;
    }
    msg.textContent = "";

    const prof = activeProfile();
    const fitPref = studio.fitPrefOverride || prof.fitPreference || "regular";
    const ranked = Engine.rankSizes(prod, prof, fitPref);
    const best = ranked[0];
    if (!studio.selectedSize || !prod.sizes[studio.selectedSize]) {
      studio.selectedSize = best?.size || allSizes[0];
    }
    const current = Engine.evaluateSize(prod, studio.selectedSize, prof, fitPref);

    document.getElementById("out-product-title").textContent = prod.name;
    document.getElementById("out-product-subtitle").textContent = studio.mode === "ar"
      ? `${Engine.typeOf(prod.category).label} · Kéo trực tiếp lên khung để căn áo`
      : `${Engine.typeOf(prod.category).label} · Kéo để xoay 360° · Cuộn để thu phóng`;
    document.getElementById("studio-stage-badge").textContent = `Size ${studio.selectedSize}`;

    const refThumb = document.getElementById("studio-ref-thumb");
    if (prod.image) {
      document.getElementById("studio-ref-thumb-img").src = prod.image;
      refThumb.hidden = false;
    } else {
      refThumb.hidden = true;
    }

    const effGender = studio.genderOverride || (prof.gender === "male" ? "male" : "female");
    document.querySelectorAll("[data-studio-gender]").forEach((b) => b.classList.toggle("active", b.dataset.studioGender === effGender));
    const kind = Engine.typeOf(prod.category).kind;
    const lockedBottom = kind === "bottom" || kind === "dress";
    document.querySelectorAll("[data-studio-outfit]").forEach((b) => {
      const k = b.dataset.studioOutfit;
      const isBag = k === "bag";
      b.disabled = lockedBottom && !isBag;
      b.classList.toggle("active", isBag ? studio.bag : (!lockedBottom && studio.bottom === k));
    });

    document.getElementById("out-selected-size").textContent = `Size ${studio.selectedSize}`;
    document.getElementById("out-score-badge").textContent = current.score != null ? `Độ vừa ${current.score}%` : "Chưa đủ số đo";
    document.getElementById("out-best-note").textContent = Engine.buildFitSummary(prod, current, ranked, fitPref);

    document.getElementById("out-size-pills").innerHTML = allSizes.map((s) => {
      const isAct = s === studio.selectedSize;
      const isBest = best?.size === s;
      return `<button type="button" class="size-pill${isAct ? " active" : ""}${isBest ? " best" : ""}" data-pick-size="${esc(s)}">${esc(s)}</button>`;
    }).join("");

    const fab = Engine.FABRIC_META[prod.fabric] || Engine.FABRIC_META.medium;
    document.getElementById("out-fabric-tip").textContent = `${fab.label}. ${fab.note}`;

    document.getElementById("out-fit-rows").innerHTML = current.parts.map((p) => {
      if (!p.value) return `<div class="fit-row"><div class="fit-row-label">${esc(p.label)}</div><div class="fit-bar"></div><div class="fit-row-val">Chưa có số đo</div></div>`;
      const deltaAbs = Math.abs(p.value.delta).toFixed(1);
      const diffText = p.bodyChart && Array.isArray(p.range)
        ? `khuyến nghị ${p.range[0]} đến ${p.range[1]} cm`
        : p.value.delta > 0 ? `rộng hơn ${deltaAbs} cm` : p.value.delta < 0 ? `nhỏ hơn ${deltaAbs} cm` : "bằng số đo";
      const estTag = p.estimated ? `<small>ước tính</small>` : `<small>bạn: ${p.bodyValue} cm</small>`;
      return `<div class="fit-row">
        <div class="fit-row-label">${esc(p.label)}${estTag}</div>
        <div class="fit-bar"><i class="${esc(p.value.status)}" style="width:${Math.max(14, p.value.score)}%"></i></div>
        <div class="fit-row-val ${esc(p.value.status)}">${diffText} · ${esc(p.value.text)}</div>
      </div>`;
    }).join("");

    if (studio.mannequinState === "ready" && studio.mannequinView) {
      studio.mannequinView.update(Engine.build3DParams(prod, studio.selectedSize, prof, {
        gender: effGender,
        fitPref,
        sleeve: studio.detectedSleeve,
        heatmap: studio.heatmap,
        frontImageActive: studio.frontImageOn && !!studio.cutoutCanvas,
        bottom: studio.bottom,
        bag: studio.bag
      }));
    }
    syncStudioAr(prod, current);
  }

  let rotAnimFrame = 0;
  function setStudioRotation(deg) {
    const norm = ((Number(deg) || 0) % 360 + 360) % 360;
    studio.rotation = norm;
    document.getElementById("studio-rot-range").value = String(Math.round(norm));
    document.getElementById("studio-rot-val").textContent = `${Math.round(norm)}°`;
    document.querySelectorAll("[data-studio-angle]").forEach((b) => {
      const target = Number(b.dataset.studioAngle);
      const diff = Math.min(Math.abs(norm - target), 360 - Math.abs(norm - target));
      b.classList.toggle("active", diff < 12);
    });
    studio.mannequinView?.setRotation(norm);
  }

  function animateStudioRotation(targetDeg) {
    cancelAnimationFrame(rotAnimFrame);
    const start = studio.rotation;
    let delta = ((targetDeg - start + 540) % 360) - 180;
    const t0 = performance.now();
    const duration = 260;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      setStudioRotation(start + delta * ease);
      if (p < 1) rotAnimFrame = requestAnimationFrame(step);
    };
    rotAnimFrame = requestAnimationFrame(step);
  }

  function setStudioZoom(level) {
    studio.zoom = Math.max(0.75, Math.min(1.75, Math.round(level * 100) / 100));
    studio.mannequinView?.setZoom?.(studio.zoom);
  }

  // Sự kiện thanh hồ sơ & form nhập nhanh
  document.getElementById("tryon-profile-select").addEventListener("change", async (e) => {
    if (e.target.value === "guest") return;
    activeId = e.target.value;
    studio.genderOverride = null;
    studio.fitPrefOverride = null;
    await Store.setActiveProfile(activeId);
    renderProfileStrip();
    renderProfiles();
    updateStudio();
  });
  document.getElementById("tryon-pref-select").addEventListener("change", (e) => {
    studio.fitPrefOverride = e.target.value;
    studio.selectedSize = null;
    updateStudio();
  });
  document.getElementById("toggle-quick-profile-btn").addEventListener("click", () => {
    const qf = document.getElementById("quick-profile-form");
    qf.hidden = !qf.hidden;
  });
  document.getElementById("quick-profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const num = (k) => (fd.get(k) ? Number(fd.get(k)) : null);
    const next = Store.normalizeProfile({
      name: account?.name || "Của tôi",
      gender: fd.get("gender") === "male" ? "male" : "female",
      height: num("height"),
      weight: num("weight"),
      measurements: { chest: num("chest"), waist: num("waist"), hip: num("hip") }
    });
    if (!next.height && !next.weight && !next.measurements.chest && !next.measurements.waist && !next.measurements.hip) {
      alert("Hãy nhập ít nhất chiều cao, cân nặng hoặc số đo 3 vòng nhé.");
      return;
    }
    profiles.unshift(next);
    activeId = next.id;
    await Store.saveProfiles(profiles, activeId);
    e.target.hidden = true;
    await refreshAll();
  });

  // Sự kiện nhập sản phẩm
  document.getElementById("custom-category").addEventListener("change", (e) => {
    studio.category = e.target.value;
    studio.detectedSleeve = null;
    studio.selectedSize = null;
    const nameEl = document.getElementById("custom-name");
    if (!nameEl.value.trim() || Object.values(DEFAULT_TITLES).includes(nameEl.value.trim()) || nameEl.value.trim() === "Áo Thun Tay Dài") {
      nameEl.value = DEFAULT_TITLES[studio.category] || "Sản phẩm tự nhập";
    }
    loadSampleRows(studio.category);
    updateStudio();
  });
  document.getElementById("custom-fabric").addEventListener("change", (e) => { studio.fabric = e.target.value; studio.selectedSize = null; updateStudio(); });
  document.getElementById("custom-name").addEventListener("input", updateStudio);
  document.getElementById("custom-shop").addEventListener("input", updateStudio);
  document.getElementById("custom-flat-mode").addEventListener("change", () => { studio.selectedSize = null; updateStudio(); });

  document.getElementById("custom-swatches").addEventListener("click", (e) => {
    const sw = e.target.closest("[data-hex]");
    if (!sw) return;
    studio.colorHex = sw.dataset.hex;
    document.getElementById("custom-color-input").value = studio.colorHex;
    document.querySelectorAll("#custom-swatches .swatch").forEach((b) => b.classList.toggle("active", b === sw));
    updateStudio();
  });
  document.getElementById("custom-color-input").addEventListener("input", (e) => {
    studio.colorHex = e.target.value;
    document.querySelectorAll("#custom-swatches .swatch").forEach((b) => b.classList.remove("active"));
    updateStudio();
  });

  const fileInput = document.getElementById("custom-product-image");
  const uploadZone = document.getElementById("custom-upload-zone");
  document.getElementById("pick-product-img-btn").addEventListener("click", () => fileInput.click());
  document.getElementById("change-product-img-btn").addEventListener("click", () => fileInput.click());
  document.getElementById("remove-product-img-btn").addEventListener("click", clearProductImage);
  fileInput.addEventListener("change", (e) => handleProductImage(e.target.files?.[0]));
  uploadZone.addEventListener("dragover", (e) => { e.preventDefault(); uploadZone.classList.add("dragover"); });
  uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("dragover"));
  uploadZone.addEventListener("drop", (e) => { e.preventDefault(); uploadZone.classList.remove("dragover"); handleProductImage(e.dataTransfer?.files?.[0]); });

  document.getElementById("custom-size-tbody").addEventListener("input", () => { studio.userEditedTable = true; readRowsFromTable(); updateStudio(); });
  document.getElementById("custom-size-tbody").addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-row]");
    if (!del) return;
    readRowsFromTable();
    if (studio.rows.length <= 1) return;
    studio.rows.splice(Number(del.dataset.delRow), 1);
    renderSizeInputTable();
    studio.selectedSize = null;
    updateStudio();
  });
  document.getElementById("add-size-row-btn").addEventListener("click", () => {
    readRowsFromTable();
    const nextNames = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
    const used = new Set(studio.rows.map((r) => r.size));
    const nextSize = nextNames.find((s) => !used.has(s)) || `S${studio.rows.length + 1}`;
    const last = studio.rows[studio.rows.length - 1] || {};
    const copy = { size: nextSize };
    for (const k of activeTableColumns()) {
      if (Number(last[k]) > 0) copy[k] = Math.round((Number(last[k]) + (k === "shoulder" || k === "length" ? 2 : 4)) * 10) / 10;
    }
    studio.rows.push(copy);
    studio.userEditedTable = true;
    renderSizeInputTable();
    updateStudio();
  });
  document.getElementById("fill-sample-sizes-btn").addEventListener("click", () => { loadSampleRows(studio.category); studio.selectedSize = null; updateStudio(); });

  function syncChartTabBar() {
    const bar = document.getElementById("chart-tab-bar");
    if (!bar) return;
    const hasBoth = !!(studio.savedCharts.garment && studio.savedCharts.body);
    bar.hidden = !hasBoth;
    bar.querySelectorAll("[data-chart-tab]").forEach((btn) => {
      const on = btn.dataset.chartTab === studio.activeChartTab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });
  }

  function switchChartTab(tab) {
    const next = tab === "body" ? "body" : "garment";
    const target = studio.savedCharts[next];
    if (!target) return;
    studio.activeChartTab = next;
    studio.chartType = next;
    studio.rows = target.rows.map((r) => ({ ...r, ...(r._ranges ? { _ranges: { ...r._ranges } } : {}) }));
    studio.tableColumns = target.columns?.length ? [...target.columns] : null;
    studio.selectedSize = null;
    syncChartTabBar();
    renderSizeInputTable(true);
    syncTextFromTable(true);
    renderChartGallery();
    updateStudio();
  }

  const COL_CANONICAL_ORDER = ["shoulder", "chest", "waist", "highHip", "hip", "thigh", "bicep", "armLength", "length"];
  function mergeChartBucket(bucket, incomingRows, incomingCols) {
    const bySize = new Map();
    const sizeOrder = [];
    const addRows = (rows) => {
      for (const r of rows || []) {
        if (!r?.size) continue;
        let cur = bySize.get(r.size);
        if (!cur) {
          cur = { size: r.size };
          bySize.set(r.size, cur);
          sizeOrder.push(r.size);
        }
        for (const [k, v] of Object.entries(r)) {
          if (k === "size" || k === "_ranges") continue;
          if (Number(v) > 0) cur[k] = v;
        }
        if (r._ranges) cur._ranges = { ...(cur._ranges || {}), ...r._ranges };
      }
    };
    if (bucket?.rows) addRows(bucket.rows);
    addRows(incomingRows);
    const colSet = new Set([...(bucket?.columns || []), ...(incomingCols || [])]);
    const columns = COL_CANONICAL_ORDER.filter((k) => colSet.has(k));
    return { rows: sizeOrder.map((sz) => bySize.get(sz)), columns };
  }

  function renderChartGallery() {
    const previewEl = document.getElementById("ref-chart-preview");
    const galleryEl = document.getElementById("ref-chart-gallery");
    const countEl = document.getElementById("ref-chart-count");
    const addLbl = document.getElementById("add-chart-img-label");
    const list = studio.refChartImages;
    previewEl.hidden = list.length === 0;
    if (addLbl) addLbl.textContent = list.length ? `＋ Thêm ảnh (${list.length})` : "＋ Ảnh size chart";
    if (!list.length) {
      galleryEl.innerHTML = "";
      return;
    }
    countEl.textContent = `Ảnh bảng size đã tải (${list.length} ảnh)`;
    galleryEl.innerHTML = list.map((item, idx) => {
      const badgeClass = item.loading ? "pending" : item.chartType === "body" ? "body" : "";
      const badgeText = item.loading
        ? "Đang đọc…"
        : item.parsed
          ? (item.chartType === "body" ? "Số đo cơ thể" : "Kích cỡ sản phẩm")
          : `Ảnh ${idx + 1}`;
      const isExpanded = studio.expandedChartImgId === item.id;
      const isActiveTab = item.parsed && item.chartType === studio.activeChartTab && !!(studio.savedCharts.garment && studio.savedCharts.body);
      return `<div class="ref-chart-card${isExpanded ? " expanded" : ""}${isActiveTab ? " active" : ""}" data-chart-img-id="${esc(item.id)}" title="Bấm để phóng to hoặc chuyển sang bảng của ảnh này">
        <button type="button" class="ref-chart-del" data-del-chart-img="${esc(item.id)}" aria-label="Xóa ảnh bảng size">×</button>
        <img src="${esc(item.dataUrl)}" alt="${esc(item.name || `Ảnh bảng size ${idx + 1}`)}">
        <div class="ref-chart-card-meta"><span class="ref-chart-badge ${badgeClass}">${esc(badgeText)}</span></div>
      </div>`;
    }).join("");
  }

  function rebuildChartsFromImages(preferredTab = null) {
    let garmentBucket = null;
    let bodyBucket = null;
    for (const item of studio.refChartImages) {
      if (!item.parsed || !item.rows?.length) continue;
      if (item.chartType === "body") bodyBucket = mergeChartBucket(bodyBucket, item.rows, item.columns);
      else garmentBucket = mergeChartBucket(garmentBucket, item.rows, item.columns);
    }
    studio.savedCharts = { garment: garmentBucket, body: bodyBucket };
    const statusEl = document.getElementById("ref-chart-ocr-status");
    const nextTab = preferredTab && studio.savedCharts[preferredTab]
      ? preferredTab
      : studio.savedCharts[studio.activeChartTab]
        ? studio.activeChartTab
        : (studio.savedCharts.garment ? "garment" : studio.savedCharts.body ? "body" : null);

    syncChartTabBar();
    if (nextTab) {
      const chosen = studio.savedCharts[nextTab];
      studio.activeChartTab = nextTab;
      studio.chartType = nextTab;
      studio.rows = chosen.rows.map((r) => ({ ...r, ...(r._ranges ? { _ranges: { ...r._ranges } } : {}) }));
      studio.tableColumns = chosen.columns?.length ? [...chosen.columns] : null;
      studio.userEditedTable = true;
      studio.selectedSize = null;
      renderSizeInputTable(true);
      syncTextFromTable(true);
      updateStudio();
      const totalRead = studio.refChartImages.filter((it) => it.parsed).length;
      if (garmentBucket && bodyBucket) {
        statusEl.textContent = `Đã đọc ${totalRead} ảnh (Kích cỡ sản phẩm và Số đo cơ thể). Bấm chuyển tab phía trên bảng để xem từng bảng.`;
      } else {
        const rangeText = chosen.rows.length > 1 ? ` (${chosen.rows[0].size} đến ${chosen.rows[chosen.rows.length - 1].size})` : "";
        const typeText = nextTab === "body" ? "Số đo cơ thể" : "Kích cỡ sản phẩm";
        statusEl.textContent = `Đã đọc ${chosen.rows.length} dòng size${rangeText} · ${typeText} từ ${totalRead} ảnh và đồng bộ lên bảng.`;
      }
    }
    renderChartGallery();
  }

  function applyTextToTable(rawText, { silent = false, syncTextBack = false } = {}) {
    const parsed = Engine.parsePastedTable(rawText, document.getElementById("custom-flat-mode").checked);
    const msg = document.getElementById("custom-form-msg");
    if (!parsed) {
      if (!silent) {
        msg.classList.add("error");
        msg.textContent = "Chưa tách được bảng size. Dòng đầu hãy ghi tên cột (Size, Vai, Ngực, Eo, Dài) và mỗi size 1 dòng.";
      }
      return null;
    }
    studio.rows = parsed;
    studio.chartType = parsed._chartType || "garment";
    studio.activeChartTab = studio.chartType;
    studio.tableColumns = parsed._columns?.length ? parsed._columns : null;
    studio.savedCharts[studio.activeChartTab] = {
      rows: parsed.map((r) => ({ ...r, ...(r._ranges ? { _ranges: { ...r._ranges } } : {}) })),
      columns: studio.tableColumns || activeTableColumns()
    };
    studio.userEditedTable = true;
    studio.selectedSize = null;
    syncChartTabBar();
    renderSizeInputTable(syncTextBack);
    if (syncTextBack) syncTextFromTable(true);
    msg.classList.remove("error");
    if (!silent) {
      const chartNote = studio.chartType === "body" ? " (bảng số đo cơ thể)" : "";
      msg.textContent = `Đã đồng bộ ${parsed.length} dòng size${chartNote} vào bảng tự nhập và khung chữ!`;
    }
    updateStudio();
    return parsed;
  }

  async function scanChartImageItems(items) {
    if (!items?.length) return;
    const statusEl = document.getElementById("ref-chart-ocr-status");
    const rescanBtn = document.getElementById("rescan-chart-img-btn");
    if (rescanBtn) rescanBtn.disabled = true;
    const forceFlat = document.getElementById("custom-flat-mode").checked;
    let lastTab = null;
    try {
      const aiApi = globalThis.SafeFitAI;
      if (!aiApi?.extractSizeChartFromImage) throw new Error("Bộ đọc ảnh bảng size chưa sẵn sàng.");
      const cfg = await Store.loadAiConfig();
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        item.loading = true;
        renderChartGallery();
        statusEl.textContent = items.length > 1
          ? `Đang đọc ảnh bảng size ${i + 1} / ${items.length}…`
          : "Đang tự động đọc bảng size từ ảnh…";
        try {
          const ocr = await aiApi.extractSizeChartFromImage(item.dataUrl, cfg);
          item.rawText = ocr.text || "";
          const parsed = Engine.parsePastedTable(item.rawText, forceFlat);
          if (parsed && parsed.length) {
            item.parsed = true;
            item.rows = parsed;
            item.chartType = parsed._chartType || "garment";
            item.columns = parsed._columns?.length ? parsed._columns : null;
            lastTab = item.chartType;
          } else {
            item.parsed = false;
            item.rows = null;
            if (item.rawText) document.getElementById("paste-size-text").value = item.rawText;
          }
        } catch (err) {
          item.parsed = false;
          item.error = err?.message || "";
        } finally {
          item.loading = false;
        }
      }
      rebuildChartsFromImages(lastTab);
      if (!studio.refChartImages.some((it) => it.parsed)) {
        statusEl.textContent = "Chưa tự tách được bảng từ ảnh này. Bạn có thể xem trực tiếp ảnh trên để sửa nhanh bảng hoặc dán chữ ở mục Tùy chọn thêm.";
      }
    } catch (err) {
      statusEl.textContent = err?.message || "Bạn có thể nhìn trực tiếp ảnh này để nhập hoặc dán vào khung bên dưới.";
    } finally {
      if (rescanBtn) rescanBtn.disabled = false;
      renderChartGallery();
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Không đọc được tệp ảnh."));
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
  }

  document.getElementById("ref-chart-img-input").addEventListener("change", async (e) => {
    const files = [...(e.target.files || [])].filter((f) => f && f.type.startsWith("image/"));
    e.target.value = "";
    if (!files.length) return;
    const added = [];
    for (const file of files) {
      if (studio.refChartImages.length >= 6) break;
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const item = {
          id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || `Ảnh ${studio.refChartImages.length + 1}`,
          dataUrl,
          loading: true,
          parsed: false,
          chartType: "garment",
          rows: null,
          columns: null,
          rawText: ""
        };
        studio.refChartImages.push(item);
        added.push(item);
      } catch { /* bỏ qua ảnh lỗi */ }
    }
    if (!added.length) return;
    renderChartGallery();
    await scanChartImageItems(added);
  });

  document.getElementById("ref-chart-gallery").addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-del-chart-img]");
    if (delBtn) {
      const id = delBtn.dataset.delChartImg;
      studio.refChartImages = studio.refChartImages.filter((it) => it.id !== id);
      if (studio.expandedChartImgId === id) studio.expandedChartImgId = null;
      if (!studio.refChartImages.length) {
        studio.savedCharts = { garment: null, body: null };
        document.getElementById("ref-chart-ocr-status").textContent = "";
        syncChartTabBar();
        renderChartGallery();
      } else {
        rebuildChartsFromImages();
      }
      return;
    }
    const card = e.target.closest("[data-chart-img-id]");
    if (!card) return;
    const id = card.dataset.chartImgId;
    const item = studio.refChartImages.find((it) => it.id === id);
    studio.expandedChartImgId = studio.expandedChartImgId === id ? null : id;
    if (item?.parsed && item.chartType !== studio.activeChartTab && studio.savedCharts[item.chartType]) {
      switchChartTab(item.chartType);
    } else {
      renderChartGallery();
    }
  });

  document.getElementById("chart-tab-bar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-chart-tab]");
    if (btn) switchChartTab(btn.dataset.chartTab);
  });

  document.getElementById("rescan-chart-img-btn").addEventListener("click", () => scanChartImageItems(studio.refChartImages));
  document.getElementById("clear-chart-img-btn").addEventListener("click", () => {
    studio.refChartImages = [];
    studio.savedCharts = { garment: null, body: null };
    studio.expandedChartImgId = null;
    studio.activeChartTab = "garment";
    document.getElementById("ref-chart-ocr-status").textContent = "";
    syncChartTabBar();
    renderChartGallery();
  });

  let pasteSyncTimer = 0;
  const pasteSizeEl = document.getElementById("paste-size-text");
  pasteSizeEl.addEventListener("input", () => {
    clearTimeout(pasteSyncTimer);
    pasteSyncTimer = setTimeout(() => {
      applyTextToTable(pasteSizeEl.value, { silent: true, syncTextBack: false });
    }, 320);
  });
  pasteSizeEl.addEventListener("paste", () => {
    clearTimeout(pasteSyncTimer);
    pasteSyncTimer = setTimeout(() => {
      applyTextToTable(pasteSizeEl.value, { silent: false, syncTextBack: false });
    }, 60);
  });
  document.getElementById("apply-paste-btn").addEventListener("click", () => {
    applyTextToTable(pasteSizeEl.value, { silent: false, syncTextBack: true });
  });
  document.getElementById("run-tryon-btn").addEventListener("click", () => {
    readRowsFromTable();
    studio.selectedSize = null;
    updateStudio();
    document.querySelector(".output-col").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // Sự kiện Stage 3D & Camera
  document.querySelectorAll("[data-studio-mode]").forEach((b) => b.addEventListener("click", () => { setStudioMode(b.dataset.studioMode); updateStudio(); }));
  document.getElementById("studio-front-img-btn").addEventListener("click", () => {
    if (!studio.cutoutCanvas) return;
    studio.frontImageOn = !studio.frontImageOn;
    syncFrontImageButton();
    studio.mannequinView?.setFrontImage?.(studio.cutoutCanvas);
    updateStudio();
  });
  document.getElementById("studio-heatmap-btn").addEventListener("click", () => {
    studio.heatmap = !studio.heatmap;
    const btn = document.getElementById("studio-heatmap-btn");
    btn.classList.toggle("active", studio.heatmap);
    btn.setAttribute("aria-pressed", String(studio.heatmap));
    document.getElementById("studio-heat-legend").hidden = !studio.heatmap;
    updateStudio();
  });
  document.querySelectorAll("[data-studio-gender]").forEach((b) => b.addEventListener("click", () => { studio.genderOverride = b.dataset.studioGender; updateStudio(); }));
  document.querySelectorAll("[data-studio-angle]").forEach((b) => b.addEventListener("click", () => animateStudioRotation(Number(b.dataset.studioAngle))));
  document.getElementById("studio-zoom-in").addEventListener("click", () => setStudioZoom(studio.zoom + 0.16));
  document.getElementById("studio-zoom-out").addEventListener("click", () => setStudioZoom(studio.zoom - 0.16));
  document.querySelectorAll("[data-studio-outfit]").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.disabled) return;
      if (b.dataset.studioOutfit === "bag") studio.bag = !studio.bag;
      else studio.bottom = b.dataset.studioOutfit;
      updateStudio();
    });
  });
  document.getElementById("studio-rot-range").addEventListener("input", (e) => { cancelAnimationFrame(rotAnimFrame); setStudioRotation(e.target.value); });

  const stageEl = document.getElementById("studio-stage");
  let dragX = null;
  stageEl.addEventListener("pointerdown", (e) => {
    if (studio.mode !== "3d" || e.target.closest("button, input, select")) return;
    cancelAnimationFrame(rotAnimFrame);
    dragX = e.clientX;
    stageEl.setPointerCapture(e.pointerId);
    stageEl.classList.add("dragging");
  });
  stageEl.addEventListener("pointermove", (e) => {
    if (dragX === null) return;
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    setStudioRotation(studio.rotation + dx * 1.3);
  });
  const endStageDrag = () => { dragX = null; stageEl.classList.remove("dragging"); };
  stageEl.addEventListener("pointerup", endStageDrag);
  stageEl.addEventListener("pointercancel", endStageDrag);
  stageEl.addEventListener("wheel", (e) => {
    if (studio.mode !== "3d") return;
    e.preventDefault();
    setStudioZoom(studio.zoom + (e.deltaY < 0 ? 0.1 : -0.1));
  }, { passive: false });

  document.getElementById("studio-ar-start").addEventListener("click", async () => { const ctrl = await ensureStudioAr(); syncStudioAr(); await ctrl.startCamera(); });
  document.getElementById("studio-ar-sim").addEventListener("click", async () => { const ctrl = await ensureStudioAr(); syncStudioAr(); ctrl.startSimulation(); });
  document.getElementById("studio-ar-stop").addEventListener("click", () => studio.arController?.stop());
  document.getElementById("studio-ar-cutout").addEventListener("click", (e) => {
    studio.arRemoveBg = !studio.arRemoveBg;
    e.currentTarget.classList.toggle("active", studio.arRemoveBg);
    e.currentTarget.setAttribute("aria-pressed", String(studio.arRemoveBg));
    studio.arController?.setRemoveBg(studio.arRemoveBg);
  });
  document.getElementById("studio-ar-skeleton").addEventListener("click", (e) => {
    studio.arShowSkeleton = !studio.arShowSkeleton;
    e.currentTarget.classList.toggle("active", studio.arShowSkeleton);
    e.currentTarget.setAttribute("aria-pressed", String(studio.arShowSkeleton));
    studio.arController?.setShowSkeleton(studio.arShowSkeleton);
  });
  document.getElementById("studio-ar-reset").addEventListener("click", () => studio.arController?.resetOffset());
  document.getElementById("studio-ar-scale").addEventListener("input", () => syncStudioAr());
  document.getElementById("studio-ar-opacity").addEventListener("input", () => syncStudioAr());

  // ---- Hộp thoại Thử đồ AI chân thực (Hướng 2) ----
  const aiModal = document.getElementById("ai-tryon-modal");
  const aiState = { personDataUrl: null, resultDataUrl: null, view: "result", busy: false };

  function renderAiPreview() {
    const emptyEl = document.getElementById("ai-preview-empty");
    const imgEl = document.getElementById("ai-preview-img");
    const cmpBar = document.getElementById("ai-compare-bar");
    const dlBtn = document.getElementById("ai-download-btn");
    const shown = aiState.resultDataUrl && aiState.view === "result" ? aiState.resultDataUrl : aiState.personDataUrl;
    emptyEl.hidden = !!shown;
    imgEl.hidden = !shown;
    if (shown) imgEl.src = shown;
    cmpBar.hidden = !aiState.resultDataUrl;
    dlBtn.hidden = !aiState.resultDataUrl;
    if (aiState.resultDataUrl) dlBtn.href = aiState.resultDataUrl;
    document.querySelectorAll("[data-ai-view]").forEach((b) => b.classList.toggle("active", b.dataset.aiView === aiState.view));
  }

  async function waitForVideoFrame(videoEl, timeoutMs = 1800) {
    const start = performance.now();
    while (performance.now() - start < timeoutMs) {
      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) return true;
      await new Promise((r) => setTimeout(r, 120));
    }
    return !!(videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0);
  }

  async function captureSnapshotForAi(autoStartCamera = false) {
    const msg = document.getElementById("ai-tryon-msg");
    msg.classList.remove("error");
    try {
      const aiApi = globalThis.SafeFitAI;
      if (!aiApi) throw new Error("Hãy tải lại trang để cập nhật bộ thử đồ AI nhé.");
      let videoEl = studio.arController?.getVideoElement?.() || document.getElementById("studio-ar-video");
      let ready = !!(videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0);
      if (!ready && autoStartCamera) {
        msg.textContent = "Đang bật Camera để chụp ảnh của bạn…";
        const ctrl = await ensureStudioAr();
        syncStudioAr();
        await ctrl.startCamera();
        videoEl = ctrl.getVideoElement?.() || document.getElementById("studio-ar-video");
        ready = await waitForVideoFrame(videoEl, 2000);
      }
      if (ready && videoEl) {
        aiState.personDataUrl = aiApi.captureCleanVideoFrame(videoEl);
        aiState.resultDataUrl = null;
        aiState.view = "original";
        renderAiPreview();
        msg.textContent = "Đã chụp khung hình sạch từ Camera. Bấm Tạo ảnh mặc thử AI để xem kết quả nhé!";
      } else {
        msg.textContent = "Chưa bật được Camera. Bạn hãy cấp quyền Camera hoặc bấm Hoặc tải ảnh của bạn ở trên nhé.";
      }
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
  }

  async function openAiTryonModal() {
    const cfg = await Store.loadAiConfig();
    document.getElementById("ai-provider-select").value = cfg.provider || "free";
    document.getElementById("ai-key-input").value = cfg.apiKey || "";
    document.getElementById("ai-tryon-msg").textContent = "";
    aiModal.hidden = false;
    const videoEl = studio.arController?.getVideoElement?.() || document.getElementById("studio-ar-video");
    const camLive = studio.arController?.getMode?.() === "camera" || (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0);
    if (camLive) {
      await captureSnapshotForAi(false);
    } else {
      renderAiPreview();
    }
  }

  document.getElementById("studio-ai-tryon-btn").addEventListener("click", openAiTryonModal);
  aiModal.querySelectorAll("[data-close-ai]").forEach((el) => el.addEventListener("click", () => { aiModal.hidden = true; }));
  document.getElementById("ai-save-key-btn").addEventListener("click", async () => {
    const provider = document.getElementById("ai-provider-select").value;
    const apiKey = document.getElementById("ai-key-input").value.trim();
    const msg = document.getElementById("ai-tryon-msg");
    msg.classList.remove("error");
    await Store.saveAiConfig({ provider, apiKey });
    msg.textContent = "Đã lưu tùy chọn dịch vụ AI trên máy của bạn.";
  });
  document.getElementById("ai-snap-cam-btn").addEventListener("click", () => captureSnapshotForAi(true));
  document.getElementById("ai-person-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const msg = document.getElementById("ai-tryon-msg");
    msg.classList.remove("error");
    try {
      aiState.personDataUrl = await compressImageFile(file, 896);
      aiState.resultDataUrl = null;
      aiState.view = "original";
      renderAiPreview();
      msg.textContent = "Đã tải ảnh của bạn. Bấm Tạo ảnh mặc thử AI để xem kết quả!";
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message;
    }
    e.target.value = "";
  });
  document.querySelectorAll("[data-ai-view]").forEach((b) => {
    b.addEventListener("click", () => {
      aiState.view = b.dataset.aiView;
      renderAiPreview();
    });
  });
  document.getElementById("ai-generate-btn").addEventListener("click", async () => {
    if (aiState.busy) return;
    const msg = document.getElementById("ai-tryon-msg");
    msg.classList.remove("error");
    const provider = document.getElementById("ai-provider-select").value || "free";
    const apiKey = document.getElementById("ai-key-input").value.trim();
    if (provider !== "free" && !apiKey) {
      msg.classList.add("error");
      msg.textContent = "Bạn đang chọn chế độ khóa riêng nhưng chưa nhập khóa, hoặc hãy chuyển về Miễn phí mặc định nhé.";
      return;
    }
    if (!aiState.personDataUrl) {
      msg.classList.add("error");
      msg.textContent = "Hãy chụp ảnh từ Camera hoặc tải 1 ảnh của bạn trước nhé.";
      return;
    }

    await Store.saveAiConfig({ provider, apiKey });
    aiState.busy = true;
    const loadingText = document.getElementById("ai-loading-text");
    loadingText.textContent = "AI đang mặc thử trang phục lên ảnh của bạn…";
    document.getElementById("ai-loading-overlay").hidden = false;
    document.getElementById("ai-generate-btn").disabled = true;
    msg.textContent = "";

    try {
      const aiApi = globalThis.SafeFitAI;
      if (!aiApi) throw new Error("Hãy tải lại trang để cập nhật bộ thử đồ AI nhé.");
      const prod = buildCustomProduct();
      const prof = activeProfile();
      const sizeName = studio.selectedSize || Engine.sizesOf(prod.sizes)[0] || "M";
      const evalRes = Engine.evaluateSize(prod, sizeName, prof, studio.fitPrefOverride || prof.fitPreference);
      const fitSummary = evalRes.parts
        .filter((p) => p.value)
        .map((p) => `${p.label}: ${p.value.text} (${p.value.delta >= 0 ? "+" : ""}${p.value.delta.toFixed(1)} cm)`)
        .join(", ");

      const out = await aiApi.generatePhotorealisticTryOn({
        provider,
        apiKey,
        personDataUrl: aiState.personDataUrl,
        product: { ...prod, size: sizeName },
        fitSummary,
        onProgress: (text) => { loadingText.textContent = text; }
      });
      aiState.resultDataUrl = out.imageDataUrl;
      aiState.view = "result";
      renderAiPreview();
      msg.textContent = out.note;
    } catch (err) {
      msg.classList.add("error");
      msg.textContent = err.message || "Không thể tạo ảnh mặc thử AI lúc này.";
    } finally {
      aiState.busy = false;
      document.getElementById("ai-loading-overlay").hidden = true;
      document.getElementById("ai-generate-btn").disabled = false;
    }
  });
  document.getElementById("out-size-pills").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-size]");
    if (btn) { studio.selectedSize = btn.dataset.pickSize; updateStudio(); }
  });

  document.getElementById("save-custom-journal-btn").addEventListener("click", async () => {
    const prod = buildCustomProduct();
    const prof = activeProfile();
    const fitPref = studio.fitPrefOverride || prof.fitPreference || "regular";
    const sizeName = studio.selectedSize || Engine.sizesOf(prod.sizes)[0];
    if (!sizeName) return;
    const best = Engine.rankSizes(prod, prof, fitPref)[0];
    const current = Engine.evaluateSize(prod, sizeName, prof, fitPref);
    const { list } = await Store.addJournalEntry({
      productId: `custom-${Date.now()}`,
      productName: prod.name,
      shopName: prod.shopName,
      url: "",
      image: prod.image,
      category: prod.category,
      colorHex: prod.colorHex,
      fabricStretch: prod.fabric,
      selectedSize: sizeName,
      recommendedSize: best?.size || sizeName,
      score: current.score,
      profileId: prof.id,
      profileName: prof.name,
      fitPreference: fitPref,
      parts: current.parts.filter((p) => p.value).map((p) => ({
        key: p.key, label: p.label, delta: p.value.delta, status: p.value.status, statusText: p.value.text
      }))
    });
    journal = list;
    renderJournal();
    const saveMsg = document.getElementById("out-save-msg");
    saveMsg.textContent = `Đã lưu “${prod.name}” (Size ${sizeName}) vào Nhật ký!`;
    setTimeout(() => { saveMsg.textContent = ""; }, 2800);
  });

  // =====================================================================
  // TAB 2: HỒ SƠ SỐ ĐO
  // =====================================================================
  const form = document.getElementById("dash-profile-form");
  const formMsg = document.getElementById("dash-form-msg");

  function summaryLine(p) {
    const m = p.measurements || {};
    const parts = [p.gender === "male" ? "Nam" : "Nữ"];
    if (p.height) parts.push(`${p.height} cm`);
    if (p.weight) parts.push(`${p.weight} kg`);
    if (m.chest || m.waist || m.hip) parts.push(`${m.chest || "?"} / ${m.waist || "?"} / ${m.hip || "?"}`);
    return parts.join(" · ");
  }

  function fillForm(profile) {
    editingId = profile?.id || null;
    form.reset();
    formMsg.textContent = "";
    formMsg.classList.remove("error");
    document.getElementById("dash-form-title").textContent = profile ? `Sửa: ${profile.name}` : "Tạo hồ sơ mới";
    if (!profile) return;
    form.elements.name.value = profile.name || "";
    form.elements.gender.value = profile.gender === "male" ? "male" : "female";
    form.elements.fitPreference.value = profile.fitPreference || "regular";
    form.elements.height.value = profile.height ?? "";
    form.elements.weight.value = profile.weight ?? "";
    form.elements.usualSize.value = profile.usualSize || "";
    const m = profile.measurements || {};
    form.elements.chest.value = m.chest ?? "";
    form.elements.waist.value = m.waist ?? "";
    form.elements.hip.value = m.hip ?? "";
    for (const k of EXTENDED_KEYS) form.elements[k].value = m[k] ?? "";
  }

  function renderProfiles() {
    const host = document.getElementById("dash-profile-list");
    if (!profiles.length) {
      host.innerHTML = `<div class="empty-state"><strong>Bạn chưa có hồ sơ nào</strong><p>Điền nhanh số đo ở bên cạnh để nhận gợi ý size chuẩn hơn.</p></div>`;
      return;
    }
    host.innerHTML = profiles.map((p) => {
      const selected = p.id === activeId;
      return `<div class="profile-item ${selected ? "selected" : ""}">
        <button type="button" class="profile-main" data-select-profile="${esc(p.id)}">
          <strong><i></i>${esc(p.name)}</strong>
          <span class="profile-meta">${esc(summaryLine(p))} · ${esc(PREF_LABEL[p.fitPreference] || "Vừa vặn")}</span>
        </button>
        <div class="inline-btns">
          <button type="button" class="mini-btn" data-edit-profile="${esc(p.id)}">Sửa</button>
          <button type="button" class="mini-btn del" data-del-profile="${esc(p.id)}">Xóa</button>
        </div>
      </div>`;
    }).join("");
  }

  document.getElementById("dash-profile-list").addEventListener("click", async (e) => {
    const sel = e.target.closest("[data-select-profile]");
    const ed = e.target.closest("[data-edit-profile]");
    const del = e.target.closest("[data-del-profile]");
    if (sel) { activeId = sel.dataset.selectProfile; await Store.setActiveProfile(activeId); renderProfiles(); renderProfileStrip(); updateStudio(); return; }
    if (ed) { fillForm(profiles.find((p) => p.id === ed.dataset.editProfile)); return; }
    if (del) {
      const id = del.dataset.delProfile;
      profiles = profiles.filter((p) => p.id !== id);
      if (activeId === id) activeId = profiles[0]?.id || null;
      if (editingId === id) fillForm(null);
      await Store.saveProfiles(profiles, activeId);
      await refreshAll();
    }
  });
  document.getElementById("dash-new-profile").addEventListener("click", () => { fillForm(null); form.elements.name.focus(); });
  document.getElementById("dash-form-reset").addEventListener("click", () => fillForm(null));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formMsg.classList.remove("error");
    const fd = new FormData(form);
    const num = (k) => (fd.get(k) ? Number(fd.get(k)) : null);
    const measurements = { chest: num("chest"), waist: num("waist"), hip: num("hip") };
    for (const k of EXTENDED_KEYS) measurements[k] = num(k);
    const height = num("height"), weight = num("weight"), usualSize = fd.get("usualSize") || null;
    if (!height && !weight && !Object.values(measurements).some(Boolean) && !usualSize) {
      formMsg.classList.add("error");
      formMsg.textContent = "Hãy nhập ít nhất một thông số hoặc size áo hay mặc nhé.";
      return;
    }
    const old = profiles.find((p) => p.id === editingId);
    const next = Store.normalizeProfile({
      id: editingId || undefined,
      name: String(fd.get("name") || "").trim() || `Hồ sơ ${profiles.length + 1}`,
      gender: fd.get("gender") === "male" ? "male" : "female",
      fitPreference: fd.get("fitPreference") || "regular",
      height, weight, usualSize, measurements,
      createdAt: old?.createdAt,
      updatedAt: new Date().toISOString()
    });
    if (editingId) profiles = profiles.map((p) => (p.id === editingId ? next : p));
    else profiles.unshift(next);
    activeId = next.id;
    await Store.saveProfiles(profiles, activeId);
    fillForm(next);
    formMsg.textContent = account ? `Đã lưu hồ sơ vào tài khoản ${account.email}!` : "Đã lưu hồ sơ thành công!";
    await refreshAll();
  });

  // =====================================================================
  // TAB 3: NHẬT KÝ THỬ ĐỒ & SO SÁNH
  // =====================================================================
  const searchInput = document.getElementById("journal-search");
  const shopFilter = document.getElementById("journal-shop-filter");

  function renderCompare() {
    const chosen = journal.filter((item) => compareIds.has(item.id));
    document.getElementById("compare-count").textContent = String(chosen.length);
    document.getElementById("journal-clear-compare").hidden = chosen.length === 0;
    const box = document.getElementById("compare-section");
    box.hidden = chosen.length < 2;
    if (chosen.length < 2) return;

    const allPartKeys = [];
    for (const item of chosen) {
      for (const part of item.parts || []) {
        if (!allPartKeys.some((x) => x.key === part.key)) allPartKeys.push({ key: part.key, label: part.label || part.key });
      }
    }
    const headers = chosen.map((item) => `<th>${esc(item.productName)}<div class="hint">${esc(item.shopName)}</div></th>`).join("");
    const row = (label, fn) => `<tr><th>${esc(label)}</th>${chosen.map((item) => `<td>${fn(item)}</td>`).join("")}</tr>`;
    const partRows = allPartKeys.map(({ key, label }) => row(label, (item) => {
      const p = (item.parts || []).find((x) => x.key === key);
      if (!p) return "Chưa có";
      const d = Number(p.delta);
      const diff = d > 0 ? `rộng hơn ${d.toFixed(1)} cm` : d < 0 ? `nhỏ hơn ${Math.abs(d).toFixed(1)} cm` : "bằng số đo";
      return `<b class="${esc(p.status || "")}">${diff}</b> · ${esc(p.statusText || STATUS_LABEL[p.status] || "")}`;
    })).join("");

    document.getElementById("compare-table-host").innerHTML = `
      <table class="sf-table">
        <thead><tr><th>So sánh</th>${headers}</tr></thead>
        <tbody>
          ${row("Size đã chọn", (it) => `<b>Size ${esc(it.selectedSize)}</b>`)}
          ${row("Độ vừa", (it) => (it.score != null ? `<b>${it.score}%</b>` : "Chưa có"))}
          ${row("Chất liệu", (it) => esc(STRETCH_LABEL[it.fabricStretch] || "Co giãn nhẹ"))}
          ${partRows}
          ${row("Ghi chú", (it) => esc(it.note || "Không có"))}
        </tbody>
      </table>`;
  }

  function renderJournal() {
    document.getElementById("journal-count-badge").textContent = String(journal.length);
    const shops = [...new Set(journal.map((j) => j.shopName).filter(Boolean))];
    const curShop = shopFilter.value;
    shopFilter.innerHTML = `<option value="">Tất cả cửa hàng (${shops.length})</option>` + shops.map((s) => `<option value="${esc(s)}" ${s === curShop ? "selected" : ""}>${esc(s)}</option>`).join("");

    const q = searchInput.value.trim().toLowerCase();
    const filtered = journal.filter((item) => {
      if (shopFilter.value && item.shopName !== shopFilter.value) return false;
      if (q && !`${item.productName} ${item.shopName} ${item.note} ${item.selectedSize}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const host = document.getElementById("journal-list");
    document.getElementById("journal-empty").hidden = filtered.length > 0;
    host.innerHTML = filtered.map((item) => {
      const checked = compareIds.has(item.id);
      const dateText = new Date(item.savedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
      const partsHtml = (item.parts || []).slice(0, 4).map((p) => {
        const d = Number(p.delta);
        const diff = d > 0 ? `rộng hơn ${d.toFixed(1)} cm` : d < 0 ? `nhỏ hơn ${Math.abs(d).toFixed(1)} cm` : "bằng số đo";
        return `<div class="j-part-row"><span>${esc(p.label || p.key)}</span><b class="${esc(p.status || "")}">${diff} · ${esc(p.statusText || STATUS_LABEL[p.status] || "")}</b></div>`;
      }).join("");
      return `<article class="j-card ${checked ? "comparing" : ""}">
        <div class="j-top">
          <div class="j-thumb" style="background:${esc(item.colorHex || "#dfe7de")}">${item.image ? `<img src="${esc(item.image)}" alt="">` : ""}</div>
          <div class="j-info">
            <div class="j-shop">${esc(item.shopName)} · ${esc(dateText)}</div>
            <div class="j-title" title="${esc(item.productName)}">${esc(item.productName)}</div>
            <div class="j-pills">
              <span class="j-pill">Size ${esc(item.selectedSize)}${item.score != null ? ` · ${item.score}%` : ""}</span>
              <span class="j-pill muted">${esc(STRETCH_LABEL[item.fabricStretch] || "Co giãn nhẹ")}</span>
            </div>
          </div>
        </div>
        ${partsHtml ? `<div class="j-parts">${partsHtml}</div>` : ""}
        <input type="text" class="j-note-input" data-journal-note="${esc(item.id)}" value="${esc(item.note || "")}" placeholder="Ghi chú nhanh…">
        <div class="j-foot">
          <label class="compare-check"><input type="checkbox" data-compare="${esc(item.id)}" ${checked ? "checked" : ""}>So sánh</label>
          <div class="inline-btns">
            ${item.url ? `<a class="mini-btn" style="display:inline-grid;place-items:center;text-decoration:none" href="${esc(item.url)}" target="_blank" rel="noopener">Mở lại ↗</a>` : ""}
            <button type="button" class="mini-btn del" data-del-journal="${esc(item.id)}">Xóa</button>
          </div>
        </div>
      </article>`;
    }).join("");
    renderCompare();
  }

  searchInput.addEventListener("input", renderJournal);
  shopFilter.addEventListener("change", renderJournal);
  document.getElementById("journal-clear-compare").addEventListener("click", () => { compareIds.clear(); renderJournal(); });
  document.getElementById("journal-list").addEventListener("change", async (e) => {
    const cmp = e.target.closest("[data-compare]");
    if (cmp) {
      const id = cmp.dataset.compare;
      if (cmp.checked) {
        if (compareIds.size >= 3) { cmp.checked = false; alert("Bạn có thể so sánh tối đa 3 sản phẩm cùng lúc."); return; }
        compareIds.add(id);
      } else compareIds.delete(id);
      renderJournal();
      return;
    }
    const noteInput = e.target.closest("[data-journal-note]");
    if (noteInput) { journal = await Store.updateJournalNote(noteInput.dataset.journalNote, noteInput.value); renderCompare(); }
  });
  document.getElementById("journal-list").addEventListener("click", async (e) => {
    const del = e.target.closest("[data-del-journal]");
    if (!del) return;
    compareIds.delete(del.dataset.delJournal);
    journal = await Store.removeJournalEntry(del.dataset.delJournal);
    renderJournal();
  });

  // ---- Khởi động ----
  async function refreshAll() {
    const [pRes, jRes, acc] = await Promise.all([Store.loadProfiles(), Store.loadJournal(), Store.loadAccount()]);
    profiles = pRes.profiles;
    activeId = pRes.activeId;
    journal = jRes;
    account = acc;
    renderAccountUI();
    renderProfiles();
    renderProfileStrip();
    renderJournal();
    updateStudio();
  }

  Store.onStorageChange(() => { refreshAll(); });
  loadSampleRows(studio.category);
  const initialHash = location.hash.replace(/^#/, "");
  switchTab(["home", "tryon", "profile", "journal", "about"].includes(initialHash) ? initialHash : "home");

  refreshAll().then(async () => {
    const active = profiles.find((p) => p.id === activeId);
    if (active) fillForm(active);
    if (initialHash === "google") {
      openGoogleModal("login");
    } else if (initialHash === "guide") {
      openGuideModal();
    }
  });
})();
