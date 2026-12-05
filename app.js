"use strict";

const DB_KEY = "driver_account_v2";

const defaultDB = {
  drivers: [],
  vehicles: [],
  shifts: [],
  entries: [],
  settings: {
    priceMonth: 30000,
    priceTwo: 60000,
    priceThree: 90000,
    priceYear: 360000,
    trialDays: 3,
    refCount: 10,
    refPercent: 10
  },
  activeShift: null
};

let db = loadDB();
let gpsWatch = null;
let shiftTimer = null;
let lastPosition = null;

function loadDB() {
  try {
    const saved = JSON.parse(localStorage.getItem(DB_KEY));
    return saved ? {
      ...structuredClone(defaultDB),
      ...saved,
      settings: {
        ...defaultDB.settings,
        ...(saved.settings || {})
      }
    } : structuredClone(defaultDB);
  } catch {
    return structuredClone(defaultDB);
  }
}

function saveDB() {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

function id() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function money(n) {
  return Math.round(n || 0).toLocaleString("fa-IR") + " تومان";
}

function dateFa(d = new Date()) {
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "long"
  }).format(new Date(d));
}

function timeFa(d = new Date()) {
  return new Intl.DateTimeFormat("fa-IR", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(d));
}

function safe(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function num(id) {
  return Math.max(0, Number(document.getElementById(id)?.value || 0));
}

function page(name, button) {
  document.querySelectorAll(".page").forEach(x => x.classList.remove("active"));
  document.getElementById(name)?.classList.add("active");

  document.querySelectorAll(".navigation button").forEach(x => x.classList.remove("active"));
  if (button) button.classList.add("active");

  refreshAll();
}

/* راننده‌ها */

function saveDriver() {
  const name = document.getElementById("driverName").value.trim();
  const phone = document.getElementById("driverPhone").value.trim();

  if (!name || !phone) {
    return alert("نام و موبایل را وارد کن.");
  }

  const editId = document.getElementById("editDriverId").value;

  const data = {
    id: editId || id(),
    name,
    phone,
    activity: document.getElementById("driverActivity").value,
    carId: document.getElementById("driverCar").value,
    motorId: document.getElementById("driverMotor").value
  };

  if (editId) {
    const i = db.drivers.findIndex(x => x.id === editId);
    if (i >= 0) db.drivers[i] = data;
  } else {
    db.drivers.push(data);
  }

  saveDB();
  clearDriver();
  refreshAll();

  document.getElementById("driverMessage").textContent = "راننده ذخیره شد.";
}

function clearDriver() {
  ["editDriverId", "driverName", "driverPhone"].forEach(x => {
    document.getElementById(x).value = "";
  });

  document.getElementById("driverCar").value = "";
  document.getElementById("driverMotor").value = "";
}

function editDriver(key) {
  const d = db.drivers.find(x => x.id === key);
  if (!d) return;

  document.getElementById("editDriverId").value = d.id;
  document.getElementById("driverName").value = d.name;
  document.getElementById("driverPhone").value = d.phone;
  document.getElementById("driverActivity").value = d.activity;
  document.getElementById("driverCar").value = d.carId || "";
  document.getElementById("driverMotor").value = d.motorId || "";

  page("drivers");
}

function deleteDriver(key) {
  if (!confirm("راننده حذف شود؟")) return;

  db.drivers = db.drivers.filter(x => x.id !== key);
  saveDB();
  refreshAll();
}

function renderDrivers() {
  const box = document.getElementById("driversList");
  if (!box) return;

  const q = document.getElementById("driverSearch")?.value || "";

  const list = db.drivers.filter(x =>
    x.name.includes(q) || x.phone.includes(q)
  );

  box.innerHTML = list.map(d => `
    <div class="item">
      <b>${safe(d.name)}</b>
      <p>${safe(d.phone)} - ${safe(d.activity)}</p>
      <button onclick="editDriver('${d.id}')">ویرایش</button>
      <button class="danger" onclick="deleteDriver('${d.id}')">حذف</button>
    </div>
  `).join("") || "<p>راننده‌ای ثبت نشده است.</p>";
}

/* خودرو و موتور */

function updateFuelOptions() {
  const motor = document.getElementById("vehicleType").value === "motor";

  document.getElementById("vehicleFuel").innerHTML = motor
    ? '<option value="بنزینی">بنزینی</option><option value="برقی">برقی</option>'
    : '<option value="بنزینی">بنزینی</option><option value="دوگانه‌سوز">دوگانه‌سوز</option><option value="گازسوز">گازسوز</option><option value="برقی">برقی</option>';
}

function addVehicle() {
  const name = document.getElementById("vehicleName").value.trim();

  if (!name) return alert("نام وسیله را وارد کن.");

  const price = num("vehicleValue");

  db.vehicles.push({
    id: id(),
    type: document.getElementById("vehicleType").value,
    name,
    fuel: document.getElementById("vehicleFuel").value,
    price,
    wear: num("vehicleWear"),
    consumption: num("vehicleConsumption"),
    priceHistory: [{
      price,
      date: new Date().toISOString()
    }],
    fuelPrices: {
      gasoline: 0,
      cng: 0
    }
  });

  saveDB();

  document.getElementById("vehicleName").value = "";
  document.getElementById("vehicleValue").value = "";
  document.getElementById("vehicleWear").value = "";
  document.getElementById("vehicleConsumption").value = "";

  refreshAll();
  alert("وسیله ثبت شد.");
}

function updateVehiclePrice(key) {
  const v = db.vehicles.find(x => x.id === key);
  if (!v) return;

  const answer = prompt("قیمت جدید وسیله به تومان:", v.price);
  if (answer === null) return;

  const price = Number(answer);

  if (!Number.isFinite(price) || price <= 0) {
    return alert("قیمت معتبر نیست.");
  }

  v.price = price;

  if (!Array.isArray(v.priceHistory)) {
    v.priceHistory = [];
  }

  v.priceHistory.push({
    price,
    date: new Date().toISOString()
  });

  saveDB();
  refreshAll();
}

function editVehicleSettings(key) {
  const v = db.vehicles.find(x => x.id === key);
  if (!v) return;

  const wear = prompt("استهلاک هر کیلومتر:", v.wear);
  if (wear === null) return;

  const consumption = prompt("مصرف در ۱۰۰ کیلومتر:", v.consumption);
  if (consumption === null) return;

  v.wear = Math.max(0, Number(wear) || 0);
  v.consumption = Math.max(0, Number(consumption) || 0);

  saveDB();
  refreshAll();
}

function deleteVehicle(key) {
  if (!confirm("وسیله حذف شود؟")) return;

  if (db.activeShift?.vehicleId === key) {
    return alert("این وسیله در شیفت فعال است.");
  }

  db.vehicles = db.vehicles.filter(x => x.id !== key);

  saveDB();
  refreshAll();
}

function renderVehicles() {
  const box = document.getElementById("vehicleList");
  if (!box) return;

  box.innerHTML = db.vehicles.map(v => `
    <div class="item">
      <b>${v.type === "motor" ? "🛵" : "🚗"} ${safe(v.name)}</b>
      <p>سوخت: ${safe(v.fuel)}</p>
      <p>قیمت: ${money(v.price)}</p>
      <p>استهلاک کیلومتری: ${money(v.wear)}</p>
      <p>مصرف: ${v.consumption} لیتر در ۱۰۰ کیلومتر</p>

      <button onclick="updateVehiclePrice('${v.id}')">تغییر قیمت روز</button>
      <button onclick="editVehicleSettings('${v.id}')">ویرایش تنظیمات</button>
      <button class="danger" onclick="deleteVehicle('${v.id}')">حذف</button>

      <details>
        <summary>تاریخچه قیمت</summary>
        ${(v.priceHistory || []).map(h => `
          <p>${dateFa(h.date)} - ${money(h.price)}</p>
        `).join("")}
      </details>
    </div>
  `).join("") || "<p>وسیله‌ای ثبت نشده است.</p>";
}

function fillVehicleSelects() {
  const car = document.getElementById("driverCar");
  const motor = document.getElementById("driverMotor");

  if (!car || !motor) return;

  const oldCar = car.value;
  const oldMotor = motor.value;

  car.innerHTML = '<option value="">بدون ماشین</option>' +
    db.vehicles.filter(v => v.type === "car")
      .map(v => `<option value="${v.id}">${safe(v.name)}</option>`).join("");

  motor.innerHTML = '<option value="">بدون موتور</option>' +
    db.vehicles.filter(v => v.type === "motor")
      .map(v => `<option value="${v.id}">${safe(v.name)}</option>`).join("");

  car.value = oldCar;
  motor.value = oldMotor;
}

function updateShiftVehicles() {
  const type = document.getElementById("shiftType").value;
  const box = document.getElementById("shiftVehicle");
  const old = box.value;

  box.innerHTML = db.vehicles.filter(v => v.type === type)
    .map(v => `<option value="${v.id}">${safe(v.name)}</option>`).join("");

  if (!box.options.length) {
    box.innerHTML = '<option value="">وسیله ثبت نشده</option>';
  } else if ([...box.options].some(x => x.value === old)) {
    box.value = old;
  }
}

/* شیفت */

function startShift() {
  if (db.activeShift) {
    return alert("یک شیفت هنوز باز است.");
  }

  const vehicleId = document.getElementById("shiftVehicle").value;
  const v = db.vehicles.find(x => x.id === vehicleId);

  if (!v) {
    return alert("ابتدا وسیله را ثبت و انتخاب کن.");
  }

  db.activeShift = {
    id: id(),
    vehicleId,
    vehicleName: v.name,
    vehicleType: v.type,
    fuelType: v.fuel,
    activity: document.getElementById("shiftActivity").value,
    start: new Date().toISOString(),
    end: null,
    km: 0,
    gpsKm: 0,
    manualKm: 0,
    movementSeconds: 0,
    waitingSeconds: 0,
    points: [],
    startPrice: v.price
  };

  lastPosition = null;
  saveDB();

  document.getElementById("startForm").classList.add("hidden");
  document.getElementById("runningBox").classList.remove("hidden");

  startGps();

  shiftTimer = setInterval(updateRunningInfo, 1000);
  refreshAll();
}

function updateRunningInfo() {
  const s = db.activeShift;
  if (!s) return;

  const elapsed = Math.max(
    0,
    Math.floor((Date.now() - new Date(s.start)) / 1000)
  );

  document.getElementById("runningInfo").textContent =
    `${s.vehicleName} | ${s.activity} | شروع ${timeFa(s.start)}`;

  document.getElementById("duration").textContent =
    formatDuration(elapsed);

  document.getElementById("kmNow").textContent =
    (s.km || 0).toLocaleString("fa-IR") + " کیلومتر";
}

function haversine(a, b, c, d) {
  const r = Math.PI / 180;

  const x =
    Math.sin((c - a) * r / 2) ** 2 +
    Math.cos(a * r) * Math.cos(c * r) *
    Math.sin((d - b) * r / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function startGps() {
  if (!db.activeShift) return;

  if (!navigator.geolocation) {
    document.getElementById("gpsMsg").textContent =
      "GPS پشتیبانی نمی‌شود.";
    return;
  }

  if (gpsWatch !== null) {
    navigator.geolocation.clearWatch(gpsWatch);
  }

  document.getElementById("gpsMsg").textContent = "در انتظار GPS...";

  gpsWatch = navigator.geolocation.watchPosition(pos => {
    const now = Date.now();

    const p = {
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      time: now
    };

    if (p.accuracy > 60) return;

    const s = db.activeShift;

    if (lastPosition) {
      const seconds = (now - lastPosition.time) / 1000;

      const distance = haversine(
        lastPosition.lat,
        lastPosition.lon,
        p.lat,
        p.lon
      );

      const maxDistance = Math.max(0.08, seconds * 0.00012);

      if (
        seconds > 0 &&
        seconds < 180 &&
        distance > 0.003 &&
        distance <= maxDistance
      ) {
        s.gpsKm += distance;
        s.movementSeconds += seconds;
      }
    }

    lastPosition = p;

    s.points.push(p);

    if (s.points.length > 10000) {
      s.points.shift();
    }

    s.km = (s.gpsKm || 0) + (s.manualKm || 0);

    s.waitingSeconds = Math.max(
      0,
      (Date.now() - new Date(s.start).getTime()) / 1000 -
      s.movementSeconds
    );

    saveDB();

    document.getElementById("gpsMsg").textContent =
      "GPS فعال است. آخرین ثبت: " + timeFa(now);

    updateRunningInfo();

  }, error => {
    document.getElementById("gpsMsg").textContent =
      error.code === 1
        ? "اجازه GPS داده نشده است."
        : "دریافت GPS ناموفق بود.";
  }, {
    enableHighAccuracy: true,
    maximumAge: 3000,
    timeout: 20000
  });
}

function manualDistance() {
  if (!db.activeShift) return;

  const value = Number(document.getElementById("manualKm").value);

  if (!Number.isFinite(value) || value < 0) {
    return alert("عدد معتبر وارد کن.");
  }

  db.activeShift.manualKm = value;
  db.activeShift.km =
    (db.activeShift.gpsKm || 0) + value;

  saveDB();
  updateRunningInfo();
}

function endShift() {
  const s = db.activeShift;
  if (!s) return;

  if (!confirm("پایان شیفت ثبت شود؟")) return;

  if (gpsWatch !== null) {
    navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null;
  }

  clearInterval(shiftTimer);

  s.end = new Date().toISOString();

  s.totalSeconds = Math.floor(
    (new Date(s.end) - new Date(s.start)) / 1000
  );

  s.waitingSeconds = Math.max(
    0,
    s.totalSeconds - (s.movementSeconds || 0)
  );

  s.km = (s.gpsKm || 0) + (s.manualKm || 0);

  db.shifts.push(s);
  db.activeShift = null;
  lastPosition = null;

  saveDB();

  document.getElementById("runningBox").classList.add("hidden");
  document.getElementById("startForm").classList.remove("hidden");

  refreshAll();
  alert("شیفت ذخیره شد.");
}

/* درآمد و هزینه */

function saveDaily() {
  const income = num("dailyIncome");
  const fuel = num("dailyFuel");
  const other = num("dailyOtherCost");

  if (!income && !fuel && !other) {
    return alert("مبلغی وارد کن.");
  }

  db.entries.push({
    id: id(),
    date: new Date().toISOString(),
    income,
    fuel,
    other,
    note: document.getElementById("dailyNote").value.trim()
  });

  saveDB();

  ["dailyIncome", "dailyFuel", "dailyOtherCost", "dailyNote"].forEach(x => {
    document.getElementById(x).value = "";
  });

  document.getElementById("dailyResult").textContent =
    "اطلاعات ذخیره شد.";

  refreshAll();
}

function editEntry(key) {
  const e = db.entries.find(x => x.id === key);
  if (!e) return;

  const income = prompt("درآمد:", e.income);
  if (income === null) return;

  const fuel = prompt("سوخت:", e.fuel);
  if (fuel === null) return;

  const other = prompt("سایر هزینه‌ها:", e.other);
  if (other === null) return;

  e.income = Math.max(0, Number(income) || 0);
  e.fuel = Math.max(0, Number(fuel) || 0);
  e.other = Math.max(0, Number(other) || 0);

  saveDB();
  refreshAll();
}

function deleteEntry(key) {
  if (!confirm("حساب حذف شود؟")) return;

  db.entries = db.entries.filter(x => x.id !== key);

  saveDB();
  refreshAll();
}

/* استهلاک */

function getDepreciation(s) {
  const v = db.vehicles.find(x => x.id === s.vehicleId);

  const distance = (s.km || 0) * (v?.wear || 0);

  return {
    time: 0,
    distance,
    total: distance
  };
}

/* گزارش‌ها */

function renderReports() {
  const period =
    document.getElementById("reportPeriod")?.value || "all";

  const now = new Date();

  let shifts = [...db.shifts];
  let entries = [...db.entries];

  const filter = d => {
    const date = new Date(d);

    if (period === "today") {
      return date.toDateString() === now.toDateString();
    }

    if (period === "week") {
      return now - date <= 7 * 86400000;
    }

    if (period === "month") {
      return date.getMonth() === now.getMonth() &&
        date.getFullYear() === now.getFullYear();
    }

    return true;
  };

  shifts = shifts.filter(s => filter(s.start));
  entries = entries.filter(e => filter(e.date));

  const income = entries.reduce((a, e) => a + e.income, 0);
  const fuel = entries.reduce((a, e) => a + e.fuel, 0);
  const other = entries.reduce((a, e) => a + e.other, 0);

  const km = shifts.reduce((a, s) => a + (s.km || 0), 0);

  const wear = shifts.reduce(
    (a, s) => a + getDepreciation(s).total,
    0
  );

  document.getElementById("reportSummary").innerHTML = `
    <div class="grid">
      <div class="stat">درآمد<strong>${money(income)}</strong></div>
      <div class="stat">سوخت<strong>${money(fuel)}</strong></div>
      <div class="stat">سایر هزینه‌ها<strong>${money(other)}</strong></div>
      <div class="stat">استهلاک<strong>${money(wear)}</strong></div>
      <div class="stat">سود خالص<strong>${money(income - fuel - other - wear)}</strong></div>
      <div class="stat">مسافت<strong>${km.toLocaleString("fa-IR")} کیلومتر</strong></div>
    </div>
  `;

  document.getElementById("reportList").innerHTML =
    entries.map(e => `
      <div class="item">
        <b>${dateFa(e.date)}</b>
        <p>درآمد: ${money(e.income)}</p>
        <p>سوخت: ${money(e.fuel)}</p>
        <p>سایر: ${money(e.other)}</p>
        <p>${safe(e.note)}</p>
        <button onclick="editEntry('${e.id}')">ویرایش</button>
        <button class="danger" onclick="deleteEntry('${e.id}')">حذف</button>
      </div>
    `).join("") || "<p>اطلاعاتی وجود ندارد.</p>";

  document.getElementById("allShifts").innerHTML =
    shifts.map(s => `
      <div class="item">
        <b>${safe(s.vehicleName)}</b>
        <p>${dateFa(s.start)}</p>
        <p>شروع: ${timeFa(s.start)}</p>
        <p>پایان: ${timeFa(s.end)}</p>
        <p>مسافت: ${s.km} کیلومتر</p>
        <p>حرکت: ${formatDuration(s.movementSeconds)}</p>
        <p>انتظار: ${formatDuration(s.waitingSeconds)}</p>
        <p>استهلاک: ${money(getDepreciation(s).total)}</p>
      </div>
    `).join("") || "<p>شیفتی ثبت نشده است.</p>";
}

function formatDuration(seconds = 0) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);

  return `${h.toLocaleString("fa-IR")} ساعت و ${m.toLocaleString("fa-IR")} دقیقه`;
}

/* صفحه خانه */

function refreshHome() {
  const income = db.entries.reduce((a, e) => a + e.income, 0);

  const cost = db.entries.reduce(
    (a, e) => a + e.fuel + e.other,
    0
  );

  const wear = db.shifts.reduce(
    (a, s) => a + getDepreciation(s).total,
    0
  );

  const km = db.shifts.reduce(
    (a, s) => a + (s.km || 0),
    0
  );

  document.getElementById("incomeTotal").textContent = money(income);
  document.getElementById("costTotal").textContent = money(cost + wear);
  document.getElementById("profitTotal").textContent =
    money(income - cost - wear);

  document.getElementById("kmTotal").textContent =
    km.toLocaleString("fa-IR") + " کیلومتر";

  document.getElementById("todayInfo").textContent =
    dateFa() + " | راننده‌ها: " +
    db.drivers.length.toLocaleString("fa-IR");

  const last = db.shifts[db.shifts.length - 1];

  document.getElementById("lastShift").textContent = last
    ? `${last.vehicleName} - ${last.km} کیلومتر`
    : "شیفتی ثبت نشده است.";
}

function renderShiftList() {
  const box = document.getElementById("shiftList");
  if (!box) return;

  box.innerHTML = db.shifts.slice().reverse().map(s => `
    <div class="item">
      <b>${safe(s.vehicleName)}</b>
      <p>${dateFa(s.start)} | شروع ${timeFa(s.start)}</p>
      <p>پایان ${timeFa(s.end)}</p>
      <p>مسافت ${s.km} کیلومتر</p>
    </div>
  `).join("") || "<p>شیفتی ثبت نشده است.</p>";
}

/* تنظیمات و اشتراک */

function saveSettings() {
  Object.keys(db.settings).forEach(k => {
    const el = document.getElementById(k);

    if (el) {
      db.settings[k] = Math.max(0, Number(el.value) || 0);
    }
  });

  saveDB();

  document.getElementById("settingsMsg").textContent =
    "تنظیمات ذخیره شد.";
}

function loadSettings() {
  Object.keys(db.settings).forEach(k => {
    const el = document.getElementById(k);

    if (el) {
      el.value = db.settings[k];
    }
  });
}

function renderSubscriptions() {
  const box = document.getElementById("subscriptionsList");
  if (!box) return;

  box.innerHTML = db.drivers.map(d => `
    <div class="item">
      <b>${safe(d.name)}</b>
      <p>${safe(d.phone)}</p>
      <p>پایان اشتراک: ${
        d.subscriptionEnd
          ? dateFa(d.subscriptionEnd)
          : "ثبت نشده"
      }</p>
      <button onclick="manageSubscription('${d.id}')">
        تنظیم اشتراک
      </button>
    </div>
  `).join("") || "<p>راننده‌ای ثبت نشده است.</p>";
}

function manageSubscription(key) {
  const d = db.drivers.find(x => x.id === key);
  if (!d) return;

  const days = prompt(
    "چند روز اشتراک؟ صفر برای دسترسی رایگان:",
    "30"
  );

  if (days === null) return;

  const n = Number(days);

  if (!Number.isInteger(n) || n < 0) {
    return alert("عدد معتبر نیست.");
  }

  if (n === 0) {
    d.subscriptionEnd = null;
    d.freeAccess = true;
  } else {
    const start =
      d.subscriptionEnd &&
      new Date(d.subscriptionEnd) > new Date()
        ? new Date(d.subscriptionEnd)
        : new Date();

    start.setDate(start.getDate() + n);

    d.subscriptionEnd = start.toISOString();
    d.freeAccess = false;
  }

  saveDB();
  refreshAll();
}

/* پشتیبان */

function backup() {
  const blob = new Blob(
    [JSON.stringify(db, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "hesab-ketab-backup.json";
  a.click();

  URL.revokeObjectURL(url);
}

function restoreBackup() {
  const file = document.getElementById("backupFile").files[0];

  if (!file) {
    return alert("فایل پشتیبان را انتخاب کن.");
  }

  if (!confirm("اطلاعات فعلی جایگزین شود؟")) return;

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);

      if (
        !Array.isArray(data.drivers) ||
        !Array.isArray(data.vehicles) ||
        !Array.isArray(data.shifts) ||
        !Array.isArray(data.entries)
      ) {
        throw new Error("Invalid backup");
      }

      db = {
        ...structuredClone(defaultDB),
        ...data,
        settings: {
          ...defaultDB.settings,
          ...(data.settings || {})
        }
      };

      saveDB();
      refreshAll();

      alert("بازیابی انجام شد.");

    } catch {
      alert("فایل پشتیبان معتبر نیست.");
    }
  };

  reader.readAsText(file);
}

/* یادآوری شیفت باز */

function checkOpenShift() {
  if (!db.activeShift) return;

  const hours =
    (Date.now() - new Date(db.activeShift.start)) / 3600000;

  if (
    hours >= 12 &&
    confirm("شیفت شما هنوز باز است. پایان شیفت را ثبت می‌کنی؟")
  ) {
    endShift();
  }
}

function restoreActiveShift() {
  if (!db.activeShift) return;

  document.getElementById("startForm").classList.add("hidden");
  document.getElementById("runningBox").classList.remove("hidden");

  lastPosition = null;

  updateRunningInfo();
  startGps();

  shiftTimer = setInterval(updateRunningInfo, 1000);
}

/* شروع برنامه */

function refreshAll() {
  refreshHome();
  renderDrivers();
  renderVehicles();
  fillVehicleSelects();
  updateShiftVehicles();
  renderShiftList();
  renderReports();
  renderSubscriptions();
  loadSettings();
}

document.addEventListener("DOMContentLoaded", () => {
  refreshAll();
  restoreActiveShift();
  checkOpenShift();
});