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

  const setAuthMode = (mode) => {
    const registering = mode === "register";
    const registerFields = document.getElementById("registerFields");
    const confirmField = document.getElementById("confirmPasswordField");
    const registerButton = document.getElementById("registerPhonePasswordBtn");
    const loginButton = document.getElementById("loginPhonePasswordBtn");
    const registerTab = document.getElementById("registerTab");
    const loginTab = document.getElementById("loginTab");
    if (registerFields) registerFields.hidden = !registering;
    if (confirmField) confirmField.hidden = !registering;
    if (registerButton) registerButton.hidden = !registering;
    if (loginButton) loginButton.hidden = registering;
    if (registerTab) {
      registerTab.classList.toggle("active", registering);
      registerTab.setAttribute("aria-pressed", String(registering));
    }
    if (loginTab) {
      loginTab.classList.toggle("active", !registering);
      loginTab.setAttribute("aria-pressed", String(!registering));
    }
    const password = document.getElementById("authPassword");
    const confirm = document.getElementById("authPasswordConfirm");
    if (password) password.autocomplete = registering ? "new-password" : "current-password";
    if (confirm) confirm.value = "";
    message(registering
      ? "برای ساخت حساب، نام، شماره موبایل و یک رمز حداقل ۸ نویسه‌ای وارد کن."
      : "شماره موبایل و رمز عبوری را که هنگام ثبت‌نام انتخاب کردی وارد کن.");
  };
  document.getElementById("registerTab")?.addEventListener("click", () => setAuthMode("register"));
  document.getElementById("loginTab")?.addEventListener("click", () => setAuthMode("login"));

  setAuthMode("register");

  const LOCAL_MODE_KEY = "driverLedgerLocalMode";
  const activateLocalMode = () => {
    localStorage.setItem(LOCAL_MODE_KEY, "1");
    document.body.classList.add("authenticated");
    window.driverLedgerUser = { id: "local-device", isLocal: true };
    window.driverLedgerUserId = "local-device";
    message("حالت محلی فعال است: اطلاعات فقط روی همین گوشی و همین مرورگر ذخیره می‌شود و به فضای ابری نمی‌رود.");
    const signOut = document.getElementById("signOutBtn");
    if (signOut) { signOut.hidden = false; signOut.textContent = "خروج از حالت محلی و ورود اینترنتی"; }
    const changePasswordButton = document.getElementById("changePasswordBtn");
    if (changePasswordButton) changePasswordButton.hidden = true;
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
      .select("id,full_name")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    const fullName = String(user.user_metadata?.full_name || "").trim();
    if (data) {
      const accountPhone = user.phone || user.user_metadata?.phone || null;
      if ((fullName && data.full_name !== fullName) || accountPhone) {
        const { error: updateError } = await client.from("profiles")
          .update({ full_name: fullName || data.full_name, phone: accountPhone })
          .eq("id", user.id);
        if (updateError) throw updateError;
      }
      return;
    }
    const { error: insertError } = await client.from("profiles").insert({
      id: user.id,
      phone: user.phone || user.user_metadata?.phone || null,
      full_name: fullName || null
    });
    if (insertError && insertError.code !== "23505") throw insertError;
  };

  // Admin reads are still enforced by database RLS; this helper does not
  // grant or manufacture an admin role in the browser.
  window.driverLedgerAdminData = {
    async createDriverAccount(fullName, phone) {
      const user = window.driverLedgerUser;
      if (!user || user.isLocal || user.app_metadata?.role !== "admin") {
        throw new Error("فقط مدیر واردشده می‌تواند حساب راننده بسازد.");
      }
      const { data, error } = await client.functions.invoke("admin-create-driver-account", {
        body: { full_name: String(fullName || "").trim(), phone: normalizePhone(phone) }
      });
      if (error) {
        let detail = data?.error || error.message || "ساخت حساب ناموفق بود.";
        try {
          const response = error.context;
          if (response?.clone) {
            const payload = await response.clone().json();
            if (payload?.error) detail = payload.error;
          }
        } catch (_) {}
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async resetDriverPassword(userId) {
      const user = window.driverLedgerUser;
      if (!user || user.isLocal || user.app_metadata?.role !== "admin") {
        throw new Error("فقط مدیر واردشده می‌تواند رمز راننده را بازنشانی کند.");
      }
      if (!userId) throw new Error("حساب راننده مشخص نیست.");
      const { data, error } = await client.functions.invoke("admin-reset-driver-password", {
        body: { user_id: userId }
      });
      if (error) throw new Error(data?.error || error.message || "ساخت رمز جدید ناموفق بود.");
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async listRegisteredDrivers() {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      const [profilesResult, subscriptionsResult, referralResult, controlsResult] = await Promise.all([
        client.from("profiles")
          .select("id,full_name,phone,created_at")
          .order("created_at", { ascending: false }),
        client.from("subscriptions")
          .select("user_id,plan_code,status,starts_at,ends_at,amount,paid_at")
          .order("starts_at", { ascending: false }),
        client.from("referral_conversions").select("referrer_id,status"),
        client.from("app_settings").select("value").eq("key", "account_controls").maybeSingle()
      ]);
      if (profilesResult.error) throw profilesResult.error;
      if (subscriptionsResult.error) throw subscriptionsResult.error;
      if (referralResult.error) throw referralResult.error;
      if (controlsResult.error) throw controlsResult.error;
      const accountControls = controlsResult.data?.value || {};
      const latest = new Map();
      const now = Date.now();
      for (const subscription of (subscriptionsResult.data || [])) {
        const usable = ["active", "trial"].includes(subscription.status) &&
          (!subscription.ends_at || new Date(subscription.ends_at).getTime() > now);
        const previous = latest.get(subscription.user_id);
        const previousUsable = previous && ["active", "trial"].includes(previous.status) &&
          (!previous.ends_at || new Date(previous.ends_at).getTime() > now);
        // Prefer a valid entitlement over a later-dated expired history row.
        if (!previous || (usable && !previousUsable)) latest.set(subscription.user_id, subscription);
      }
      const paidCounts = new Map();
      for (const conversion of (referralResult.data || [])) {
        if (conversion.status === "paid") paidCounts.set(conversion.referrer_id, (paidCounts.get(conversion.referrer_id) || 0) + 1);
      }
      return (profilesResult.data || []).map(profile => ({
        ...profile,
        subscription: latest.get(profile.id) || null,
        paid_referrals: paidCounts.get(profile.id) || 0,
        account_control: accountControls[profile.id] || {}
      }));
    },
    async setAccountControl(userId, values) {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      if (!userId || userId === window.driverLedgerUser.id) {
        throw new Error("حساب مدیر اصلی قابل مسدودکردن نیست.");
      }
      const { data, error } = await client.from("app_settings")
        .select("value").eq("key", "account_controls").maybeSingle();
      if (error) throw error;
      const controls = data?.value && typeof data.value === "object" ? { ...data.value } : {};
      controls[userId] = {
        blocked: !!values.blocked,
        archived: !!values.archived,
        reason: String(values.reason || "").trim().slice(0, 300),
        updated_at: new Date().toISOString(),
        updated_by: window.driverLedgerUser.id
      };
      const { error: saveError } = await client.from("app_settings").upsert({
        key: "account_controls", value: controls, updated_at: new Date().toISOString()
      }, { onConflict: "key" });
      if (saveError) throw saveError;
    },
    async getMyAccountStatus() {
      const { data, error } = await client.rpc("get_my_account_status");
      if (error) throw error;
      return data || { blocked: false, reason: "" };
    },
    async grantPermanentAccess(userId) {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      if (!userId) throw new Error("حساب راننده مشخص نیست.");

      const { data: activeRows, error: readError } = await client.from("subscriptions")
        .select("id")
        .eq("user_id", userId)
        .in("status", ["active", "trial"]);
      if (readError) throw readError;

      if (activeRows?.length) {
        const { error: closeError } = await client.from("subscriptions")
          .update({ status: "expired" })
          .eq("user_id", userId)
          .in("status", ["active", "trial"]);
        if (closeError) throw closeError;
      }

      await this.setAccountControl(userId, { blocked: false, archived: false, reason: "" });

      const { error } = await client.from("subscriptions").insert({
        user_id: userId,
        plan_code: "admin_permanent",
        status: "active",
        starts_at: new Date().toISOString(),
        ends_at: null,
        amount: 0,
        paid_at: null
      });
      if (error) throw error;
    },
    async revokePermanentAccess(userId) {
      if (window.driverLedgerUser?.app_metadata?.role !== "admin") {
        throw new Error("دسترسی مدیر تأیید نشده است.");
      }
      if (!userId || userId === window.driverLedgerUser.id) {
        throw new Error("حساب راننده مشخص نیست یا امکان تغییر حساب مدیر وجود ندارد.");
      }
      const { data: rows, error: readError } = await client.from("subscriptions")
        .select("id")
        .eq("user_id", userId)
        .eq("plan_code", "admin_permanent")
        .eq("status", "active");
      if (readError) throw readError;
      if (!rows?.length) throw new Error("برای این راننده اشتراک دائمی فعالی پیدا نشد.");
      const { error } = await client.from("subscriptions")
        .update({ status: "expired" })
        .eq("user_id", userId)
        .eq("plan_code", "admin_permanent")
        .eq("status", "active");
      if (error) throw error;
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
        .select("id,ends_at,status,plan_code")
        .eq("user_id", userId)
        .in("status", ["active", "trial"])
        .order("starts_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (readError) throw readError;
      const now = Date.now();
      // A permanent admin grant has no end date. When changing that account
      // back to a paid/time-limited plan, close the permanent row first so it
      // cannot mask the newly granted subscription in later status lookups.
      if (current?.plan_code === "admin_permanent" && current?.id) {
        const { error: closeError } = await client.from("subscriptions")
          .update({ status: "expired" }).eq("id", current.id).eq("user_id", userId);
        if (closeError) throw closeError;
      }
      const currentEnd = current?.plan_code === "admin_permanent" ? 0 :
        (current?.ends_at ? new Date(current.ends_at).getTime() : 0);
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


  const requireSignedIn = () => {
    const user = window.driverLedgerUser;
    if (!user?.id || user.isLocal) throw new Error("برای این بخش باید با حساب اینترنتی وارد شوید؛ حالت محلی فقط روی همین دستگاه است.");
    return user;
  };
  const requireAdmin = () => {
    const user = requireSignedIn();
    if (user.app_metadata?.role !== "admin") throw new Error("دسترسی مدیر تأیید نشده است.");
    return user;
  };

  window.driverLedgerPayments = {
    async getMyReferralInfo() {
      const user=requireSignedIn();
      const [codeResult,conversionResult,rewardResult]=await Promise.all([
        client.from("referral_codes").select("code,active").eq("user_id",user.id).maybeSingle(),
        client.from("referral_conversions").select("id,status").eq("referrer_id",user.id),
        client.from("referral_rewards").select("id,discount_type,discount_value,uses_remaining,milestone")
          .eq("user_id",user.id).gt("uses_remaining",0).order("created_at",{ascending:true})
      ]);
      if(codeResult.error) throw codeResult.error;
      if(conversionResult.error) throw conversionResult.error;
      if(rewardResult.error) throw rewardResult.error;
      return {code:codeResult.data?.code||"",active:!!codeResult.data?.active,
        paidCount:(conversionResult.data||[]).filter(x=>x.status==="paid").length,
        totalCount:(conversionResult.data||[]).length,rewards:rewardResult.data||[]};
    },
    async getSettings() {
      const { data, error } = await client.from("payment_settings")
        .select("bank_name,card_number,card_holder,support_admin_user_id,subscription_config").eq("id", true).maybeSingle();
      if (error) throw error;
      return data || {};
    },
    async getMySubscription() {
      const user=requireSignedIn();
      const {data,error}=await client.from("subscriptions")
        .select("plan_code,status,starts_at,ends_at,amount")
        .eq("user_id",user.id).order("starts_at",{ascending:false}).limit(100);
      if(error) throw error;
      const rows = data || [];
      const now = Date.now();
      return rows.find(row => ["active","trial"].includes(row.status) &&
        (!row.ends_at || new Date(row.ends_at).getTime() > now)) || rows[0] || null;
    },
    async syncSubscriptionConfig(config) {
      requireAdmin();
      const current=await window.driverLedgerPayments.getSettings();
      const {error}=await client.from("payment_settings").upsert({
        id:true,
        bank_name:current.bank_name||"",
        card_number:current.card_number||"",
        card_holder:current.card_holder||"",
        support_admin_user_id:window.driverLedgerUser.id,
        subscription_config:config,
        updated_at:new Date().toISOString()
      },{onConflict:"id"});
      if(error) throw error;
    },
    async saveSettings(values) {
      const user = requireAdmin();
      const row = {
        id: true,
        bank_name: String(values.bank_name || "").trim(),
        card_number: String(values.card_number || "").replace(/[^0-9]/g, ""),
        card_holder: String(values.card_holder || "").trim(),
        support_admin_user_id: user.id,
        subscription_config: (await window.driverLedgerAdminData.getSubscriptionConfig()) || {},
        updated_at: new Date().toISOString()
      };
      if (row.card_number && !/^\d{16}$/.test(row.card_number)) throw new Error("شماره کارت باید ۱۶ رقم باشد.");
      const { error } = await client.from("payment_settings").upsert(row, { onConflict: "id" });
      if (error) throw error;
      return row;
    },
    async submit({ file, amount, months, transferredAt, tracking, referralCode, rewardId }) {
      const user = requireSignedIn();
      if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024) throw new Error("فایل رسید باید حداکثر ۵ مگابایت باشد.");
      const allowed = ["image/jpeg","image/png","image/webp","application/pdf"];
      if (!allowed.includes(file.type)) throw new Error("فقط JPG، PNG، WEBP یا PDF مجاز است.");
      const ext = file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g,"") || "file";
      const path = user.id + "/" + crypto.randomUUID() + "." + ext;
      const { error: uploadError } = await client.storage.from("payment-receipts").upload(path,file,{contentType:file.type,upsert:false});
      if (uploadError) throw uploadError;
      const { data, error } = await client.from("payment_requests").insert({
        user_id:user.id, amount:Number(amount), plan_months:Number(months),
        transferred_at:transferredAt, transaction_ref:String(tracking||"").trim()||null,
        receipt_path:path, referral_code:String(referralCode||"").trim()||null, referral_reward_id:rewardId||null
      }).select("id,status,created_at").single();
      if (error) {
        await client.storage.from("payment-receipts").remove([path]);
        throw error;
      }
      return data;
    },
    async listMine() {
      const user = requireSignedIn();
      const { data, error } = await client.from("payment_requests")
        .select("id,amount,plan_months,transferred_at,transaction_ref,status,admin_note,created_at,reviewed_at")
        .eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
      if (error) throw error;
      return data || [];
    },
    async listForAdmin() {
      requireAdmin();
      const { data, error } = await client.from("payment_requests")
        .select("id,user_id,amount,plan_months,transferred_at,transaction_ref,receipt_path,status,admin_note,created_at,discount_amount")
        .order("created_at",{ascending:false}).limit(100);
      if (error) throw error;
      const ids=[...new Set((data||[]).map(x=>x.user_id))];
      let profiles=[];
      if(ids.length){
        const result=await client.from("profiles").select("id,full_name,phone").in("id",ids);
        if(result.error) throw result.error;
        profiles=result.data||[];
      }
      const map=new Map(profiles.map(x=>[x.id,x]));
      const items=[];
      for(const row of data||[]){
        const signed=await client.storage.from("payment-receipts").createSignedUrl(row.receipt_path,300);
        items.push({...row,profile:map.get(row.user_id)||{},receipt_url:signed.error?null:signed.data?.signedUrl||null});
      }
      return items;
    },
    async listReferralReportForAdmin() {
      requireAdmin();
      const [codesResult, conversionsResult, requestsResult] = await Promise.all([
        client.from("referral_codes").select("id,user_id,code,active,created_at").order("created_at",{ascending:true}),
        client.from("referral_conversions").select("id,referral_code_id,referrer_id,referred_id,status,paid_at,created_at").order("created_at",{ascending:false}),
        client.from("payment_requests").select("id,user_id,referral_code,status,created_at,reviewed_at").not("referral_code","is",null).order("created_at",{ascending:false}).limit(500)
      ]);
      if(codesResult.error) throw codesResult.error;
      if(conversionsResult.error) throw conversionsResult.error;
      if(requestsResult.error) throw requestsResult.error;
      const codes=codesResult.data||[], conversions=conversionsResult.data||[], requests=requestsResult.data||[];
      const ids=[...new Set([...codes.map(x=>x.user_id),...conversions.flatMap(x=>[x.referrer_id,x.referred_id]),...requests.map(x=>x.user_id)].filter(Boolean))];
      let profiles=[];
      if(ids.length){
        const result=await client.from("profiles").select("id,full_name,phone").in("id",ids);
        if(result.error) throw result.error;
        profiles=result.data||[];
      }
      const profileMap=new Map(profiles.map(x=>[x.id,x]));
      const codeMap=new Map(codes.map(x=>[String(x.code).toUpperCase(),x]));
      const rows=new Map();
      for(const item of conversions){
        rows.set(item.referred_id,{referrer_id:item.referrer_id,referred_id:item.referred_id,code:codes.find(c=>c.id===item.referral_code_id)?.code||"",status:item.status==="paid"?"paid":"registered",created_at:item.created_at,paid_at:item.paid_at});
      }
      for(const request of requests){
        const code=codeMap.get(String(request.referral_code||"").trim().toUpperCase());
        if(!code || code.user_id===request.user_id) continue;
        const prior=rows.get(request.user_id)||{};
        rows.set(request.user_id,{...prior,referrer_id:code.user_id,referred_id:request.user_id,code:code.code,
          status:request.status==="approved"?"paid":request.status==="pending"?"pending":request.status==="rejected"?"rejected":(prior.status||"registered"),
          created_at:request.created_at||prior.created_at,reviewed_at:request.reviewed_at||null});
      }
      const items=[...rows.values()].map(x=>({...x,referrer:profileMap.get(x.referrer_id)||{},referred:profileMap.get(x.referred_id)||{}}))
        .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
      const summaries=codes.map(code=>{
        const mine=items.filter(x=>x.referrer_id===code.user_id);
        return {...code,profile:profileMap.get(code.user_id)||{},
          totalCount:mine.length,paidCount:mine.filter(x=>x.status==="paid").length,
          pendingCount:mine.filter(x=>x.status==="pending").length,
          rejectedCount:mine.filter(x=>x.status==="rejected").length};
      }).sort((a,b)=>b.totalCount-a.totalCount);
      return {summaries,items};
    },
    async review(id,status,note) {
      requireAdmin();
      if(!["approved","rejected"].includes(status)) throw new Error("وضعیت بررسی معتبر نیست.");
      const { error } = await client.from("payment_requests").update({
        status,admin_note:String(note||"").trim()||null,reviewed_at:new Date().toISOString()
      }).eq("id",id).eq("status","pending");
      if(error) throw error;
    }
  };

  window.driverLedgerSupport = {
    async getAdminId() {
      const settings=await window.driverLedgerPayments.getSettings();
      return settings.support_admin_user_id || null;
    },
    async listConversation(otherUserId) {
      const user=requireSignedIn();
      if(!otherUserId) throw new Error("طرف گفتگو مشخص نیست.");
      const {data,error}=await client.from("chat_messages").select("id,sender_id,recipient_id,body,read_at,created_at")
        .or("and(sender_id.eq."+user.id+",recipient_id.eq."+otherUserId+"),and(sender_id.eq."+otherUserId+",recipient_id.eq."+user.id+")")
        .order("created_at",{ascending:true}).limit(200);
      if(error) throw error;
      return data||[];
    },
    async send(otherUserId,body) {
      const user=requireSignedIn();
      const text=String(body||"").trim();
      if(!otherUserId||otherUserId===user.id||!text||text.length>2000) throw new Error("متن یا گیرنده پیام معتبر نیست.");
      const {error}=await client.from("chat_messages").insert({sender_id:user.id,recipient_id:otherUserId,body:text});
      if(error) throw error;
    },
    async markRead(otherUserId) {
      const user=requireSignedIn();
      const {error}=await client.from("chat_messages").update({read_at:new Date().toISOString()})
        .eq("recipient_id",user.id).eq("sender_id",otherUserId).is("read_at",null);
      if(error) throw error;
    },
    async listNotifications() {
      const user=requireSignedIn();
      const {data,error}=await client.from("user_notifications").select("id,title,body,kind,read_at,created_at")
        .eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
      if(error) throw error;
      return data||[];
    },
    async markNotificationRead(id) {
      const user=requireSignedIn();
      const {error}=await client.from("user_notifications").update({read_at:new Date().toISOString()})
        .eq("id",id).eq("user_id",user.id);
      if(error) throw error;
    },
    async broadcast(title,body) {
      requireAdmin();
      const cleanTitle=String(title||"").trim(), cleanBody=String(body||"").trim();
      if(!cleanTitle||!cleanBody||cleanTitle.length>120||cleanBody.length>2000) throw new Error("عنوان و متن اطلاعیه را کامل وارد کنید.");
      const {data,error}=await client.from("profiles").select("id");
      if(error) throw error;
      const recipients=(data||[]);
      const rows=recipients.map(x=>({
        user_id:x.id,title:cleanTitle,body:cleanBody,kind:"announcement"
      }));
      if(!rows.some(x=>x.user_id!==window.driverLedgerUser.id)) throw new Error("هنوز راننده ثبت‌نام‌شده‌ای وجود ندارد.");
      const result=await client.from("user_notifications").insert(rows);
      if(result.error) throw result.error;
      return rows.filter(x=>x.user_id!==window.driverLedgerUser.id).length;
    },
    subscribe(onChange) {
      const user=requireSignedIn();
      const refresh=payload=>onChange(payload);
      const alert=payload=>onChange({...payload,alert:true});
      let channel=client.channel("driver-ledger-live-"+user.id)
        .on("postgres_changes",{event:"INSERT",schema:"public",table:"chat_messages",filter:"recipient_id=eq."+user.id},alert)
        .on("postgres_changes",{event:"INSERT",schema:"public",table:"chat_messages",filter:"sender_id=eq."+user.id},refresh)
        .on("postgres_changes",{event:"INSERT",schema:"public",table:"user_notifications",filter:"user_id=eq."+user.id},alert)
        .on("postgres_changes",{event:"INSERT",schema:"public",table:"referral_rewards",filter:"user_id=eq."+user.id},alert);
      if(user.app_metadata?.role==="admin") {
        channel=channel.on("postgres_changes",{event:"*",schema:"public",table:"payment_requests"},alert);
      } else {
        channel=channel.on("postgres_changes",{event:"*",schema:"public",table:"payment_requests",filter:"user_id=eq."+user.id},alert);
      }
      return channel.subscribe();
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
    const digits = String(value || "").replace(/[۰-۹٠-٩]/g, digit => {
      const persian = "۰۱۲۳۴۵۶۷۸۹".indexOf(digit);
      if (persian >= 0) return String(persian);
      return String("٠١٢٣٤٥٦٧٨٩".indexOf(digit));
    });
    let phone = digits.trim().replace(/[\s()-]/g, "");
    if (phone.startsWith("00")) phone = "+" + phone.slice(2);
    if (/^09\d{9}$/.test(phone)) phone = "+98" + phone.slice(1);
    if (/^989\d{9}$/.test(phone)) phone = "+" + phone;
    return phone;
  };

  // Supabase's native phone provider requires an SMS gateway (for example
  // Twilio). To keep the driver's familiar phone + password experience
  // without SMS, use a deterministic internal email identity. No email is
  // sent; Supabase Email confirmations must be disabled in Auth settings.
  const accountEmailForPhone = (phone) =>
    "p" + phone.replace(/\D/g, "") + "@accounts.driver-ledger.invalid";

  const setSignedIn = async (session) => {
    if (!session?.user) return;
    try {
      const { data: accountStatus, error: statusError } = await client.rpc("get_my_account_status");
      if (statusError) throw statusError;
      if (accountStatus?.blocked) {
        await client.auth.signOut();
        document.body.classList.remove("authenticated");
        window.driverLedgerUser = null;
        window.driverLedgerUserId = null;
        message("این حساب توسط مدیر مسدود شده است. " + (accountStatus.reason || "برای پیگیری با پشتیبانی تماس بگیرید."));
        return;
      }
    } catch (error) {
      console.error("Driver account status check failed", error);
      // Keep ordinary sign-in available if the account-control migration has
      // not been applied yet; server-side ledger policies still protect data
      // after the migration is installed.
    }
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
    const changePasswordButton = document.getElementById("changePasswordBtn");
    if (changePasswordButton) changePasswordButton.hidden = false;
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

  document.getElementById("registerPhonePasswordBtn")?.addEventListener("click", async () => {
    const fullName = String(document.getElementById("authFullName")?.value || "").trim();
    const phone = normalizePhone(document.getElementById("authPhone")?.value);
    const password = String(document.getElementById("authPassword")?.value || "");
    const confirmation = String(document.getElementById("authPasswordConfirm")?.value || "");
    if (fullName.length < 2) return message("نام و نام خانوادگی را کامل وارد کن.");
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return message("شماره موبایل معتبر وارد کن؛ نمونه: 0912xxxxxxx");
    if (password.length < 8) return message("رمز عبور باید حداقل ۸ نویسه داشته باشد.");
    if (password !== confirmation) return message("تکرار رمز عبور با رمز اصلی یکسان نیست.");
    message("در حال ساخت حساب بدون ارسال پیامک…");
    try {
      const { data, error } = await client.auth.signUp({
        email: accountEmailForPhone(phone),
        password,
        options: { data: { full_name: fullName, phone } }
      });
      if (error) {
        const text = /already|registered|exists/i.test(error.message)
          ? "این شماره قبلاً حساب دارد؛ از بخش «ورود» استفاده کن."
          : "ثبت‌نام انجام نشد: " + error.message;
        return message(text);
      }
      if (!data?.session) {
        return message("حساب ساخته شد، اما ورود خودکار فعال نشد. در Supabase باید Email provider روشن و Confirm email خاموش باشد؛ سپس با همین شماره و رمز وارد شو.");
      }
      setSignedIn(data.session);
      message("ثبت‌نام انجام شد؛ خوش آمدی.");
    } catch (error) {
      console.error("Phone/password signup failed", error);
      message("ثبت‌نام انجام نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.");
    }
  });

  document.getElementById("loginPhonePasswordBtn")?.addEventListener("click", async () => {
    const phone = normalizePhone(document.getElementById("authPhone")?.value);
    const password = String(document.getElementById("authPassword")?.value || "");
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return message("شماره موبایل معتبر وارد کن.");
    if (!password) return message("رمز عبور را وارد کن.");
    message("در حال ورود به حساب…");
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: accountEmailForPhone(phone),
        password
      });
      if (error) return message("ورود انجام نشد؛ شماره یا رمز عبور را بررسی کن. اگر حساب قبلاً با روش پیامکی ساخته شده، ممکن است نیاز به انتقال حساب داشته باشد.");
      setSignedIn(data.session);
      message("ورود موفق بود؛ اطلاعات حساب در حال بارگذاری است.");
    } catch (error) {
      console.error("Phone/password login failed", error);
      message("ورود انجام نشد. اتصال اینترنت را بررسی کن.");
    }
  });

  const passwordPanel = document.getElementById("changePasswordPanel");
  const passwordMessage = (text) => {
    const node = document.getElementById("changePasswordMessage");
    if (node) node.textContent = text;
  };
  document.getElementById("changePasswordBtn")?.addEventListener("click", () => {
    if (!window.driverLedgerUser || window.driverLedgerUser.isLocal) {
      return message("برای تغییر رمز باید با حساب اینترنتی وارد شوی.");
    }
    if (passwordPanel) passwordPanel.hidden = false;
    passwordMessage("");
  });
  document.getElementById("cancelChangePasswordBtn")?.addEventListener("click", () => {
    if (passwordPanel) passwordPanel.hidden = true;
    ["currentPassword","newPassword","confirmNewPassword"].forEach(id => {
      const field = document.getElementById(id);
      if (field) field.value = "";
    });
    passwordMessage("");
  });
  document.getElementById("saveNewPasswordBtn")?.addEventListener("click", async () => {
    const user = window.driverLedgerUser;
    if (!user || user.isLocal || !user.email) return passwordMessage("حساب اینترنتی معتبر پیدا نشد؛ دوباره وارد شو.");
    const current = String(document.getElementById("currentPassword")?.value || "");
    const next = String(document.getElementById("newPassword")?.value || "");
    const confirm = String(document.getElementById("confirmNewPassword")?.value || "");
    if (!current) return passwordMessage("رمز فعلی را وارد کن.");
    if (next.length < 8) return passwordMessage("رمز جدید باید حداقل ۸ نویسه داشته باشد.");
    if (next !== confirm) return passwordMessage("تکرار رمز جدید یکسان نیست.");
    if (next === current) return passwordMessage("رمز جدید باید با رمز فعلی متفاوت باشد.");
    passwordMessage("در حال بررسی رمز فعلی و ذخیره رمز جدید…");
    try {
      const { error: verifyError } = await client.auth.signInWithPassword({ email: user.email, password: current });
      if (verifyError) return passwordMessage("رمز فعلی درست نیست؛ تغییر رمز انجام نشد.");
      const { error: updateError } = await client.auth.updateUser({ password: next });
      if (updateError) return passwordMessage("ذخیره رمز جدید انجام نشد: " + updateError.message);
      passwordMessage("رمز عبور با موفقیت تغییر کرد. از این پس با رمز جدید وارد شو.");
      ["currentPassword","newPassword","confirmNewPassword"].forEach(id => {
        const field = document.getElementById(id);
        if (field) field.value = "";
      });
    } catch (error) {
      console.error("Driver password update failed", error);
      passwordMessage("تغییر رمز انجام نشد؛ اتصال اینترنت را بررسی و دوباره تلاش کن.");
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

  document.getElementById("adminCreateDriverAccountBtn")?.addEventListener("click", async () => {
    const nameField = document.getElementById("adminNewDriverName");
    const phoneField = document.getElementById("adminNewDriverPhone");
    const result = document.getElementById("adminCreatedDriverResult");
    const button = document.getElementById("adminCreateDriverAccountBtn");
    if (!result) return;
    result.textContent = "در حال ساخت حساب امن راننده…";
    if (button) button.disabled = true;
    try {
      const created = await window.driverLedgerAdminData.createDriverAccount(nameField?.value, phoneField?.value);
      result.innerHTML = "";
      const heading = document.createElement("strong");
      heading.textContent = "حساب ساخته شد؛ رمز اولیه را همین حالا به راننده بده و در جای امن نگهدار:";
      const details = document.createElement("p");
      details.textContent = created.full_name + " | " + created.phone;
      const password = document.createElement("code");
      password.dir = "ltr";
      password.textContent = created.initial_password;
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "secondary-btn";
      copy.textContent = "کپی رمز اولیه";
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(created.initial_password); copy.textContent = "کپی شد"; }
        catch { copy.textContent = "کپی نشد؛ رمز را دستی بردار"; }
      });
      const warning = document.createElement("p");
      warning.textContent = "رمز اولیه هنگام ساخت نمایش داده می‌شود. اگر راننده آن را گم کرد، از فهرست حساب‌ها برایش رمز جدید بسازید؛ راننده هم می‌تواند بعداً رمز خودش را تغییر دهد.";
      result.append(heading, details, password, copy, warning);
      if (nameField) nameField.value = "";
      if (phoneField) phoneField.value = "";
      document.getElementById("adminAccountSearch").value = created.phone;
      document.getElementById("adminAccountSearch").dispatchEvent(new Event("input", { bubbles: true }));
      if (typeof window.driverLedgerRefreshAdminAccounts === "function") window.driverLedgerRefreshAdminAccounts();
    } catch (error) {
      result.textContent = error.message || "ساخت حساب انجام نشد.";
    } finally {
      if (button) button.disabled = false;
    }
  });

  setAuthMode("register");
})();