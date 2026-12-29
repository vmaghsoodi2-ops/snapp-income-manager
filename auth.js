"use strict";

(() => {
  const SUPABASE_URL = "https://fghzxpwdipkjwenlyxcq.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_PSHdYsAaSVmwoqcgQaE8rg_JQjlScB-";

  if (!window.supabase?.createClient) {
    console.error("Supabase JS SDK did not load.");
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.driverLedgerSupabase = client;

  const message = (text) => {
    const node = document.getElementById("authMessage");
    if (node) node.textContent = text;
  };

  const normalizePhone = (value) => {
    let phone = String(value || "").trim().replace(/[\s()-]/g, "");
    if (phone.startsWith("00")) phone = "+" + phone.slice(2);
    if (/^09\d{9}$/.test(phone)) phone = "+98" + phone.slice(1);
    if (/^989\d{9}$/.test(phone)) phone = "+" + phone;
    return phone;
  };

  const setSignedIn = (session) => {
    if (!session?.user) return;
    document.body.classList.add("authenticated");
    window.driverLedgerUser = session.user;
    window.driverLedgerUserId = session.user.id;
    message("ورود تأیید شد. اطلاعات حساب‌ها روی همین گوشی جداگانه نگهداری می‌شود؛ همگام‌سازی ابری هنوز فعال نیست.");
    const signOut = document.getElementById("signOutBtn");
    if (signOut) signOut.hidden = false;
    if (typeof window.onDriverLedgerSignedIn === "function") {
      window.onDriverLedgerSignedIn(session.user);
    }
  };

  const ready = new Promise((resolve) => {
    client.auth.getSession().then(({ data, error }) => {
      if (error) message("خطا در بررسی ورود: " + error.message);
      if (data?.session) setSignedIn(data.session);
      resolve(data?.session || null);
    });
  });
  window.driverLedgerAuthReady = ready;

  client.auth.onAuthStateChange((_event, session) => {
    if (session?.user) setSignedIn(session);
    else {
      document.body.classList.remove("authenticated");
      window.driverLedgerUser = null;
      window.driverLedgerUserId = null;
    }
  });

  document.getElementById("sendPhoneOtpBtn")?.addEventListener("click", async () => {
    const phone = normalizePhone(document.getElementById("authPhone")?.value);
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      message("شماره را با کد کشور وارد کن؛ نمونه: +989xxxxxxxxx");
      return;
    }
    message("در حال درخواست پیامک…");
    const { error } = await client.auth.signInWithOtp({ phone });
    message(error
      ? "پیامک ارسال نشد: " + error.message + " — فعال‌بودن سرویس پیامکی در تنظیمات Supabase لازم است."
      : "درخواست ارسال شد. اگر سرویس پیامکی تنظیم باشد، کد برایت می‌آید.");
  });

  document.getElementById("verifyPhoneOtpBtn")?.addEventListener("click", async () => {
    const phone = normalizePhone(document.getElementById("authPhone")?.value);
    const token = String(document.getElementById("phoneOtp")?.value || "").trim();
    if (!/^\d{6}$/.test(token)) return message("کد ۶ رقمی را وارد کن.");
    message("در حال بررسی کد…");
    const { data, error } = await client.auth.verifyOtp({ phone, token, type: "sms" });
    if (error) return message("کد تأیید نشد: " + error.message);
    setSignedIn(data.session);
  });

  document.getElementById("sendEmailLinkBtn")?.addEventListener("click", async () => {
    const email = String(document.getElementById("authEmail")?.value || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return message("ایمیل معتبر وارد کن.");
    message("در حال ارسال لینک ورود به ایمیل…");
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin + window.location.pathname }
    });
    message(error ? "ارسال ایمیل انجام نشد: " + error.message : "لینک ورود به ایمیلت ارسال شد. ایمیل را باز کن و روی لینک بزن.");
  });

  document.getElementById("signOutBtn")?.addEventListener("click", async () => {
    message("در حال خروج…");
    const { error } = await client.auth.signOut();
    if (error) return message("خروج انجام نشد: " + error.message);
    window.location.reload();
  });

  document.getElementById("phoneTab")?.addEventListener("click", () => {
    document.getElementById("phoneAuthPanel").hidden = false;
    document.getElementById("emailAuthPanel").hidden = true;
  });
  document.getElementById("emailTab")?.addEventListener("click", () => {
    document.getElementById("phoneAuthPanel").hidden = true;
    document.getElementById("emailAuthPanel").hidden = false;
  });
})();