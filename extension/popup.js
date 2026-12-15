const PROFILE_KEY = "safefitProfiles";
const ACTIVE_KEY = "safefitActiveProfile";
const LEGACY_KEY = "safefitProfile";
const form = document.getElementById("profile-form");
const errorBox = document.getElementById("form-error");
const setupView = document.getElementById("setup-view");
const profileView = document.getElementById("profile-view");
let profiles = [];
let activeId = null;
let editingId = null;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function readStore(callback) {
  chrome.storage.local.get([PROFILE_KEY, ACTIVE_KEY, LEGACY_KEY], (data) => {
    if (chrome.runtime.lastError) { errorBox.textContent = "Không thể đọc hồ sơ trên thiết bị này."; return; }
    profiles = Array.isArray(data[PROFILE_KEY]) ? data[PROFILE_KEY] : [];
    if (!profiles.length && data[LEGACY_KEY]) profiles = [{ ...data[LEGACY_KEY], id: data[LEGACY_KEY].id || crypto.randomUUID(), name: data[LEGACY_KEY].name || "Hồ sơ cũ" }];
    activeId = data[ACTIVE_KEY] || profiles[0]?.id || null;
    if (profiles.length && !data[PROFILE_KEY]) chrome.storage.local.set({ [PROFILE_KEY]: profiles, [ACTIVE_KEY]: activeId });
    callback();
  });
}
function saveStore() { chrome.storage.local.set({ [PROFILE_KEY]: profiles, [ACTIVE_KEY]: activeId }, () => { if (chrome.runtime.lastError) errorBox.textContent = "Lưu hồ sơ không thành công. Vui lòng thử lại."; else render(); }); }
let formOpen = false;
const EXTENDED_KEYS = ["highHip", "shoulder", "bicep", "armLength", "thigh", "legLength"];

const valueOf = (p, ...keys) => keys.map((k) => k.split(".").reduce((o, part) => o?.[part], p)).find((v) => v !== undefined && v !== null && v !== "");
function summaryLine(p) {
  const height = valueOf(p, "height", "heightCm", "measurements.height");
  const weight = valueOf(p, "weight", "weightKg", "measurements.weight");
  const rings = [valueOf(p, "measurements.chest", "measurements.bust", "chest", "bust"), valueOf(p, "measurements.waist", "waist"), valueOf(p, "measurements.hip", "measurements.hips", "hip", "hips")];
  const parts = [p.gender === "male" ? "Nam" : "Nữ"];
  if (height) parts.push(`${height} cm`);
  if (weight) parts.push(`${weight} kg`);
  if (rings.some(Boolean)) parts.push(rings.map((v) => v || "–").join("-"));
  else if (p.usualSize) parts.push(`Size ${p.usualSize}`);
  return parts.join(" · ");
}
function render() {
  const active = profiles.find((p) => p.id === activeId) || null;
  const showForm = formOpen || !active;
  setupView.hidden = !showForm;
  profileView.hidden = showForm;
  document.getElementById("cancel-edit").hidden = !profiles.length;
  // Thẻ đang chọn luôn nằm đầu danh sách; các thẻ khác chỉ hiện tên.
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
  document.getElementById("form-heading").textContent = profile ? "Sửa hồ sơ" : profiles.length ? "Thêm hồ sơ" : "Tạo hồ sơ";
  if (profile) {
    form.elements.name.value = profile.name || "";
    form.elements.gender.value = profile.gender === "male" ? "male" : "female";
    const fields = { height: ["height", "heightCm", "measurements.height"], weight: ["weight", "weightKg", "measurements.weight"], chest: ["measurements.chest", "measurements.bust", "chest", "bust"], waist: ["measurements.waist", "waist"], hip: ["measurements.hip", "measurements.hips", "hip", "hips"], usualSize: ["usualSize"] };
    for (const [key, paths] of Object.entries(fields)) form.elements[key].value = valueOf(profile, ...paths) ?? "";
    for (const key of EXTENDED_KEYS) form.elements[key].value = valueOf(profile, `measurements.${key}`, key) ?? "";
  }
  // Tự mở phần số đo mở rộng nếu hồ sơ đã có giá trị ở đó.
  document.getElementById("extra-measures").open = EXTENDED_KEYS.some((key) => form.elements[key].value);
  render();
  form.elements.name.focus();
}
function closeForm() { formOpen = false; editingId = null; form.reset(); errorBox.textContent = ""; render(); }
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && (changes[PROFILE_KEY] || changes[ACTIVE_KEY])) readStore(render); });
readStore(render);

form.addEventListener("submit", (event) => {
  event.preventDefault(); errorBox.textContent = "";
  const data = new FormData(form);
  const num = (key) => data.get(key) ? Number(data.get(key)) : null;
  const measurements = { chest: num("chest"), waist: num("waist"), hip: num("hip") };
  for (const key of EXTENDED_KEYS) measurements[key] = num(key);
  const height = num("height"), weight = num("weight"), usualSize = data.get("usualSize") || null;
  if (!height && !weight && !Object.values(measurements).some(Boolean) && !usualSize) { errorBox.textContent = "Hãy nhập ít nhất một thông số hoặc size áo thường mặc."; return; }
  const old = profiles.find((p) => p.id === editingId);
  const profile = { id: editingId || crypto.randomUUID(), name: String(data.get("name") || "").trim() || `Hồ sơ ${new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}`, gender: data.get("gender") === "male" ? "male" : "female", height, weight, measurements, usualSize, createdAt: old?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (editingId) profiles = profiles.map((p) => p.id === editingId ? profile : p); else profiles.unshift(profile);
  activeId = profile.id; editingId = null; formOpen = false; saveStore();
});
document.getElementById("history-list").addEventListener("click", (event) => {
  const select = event.target.closest("[data-select]");
  const edit = event.target.closest("[data-edit]");
  const del = event.target.closest("[data-delete]");
  if (edit) { openForm(profiles.find((p) => p.id === edit.dataset.edit)); return; }
  if (del) {
    profiles = profiles.filter((p) => p.id !== del.dataset.delete);
    if (activeId === del.dataset.delete) activeId = profiles[0]?.id || null;
    saveStore();
    return;
  }
  if (select && select.dataset.select !== activeId) { activeId = select.dataset.select; saveStore(); }
});
document.getElementById("delete-button").addEventListener("click", () => {
  if (!confirm("Xóa tất cả hồ sơ SafeFit trên trình duyệt này?")) return;
  profiles = []; activeId = null; editingId = null; formOpen = false;
  chrome.storage.local.remove([PROFILE_KEY, ACTIVE_KEY, LEGACY_KEY], render);
});
document.getElementById("cancel-edit").addEventListener("click", closeForm);
document.querySelector(".add-profile").addEventListener("click", () => openForm(null));

// Hướng dẫn đo: ngăn phủ gọn trong popup, đóng bằng ×, "Đã hiểu", bấm nền hoặc Esc.
const guide = document.getElementById("measure-guide");
const openGuide = () => { guide.hidden = false; guide.querySelector(".guide-close").focus(); };
const closeGuide = () => { guide.hidden = true; document.querySelector(".guide-open").focus(); };
document.querySelector(".guide-open").addEventListener("click", openGuide);
guide.addEventListener("click", (event) => { if (event.target === guide || event.target.closest(".guide-close, .guide-done")) closeGuide(); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !guide.hidden) closeGuide(); });
