(() => {
const $ = s => document.querySelector(s);
const sb = supabase.createClient(DUO.url, DUO.key, { auth: { persistSession: true, autoRefreshToken: true } });
const EMAIL = h => h + "@duo-chat.app";
const EMOJIS = ["❤️", "😂", "😮", "😢", "👍", "🙏"];
let me = null, peer = null, profiles = {}, msgs = [], reacts = {}, urlCache = {}, channel = null, pres = null, presState = {}, replyTo = null, typingTimer = null, wasTyping = false, rtOk = false;

function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add("hidden"), 2600); }
const fmtT = d => new Date(d).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
const fmtD = d => new Date(d).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });
const dayKey = d => new Date(d).toDateString();
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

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
$("#logout").onclick = async () => { try { await sb.from("push_subs").delete().eq("user_id", me.id); } catch (_) {} await sb.auth.signOut(); location.reload(); };

/* ---------- wallpaper ---------- */
const WP = { dark: "", dots: "radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px) 0 0/18px 18px,#000", grad: "linear-gradient(160deg,#1b1b1b,#000 55%,#141414)" };
function applyWp() {
  const k = localStorage.getItem("duo_wp_kind") || "photo"; const el = $("#app");
  let img = "";
  if (k === "photo") img = localStorage.getItem("duo_wp_photo") || "";
  if (k === "custom") img = localStorage.getItem("duo_wp_custom") || "";
  if (img) { el.style.setProperty("--wp", "url(" + img + ")"); el.classList.add("has-wp"); }
  else { el.classList.remove("has-wp"); el.style.setProperty("--wp", WP[k] || WP.dark); el.style.background = WP[k] || "#000"; }
  if (img) el.style.background = "";
}
async function loadWpPhoto() {
  if (!localStorage.getItem("duo_wp_photo")) {
    const { data } = await sb.from("app_assets").select("data").eq("key", "wallpaper").maybeSingle();
    if (data) { try { localStorage.setItem("duo_wp_photo", data.data); } catch (_) {} }
  }
  applyWp();
}
function wpSheet() {
  const b = sheet('<h3>خلفية الشات</h3><div class="wps"><button data-k="photo">📷 صورتنا</button><button data-k="dots">نقط</button><button data-k="grad">تدرج</button><button data-k="dark">أسود</button><label class="wpbtn">من الصور<input id="wpFile" type="file" accept="image/*" hidden></label></div><button class="ghost" id="wpClose" style="width:100%;margin-top:12px">تمام</button>');
  b.querySelectorAll("[data-k]").forEach(x => x.onclick = () => { localStorage.setItem("duo_wp_kind", x.dataset.k); applyWp(); });
  b.querySelector("#wpFile").onchange = async e => { const f = e.target.files[0]; if (!f) return; const bl = await resize(f, 1100, .7); const r = new FileReader(); r.onload = () => { try { localStorage.setItem("duo_wp_custom", r.result); localStorage.setItem("duo_wp_kind", "custom"); applyWp(); } catch (_) { toast("الصورة كبيرة"); } }; r.readAsDataURL(bl); };
  b.querySelector("#wpClose").onclick = () => $("#sheet").classList.add("hidden");
}
$("#settings").onclick = wpSheet;

/* ---------- boot ---------- */
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { $("#auth").classList.remove("hidden"); $("#app").classList.add("hidden"); return; }
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden");
  applyWp();
  const { data: ps } = await sb.from("profiles").select("*");
  (ps || []).forEach(p => profiles[p.id] = p);
  me = profiles[session.user.id] || { id: session.user.id, display_name: "أنا" };
  peer = (ps || []).find(p => p.id !== me.id && (!new URLSearchParams(location.search).get("peer") || p.handle === new URLSearchParams(location.search).get("peer")));
  renderHead();
  await loadMsgs(); loadMem(); subscribe(); presence(); pushInit(); loadWpPhoto();
  setInterval(poll, 5000); heartbeat(); setInterval(heartbeat, 60000);
  if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) $("#installHint").classList.remove("hidden");
}
function renderHead() {
  const n = peer ? peer.display_name : "في انتظار التسجيل";
  $("#peerName").textContent = n; $("#peerAvatar").firstChild.textContent = n[0]; renderStatus();
}
async function heartbeat() { if (me && document.visibilityState === "visible") sb.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", me.id); }
async function poll() {
  if (!me || document.visibilityState !== "visible") return;
  if (!rtOk || Date.now() - (poll.t || 0) > 25000) { poll.t = Date.now(); await loadMsgs(true); }
  if (peer && !presState[peer.id]) { const { data } = await sb.from("profiles").select("last_seen").eq("id", peer.id).maybeSingle(); if (data) { peer.last_seen = data.last_seen; renderStatus(); } }
}

/* ---------- presence + typing ---------- */
function presence() {
  if (pres) sb.removeChannel(pres);
  pres = sb.channel("duo-presence", { config: { presence: { key: me.id } } });
  pres.on("presence", { event: "sync" }, () => { presState = {}; const s = pres.presenceState(); for (const k in s) presState[k] = s[k][s[k].length - 1]; renderStatus(); });
  pres.subscribe(async st => { if (st === "SUBSCRIBED") track(); });
}
function track(typing) { if (pres) pres.track({ at: Date.now(), typing: !!typing, chat: $("#chat").classList.contains("on") }); }
function renderStatus() {
  const el = $("#statusLine"), dot = $("#peerAvatar");
  if (!peer) { el.textContent = ""; return; }
  const p = presState[peer.id];
  dot.classList.toggle("on", !!p);
  if (p && p.typing) { el.textContent = "يكتب الآن..."; el.classList.add("typing"); return; }
  el.classList.remove("typing");
  if (p) el.textContent = p.chat ? "متصل الآن • فاتح الشات" : "متصل الآن";
  else if (peer.last_seen) el.textContent = "آخر ظهور " + (dayKey(peer.last_seen) === dayKey(new Date()) ? "اليوم " : fmtD(peer.last_seen) + " ") + fmtT(peer.last_seen);
  else el.textContent = "غير متصل";
}
document.addEventListener("visibilitychange", () => {
  if (!me || !pres) return;
  if (document.visibilityState === "visible") { track(); loadMsgs(true); heartbeat(); } else { pres.untrack(); heartbeat(); }
});
addEventListener("pagehide", () => { try { pres && pres.untrack(); } catch (_) {} });

/* ---------- messages ---------- */
async function loadMsgs(quiet) {
  const { data } = await sb.from("messages").select("*").order("created_at", { ascending: false }).limit(300);
  if (!data) return;
  const list = data.reverse();
  const { data: rs } = await sb.from("reactions").select("*");
  reacts = {}; (rs || []).forEach(r => (reacts[r.message_id] = reacts[r.message_id] || {})[r.user_id] = r.emoji);
  const changed = JSON.stringify(list.map(m => [m.id, m.read_at])) !== JSON.stringify(msgs.filter(m => !m.pending && !m.failed).map(m => [m.id, m.read_at])) || !quiet;
  const keep = msgs.filter(x => x.pending || x.failed); msgs = list.concat(keep); if (changed || rsChanged(rs)) renderMsgs(!quiet); markRead();
}
let lastRs = "";
function rsChanged(rs) { const s = JSON.stringify(rs || []); const c = s !== lastRs; lastRs = s; return c; }
async function signed(path) {
  const c = urlCache[path]; if (c && c.exp > Date.now()) return c.url;
  const { data } = await sb.storage.from("media").createSignedUrl(path, 3600);
  const url = data ? data.signedUrl : ""; urlCache[path] = { url, exp: Date.now() + 3000 * 1000 }; return url;
}
let unreadN = 0; const seenIds = new Set(), dimCache = {}; let stickUntil = 0;
function renderMsgs(scroll) {
  const box = $("#msgs"); const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  box.innerHTML = ""; let last = "";
  const grp = (a, b) => a && b && a.sender === b.sender && dayKey(a.created_at) === dayKey(b.created_at) && Math.abs(new Date(b.created_at) - new Date(a.created_at)) < 180000;
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (dayKey(m.created_at) !== last) { last = dayKey(m.created_at); const d = document.createElement("div"); d.className = "day"; d.textContent = fmtD(m.created_at); box.append(d); }
    const el = node(m); const pv = grp(msgs[i - 1], m), nx = grp(m, msgs[i + 1]);
    el.classList.add(pv ? (nx ? "g-mid" : "g-last") : (nx ? "g-first" : "g-single"));
    if (seenIds.size && !seenIds.has(m.id)) el.classList.add("pop");
    box.append(el);
  }
  msgs.forEach(m => seenIds.add(m.id)); if (msgs.length === 0) seenIds.add("_");
  if (!msgs.length) box.innerHTML = '<div class="day">ابدأ الكلام 🖤</div>';
  if (!(scroll || atBottom)) { const nn = msgs.filter(m => m.sender !== me.id && !seenIds.has(m.id)).length; unreadN += nn; } if (scroll || atBottom) { unreadN = 0; box.scrollTop = box.scrollHeight; stickUntil = Date.now() + 4000; requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; }); }
}
function snippet(m) { return m.body ? m.body.slice(0, 60) : m.media_type === "audio" ? "🎙 رسالة صوتية" : "📷 صورة"; }
function node(m) {
  const mine = m.sender === me.id; const row = document.createElement("div"); row.className = "row " + (mine ? "me" : "peer"); row.dataset.id = m.id; if (m.pending) row.classList.add("pending"); if (m.failed) row.classList.add("failed");
  const b = document.createElement("div"); b.className = "bub";
  if (m.reply_to) { const o = msgs.find(x => x.id === m.reply_to); const q = document.createElement("div"); q.className = "quote"; q.textContent = o ? (o.sender === me.id ? "أنت: " : (peer ? peer.display_name + ": " : "")) + snippet(o) : "رسالة محذوفة"; b.append(q); }
  if (m.media_type === "image") { const i = document.createElement("img"); const dm = dimCache[m.media_path]; i.style.aspectRatio = dm || "3 / 4"; i.decoding = "async"; const pin = () => { if (Date.now() < stickUntil) { const bx = $("#msgs"); bx.scrollTop = bx.scrollHeight; } }; i.onload = () => { if (i.naturalWidth) dimCache[m.media_path] = i.naturalWidth + " / " + i.naturalHeight; i.style.aspectRatio = dimCache[m.media_path] || "auto"; pin(); }; signed(m.media_path).then(u => i.src = u); i.onclick = ev => { ev.stopPropagation(); view(i.src); }; b.append(i); }
  if (m.media_type === "audio") b.append(voiceEl(m));
  if (m.body) { const t = document.createElement("span"); t.dir = "auto"; t.textContent = m.body; b.append(t); }
  const meta = document.createElement("span"); meta.className = "meta"; meta.textContent = fmtT(m.created_at); if (mine && m.pending) meta.append(" 🕓"); else if (mine) { const k = document.createElement("span"); k.className = "tick" + (m.read_at ? " seen" : ""); k.innerHTML = m.read_at ? '<svg viewBox="0 0 18 11" width="16" height="10"><path d="M1 6l3.5 3.5L11 1M7 8l1.5 1.5L15 1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '<svg viewBox="0 0 18 11" width="16" height="10"><path d="M3 6l3.5 3.5L13 1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'; meta.append(k); } b.append(meta);
  row.append(b);
  const rs = reacts[m.id]; if (rs) { const vals = Object.values(rs); const cnt = {}; vals.forEach(e => cnt[e] = (cnt[e] || 0) + 1); const r = document.createElement("div"); r.className = "reacts"; r.textContent = Object.entries(cnt).map(([e, n]) => e + (n > 1 ? n : "")).join(" "); row.append(r); }
  b.onclick = () => { if (m.failed) { deliver(m); return; } if (m.pending) return; actions(m, mine); };
  return row;
}
function actions(m, mine) {
  const mineR = (reacts[m.id] || {})[me.id];
  const box = sheet('<div class="emojis">' + EMOJIS.map(e => '<button data-e="' + e + '"' + (mineR === e ? ' class="sel"' : "") + ">" + e + "</button>").join("") + '</div><button class="act" id="aReply">↩ رد</button>' + (m.body ? '<button class="act" id="aCopy">⧉ نسخ</button>' : "") + (mine ? '<button class="act danger" id="aDel">🗑 حذف للجميع</button>' : ""));
  box.querySelectorAll("[data-e]").forEach(x => x.onclick = async () => { $("#sheet").classList.add("hidden"); await react(m, x.dataset.e); });
  box.querySelector("#aReply").onclick = () => { $("#sheet").classList.add("hidden"); setReply(m); };
  const c = box.querySelector("#aCopy"); if (c) c.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(m.body); $("#sheet").classList.add("hidden"); toast("اتنسخت"); };
  const d = box.querySelector("#aDel"); if (d) d.onclick = () => { $("#sheet").classList.add("hidden"); del(m); };
}
async function react(m, e) {
  const cur = (reacts[m.id] || {})[me.id];
  if (cur === e) { await sb.from("reactions").delete().eq("message_id", m.id).eq("user_id", me.id); delete reacts[m.id][me.id]; }
  else { await sb.from("reactions").upsert({ message_id: m.id, user_id: me.id, emoji: e }); (reacts[m.id] = reacts[m.id] || {})[me.id] = e; }
  renderMsgs(false);
}
function setReply(m) { replyTo = m; $("#replyBar").classList.remove("hidden"); $("#replyTxt").textContent = snippet(m); $("#text").focus(); }
$("#replyX").onclick = () => { replyTo = null; $("#replyBar").classList.add("hidden"); };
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
    a.play(); btn.textContent = "❚❚";
  };
  w.append(btn, bar, dur); return w;
}
async function del(m) {
  const { error } = await sb.from("messages").delete().eq("id", m.id);
  if (error) { toast("ماتمسحتش"); return; }
  if (m.media_path) sb.storage.from("media").remove([m.media_path]);
  msgs = msgs.filter(x => x.id !== m.id); renderMsgs(false);
}
async function markRead() {
  if (!me || document.visibilityState !== "visible" || !$("#chat").classList.contains("on")) return;
  const ids = msgs.filter(m => m.sender !== me.id && !m.read_at).map(m => m.id);
  if (ids.length) await sb.from("messages").update({ read_at: new Date().toISOString() }).in("id", ids);
}
async function sendMsg(row) {
  if (replyTo) { row.reply_to = replyTo.id; $("#replyX").onclick(); }
  const { data, error } = await sb.from("messages").insert(row).select().single();
  if (error) throw error;
  if (!msgs.find(x => x.id === data.id)) { msgs.push(data); renderMsgs(true); }
  return data;
}
function subscribe() {
  if (channel) sb.removeChannel(channel);
  channel = sb.channel("duo")
    .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, p => {
      if (p.eventType === "INSERT") { if (!msgs.find(x => x.id === p.new.id)) msgs.push(p.new); renderMsgs(false); markRead(); }
      else if (p.eventType === "UPDATE") { const i = msgs.findIndex(x => x.id === p.new.id); if (i >= 0) { msgs[i] = p.new; renderMsgs(false); } }
      else if (p.eventType === "DELETE") { msgs = msgs.filter(x => x.id !== p.old.id); renderMsgs(false); }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "reactions" }, p => {
      if (p.eventType === "DELETE") { const o = p.old; if (o.message_id && reacts[o.message_id]) { if (o.user_id) delete reacts[o.message_id][o.user_id]; else loadMsgs(true); } }
      else { (reacts[p.new.message_id] = reacts[p.new.message_id] || {})[p.new.user_id] = p.new.emoji; }
      renderMsgs(false);
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "memories" }, loadMem)
    .subscribe(st => { rtOk = st === "SUBSCRIBED"; });
}

/* composer */
const ta = $("#text");
function toggleSend() { const has = ta.value.trim().length > 0; $("#send").classList.toggle("hidden", !has); $("#mic").classList.toggle("hidden", has); }
ta.oninput = () => {
  ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; toggleSend();
  if (ta.value && !wasTyping) { wasTyping = true; track(true); }
  clearTimeout(typingTimer); typingTimer = setTimeout(() => { wasTyping = false; track(false); }, 2500);
};
$("#composer").onsubmit = e => { e.preventDefault(); doSend(); };
async function doSend() {
  const t = ta.value.trim(); if (!t) return; ta.value = ""; ta.style.height = "auto"; toggleSend();
  wasTyping = false; clearTimeout(typingTimer); track(false); ta.focus({ preventScroll: true });
  const tmp = { id: "tmp-" + uid(), sender: me.id, body: t, created_at: new Date().toISOString(), pending: true, reply_to: replyTo ? replyTo.id : null };
  msgs.push(tmp); renderMsgs(true);
  await deliver(tmp);
}
async function deliver(tmp) {
  tmp.failed = false; tmp.pending = true;
  try {
    const row = { body: tmp.body }; if (tmp.reply_to) { row.reply_to = tmp.reply_to; if (replyTo && replyTo.id === tmp.reply_to) $("#replyX").onclick(); }
    const ins = await Promise.race([sb.from("messages").insert(row).select().single(), new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 15000))]);
    if (ins.error) throw ins.error; const data = ins.data;
    msgs = msgs.filter(x => x.id !== tmp.id); if (!msgs.find(x => x.id === data.id)) msgs.push(data); seenIds.add(data.id); renderMsgs(true);
  } catch (err) { tmp.pending = false; tmp.failed = true; renderMsgs(false); }
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(16).slice(2));
async function upload(blob, ext, type) {
  const path = `${me.id}/${uid()}.${ext}`;
  const { error } = await sb.storage.from("media").upload(path, blob, { contentType: type });
  if (error) throw error; return path;
}
async function resize(file, max = 1600, q = .85) {
  const bm = await createImageBitmap(file); const k = Math.min(1, max / Math.max(bm.width, bm.height));
  const c = document.createElement("canvas"); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
  c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, "image/jpeg", q));
}
$("#file").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { toast("جاري رفع الصورة..."); const b = await resize(f); const p = await upload(b, "jpg", "image/jpeg"); await sendMsg({ media_path: p, media_type: "image" }); }
  catch (err) { toast("فشل رفع الصورة"); }
};

/* voice */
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
  try { const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"; const p = await upload(new Blob(chunks, { type }), ext, type); await sendMsg({ media_path: p, media_type: "audio", duration: secs }); }
  catch (err) { toast("فشل إرسال الصوت"); }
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
  sheet('<img src="' + url + '"><input id="mT" placeholder="عنوان الذكرى" dir="auto"><input id="mD" type="date"><textarea id="mN" rows="2" placeholder="كلمتين عنها (اختياري)" dir="auto"></textarea><div class="row2"><button class="ghost" id="mC">إلغاء</button><button class="primary" id="mS">حفظ</button></div>');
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
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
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
  track(); if (b.dataset.pane === "chat") { const m = $("#msgs"); m.scrollTop = m.scrollHeight; markRead(); }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") location.reload(); });
boot();

// keyboard stays open: send button never steals focus (mousedown only; touch/click still fire)
$("#send").addEventListener("mousedown", e => e.preventDefault());
$("#send").addEventListener("click", () => { doSend(); ta.focus({ preventScroll: true }); });
ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover:hover)").matches) { e.preventDefault(); doSend(); } });
// swipe to reply
(() => {
  const box = $("#msgs"); let row = null, x0 = 0, y0 = 0, dx = 0, lock = null;
  box.addEventListener("touchstart", e => { const r = e.target.closest(".row"); if (!r || e.touches.length > 1) return; row = r; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; lock = null; r.style.transition = "none"; }, { passive: true });
  box.addEventListener("touchmove", e => {
    if (!row) return; const t = e.touches[0]; const mx = t.clientX - x0, my = t.clientY - y0;
    if (!lock) { if (Math.abs(mx) > 8 || Math.abs(my) > 8) lock = Math.abs(mx) > Math.abs(my) * 1.4 ? "x" : "y"; else return; }
    if (lock !== "x") return; dx = Math.max(-90, Math.min(90, mx)); const k = 1 - Math.abs(dx) / 260;
    row.style.transform = "translateX(" + dx * k + "px)"; row.classList.toggle("armed", Math.abs(dx) > 55);
  }, { passive: true });
  const end = () => {
    if (!row) return; const r = row; r.style.transition = ""; r.style.transform = "";
    if (lock === "x" && Math.abs(dx) > 55) { const m = msgs.find(x => x.id === r.dataset.id); if (m) { navigator.vibrate && navigator.vibrate(12); setReply(m); } }
    r.classList.remove("armed"); row = null;
  };
  box.addEventListener("touchend", end); box.addEventListener("touchcancel", end);
})();

// scroll-to-bottom button + unread badge
(() => {
  const box = $("#msgs"), btn = $("#toBottom"), bd = $("#unread");
  const upd = () => { const far = box.scrollHeight - box.scrollTop - box.clientHeight > 300; btn.classList.toggle("hidden", !far); if (!far) unreadN = 0; bd.textContent = unreadN; bd.classList.toggle("hidden", !unreadN); };
  box.addEventListener("scroll", upd, { passive: true }); setInterval(upd, 700);
  btn.onclick = () => { box.scrollTo({ top: box.scrollHeight, behavior: "smooth" }); unreadN = 0; };
})();
// stable viewport (iOS keyboard) + no sway
(() => {
  const vv = window.visualViewport, root = document.documentElement;
  const fit = () => { root.style.setProperty("--vh", (vv ? vv.height : innerHeight) + "px"); scrollTo(0, 0); document.body.scrollLeft = 0; const box = $("#msgs"); if (box && document.activeElement === ta) box.scrollTop = box.scrollHeight; };
  if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", () => scrollTo(0, 0)); }
  addEventListener("orientationchange", () => setTimeout(fit, 300)); addEventListener("scroll", () => scrollTo(0, 0)); fit();
  document.addEventListener("gesturestart", e => e.preventDefault());
})();
// connection banner + recover on reconnect
(() => {
  const bar = $("#netBar"); const set = () => bar.classList.toggle("hidden", navigator.onLine);
  addEventListener("offline", set); addEventListener("online", () => { set(); try { subscribe(); loadMsgs(true); msgs.filter(m => m.failed).forEach(deliver); } catch (_) {} }); set();
})();
})();
