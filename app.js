(() => {
const $ = s => document.querySelector(s);
const sb = supabase.createClient(DUO.url, DUO.key, { auth: { persistSession: true, autoRefreshToken: true } });
const EMAIL = h => h + "@duo-chat.app";
let me = null, peer = null, profiles = {}, msgs = [], urlCache = {}, channel = null, openDel = null;

function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add("hidden"), 2600); }
const fmtT = d => new Date(d).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
const fmtD = d => new Date(d).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });
const dayKey = d => new Date(d).toDateString();

/* ---------- auth ---------- */
$("#tabLogin").onclick = () => tab(true); $("#tabReg").onclick = () => tab(false);
function tab(l) { $("#tabLogin").classList.toggle("on", l); $("#tabReg").classList.toggle("on", !l); $("#loginForm").classList.toggle("hidden", !l); $("#regForm").classList.toggle("hidden", l); $("#authMsg").textContent = ""; }
$("#loginForm").onsubmit = async e => {
  e.preventDefault(); $("#authMsg").textContent = "...";
  const { error } = await sb.auth.signInWithPassword({ email: EMAIL($("#lHandle").value), password: $("#lPass").value });
  if (error) $("#authMsg").textContent = "الاسم أو كلمة السر غلط"; else boot();
};
$("#regForm").onsubmit = async e => {
  e.preventDefault(); const m = $("#authMsg"); m.textContent = "...";
  const code = $("#rCode").value.trim().toUpperCase();
  const { data, error: e1 } = await sb.rpc("invite_info", { p_code: code });
  if (e1 || !data || !data.length) { m.textContent = "الكود غلط أو اتستخدم قبل كده"; return; }
  const { error } = await sb.auth.signUp({ email: EMAIL(data[0].handle), password: $("#rPass").value, options: { data: { invite_code: code } } });
  if (error) { m.textContent = "ماتمش التسجيل: " + (error.message.includes("Database error") ? "الكود غير صالح" : error.message); return; }
  const r = await sb.auth.signInWithPassword({ email: EMAIL(data[0].handle), password: $("#rPass").value });
  if (r.error) m.textContent = "اتسجلت. سجل دخول من تبويب دخول."; else boot();
};
$("#logout").onclick = async () => { await sb.auth.signOut(); location.reload(); };

/* ---------- boot ---------- */
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { $("#auth").classList.remove("hidden"); $("#app").classList.add("hidden"); return; }
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden");
  const { data: ps } = await sb.from("profiles").select("*");
  (ps || []).forEach(p => profiles[p.id] = p);
  me = profiles[session.user.id] || { id: session.user.id, display_name: "أنا" };
  peer = (ps || []).find(p => p.id !== me.id);
  renderHead();
  if (!peer) { // refresh once the other person registers
    setTimeout(async () => { const { data } = await sb.from("profiles").select("*"); (data || []).forEach(p => profiles[p.id] = p); peer = (data || []).find(p => p.id !== me.id); renderHead(); }, 15000);
  }
  await loadMsgs(); loadMem(); subscribe(); pushInit();
  if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) $("#installHint").classList.remove("hidden");
}
function renderHead() {
  const n = peer ? peer.display_name : "في انتظار التسجيل";
  $("#peerName").textContent = n; $("#peerAvatar").textContent = n[0];
}

/* ---------- messages ---------- */
async function loadMsgs() {
  const { data } = await sb.from("messages").select("*").order("created_at", { ascending: false }).limit(300);
  msgs = (data || []).reverse(); renderMsgs(true); markRead();
}
async function signed(path) {
  const c = urlCache[path]; if (c && c.exp > Date.now()) return c.url;
  const { data } = await sb.storage.from("media").createSignedUrl(path, 3600);
  const url = data ? data.signedUrl : ""; urlCache[path] = { url, exp: Date.now() + 3000 * 1000 }; return url;
}
function renderMsgs(scroll) {
  const box = $("#msgs"); const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.innerHTML = ""; let last = "";
  for (const m of msgs) {
    if (dayKey(m.created_at) !== last) { last = dayKey(m.created_at); const d = document.createElement("div"); d.className = "day"; d.textContent = fmtD(m.created_at); box.append(d); }
    box.append(node(m));
  }
  if (scroll || atBottom) box.scrollTop = box.scrollHeight;
}
function node(m) {
  const mine = m.sender === me.id; const row = document.createElement("div"); row.className = "row " + (mine ? "me" : "peer"); row.dataset.id = m.id;
  const b = document.createElement("div"); b.className = "bub";
  if (m.media_type === "image") { const i = document.createElement("img"); signed(m.media_path).then(u => i.src = u); i.onclick = ev => { ev.stopPropagation(); view(i.src); }; b.append(i); }
  if (m.media_type === "audio") b.append(voiceEl(m));
  if (m.body) { const t = document.createElement("span"); t.dir = "auto"; t.textContent = m.body; b.append(t); }
  const meta = document.createElement("span"); meta.className = "meta"; meta.textContent = fmtT(m.created_at) + (mine ? (m.read_at ? "  ✓✓" : "  ✓") : ""); b.append(meta);
  row.append(b);
  if (mine) {
    b.onclick = () => { openDel = openDel === m.id ? null : m.id; renderMsgs(false); };
    if (openDel === m.id) { const d = document.createElement("button"); d.className = "del"; d.textContent = "حذف للجميع 🗑"; d.onclick = ev => { ev.stopPropagation(); del(m); }; row.append(d); }
  }
  return row;
}
function voiceEl(m) {
  const w = document.createElement("div"); w.className = "voice";
  const btn = document.createElement("button"); btn.textContent = "▶";
  const bar = document.createElement("div"); bar.className = "bar"; const fill = document.createElement("i"); bar.append(fill);
  const dur = document.createElement("small"); const s = m.duration || 0; dur.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  let a = null;
  btn.onclick = async ev => {
    ev.stopPropagation();
    if (a && !a.paused) { a.pause(); btn.textContent = "▶"; return; }
    if (!a) { a = new Audio(await signed(m.media_path)); a.ontimeupdate = () => fill.style.width = (a.currentTime / (a.duration || s || 1) * 100) + "%"; a.onended = () => { btn.textContent = "▶"; fill.style.width = "0"; }; }
    document.querySelectorAll("audio").forEach(x => x.pause()); a.play(); btn.textContent = "❚❚";
  };
  w.append(btn, bar, dur); return w;
}
async function del(m) {
  openDel = null;
  const { error } = await sb.from("messages").delete().eq("id", m.id);
  if (error) { toast("ماتمسحتش"); return; }
  if (m.media_path) sb.storage.from("media").remove([m.media_path]);
  msgs = msgs.filter(x => x.id !== m.id); renderMsgs(false);
}
async function markRead() {
  if (!me) return;
  const ids = msgs.filter(m => m.sender !== me.id && !m.read_at).map(m => m.id);
  if (ids.length && document.visibilityState === "visible") await sb.from("messages").update({ read_at: new Date().toISOString() }).in("id", ids);
}
function subscribe() {
  if (channel) sb.removeChannel(channel);
  channel = sb.channel("duo")
    .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, p => {
      if (p.eventType === "INSERT") { if (!msgs.find(x => x.id === p.new.id)) msgs.push(p.new); renderMsgs(false); markRead(); if (p.new.sender !== me.id && document.visibilityState === "hidden") notify(p.new); }
      else if (p.eventType === "UPDATE") { const i = msgs.findIndex(x => x.id === p.new.id); if (i >= 0) { msgs[i] = p.new; renderMsgs(false); } }
      else if (p.eventType === "DELETE") { msgs = msgs.filter(x => x.id !== p.old.id); renderMsgs(false); }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "memories" }, loadMem)
    .subscribe(st => { $("#statusLine").textContent = st === "SUBSCRIBED" ? "متصل" : "جاري الاتصال..."; });
}
function notify(m) { try { if (Notification.permission === "granted") new Notification(peer ? peer.display_name : "Duo", { body: m.body || (m.media_type === "audio" ? "🎙 رسالة صوتية" : "📷 صورة"), icon: "icon-192.png" }); } catch (e) {} }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { loadMsgs(); } });

/* composer */
const ta = $("#text");
function toggleSend() { const has = ta.value.trim().length > 0; $("#send").classList.toggle("hidden", !has); $("#mic").classList.toggle("hidden", has); }
ta.oninput = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; toggleSend(); };
$("#composer").onsubmit = async e => {
  e.preventDefault(); const t = ta.value.trim(); if (!t) return; ta.value = ""; ta.style.height = "auto"; toggleSend();
    const { error } = await sb.from("messages").insert({ body: t }); if (error) { toast("فشل الإرسال"); ta.value = t; toggleSend(); }
};
const uid = () => crypto.randomUUID();
async function upload(blob, ext, type) {
  const path = `${me.id}/${uid()}.${ext}`;
  const { error } = await sb.storage.from("media").upload(path, blob, { contentType: type });
  if (error) throw error; return path;
}
async function resize(file, max = 1600) {
  const bm = await createImageBitmap(file); const k = Math.min(1, max / Math.max(bm.width, bm.height));
  const c = document.createElement("canvas"); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
  c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, "image/jpeg", .85));
}
$("#file").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { toast("جاري رفع الصورة..."); const b = await resize(f); const p = await upload(b, "jpg", "image/jpeg");
    const { error } = await sb.from("messages").insert({ media_path: p, media_type: "image" }); if (error) throw error;
  } catch (err) { toast("فشل رفع الصورة"); }
};

/* voice: hold to record, release to send, slide away to cancel */
let rec = null, chunks = [], t0 = 0, tick = null, startX = 0, cancelled = false, stream = null;
const mic = $("#mic");
function pickMime() { for (const m of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"]) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m; return ""; }
mic.addEventListener("pointerdown", async e => {
  e.preventDefault(); startX = e.clientX; cancelled = false;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) { toast("لازم تسمح بالميكروفون"); return; }
  const mime = pickMime(); rec = new MediaRecorder(stream, mime ? { mimeType: mime } : {}); chunks = [];
  rec.ondataavailable = ev => ev.data.size && chunks.push(ev.data);
  rec.onstop = finish; rec.start(); t0 = Date.now();
  mic.classList.add("rec"); $("#recBar").classList.remove("hidden");
  tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $("#recTime").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }, 250);
  try { mic.setPointerCapture(e.pointerId); } catch (_) {}
});
mic.addEventListener("pointermove", e => { if (rec && Math.abs(e.clientX - startX) > 90) { cancelled = true; $(".recbar .slide").textContent = "سيب للإلغاء"; } else if (rec) { cancelled = false; $(".recbar .slide").textContent = "‹ اسحب للإلغاء"; } });
const stopRec = () => { if (rec && rec.state !== "inactive") rec.stop(); };
mic.addEventListener("pointerup", stopRec); mic.addEventListener("pointercancel", () => { cancelled = true; stopRec(); });
mic.addEventListener("contextmenu", e => e.preventDefault());
async function finish() {
  clearInterval(tick); mic.classList.remove("rec"); $("#recBar").classList.add("hidden"); stream && stream.getTracks().forEach(t => t.stop());
  const secs = Math.round((Date.now() - t0) / 1000); const type = (rec.mimeType || "audio/webm").split(";")[0]; rec = null;
  if (cancelled || secs < 1) return;
  try { const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"; const p = await upload(new Blob(chunks, { type }), ext, type);
    const { error } = await sb.from("messages").insert({ media_path: p, media_type: "audio", duration: secs }); if (error) throw error;
  } catch (err) { toast("فشل إرسال الصوت"); }
}

/* ---------- memories ---------- */
async function loadMem() {
  const { data } = await sb.from("memories").select("*").order("happened_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
  const list = $("#memList"); list.innerHTML = "";
  if (!data || !data.length) { list.innerHTML = '<div class="empty">لسه مفيش ذكريات. دوس إضافة وابدأوا 🖤</div>'; return; }
  for (const m of data) {
    const c = document.createElement("div"); c.className = "card";
    const img = document.createElement("img"); if (m.media_path) signed(m.media_path).then(u => img.src = u);
    const d = document.createElement("div"); d.innerHTML = "<b></b><small></small>"; d.firstChild.textContent = m.title; d.lastChild.textContent = m.happened_on ? new Date(m.happened_on).toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" }) : "";
    c.append(img, d); c.onclick = () => memView(m, img.src); list.append(c);
  }
}
function sheet(html) { const s = $("#sheet"); s.innerHTML = '<div class="box">' + html + "</div>"; s.classList.remove("hidden"); s.onclick = e => { if (e.target === s) s.classList.add("hidden"); }; return s.firstChild; }
function memView(m, src) {
  const b = sheet('<img src="' + src + '"><h3></h3><p></p><div class="row2"><button class="ghost" id="mClose">إغلاق</button><button class="ghost" id="mDel">حذف</button></div>');
  b.querySelector("h3").textContent = m.title; b.querySelector("p").textContent = m.note || "";
  b.querySelector("img").onclick = () => view(src);
  $("#mClose").onclick = () => $("#sheet").classList.add("hidden");
  $("#mDel").onclick = async () => { if (!confirm("حذف الذكرى؟")) return; await sb.from("memories").delete().eq("id", m.id); if (m.media_path) sb.storage.from("media").remove([m.media_path]); $("#sheet").classList.add("hidden"); loadMem(); };
}
$("#memFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const url = URL.createObjectURL(f);
  const b = sheet('<img src="' + url + '"><input id="mT" placeholder="عنوان الذكرى" dir="auto"><input id="mD" type="date"><textarea id="mN" rows="2" placeholder="كلمتين عنها (اختياري)" dir="auto"></textarea><div class="row2"><button class="ghost" id="mC">إلغاء</button><button class="primary" id="mS">حفظ</button></div>');
  $("#mC").onclick = () => $("#sheet").classList.add("hidden");
  $("#mS").onclick = async () => {
    const title = $("#mT").value.trim(); if (!title) { toast("اكتب عنوان"); return; }
    try { $("#mS").textContent = "..."; const blob = await resize(f); const p = await upload(blob, "jpg", "image/jpeg");
      const { error } = await sb.from("memories").insert({ title, note: $("#mN").value.trim() || null, happened_on: $("#mD").value || null, media_path: p }); if (error) throw error;
      $("#sheet").classList.add("hidden"); loadMem();
    } catch (err) { toast("فشل الحفظ"); $("#mS").textContent = "حفظ"; }
  };
};
function view(src) { const v = $("#viewer"); v.innerHTML = '<img src="' + src + '">'; v.classList.remove("hidden"); v.onclick = () => v.classList.add("hidden"); }


/* ---------- push ---------- */
const b64 = s => { const p = "=".repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
async function savePush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(DUO.vapid) });
    const j = sub.toJSON();
    await sb.from("push_subs").upsert({ endpoint: j.endpoint, user_id: me.id, p256dh: j.keys.p256dh, auth: j.keys.auth });
    return true;
  } catch (e) { console.warn(e); return false; }
}
async function pushInit() {
  const btn = $("#pushBtn");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) return; // hint already shown
    return;
  }
  if (Notification.permission === "granted") { savePush(); return; }
  if (Notification.permission === "default") {
    btn.classList.remove("hidden");
    btn.onclick = async () => { const r = await Notification.requestPermission(); if (r === "granted" && await savePush()) { btn.classList.add("hidden"); toast("اتفعلت الإشعارات ✅"); } else if (r !== "granted") toast("الإشعارات مرفوضة من إعدادات المتصفح"); };
  }
}

/* nav */
document.querySelectorAll("nav button").forEach(b => b.onclick = () => {
  document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".pane").forEach(p => p.classList.toggle("on", p.id === b.dataset.pane));
  if (b.dataset.pane === "chat") { const m = $("#msgs"); m.scrollTop = m.scrollHeight; }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") location.reload(); });
boot();
})();
