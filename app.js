"use strict";

/*
  حساب و کتاب راننده
  دفتر هر حساب روی دستگاه نگهداری و پس از ذخیره با Supabase همگام می‌شود.
  حالت محلی بدون ورود، فقط روی همین مرورگر ذخیره می‌شود.
*/

let DB_KEY = "driver_account_v2";

const $ = id => document.getElementById(id);

const number = value => {
  const normalized = String(value ?? "")
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const money = value =>
  Math.round(number(value)).toLocaleString("fa-IR");

const formatKm = value =>
  number(value).toLocaleString("fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function formatMoneyInput(input) {
  if (!input) return;
  const raw = String(input.value || "");
  const cursor = input.selectionStart ?? raw.length;
  const digitsBeforeCursor = raw.slice(0, cursor).replace(/[^0-9۰-۹٠-٩]/g, "").length;
  const digits = raw
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/\D/g, "");
  const grouped = digits ? Number(digits).toLocaleString("en-US") : "";
  input.value = grouped;
  let position = 0, counted = 0;
  while (position < grouped.length && counted < digitsBeforeCursor) {
    if (/\d/.test(grouped[position])) counted++;
    position++;
  }
  try { input.setSelectionRange(position, position); } catch (_) {}
}

function bindMoneyInputs() {
  [
    "shiftFuel","shiftGas","shiftOther",
    "dailyIncomeSnapp","dailyIncomeTapsi","dailyIncomeIntercity","dailyIncomeTaxi",
    "dailyIncomeSnappMotor","dailyIncomeTapsiMotor","dailyIncomeDelivery","dailyIncomeOther",
    "dailyIncomeAmount","vehiclePrice","expenseAmount",
    "price1Month","referralValue"
  ].forEach(id => {
    const input = $(id);
    if (!input || input.dataset.moneyFormatBound === "1") return;
    input.dataset.moneyFormatBound = "1";
    input.addEventListener("input", () => formatMoneyInput(input));
    input.addEventListener("blur", () => formatMoneyInput(input));
    formatMoneyInput(input);
  });
}

const today = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const get = type => parts.find(part => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};

function jalaliDateText(value) {
  if (!value) return "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(String(value) + "T12:00:00+03:30")
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const get = type => parts.find(part => part.type === type)?.value || "";
  return `${get("year")}/${String(get("month")).padStart(2,"0")}/${String(get("day")).padStart(2,"0")}`;
}

function gregorianDateFromJalali(value) {
  const normalized = String(value || "")
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .trim();
  if (!normalized) return "";
  const match = normalized.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
  if (!match) return null;
  const wanted = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  if (wanted.month < 1 || wanted.month > 12 || wanted.day < 1 || wanted.day > 31) return null;
  for (let stamp = Date.UTC(wanted.year + 621, 0, 1); stamp < Date.UTC(wanted.year + 623, 0, 1); stamp += 86400000) {
    const candidate = new Date(stamp + 9 * 3600000);
    const parts = jalaliParts(candidate);
    if (parts.year === wanted.year && parts.month === wanted.month && parts.day === wanted.day) {
      const date = new Date(stamp);
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,"0")}-${String(date.getUTCDate()).padStart(2,"0")}`;
    }
  }
  return null;
}

const makeId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const defaultDB = () => ({
  drivers: [],
  vehicles: [],
  shifts: [],
  dailyIncomes: [],
  expenses: [],
  settings: {
    serviceCatalog: null,
    price1Month: 30000,
    trialDays: 3,
    referralCode: "",
    referralType: "percent",
    referralValue: 10,
    referralCount: 10
  },
  activeShift: null
});

let db = defaultDB();
let gpsWatch = null;
let gpsLastPoint = null;
let gpsDistance = 0;
let movingSeconds = 0;
let lastMovementTime = null;
let timerInterval = null;
let editingDriverId = null;
let editingVehicleId = null;
let editingExpenseId = null;
let adminAccountRequestId = 0;
let adminSearchDebounce = null;

function loadDB() {
  try {
    const saved = JSON.parse(localStorage.getItem(DB_KEY));
    if (!saved || typeof saved !== "object") return defaultDB();

    const base = defaultDB();

    return {
      ...base,
      ...saved,
      drivers: Array.isArray(saved.drivers) ? saved.drivers : [],
      vehicles: Array.isArray(saved.vehicles) ? saved.vehicles : [],
      shifts: Array.isArray(saved.shifts) ? saved.shifts : [],
      dailyIncomes: Array.isArray(saved.dailyIncomes) ? saved.dailyIncomes : [],
      expenses: Array.isArray(saved.expenses) ? saved.expenses : [],
      settings: { ...base.settings, ...(saved.settings || {}) }
    };
  } catch (error) {
    return defaultDB();
  }
}

function saveDB() {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    const user = window.driverLedgerUser;
    if (user?.id && !user.isLocal && !window.driverLedgerCloudReadOnly) {
      window.driverLedgerCloudSync?.schedule(user.id, db);
    }
    return true;
  } catch (error) {
    showMessage("ذخیره اطلاعات انجام نشد. فضای مرورگر را بررسی کنید.");
    return false;
  }
}

function showMessage(message) {
  const box = $("appMessage");
  if (!box) {
    alert(message);
    return;
  }

  box.textContent = message;
  box.style.display = "block";

  clearTimeout(showMessage.timer);
  showMessage.timer = setTimeout(() => {
    box.style.display = "none";
  }, 3000);
}

function formatDate(value) {
  if (!value) return "ثبت نشده";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "ثبت نشده";

  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "long",
    timeZone: "Asia/Tehran"
  }).format(date);
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(number(seconds)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);

  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getDriver(id) {
  return db.drivers.find(item => item.id === id);
}

function getVehicle(id) {
  return db.vehicles.find(item => item.id === id);
}

function fillSelect(id, items, firstLabel, labelFunction) {
  const select = $(id);
  if (!select) return;

  const previous = select.value;

  select.innerHTML =
    `<option value="">${escapeHTML(firstLabel)}</option>` +
    items.map(item =>
      `<option value="${escapeHTML(item.id)}">${escapeHTML(labelFunction(item))}</option>`
    ).join("");

  if (items.some(item => item.id === previous)) {
    select.value = previous;
  }
}

const SHIFT_SERVICE_OPTIONS = {
  car: [
    ["snapp", "اسنپ خودرو"],
    ["tapsi", "تپسی خودرو"],
    ["intercity", "مسافر بین‌راهی / خارج شهر"],
    ["taxi", "تاکسی شهری"],
    ["personal", "فعالیت شخصی / سایر"]
  ],
  motorcycle: [
    ["snapp_motor", "اسنپ موتوری"],
    ["tapsi_motor", "تپسی موتوری"],
    ["delivery", "پیک موتوری"]
  ]
};

const BUILT_IN_VEHICLE_MODELS = {
  car: ["پراید ۱۳۱","پراید ۱۳۲","پراید ۱۱۱","پراید دوگانه‌سوز","پژو ۴۰۵ GLX","پژو ۴۰۵ دوگانه‌سوز","پژو RD","پژو ۲۰۶ تیپ ۱","پژو ۲۰۶ تیپ ۲","پژو ۲۰۶ تیپ ۳","پژو ۲۰۶ تیپ ۴","پژو ۲۰۶ تیپ ۵","پژو ۲۰۶ TU5","پژو ۲۰۷","سمند ساده","سمند LX","سمند EF7","سورن پلاس","کوییک","ساینا","شاهین","تیبا","رانا"],
  motorcycle: ["موتورسیکلت","هوندا","طرح هوندا","باجاج","پالس","آپریلیا","TVS","وسپا","کویر","بنلی","یاماها","سایر موتورسیکلت‌ها"]
};

function getVehicleModelCatalog(type) {
  if (!db.settings.vehicleModels || typeof db.settings.vehicleModels !== "object") db.settings.vehicleModels = {};
  if (!Array.isArray(db.settings.vehicleModels[type])) db.settings.vehicleModels[type] = [...(BUILT_IN_VEHICLE_MODELS[type] || [])];
  return db.settings.vehicleModels[type];
}

function refreshVehicleModelOptions(preferred = "") {
  const type = $("vehicleType")?.value || "car";
  const select = $("vehicleModel");
  if (!select) return;
  const models = getVehicleModelCatalog(type);
  select.innerHTML = '<option value="">انتخاب مدل</option>' +
    models.map(model => '<option value="' + escapeHTML(model) + '">' + escapeHTML(model) + '</option>').join("");
  if (preferred && !models.includes(preferred)) {
    select.insertAdjacentHTML("beforeend", '<option value="' + escapeHTML(preferred) + '">' + escapeHTML(preferred) + '</option>');
  }
  select.value = preferred && Array.from(select.options).some(option => option.value === preferred) ? preferred : "";
}

function updateShiftVehicleOptions() {
  const type = $("shiftVehicleType")?.value || "car";
  const driverId = $("shiftDriver")?.value || "";
  const available = db.vehicles.filter(vehicle =>
    vehicle.type === type && (!driverId || vehicle.ownerId === driverId)
  );
  fillSelect("shiftVehicle", available, available.length ? "انتخاب وسیله" : "برای این نوع وسیله، وسیله‌ای ثبت نشده", x => x.model);
  updateShiftServiceOptions();
}

function defaultServiceCatalog() {
  return Object.entries(SHIFT_SERVICE_OPTIONS).flatMap(([type, items]) =>
    items.map(([id, name]) => ({ id, type, name, enabled: true, builtIn: true }))
  );
}

function canonicalServiceId(id, name = "", type = "car") {
  const key = String(id || "").toLowerCase();
  const label = String(name || "").replace(/[\u200c\s]/g, "");
  if (type === "motorcycle") {
    if (/snapp_motor|اسنپموتوری/.test(key + label)) return "snapp_motor";
    if (/tapsi_motor|تپسی‌?موتوری/.test(key + label)) return "tapsi_motor";
    if (/delivery|پیکموتوری|پیک/.test(key + label)) return "delivery";
    return id;
  }
  if (/^snapp$|snapp_car|اسنپ/.test(key + label)) return "snapp";
  if (/^tapsi$|tapsi_car|تپسی/.test(key + label)) return "tapsi";
  if (/^intercity$|inter_city|passenger|بین.?راه|خارج.?شهر/.test(key + label)) return "intercity";
  if (/^taxi$|taxi_city|تاکسی/.test(key + label)) return "taxi";
  if (/^personal$|شخصی|سایر/.test(key + label)) return "personal";
  return id;
}

function getServiceCatalog() {
  if (!Array.isArray(db.settings.serviceCatalog)) {
    db.settings.serviceCatalog = defaultServiceCatalog();
  } else {
    // Add newly supported built-in motorcycle services to existing users without
    // overwriting their custom services or enabled/disabled choices.
    for (const [id, name] of [
      ["snapp_motor", "اسنپ موتوری"],
      ["tapsi_motor", "تپسی موتوری"],
      ["delivery", "پیک موتوری"]
    ]) {
      if (!db.settings.serviceCatalog.some(item => item.id === id && item.type === "motorcycle")) {
        db.settings.serviceCatalog.push({ id, type: "motorcycle", name, enabled: true, builtIn: true });
      }
    }
  }
  // Normalize service IDs saved by older releases so their income fields match.
  db.settings.serviceCatalog.forEach(item => {
    item.id = canonicalServiceId(item.id, item.name, item.type || "car");
    // Migrate the old enabled checkbox state into the new active selection once.
    if (typeof item.selected !== "boolean") item.selected = item.enabled !== false;
  });
  return db.settings.serviceCatalog;
}

function getEnabledServices(type) {
  // The manager checkboxes are the driver's active-service selection for this vehicle type.
  return getServiceCatalog().filter(item => item.type === type && item.selected !== false);
}

function updateShiftServiceOptions() {
  const serviceSelect = $("shiftService");
  if (!serviceSelect) return;
  const vehicle = getVehicle($("shiftVehicle")?.value);
  const type = vehicle?.type || $("shiftVehicleType")?.value || "car";
  const options = getEnabledServices(type);
  // Only checked services are selected. An unchecked service must not activate its income field.
  serviceSelect.innerHTML = options.map(item =>
    `<option value="${escapeHTML(item.id)}" selected>${escapeHTML(item.name)}</option>`
  ).join("");
  renderServiceCatalog();
  updateDailyIncomeServiceFields();
}

function renderServiceCatalog() {
  const list = $("serviceCatalogList");
  if (!list) return;
  const type = $("serviceCatalogType")?.value || $("shiftVehicleType")?.value || "car";
  const items = getServiceCatalog().filter(item => item.type === type);
  list.innerHTML = items.map(item => `
    <label class="service-option-row">
      <input type="checkbox" data-service-toggle="${escapeHTML(item.id)}" ${item.selected !== false ? "checked" : ""}>
      <span>${escapeHTML(item.name)}</span>
      ${item.builtIn ? '<small>پیش‌فرض</small>' : `<button type="button" class="danger-btn" data-service-delete="${escapeHTML(item.id)}">حذف</button>`}
    </label>
  `).join("") || '<p class="empty-state">سرویسی ثبت نشده است.</p>';
}

function addCustomService() {
  const type = $("serviceCatalogType")?.value || "car";
  const input = $("newServiceName");
  const name = String(input?.value || "").trim();
  if (name.length < 2) return showMessage("نام سرویس جدید را وارد کن.");
  const catalog = getServiceCatalog();
  if (catalog.some(item => item.type === type && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    return showMessage("این سرویس قبلاً در فهرست وجود دارد.");
  }
  catalog.push({ id: "custom_" + makeId(), type, name, enabled: true, builtIn: false });
  if (input) input.value = "";
  saveDB();
  updateShiftServiceOptions();
  showMessage("سرویس جدید اضافه شد.");
}

function toggleService(id, selected) {
  const item = getServiceCatalog().find(service => service.id === id);
  if (!item) return;
  // This checkbox selects which income field is active; it does not delete or disable the service.
  item.selected = !!selected;
  saveDB();
  updateShiftServiceOptions();
}

function deleteCustomService(id) {
  const item = getServiceCatalog().find(service => service.id === id);
  if (!item || item.builtIn) return;
  if (!confirm("این سرویس از فهرست انتخاب حذف شود؟ سوابق شیفت‌های قبلی باقی می‌ماند.")) return;
  db.settings.serviceCatalog = getServiceCatalog().filter(service => service.id !== id);
  saveDB();
  updateShiftServiceOptions();
  showMessage("سرویس از فهرست حذف شد؛ سوابق قبلی باقی است.");
}

function getVisibleDrivers() {
  if (isAdminUser() || !window.driverLedgerUser || window.driverLedgerUser.isLocal) return db.drivers;
  const userId = window.driverLedgerUser.id;
  return db.drivers.filter(driver => driver.authUserId === userId || driver.id === userId);
}

function refreshSelects() {
  const visibleDrivers = getVisibleDrivers();
  fillSelect("shiftDriver", visibleDrivers, "انتخاب راننده", x => x.name);
  fillSelect("vehicleOwner", visibleDrivers, "انتخاب راننده", x => x.name);
  fillSelect("expenseDriver", visibleDrivers, "انتخاب راننده", x => x.name);
  fillSelect("reportDriver", visibleDrivers, isAdminUser() ? "همه راننده‌ها" : "راننده من", x => x.name);

  updateShiftVehicleOptions();
  fillSelect("dailyIncomeDriver", visibleDrivers, "انتخاب راننده", x => x.name);
  if (!isAdminUser() && window.driverLedgerUser && !window.driverLedgerUser.isLocal) {
    const ownId = visibleDrivers[0]?.id || window.driverLedgerUser.id;
    ["shiftDriver", "vehicleOwner", "expenseDriver", "reportDriver", "dailyIncomeDriver"].forEach(id => {
      const field = $(id);
      if (field) { field.value = ownId; field.disabled = true; }
    });
  }
  fillSelect("dailyIncomeVehicle", db.vehicles, "همه وسایل", x => x.model);
  fillSelect("expenseVehicle", db.vehicles, "انتخاب وسیله", x => x.model);
  fillSelect("reportVehicle", db.vehicles, "همه وسایل", x => x.model);
  updateShiftServiceOptions();
}

function isAdminUser() {
  const user = window.driverLedgerUser;
  return !!user && !user.isLocal &&
    user.app_metadata?.role === "admin";
}

function applyRoleVisibility() {
  const admin = isAdminUser();
  const adminButton = document.querySelector('.nav-btn[data-page="admin"]');
  if (adminButton) adminButton.hidden = !admin;
  // Hide every admin-only control for all driver accounts, including the
  // broadcast composer inside the shared support page.
  document.querySelectorAll(".admin-only").forEach(element => {
    element.hidden = !admin;
  });
  const driverButton = document.querySelector('.nav-btn[data-page="drivers"]');
  if (driverButton) driverButton.hidden = false;
  if (!admin && document.getElementById("page-admin")?.classList.contains("active")) {
    showPage("home");
  }
}

function showPage(name) {
  if (name === "admin" && !isAdminUser()) {
    showMessage("دسترسی مدیریت فقط برای حساب مدیر تأییدشده فعال است.");
    name = "home";
  }

  document.querySelectorAll(".page").forEach(page => {
    page.classList.toggle("active", page.id === "page-" + name);
  });

  document.querySelectorAll(".nav-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.page === name);
  });

  if (name === "home") renderHome();
  if (name === "drivers") renderDrivers();
  if (name === "vehicles") renderVehicles();
  if (name === "expenses") renderExpenses();
  if (name === "reports") runReport();
  if (name === "admin") renderAdmin();
}

function bindNavigation() {
  const helpButton = $("appHelpBtn");
  const helpPanel = $("appHelpPanel");
  const closeHelp = $("closeAppHelpBtn");
  const toggleHelp = (open) => {
    if (helpPanel) helpPanel.hidden = !open;
    if (helpButton) helpButton.setAttribute("aria-expanded", String(open));
    if (open) helpPanel?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  helpButton?.addEventListener("click", () => toggleHelp(helpPanel?.hidden !== false));
  closeHelp?.addEventListener("click", () => toggleHelp(false));
  document.querySelectorAll(".nav-btn").forEach(button => {
    button.addEventListener("click", () => showPage(button.dataset.page));
  });

  document.querySelectorAll("[data-goto]").forEach(button => {
    button.addEventListener("click", () => showPage(button.dataset.goto));
  });
}

/* راننده‌ها */

function saveDriver() {
  if (window.driverLedgerUser && !window.driverLedgerUser.isLocal && !isAdminUser()) {
    showMessage("ثبت یا ویرایش راننده دیگر فقط از طریق مدیر امکان‌پذیر است.");
    return;
  }
  const name = $("driverName").value.trim();
  const mobile = $("driverMobile").value.trim();
  const service = $("driverService").value;

  if (!name) {
    showMessage("نام راننده را وارد کنید.");
    return;
  }

  const duplicate = db.drivers.find(d =>
    d.mobile === mobile && d.id !== editingDriverId
  );

  if (mobile && duplicate) {
    showMessage("این شماره موبایل قبلاً ثبت شده است.");
    return;
  }

  if (editingDriverId) {
    const driver = getDriver(editingDriverId);
    if (driver) Object.assign(driver, { name, mobile, service });
    showMessage("اطلاعات راننده ویرایش شد.");
  } else {
    const trialDays = Math.max(0, Math.floor(number(db.settings.trialDays)));
    const trialStartedAt = new Date().toISOString();
    const trialEndsAt = new Date(Date.now() + trialDays * 86400000).toISOString();

    db.drivers.push({
      id: makeId(),
      name,
      mobile,
      service,
      createdAt: trialStartedAt,
      freeAccess: trialDays > 0,
      trialDaysAtStart: trialDays,
      trialStartedAt,
      trialEndsAt: trialDays > 0 ? trialEndsAt : null,
      subscriptionEnd: trialDays > 0 ? trialEndsAt : null
    });
    showMessage("راننده ثبت شد.");
  }

  const editedOwnDriver = editingDriverId
    ? db.drivers.find(driver =>
        driver.id === editingDriverId &&
        driver.authUserId === window.driverLedgerUser?.id
      )
    : null;
  if (editedOwnDriver) {
    window.driverLedgerProfile?.updateName(name).catch(error => {
      console.error("Driver profile name update failed", error);
      showMessage("نام در دفتر ثبت شد، اما همگام‌سازی نام حساب انجام نشد.");
    });
  }

  saveDB();
  clearDriverForm();
  refreshSelects();
  renderDrivers();
  renderHome();
}

function clearDriverForm() {
  editingDriverId = null;
  $("driverId").value = "";
  $("driverName").value = "";
  $("driverMobile").value = "";
  $("driverService").value = "snapp";
}

function renderDrivers() {
  const list = $("driverList");
  if (!list) return;

  const search = ($("driverSearch")?.value || "").trim();
  const drivers = getVisibleDrivers().filter(driver =>
    String(driver.name || "").includes(search) ||
    String(driver.mobile || "").includes(search)
  );
  const canManageDrivers = isAdminUser() || !window.driverLedgerUser || window.driverLedgerUser.isLocal;

  if (!drivers.length) {
    list.innerHTML = '<p class="empty-state">اطلاعات راننده ثبت نشده است.</p>';
    return;
  }

  list.innerHTML = drivers.map(driver => `
    <div class="item-card">
      <strong>${escapeHTML(driver.name || "راننده")}</strong>
      <p>موبایل: ${escapeHTML(driver.mobile || "ثبت نشده")}</p>
      <p>فعالیت: ${escapeHTML(driver.service || "ثبت نشده")}</p>
      ${canManageDrivers ? `
        <button class="secondary-btn" data-edit-driver="${driver.id}">ویرایش</button>
        <button class="danger-btn" data-delete-driver="${driver.id}">حذف</button>
      ` : '<p class="muted">این حساب فقط اطلاعات خودش را مشاهده می‌کند. سوابق کاری در بخش گزارش‌ها قرار دارد.</p>'}
    </div>
  `).join("");
}

function editDriver(id) {
  if (window.driverLedgerUser && !window.driverLedgerUser.isLocal && !isAdminUser()) return;
  const driver = getDriver(id);
  if (!driver) return;

  editingDriverId = id;
  $("driverId").value = id;
  $("driverName").value = driver.name;
  $("driverMobile").value = driver.mobile;
  $("driverService").value = driver.service || "snapp";

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteDriver(id) {
  if (window.driverLedgerUser && !window.driverLedgerUser.isLocal && !isAdminUser()) return;
  const driver = getDriver(id);
  if (!driver) return;

  if (!confirm("راننده حذف شود؟ سوابق قبلی او باقی می‌ماند.")) return;

  db.drivers = db.drivers.filter(x => x.id !== id);
  saveDB();
  refreshSelects();
  renderDrivers();
  renderHome();
  showMessage("راننده حذف شد.");
}

/* وسایل نقلیه */

function getCurrentPersianYear() {
  const part = new Intl.DateTimeFormat("en-US-u-ca-persian", {
    timeZone: "Asia/Tehran", year: "numeric"
  }).formatToParts(new Date()).find(x => x.type === "year");
  return Number(part?.value || new Date().getFullYear());
}

function estimateVehicleWear(price, type, year, model = "") {
  const value = number(price);
  const made = Number(year);
  if (!value) return 0;
  const currentYear = getCurrentPersianYear();
  const age = Number.isFinite(made) && made >= 1300 && made <= 1499
    ? Math.max(0, currentYear - made)
    : Number.isFinite(made) && made >= 1900 && made <= 2100
      ? Math.max(0, new Date().getFullYear() - made) : 5;
  const motorcycle = type === "motorcycle";
  const annualRate = Math.min(motorcycle ? 0.28 : 0.22,
    (motorcycle ? 0.14 : 0.10) + age * (motorcycle ? 0.005 : 0.004));
  const annualKm = motorcycle ? 18000 : 30000;
  const modelText = String(model || "").toLowerCase().replace(/[ي]/g, "ی");
  let modelFactor = motorcycle ? 1.12 : 1.0;
  if (/پراید|pride/.test(modelText)) modelFactor = 1.08;
  else if (/۴۰۵|405|rd/.test(modelText)) modelFactor = 1.10;
  else if (/۲۰۶|206|۲۰۷|207/.test(modelText)) modelFactor = 0.97;
  else if (/سمند|soren|سورن/.test(modelText)) modelFactor = 1.04;
  else if (/کوییک|quick|ساینا|saina/.test(modelText)) modelFactor = 0.94;
  return Math.round(value * annualRate * modelFactor / annualKm);
}

function getShiftDepreciation(shift) {
  if (!shift) return 0;
  const distance = number(shift.distance);
  if (!distance) return 0;
  const savedAmount = number(shift.depreciation);
  if (savedAmount > 0) return savedAmount;

  const vehicle = getVehicle(shift.vehicleId);
  const price = number(shift.startPrice) || number(vehicle?.price);
  const type = shift.vehicleType || vehicle?.type || "car";
  const year = shift.vehicleYear || vehicle?.year || 0;
  const model = shift.vehicleModel || vehicle?.model || "";
  const perKm = number(shift.wearSnapshot) ||
    estimateVehicleWear(price, type, year, model);
  return Math.round(distance * perKm);
}

function saveVehicle() {
  const ownerId = $("vehicleOwner").value;
  const type = $("vehicleType").value;
  const model = $("vehicleCustomModel").value.trim() ||
    $("vehicleModel").value;

  const fuel = $("vehicleFuel").value;
  if ($("vehicleCustomModel").value.trim()) {
    const models = getVehicleModelCatalog(type);
    if (!models.some(item => item.toLocaleLowerCase() === model.toLocaleLowerCase())) models.push(model);
  }
  const price = number($("vehiclePrice").value);
  const year = number($("vehicleYear").value);
  const wear = estimateVehicleWear(price, type, year, model);
  const consumption = number($("vehicleConsumption").value);
  const startKm = number($("vehicleStartKm").value);

  if (!model) {
    showMessage("مدل وسیله را انتخاب کنید.");
    return;
  }

  if (!price) {
    showMessage("قیمت وسیله را وارد کنید.");
    return;
  }

  const vehicle = editingVehicleId
    ? getVehicle(editingVehicleId)
    : null;

  if (vehicle) {
    if (vehicle.price !== price) {
      vehicle.priceHistory = vehicle.priceHistory || [];
      vehicle.priceHistory.push({
        price,
        date: new Date().toISOString()
      });
    }

    Object.assign(vehicle, {
      ownerId, type, model, fuel, price, year, wear, consumption
    });

    showMessage("وسیله ویرایش شد.");
  } else {
    db.vehicles.push({
      id: makeId(),
      ownerId,
      type,
      model,
      fuel,
      price,
      year,
      wear,
      consumption,
      startKm,
      priceHistory: [{
        price,
        date: new Date().toISOString()
      }],
      createdAt: new Date().toISOString()
    });

    showMessage("وسیله ثبت شد.");
  }

  saveDB();
  clearVehicleForm();
  refreshSelects();
  renderVehicles();
}

function clearVehicleForm() {
  editingVehicleId = null;
  $("vehicleId").value = "";
  $("vehicleOwner").value = "";
  $("vehicleType").value = "car";
  refreshVehicleModelOptions();
  $("vehicleModel").value = "";
  $("vehicleCustomModel").value = "";
  $("vehicleFuel").value = "gasoline";
  $("vehiclePrice").value = "";
  $("vehicleYear").value = "";
  $("vehicleConsumption").value = "";
  $("vehicleStartKm").value = "";
}

function renderVehicles() {
  const list = $("vehicleList");
  if (!list) return;

  if (!db.vehicles.length) {
    list.innerHTML = '<p class="empty-state">وسیله‌ای ثبت نشده است.</p>';
  } else {
    list.innerHTML = db.vehicles.map(vehicle => {
      const owner = getDriver(vehicle.ownerId);

      return `
        <div class="item-card">
          <strong>${escapeHTML(vehicle.model)}</strong>
          <p>راننده: ${escapeHTML(owner?.name || "نامشخص")}</p>
          <p>نوع: ${vehicle.type === "motorcycle" ? "موتور" : "ماشین"}</p>
          <p>سوخت: ${escapeHTML(vehicle.fuel)}</p>
          <p>قیمت: ${money(vehicle.price)} تومان</p>
          <p>استهلاک تخمینی هر کیلومتر: ${money(estimateVehicleWear(vehicle.price, vehicle.type, vehicle.year || 0, vehicle.model) || vehicle.wear)} تومان</p>
          <button class="secondary-btn" data-update-vehicle-price="${vehicle.id}">ثبت قیمت امروز</button>
          <button class="secondary-btn" data-edit-vehicle="${vehicle.id}">ویرایش</button>
          <button class="danger-btn" data-delete-vehicle="${vehicle.id}">حذف</button>
        </div>
      `;
    }).join("");
  }

  const history = $("vehiclePriceHistory");
  if (history) {
    const rows = db.vehicles.flatMap(vehicle =>
      (vehicle.priceHistory || []).map(item => `
        <p>${escapeHTML(vehicle.model)}:
        ${money(item.price)} تومان - ${formatDate(item.date)}</p>
      `)
    );

    history.innerHTML = rows.length
      ? rows.join("")
      : '<p class="empty-state">تاریخچه‌ای ثبت نشده است.</p>';
  }
}

function updateVehiclePrice(id) {
  const vehicle = getVehicle(id);
  if (!vehicle) return;
  const raw = prompt("قیمت امروز " + vehicle.model + " را به تومان وارد کنید:", String(vehicle.price || ""));
  if (raw === null) return;
  const price = number(String(raw).replace(/[,،\s]/g, ""));
  if (!price) { showMessage("قیمت معتبر وارد کنید."); return; }
  vehicle.priceHistory = Array.isArray(vehicle.priceHistory) ? vehicle.priceHistory : [];
  vehicle.priceHistory.push({price, date:new Date().toISOString()});
  vehicle.price = price;
  vehicle.wear = estimateVehicleWear(price, vehicle.type, vehicle.year || 0, vehicle.model);
  saveDB();
  renderVehicles();
  showMessage("قیمت امروز ثبت شد و تاریخچه قبلی حفظ شد.");
}

function editVehicle(id) {
  const vehicle = getVehicle(id);
  if (!vehicle) return;

  editingVehicleId = id;
  $("vehicleId").value = id;
  $("vehicleOwner").value = vehicle.ownerId || "";
  $("vehicleType").value = vehicle.type;
  refreshVehicleModelOptions(vehicle.model);
  $("vehicleModel").value = vehicle.model;
  $("vehicleCustomModel").value = "";
  $("vehicleFuel").value = vehicle.fuel;
  $("vehiclePrice").value = vehicle.price;
  formatMoneyInput($("vehiclePrice"));
  $("vehicleYear").value = vehicle.year || "";
  $("vehicleConsumption").value = vehicle.consumption;
  $("vehicleStartKm").value = vehicle.startKm || "";

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteVehicle(id) {
  if (!confirm("وسیله حذف شود؟ سوابق شیفت‌ها باقی می‌ماند.")) return;

  db.vehicles = db.vehicles.filter(x => x.id !== id);
  saveDB();
  refreshSelects();
  renderVehicles();
  showMessage("وسیله حذف شد.");
}

/* GPS و شیفت */

function startShift() {
  if (db.activeShift) {
    showMessage("یک شیفت باز دارید. ابتدا آن را پایان دهید.");
    return;
  }
  const driverId = $("shiftDriver").value;
  const vehicleId = $("shiftVehicle").value;

  if (!driverId) {
    showMessage("راننده را انتخاب کنید.");
    return;
  }

  if (!vehicleId) {
    showMessage("وسیله نقلیه را انتخاب کنید.");
    return;
  }

  const vehicle = getVehicle(vehicleId);
  db.activeShift = {
    id: makeId(),
    driverId,
    vehicleId,
    vehicleType: vehicle?.type || $("shiftVehicleType")?.value || "car",
    vehicleModel: vehicle?.model || "",
    vehicleYear: vehicle?.year || 0,
    service: [],
    serviceNames: [],
    serviceName: "شیفت کاری",
    start: new Date().toISOString(),
    startPrice: vehicle?.price || 0,
    wearSnapshot: vehicle ? (estimateVehicleWear(vehicle.price, vehicle.type, vehicle.year || 0, vehicle.model) || number(vehicle.wear)) : 0,
    distance: 0,
    movingSeconds: 0,
    status: "open"
  };

  gpsDistance = 0;
  movingSeconds = 0;
  gpsLastPoint = null;
  lastMovementTime = null;

  if (!saveDB()) {
    db.activeShift = null;
    showMessage("شروع شیفت ذخیره نشد؛ فضای ذخیره‌سازی گوشی را بررسی کنید.");
    return;
  }
  startGPS();
  startTimer();
  renderShiftStatus();
  showMessage("شیفت شروع شد.");
}

function processGPSFix(current, persist = true) {
  if (!db.activeShift) return true;
  if (current.shiftId && current.shiftId !== String(db.activeShift.id)) return true;
  if (!Number.isFinite(current.lat) || !Number.isFinite(current.lon) ||
      current.accuracy > 35 || current.accuracy < 0) return true;
  db.activeShift.routePoints = Array.isArray(db.activeShift.routePoints) ? db.activeShift.routePoints : [];
  // Restore accumulated GPS state after the app/WebView is reopened. Without
  // this, the first new location could reset a previously saved shift distance.
  if (gpsLastPoint === null) {
    gpsDistance = number(db.activeShift.distance);
    movingSeconds = number(db.activeShift.movingSeconds);
    const savedPoint = db.activeShift.routePoints[db.activeShift.routePoints.length - 1];
    if (savedPoint && Number.isFinite(savedPoint.lat) && Number.isFinite(savedPoint.lon) && Number.isFinite(savedPoint.time)) {
      gpsLastPoint = savedPoint;
    }
  }
  const previous = gpsLastPoint;
  if (!db.activeShift.routePoints.length ||
      current.time - db.activeShift.routePoints[db.activeShift.routePoints.length - 1].time >= 15000) {
    db.activeShift.routePoints.push({lat:current.lat,lon:current.lon,time:current.time,accuracy:current.accuracy});
    if (db.activeShift.routePoints.length > 2000) db.activeShift.routePoints.shift();
  }
  if (previous) {
    const meters = distanceBetween(previous.lat,previous.lon,current.lat,current.lon);
    const elapsed = Math.max(0,(current.time-previous.time)/1000);
    const speed = elapsed > 0 ? meters/elapsed : 0;
    // Ignore GPS jitter while stopped: require a meaningful displacement
    // and realistic vehicle speed before adding any distance to the shift.
    const accuracyFloor = Math.max(4, Math.min(12,
      Math.max(number(previous.accuracy), number(current.accuracy)) * 0.35));
    if (elapsed > 0 && elapsed <= 90 && meters >= accuracyFloor &&
        meters <= 1000 && speed >= 1.2 && speed <= 40) {
      gpsDistance += meters/1000;
      movingSeconds += elapsed;
      lastMovementTime = current.time;
      db.activeShift.distance = gpsDistance;
      db.activeShift.movingSeconds = movingSeconds;
    }
  }
  db.activeShift.lastGpsAt = current.time;
  db.activeShift.lastGpsAccuracy = current.accuracy;
  gpsLastPoint = current;
  if (!persist) return true;
  const saved = saveDB();
  renderShiftStatus();
  return saved;
}
function drainNativeGpsQueue() {
  try {
    if (!window.AndroidDriverGps?.peekPoints || !db.activeShift) return true;
    const points = JSON.parse(window.AndroidDriverGps.peekPoints() || "[]");
    let processed = 0;
    for (const point of points) {
      if (processGPSFix(point, false) === false) break;
      processed++;
    }
    // Persist the whole batch once; only acknowledge native points after
    // local storage confirms the updated shift ledger was written.
    if (processed && !saveDB()) return false;
    if (processed) {
      renderShiftStatus();
      if (window.AndroidDriverGps?.ackPoints) window.AndroidDriverGps.ackPoints(processed);
      $("gpsStatus").textContent = "GPS اندروید فعال است؛ " + processed + " موقعیت با موفقیت ذخیره شد.";
    }
    return processed === points.length;
  } catch (error) {
    console.error("Native GPS queue failed", error);
    return false;
  }
}
function startGPS() {
  if (window.AndroidDriverGps?.startTracking && db.activeShift) {
    try {
      window.AndroidDriverGps.startTracking(String(db.activeShift.id));
      $("gpsStatus").textContent = "GPS اندروید فعال است؛ اعلان شیفت نمایش داده می‌شود.";
      drainNativeGpsQueue();
      if (window.nativeGpsPoll) clearInterval(window.nativeGpsPoll);
      window.nativeGpsPoll = setInterval(drainNativeGpsQueue, 4000);
      return;
    } catch (error) { console.error("Native GPS start failed", error); }
  }
  if (!navigator.geolocation) { $("gpsStatus").textContent = "GPS در این مرورگر پشتیبانی نمی‌شود."; return; }
  $("gpsStatus").textContent = "در انتظار اجازه GPS...";
  gpsWatch = navigator.geolocation.watchPosition(position => {
    const c = position.coords;
    processGPSFix({lat:c.latitude,lon:c.longitude,time:position.timestamp,accuracy:c.accuracy});
    $("gpsStatus").textContent = "GPS مرورگر فعال است.";
  }, () => {
    $("gpsStatus").textContent = "GPS در دسترس نیست؛ می‌توانید کیلومتر را دستی وارد کنید.";
  }, {enableHighAccuracy:true,maximumAge:5000,timeout:15000});
}

function distanceBetween(lat1, lon1, lat2, lon2) {
  const rad = value => value * Math.PI / 180;
  const earth = 6371000;

  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) *
    Math.cos(rad(lat2)) *
    Math.sin(dLon / 2) ** 2;

  return earth * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function startTimer() {
  clearInterval(timerInterval);

  timerInterval = setInterval(() => {
    if (!db.activeShift) return;

    const elapsed = Math.floor(
      (Date.now() - new Date(db.activeShift.start).getTime()) / 1000
    );

    $("shiftTimer").textContent =
      "مدت شیفت: " + formatDuration(elapsed);
    renderShiftStatus();
  }, 1000);
}

function renderShiftStatus() {
  const active = db.activeShift;

  $("shiftStatus").textContent = active
    ? "یک شیفت باز دارید."
    : "در حال حاضر شیفت بازی ثبت نشده است.";

  const displayedDistance = active ? number(active.distance) : gpsDistance;
  const displayedMovingSeconds = active ? number(active.movingSeconds) : movingSeconds;
  $("shiftDistance").textContent =
    "مسافت ثبت‌شده: " + displayedDistance.toFixed(2) + " کیلومتر";

  $("waitingTime").textContent =
    "زمان توقف تقریبی: " +
    formatDuration(Math.max(0,
      active
        ? (Date.now() - new Date(active.start).getTime()) / 1000 - displayedMovingSeconds
        : 0
    ));
}

function endShift() {
  if (!db.activeShift) {
    showMessage("شیفت بازی وجود ندارد.");
    return;
  }

  if (window.AndroidDriverGps?.peekPoints && !drainNativeGpsQueue()) {
    showMessage("ذخیره موقعیت‌های GPS کامل نشد؛ شیفت باز ماند تا اطلاعات از بین نرود. دوباره پایان شیفت را بزنید.");
    return;
  }

  const active = db.activeShift;
  const previousEnd = active.end;
  const previousStatus = active.status;
  active.end = new Date().toISOString();
  active.status = "closed";

  const manualKm = number($("shiftManualKm")?.value);
  active.distance = manualKm > 0 ? manualKm : number(active.distance);
  active.movingSeconds = number(active.movingSeconds);
  active.income = 0;
  active.fuel = number($("shiftFuel")?.value);
  active.gas = number($("shiftGas")?.value);
  active.other = number($("shiftOther")?.value);
  active.note = $("shiftNote")?.value.trim() || "";
  active.depreciation = getShiftDepreciation({ ...active, depreciation: 0 });
  active.detailsSaved = true;
  active.costsSaved = true;

  db.shifts.push(active);
  db.activeShift = null;
  if (!saveDB()) {
    db.shifts.pop();
    db.activeShift = active;
    active.end = previousEnd;
    active.status = previousStatus || "open";
    renderShiftStatus();
    startTimer();
    showMessage("پایان شیفت ذخیره نشد؛ شیفت باز نگه داشته شد و GPS متوقف نشد. دوباره تلاش کنید.");
    return;
  }

  if (gpsWatch !== null) {
    navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null;
  }
  if (window.nativeGpsPoll) {
    clearInterval(window.nativeGpsPoll);
    window.nativeGpsPoll = null;
  }
  if (window.AndroidDriverGps?.stopTracking) {
    try { window.AndroidDriverGps.stopTracking(); }
    catch (error) { console.error("Native GPS stop failed", error); }
  }
  clearInterval(timerInterval);
  renderShiftStatus();
  clearShiftInputs();
  renderShiftHistory();
  renderHome();
  showMessage("شیفت پایان یافت و ذخیره شد؛ هر زمان خواستید می‌توانید شیفت جدید شروع کنید.");
}

function clearShiftInputs() {
  ["shiftManualKm", "shiftFuel", "shiftGas", "shiftOther", "shiftNote"].forEach(id => {
    if ($(id)) $(id).value = "";
  });
}

function saveDailyIncome() {
  const amount = number($("dailyIncomeAmount")?.value);
  const driverId = $("dailyIncomeDriver")?.value || "";
  const dateText = $("dailyIncomeDate")?.value || jalaliDateText(today());
  const date = gregorianDateFromJalali(dateText) || "";
  if (db.activeShift) {
    showMessage("ابتدا شیفت باز را پایان دهید، سپس درآمد کل روز را ثبت کنید.");
    return;
  }
  if (!driverId || !amount || !date) {
    showMessage("راننده و درآمد کل روز را وارد کنید.");
    return;
  }
  db.dailyIncomes = db.dailyIncomes || [];
  const old = db.dailyIncomes.find(x => x.driverId === driverId && x.date === date);
  const data = {
    amount,
    sourceAmounts: {},
    note: $("dailyIncomeNote")?.value.trim() || "",
    vehicleId: $("dailyIncomeVehicle")?.value || "",
    updatedAt: new Date().toISOString()
  };
  if (old) {
    if (!confirm("برای این راننده و تاریخ قبلاً مبلغ ثبت شده؛ جایگزین شود؟")) return;
    Object.assign(old, data);
    (old.allocations || []).forEach(item => {
      const allocatedShift = db.shifts.find(shift => shift.id === item.shiftId);
      if (allocatedShift) allocatedShift.income = 0;
    });
    old.allocations = [];
    old.allocationTotal = 0;
  } else {
    db.dailyIncomes.push({ id: makeId(), driverId, date, ...data, createdAt: new Date().toISOString() });
  }
  if (!saveDB()) return;
  ["dailyIncomeAmount","dailyIncomeNote"].forEach(id => { if ($(id)) $(id).value = ""; });
  renderDailyIncomeHistory();
  renderDailyIncomeAllocation();
  renderHome();
  runReport();
  showMessage("درآمد کل روز ذخیره شد.");
}

function shiftPersianDate(iso) {
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(iso));
}
function updateDailyIncomeServiceFields() { /* درآمد روزانه فقط یک مبلغ کل دارد. */ }
function renderDailyIncomeAllocation() {
  const box = $("dailyIncomeAllocation");
  if (!box) return;
  const driverId = $("dailyIncomeDriver")?.value || "";
  const date = gregorianDateFromJalali($("dailyIncomeDate")?.value || jalaliDateText(today())) || "";
  const record = (db.dailyIncomes || []).find(x => x.driverId === driverId && x.date === date);
  const shifts = db.shifts.filter(x => x.driverId === driverId && shiftPersianDate(x.start) === date);
  if (!record || !shifts.length) {
    box.innerHTML = '<p class="muted">پس از ثبت درآمد کل روز، اگر شیفت‌های آن روز ثبت شده باشند، می‌توانید مبلغ هر شیفت را جداگانه وارد کنید.</p>';
    return;
  }
  box.innerHTML = '<h4>تقسیم دستی درآمد بین شیفت‌ها</h4><p class="muted">برنامه مبلغ صبح و عصر را حدس نمی‌زند. مبلغی را که خودتان می‌دانید برای هر شیفت وارد کنید.</p>' +
    shifts.map((shift,index) => '<label for="incomeAllocation_'+escapeHTML(shift.id)+'">شیفت '+(index+1)+' — '+formatDate(shift.start)+' — '+escapeHTML(new Date(shift.start).toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"}))+'</label><input id="incomeAllocation_'+escapeHTML(shift.id)+'" data-income-shift="'+escapeHTML(shift.id)+'" type="number" min="0" value="'+(number(shift.income)||"")+'" placeholder="درآمد این شیفت به تومان">').join("") +
    '<p>مجموع درآمد روز: <strong>'+money(record.amount)+'</strong> تومان</p><button type="button" class="primary-btn" id="saveIncomeAllocationBtn">ذخیره تقسیم درآمد بین شیفت‌ها</button><p id="incomeAllocationSum" class="muted"></p>';
  const btn = document.getElementById("saveIncomeAllocationBtn");
  btn?.addEventListener("click", saveDailyIncomeAllocation);
}
function saveDailyIncomeAllocation() {
  const driverId = $("dailyIncomeDriver")?.value || "";
  const date = $("dailyIncomeDate")?.value || today();
  const record = (db.dailyIncomes || []).find(x => x.driverId === driverId && x.date === date);
  if (!record) return showMessage("ابتدا درآمد کل روز را ذخیره کنید.");
  const inputs = Array.from(document.querySelectorAll("[data-income-shift]"));
  const allocations = inputs.map(input => ({shiftId:input.dataset.incomeShift, amount:number(input.value)}));
  const sum = allocations.reduce((total,item)=>total+item.amount,0);
  if (sum !== number(record.amount) && !confirm("جمع مبالغ شیفت‌ها با درآمد کل روز برابر نیست. با همین مبالغ ذخیره شود؟")) return;
  allocations.forEach(item => {
    const shift = db.shifts.find(x=>x.id===item.shiftId);
    if (shift) shift.income = item.amount;
  });
  record.allocations = allocations;
  record.allocationTotal = sum;
  record.allocationUpdatedAt = new Date().toISOString();
  saveDB(); renderShiftHistory(); renderDailyIncomeAllocation(); renderHome(); runReport();
  showMessage("تقسیم دستی درآمد ذخیره شد.");
}

function getDailyFinancialSummary(driverId, date, fallbackIncome = 0) {
  const shifts = (db.shifts || []).filter(shift =>
    shift.driverId === driverId && shiftPersianDate(shift.start) === date
  );
  const expenses = (db.expenses || []).filter(expense =>
    expense.driverId === driverId && expense.date === date
  );
  const hasAllocations = (db.dailyIncomes || []).some(row =>
    row.driverId === driverId && row.date === date &&
    Array.isArray(row.allocations) && row.allocations.length > 0
  );
  const income = hasAllocations
    ? shifts.reduce((sum, shift) => sum + number(shift.income), 0)
    : number(fallbackIncome);
  const depreciation = shifts.reduce((sum, shift) =>
    sum + getShiftDepreciation(shift), 0
  );
  const shiftCosts = shifts.reduce((sum, shift) =>
    sum + number(shift.fuel) + number(shift.gas) + number(shift.other), 0
  );
  const extraCosts = expenses.reduce((sum, expense) =>
    sum + number(expense.amount), 0
  );
  return {
    shifts,
    income,
    depreciation,
    shiftCosts,
    extraCosts,
    net: income - depreciation - shiftCosts - extraCosts
  };
}

function renderDailyIncomeHistory() {
  const list = $("dailyIncomeHistory");
  if (!list) return;
  const rows = (db.dailyIncomes || []).slice().sort((x,y) => y.date.localeCompare(x.date)).slice(0,20);
  list.innerHTML = rows.length ? rows.map(item => {
    const summary = getDailyFinancialSummary(item.driverId, item.date, item.amount);
    return `<div class="item-card daily-income-card">
      <strong>${escapeHTML(getDriver(item.driverId)?.name || "راننده")}</strong>
      <p>${formatDate(item.date + "T12:00:00")} — درآمد ناخالص: <strong>${money(summary.income)}</strong> تومان</p>
      <p>تعداد شیفت: ${money(summary.shifts.length)} — استهلاک همه شیفت‌ها: <strong>${money(summary.depreciation)}</strong> تومان</p>
      <p>هزینه شیفت‌ها: ${money(summary.shiftCosts)} تومان — هزینه‌های جداگانه: ${money(summary.extraCosts)} تومان</p>
      <p class="daily-net-result">خالص پس از کسر استهلاک و هزینه‌ها: <strong>${money(summary.net)}</strong> تومان</p>
      ${item.note ? `<p>${escapeHTML(item.note)}</p>` : ""}
      <button type="button" class="secondary-btn" data-edit-daily-income="${escapeHTML(item.id)}">ویرایش مبلغ کل روز</button>
    </div>`;
  }).join("") : '<p class="empty-state">درآمد روزانه‌ای ثبت نشده است.</p>';
}

function editDailyIncomeAmount(id) {
  const record = (db.dailyIncomes || []).find(item => item.id === id);
  if (!record) return showMessage("رکورد درآمد روزانه پیدا نشد.");
  const raw = prompt("مبلغ صحیح درآمد کل این روز را به تومان وارد کنید:", String(record.amount || ""));
  if (raw === null) return;
  const amount = number(raw);
  if (!amount) return showMessage("مبلغ باید بیشتر از صفر باشد؛ هیچ تغییری ذخیره نشد.");
  const hasBreakdown = Object.values(record.sourceAmounts || {}).some(value => number(value) > 0);
  const hasAllocations = Array.isArray(record.allocations) && record.allocations.length > 0;
  const warning = hasBreakdown || hasAllocations
    ? "با اصلاح مبلغ کل، جزئیات مبالغ سرویس‌ها و تقسیم قبلی درآمد بین شیفت‌ها پاک می‌شود تا گزارش اشتباه نمایش داده نشود. کیلومتر، GPS، زمان شیفت و استهلاک تغییر نمی‌کنند. ادامه می‌دهید؟"
    : "مبلغ درآمد روزانه اصلاح شود؟ کیلومتر، GPS و استهلاک تغییر نمی‌کنند.";
  if (!confirm(warning)) return;
  (record.allocations || []).forEach(item => {
    const shift = (db.shifts || []).find(row => row.id === item.shiftId);
    if (shift) shift.income = 0;
  });
  record.amount = amount;
  record.sourceAmounts = {};
  record.allocations = [];
  record.allocationTotal = 0;
  record.allocationUpdatedAt = null;
  record.updatedAt = new Date().toISOString();
  if (!saveDB()) return;
  renderDailyIncomeHistory();
  renderDailyIncomeAllocation();
  renderShiftHistory();
  renderHome();
  runReport();
  showMessage("مبلغ کل درآمد روز اصلاح و گزارش‌ها به‌روزرسانی شد.");
}

function renderShiftHistory() {
  const list = $("shiftHistory");
  if (!list) return;

  if (!db.shifts.length) {
    list.innerHTML = '<p class="empty-state">شیفتی ثبت نشده است.</p>';
    return;
  }

  list.innerHTML = db.shifts.slice().reverse().map(shift => `
    <div class="item-card">
      <strong>${escapeHTML(getDriver(shift.driverId)?.name || "راننده")}</strong>
      <p>تاریخ: ${formatDate(shift.start)}</p>
      <p>وسیله: ${escapeHTML(shift.vehicleModel || getVehicle(shift.vehicleId)?.model || (shift.vehicleType === "motorcycle" ? "موتور" : "ماشین"))}</p>
      <p>نوع فعالیت: شیفت کاری</p>
      <p>مسافت: ${formatKm(shift.distance)} کیلومتر</p>
      <p>درآمد: ${money(shift.income)} تومان</p>
      <p>استهلاک: ${money(getShiftDepreciation(shift))} تومان</p>
      <p>وضعیت: ${shift.costsSaved === false ? "هزینه‌ها هنوز ثبت نشده" : "ثبت شده"}</p>
    </div>
  `).join("");
}

/* هزینه‌ها */

function saveExpense() {
  const amount = number($("expenseAmount").value);
  const category = $("expenseCategory").value;

  if (!amount) {
    showMessage("مبلغ هزینه را وارد کنید.");
    return;
  }

  const data = {
    driverId: $("expenseDriver").value,
    vehicleId: $("expenseVehicle").value,
    category,
    amount,
    date: gregorianDateFromJalali($("expenseDate").value || jalaliDateText(today())) || today(),
    note: $("expenseNote").value.trim()
  };

  if (editingExpenseId) {
    const expense = db.expenses.find(x => x.id === editingExpenseId);
    if (expense) Object.assign(expense, data);
    showMessage("هزینه ویرایش شد.");
  } else {
    db.expenses.push({
      id: makeId(),
      ...data,
      createdAt: new Date().toISOString()
    });
    showMessage("هزینه ثبت شد.");
  }

  saveDB();
  clearExpenseForm();
  renderExpenses();
  renderHome();
}

function clearExpenseForm() {
  editingExpenseId = null;
  $("expenseId").value = "";
  $("expenseDriver").value = "";
  $("expenseVehicle").value = "";
  $("expenseCategory").value = "fuel";
  $("expenseAmount").value = "";
  $("expenseDate").value = jalaliDateText(today());
  $("expenseNote").value = "";
}

function categoryName(category) {
  const names = {
    fuel: "بنزین",
    gas: "گاز",
    repair: "تعمیرات",
    oil: "روغن",
    tires: "لاستیک",
    parts: "قطعات",
    carwash: "کارواش",
    parking: "پارکینگ",
    toll: "عوارض",
    other: "سایر"
  };

  return names[category] || category;
}

function renderExpenses() {
  const list = $("expenseList");
  if (!list) return;

  if (!db.expenses.length) {
    list.innerHTML = '<p class="empty-state">هزینه‌ای ثبت نشده است.</p>';
    return;
  }

  list.innerHTML = db.expenses.slice().reverse().map(expense => `
    <div class="item-card">
      <strong>${escapeHTML(categoryName(expense.category))}</strong>
      <p>مبلغ: ${money(expense.amount)} تومان</p>
      <p>تاریخ: ${formatDate(expense.date)}</p>
      <p>${escapeHTML(expense.note || "")}</p>
      <button class="secondary-btn" data-edit-expense="${expense.id}">ویرایش</button>
      <button class="danger-btn" data-delete-expense="${expense.id}">حذف</button>
    </div>
  `).join("");
}

function editExpense(id) {
  const expense = db.expenses.find(x => x.id === id);
  if (!expense) return;

  editingExpenseId = id;
  $("expenseId").value = id;
  $("expenseDriver").value = expense.driverId || "";
  $("expenseVehicle").value = expense.vehicleId || "";
  $("expenseCategory").value = expense.category;
  $("expenseAmount").value = expense.amount;
  $("expenseDate").value = jalaliDateText(expense.date);
  $("expenseNote").value = expense.note || "";

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteExpense(id) {
  if (!confirm("این هزینه حذف شود؟")) return;

  db.expenses = db.expenses.filter(x => x.id !== id);
  saveDB();
  renderExpenses();
  renderHome();
  showMessage("هزینه حذف شد.");
}

/* گزارش‌ها */

function jalaliParts(date) {
  const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "numeric",
    day: "numeric"
  }).formatToParts(date);
  const get = type => Number(parts.find(part => part.type === type)?.value || 0);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function parseJalaliReportDate(value) {
  const normalized = String(value || "")
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .trim();
  if (!normalized) return null;
  const match = normalized.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (!match) return null;
  const wanted = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  if (wanted.month < 1 || wanted.month > 12 || wanted.day < 1 || wanted.day > 31) return null;

  const first = Date.UTC(wanted.year + 621, 0, 1);
  const last = Date.UTC(wanted.year + 623, 0, 1);
  for (let stamp = first; stamp < last; stamp += 86400000) {
    const candidate = new Date(stamp + 9 * 3600000);
    const parts = jalaliParts(candidate);
    if (parts.year === wanted.year && parts.month === wanted.month && parts.day === wanted.day) {
      const gregorian = new Date(stamp);
      return `${gregorian.getUTCFullYear()}-${String(gregorian.getUTCMonth() + 1).padStart(2, "0")}-${String(gregorian.getUTCDate()).padStart(2, "0")}`;
    }
  }
  return null;
}


let reportCalendarTarget = "";
let reportCalendarYear = 0;
let reportCalendarMonth = 0;

const jalaliMonthNames = ["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
const jalaliWeekDays = ["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"];

function renderReportJalaliCalendar() {
  const panel = $(reportCalendarTarget + "Calendar");
  if (!panel) return;
  const firstGregorian = gregorianDateFromJalali(`${reportCalendarYear}/${String(reportCalendarMonth).padStart(2,"0")}/01`);
  if (!firstGregorian) { panel.innerHTML = "<p>تقویم در دسترس نیست.</p>"; return; }
  const firstDate = new Date(firstGregorian + "T12:00:00+03:30");
  const offset = (firstDate.getUTCDay() + 1) % 7;
  let days = 31;
  while (days > 28 && !gregorianDateFromJalali(`${reportCalendarYear}/${String(reportCalendarMonth).padStart(2,"0")}/${days}`)) days--;
  const selected = $(reportCalendarTarget)?.value || "";
  const dayCells = [];
  for (let i = 0; i < offset; i++) dayCells.push('<span class="jalali-calendar-empty"></span>');
  for (let day = 1; day <= days; day++) {
    const value = `${reportCalendarYear}/${String(reportCalendarMonth).padStart(2,"0")}/${String(day).padStart(2,"0")}`;
    const active = selected === value ? " is-selected" : "";
    dayCells.push(`<button type="button" class="jalali-calendar-day${active}" data-jalali-day="${day}">${day.toLocaleString("fa-IR")}</button>`);
  }
  panel.innerHTML = `
    <div class="jalali-calendar-head">
      <button type="button" data-jalali-month-step="-1" aria-label="ماه قبل">‹</button>
      <strong>${jalaliMonthNames[reportCalendarMonth - 1]} ${reportCalendarYear.toLocaleString("fa-IR")}</strong>
      <button type="button" data-jalali-month-step="1" aria-label="ماه بعد">›</button>
    </div>
    <div class="jalali-calendar-grid">${jalaliWeekDays.map(day => `<span class="jalali-calendar-weekday">${day}</span>`).join("")}${dayCells.join("")}</div>
    <button type="button" class="secondary-btn jalali-calendar-close" data-jalali-close>بستن</button>`;
}

function openReportJalaliCalendar(inputId) {
  $("reportPeriod").value = "custom";
  reportCalendarTarget = inputId;
  const input = $(inputId);
  const existing = input?.value ? gregorianDateFromJalali(input.value) : "";
  const date = existing ? new Date(existing + "T12:00:00+03:30") : new Date();
  const parts = jalaliParts(date);
  reportCalendarYear = parts.year;
  reportCalendarMonth = parts.month;
  ["reportFromCalendar", "reportToCalendar"].forEach(id => { if ($(id)) $(id).hidden = id !== inputId + "Calendar"; });
  renderReportJalaliCalendar();
}

function bindReportJalaliCalendar() {
  $("reportFromPickBtn")?.addEventListener("click", () => openReportJalaliCalendar("reportFrom"));
  $("reportToPickBtn")?.addEventListener("click", () => openReportJalaliCalendar("reportTo"));
  $("reportFrom")?.addEventListener("click", () => openReportJalaliCalendar("reportFrom"));
  $("reportTo")?.addEventListener("click", () => openReportJalaliCalendar("reportTo"));
  ["reportFromCalendar", "reportToCalendar"].forEach(panelId => {
    $(panelId)?.addEventListener("click", event => {
      const step = event.target.closest("[data-jalali-month-step]");
      if (step) {
        const date = new Date(Date.UTC(reportCalendarYear, reportCalendarMonth - 1 + Number(step.dataset.jalaliMonthStep), 1));
        reportCalendarYear = date.getUTCFullYear();
        reportCalendarMonth = date.getUTCMonth() + 1;
        renderReportJalaliCalendar();
        return;
      }
      const dayButton = event.target.closest("[data-jalali-day]");
      if (dayButton) {
        const value = `${reportCalendarYear}/${String(reportCalendarMonth).padStart(2,"0")}/${String(Number(dayButton.dataset.jalaliDay)).padStart(2,"0")}`;
        $(reportCalendarTarget).value = value.replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
        $(reportCalendarTarget + "Calendar").hidden = true;
        runReport();
        return;
      }
      if (event.target.closest("[data-jalali-close]")) $(panelId).hidden = true;
    });
  });
}

function getPeriodDates(period) {
  const now = new Date();
  const end = new Date(now);
  const start = new Date(now);

  const tehranDate = date => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date);
    const get = type => parts.find(part => part.type === type)?.value || "0";
    return `${get("year")}-${get("month")}-${get("day")}`;
  };
  const todayTehran = tehranDate(now);
  const tehranDayStart = value => new Date(`${value}T00:00:00+03:30`);
  const tehranDayEnd = value => new Date(`${value}T23:59:59.999+03:30`);

  if (period === "today") {
    return { start: tehranDayStart(todayTehran), end: tehranDayEnd(todayTehran) };
  }
  if (period === "week") {
    // Use Tehran calendar dates, not the phone's local timezone.
    const [year, month, day] = todayTehran.split("-").map(Number);
    const firstDay = new Date(Date.UTC(year, month - 1, day - 6));
    const weekStart = `${firstDay.getUTCFullYear()}-${String(firstDay.getUTCMonth() + 1).padStart(2, "0")}-${String(firstDay.getUTCDate()).padStart(2, "0")}`;
    return { start: tehranDayStart(weekStart), end: tehranDayEnd(todayTehran) };
  } else if (period === "month" || period === "year") {
    const current = jalaliParts(now);
    // Walk backward by Tehran calendar dates, then use an explicit Tehran
    // midnight boundary so the phone's local timezone cannot shift the range.
    let cursor = todayTehran;
    let firstMatchingDay = todayTehran;
    for (let i = 0; i < 370; i++) {
      const [year, month, day] = cursor.split("-").map(Number);
      const previousUtc = new Date(Date.UTC(year, month - 1, day - 1));
      cursor = `${previousUtc.getUTCFullYear()}-${String(previousUtc.getUTCMonth() + 1).padStart(2, "0")}-${String(previousUtc.getUTCDate()).padStart(2, "0")}`;
      const parts = jalaliParts(tehranDayStart(cursor));
      const samePeriod = period === "month"
        ? parts.year === current.year && parts.month === current.month
        : parts.year === current.year;
      if (!samePeriod) break;
      firstMatchingDay = cursor;
    }
    return { start: tehranDayStart(firstMatchingDay), end: tehranDayEnd(todayTehran) };
  } else if (period === "custom") {
    const fromText = $("reportFrom").value;
    const toText = $("reportTo").value;
    const from = fromText ? gregorianDateFromJalali(fromText) : "";
    const to = toText ? gregorianDateFromJalali(toText) : "";

    if ((fromText && !from) || (toText && !to)) {
      showMessage("تاریخ را شمسی و به شکل ۱۴۰۵/۱۰/۱۲ وارد کنید.");
      return { start: new Date(1), end: new Date(0) };
    }
    if (from && to && from > to) {
      showMessage("تاریخ شروع بازه نباید بعد از تاریخ پایان باشد.");
      return { start: new Date(1), end: new Date(0) };
    }
    return {
      start: from ? new Date(from + "T00:00:00+03:30") : new Date(0),
      end: to ? new Date(to + "T23:59:59.999+03:30") : new Date()
    };
  } else {
    return { start: new Date(0), end: new Date() };
  }

  return { start, end };
}

function runReport() {
  if (!$("reportPeriod")) return;

  const period = $("reportPeriod").value;
  const dates = getPeriodDates(period);
  const driverId = $("reportDriver").value;
  const vehicleId = $("reportVehicle").value;
  // Each signed-in driver's ledger is already isolated by Supabase RLS.
  // Keep the admin's driver filter, but include legacy driver IDs in a
  // non-admin's own ledger so older shifts remain visible after account linking.
  const applyDriverFilter = isAdminUser();

  const shifts = db.shifts.filter(shift => {
    const date = new Date(shift.start);

    return date >= dates.start &&
      date <= dates.end &&
      (!applyDriverFilter || !driverId || shift.driverId === driverId) &&
      (!vehicleId || shift.vehicleId === vehicleId);
  });

  const expenses = db.expenses.filter(expense => {
    const date = new Date(expense.date + "T12:00:00+03:30");

    return date >= dates.start &&
      date <= dates.end &&
      (!applyDriverFilter || !driverId || expense.driverId === driverId) &&
      (!vehicleId || expense.vehicleId === vehicleId);
  });

  const dailyRows = (db.dailyIncomes || []).filter(item => {
    const date = new Date(item.date + "T12:00:00+03:30");
    return date >= dates.start && date <= dates.end &&
      (!applyDriverFilter || !driverId || item.driverId === driverId) &&
      (!vehicleId || item.vehicleId === vehicleId);
  });
  // A daily total is a fallback until it is manually allocated to shifts.
  // Once allocated, count the shift amounts only to prevent double counting.
  const unallocatedDailyRows = dailyRows.filter(item => !Array.isArray(item.allocations) || !item.allocations.length);
  const income = shifts.reduce((sum, x) => sum + number(x.income), 0) +
    unallocatedDailyRows.reduce((sum, x) => sum + number(x.amount), 0);

  const shiftCosts = shifts.reduce((sum, x) =>
    sum + number(x.fuel) + number(x.gas) + number(x.other), 0
  );

  const extraCosts = expenses.reduce((sum, x) => sum + number(x.amount), 0);

  const depreciation = shifts.reduce((sum, x) =>
    sum + getShiftDepreciation(x), 0
  );

  const km = shifts.reduce((sum, x) => sum + number(x.distance), 0);

  const totalExpense = shiftCosts + extraCosts;
  const profit = income - totalExpense - depreciation;

  $("reportIncome").textContent = money(income);
  $("reportExpense").textContent = money(totalExpense);
  $("reportDepreciation").textContent = money(depreciation);
  $("reportProfit").textContent = money(profit);
  $("reportKm").textContent = formatKm(km);
  $("reportShifts").textContent = money(shifts.length);

  $("reportDetails").innerHTML = `
    <p>هزینه‌های ثبت‌شده در شیفت: ${money(shiftCosts)} تومان</p>
    <p>هزینه‌های جداگانه: ${money(extraCosts)} تومان</p>
  `;
}

function renderHome() {
  const start = getPeriodDates("today").start;

  const shifts = db.shifts.filter(x =>
    new Date(x.start) >= start
  );

  const expenses = db.expenses.filter(x =>
    new Date(x.date + "T12:00:00") >= start
  );

  const dailyRows = (db.dailyIncomes || []).filter(item => item.date === today());
  const unallocatedDailyRows = dailyRows.filter(item => !Array.isArray(item.allocations) || !item.allocations.length);
  const income = shifts.reduce((sum, x) => sum + number(x.income), 0) +
    unallocatedDailyRows.reduce((sum, x) => sum + number(x.amount), 0);

  const shiftCosts = shifts.reduce((sum, x) =>
    sum + number(x.fuel) + number(x.gas) + number(x.other), 0
  );

  const extraCosts = expenses.reduce((sum, x) => sum + number(x.amount), 0);

  const depreciation = shifts.reduce((sum, x) =>
    sum + getShiftDepreciation(x), 0
  );

  const km = shifts.reduce((sum, x) => sum + number(x.distance), 0);

  $("todayIncome").textContent = money(income);
  $("todayExpense").textContent = money(shiftCosts + extraCosts);
  if ($("todayDepreciation")) $("todayDepreciation").textContent = money(depreciation);
  $("todayProfit").textContent =
    money(income - shiftCosts - extraCosts - depreciation);
  $("todayKm").textContent = formatKm(km);

  $("todayDate").textContent = formatDate(new Date());

  renderShiftStatus();
  renderShiftHistory();
  renderDailyIncomeHistory();

  const recent = $("recentActivities");

  if (recent) {
    const items = db.shifts.slice(-5).reverse();

    recent.innerHTML = items.length
      ? items.map(x => `
        <div class="item-card">
          ${formatDate(x.start)} -
          ${escapeHTML(getDriver(x.driverId)?.name || "راننده")}
          - ${money(x.income)} تومان
        </div>
      `).join("")
      : '<p class="empty-state">فعالیتی ثبت نشده است.</p>';
  }
}

/* تنظیمات و اشتراک نمایشی */

function renderAdmin() {
  if (!isAdminUser()) {
    showMessage("دسترسی مدیریت برای این حساب فعال نیست.");
    return;
  }
  const settings = db.settings;
  const adminApi = window.driverLedgerAdminData;
  adminApi?.getSubscriptionConfig?.().then(serverConfig => {
    if (!isAdminUser() || !serverConfig) return;
    Object.assign(db.settings, serverConfig);
    ["price1Month", "trialDays"]
      .forEach(id => { if ($(id)) { $(id).value = db.settings[id] ?? ""; if (id.startsWith("price")) formatMoneyInput($(id)); } });
  }).catch(error => console.error("Subscription settings load failed", error));

  [
    "price1Month",
    "trialDays",
    "referralCode",
    "referralType",
    "referralValue",
    "referralCount"
  ].forEach(id => {
    if ($(id)) {
      $(id).value = settings[id] ?? "";
      if (id.startsWith("price") || id === "referralValue") formatMoneyInput($(id));
    }
  });

  const list = $("subscriptionDriverList");
  if (list) {
    list.innerHTML = db.drivers.length
      ? db.drivers.map(driver => `
        <div class="item-card">
          <strong>${escapeHTML(driver.name)}</strong>
          <p>وضعیت: ${driver.trialEndsAt
            ? (new Date(driver.trialEndsAt).getTime() > Date.now() ? "دوره رایگان فعال" : "دوره رایگان پایان یافته")
            : "بدون دوره رایگان ثبت‌شده"}</p>
          <p>مدت آزمایشی ثبت‌شده: ${money(driver.trialDaysAtStart ?? 0)} روز</p>
          <p>پایان دوره رایگان: ${driver.trialEndsAt ? formatDate(driver.trialEndsAt) : "ندارد"}</p>
          <p>روز باقی‌مانده: ${driver.trialEndsAt && new Date(driver.trialEndsAt).getTime() > Date.now()
            ? Math.ceil((new Date(driver.trialEndsAt).getTime() - Date.now()) / 86400000) + " روز"
            : "۰ روز"}</p>
          <button type="button" class="secondary-btn" data-create-cloud-account="${escapeHTML(driver.id)}">ساخت حساب ورود برای این راننده</button>
        </div>
      `).join("")
      : "راننده محلی ثبت نشده است.";
  }

  const registered = $("registeredAccountList");
  if (registered) {
    const requestId = ++adminAccountRequestId;
    registered.textContent = "در حال دریافت فهرست حساب‌های ثبت‌نام‌شده…";
    const loader = window.driverLedgerAdminData?.listRegisteredDrivers;
    if (typeof loader !== "function") {
      registered.textContent = "اتصال فهرست حساب‌ها در دسترس نیست.";
      return;
    }
    loader.call(window.driverLedgerAdminData).then(accounts => {
      if (requestId !== adminAccountRequestId || !isAdminUser() || !registered.isConnected) return;
      const searchRaw = String($("adminAccountSearch")?.value || "").trim().toLocaleLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ");
      const normalizeDigits = value => String(value || "")
        .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
        .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
      const searchDigits = normalizeDigits(searchRaw).replace(/\D/g, "").replace(/^98/, "").replace(/^0/, "");
      const visibleAccounts = accounts.filter(account => {
        if (!searchRaw) return true;
        const name = String(account.full_name || "").trim().toLocaleLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ");
        const phoneRaw = normalizeDigits(account.phone || "").replace(/\D/g, "");
        const phone = phoneRaw.replace(/^98/, "").replace(/^0/, "");
        return name.includes(searchRaw) ||
          (searchDigits && phone.includes(searchDigits)) ||
          (searchDigits && phoneRaw.includes(searchDigits));
      });
      if (!visibleAccounts.length) {
        registered.textContent = searchRaw ? "حسابی با این نام یا شماره پیدا نشد." : "هنوز حساب راننده‌ای ثبت‌نام نکرده است.";
        return;
      }
      registered.innerHTML = visibleAccounts.map(account => {
        const subscription = account.subscription;
        const accountControl = account.account_control || {};
        const subscriptionExpired = !!subscription?.ends_at &&
          new Date(subscription.ends_at).getTime() <= Date.now();
        const subscriptionStatus = subscription
          ? (subscriptionExpired || subscription.status === "expired" ? "پایان‌یافته"
            : subscription.status === "active" ? "فعال"
            : subscription.status === "trial" ? "آزمایشی"
            : escapeHTML(subscription.status || "نامشخص"))
          : "اشتراک ثبت نشده";
        const endDate = subscription?.ends_at
          ? formatDate(subscription.ends_at)
          : "ثبت نشده";
        // Only a real permanent subscription hides the grant button.
        // Being the currently signed-in admin must not imply permanent-free access.
        const isPermanentFree = subscription?.status === "active" &&
          subscription?.plan_code === "admin_permanent" && !subscription?.ends_at;
        const remainingDays = subscription?.ends_at && !subscriptionExpired
          ? Math.ceil((new Date(subscription.ends_at).getTime() - Date.now()) / 86400000)
          : 0;
        return `
          <div class="item-card admin-account-card">
            <div class="admin-account-heading">
              <button type="button" class="admin-account-open" data-focus-account-actions>
                ${escapeHTML(account.full_name || "راننده بدون نام")} — بازکردن مدیریت
              </button>
              <span class="account-state ${accountControl.archived || accountControl.blocked ? "is-blocked" : "is-active"}">${accountControl.archived ? "بایگانی‌شده" : accountControl.blocked ? "مسدود" : "فعال"}</span>
            </div>
            <div class="button-row admin-account-actions">
              <button type="button" class="primary-btn" data-account-action="reset-password" data-user-id="${escapeHTML(account.id)}">ساخت رمز جدید راننده</button>
              <button type="button" class="secondary-btn" data-grant-days="30" data-user-id="${escapeHTML(account.id)}">هدیه ۱ ماهه</button>
              <button type="button" class="secondary-btn" data-grant-days="60" data-user-id="${escapeHTML(account.id)}">هدیه ۲ ماهه</button>
              <button type="button" class="secondary-btn" data-grant-days="90" data-user-id="${escapeHTML(account.id)}">هدیه ۳ ماهه</button>
              <button type="button" class="secondary-btn" data-grant-days="180" data-user-id="${escapeHTML(account.id)}">هدیه ۶ ماهه</button>
              <button type="button" class="secondary-btn" data-grant-days="360" data-user-id="${escapeHTML(account.id)}">هدیه ۱۲ ماهه</button>
              <label class="admin-custom-months">تمدید به تعداد ماه دلخواه
                <input type="number" min="1" max="60" step="1" value="1" inputmode="numeric" data-admin-months-input="${escapeHTML(account.id)}">
              </label>
              <button type="button" class="primary-btn" data-grant-months="1" data-user-id="${escapeHTML(account.id)}">ثبت تمدید دلخواه</button>
              ${isPermanentFree
                ? '<button type="button" class="danger-btn" data-account-action="revoke-permanent" data-user-id="' + escapeHTML(account.id) + '">تبدیل به اشتراک عادی</button>'
                : '<button type="button" class="primary-btn" data-account-action="permanent" data-user-id="' + escapeHTML(account.id) + '">رایگان دائمی</button>'}
              <button type="button" class="danger-btn" data-account-action="${accountControl.blocked ? "unblock" : "block"}" data-user-id="${escapeHTML(account.id)}">${accountControl.blocked ? "رفع مسدودی" : "مسدود کردن"}</button>
              ${accountControl.archived
                ? '<button type="button" class="secondary-btn" data-account-action="restore" data-user-id="' + escapeHTML(account.id) + '">بازگردانی به فهرست</button>'
                : '<button type="button" class="secondary-btn" data-account-action="archive" data-user-id="' + escapeHTML(account.id) + '">بایگانی حساب</button>'}
            </div>
            <p>شماره: ${escapeHTML(account.phone || "در اطلاعات حساب ثبت نشده")}</p>
            <p>تاریخ ثبت‌نام: ${formatDate(account.created_at)}</p>
            <p>وضعیت اشتراک: ${isPermanentFree ? "رایگان دائمی مدیریتی" : subscriptionStatus}</p>
            <p>نوع اشتراک: ${escapeHTML(subscription?.plan_code || "ندارد")}</p>
            <p>پایان اشتراک: ${isPermanentFree ? "بدون تاریخ پایان" : endDate}</p>
            <p>روز باقی‌مانده: ${isPermanentFree ? "نامحدود" : remainingDays + " روز"}</p>
            ${accountControl.reason ? "<p>توضیح مدیر: " + escapeHTML(accountControl.reason) + "</p>" : ""}
            <p>معرفی‌های پرداخت‌شده: ${money(account.paid_referrals || 0)}</p>
          </div>
        `;
      }).join("");
    }).catch(error => {
      if (requestId !== adminAccountRequestId) return;
      console.error("Admin account list failed", error);
      if (registered.isConnected) {
        registered.textContent = "دریافت فهرست حساب‌ها ناموفق بود؛ دسترسی مدیر و اتصال اینترنت را بررسی کنید.";
      }
    });
  }
}

async function saveSubscriptionSettings() {
  const trialInput = $("trialDays");
  const trialText = String(trialInput?.value ?? "").trim();
  const requestedTrialDays = Number(trialText);

  if (!trialText || !Number.isInteger(requestedTrialDays) ||
      requestedTrialDays < 0 || requestedTrialDays > 3650) {
    showMessage("روزهای رایگان باید عدد صحیح بین صفر تا ۳۶۵۰ باشد.");
    if (trialInput) trialInput.value = db.settings.trialDays;
    return;
  }

  const monthlyPrice = number($("price1Month").value);
  if (!Number.isSafeInteger(monthlyPrice) || monthlyPrice < 1) {
    showMessage("قیمت هر ماه باید عددی بیشتر از صفر باشد.");
    return;
  }
  const config = { price1Month: monthlyPrice, trialDays: requestedTrialDays };

  try {
    const current = await window.driverLedgerAdminData?.getSubscriptionConfig?.() || {};
    const mergedConfig = { ...current, ...config };
    await window.driverLedgerAdminData?.saveSubscriptionConfig(mergedConfig);
    await window.driverLedgerPayments.syncSubscriptionConfig(mergedConfig);
    Object.assign(db.settings, mergedConfig);
    saveDB();
    showMessage("تنظیمات اشتراک در سرور ذخیره شد؛ دوره رایگان جدید برای ثبت‌نام‌های بعدی اعمال می‌شود.");
  } catch (error) {
    console.error("Subscription config save failed", error);
    showMessage("ذخیره تنظیمات سرور انجام نشد؛ دسترسی مدیر و اتصال را بررسی کنید.");
  }
}

async function saveReferral() {
  const referralCode = $("referralCode")?.value.trim() || "";
  const referralType = $("referralType").value;
  const referralValue = number($("referralValue").value);
  const referralCount = number($("referralCount").value);

  if (referralCount < 1 ||
      (referralType !== "percent" && referralType !== "fixed") ||
      (referralType === "percent" && referralValue > 100)) {
    showMessage("کد معرف، تعداد خرید و مقدار تخفیف را بررسی کنید.");
    return;
  }

  try {
    const current = await window.driverLedgerAdminData?.getSubscriptionConfig?.() || {};
    const config = {
      ...db.settings,
      ...current,
      referralCode,
      referralType,
      referralValue,
      referralCount
    };
    await window.driverLedgerAdminData?.saveSubscriptionConfig(config);
    Object.assign(db.settings, config);
    saveDB();
    showMessage("قانون معرف ذخیره شد؛ فقط پس از تأیید پرداخت راننده معرفی‌شده، خرید او در شمارش معرف ثبت می‌شود و در هر آستانه پاداش تخفیف برای معرف ساخته می‌شود.");
  } catch (error) {
    console.error("Referral settings save failed", error);
    showMessage("ذخیره قانون معرف انجام نشد؛ دسترسی مدیر و اتصال را بررسی کنید.");
  }
}


/* پرداخت دستی، پیام‌رسانی و اعلان‌ها */
let paymentSettingsCache = {};
let referralRewardsCache = [];
let supportOtherUserId = null;
let supportRealtimeChannel = null;
let supportSoundEnabled = localStorage.getItem("driverLedgerSoundEnabled") === "1";

function playSupportAlert(force = false) {
  if (!supportSoundEnabled && !force) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    gain.gain.value = 0.045;
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.16);
    oscillator.onended = () => ctx.close();
  } catch (error) {
    console.warn("Sound alert unavailable", error);
  }
}

function getPlanPrice(months, config) {
  const count = Number(months);
  if (!Number.isInteger(count) || count < 1 || count > 60) return 0;
  const monthly = number(config?.price1Month ?? db.settings.price1Month);
  const base = monthly * count;
  const rewardId = $("paymentReward")?.value || "";
  const reward = referralRewardsCache.find(item => item.id === rewardId && Number(item.uses_remaining)>0);
  if (!reward) return base;
  const discount = reward.discount_type === "percent"
    ? Math.round(base * Math.min(100,number(reward.discount_value)) / 100)
    : Math.min(base,number(reward.discount_value));
  return Math.max(0,base-discount);
}

function renderPaymentAmount() {
  const months = Number($("paymentPlan")?.value || 1);
  const amount = getPlanPrice(months, paymentSettingsCache.subscription_config || db.settings);
  if ($("paymentAmount")) $("paymentAmount").textContent = money(amount);
}

async function loadSubscriptionStatus() {
  const target=$("mySubscriptionStatus");
  if(!target||!window.driverLedgerUser?.id||window.driverLedgerUser.isLocal) return;
  if (isAdminUser()) {
    target.textContent = "دسترسی رایگان مدیر فعال است؛ برای حساب مدیر نیازی به خرید اشتراک نیست.";
    return;
  }
  try {
    const accountStatus = await window.driverLedgerAdminData.getMyAccountStatus();
    if (accountStatus.blocked) {
      target.textContent = "این حساب توسط مدیر مسدود شده است. دلیل: " + (accountStatus.reason || "برای پیگیری با پشتیبانی تماس بگیرید.");
      return;
    }
    const row=await window.driverLedgerPayments.getMySubscription();
    if(!row){target.textContent="اشتراک ثبت نشده است؛ برای شروع از مدیر راهنمایی بگیرید.";return;}
    const permanent = row.status === "active" && row.plan_code === "admin_permanent" && !row.ends_at;
    const valid=["active","trial"].includes(row.status)&&(permanent || !row.ends_at || new Date(row.ends_at).getTime()>Date.now());
    const remaining=valid && row.ends_at ? Math.ceil((new Date(row.ends_at).getTime()-Date.now())/86400000) : 0;
    target.textContent=permanent
      ? "وضعیت اشتراک: فعال | روز باقی‌مانده: نامحدود"
      : (row.status==="trial"?"دوره آزمایشی":row.status==="active"?"اشتراک فعال":"اشتراک پایان‌یافته")+
        " | پایان: "+(row.ends_at ? formatDate(row.ends_at) : "ثبت نشده")+" | روز باقی‌مانده: "+(row.ends_at ? money(remaining) : "۰");
    if(!valid) target.textContent += " | اطلاعات قبلی قابل مشاهده است؛ برای ثبت تغییرات جدید، اشتراک را تمدید کنید.";
  } catch(error) {
    console.error("Subscription status load failed",error);
    target.textContent="وضعیت اشتراک دریافت نشد.";
  }
}

async function loadPaymentSettings() {
  try {
    paymentSettingsCache = await window.driverLedgerPayments.getSettings();
    const card = $("paymentCardInfo");
    if (card) {
      card.textContent = paymentSettingsCache.card_number
        ? "بانک: " + (paymentSettingsCache.bank_name || "ثبت نشده") +
          " | شماره کارت: " + paymentSettingsCache.card_number +
          " | به نام: " + (paymentSettingsCache.card_holder || "ثبت نشده")
        : "اطلاعات کارت هنوز توسط مدیر ثبت نشده است.";
    }
    const config = paymentSettingsCache.subscription_config || {};
    Object.assign(db.settings, config);
    if (isAdminUser()) {
      if ($("adminBankName")) $("adminBankName").value = paymentSettingsCache.bank_name || "";
      if ($("adminCardNumber")) $("adminCardNumber").value = paymentSettingsCache.card_number || "";
      if ($("adminCardHolder")) $("adminCardHolder").value = paymentSettingsCache.card_holder || "";
    }
    renderPaymentAmount();
  } catch (error) {
    console.error("Payment settings load failed", error);
    if ($("paymentCardInfo")) $("paymentCardInfo").textContent = "اطلاعات پرداخت دریافت نشد؛ اتصال حساب را بررسی کنید.";
  }
}

async function renderMyPaymentRequests() {
  const target = $("myPaymentRequests");
  if (!target || !window.driverLedgerUser?.id || window.driverLedgerUser.isLocal) return;
  target.textContent = "در حال دریافت درخواست‌های قبلی…";
  try {
    const rows = await window.driverLedgerPayments.listMine();
    target.innerHTML = rows.length ? rows.map(row => {
      const status = row.status === "approved" ? "تأیید و اشتراک فعال شد"
        : row.status === "rejected" ? "رد شده" : "در انتظار بررسی مدیر";
      return '<div class="payment-item"><strong>' + status + '</strong>' +
        '<p>مدت: ' + money(row.plan_months) + ' ماه | مبلغ: ' + money(row.amount) + ' تومان</p>' +
        '<p>تاریخ واریز: ' + escapeHTML(row.transferred_at || "") + ' | ثبت: ' + formatDate(row.created_at) + '</p>' +
        (row.admin_note ? '<p>توضیح مدیر: ' + escapeHTML(row.admin_note) + '</p>' : '') +
        '</div>';
    }).join("") : '<p class="empty-state">هنوز درخواست پرداختی ثبت نکرده‌اید.</p>';
  } catch (error) {
    target.textContent = "دریافت وضعیت پرداخت‌ها ممکن نشد.";
    console.error(error);
  }
}

async function submitPaymentRequest() {
  const file = $("paymentReceipt")?.files?.[0];
  const months = Number($("paymentPlan")?.value || 1);
  if (!Number.isInteger(months) || months < 1 || months > 60) return showMessage("مدت اشتراک باید بین ۱ تا ۶۰ ماه باشد.");
  const amount = getPlanPrice(months, paymentSettingsCache.subscription_config || db.settings);
  const transferredAtText = $("paymentDate")?.value;
  const transferredAt = gregorianDateFromJalali(transferredAtText);
  if (!file) return showMessage("تصویر یا PDF رسید را انتخاب کنید.");
  if (!transferredAtText || !transferredAt) return showMessage("تاریخ واریز را شمسی و به شکل ۱۴۰۵/۱۰/۱۲ وارد کنید.");
  if (!amount) return showMessage("مبلغ این طرح توسط مدیر تنظیم نشده است.");
  const button = $("submitPaymentBtn");
  if (button) button.disabled = true;
  try {
    await window.driverLedgerPayments.submit({
      file, amount, months, transferredAt,
      tracking: $("paymentTracking")?.value || "",
      referralCode: $("paymentReferralCode")?.value || "",
      rewardId: $("paymentReward")?.value || null
    });
    $("paymentReceipt").value = "";
    $("paymentTracking").value = "";
    if ($("paymentReferralCode")) $("paymentReferralCode").value = "";
    showMessage("رسید ارسال شد. پس از بررسی تراکنش توسط مدیر، نتیجه در همین صفحه نمایش داده می‌شود.");
    await renderMyPaymentRequests();
  } catch (error) {
    console.error("Payment submission failed", error);
    showMessage(error.message || "ارسال رسید ناموفق بود.");
  } finally {
    if (button) button.disabled = false;
  }
}

async function renderAdminPaymentRequests() {
  const target = $("adminPaymentRequests");
  if (!target || !isAdminUser()) return;
  target.textContent = "در حال دریافت درخواست‌ها…";
  try {
    const rows = await window.driverLedgerPayments.listForAdmin();
    target.innerHTML = rows.length ? rows.map(row => {
      const status = row.status === "pending" ? "در انتظار بررسی"
        : row.status === "approved" ? "تأیید شده" : "رد شده";
      return '<div class="payment-item" data-payment-id="' + escapeHTML(row.id) + '">' +
        '<strong>' + escapeHTML(row.profile?.full_name || "راننده") + '</strong>' +
        '<p>شماره: ' + escapeHTML(row.profile?.phone || "ثبت نشده") + '</p>' +
        '<p>طرح: ' + money(row.plan_months) + ' ماه | مبلغ پرداختی: ' + money(row.amount) + ' تومان' +
        (number(row.discount_amount) ? ' | تخفیف: ' + money(row.discount_amount) + ' تومان' : '') + '</p>' +
        '<p>تاریخ واریز: ' + escapeHTML(row.transferred_at || "") +
        ' | کد پیگیری: ' + escapeHTML(row.transaction_ref || "ثبت نشده") + '</p>' +
        '<p>وضعیت: ' + status + '</p>' +
        (row.receipt_url ? '<p><a href="' + escapeHTML(row.receipt_url) + '" target="_blank" rel="noopener">مشاهده رسید (لینک موقت)</a></p>' : '<p>فایل رسید در دسترس نیست.</p>') +
        (row.admin_note ? '<p>توضیح: ' + escapeHTML(row.admin_note) + '</p>' : '') +
        (row.status === "pending" ? '<div class="button-row">' +
          '<button type="button" class="success-btn" data-payment-approve="' + escapeHTML(row.id) + '">تأیید و فعال‌سازی اشتراک</button>' +
          '<button type="button" class="danger-btn" data-payment-reject="' + escapeHTML(row.id) + '">رد درخواست</button>' +
          '</div>' : '') + '</div>';
    }).join("") : '<p class="empty-state">درخواست پرداختی ثبت نشده است.</p>';
  } catch (error) {
    target.textContent = "دریافت درخواست‌های پرداخت ناموفق بود؛ دسترسی مدیر را بررسی کنید.";
    console.error(error);
  }
}

async function renderAdminReferralReport() {
  const target=$("adminReferralReport");
  if(!target||!isAdminUser()) return;
  target.textContent="در حال دریافت گزارش معرفی‌ها…";
  try {
    const report=await window.driverLedgerPayments.listReferralReportForAdmin();
    const summaries=report.summaries||[], items=report.items||[];
    const totalPaid=items.filter(x=>x.status==="paid").length;
    const totalPending=items.filter(x=>x.status==="pending").length;
    const summaryHtml=summaries.length?summaries.map(x=>
      '<div class="payment-item"><strong>'+escapeHTML(x.profile?.full_name||"راننده بدون نام")+'</strong>'+
      '<p>کد معرف: <b>'+escapeHTML(x.code)+'</b> | شماره: '+escapeHTML(x.profile?.phone||"ثبت نشده")+'</p>'+
      '<p>کل معرفی‌ها: '+money(x.totalCount)+' | موفق: '+money(x.paidCount)+' | در انتظار: '+money(x.pendingCount)+
      (x.rejectedCount?' | ردشده: '+money(x.rejectedCount):'')+'</p></div>'
    ).join(""):'<p class="empty-state">هنوز کد معرف فعالی ثبت نشده است.</p>';
    const detailHtml=items.length?items.map(x=>{
      const status=x.status==="paid"?"موفق و پرداخت تأییدشده":x.status==="pending"?"در انتظار بررسی رسید":x.status==="rejected"?"رسید ردشده":"ثبت‌نام انجام‌شده";
      return '<div class="payment-item"><strong>'+escapeHTML(x.referred?.full_name||"راننده معرفی‌شده")+'</strong>'+
        '<p>معرف: '+escapeHTML(x.referrer?.full_name||"نامشخص")+' | کد: '+escapeHTML(x.code||"")+'</p>'+
        '<p>شماره راننده معرفی‌شده: '+escapeHTML(x.referred?.phone||"ثبت نشده")+' | وضعیت: '+status+'</p>'+
        (x.created_at?'<p>تاریخ ثبت: '+escapeHTML(new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"long",timeStyle:"short",timeZone:"Asia/Tehran"}).format(new Date(x.created_at)))+'</p>':'')+
        '</div>';
    }).join(""):'<p class="empty-state">هنوز معرفی‌ای ثبت نشده است.</p>';
    target.innerHTML='<p><b>معرفی موفق: '+money(totalPaid)+'</b> | در انتظار تأیید پرداخت: '+money(totalPending)+'</p>'+
      '<h4>آمار هر راننده</h4>'+summaryHtml+'<h4>فهرست معرفی‌ها</h4>'+detailHtml;
  } catch(error) {
    target.textContent="گزارش معرفی‌ها دریافت نشد؛ دسترسی مدیر یا اتصال را بررسی کنید.";
    console.error("Admin referral report failed",error);
  }
}

async function saveAdminPaymentSettings() {
  try {
    paymentSettingsCache = await window.driverLedgerPayments.saveSettings({
      bank_name: $("adminBankName")?.value || "",
      card_number: $("adminCardNumber")?.value || "",
      card_holder: $("adminCardHolder")?.value || ""
    });
    showMessage("اطلاعات کارت ذخیره شد و برای راننده‌ها نمایش داده می‌شود.");
    await loadPaymentSettings();
  } catch (error) {
    showMessage(error.message || "ذخیره اطلاعات کارت انجام نشد.");
  }
}

async function reviewPayment(id, status) {
  const note = status === "rejected"
    ? prompt("دلیل رد درخواست را بنویسید:") : prompt("توضیح مدیر (اختیاری):") || "";
  if (status === "rejected" && !String(note || "").trim()) return showMessage("برای رد درخواست، دلیل را بنویسید.");
  const label = status === "approved" ? "تأیید و فعال‌سازی اشتراک" : "رد درخواست";
  if (!confirm(label + " انجام شود؟ ابتدا مبلغ را در حساب بانکی خود بررسی کنید.")) return;
  try {
    await window.driverLedgerPayments.review(id, status, note);
    showMessage(status === "approved" ? "پرداخت تأیید شد و اشتراک به‌صورت خودکار فعال شد." : "درخواست رد شد و دلیل برای راننده نمایش داده می‌شود.");
    await renderAdminPaymentRequests();
    await renderAdminReferralReport();
    await renderMyPaymentRequests();
    if (isAdminUser()) renderAdmin();
  } catch (error) {
    console.error("Payment review failed", error);
    showMessage(error.message || "ثبت نتیجه بررسی ناموفق بود.");
  }
}

async function loadMyReferralInfo() {
  const target=$("myReferralCode");
  if(!target||!window.driverLedgerUser?.id||window.driverLedgerUser.isLocal) return;
  try {
    const info=await window.driverLedgerPayments.getMyReferralInfo();
    referralRewardsCache=info.rewards||[];
    target.textContent=info.code ? info.code+" | معرفی‌های پرداخت‌شده: "+money(info.paidCount) : "کد معرف در دسترس نیست";
    const select=$("paymentReward");
    if(select) {
      select.innerHTML='<option value="">بدون تخفیف</option>'+referralRewardsCache.map(item=>{
        const label=item.discount_type==="percent"
          ? money(item.discount_value)+" درصد تخفیف (مرحله "+money(item.milestone)+")"
          : money(item.discount_value)+" تومان تخفیف (مرحله "+money(item.milestone)+")";
        return '<option value="'+escapeHTML(item.id)+'">'+escapeHTML(label)+'</option>';
      }).join("");
    }
    renderPaymentAmount();
  } catch(error) {
    console.error("Referral info load failed",error);
    target.textContent="کد معرف دریافت نشد";
  }
}

async function loadNotifications() {
  const target = $("myNotifications");
  if (!target || !window.driverLedgerUser?.id || window.driverLedgerUser.isLocal) return;
  try {
    const rows = await window.driverLedgerSupport.listNotifications();
    target.innerHTML = rows.length ? '<h3>اطلاعیه‌ها</h3>' + rows.map(row =>
      '<div class="message-item"><strong>' + escapeHTML(row.title) + '</strong>' +
      '<p>' + escapeHTML(row.body) + '</p><small>' + formatDate(row.created_at) + '</small>' +
      (!row.read_at ? '<button type="button" class="secondary-btn" data-notification-read="' + escapeHTML(row.id) + '">خواندم</button>' : '') +
      '</div>'
    ).join("") : '<p class="muted">اطلاعیه جدیدی ندارید.</p>';
  } catch (error) { console.error("Notification list failed", error); }
}

async function loadSupportConversation() {
  const target = $("supportMessages");
  if (!target || !window.driverLedgerUser?.id || window.driverLedgerUser.isLocal) return;
  try {
    if (isAdminUser()) supportOtherUserId = $("supportDriverSelect")?.value || supportOtherUserId;
    else supportOtherUserId = await window.driverLedgerSupport.getAdminId();
    if (!supportOtherUserId) {
      target.textContent = "مدیر هنوز اطلاعات پشتیبانی را ثبت نکرده است.";
      return;
    }
    const rows = await window.driverLedgerSupport.listConversation(supportOtherUserId);
    target.innerHTML = rows.length ? rows.map(row =>
      '<div class="message-item ' + (row.sender_id === window.driverLedgerUser.id ? "mine" : "") + '">' +
      '<p>' + escapeHTML(row.body) + '</p><small>' + formatDate(row.created_at) +
      (row.sender_id === window.driverLedgerUser.id ? " | شما" : " | " + (isAdminUser() ? "راننده" : "پشتیبانی")) +
      '</small></div>'
    ).join("") : '<p class="muted">هنوز پیامی در این گفتگو وجود ندارد.</p>';
    target.scrollTop = target.scrollHeight;
    await window.driverLedgerSupport.markRead(supportOtherUserId);
  } catch (error) {
    console.error("Support conversation load failed", error);
    target.textContent = "دریافت پیام‌ها انجام نشد.";
  }
}

function enableSupportSound() {
  supportSoundEnabled=true;
  localStorage.setItem("driverLedgerSoundEnabled","1");
  playSupportAlert(true);
  showMessage("صدای هشدار فعال شد.");
}

async function sendSupportMessage() {
  const body = $("supportMessageText")?.value || "";
  try {
    if (isAdminUser()) supportOtherUserId = $("supportDriverSelect")?.value || "";
    else supportOtherUserId = await window.driverLedgerSupport.getAdminId();
    if (!supportOtherUserId) return showMessage("گیرنده پیام مشخص نیست؛ مدیر باید ابتدا اطلاعات کارت را ذخیره کند.");
    await window.driverLedgerSupport.send(supportOtherUserId, body);
    $("supportMessageText").value = "";
    await loadSupportConversation();
  } catch (error) {
    showMessage(error.message || "ارسال پیام انجام نشد.");
  }
}

async function sendDriverBroadcast() {
  try {
    const count = await window.driverLedgerSupport.broadcast($("broadcastTitle")?.value, $("broadcastBody")?.value);
    $("broadcastTitle").value = "";
    $("broadcastBody").value = "";
    showMessage("اطلاعیه برای " + money(count) + " راننده ارسال شد؛ نسخه‌ای هم در پنل مدیر ثبت شد.");
    await loadNotifications();
  } catch (error) {
    showMessage(error.message || "ارسال اطلاعیه ناموفق بود.");
  }
}

async function initPaymentSupport() {
  if (!window.driverLedgerUser?.id || window.driverLedgerUser.isLocal) return;
  await loadPaymentSettings();
  await Promise.all([renderMyPaymentRequests(), loadNotifications(), loadSubscriptionStatus(), loadMyReferralInfo()]);
  if (isAdminUser()) {
    await renderAdminPaymentRequests();
    await renderAdminReferralReport();
    try {
      const accounts = await window.driverLedgerAdminData.listRegisteredDrivers();
      const select = $("supportDriverSelect");
      if (select) {
        select.innerHTML = '<option value="">انتخاب راننده</option>' + accounts
          .filter(x => x.id !== window.driverLedgerUser.id)
          .map(x => '<option value="' + escapeHTML(x.id) + '">' +
            escapeHTML(x.full_name || x.phone || "راننده") + '</option>').join("");
      }
    } catch (error) { console.error("Support driver list failed", error); }
  }
  await loadSupportConversation();
  if (!supportRealtimeChannel) {
    supportRealtimeChannel = window.driverLedgerSupport.subscribe(event => {
      if (event?.alert) playSupportAlert();
      void loadNotifications();
      void renderMyPaymentRequests();
      void loadSubscriptionStatus();
      void loadMyReferralInfo();
      if (isAdminUser()) { void renderAdminPaymentRequests(); void renderAdminReferralReport(); }
      void loadSupportConversation();
    });
  }
}

/* پشتیبان */

function exportBackup() {
  const blob = new Blob(
    [JSON.stringify(db, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "hesab-ketab-ranandeh-backup.json";
  link.click();

  URL.revokeObjectURL(url);
  showMessage("فایل پشتیبان آماده شد.");
}

function importBackup() {
  const file = $("importBackupFile").files[0];

  if (!file) {
    showMessage("ابتدا فایل پشتیبان را انتخاب کنید.");
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);

      if (
        !imported ||
        !Array.isArray(imported.drivers) ||
        !Array.isArray(imported.vehicles) ||
        !Array.isArray(imported.shifts)
      ) {
        throw new Error("فایل معتبر نیست");
      }

      if (!confirm("اطلاعات فعلی با پشتیبان جایگزین شود؟")) return;

      db = {
        ...defaultDB(),
        ...imported,
        settings: {
          ...defaultDB().settings,
          ...(imported.settings || {})
        }
      };

      saveDB();
      refreshSelects();
      renderAll();
      showMessage("بازیابی انجام شد.");
    } catch (error) {
      showMessage("فایل پشتیبان معتبر نیست.");
    }
  };

  reader.readAsText(file);
}

/* به‌روزرسانی آنلاین برنامه */
const APP_VERSION = "2.0.7";

function compareAppVersions(a, b) {
  const aa = String(a || "0").split(".").map(Number);
  const bb = String(b || "0").split(".").map(Number);
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    const diff = (aa[i] || 0) - (bb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function checkUpdate() {
  const versionEl = $("newVersion");
  const notesEl = $("updateNotes");
  if (versionEl) versionEl.textContent = "در حال بررسی...";
  if (notesEl) notesEl.textContent = "در حال دریافت اطلاعات آخرین نسخه...";
  try {
    const response = await fetch("./version.json?check=" + Date.now(), {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" }
    });
    if (!response.ok) throw new Error("version manifest unavailable");
    const release = await response.json();
    const latest = String(release.version || "");
    if (!/^\d+\.\d+\.\d+$/.test(latest)) throw new Error("invalid version");
    if (versionEl) versionEl.textContent = latest;
    if (compareAppVersions(latest, APP_VERSION) > 0) {
      if (notesEl) notesEl.textContent = release.notes || "نسخه جدید آماده دریافت است.";
      showMessage("نسخه جدید برنامه منتشر شده است. برای دریافت، «به‌روزرسانی برنامه» را بزنید.");
      return true;
    }
    if (notesEl) notesEl.textContent = "شما از آخرین نسخه منتشرشده استفاده می‌کنید.";
    showMessage("برنامه به‌روز است.");
    return false;
  } catch (error) {
    console.error("Update check failed", error);
    if (versionEl) versionEl.textContent = "نامشخص";
    if (notesEl) notesEl.textContent = "بررسی نسخه ممکن نشد؛ اتصال اینترنت و انتشار فایل نسخه را بررسی کنید.";
    showMessage("بررسی نسخه جدید انجام نشد.");
    return false;
  }
}

async function updateApp() {
  const button = $("updateAppBtn");
  if (button) button.disabled = true;
  showMessage("در حال بررسی و دریافت آخرین نسخه...");
  try {
    const response = await fetch("./version.json?refresh=" + Date.now(), {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" }
    });
    if (!response.ok) throw new Error("version manifest unavailable");
    const release = await response.json();
    const latest = String(release.version || "");
    if (!/^\d+\.\d+\.\d+$/.test(latest)) throw new Error("invalid version manifest");

    if (compareAppVersions(latest, APP_VERSION) <= 0) {
      if ($("newVersion")) $("newVersion").textContent = latest;
      if ($("updateNotes")) $("updateNotes").textContent = "شما از آخرین نسخه منتشرشده استفاده می‌کنید.";
      showMessage("برنامه به‌روز است؛ نسخه " + latest + " نصب‌شده است.");
      return;
    }

    showMessage("نسخه " + latest + " پیدا شد؛ در حال دریافت...");
    if ("serviceWorker" in navigator) {
      const registration = window.driverLedgerSWRegistration || await navigator.serviceWorker.ready;
      await registration.update();
      if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
    const refreshed = new URL(location.href);
    refreshed.searchParams.set("app_refresh", String(Date.now()));
    location.replace(refreshed.toString());
  } catch (error) {
    console.error("App update failed", error);
    showMessage("دریافت نسخه جدید انجام نشد؛ اتصال اینترنت یا انتشار نسخه را بررسی کنید.");
  } finally {
    if (button) button.disabled = false;
  }
}

/* اتصال دکمه‌ها */

function bindEvents() {
  bindNavigation();

  $("saveDriverBtn").addEventListener("click", saveDriver);
  $("cancelDriverEditBtn").addEventListener("click", clearDriverForm);
  $("driverSearch").addEventListener("input", renderDrivers);
  $("adminAccountSearch")?.addEventListener("input", () => {
    clearTimeout(adminSearchDebounce);
    adminSearchDebounce = setTimeout(() => renderAdmin(), 350);
  });
  $("subscriptionDriverList")?.addEventListener("click", event => {
    const button = event.target?.closest?.("[data-create-cloud-account]");
    if (!button) return;
    const driver = db.drivers.find(item => String(item.id) === String(button.dataset.createCloudAccount));
    if (!driver) { showMessage("اطلاعات راننده پیدا نشد."); return; }
    const phone = driver.mobile || driver.phone || "";
    if (!phone) { showMessage("برای این راننده شماره موبایل ثبت نشده است؛ ابتدا شماره را در اطلاعات راننده ثبت کنید."); return; }
    $("adminNewDriverName").value = driver.name || "";
    $("adminNewDriverPhone").value = phone;
    $("adminNewDriverName")?.scrollIntoView({behavior:"smooth",block:"center"});
    $("adminCreateDriverAccountBtn")?.focus({preventScroll:true});
    showMessage("نام و شماره راننده در فرم ساخت حساب قرار گرفت؛ دکمه ساخت حساب را بزنید.");
  });

  $("adminCreateDriverAccountBtn")?.addEventListener("click", async () => {
    const button = $("adminCreateDriverAccountBtn");
    const nameInput = $("adminNewDriverName");
    const phoneInput = $("adminNewDriverPhone");
    const panel = $("adminCreatedDriverResult");
    const fullName = String(nameInput?.value || "").trim();
    const phone = String(phoneInput?.value || "").trim();
    if (fullName.length < 2) { showMessage("نام و نام خانوادگی راننده را وارد کنید."); nameInput?.focus(); return; }
    if (!phone) { showMessage("شماره موبایل راننده را وارد کنید."); phoneInput?.focus(); return; }
    if (!window.driverLedgerAdminData?.createDriverAccount) { showMessage("امکان ساخت حساب در دسترس نیست؛ دوباره وارد حساب مدیر شوید."); return; }
    button.disabled = true;
    button.textContent = "در حال ساخت حساب…";
    if (panel) panel.textContent = "در حال ساخت حساب راننده و رمز اولیه…";
    try {
      const result = await window.driverLedgerAdminData.createDriverAccount(fullName, phone);
      if (panel) {
        panel.replaceChildren();
        const title = document.createElement("strong");
        title.textContent = "حساب " + (result.full_name || fullName) + " ساخته شد.";
        const phoneLine = document.createElement("p");
        phoneLine.textContent = "شماره ورود: " + (result.phone || phone);
        const code = document.createElement("code");
        code.dir = "ltr";
        code.textContent = result.initial_password || "";
        code.style.display = "block";
        code.style.padding = "12px";
        code.style.margin = "10px 0";
        code.style.userSelect = "all";
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "secondary-btn";
        copy.textContent = "کپی رمز اولیه";
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(result.initial_password || ""); copy.textContent = "کپی شد"; }
          catch { copy.textContent = "کپی نشد؛ رمز را دستی بردارید"; }
        });
        const note = document.createElement("p");
        note.textContent = "رمز اولیه را به راننده بدهید. برای رایگان دائمی‌کردن، فهرست حساب‌ها را پایین تازه کنید و روی «رایگان دائمی» بزنید.";
        panel.append(title, phoneLine, code, copy, note);
      }
      showMessage("حساب راننده ساخته شد. اکنون در فهرست حساب‌های ثبت‌نام‌شده نمایش داده می‌شود.");
      if (nameInput) nameInput.value = "";
      if (phoneInput) phoneInput.value = "";
      await renderAdmin();
      $("adminAccountSearch")?.scrollIntoView({behavior:"smooth",block:"center"});
    } catch (error) {
      console.error("Admin create driver account failed", error);
      const detail = error?.message || "خطای نامشخص";
      if (panel) panel.textContent = "ساخت حساب ناموفق بود: " + detail;
      showMessage("ساخت حساب انجام نشد: " + detail);
    } finally {
      button.disabled = false;
      button.textContent = "ساخت حساب و رمز اولیه";
    }
  });

  $("saveVehicleBtn").addEventListener("click", saveVehicle);
  $("cancelVehicleEditBtn").addEventListener("click", clearVehicleForm);
  $("vehicleType")?.addEventListener("change", () => refreshVehicleModelOptions());

  $("startShiftBtn").addEventListener("click", startShift);
  $("endShiftBtn").addEventListener("click", endShift);
  $("shiftVehicleType")?.addEventListener("change", updateShiftVehicleOptions);
  $("shiftDriver").addEventListener("change", updateShiftVehicleOptions);
  bindMoneyInputs();
  refreshVehicleModelOptions();
  $("dailyIncomeHistory")?.addEventListener("click", event => {
    const button = event.target.closest("[data-edit-daily-income]");
    if (button) editDailyIncomeAmount(button.dataset.editDailyIncome);
  });
  $("saveDailyIncomeBtn").addEventListener("click", saveDailyIncome);
  $("dailyIncomeDriver")?.addEventListener("change", () => { updateDailyIncomeServiceFields(); renderDailyIncomeAllocation(); });
  $("dailyIncomeDate")?.addEventListener("change", () => { updateDailyIncomeServiceFields(); renderDailyIncomeAllocation(); });
  if ($("dailyIncomeDate") && !$("dailyIncomeDate").value) $("dailyIncomeDate").value = jalaliDateText(today());
  updateDailyIncomeServiceFields();

  $("saveExpenseBtn").addEventListener("click", saveExpense);
  $("cancelExpenseEditBtn").addEventListener("click", clearExpenseForm);

  $("runReportBtn").addEventListener("click", runReport);
  bindReportJalaliCalendar();
  ["reportPeriod", "reportFrom", "reportTo", "reportDriver", "reportVehicle"].forEach(id => {
    $(id)?.addEventListener("change", runReport);
  });


  $("paymentPlan")?.addEventListener("input", () => {
    const current = String($("paymentPlan")?.value || "");
    document.querySelectorAll("[data-payment-months]").forEach(button => {
      const selected = button.dataset.paymentMonths === current;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    renderPaymentAmount();
  });
  $("paymentPlan")?.addEventListener("change", renderPaymentAmount);
  $("paymentReward")?.addEventListener("change", renderPaymentAmount);
  $("submitPaymentBtn")?.addEventListener("click", submitPaymentRequest);
  $("refreshReferralReportBtn")?.addEventListener("click", renderAdminReferralReport);
  $("savePaymentSettingsBtn")?.addEventListener("click", saveAdminPaymentSettings);
  $("sendSupportMessageBtn")?.addEventListener("click", sendSupportMessage);
  $("enableSupportSoundBtn")?.addEventListener("click", enableSupportSound);
  $("sendBroadcastBtn")?.addEventListener("click", sendDriverBroadcast);
  $("supportDriverSelect")?.addEventListener("change", () => {
    supportOtherUserId = $("supportDriverSelect").value || null;
    void loadSupportConversation();
  });
  $("saveSubscriptionSettingsBtn")
    .addEventListener("click", saveSubscriptionSettings);

  $("saveReferralBtn").addEventListener("click", saveReferral);

  $("exportBackupBtn").addEventListener("click", exportBackup);
  $("importBackupBtn").addEventListener("click", importBackup);

  $("checkUpdateBtn").addEventListener("click", checkUpdate);
  $("updateAppBtn").addEventListener("click", updateApp);

  document.addEventListener("click", event => {

    const planButton = event.target?.closest?.("[data-payment-months]");
    if (planButton) {
      const planInput = $("paymentPlan");
      if (planInput) planInput.value = planButton.dataset.paymentMonths || "1";
      document.querySelectorAll("[data-payment-months]").forEach(button => {
        button.classList.toggle("active", button === planButton);
        button.setAttribute("aria-pressed", String(button === planButton));
      });
      renderPaymentAmount();
      return;
    }
    const approveButton = event.target?.closest?.("[data-payment-approve]");
    const rejectButton = event.target?.closest?.("[data-payment-reject]");
    const notificationButton = event.target?.closest?.("[data-notification-read]");
    if (approveButton) { void reviewPayment(approveButton.dataset.paymentApprove, "approved"); return; }
    if (rejectButton) { void reviewPayment(rejectButton.dataset.paymentReject, "rejected"); return; }
    if (notificationButton) {
      window.driverLedgerSupport.markNotificationRead(notificationButton.dataset.notificationRead)
        .then(loadNotifications).catch(error => showMessage("ثبت خوانده‌شدن اطلاعیه ناموفق بود."));
      return;
    }
    const focusAccountActions = event.target?.closest?.("[data-focus-account-actions]");
    if (focusAccountActions) {
      const card = focusAccountActions.closest(".admin-account-card");
      const actions = card?.querySelector(".admin-account-actions");
      const firstAction = actions?.querySelector("button");
      actions?.scrollIntoView({ behavior: "smooth", block: "center" });
      firstAction?.focus({ preventScroll: true });
      return;
    }
    const accountToggle = event.target?.closest?.("[data-toggle-account]");
    if (accountToggle) {
      const card = accountToggle.closest(".admin-account-card");
      const actions = card?.querySelector(".admin-account-actions");
      if (actions) {
        actions.hidden = !actions.hidden;
        accountToggle.setAttribute("aria-expanded", String(!actions.hidden));
      }
      return;
    }
    const accountAction = event.target?.closest?.("[data-account-action]");
    if (accountAction?.dataset?.userId) {
      const userId = accountAction.dataset.userId;
      const action = accountAction.dataset.accountAction;
      if (action === "reset-password") {
        if (confirm("رمز فعلی این راننده عوض شود و یک رمز جدید ساخته شود؟ رمز جدید را فقط همین بار می‌بینید.")) {
          const resetButton = accountAction;
          resetButton.disabled = true;
          window.driverLedgerAdminData.resetDriverPassword(userId)
            .then(result => {
              const panel = $("adminCreatedDriverResult");
              if (!panel) return;
              panel.innerHTML = "";
              const title = document.createElement("strong");
              title.textContent = "رمز جدید برای " + (result.full_name || "راننده") + ":";
              const passwordInput = document.createElement("input");
              passwordInput.type = "text";
              passwordInput.readOnly = true;
              passwordInput.value = result.temporary_password || "";
              passwordInput.dir = "ltr";
              passwordInput.autocomplete = "off";
              passwordInput.setAttribute("aria-label", "رمز موقت راننده");
              passwordInput.style.cssText = "display:block;width:100%;box-sizing:border-box;margin:10px 0;padding:12px;font-size:18px;direction:ltr;text-align:center;user-select:all;";
              const copy = document.createElement("button");
              copy.type = "button";
              copy.className = "secondary-btn";
              copy.textContent = "کپی رمز برای ارسال";
              const legacyCopyPassword = () => {
                const helper = document.createElement("textarea");
                helper.value = passwordInput.value;
                helper.setAttribute("readonly", "");
                helper.style.cssText = "position:fixed;top:0;left:0;width:2px;height:2px;opacity:0;font-size:16px;";
                document.body.appendChild(helper);
                helper.focus();
                helper.select();
                helper.setSelectionRange(0, helper.value.length);
                let copied = false;
                try { copied = document.execCommand("copy"); } catch (_) {}
                helper.remove();
                return copied;
              };
              copy.addEventListener("click", async () => {
                const value = passwordInput.value;
                if (!value) {
                  showMessage("رمزی برای کپی وجود ندارد؛ لطفاً دوباره رمز بسازید.");
                  return;
                }
                let copied = false;
                try {
                  if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(value);
                    copied = true;
                  }
                } catch (_) {}
                if (!copied) copied = legacyCopyPassword();
                if (copied) {
                  copy.textContent = "کپی شد";
                  showMessage("رمز در حافظه کپی شد؛ در پیام صمد جای‌گذاری کنید.");
                } else {
                  passwordInput.focus();
                  passwordInput.select();
                  passwordInput.setSelectionRange(0, value.length);
                  copy.textContent = "متن انتخاب شد";
                  showMessage("کپی خودکار گوشی اجازه داده نشد؛ روی متن انتخاب‌شده نگه دارید و «کپی» را بزنید.");
                }
              });
              passwordInput.addEventListener("click", () => {
                passwordInput.focus();
                passwordInput.select();
                passwordInput.setSelectionRange(0, passwordInput.value.length);
              });
              const share = document.createElement("button");
              share.type = "button";
              share.className = "secondary-btn";
              share.textContent = "ارسال رمز";
              share.addEventListener("click", async () => {
                const message = "رمز ورود جدید حساب شما در حساب و کتاب راننده: " + passwordInput.value;
                if (navigator.share) {
                  try { await navigator.share({ title: "رمز ورود حساب راننده", text: message }); }
                  catch (error) { if (error?.name !== "AbortError") showMessage("ارسال انجام نشد؛ رمز را کپی و دستی ارسال کنید."); }
                } else {
                  passwordInput.focus();
                  passwordInput.select();
                  showMessage("امکان ارسال مستقیم در این گوشی نیست؛ رمز را کپی کنید و بفرستید.");
                }
              });
              const note = document.createElement("p");
              note.textContent = "رمز موقت را کپی کنید یا با دکمه ارسال برای راننده بفرستید. این رمز را فقط همین بار نمایش می‌دهیم؛ پس از ارسال، راننده می‌تواند رمز خودش را تغییر دهد.";
              panel.append(title, passwordInput, copy, share, note);
              panel.scrollIntoView({ behavior: "smooth", block: "center" });
              showMessage("رمز راننده بازنشانی شد.");
            })
            .catch(error => {
              console.error("Admin password reset failed", error);
              showMessage(error.message || "بازنشانی رمز ناموفق بود.");
            })
            .finally(() => { resetButton.disabled = false; });
        }
      } else if (action === "permanent") {
        if (confirm("برای این راننده دسترسی رایگان دائمی فعال شود؟")) {
          window.driverLedgerAdminData.grantPermanentAccess(userId)
            .then(() => { showMessage("دسترسی رایگان دائمی فعال شد."); renderAdmin(); })
            .catch(error => { console.error(error); showMessage("فعال‌سازی رایگان دائمی ناموفق بود: " + (error?.message || "خطای نامشخص")); });
        }
      } else if (action === "revoke-permanent") {
        if (confirm("دسترسی دائمی این راننده برداشته شود؟ سوابق قبلی باقی می‌ماند و راننده برای ادامه باید اشتراک عادی تهیه کند.")) {
          accountAction.disabled = true;
          window.driverLedgerAdminData.revokePermanentAccess(userId)
            .then(() => { showMessage("دسترسی دائمی برداشته شد؛ راننده اکنون می‌تواند اشتراک عادی تهیه کند."); renderAdmin(); })
            .catch(error => { console.error("Permanent access revoke failed", error); showMessage(error.message || "تبدیل به اشتراک عادی ناموفق بود."); })
            .finally(() => { accountAction.disabled = false; });
        }
      } else if (action === "block" || action === "unblock") {
        const reason = action === "block" ? (prompt("دلیل مسدودکردن حساب را بنویسید (اختیاری):") || "") : "";
        if (action === "unblock" || confirm("حساب این راننده مسدود شود؟")) {
          window.driverLedgerAdminData.setAccountControl(userId, { blocked: action === "block", reason })
            .then(() => { showMessage(action === "block" ? "حساب مسدود شد." : "مسدودی حساب برداشته شد."); renderAdmin(); })
            .catch(error => { console.error(error); showMessage("تغییر وضعیت حساب ناموفق بود."); });
        }
      } else if (action === "archive") {
        if (confirm("این حساب بایگانی و مسدود شود؟ حساب ورود از Supabase پاک نمی‌شود.")) {
          window.driverLedgerAdminData.setAccountControl(userId, { blocked: true, archived: true, reason: "بایگانی توسط مدیر" })
            .then(() => { showMessage("حساب بایگانی و مسدود شد."); renderAdmin(); })
            .catch(error => { console.error(error); showMessage("عملیات ناموفق بود."); });
        }
      } else if (action === "restore") {
        if (confirm("این حساب به فهرست فعال برگردد و از حالت مسدود خارج شود؟")) {
          window.driverLedgerAdminData.setAccountControl(userId, { blocked: false, archived: false, reason: "" })
            .then(() => { showMessage("حساب به فهرست فعال برگشت."); renderAdmin(); })
            .catch(error => { console.error(error); showMessage("بازگردانی حساب ناموفق بود."); });
        }
      }
      return;
    }
    const target = event.target?.closest ? event.target.closest("[data-grant-days]") : event.target;
    if (target?.dataset?.grantDays && target?.dataset?.userId) {
      const days = Number(target.dataset.grantDays);
      const userId = target.dataset.userId;
      if (confirm("اشتراک هدیه مدیریتی برای این راننده فعال شود؟ این گزینه پرداختی نیست.")) {
        window.driverLedgerAdminData?.grantSubscription(userId, days)
          .then(() => {
            showMessage("اشتراک هدیه مدیریتی فعال شد.");
            renderAdmin();
          })
          .catch(error => {
            console.error("Manual subscription grant failed", error);
            showMessage("فعال‌سازی اشتراک انجام نشد؛ دسترسی مدیر و اتصال را بررسی کنید.");
          });
      }
      return;
    }
    const monthTarget = event.target?.closest?.("[data-grant-months]");
    if (monthTarget?.dataset?.userId) {
      const userId = monthTarget.dataset.userId;
      const input = document.querySelector('[data-admin-months-input="' + CSS.escape(userId) + '"]');
      const months = Number(input?.value);
      if (!Number.isInteger(months) || months < 1 || months > 60) {
        showMessage("تعداد ماه باید عدد صحیح بین ۱ تا ۶۰ باشد.");
        return;
      }
      const days = months * 30;
      if (confirm("اشتراک مدیریتی این راننده برای " + months + " ماه تمدید شود؟")) {
        window.driverLedgerAdminData?.grantSubscription(userId, days)
          .then(() => { showMessage("تمدید " + months + " ماهه انجام شد."); renderAdmin(); })
          .catch(error => { console.error("Custom subscription grant failed", error); showMessage("تمدید اشتراک انجام نشد."); });
      }
      return;
    }
    const originalTarget = event.target;

    if (originalTarget.dataset.editDriver) editDriver(originalTarget.dataset.editDriver);
    if (originalTarget.dataset.deleteDriver) deleteDriver(originalTarget.dataset.deleteDriver);

    if (originalTarget.dataset.updateVehiclePrice) updateVehiclePrice(originalTarget.dataset.updateVehiclePrice);
    if (originalTarget.dataset.editVehicle) editVehicle(originalTarget.dataset.editVehicle);
    if (originalTarget.dataset.deleteVehicle) deleteVehicle(originalTarget.dataset.deleteVehicle);

    if (originalTarget.dataset.editExpense) editExpense(originalTarget.dataset.editExpense);
    if (originalTarget.dataset.deleteExpense) deleteExpense(originalTarget.dataset.deleteExpense);
  });
}

function renderAll() {
  refreshSelects();
  renderHome();
  renderDrivers();
  renderVehicles();
  renderExpenses();
  renderShiftHistory();
  renderDailyIncomeAllocation();
  renderAdmin();
  runReport();
}

function init() {
  const currentVersionEl = $("currentVersion");
  if (currentVersionEl) currentVersionEl.textContent = APP_VERSION;
  bindEvents();
  applyRoleVisibility();

  if ($("expenseDate")) {
    $("expenseDate").value = today();
  }

  renderAll();
  void initPaymentSupport();
  if ($("paymentDate") && !$("paymentDate").value) $("paymentDate").value = jalaliDateText(today());

  const signedInUserId = window.driverLedgerUser?.id;
  const signedInDriver = signedInUserId
    ? db.drivers.find(driver => driver.id === signedInUserId || driver.authUserId === signedInUserId)
    : null;
  if (signedInDriver) {
    ["shiftDriver", "vehicleOwner", "expenseDriver"].forEach(id => {
      const select = $(id);
      if (select && !select.value) select.value = signedInDriver.id;
    });
  }
  updateShiftVehicleOptions();
  updateShiftServiceOptions();

  if (db.activeShift) {
    gpsDistance = number(db.activeShift.distance);
    movingSeconds = number(db.activeShift.movingSeconds);
    showMessage("یک شیفت باز از قبل وجود دارد. GPS برای ادامه فعال می‌شود.");
    renderShiftStatus();
    // Resume foreground GPS tracking and elapsed-time updates after a page reload.
    startGPS();
    startTimer();
  }
}

function normalizeDB(saved) {
  const base = defaultDB();
  const source = saved && typeof saved === "object" ? saved : {};
  return {
    ...base,
    ...source,
    drivers: Array.isArray(source.drivers) ? source.drivers : [],
    vehicles: Array.isArray(source.vehicles) ? source.vehicles : [],
    shifts: Array.isArray(source.shifts) ? source.shifts : [],
    dailyIncomes: Array.isArray(source.dailyIncomes) ? source.dailyIncomes : [],
    expenses: Array.isArray(source.expenses) ? source.expenses : [],
    settings: { ...base.settings, ...(source.settings || {}) }
  };
}

function hasLedgerData(value) {
  return !!value && ["drivers", "vehicles", "shifts", "dailyIncomes", "expenses"].some(
    key => Array.isArray(value[key]) && value[key].length > 0
  );
}

function mergeLedgerData(cloudData, localData) {
  const cloud = normalizeDB(cloudData);
  const local = normalizeDB(localData);
  for (const key of ["drivers", "vehicles", "shifts", "expenses"]) {
    const rows = new Map();
    cloud[key].forEach(item => rows.set(item.id, item));
    local[key].forEach(item => rows.set(item.id, item));
    cloud[key] = Array.from(rows.values());
  }
  cloud.settings = { ...cloud.settings, ...local.settings };
  const incomeMap = new Map();
  cloud.dailyIncomes.forEach(item => incomeMap.set(item.id, item));
  local.dailyIncomes.forEach(item => incomeMap.set(item.id, item));
  cloud.dailyIncomes = Array.from(incomeMap.values());
  if (local.activeShift) cloud.activeShift = local.activeShift;
  return cloud;
}

async function startForSignedInUser(user) {
  if (!user?.id || window.__driverLedgerStartPromise) return;
  window.__driverLedgerStartPromise = (async () => {
    DB_KEY = "driver_account_v2_" + user.id;

    // Offer older single-device and local-only databases for explicit import.
    const legacy = localStorage.getItem("driver_account_v2") ||
      localStorage.getItem("driver_account_v2_local-device");
    if (!localStorage.getItem(DB_KEY) && legacy &&
        confirm("اطلاعات قبلی همین گوشی پیدا شد. به حساب فعلی منتقل شود؟")) {
      localStorage.setItem(DB_KEY, legacy);
    }

    const localRaw = localStorage.getItem(DB_KEY);
    let localData = null;
    try { localData = localRaw ? JSON.parse(localRaw) : null; } catch (_) {}

    let cloudData = null;
    let cloudLoadSucceeded = user.isLocal;
    if (!user.isLocal) {
      try {
        cloudData = await window.driverLedgerCloudSync?.load(user.id);
        cloudLoadSucceeded = true;
        window.driverLedgerCloudReadOnly = false;
      } catch (error) {
        console.error("Cloud ledger load failed", error);
        window.driverLedgerCloudReadOnly = true;
        showMessage("اتصال ابری برقرار نشد؛ اطلاعات محلی فقط برای مشاهده باز می‌شود و فعلاً به ابر نوشته نمی‌شود.");
        const status = document.getElementById("cloudSyncStatus");
        if (status) status.textContent = "اتصال ابری در دسترس نیست؛ اطلاعات محلی باز شد و نوشتن ابری متوقف است.";
      }
    }

    if (cloudData) {
      if (hasLedgerData(localData)) {
        localStorage.setItem(DB_KEY + "_local_backup", localRaw);
        if (confirm("برای این حساب اطلاعات ابری و اطلاعات همین گوشی هر دو وجود دارد. ادغام شوند؟ (در صورت رد، نسخه محلی جداگانه پشتیبان می‌ماند.)")) {
          db = mergeLedgerData(cloudData, localData);
        } else {
          db = normalizeDB(cloudData);
        }
      } else {
        db = normalizeDB(cloudData);
      }
    } else {
      db = normalizeDB(localData);
    }

    // Give each signed-in account its own driver entry so a newly
    // registered driver can start using shifts without creating a duplicate.
    const normalizeMobileForMatch = value => {
      let digits = String(value || "").replace(/\D/g, "");
      if (digits.startsWith("98")) digits = "0" + digits.slice(2);
      return digits;
    };
    const accountPhone = user.phone || user.user_metadata?.phone || "";
    let ownDriver = db.drivers.find(driver =>
      driver.authUserId === user.id ||
      (accountPhone && normalizeMobileForMatch(driver.mobile) === normalizeMobileForMatch(accountPhone))
    );
    if (!ownDriver) {
      ownDriver = {
        id: user.id,
        authUserId: user.id,
        name: user.user_metadata?.full_name || accountPhone || "راننده",
        mobile: accountPhone,
        service: "snapp",
        createdAt: new Date().toISOString()
      };
      db.drivers.unshift(ownDriver);
    } else {
      ownDriver.authUserId = user.id;
      if (!ownDriver.mobile && accountPhone) ownDriver.mobile = accountPhone;
    }

    // A driver's private ledger may contain older records linked to a
    // pre-registration local driver ID. Reattach only orphaned references
    // inside this driver's own RLS-isolated ledger to their authenticated profile.
    if (!isAdminUser()) {
      const knownDriverIds = new Set(db.drivers.map(driver => driver.id));
      const isLegacyReference = id => !id || !knownDriverIds.has(id);
      db.shifts = db.shifts.map(item =>
        isLegacyReference(item.driverId) ? { ...item, driverId: ownDriver.id } : item
      );
      db.expenses = db.expenses.map(item =>
        isLegacyReference(item.driverId) ? { ...item, driverId: ownDriver.id } : item
      );
      db.dailyIncomes = db.dailyIncomes.map(item =>
        isLegacyReference(item.driverId) ? { ...item, driverId: ownDriver.id } : item
      );
      db.vehicles = db.vehicles.map(item =>
        isLegacyReference(item.ownerId) ? { ...item, ownerId: ownDriver.id } : item
      );
    }

    init();
    if (!user.isLocal && cloudLoadSucceeded) {
      saveDB();
      const status = document.getElementById("cloudSyncStatus");
      if (status) status.textContent = "همگام‌سازی ابری فعال است؛ تغییرات پس از ذخیره به حساب شما ارسال می‌شود.";
    }
  })();
  return window.__driverLedgerStartPromise;
}

window.onDriverLedgerSignedIn = startForSignedInUser;
window.driverLedgerAuthReady?.then(session => {
  if (session?.user) startForSignedInUser(session.user);
  else if (localStorage.getItem("driverLedgerLocalMode") === "1") {
    startForSignedInUser({ id: "local-device", isLocal: true });
  }
});
document.addEventListener("DOMContentLoaded", () => {
  if (window.driverLedgerUser) startForSignedInUser(window.driverLedgerUser);
});