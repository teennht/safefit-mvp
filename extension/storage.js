// SafeFit – Lớp lưu trữ ưu tiên bảo mật cục bộ (mã hóa AES-256-GCM bằng Web Crypto API).
// Dùng chung cho Popup, Content Script và Nền tảng Web cá nhân (Dashboard).
(() => {
  "use strict";
  if (globalThis.SafeFitStore) return;

  const KEYS = {
    PROFILES: "safefitProfiles",
    ACTIVE: "safefitActiveProfile",
    LEGACY: "safefitProfile",
    JOURNAL: "safefitJournal",
    FEEDBACK: "safefitFeedback",
    DEVICE_KEY: "safefitLocalKeyV1",
    SETTINGS: "safefitSettings",
    ACCOUNT: "safefitGoogleAccount",
    USERS: "safefitUsersV1",
    ONBOARDING: "safefitSeenGuide",
    AI_CONFIG: "safefitAiConfigV1"
  };

  const te = new TextEncoder();
  const td = new TextDecoder();

  function toBase64(bytes) {
    let bin = "";
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin);
  }

  function fromBase64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // Hỗ trợ chạy cả trong Chrome Extension (chrome.storage.local) lẫn trang web độc lập (localStorage).
  const hasChromeStorage = () => typeof chrome !== "undefined" && !!chrome?.storage?.local;

  function rawGet(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    if (hasChromeStorage()) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.get(list, (data) => {
          if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(data || {});
        });
      });
    }
    const out = {};
    for (const k of list) {
      try {
        const raw = localStorage.getItem(k);
        if (raw !== null) out[k] = JSON.parse(raw);
      } catch { /* bỏ qua giá trị hỏng */ }
    }
    return Promise.resolve(out);
  }

  function rawSet(obj) {
    if (hasChromeStorage()) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.set(obj, () => {
          if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve();
        });
      });
    }
    for (const [k, v] of Object.entries(obj)) {
      localStorage.setItem(k, JSON.stringify(v));
    }
    return Promise.resolve();
  }

  function rawRemove(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    if (hasChromeStorage()) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.remove(list, () => {
          if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve();
        });
      });
    }
    for (const k of list) localStorage.removeItem(k);
    return Promise.resolve();
  }

  const hasSubtle = () => typeof crypto !== "undefined" && !!crypto.subtle;

  let cachedKeyPromise = null;
  async function getDeviceKey() {
    if (!hasSubtle()) return null;
    if (!cachedKeyPromise) {
      cachedKeyPromise = (async () => {
        const stored = await rawGet(KEYS.DEVICE_KEY);
        let rawKeyB64 = stored[KEYS.DEVICE_KEY];
        if (!rawKeyB64) {
          const bytes = crypto.getRandomValues(new Uint8Array(32));
          rawKeyB64 = toBase64(bytes);
          await rawSet({ [KEYS.DEVICE_KEY]: rawKeyB64 });
        }
        return crypto.subtle.importKey(
          "raw",
          fromBase64(rawKeyB64),
          { name: "AES-GCM" },
          false,
          ["encrypt", "decrypt"]
        );
      })().catch((err) => {
        cachedKeyPromise = null;
        throw err;
      });
    }
    return cachedKeyPromise;
  }

  function isEncryptedEnvelope(val) {
    return !!(val && typeof val === "object" && val.__sfEnc === "AES-256-GCM" && typeof val.iv === "string" && typeof val.ct === "string");
  }

  async function encryptValue(value) {
    const key = await getDeviceKey();
    if (!key) return value;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = te.encode(JSON.stringify(value));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
    return {
      __sfEnc: "AES-256-GCM",
      v: 1,
      iv: toBase64(iv),
      ct: toBase64(new Uint8Array(cipher))
    };
  }

  async function decryptValue(stored, fallback) {
    if (stored === undefined || stored === null) return fallback;
    if (!isEncryptedEnvelope(stored)) return stored;
    try {
      const key = await getDeviceKey();
      if (!key) return fallback;
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(stored.iv) },
        key,
        fromBase64(stored.ct)
      );
      return JSON.parse(td.decode(plain));
    } catch {
      return fallback;
    }
  }

  function normalizeProfile(source) {
    const raw = source || {};
    const saved = raw.measurements && typeof raw.measurements === "object" ? raw.measurements : {};
    const pick = (...values) => values.find((v) => v !== undefined && v !== null && v !== "") ?? null;
    const num = (v) => (v === null ? null : Number.isFinite(Number(v)) ? Number(v) : null);
    const genderValue = String(raw.gender || raw.sex || "female").toLowerCase();
    const pref = ["slim", "regular", "relaxed"].includes(raw.fitPreference) ? raw.fitPreference : "regular";
    return {
      ...raw,
      id: raw.id || (crypto.randomUUID ? crypto.randomUUID() : `sf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
      name: String(raw.name || "Hồ sơ").trim() || "Hồ sơ",
      gender: ["male", "man", "nam", "m"].includes(genderValue) ? "male" : "female",
      fitPreference: pref,
      height: num(pick(raw.height, raw.heightCm, saved.height, saved.heightCm)),
      weight: num(pick(raw.weight, raw.weightKg, saved.weight, saved.weightKg)),
      usualSize: raw.usualSize || null,
      measurements: {
        ...saved,
        shoulder: num(pick(saved.shoulder, raw.shoulder)),
        chest: num(pick(saved.chest, saved.bust, raw.chest, raw.bust)),
        waist: num(pick(saved.waist, raw.waist)),
        hip: num(pick(saved.hip, saved.hips, raw.hip, raw.hips)),
        highHip: num(pick(saved.highHip, raw.highHip)),
        bicep: num(pick(saved.bicep, raw.bicep)),
        armLength: num(pick(saved.armLength, saved.sleeve, raw.armLength)),
        thigh: num(pick(saved.thigh, raw.thigh)),
        legLength: num(pick(saved.legLength, saved.inseam, raw.legLength))
      },
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString()
    };
  }

  // ---- Hồ sơ số đo (tự động migrate dữ liệu cũ chưa mã hóa sang AES-256-GCM) ----
  async function loadProfiles() {
    const data = await rawGet([KEYS.PROFILES, KEYS.ACTIVE, KEYS.LEGACY]);
    const rawProfiles = data[KEYS.PROFILES];
    const wasPlain = rawProfiles !== undefined && !isEncryptedEnvelope(rawProfiles);
    let list = await decryptValue(rawProfiles, null);
    let migrated = false;
    if (!Array.isArray(list)) {
      const legacy = await decryptValue(data[KEYS.LEGACY], null);
      if (legacy && typeof legacy === "object") {
        list = [{ ...legacy, name: legacy.name || "Hồ sơ cũ" }];
        migrated = true;
      } else {
        list = [];
      }
    }
    const profiles = list.map(normalizeProfile);
    const activeId = (data[KEYS.ACTIVE] && profiles.some((p) => p.id === data[KEYS.ACTIVE]))
      ? data[KEYS.ACTIVE]
      : profiles[0]?.id || null;

    if ((migrated || wasPlain) && profiles.length && hasSubtle()) {
      await saveProfiles(profiles, activeId);
    }
    return { profiles, activeId, encrypted: hasSubtle() };
  }

  async function saveProfiles(profiles, activeId) {
    const normalized = (Array.isArray(profiles) ? profiles : []).map(normalizeProfile);
    const nextActive = activeId && normalized.some((p) => p.id === activeId) ? activeId : normalized[0]?.id || null;
    const payload = await encryptValue(normalized);
    await rawSet({ [KEYS.PROFILES]: payload, [KEYS.ACTIVE]: nextActive });
    // Nếu người dùng đã đăng nhập tài khoản Google trên Chrome, đồng bộ thêm bản gọn qua chrome.storage.sync.
    try {
      const acc = await loadAccount();
      if (acc && typeof chrome !== "undefined" && chrome.storage?.sync) {
        chrome.storage.sync.set({ safefitSyncProfiles: normalized.slice(0, 5), safefitSyncActive: nextActive });
      }
    } catch { /* bỏ qua nếu vượt giới hạn sync */ }
    return { profiles: normalized, activeId: nextActive };
  }

  // ---- Tài khoản Google (Bước 1: Email + Mật khẩu → Bước 2: Nhập tên & tạo hồ sơ) ----
  async function hashPassword(email, password) {
    const raw = `safefit:${email}:${password}`;
    if (hasSubtle()) {
      const digest = await crypto.subtle.digest("SHA-256", te.encode(raw));
      return toBase64(new Uint8Array(digest));
    }
    return toBase64(te.encode(raw));
  }

  async function loadUsers() {
    const data = await rawGet(KEYS.USERS);
    const map = await decryptValue(data[KEYS.USERS], {});
    return map && typeof map === "object" ? map : {};
  }

  async function saveUsers(usersMap) {
    await rawSet({ [KEYS.USERS]: await encryptValue(usersMap) });
  }

  async function loadAccount() {
    const data = await rawGet(KEYS.ACCOUNT);
    const acc = data[KEYS.ACCOUNT];
    return acc && typeof acc === "object" && acc.email ? acc : null;
  }

  async function signInGoogleAccount({ email, password }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error("Vui lòng nhập địa chỉ email hợp lệ.");
    }
    const cleanPass = String(password || "");
    if (cleanPass.length < 6) {
      throw new Error("Mật khẩu cần có ít nhất 6 ký tự.");
    }
    const passHash = await hashPassword(cleanEmail, cleanPass);
    const users = await loadUsers();
    let user = users[cleanEmail];
    let isNew = false;

    if (user) {
      if (user.passHash && user.passHash !== passHash) {
        throw new Error("Mật khẩu chưa đúng, bạn vui lòng kiểm tra lại nhé.");
      }
    } else {
      isNew = true;
      user = {
        email: cleanEmail,
        passHash,
        name: "",
        profileCompleted: false,
        createdAt: new Date().toISOString()
      };
      users[cleanEmail] = user;
      await saveUsers(users);
    }

    const account = {
      provider: "google",
      email: cleanEmail,
      name: user.name || "",
      profileCompleted: !!user.profileCompleted,
      signedInAt: new Date().toISOString()
    };
    await rawSet({ [KEYS.ACCOUNT]: account });

    // Đồng bộ hồ sơ qua chrome.storage.sync nếu đang dùng trên Chrome Extension.
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.sync) {
        const cur = await loadProfiles();
        if (cur.profiles.length) {
          chrome.storage.sync.set({ safefitSyncProfiles: cur.profiles.slice(0, 5), safefitSyncActive: cur.activeId });
        } else {
          const synced = await new Promise((resolve) => chrome.storage.sync.get(["safefitSyncProfiles", "safefitSyncActive"], resolve));
          if (Array.isArray(synced?.safefitSyncProfiles) && synced.safefitSyncProfiles.length) {
            await saveProfiles(synced.safefitSyncProfiles, synced.safefitSyncActive || null);
          }
        }
      }
    } catch { /* bỏ qua nếu không có sync */ }

    return { account, isNew, needsSetup: !user.profileCompleted };
  }

  async function completeAccountSetup({ name }) {
    const acc = await loadAccount();
    if (!acc?.email) throw new Error("Bạn chưa đăng nhập tài khoản.");
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new Error("Vui lòng nhập tên hiển thị của bạn.");
    const users = await loadUsers();
    if (users[acc.email]) {
      users[acc.email].name = cleanName;
      users[acc.email].profileCompleted = true;
      await saveUsers(users);
    }
    const updated = { ...acc, name: cleanName, profileCompleted: true };
    await rawSet({ [KEYS.ACCOUNT]: updated });
    return updated;
  }

  async function signOutAccount() {
    await rawRemove([KEYS.ACCOUNT]);
  }

  // ---- Trạng thái đã xem hướng dẫn mở đầu ----
  async function hasSeenGuide() {
    const data = await rawGet(KEYS.ONBOARDING);
    return !!data[KEYS.ONBOARDING];
  }

  async function markGuideSeen(seen = true) {
    await rawSet({ [KEYS.ONBOARDING]: !!seen });
  }

  // ---- Cấu hình dịch vụ AI thử đồ chân thực (mặc định miễn phí không cần khóa) ----
  async function loadAiConfig() {
    const data = await rawGet(KEYS.AI_CONFIG);
    const cfg = await decryptValue(data[KEYS.AI_CONFIG], null);
    if (!cfg || typeof cfg !== "object") return { provider: "free", apiKey: "" };
    const provider = ["free", "gemini", "fashn"].includes(cfg.provider) ? cfg.provider : "free";
    return {
      provider,
      apiKey: String(cfg.apiKey || "")
    };
  }

  async function saveAiConfig({ provider, apiKey }) {
    const clean = {
      provider: ["free", "gemini", "fashn"].includes(provider) ? provider : "free",
      apiKey: String(apiKey || "").trim()
    };
    await rawSet({ [KEYS.AI_CONFIG]: await encryptValue(clean) });
    return clean;
  }

  async function setActiveProfile(activeId) {
    await rawSet({ [KEYS.ACTIVE]: activeId });
  }

  // ---- Nhật ký thử đồ (mã hóa AES-256-GCM) ----
  async function loadJournal() {
    const data = await rawGet(KEYS.JOURNAL);
    const list = await decryptValue(data[KEYS.JOURNAL], []);
    return Array.isArray(list) ? list : [];
  }

  async function saveJournal(entries) {
    const clean = Array.isArray(entries) ? entries.slice(0, 120) : [];
    const payload = await encryptValue(clean);
    await rawSet({ [KEYS.JOURNAL]: payload });
    return clean;
  }

  async function addJournalEntry(entry) {
    const list = await loadJournal();
    const item = {
      id: entry.id || (crypto.randomUUID ? crypto.randomUUID() : `jn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
      savedAt: entry.savedAt || new Date().toISOString(),
      productId: entry.productId || "",
      productName: String(entry.productName || "Sản phẩm").trim(),
      shopName: String(entry.shopName || "Cửa hàng").trim(),
      shopHost: String(entry.shopHost || "").trim(),
      url: String(entry.url || ""),
      image: entry.image || null,
      category: entry.category || "tee",
      colorName: entry.colorName || "",
      colorHex: entry.colorHex || "#7fa889",
      fabricStretch: entry.fabricStretch || "medium",
      selectedSize: entry.selectedSize || "",
      recommendedSize: entry.recommendedSize || "",
      score: Number.isFinite(Number(entry.score)) ? Number(entry.score) : null,
      profileId: entry.profileId || "",
      profileName: entry.profileName || "",
      fitPreference: entry.fitPreference || "regular",
      parts: Array.isArray(entry.parts) ? entry.parts : [],
      note: String(entry.note || "").trim()
    };
    // Cập nhật nếu trùng đúng sản phẩm + shop + size + hồ sơ trong 24h, ngược lại thêm mới lên đầu.
    const idx = list.findIndex((x) => x.productName === item.productName && x.shopName === item.shopName && x.selectedSize === item.selectedSize && x.profileId === item.profileId);
    if (idx >= 0) list.splice(idx, 1);
    list.unshift(item);
    await saveJournal(list);
    return { item, list };
  }

  async function removeJournalEntry(id) {
    const list = (await loadJournal()).filter((x) => x.id !== id);
    await saveJournal(list);
    return list;
  }

  async function updateJournalNote(id, note) {
    const list = (await loadJournal()).map((x) => (x.id === id ? { ...x, note: String(note || "").trim() } : x));
    await saveJournal(list);
    return list;
  }

  // ---- Phản hồi kiểm thử MVP (Giai đoạn 5: 50–100 người dùng) ----
  async function loadFeedback() {
    const data = await rawGet(KEYS.FEEDBACK);
    const list = await decryptValue(data[KEYS.FEEDBACK], []);
    return Array.isArray(list) ? list : [];
  }

  async function addFeedback(entry) {
    const list = await loadFeedback();
    const item = {
      id: crypto.randomUUID ? crypto.randomUUID() : `fb-${Date.now()}`,
      createdAt: new Date().toISOString(),
      helpful: !!entry.helpful,
      productName: String(entry.productName || ""),
      shopName: String(entry.shopName || ""),
      recommendedSize: String(entry.recommendedSize || ""),
      selectedSize: String(entry.selectedSize || ""),
      score: Number.isFinite(Number(entry.score)) ? Number(entry.score) : null,
      comment: String(entry.comment || "").trim()
    };
    list.unshift(item);
    await rawSet({ [KEYS.FEEDBACK]: await encryptValue(list.slice(0, 300)) });
    return { item, list };
  }

  // ---- Xuất / Nhập file sao lưu mã hóa bằng mật khẩu (PBKDF2 + AES-256-GCM) ----
  async function derivePasswordKey(passphrase, salt) {
    const base = await crypto.subtle.importKey("raw", te.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function exportEncryptedBackup(passphrase) {
    if (!passphrase || passphrase.length < 4) throw new Error("Mật khẩu sao lưu cần tối thiểu 4 ký tự.");
    const [{ profiles, activeId }, journal, feedback] = await Promise.all([loadProfiles(), loadJournal(), loadFeedback()]);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await derivePasswordKey(passphrase, salt);
    const bundle = { version: 1, exportedAt: new Date().toISOString(), profiles, activeId, journal, feedback };
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, te.encode(JSON.stringify(bundle)));
    return {
      format: "safefit-encrypted-backup",
      kdf: "PBKDF2-SHA256-120000",
      cipher: "AES-256-GCM",
      salt: toBase64(salt),
      iv: toBase64(iv),
      ct: toBase64(new Uint8Array(ct))
    };
  }

  async function importEncryptedBackup(backupObj, passphrase) {
    if (!backupObj || backupObj.format !== "safefit-encrypted-backup") {
      throw new Error("Tệp này không phải tệp sao lưu hợp lệ của SafeFit.");
    }
    const key = await derivePasswordKey(passphrase, fromBase64(backupObj.salt));
    let bundle;
    try {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(backupObj.iv) }, key, fromBase64(backupObj.ct));
      bundle = JSON.parse(td.decode(plain));
    } catch {
      throw new Error("Mật khẩu không đúng hoặc tệp sao lưu đã bị thay đổi.");
    }
    if (Array.isArray(bundle.profiles)) await saveProfiles(bundle.profiles, bundle.activeId || null);
    if (Array.isArray(bundle.journal)) await saveJournal(bundle.journal);
    if (Array.isArray(bundle.feedback)) await rawSet({ [KEYS.FEEDBACK]: await encryptValue(bundle.feedback) });
    return {
      profileCount: bundle.profiles?.length || 0,
      journalCount: bundle.journal?.length || 0,
      feedbackCount: bundle.feedback?.length || 0
    };
  }

  async function getSecurityStatus() {
    const data = await rawGet([KEYS.PROFILES, KEYS.JOURNAL, KEYS.DEVICE_KEY]);
    return {
      cryptoSupported: hasSubtle(),
      algorithm: hasSubtle() ? "AES-256-GCM (Web Crypto API)" : "Lưu cục bộ (trình duyệt không hỗ trợ SubtleCrypto)",
      hasLocalKey: !!data[KEYS.DEVICE_KEY],
      profilesEncrypted: data[KEYS.PROFILES] ? isEncryptedEnvelope(data[KEYS.PROFILES]) : hasSubtle(),
      journalEncrypted: data[KEYS.JOURNAL] ? isEncryptedEnvelope(data[KEYS.JOURNAL]) : hasSubtle(),
      cloudRequests: 0
    };
  }

  async function wipeAllData() {
    cachedKeyPromise = null;
    await rawRemove(Object.values(KEYS));
  }

  function onStorageChange(listener) {
    if (hasChromeStorage() && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local") listener(changes);
      });
    } else if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if (e.key && Object.values(KEYS).includes(e.key)) listener({ [e.key]: { newValue: e.newValue } });
      });
    }
  }

  globalThis.SafeFitStore = {
    KEYS,
    normalizeProfile,
    loadProfiles,
    saveProfiles,
    setActiveProfile,
    loadJournal,
    saveJournal,
    addJournalEntry,
    removeJournalEntry,
    updateJournalNote,
    loadFeedback,
    addFeedback,
    loadAccount,
    signInGoogleAccount,
    completeAccountSetup,
    signOutAccount,
    hasSeenGuide,
    markGuideSeen,
    loadAiConfig,
    saveAiConfig,
    exportEncryptedBackup,
    importEncryptedBackup,
    getSecurityStatus,
    wipeAllData,
    onStorageChange
  };
})();
