"use strict";

(() => {
  const SUPABASE_URL = "https://fghzxpwdipkjwenlyxcq.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_PSHdYsAaSVmwoqcgQaE8rg_JQjlScB-";

  const message = (text) => {
    const node = document.getElementById("authMessage");
    if (node) node.textContent = text;
    const status = document.getElementById("cloudSyncStatus");
    if (status) status.textContent = text;
  };

  const LOCAL_MODE_KEY = "driverLedgerLocalMode";
  const activateLocalMode = () => {
    localStorage.setItem(LOCAL_MODE_KEY, "1");
    document.body.classList.add("authenticated");
    window.driverLedgerUser = { id: "local-device", isLocal: true };
    window.driverLedgerUserId = "local-device";
    message("حالت محلی فعال است: اطلاعات فقط روی همین گوشی و همین مرورگر ذخیره می‌شود و به فضای ابری نمی‌رود.");
    const signOut = document.getElementById("signOutBtn");
    if (signOut) { signOut.hidden = false; signOut.textContent = "خروج از حالت محلی"; }
    if (typeof window.onDriverLedgerSignedIn === "function") window.onDriverLedgerSignedIn(window.driverLedgerUser);
  };
  const restoreLocalMode = () => {
    if (localStorage.getItem(LOCAL_MODE_KEY) !== "1") return;
    document.body.classList.add("authenticated");
    window.driverLedgerUser = { id: "local-device", isLocal: true };
    window.driverLedgerUserId = "local-device";
    const signOut = document.getElementById("signOutBtn");
    if (signOut) { signOut.hidden = false; signOut.textContent = "خروج از حالت محلی"; }
    message("حالت محلی فعال است: اطلاعات فقط روی همین گوشی و همین مرورگر ذخیره می‌شود و به فضای ابری نمی‌رود.");
  };
  document.getElementById("localModeBtn")?.addEventListener("click", activateLocalMode);

  if (!window.supabase?.createClient) {
    restoreLocalMode();
    message(localStorage.getItem(LOCAL_MODE_KEY) === "1"
      ? "حالت محلی فعال است؛ اطلاعات فقط روی همین گوشی ذخیره می‌شود."
      : "کتابخانه ورود بارگذاری نشد. اینترنت را بررسی و صفحه را دوباره باز کن.");
    console.error("Supabase JS SDK did not load.");
    window.driverLedgerAuthReady = Promise.resolve(null);
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.driverLedgerSupabase = client;

  // Create the signed-in driver's public profile row once. RLS permits a user
  // to insert only the row whose id matches their own authenticated identity.
  const ensureProfile = async (user) => {
    if (!user?.id) return;
    const { data, error } = await client
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (data) return;
    const { error: insertError } = await client.from("profiles").insert({
      id: user.id,
      phone: user.phone || null
    });
    if (insertError && insertError.code !== "23505") throw insertError;
  };

  // Admin reads are still enforced by database RLS; this helper does not
  // grant or manufacture an admin role in the browser.
  window.driverLedgerAdminData = {
    async listRegisteredDrivers() {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      const [profilesResult, subscriptionsResult] = await Promise.all([
        client.from("profiles")
          .select("id,full_name,phone,created_at")
          .order("created_at", { ascending: false }),
        client.from("subscriptions")
          .select("user_id,plan_code,status,starts_at,ends_at,amount,paid_at")
          .order("starts_at", { ascending: false })
      ]);
      if (profilesResult.error) throw profilesResult.error;
      if (subscriptionsResult.error) throw subscriptionsResult.error;
      const latest = new Map();
      for (const subscription of (subscriptionsResult.data || [])) {
        if (!latest.has(subscription.user_id)) latest.set(subscription.user_id, subscription);
      }
      return (profilesResult.data || []).map(profile => ({
        ...profile,
        subscription: latest.get(profile.id) || null
      }));
    },
    async getSubscriptionConfig() {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      const { data, error } = await client.from("app_settings")
        .select("value").eq("key", "subscription_config").maybeSingle();
      if (error) throw error;
      return data?.value || null;
    },
    async saveSubscriptionConfig(config) {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      const { error } = await client.from("app_settings").upsert({
        key: "subscription_config",
        value: config,
        updated_at: new Date().toISOString()
      }, { onConflict: "key" });
      if (error) throw error;
    },
    async grantSubscription(userId, days) {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      if (!userId || !Number.isInteger(days) || days < 1 || days > 3650) {
        throw new Error("مدت اشتراک معتبر نیست.");
      }
      const { data: current, error: readError } = await client.from("subscriptions")
        .select("ends_at,status")
        .eq("user_id", userId)
        .in("status", ["active", "trial"])
        .order("ends_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (readError) throw readError;
      const now = Date.now();
      const currentEnd = current?.ends_at ? new Date(current.ends_at).getTime() : 0;
      const startsAt = currentEnd > now ? new Date(currentEnd) : new Date(now);
      const endsAt = new Date(startsAt.getTime() + days * 86400000);
      const { error } = await client.from("subscriptions").insert({
        user_id: userId,
        plan_code: "admin_" + days + "_days",
        status: "active",
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        amount: 0,
        paid_at: null
      });
      if (error) throw error;
    }
  };

  // One private JSON ledger row per authenticated user. RLS on user_ledgers
  // restricts every read/write to auth.uid() = user_id.
  const cloudSync = (() => {
    let timer = null;
    let pending = null;
    let running = false;

    async function flush() {
      if (running || !pending) return;
      running = true;
      const item = pending;
      pending = null;
      try {
        const { error } = await client.from("user_ledgers").upsert({
          user_id: item.userId,
          data: item.data,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
        if (error) throw error;
        message("همگام‌سازی ابری انجام شد.");
      } catch (error) {
        if (!pending) pending = item;
        message("ذخیره ابری ناموفق بود؛ اتصال اینترنت یا دسترسی حساب را بررسی کن.");
        console.error("Cloud ledger sync failed", error);
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          void flush();
        }, 12000);
      } finally {
        running = false;
      }
      if (pending && !timer) void flush();
    }

    return {
      async load(userId) {
        const { data, error } = await client
          .from("user_ledgers")
          .select("data,updated_at")
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw error;
        return data?.data ?? null;
      },
      schedule(userId, data) {
        if (!userId || !data) return;
        pending = { userId, data: JSON.parse(JSON.stringify(data)) };
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          void flush();
        }, 1200);
      }
    };
  })();
  window.driverLedgerCloudSync = cloudSync;

  window.driverLedgerProfile = {
    async updateName(fullName) {
      const user = window.driverLedgerUser;
      if (!user?.id || user.isLocal) return;
      const { error } = await client.from("profiles")
        .update({ full_name: String(fullName || "").trim() })
        .eq("id", user.id);
      if (error) throw error;
    }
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
    localStorage.removeItem(LOCAL_MODE_KEY);
    document.body.classList.add("authenticated");
    window.driverLedgerUser = session.user;
    window.driverLedgerUserId = session.user.id;
    void ensureProfile(session.user).catch((error) => {
      console.error("Driver profile initialization failed", error);
      message("حساب ورود شد، اما ساخت پرونده راننده کامل نشد. اتصال را بررسی کن.");
    });
    message("ورود تأیید شد. در حال دریافت دفتر حساب از فضای ابری…");
    const signOut = document.getElementById("signOutBtn");
    if (signOut) { signOut.hidden = false; signOut.textContent = "خروج از حساب"; }
    if (typeof window.onDriverLedgerSignedIn === "function") {
      window.onDriverLedgerSignedIn(session.user);
    }
  };

  const ready = client.auth.getSession().then(({ data, error }) => {
    if (error) message("خطا در بررسی ورود: " + error.message);
    if (data?.session) setSignedIn(data.session);
    else restoreLocalMode();
    return data?.session || null;
  }).catch((error) => {
    message("بررسی ورود انجام نشد. اتصال اینترنت را بررسی و صفحه را دوباره بارگذاری کن.");
    console.error("Supabase session check failed", error);
    restoreLocalMode();
    return null;
  });
  window.driverLedgerAuthReady = ready;

  client.auth.onAuthStateChange((_event, session) => {
    if (session?.user) setSignedIn(session);
    else if (localStorage.getItem(LOCAL_MODE_KEY) !== "1") {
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
    try {
      const { error } = await client.auth.signInWithOtp({ phone });
      message(error
        ? "پیامک ارسال نشد: " + error.message + " — فعال‌بودن سرویس پیامکی در تنظیمات Supabase لازم است."
        : "درخواست ارسال شد. اگر سرویس پیامکی تنظیم باشد، کد برایت می‌آید.");
    } catch (error) {
      message("ارتباط با سرویس ورود برقرار نشد. اینترنت را بررسی کن.");
      console.error("SMS request failed", error);
    }
  });

  document.getElementById("verifyPhoneOtpBtn")?.addEventListener("click", async () => {
    const phone = normalizePhone(document.getElementById("authPhone")?.value);
    const token = String(document.getElementById("phoneOtp")?.value || "").trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return message("ابتدا شماره موبایل معتبر را وارد کن.");
    if (!/^\d{6}$/.test(token)) return message("کد ۶ رقمی را وارد کن.");
    message("در حال بررسی کد…");
    try {
      const { data, error } = await client.auth.verifyOtp({ phone, token, type: "sms" });
      if (error) return message("کد تأیید نشد: " + error.message);
      setSignedIn(data.session);
    } catch (error) {
      message("بررسی کد انجام نشد. اتصال اینترنت را بررسی کن.");
      console.error("SMS verification failed", error);
    }
  });

  document.getElementById("sendEmailLinkBtn")?.addEventListener("click", async () => {
    const email = String(document.getElementById("authEmail")?.value || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return message("ایمیل معتبر وارد کن.");
    message("در حال ارسال لینک ورود به ایمیل…");
    try {
      const { error } = await client.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin + window.location.pathname }
      });
      message(error ? "ارسال ایمیل انجام نشد: " + error.message : "لینک ورود به ایمیلت ارسال شد. ایمیل را باز کن و روی لینک بزن.");
    } catch (error) {
      message("ارسال لینک انجام نشد. اتصال اینترنت را بررسی کن.");
      console.error("Email link request failed", error);
    }
  });

  document.getElementById("signOutBtn")?.addEventListener("click", async () => {
    if (localStorage.getItem(LOCAL_MODE_KEY) === "1") {
      localStorage.removeItem(LOCAL_MODE_KEY);
      window.location.reload();
      return;
    }
    message("در حال خروج…");
    try {
      const { error } = await client.auth.signOut();
      if (error) return message("خروج انجام نشد: " + error.message);
      window.location.reload();
    } catch (error) {
      message("خروج انجام نشد. دوباره تلاش کن.");
      console.error("Sign out failed", error);
    }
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