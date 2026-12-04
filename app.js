
'use strict';

/* حساب و کتاب راننده - موتور اصلی برنامه */
const $ = id => document.getElementById(id);
const STORE = 'driverLedgerV2';

const defaults = {
  shifts: [],
  drivers: [],
  vehicles: [],
  dailyClosures: [],
  activeShift: null,
  settings: {
    prices: {
      month: 30000,
      twoMonths: 60000,
      threeMonths: 90000,
      year: 360000
    },
    trialDays: 3,
    referralThreshold: 10,
    referralPercent: 10
  }
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved && typeof saved === 'object') {
      return {
        ...defaults,
        ...saved,
        shifts: Array.isArray(saved.shifts) ? saved.shifts : [],
        drivers: Array.isArray(saved.drivers) ? saved.drivers : [],
        vehicles: Array.isArray(saved.vehicles) ? saved.vehicles : [],
        dailyClosures: Array.isArray(saved.dailyClosures) ? saved.dailyClosures : [],
        settings: {
          ...defaults.settings,
          ...(saved.settings || {}),
          prices: {
            ...defaults.settings.prices,
            ...(saved.settings?.prices || {})
          }
        }
      };
    }
  } catch (e) {
    console.error('خطای خواندن اطلاعات', e);
  }
  return structuredClone(defaults);
}

let state = loadState();
let activeShift = state.activeShift || null;
let selectedType = '';
let gpsWatch = null;
let gpsPoints = activeShift?.points || [];
let gpsKm = Number(activeShift?.km) || 0;

function uid() {
  return Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
}

function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('fa-IR');
}

function todayKey(d = new Date()) {
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function dateText(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('fa-IR-u-ca-persian');
}

function safe(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  }[c]));
}

function persist() {
  state.activeShift = activeShift;
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
    render();
  } catch (e) {
    alert('فضای ذخیره گوشی کافی نیست. از اطلاعات پشتیبان بگیر.');
  }
}

/* جابه‌جایی بین صفحه‌ها */
function page(id, btn) {
  document.querySelectorAll('.page').forEach(p =>
    p.classList.remove('active')
  );
  document.querySelectorAll('nav button').forEach(b =>
    b.classList.remove('active')
  );

  const target = $(id);
  if (target) target.classList.add('active');
  if (btn) btn.classList.add('active');

  render();
}

/* مدیریت وسیله‌ها */
function updateNewVehicleDefaults() {
  const type = $('newVehicleType').value;
  $('newVehicleName').placeholder =
    type === 'motor' ? 'مثلاً CG 125' : 'مثلاً پراید ۱۳۱';
  $('newVehicleWear').value = type === 'motor' ? 500 : 1000;
  $('vehicleFormTitle').textContent =
    type === 'motor' ? 'افزودن موتور جدید' : 'افزودن ماشین جدید';
}

function addVehicle() {
  const type = $('newVehicleType').value;
  const name = $('newVehicleName').value.trim();
  const fuel = $('newVehicleFuel').value;
  const wear = Number($('newVehicleWear').value);

  if (!name) return alert('نام وسیله را وارد کن.');
  if (!Number.isFinite(wear) || wear < 0)
    return alert('استهلاک معتبر وارد کن.');

  if (state.vehicles.some(v =>
    v.type === type && v.name.toLowerCase() === name.toLowerCase()
  )) return alert('این وسیله قبلاً ثبت شده است.');

  state.vehicles.push({ id: uid(), type, name, fuel, wear });
  $('newVehicleName').value = '';
  persist();
  updateDriverVehicleOptions();
  $('vehicleMsg').textContent = 'وسیله ذخیره شد.';
}

function editVehicle(id) {
  const v = state.vehicles.find(x => x.id === id);
  if (!v) return;

  const name = prompt('نام وسیله:', v.name);
  if (name === null || !name.trim()) return;

  const fuel = prompt('نوع سوخت:', v.fuel);
  if (fuel === null) return;

  const wear = Number(prompt('استهلاک هر کیلومتر:', v.wear));
  if (!Number.isFinite(wear) || wear < 0)
    return alert('عدد استهلاک معتبر نیست.');

  v.name = name.trim();
  v.fuel = fuel;
  v.wear = wear;

  state.drivers.forEach(d =>
    (d.vehicles || []).forEach(x => {
      if (x.vehicleId === id) x.vehicleName = v.name;
    })
  );

  persist();
}

function deleteVehicle(id) {
  if (!confirm('این وسیله از فهرست حذف شود؟')) return;
  state.vehicles = state.vehicles.filter(v => v.id !== id);
  state.drivers.forEach(d =>
    d.vehicles = (d.vehicles || []).filter(v => v.vehicleId !== id)
  );
  persist();
}

/* انتخاب وسیله برای راننده */
function updateDriverVehicleOptions(selected) {
  const motor = $('hasMotor');
  const car = $('hasCar');

  if (selected !== undefined) {
    motor.checked = selected.some(v => v.type === 'motor');
    car.checked = selected.some(v => v.type === 'car');
  }

  const oldM = $('motorVehicleId').value;
  const oldC = $('carVehicleId').value;

  const motors = state.vehicles.filter(v => v.type === 'motor');
  const cars = state.vehicles.filter(v => v.type === 'car');

  $('motorVehicleId').innerHTML =
    '<option value="">انتخاب موتور</option>' +
    motors.map(v => `<option value="${v.id}">${safe(v.name)}</option>`).join('');

  $('carVehicleId').innerHTML =
    '<option value="">انتخاب ماشین</option>' +
    cars.map(v => `<option value="${v.id}">${safe(v.name)}</option>`).join('');

  $('motorVehicleId').disabled = !motor.checked;
  $('carVehicleId').disabled = !car.checked;

  if (motors.some(v => v.id === oldM)) $('motorVehicleId').value = oldM;
  if (cars.some(v => v.id === oldC)) $('carVehicleId').value = oldC;

  if (selected !== undefined) {
    const m = selected.find(v => v.type === 'motor');
    const c = selected.find(v => v.type === 'car');
    if (m) $('motorVehicleId').value = m.vehicleId;
    if (c) $('carVehicleId').value = c.vehicleId;
  }
}

/* ثبت و ویرایش راننده */
function saveDriver() {
  const id = $('driverEditId').value;
  const name = $('name').value.trim();
  const phone = $('phone').value.trim();

  if (!name || !phone) return alert('نام و موبایل را وارد کن.');

  if (state.drivers.some(d => d.phone === phone && d.id !== id))
    return alert('این شماره قبلاً ثبت شده است.');

  const vehicles = [];

  if ($('hasMotor').checked) {
    const v = state.vehicles.find(x =>
      x.id === $('motorVehicleId').value && x.type === 'motor'
    );
    if (!v) return alert('موتور را انتخاب کن.');
    vehicles.push({ type: 'motor', vehicleId: v.id, vehicleName: v.name });
  }

  if ($('hasCar').checked) {
    const v = state.vehicles.find(x =>
      x.id === $('carVehicleId').value && x.type === 'car'
    );
    if (!v) return alert('ماشین را انتخاب کن.');
    vehicles.push({ type: 'car', vehicleId: v.id, vehicleName: v.name });
  }

  if (!vehicles.length) return alert('حداقل یک وسیله انتخاب کن.');

  const data = { name, phone, activity: $('activity').value, vehicles };

  if (id) {
    const old = state.drivers.find(d => d.id === id);
    if (old) Object.assign(old, data);
  } else {
    const now = new Date().toISOString();
    state.drivers.push({
      id: uid(),
      ...data,
      createdAt: now,
      subscription: {
        free: false,
        trialStart: now,
        trialDays: state.settings.trialDays,
        paidUntil: null
      }
    });
  }

  persist();
  clearDriverForm();
  $('profileMsg').textContent = 'اطلاعات راننده ذخیره شد.';
}

function editDriver(id) {
  const d = state.drivers.find(x => x.id === id);
  if (!d) return;

  $('driverEditId').value = d.id;
  $('name').value = d.name;
  $('phone').value = d.phone;
  $('activity').value = d.activity;
  updateDriverVehicleOptions(d.vehicles || []);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function clearDriverForm() {
  $('driverEditId').value = '';
  $('name').value = '';
  $('phone').value = '';
  $('activity').value = 'اسنپ';
  $('hasMotor').checked = false;
  $('hasCar').checked = false;
  updateDriverVehicleOptions([]);
}

function deleteDriver(id) {
  if (!confirm('راننده حذف شود؟')) return;
  state.drivers = state.drivers.filter(d => d.id !== id);
  if ($('driverEditId').value === id) clearDriverForm();
  persist();
}

/* شروع شیفت */
function chooseType(type) {
  selectedType = type;

  $('motorChoice').classList.toggle('selected', type === 'motor');
  $('carChoice').classList.toggle('selected', type === 'car');

  $('activityWrap').classList.remove('hidden');
  $('vehicleWrap').classList.remove('hidden');

  $('shiftActivity').innerHTML = type === 'motor'
    ? '<option>پیک موتوری</option>'
    : '<option>اسنپ</option><option>تپسی</option><option>تاکسی شهری</option><option>فعالیت شخصی</option>';

  fillVehicleSelect();
}

function fillVehicleSelect() {
  const list = state.vehicles.filter(v => v.type === selectedType);
  $('shiftVehicle').innerHTML = list.length
    ? list.map(v => `<option value="${v.id}">${safe(v.name)}</option>`).join('')
    : '<option value="">وسیله ثبت نشده است</option>';
  $('startBtn').disabled = !list.length;
}

function startShift() {
  if (activeShift) return alert('یک شیفت در حال اجراست.');
  const v = state.vehicles.find(x => x.id === $('shiftVehicle').value);
  if (!v) return alert('وسیله را انتخاب کن.');

  activeShift = {
    id: uid(),
    day: todayKey(),
    type: selectedType,
    vehicleId: v.id,
    vehicleName: v.name,
    activity: $('shiftActivity').value,
    start: new Date().toISOString(),
    end: null,
    km: 0,
    wear: v.wear,
    points: []
  };

  gpsPoints = [];
  gpsKm = 0;
  $('startForm').classList.add('hidden');
  $('runningBox').classList.remove('hidden');
  $('runningVehicle').textContent = v.name;
  $('runningStart').textContent = dateText(activeShift.start);
  $('gpsMsg').textContent = 'شیفت شروع شد. برای محاسبه مسافت GPS را فعال کن.';
  persist();
}

/* محاسبه مسافت جغرافیایی */
function distance(a, b) {
  const rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const q = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) *
    Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(q));
}

/* ثبت خودکار مسیر با GPS */
function startGps() {
  if (!activeShift) return alert('اول شیفت را شروع کن.');
  if (!navigator.geolocation)
    return alert('GPS در این مرورگر پشتیبانی نمی‌شود.');
  if (gpsWatch !== null) return;

  $('gpsMsg').textContent = 'در انتظار دریافت موقعیت GPS...';

  gpsWatch = navigator.geolocation.watchPosition(pos => {
    const p = {
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      t: pos.timestamp,
      accuracy: pos.coords.accuracy
    };

    if (p.accuracy > 60) {
      $('gpsMsg').textContent = 'دقت GPS پایین است؛ منتظر موقعیت دقیق‌تر هستیم.';
      return;
    }

    const last = gpsPoints[gpsPoints.length - 1];

    if (last) {
      const meters = distance(last, p);
      const seconds = (p.t - last.t) / 1000;

      if (meters > 3 && meters < 300 && seconds > 0) {
        gpsKm += meters / 1000;
      }
    }

    gpsPoints.push(p);
    activeShift.points = gpsPoints.slice();
    activeShift.km = gpsKm;

    $('gpsMsg').textContent =
      'GPS فعال است؛ دقت حدود ' + Math.round(p.accuracy) + ' متر';

    updateRunning();
    persist();
  }, err => {
    $('gpsMsg').textContent =
      'دریافت GPS انجام نشد. اجازه مکان را بررسی کن. مسافت دستی هم قابل ثبت است.';
  }, {
    enableHighAccuracy: true,
    maximumAge: 2000,
    timeout: 20000
  });

  $('gpsBtn').textContent = 'GPS فعال است';
}

function stopGps() {
  if (gpsWatch !== null && navigator.geolocation)
    navigator.geolocation.clearWatch(gpsWatch);
  gpsWatch = null;
  if ($('gpsBtn')) $('gpsBtn').textContent = 'فعال‌کردن GPS';
}

function saveManualKm() {
  if (!activeShift) return alert('شیفت فعالی وجود ندارد.');
  const n = Number($('manualKm').value);
  if (!Number.isFinite(n) || n < 0)
    return alert('مسافت معتبر وارد کن.');
  activeShift.km = n;
  gpsKm = n;
  updateRunning();
  persist();
}

function updateRunning() {
  if (!activeShift) return;

  $('kmNow').textContent =
    (Number(activeShift.km) || 0).toFixed(2) + ' کیلومتر';

  const mins = Math.max(0, Math.floor(
    (Date.now() - new Date(activeShift.start).getTime()) / 60000
  ));

  $('runningDuration').textContent =
    Math.floor(mins / 60).toLocaleString('fa-IR') +
    ' ساعت و ' + (mins % 60).toLocaleString('fa-IR') + ' دقیقه';
}

function endShift() {
  if (!activeShift) return;
  if (!confirm('شیفت پایان یابد؟')) return;

  stopGps();
  activeShift.end = new Date().toISOString();
  activeShift.points = gpsPoints.slice();

  if (Number($('manualKm').value) > 0)
    activeShift.km = Number($('manualKm').value);

  state.shifts.unshift(activeShift);
  activeShift = null;
  state.activeShift = null;
  gpsPoints = [];
  gpsKm = 0;
  selectedType = '';

  $('runningBox').classList.add('hidden');
  $('startForm').classList.remove('hidden');
  $('motorChoice').classList.remove('selected');
  $('carChoice').classList.remove('selected');
  $('activityWrap').classList.add('hidden');
  $('vehicleWrap').classList.add('hidden');
  $('startBtn').disabled = true;
  $('manualKm').value = '';

  persist();
  alert('پایان شیفت ثبت شد.');
}

/* گزارش روزانه */
function recalculateClosure(c) {
  const shifts = state.shifts.filter(s => s.day === c.day);

  c.kmMotor = shifts.filter(s => s.type === 'motor')
    .reduce((a, s) => a + (+s.km || 0), 0);
  c.kmCar = shifts.filter(s => s.type === 'car')
    .reduce((a, s) => a + (+s.km || 0), 0);

  c.wearMotor = shifts.filter(s => s.type === 'motor')
    .reduce((a, s) => a + (+s.km || 0) * (+s.wear || 0), 0);
  c.wearCar = shifts.filter(s => s.type === 'car')
    .reduce((a, s) => a + (+s.km || 0) * (+s.wear || 0), 0);

  c.totalIncome = (+c.incomeMotor || 0) + (+c.incomeCar || 0);
  c.totalCost = (+c.costMotor || 0) + (+c.costCar || 0) +
    c.wearMotor + c.wearCar;
  c.profit = c.totalIncome - c.totalCost;
}

function closeDay() {
  if (activeShift) return alert('اول شیفت را پایان بده.');

  const day = todayKey();
  const record = {
    day,
    date: new Date().toISOString(),
    incomeMotor: Number($('incomeMotor').value) || 0,
    incomeCar: Number($('incomeCar').value) || 0,
    costMotor: Number($('costMotor').value) || 0,
    costCar: Number($('costCar').value) || 0
  };

  const old = state.dailyClosures.find(x => x.day === day);
  if (old && !confirm('گزارش امروز جایگزین شود؟')) return;

  if (old) Object.assign(old, record);
  else state.dailyClosures.unshift(record);

  recalculateClosure(old || record);
  persist();

  $('dayResult').innerHTML =
    `<div class="okbox">
      درآمد کل: ${fmt(record.totalIncome)} تومان<br>
      هزینه و استهلاک: ${fmt(record.totalCost)} تومان<br>
      سود خالص: <b>${fmt(record.profit)} تومان</b><br>
      مسافت موتور: ${record.kmMotor.toFixed(2)} کیلومتر<br>
      مسافت ماشین: ${record.kmCar.toFixed(2)} کیلومتر
    </div>`;
}

function deleteShift(id) {
  if (!confirm('این شیفت حذف شود؟')) return;
  const s = state.shifts.find(x => x.id === id);
  state.shifts = state.shifts.filter(x => x.id !== id);
  const c = s && state.dailyClosures.find(x => x.day === s.day);
  if (c) recalculateClosure(c);
  persist();
}

function deleteClosure(day) {
  if (!confirm('گزارش این روز حذف شود؟')) return;
  state.dailyClosures = state.dailyClosures.filter(x => x.day !== day);
  persist();
}

/* اشتراک و تنظیمات */
function getSubscriptionInfo(d) {
  const s = d.subscription || {};
  if (s.free) return {
    status: 'رایگان نامحدود', remaining: 'نامحدود',
    end: 'بدون تاریخ انقضا'
  };

  const now = Date.now();
  if (s.paidUntil && new Date(s.paidUntil).getTime() > now) {
    const days = Math.ceil((new Date(s.paidUntil).getTime() - now) / 86400000);
    return {
      status: 'اشتراک فعال',
      remaining: days + ' روز',
      end: dateText(s.paidUntil)
    };
  }

  const start = new Date(s.trialStart || d.createdAt || now).getTime();
  const end = start + Math.max(0, Number(s.trialDays ?? state.settings.trialDays)) * 86400000;
  const days = Math.max(0, Math.ceil((end - now) / 86400000));

  return {
    status: days ? 'دوره آزمایشی' : 'منقضی شده',
    remaining: days + ' روز',
    end: dateText(new Date(end).toISOString())
  };
}

function toggleFreeSubscription(id) {
  const d = state.drivers.find(x => x.id === id);
  if (!d) return;
  d.subscription = d.subscription || {};

  if (!confirm('وضعیت رایگان بودن اشتراک تغییر کند؟')) return;
  d.subscription.free = !d.subscription.free;

  if (!d.subscription.free) {
    d.subscription.trialStart = new Date().toISOString();
    d.subscription.trialDays = state.settings.trialDays;
    d.subscription.paidUntil = null;
  }
  persist();
}

function addSubscriptionDays(id) {
  const d = state.drivers.find(x => x.id === id);
  if (!d) return;
  const days = Number(prompt('چند روز اضافه شود؟', 30));
  if (!Number.isInteger(days) || days < 1) return alert('تعداد روز معتبر نیست.');

  d.subscription = d.subscription || {};
  const old = d.subscription.paidUntil
    ? new Date(d.subscription.paidUntil).getTime() : 0;
  d.subscription.free = false;
  d.subscription.paidUntil =
    new Date(Math.max(Date.now(), old) + days * 86400000).toISOString();
  persist();
}

function saveAdminSettings() {
  const prices = {
    month: Number($('priceMonth').value),
    twoMonths: Number($('priceTwoMonths').value),
    threeMonths: Number($('priceThreeMonths').value),
    year: Number($('priceYear').value)
  };
  const days = Number($('trialDays').value);

  if (Object.values(prices).some(x => !Number.isFinite(x) || x < 0))
    return alert('قیمت‌ها معتبر نیستند.');
  if (!Number.isInteger(days) || days < 0 || days > 365)
    return alert('روز آزمایشی باید بین صفر تا ۳۶۵ باشد.');

  state.settings.prices = prices;
  state.settings.trialDays = days;
  persist();
  $('settingsMsg').textContent = 'تنظیمات ذخیره شد.';
}

function saveReferralSettings() {
  const count = Number($('referralThreshold').value);
  const percent = Number($('referralPercent').value);

  if (!Number.isInteger(count) || count < 1)
    return alert('تعداد باید حداقل یک باشد.');
  if (!Number.isFinite(percent) || percent < 0 || percent > 100)
    return alert('درصد باید بین صفر تا صد باشد.');

  state.settings.referralThreshold = count;
  state.settings.referralPercent = percent;
  persist();
  $('settingsMsg').textContent = 'قانون تخفیف ذخیره شد.';
}

function subDemo() {
  $('subMsg').textContent =
    'قیمت انتخابی: ' + fmt($('plan').value) + ' تومان';
}

/* نمایش اطلاعات */
function shiftHtml(s) {
  return `<div class="item">
    <b>${safe(s.vehicleName)} - ${safe(s.activity)}</b><br>
    شروع: ${dateText(s.start)}<br>
    پایان: ${dateText(s.end)}<br>
    مسافت: ${(Number(s.km) || 0).toFixed(2)} کیلومتر
    <div class="item-actions">
      <button class="danger small" onclick="deleteShift('${s.id}')">حذف شیفت</button>
    </div>
  </div>`;
}

function renderAdminSettings() {
  const p = state.settings.prices;
  $('priceMonth').value = p.month;
  $('priceTwoMonths').value = p.twoMonths;
  $('priceThreeMonths').value = p.threeMonths;
  $('priceYear').value = p.year;
  $('trialDays').value = state.settings.trialDays;
  $('referralThreshold').value = state.settings.referralThreshold;
  $('referralPercent').value = state.settings.referralPercent;

  $('plan').innerHTML = [
    ['month', 'یک ماه'],
    ['twoMonths', 'دو ماه'],
    ['threeMonths', 'سه ماه'],
    ['year', 'یک سال']
  ].map(([k, name]) =>
    `<option value="${p[k]}">${name} - ${fmt(p[k])} تومان</option>`
  ).join('');
}

function renderSubscriptions() {
  $('subscriptionsList').innerHTML = state.drivers.length
    ? state.drivers.map(d => {
      const s = getSubscriptionInfo(d);
      return `<div class="item">
        <b>${safe(d.name)}</b><br>
        موبایل: ${safe(d.phone)}<br>
        وضعیت: ${s.status}<br>
        باقی‌مانده: ${s.remaining}<br>
        پایان: ${s.end}
        <div class="item-actions">
          <button class="success" onclick="toggleFreeSubscription('${d.id}')">تغییر رایگان</button>
          <button class="secondary" onclick="addSubscriptionDays('${d.id}')">افزودن روز</button>
        </div>
      </div>`;
    }).join('')
    : 'هنوز راننده‌ای ثبت نشده است.';
}

function render() {
  renderAdminSettings();

  const key = todayKey();
  const shifts = state.shifts;
  const closures = state.dailyClosures;

  const income = closures.reduce((a, x) => a + (+x.totalIncome || 0), 0);
  const cost = closures.reduce((a, x) => a + (+x.totalCost || 0), 0);
  const km = shifts.reduce((a, s) => a + (+s.km || 0), 0);

  $('hIncome').textContent = fmt(income) + ' تومان';
  $('hCost').textContent = fmt(cost) + ' تومان';
  $('hProfit').textContent = fmt(income - cost) + ' تومان';
  $('hKm').textContent = km.toFixed(2) + ' کیلومتر';

  $('todayStatus').textContent =
    closures.some(x => x.day === key)
      ? 'گزارش امروز ثبت شده است.'
      : 'گزارش امروز هنوز ثبت نشده است.';

  $('lastShift').textContent = shifts.length
    ? shifts[0].vehicleName + '، ' + shifts[0].km + ' کیلومتر'
    : 'هنوز شیفتی ثبت نشده است.';

  const todayShifts = shifts.filter(s => s.day === key);
  $('todayShifts').innerHTML = todayShifts.length
    ? todayShifts.map(shiftHtml).join('')
    : 'هنوز شیفتی ثبت نشده است.';

  $('allShifts').innerHTML = shifts.length
    ? shifts.map(shiftHtml).join('')
    : 'هنوز شیفتی ثبت نشده است.';

  $('reportList').innerHTML = closures.length
    ? closures.map(c => `<div class="item">
      <b>گزارش ${safe(c.day)}</b><br>
      درآمد: ${fmt(c.totalIncome)} تومان<br>
      هزینه: ${fmt(c.totalCost)} تومان<br>
      سود: ${fmt(c.profit)} تومان<br>
      مسافت موتور: ${(c.kmMotor || 0).toFixed(2)} کیلومتر<br>
      مسافت ماشین: ${(c.kmCar || 0).toFixed(2)} کیلومتر
      <button class="danger small" onclick="deleteClosure('${c.day}')">حذف گزارش</button>
    </div>`).join('')
    : 'گزارشی ثبت نشده است.';

  $('driversList').innerHTML = state.drivers.length
    ? state.drivers.map(d => {
      const sub = getSubscriptionInfo(d);
      const cars = (d.vehicles || []).map(v =>
        (v.type === 'motor' ? '🛵 ' : '🚗 ') + safe(v.vehicleName)
      ).join('، ');

      return `<div class="item">
        <b>${safe(d.name)}</b><br>
        موبایل: ${safe(d.phone)}<br>
        فعالیت: ${safe(d.activity)}<br>
        وسایل: ${cars}<br>
        اشتراک: ${sub.status} - ${sub.remaining}
        <div class="item-actions">
          <button class="secondary" onclick="editDriver('${d.id}')">ویرایش</button>
          <button class="danger" onclick="deleteDriver('${d.id}')">حذف</button>
          <button class="success" onclick="addSubscriptionDays('${d.id}')">تمدید</button>
        </div>
      </div>`;
    }).join('')
    : 'هنوز راننده‌ای ثبت نشده است.';

  $('vehiclesList').innerHTML = state.vehicles.length
    ? state.vehicles.map(v => `<div class="item">
      <b>${v.type === 'motor' ? '🛵 موتور' : '🚗 ماشین'}: ${safe(v.name)}</b><br>
      سوخت: ${safe(v.fuel)}<br>
      استهلاک: ${fmt(v.wear)} تومان
      <div class="item-actions">
        <button class="secondary" onclick="editVehicle('${v.id}')">ویرایش</button>
        <button class="danger" onclick="deleteVehicle('${v.id}')">حذف</button>
      </div>
    </div>`).join('')
    : 'وسیله‌ای ثبت نشده است.';

  renderSubscriptions();

  if (activeShift) {
    $('startForm').classList.add('hidden');
    $('runningBox').classList.remove('hidden');
    $('runningVehicle').textContent = activeShift.vehicleName;
    $('runningStart').textContent = dateText(activeShift.start);
    updateRunning();
  } else {
    $('startForm').classList.remove('hidden');
    $('runningBox').classList.add('hidden');
  }
}

/* راه‌اندازی اولیه */
function initializeApp() {
  if (!state.vehicles.length) {
    ['CG 125', 'CG 150', 'CG 200', 'ویو'].forEach(name => {
      state.vehicles.push({
        id: uid(), type: 'motor', name,
        fuel: 'بنزینی', wear: 500
      });
    });
  }

  state.drivers.forEach(d => {
    if (!Array.isArray(d.vehicles)) d.vehicles = [];
    if (!d.subscription) {
      d.subscription = {
        free: false,
        trialStart: d.createdAt || new Date().toISOString(),
        trialDays: state.settings.trialDays,
        paidUntil: null
      };
    }
  });

  if (state.car?.name &&
      !state.vehicles.some(v => v.type === 'car' && v.name === state.car.name)) {
    state.vehicles.push({
      id: uid(), type: 'car', name: state.car.name,
      fuel: state.car.fuel || 'بنزینی',
      wear: Number(state.car.wear) || 1000
    });
  }

  updateNewVehicleDefaults();
  updateDriverVehicleOptions([]);
  render();

  if (activeShift) {
    $('gpsMsg').textContent =
      'شیفت قبلی باز است. برای ادامه ثبت مسیر، GPS را دوباره فعال کن.';
  }

  setInterval(() => {
    if (activeShift) updateRunning();
  }, 30000);

  window.addEventListener('beforeunload', () => {
    if (activeShift) {
      state.activeShift = activeShift;
      localStorage.setItem(STORE, JSON.stringify(state));
    }
  });
}

document.addEventListener('DOMContentLoaded', initializeApp);
