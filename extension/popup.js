(() => {
  "use strict";
  const Store = window.SafeFitStore;
  const form = document.getElementById("profile-form");
  const errorBox = document.getElementById("form-error");
  const setupView = document.getElementById("setup-view");
  const profileView = document.getElementById("profile-view");
  const activateStatus = document.getElementById("activate-status");

  let profiles = [];
  let activeId = null;
  let editingId = null;
  let formOpen = false;
  let account = null;

  const EXTENDED_KEYS = ["highHip", "shoulder", "bicep", "armLength", "thigh", "legLength"];
  const PREF_LABEL = { slim: "Ôm dáng", regular: "Vừa chuẩn", relaxed: "Rộng thoải mái" };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function renderAccountStrip() {
    const status = document.getElementById("popup-acc-status");
    const btn = document.getElementById("popup-google-btn");
    if (account) {
      status.textContent = account.name ? `✓ ${account.name} (${account.email})` : `✓ ${account.email}`;
      status.classList.add("logged");
      btn.textContent = "Thoát";
    } else {
      status.textContent = "Đăng nhập Google để lưu hồ sơ";
      status.classList.remove("logged");
      btn.textContent = "Đăng nhập";
    }
  }

  async function readStore() {
    try {
      const [pRes, journal, acc] = await Promise.all([Store.loadProfiles(), Store.loadJournal(), Store.loadAccount()]);
      profiles = pRes.profiles;
      activeId = pRes.activeId;
      account = acc;
      document.getElementById("popup-journal-count").textContent = String(journal.length);
      renderAccountStrip();
      render();
    } catch {
      errorBox.textContent = "Không thể đọc hồ sơ trên thiết bị này.";
    }
  }

  async function saveStore() {
    try {
      const res = await Store.saveProfiles(profiles, activeId);
      profiles = res.profiles;
      activeId = res.activeId;
      render();
    } catch {
      errorBox.textContent = "Lưu hồ sơ không thành công. Vui lòng thử lại.";
    }
  }

  function summaryLine(p) {
    const m = p.measurements || {};
    const rings = [m.chest, m.waist, m.hip];
    const parts = [p.gender === "male" ? "Nam" : "Nữ"];
    if (p.height) parts.push(`${p.height} cm`);
    if (p.weight) parts.push(`${p.weight} kg`);
    if (rings.some(Boolean)) parts.push(rings.map((v) => v || "?").join(" / "));
    else if (p.usualSize) parts.push(`Size ${p.usualSize}`);
    parts.push(PREF_LABEL[p.fitPreference] || "Vừa chuẩn");
    return parts.join(" · ");
  }

  function render() {
    const active = profiles.find((p) => p.id === activeId) || null;
    const showForm = formOpen || !active;
    setupView.hidden = !showForm;
    profileView.hidden = showForm;
    document.getElementById("cancel-edit").hidden = !profiles.length;
    const ordered = active ? [active, ...profiles.filter((p) => p.id !== active.id)] : profiles;
    document.getElementById("history-list").innerHTML = ordered.map((p) => {
      const selected = p.id === activeId;
      const id = escapeHtml(p.id), name = escapeHtml(p.name || "Hồ sơ");
      return `<div class="profile-card ${selected ? "selected" : ""}" role="listitem">
        <button class="card-select" data-select="${id}" type="button" aria-pressed="${selected}" title="${selected ? "Đang dùng" : "Dùng hồ sơ này"}"><strong><i></i>${name}</strong>${selected ? `<span class="card-summary">${escapeHtml(summaryLine(p))}</span>` : ""}</button>
        ${selected ? `<button class="card-edit" data-edit="${id}" type="button" aria-label="Sửa ${name}">Sửa</button>` : ""}
        <button class="card-delete" data-delete="${id}" type="button" aria-label="Xóa ${name}" title="Xóa hồ sơ">×</button>
      </div>`;
    }).join("");
  }

  function openForm(profile) {
    formOpen = true;
    editingId = profile?.id || null;
    form.reset();
    errorBox.textContent = "";
    document.getElementById("form-heading").textContent = profile ? "Sửa hồ sơ" : profiles.length ? "Thêm hồ sơ mới" : "Tạo hồ sơ";
    if (profile) {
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
      for (const key of EXTENDED_KEYS) form.elements[key].value = m[key] ?? "";
    }
    document.getElementById("extra-measures").open = EXTENDED_KEYS.some((key) => form.elements[key].value);
    render();
    form.elements.name.focus();
  }

  function closeForm() {
    formOpen = false;
    editingId = null;
    form.reset();
    errorBox.textContent = "";
    render();
  }

  function openDashboard(tab = "profile") {
    if (chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD", tab });
    } else {
      window.open(`dashboard.html#${tab}`, "_blank");
    }
  }

  Store.onStorageChange(() => { readStore(); });
  readStore();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBox.textContent = "";
    const data = new FormData(form);
    const num = (key) => (data.get(key) ? Number(data.get(key)) : null);
    const measurements = { chest: num("chest"), waist: num("waist"), hip: num("hip") };
    for (const key of EXTENDED_KEYS) measurements[key] = num(key);
    const height = num("height"), weight = num("weight"), usualSize = data.get("usualSize") || null;
    if (!height && !weight && !Object.values(measurements).some(Boolean) && !usualSize) {
      errorBox.textContent = "Hãy nhập ít nhất một thông số hoặc size áo thường mặc.";
      return;
    }
    const old = profiles.find((p) => p.id === editingId);
    const profile = Store.normalizeProfile({
      id: editingId || undefined,
      name: String(data.get("name") || "").trim() || `Hồ sơ ${new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}`,
      gender: data.get("gender") === "male" ? "male" : "female",
      fitPreference: data.get("fitPreference") || "regular",
      height,
      weight,
      measurements,
      usualSize,
      createdAt: old?.createdAt,
      updatedAt: new Date().toISOString()
    });
    if (editingId) profiles = profiles.map((p) => (p.id === editingId ? profile : p));
    else profiles.unshift(profile);
    activeId = profile.id;
    editingId = null;
    formOpen = false;
    await saveStore();
  });

  document.getElementById("history-list").addEventListener("click", async (event) => {
    const select = event.target.closest("[data-select]");
    const edit = event.target.closest("[data-edit]");
    const del = event.target.closest("[data-delete]");
    if (edit) { openForm(profiles.find((p) => p.id === edit.dataset.edit)); return; }
    if (del) {
      profiles = profiles.filter((p) => p.id !== del.dataset.delete);
      if (activeId === del.dataset.delete) activeId = profiles[0]?.id || null;
      await saveStore();
      return;
    }
    if (select && select.dataset.select !== activeId) {
      activeId = select.dataset.select;
      await Store.setActiveProfile(activeId);
      render();
    }
  });

  document.getElementById("delete-button").addEventListener("click", async () => {
    if (!confirm("Bạn có chắc muốn xóa tất cả hồ sơ và nhật ký thử đồ trên trình duyệt này không?")) return;
    profiles = [];
    activeId = null;
    editingId = null;
    formOpen = false;
    await Store.wipeAllData();
    await readStore();
  });

  document.getElementById("cancel-edit").addEventListener("click", closeForm);
  document.querySelector(".add-profile").addEventListener("click", () => openForm(null));
  document.getElementById("open-dashboard-btn").addEventListener("click", () => openDashboard("home"));
  document.getElementById("open-tryon-btn").addEventListener("click", () => openDashboard("tryon"));
  document.getElementById("open-journal-btn").addEventListener("click", () => openDashboard("journal"));
  document.getElementById("popup-google-btn").addEventListener("click", async () => {
    if (account) {
      await Store.signOutAccount();
      account = null;
      renderAccountStrip();
    } else {
      openDashboard("google");
    }
  });

  // Kích hoạt SafeFit ngay trên tab mua sắm bất kỳ (Shopee, TikTok Shop, Local Brand…) theo cơ chế activeTab.
  document.getElementById("activate-tab-btn").addEventListener("click", () => {
    activateStatus.textContent = "Đang kích hoạt SafeFit trên trang hiện tại…";
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
        activateStatus.textContent = "Hãy mở một trang sản phẩm (http/https) để kích hoạt SafeFit.";
        return;
      }
      chrome.runtime.sendMessage({ type: "INJECT_ACTIVE_TAB", tabId: tab.id }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) {
          activateStatus.textContent = res?.error || "Không thể kích hoạt trên trang này (trang nội bộ của trình duyệt).";
        } else {
          activateStatus.textContent = "Đã bật SafeFit trên trang hiện tại! Kiểm tra góc dưới phải.";
        }
      });
    });
  });

  const guide = document.getElementById("measure-guide");
  const openGuide = () => { guide.hidden = false; guide.querySelector(".guide-close").focus(); };
  const closeGuide = () => { guide.hidden = true; document.querySelector(".guide-open").focus(); };
  document.querySelector(".guide-open").addEventListener("click", openGuide);
  guide.addEventListener("click", (event) => { if (event.target === guide || event.target.closest(".guide-close, .guide-done")) closeGuide(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !guide.hidden) closeGuide(); });
})();
