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
const stamp = (value) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? "Hồ sơ đã lưu" : d.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }); };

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
function render() {
  const active = profiles.find((p) => p.id === activeId);
  setupView.hidden = !!active;
  profileView.hidden = !active;
  document.getElementById("history-list").innerHTML = profiles.map((p) => `<div class="history-item ${p.id === activeId ? "selected" : ""}"><button class="history-select" data-select="${escapeHtml(p.id)}" type="button"><strong>${escapeHtml(p.name || "Hồ sơ")}</strong><small>${stamp(p.createdAt)}</small></button><button class="history-edit" data-edit="${escapeHtml(p.id)}" type="button" aria-label="Sửa ${escapeHtml(p.name)}">Sửa</button><button class="history-delete" data-delete="${escapeHtml(p.id)}" type="button" aria-label="Xóa ${escapeHtml(p.name)}">×</button></div>`).join("");
  if (!active) return;
  const m = active.measurements || {};
  const genderLabel = active.gender === "male" ? "Nam" : "Nữ";
  const entries = [["Chiều cao", active.height ?? active.heightCm ?? m.height, "cm"], ["Cân nặng", active.weight ?? active.weightKg ?? m.weight, "kg"], ["Ngực", m.chest ?? m.bust ?? active.chest ?? active.bust, "cm"], ["Eo", m.waist ?? active.waist, "cm"], ["Mông", m.hip ?? m.hips ?? active.hip ?? active.hips, "cm"]].filter((x) => x[1]);
  entries.unshift(["Giới tính", genderLabel, ""]);
  if (active.usualSize) entries.push(["Size thường mặc", active.usualSize, ""]);
  document.getElementById("profile-summary").innerHTML = `<strong>${escapeHtml(active.name)}</strong><br>${entries.map(([k,v,u]) => `${k}: <strong>${escapeHtml(v)}${u ? ` ${u}` : ""}</strong>`).join(" · ") || "Chưa có thông số"}`;
}
function loadForm(profile) {
  form.elements.name.value = profile?.name || "";
  form.elements.gender.value = profile?.gender === "male" ? "male" : "female";
  for (const key of ["height", "weight", "chest", "waist", "hip", "usualSize"]) {
    const value = key === "height" ? (profile?.height ?? profile?.heightCm ?? profile?.measurements?.height) : key === "weight" ? (profile?.weight ?? profile?.weightKg ?? profile?.measurements?.weight) : key === "chest" ? (profile?.measurements?.chest ?? profile?.measurements?.bust ?? profile?.chest ?? profile?.bust) : key === "waist" || key === "hip" ? (profile?.measurements?.[key] ?? profile?.measurements?.[key === "hip" ? "hips" : key] ?? profile?.[key]) : profile?.[key];
    form.elements[key].value = value ?? "";
  }
  setupView.hidden = false;
  profileView.hidden = true;
  form.elements.name.focus();
}
function cancelEdit() { editingId = null; form.reset(); render(); }
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && (changes[PROFILE_KEY] || changes[ACTIVE_KEY])) readStore(render); });
readStore(render);

form.addEventListener("submit", (event) => {
  event.preventDefault(); errorBox.textContent = "";
  const data = new FormData(form);
  const num = (key) => data.get(key) ? Number(data.get(key)) : null;
  const measurements = { chest: num("chest"), waist: num("waist"), hip: num("hip") };
  const height = num("height"), weight = num("weight"), usualSize = data.get("usualSize") || null;
  if (!height && !weight && !measurements.chest && !measurements.waist && !measurements.hip && !usualSize) { errorBox.textContent = "Hãy nhập ít nhất một thông số hoặc size áo thường mặc."; return; }
  const old = profiles.find((p) => p.id === editingId);
  const profile = { id: editingId || crypto.randomUUID(), name: String(data.get("name") || "").trim() || `Hồ sơ ${new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}`, gender: data.get("gender") === "male" ? "male" : "female", height, weight, measurements, usualSize, createdAt: old?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (editingId) profiles = profiles.map((p) => p.id === editingId ? profile : p); else profiles.unshift(profile);
  activeId = profile.id; editingId = null; saveStore();
});
document.getElementById("history-list").addEventListener("click", (event) => {
  const select = event.target.closest("[data-select]");
  const edit = event.target.closest("[data-edit]");
  const del = event.target.closest("[data-delete]");
  if (select) { activeId = select.dataset.select; saveStore(); }
  if (edit) { editingId = edit.dataset.edit; loadForm(profiles.find((p) => p.id === editingId)); }
  if (del) { profiles = profiles.filter((p) => p.id !== del.dataset.delete); if (activeId === del.dataset.delete) activeId = profiles[0]?.id || null; saveStore(); }
});
document.getElementById("delete-button").addEventListener("click", () => { profiles = []; activeId = null; editingId = null; chrome.storage.local.remove([PROFILE_KEY, ACTIVE_KEY, LEGACY_KEY], render); });
document.getElementById("cancel-edit").addEventListener("click", cancelEdit);
document.querySelector(".add-profile").addEventListener("click", () => { editingId = null; form.reset(); document.getElementById("form-heading").textContent = "Thêm hồ sơ"; setupView.hidden = false; profileView.hidden = true; });
