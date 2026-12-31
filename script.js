/* ============================================================
   FIREBASE FIRESTORE BRIDGE (Replaces Google Apps Script)
============================================================ */
const FB_ADMIN_HASH = "05d1882a0d6a70102ac2dfd70614fdab235e0baba3e6642b498cfaa06c9f31e3";

async function checkAdminPassword(inputPass) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inputPass));
  const hash = [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
  return hash === FB_ADMIN_HASH;
}


const _origFetch = window.fetch.bind(window);

function _jsonRes(obj) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(obj)
  });
}

window.fetch = async function(url, options) {
  const u = String(url || "");
  if (!u.startsWith(APPS_SCRIPT_URL) || !window.fbDb) {
    return _origFetch(url, options);
  }
  const db = window.fbDb;

  try {
    // -------- GET Requests --------
    if (!options || !options.method || options.method.toUpperCase() === "GET") {
      const qs = new URL(u).searchParams;
      const action = qs.get("action") || "";

      if (action === "getAllCenters") {
        const snap = await db.collection("mdr_centers").get();
        const centers = [];
        snap.forEach(doc => {
          const c = doc.data();
          centers.push({
            centerCode: c.centerCode,
            centerName: c.centerName || "",
            sajoName: c.sajoName || "",
            hasPin: Boolean(c.pin),
            pin: c.pin || "",
            paidMonths: c.paidMonths || {},
            inv: c.inv || {},
            ben: c.ben || {},
            p3: (c.p3 && c.p3._stock) ? { _stock: c.p3._stock } : {},
            updatedAt: c.updatedAt || ""
          });
        });
        return _jsonRes({ status: "ok", centers });
      }

      const code = (qs.get("centerCode") || "").trim();
      const pin  = (qs.get("pin") || "").trim();
      if (!code) return _jsonRes({ status: "error", msg: "Missing centerCode" });

      // Unread messages
      let messages = [];
      try {
        const mDoc = await db.collection("mdr_messages").doc("all").get();
        const allM = mDoc.exists ? (mDoc.data().list || []) : [];
        messages = allM.filter(m =>
          m && m.id && (m.centerCode === "ALL" || m.centerCode === code) &&
          !(Array.isArray(m.readBy) && m.readBy.includes(code))
        ).map(m => ({ id: m.id, timestamp: m.timestamp, centerCode: m.centerCode, message: m.message }));
      } catch (_) {}

      const cRef = db.collection("mdr_centers").doc(code);
      const cDoc = await cRef.get();
      if (!cDoc.exists) {
        if (!pin) return _jsonRes({ status: "need_new_pin", messages });
        return _jsonRes({ status: "new_user", messages, paidMonths: {} });
      }

      const data = cDoc.data() || {};
      if (data.pin) {
        if (!pin) return _jsonRes({ status: "need_pin", messages });
        if (String(data.pin) !== String(pin)) {
          return _jsonRes({ status: "wrong_pin", msg: "❌ ખોટો PIN! સાચો 4-અંકનો PIN નાખો." });
        }
      } else {
        if (!pin) return _jsonRes({ status: "need_new_pin", messages });
        await cRef.update({ pin: String(pin) });
      }
      delete data.pin;
      data.paidMonths = data.paidMonths || {};
      data.status = "ok";
      data.messages = messages;
      return _jsonRes(data);
    }

    // -------- POST Requests --------
    const body = JSON.parse(options.body || "{}");
    const action = body.action || "";

    if (action === "CHECK_ADMIN") {
  const isValid = await checkAdminPassword(String(body.password || body.pass || ""));
  return _jsonRes({ status: "ok", valid: isValid });
}


    if (action === "SAVE") {
      const code = String(body.centerCode || "").trim();
      if (!code) return _jsonRes({ status: "error", msg: "Missing centerCode" });
      const cRef = db.collection("mdr_centers").doc(code);
      const snap = await cRef.get();
      const oldData = snap.exists ? snap.data() : {};
      const existingPin = String(oldData.pin || "").trim();
      const incomingPin = String(body.pin || "").trim();
      if (existingPin && incomingPin !== existingPin) {
        return _jsonRes({ status: "error", msg: "Unauthorized: Invalid PIN" });
      }
      const p3 = body.p3 || oldData.p3 || {};
      if (!p3._stock && oldData.p3 && oldData.p3._stock) p3._stock = oldData.p3._stock;
      const saveObj = {
        centerCode: code,
        centerName: body.centerName || "",
        sajoName: body.sajoName || "",
        pin: existingPin || incomingPin,
        paidMonths: oldData.paidMonths || {},
        inv: body.inv || {},
        ben: body.ben || {},
        p3: p3,
        updatedAt: new Date().toISOString()
      };
      await cRef.set(saveObj);
      return _jsonRes({ status: "ok", success: true });
    }

    if (action === "RESET_PIN") {
      const code = String(body.centerCode || "").trim();
      if (!code) return _jsonRes({ status: "error", msg: "Missing centerCode" });
      await db.collection("mdr_centers").doc(code).update({ pin: firebase.firestore.FieldValue.delete() });
      return _jsonRes({ status: "ok", msg: "PIN reset successful" });
    }

    if (action === "LOG") {
      const lRef = db.collection("mdr_logs").doc("all");
      const entry = {
        timestamp: body.timestamp || new Date().toISOString(),
        centerCode: body.centerCode || "",
        action: body.logAction || "INFO",
        details: body.logDetails || ""
      };
      await lRef.set({ list: firebase.firestore.FieldValue.arrayUnion(entry) }, { merge: true });
      return _jsonRes({ status: "ok" });
    }

    if (action === "GET_CENTERS") {
      const lDoc = await db.collection("mdr_logs").doc("all").get();
      return _jsonRes({ status: "ok", data: lDoc.exists ? (lDoc.data().list || []) : [] });
    }

    if (action === "SEND_MSG") {
      const mRef = db.collection("mdr_messages").doc("all");
      const id = "MSG_" + Date.now();
      const entry = {
        id,
        timestamp: new Date().toISOString(),
        centerCode: body.centerCode || "ALL",
        centerName: body.centerName || "",
        message: body.message || "",
        readBy: []
      };
      await mRef.set({ list: firebase.firestore.FieldValue.arrayUnion(entry) }, { merge: true });
      return _jsonRes({ status: "ok", success: true, id });
    }

    if (action === "READ_MSG") {
      const mRef = db.collection("mdr_messages").doc("all");
      const mDoc = await mRef.get();
      if (mDoc.exists) {
        const list = mDoc.data().list || [];
        const msgId = String(body.msgId || "");
        const reader = String(body.centerCode || "");
        for (const m of list) {
          if (String(m.id) === msgId) {
            if (!Array.isArray(m.readBy)) m.readBy = [];
            if (reader && !m.readBy.includes(reader)) m.readBy.push(reader);
            break;
          }
        }
        await mRef.set({ list });
      }
      return _jsonRes({ status: "ok" });
    }

    if (action === "GET_MESSAGES") {
      const mDoc = await db.collection("mdr_messages").doc("all").get();
      return _jsonRes({ status: "ok", messages: mDoc.exists ? (mDoc.data().list || []) : [] });
    }

    if (action === "SET_PAID") {
      const code = String(body.centerCode || "").trim();
      const mk   = String(body.monthKey || "").trim();
      const paid = Boolean(body.paid);
      if (!code || !mk) return _jsonRes({ status: "error", msg: "Missing centerCode or monthKey" });
      const cRef = db.collection("mdr_centers").doc(code);
      const snap = await cRef.get();
      if (!snap.exists) return _jsonRes({ status: "error", msg: "Center not found" });
      const d = snap.data() || {};
      const pm = d.paidMonths || {};
      if (paid) pm[mk] = true; else delete pm[mk];
      await cRef.update({ paidMonths: pm });
      return _jsonRes({ status: "ok", success: true, paidMonths: pm });
    }

    return _jsonRes({ status: "error", msg: "Unknown action: " + action });
  } catch (err) {
    return _jsonRes({ status: "error", msg: err.message || String(err) });
  }
};

/* ============================================================
   CONFIG
============================================================ */
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwgOQGde2pzwb9f9raZRX7uvce20pUCsc8E9oFtWK8T_5AfdP7x0VltOG_GXAGCHcDtwg/exec";

const INBOX_TAG = "[FROM_CENTER]";

const PAY_AMOUNT = 99;
const PAY_UPI_ID = "deven.ramanuj-1@oksbi";
const PAY_UPI_NAME = "D.j.R";
const PAY_WA_NUMBER = "919276505035";

function getPaidMonthKey(code, y, m){
  const yy = (y !== undefined) ? y : state.calY;
  const mm = (m !== undefined) ? m : state.calM;
  return String(code || "") + "|" + yy + "-" + String(mm + 1).padStart(2, "0");
}
function getLocalPaidMap(){
  try { return JSON.parse(localStorage.getItem('mdr_paid_centers') || '{}'); }
  catch(_) { return {}; }
}
function setLocalPaid(code, val, y, m){
  const mp = getLocalPaidMap();
  const k = getPaidMonthKey(code, y, m);
  if(val) mp[k] = true; else delete mp[k];
  localStorage.setItem('mdr_paid_centers', JSON.stringify(mp));
}
function getMonthKeyOnly(y, m){
  const yy = (y !== undefined) ? y : state.calY;
  const mm = (m !== undefined) ? m : state.calM;
  return yy + "-" + String(mm + 1).padStart(2, "0");
}
function isCenterPaid(code, y, m){
  if(!code) return false;
  const mk = getMonthKeyOnly(y, m);
  if(state && state.paidMonths && state.paidMonths[mk]) return true;
  if(getLocalPaidMap()[getPaidMonthKey(code, y, m)]) return true;
  if(state && state.isPaid) return true;
  return false;
}
function openPayModal(){
  state.payModalOpen = true;
  render();
}
function closePayModal(){
  state.payModalOpen = false;
  render();
}
function renderPayModal(){
  if(!state.payModalOpen) return "";
  const map = getCenterNameMap();
  const cName = currentCenterName || map[centerCode] || "નવું કેન્દ્ર";
  const mLabel = `${MONTHS_FULL[state.calM]} ${state.calY}`;
  const upiUri = `upi://pay?pa=${PAY_UPI_ID}&pn=${encodeURIComponent(PAY_UPI_NAME)}&am=${PAY_AMOUNT}&cu=INR&tn=MDR99`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(upiUri)}`;
  const waMsg = `નમસ્તે, મારું કેન્દ્ર *${cName} (${centerCode})* છે. મેં *${mLabel}* ના રિપોર્ટ અને A3 PDF માટે *₹${PAY_AMOUNT}* મોકલી દીધા છે, મારો રિપોર્ટ અનલોક કરી દો.`;
  const waUrl = `https://wa.me/${PAY_WA_NUMBER}?text=${encodeURIComponent(waMsg)}`;

  return `<div class="modal-bg" id="payModalBg">
    <div class="modal" style="text-align:center;max-width:360px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <h3 style="margin:0;color:#92400e;font-size:15.5px">🔓 ${mLabel} રિપોર્ટ અનલોક કરો</h3>
        <button id="btnClosePay" style="background:#e2e8f0;color:#475569;border:none;border-radius:6px;padding:4px 10px !important;font-size:12px !important;font-weight:700;cursor:pointer;min-height:auto !important;min-width:auto !important">✖</button>
      </div>
      <div style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;border-radius:8px;padding:7px 10px;font-size:11.5px;font-weight:700;margin-bottom:8px">
        પત્રક-૪, AWC Stock (2 પેજ), MPR/THR અને બિલ (SNA + સ્ટેટ ટોપઅપ) અનલોક કરો — માત્ર <b>₹${PAY_AMOUNT}/-</b>
      </div>

      <div style="font-size:12px;font-weight:800;color:#1a3c5e;margin-bottom:2px">૧. નીચેના QR કોડ પર ₹${PAY_AMOUNT} પે કરો</div>
      <div style="font-size:10.5px;color:#64748b">(GPay, PhonePe, Paytm, BHIM)</div>

      <div class="pay-qr-box">
        <img src="${qrUrl}" alt="UPI QR Code" />
        <div style="font-size:12.5px;font-weight:800;color:#0f172a">
          UPI: ${PAY_UPI_ID}
          <button class="btn-copy-upi" id="btnCopyUpi" style="margin-left:6px">Copy</button>
        </div>
        <div style="font-size:10.5px;color:#64748b;margin-top:2px">${PAY_UPI_NAME}</div>
        <a class="btn-upi-direct" href="${upiUri}">
          📲 GPay / PhonePe થી ₹${PAY_AMOUNT} પે કરો
        </a>
      </div>

      <div style="font-size:12px;font-weight:800;color:#1a3c5e;margin-top:6px">૨. પેમેન્ટ કર્યા પછી ટિક કરીને મોકલો</div>
      <label class="pay-confirm-lbl">
        <input type="checkbox" id="chkPayConfirm">
        <span>મેં ₹${PAY_AMOUNT} પેમેન્ટ કરી દીધું છે અને સ્ક્રીનશૉટ લીધો છે.</span>
      </label>
      <a class="btn-wa-pay disabled" id="btnWaPayLink" href="${waUrl}" target="_blank" rel="noopener">
        💬 પેમેન્ટનો સ્ક્રીનશૉટ મોકલો
      </a>
      <div style="font-size:10.5px;color:#475569;margin-top:8px;line-height:1.4">
        તમારો મેસેજ મળતા જ તરત તમારા કેન્દ્ર માટે બધા પત્રકો અને A3 પ્રિન્ટ અનલોક થઈ જશે!
      </div>
      <div style="font-size:11px;color:#0f766e;font-weight:700;margin-top:6px">
        મદદ માટે સંપર્ક: 9276505035
      </div>
    </div>
  </div>`;
}
function wrapIfLocked(innerHtml, label){
  if(isCenterPaid(centerCode)) return innerHtml;
  return `<div class="pay-blur-wrap">
    <div class="pay-blur-content">${innerHtml}</div>
    <div class="pay-lock-overlay">
      <div class="pay-lock-card">
        <div style="font-size:32px;margin-bottom:4px">🔒</div>
        <h3>${label || "રિપોર્ટ તૈયાર છે!"}</h3>
        <p>આંકડા, A3 પ્રિન્ટ અને PDF જોવા માટે <b>માત્ર ₹${PAY_AMOUNT}/-</b> પેમેન્ટ કરીને અનલોક કરો.</p>
        <button class="btn-pay-open" data-open-pay="1">🔓 ₹${PAY_AMOUNT} પે કરીને અનલોક કરો</button>
      </div>
    </div>
  </div>`;
}


/* ============================================================
   HIDDEN / DELETED LOGS HELPER
============================================================ */
function esc(s){ return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
function localDay(t){ const d = new Date(t); return isNaN(d) ? "" : d.toLocaleDateString("en-CA"); }
function getHiddenLogIds(){
  try { return new Set(JSON.parse(localStorage.getItem('mdr_hidden_logs') || '[]')); }
  catch(_) { return new Set(); }
}
function hideLogEntry(ts, code){
  const set = getHiddenLogIds();
  set.add(String(ts) + "|" + String(code));
  localStorage.setItem('mdr_hidden_logs', JSON.stringify(Array.from(set)));
}
function restoreHiddenLogs(){
  localStorage.removeItem('mdr_hidden_logs');
}

/* ============================================================
   DIMPLE MENU ANIMATION HELPER
============================================================ */
function updateDimpleMenu(){
  const nav = document.getElementById('nav');
  const drop = document.getElementById('dimpleDrop');
  if(!nav || !drop || nav.style.display === 'none') return;
  const activeBtn = nav.querySelector('button.active');
  if(!activeBtn) return;
  const color = activeBtn.dataset.c || '#ffb238';
  drop.style.setProperty('--c', color);
  activeBtn.style.setProperty('--active-c', color);
  const offset = activeBtn.offsetLeft + (activeBtn.offsetWidth / 2) - (drop.offsetWidth / 2);
  drop.style.transform = `translateX(${offset}px)`;
}
window.addEventListener('resize', updateDimpleMenu);

/* ============================================================
   CONSTANTS (કુલ ૧૦ વસ્તુઓ - હેર-ફેર 't' સાથે)
============================================================ */
const ITEMS = Object.freeze([
  {id:"tel",     name:"તેલ",     emoji:"🫙", bg:"#ffe0b2", color:"#e65100"},
  {id:"ghau",    name:"ઘઉં",     emoji:"🌾", bg:"#fff3cd", color:"#856404"},
  {id:"chokha",  name:"ચોખા",    emoji:"🍚", bg:"#d1e7dd", color:"#0a3622"},
  {id:"mug",     name:"મગ",      emoji:"🫛", bg:"#dcfce7", color:"#166534"},
  {id:"dal",     name:"દાળ",     emoji:"🥣", bg:"#fce4ec", color:"#880e4f"},
  {id:"chana",   name:"ચણા",     emoji:"🫘", bg:"#e8d5f5", color:"#5b21b6"},
  {id:"chanadal",name:"ચણાદાળનો લોટ / બેસન", emoji:"🟡", bg:"#e0f2fe", color:"#01579b"},
  {id:"shak",    name:"શાક",     emoji:"🥬", bg:"#dcfce7", color:"#15803d"},
  {id:"gol",     name:"ગોળ",     emoji:"🟫", bg:"#fef3c7", color:"#92400e"},
  {id:"tal",     name:"તલ",      emoji:"⚪", bg:"#f1f5f9", color:"#334155"}
]);
const DAYS_SHORT  = ["ર","સો","મં","બુ","ગુ","શુ","શ"];
const DAYS_TBL    = ["રવિ","સોમ","મંગળ","બુધ","ગુ","શુ","શ"];
const DAYS_FULL   = ["રવિવાર","સોમવાર","મંગળવાર","બુધવાર","ગુરુવાર","શુક્રવાર","શનિવાર"];
const MONTHS_FULL = ["જાન્યુઆરી","ફેબ્રુઆરી","માર્ચ","એપ્રિલ","મે","જૂન","જુલાઈ","ઓગસ્ટ","સપ્ટેમ્બર","ઓક્ટોબર","નવેમ્બર","ડિસેમ્બર"];
const DEFAULT_INV = {
  tel:{o:50,r:20,t:0},
  ghau:{o:500,r:200,t:0},
  chokha:{o:300,r:100,t:0},
  mug:{o:80,r:30,t:0},
  dal:{o:80,r:30,t:0},
  chana:{o:80,r:30,t:0},
  chanadal:{o:80,r:30,t:0},
  shak:{o:0,r:0,t:0},
  gol:{o:0,r:0,t:0},
  tal:{o:0,r:0,t:0}
};

/* મહિનાવાર સ્ટોક: p3._stock માં સેવ થાય છે */
const STOCK_BASE = '2026-12';   // જૂનો સ્ટોક આ મહિનાનો ગણાય
const stockKey = (y,m) => `${y}-${String(m+1).padStart(2,'0')}`;
function stockFor(y,m,store,ben){
  const k = stockKey(y,m), saved = store[k] || {};
  let prev = null, mu = null;
  if(k > STOCK_BASE){
    const py = m ? y : y-1, pm = m ? m-1 : 11;
    prev = stockFor(py,pm,store,ben);
    mu = calcMonthUsage(py,pm,ben);
  }
  const out = {};
  ITEMS.forEach(it => {
    const v = saved[it.id] || {};
    let o = 0;
    if(prev){
      const p = prev[it.id];
      o = Math.max(0, Number((p.o + p.r + p.t - (mu[it.id]||0)/1000).toFixed(3)));
    }
    out[it.id] = { o: v.o ?? o, r: v.r || 0, t: v.t || 0 };
  });
  return out;
}
function applyMonthStock(){
  if(!state.p3) state.p3 = {};
  const store = state.p3._stock || (state.p3._stock = {});
  if(!store[STOCK_BASE]) store[STOCK_BASE] = normalizeInv(state.inv);
  state.inv = stockFor(state.calY, state.calM, store, state.ben);
}
function centerInv(c,y,m){
  const store = c.p3 && c.p3._stock;
  return store ? stockFor(y,m,store,c.ben||{}) : normalizeInv(c.inv || {});
}

function normalizeInv(invObj){
  const out = {};
  ITEMS.forEach(it => {
    const src = (invObj && invObj[it.id]) ? invObj[it.id] : DEFAULT_INV[it.id];
    out[it.id] = {
      o: Number(src?.o) || 0,
      r: Number(src?.r) || 0,
      t: Number(src?.t) || 0
    };
  });
  return out;
}

/* ============================================================
   STATE & SMART CENTER NAME NORMALIZER
============================================================ */
const DEFAULT_SAJO_LIST = [
  'આકરૂ', 'ધંધુકા', 'વાગડ', 'હડાળા',
  'ભીંડા', 'સૂર્યઘોડા', 'Makni', 'બહાદરપુર',
  'પાંધરા', 'સંધાણા', 'મોટી બુમડી', 'અમરોલી',
  'Dumali', 'Motimumli'
];

function getSavedSajos(){
  const custom = JSON.parse(localStorage.getItem('custom_sajo_list') || '[]');
  const cloudSajos = (typeof state !== 'undefined' && state.con && Array.isArray(state.con.centers))
    ? state.con.centers.map(c => c.sajoName).filter(Boolean)
    : [];
  const logSajos = (typeof state !== 'undefined' && Array.isArray(state.logData))
    ? state.logData.map(l => {
        const m = String(l.details || "").match(/Sajo:\s*([^|]+)/);
        return m && m[1] ? m[1].trim() : "";
      }).filter(Boolean)
    : [];
  return [...new Set([...DEFAULT_SAJO_LIST, ...custom, ...cloudSajos, ...logSajos])];
}
function sajoPrefix(sajo){ return String(sajo||"").slice(0,2).toUpperCase(); }

function normalizeCenterKey(name){
  let s = String(name || "").trim().toLowerCase();
  s = s.replace(/[\s\-_\.]+/g, "");
  const gujMap = {
    'અ':'a','આ':'a','ા':'a','ઇ':'i','ઈ':'i','િ':'i','ી':'i','ઉ':'u','ઊ':'u','ુ':'u','ૂ':'u',
    'એ':'e','ઐ':'ai','ે':'e','ૈ':'ai','ઓ':'o','ઔ':'au','ો':'o','ૌ':'au','ં':'m','ઃ':'h','્':'',
    'ક':'k','ખ':'kh','ગ':'g','ઘ':'gh','ચ':'ch','છ':'chh','જ':'j','ઝ':'jh',
    'ટ':'t','ઠ':'th','ડ':'d','ઢ':'dh','ણ':'n','ત':'t','થ':'th','દ':'d','ધ':'dh','ન':'n',
    'પ':'p','ફ':'f','બ':'b','ભ':'bh','મ':'m','ય':'y','ર':'r','લ':'l','વ':'v','ળ':'l',
    'શ':'sh','ષ':'sh','સ':'s','હ':'h','ક્ષ':'ksh','જ્ઞ':'gn',
    '૦':'0','૧':'1','૨':'2','૩':'3','૪':'4','૫':'5','૬':'6','૭':'7','૮':'8','૯':'9'
  };
  let out = "";
  for(const ch of s){
    out += (gujMap[ch] !== undefined) ? gujMap[ch] : ch;
  }
  out = out.replace(/([a-z])\1+/g, "$1").replace(/a+/g, "a");
  return out;
}

function hashString(str){
  let hash = 0;
  for(let i=0;i<str.length;i++){
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}
function toBase36(num, len){
  let s = num.toString(36).toUpperCase();
  while(s.length < len) s = "0" + s;
  return s.slice(-len);
}
function generateCenterCode(sajo, name){
  const prefix = sajoPrefix(sajo);
  const cleanName = String(name||"").trim().replace(/\s+/g," ");
  const h = hashString(sajo + "|" + cleanName);
  return prefix + "-" + toBase36(h, 4);
}
function getCenterSajo(c){
  if(!c) return "અન્ય";
  const allSajos = getSavedSajos();
  if(c.sajoName && allSajos.includes(c.sajoName)) return c.sajoName;
  const code = String(c.centerCode || "");
  const prefix = code.split("-")[0];
  const matched = allSajos.find(s => sajoPrefix(s) === prefix);
  return matched || c.sajoName || "અન્ય";
}

function getCentersForSajo(sajo){
  if(!sajo || sajo === "__NEW__") return [];
  const byCode = new Map();
  const targetNorm = normalizeCenterKey(sajo);
  const targetPref = sajoPrefix(sajo);

  const isSameSajo = (sName, cCode) => {
    if(sName){
      if(sName === sajo || normalizeCenterKey(sName) === targetNorm) return true;
    }
    const pref = String(cCode || "").split("-")[0];
    return pref && pref === targetPref;
  };

  try {
    const localList = JSON.parse(localStorage.getItem('sajo_' + sajo + '_centers') || '[]');
    localList.forEach(c => { if(c && c.code && c.name) byCode.set(c.code, c.name); });
  } catch(_){}

  if(state && state.con && Array.isArray(state.con.centers)){
    state.con.centers.forEach(c => {
      if(c.centerCode && isSameSajo(c.sajoName, c.centerCode)){
        const nm = c.centerName || c.name;
        if(nm) byCode.set(c.centerCode, nm);
      }
    });
  }

  const hiddenSet = getHiddenLogIds();
  if(state && Array.isArray(state.logData)){
    state.logData.forEach(l => {
      if(!l || !l.centerCode || hiddenSet.has(String(l.timestamp) + "|" + String(l.centerCode))) return;
      const det = String(l.details || "");
      const mSajo = det.match(/Sajo:\s*([^|]+)/);
      const mCenter = det.match(/Center:\s*([^|]+)/);
      const sName = mSajo && mSajo[1] ? mSajo[1].trim() : "";
      const cName = mCenter && mCenter[1] ? mCenter[1].trim() : "";
      if(cName && isSameSajo(sName, l.centerCode) && !byCode.has(l.centerCode)){
        byCode.set(l.centerCode, cName);
      }
    });
  }

  return Array.from(byCode.entries())
    .map(([code, name]) => ({code, name}))
    .sort((a,b) => a.name.localeCompare(b.name, 'gu'));
}

function getCenterNameMap(){
  const map = {};
  getSavedSajos().forEach(s => {
    try {
      const list = JSON.parse(localStorage.getItem('sajo_' + s + '_centers') || '[]');
      list.forEach(c => { if(c && c.code && c.name) map[c.code] = c.name; });
    } catch(_){}
  });
  if(state && state.con && Array.isArray(state.con.centers)){
    state.con.centers.forEach(c => {
      const nm = c.centerName || c.name;
      if(c && c.centerCode && nm) map[c.centerCode] = nm;
    });
  }
  if(state && Array.isArray(state.logData)){
    state.logData.forEach(l => {
      if(l && l.centerCode && !map[l.centerCode] && l.details){
        const m = String(l.details).match(/Center:\s*([^|]+)/);
        if(m && m[1]) map[l.centerCode] = m[1].trim();
      }
    });
  }
  return map;
}

function formatCenterDisplay(code, nameMap){
  if(!code) return "—";
  if(code === "ALL") return "🌐 બધા કેન્દ્રો (ALL)";
  const map = nameMap || getCenterNameMap();
  const nm = map[code];
  return nm ? `${nm} <span style="color:#64748b;font-weight:500">(${code})</span>` : code;
}

let currentSajo = localStorage.getItem('current_sajo') || '';
let centerCode = localStorage.getItem("anganwadi_center_code") || "";
let currentCenterName = localStorage.getItem("anganwadi_center_name") || "";
let currentCenterPin = localStorage.getItem("anganwadi_center_pin") || "";

let state = {
  inv: normalizeInv(DEFAULT_INV),
  ben: {},
  p3: {},
  unreadMsgs: [],
  adminMsgHistory: [],
  msgSending: false,
  msgTargets: [],
  helpOpen: false,
  helpSending: false,
  sajoSyncing: false,
  pinModal: null,
  payModalOpen: false,
  isPaid: false,
  paidMonths: {},
  tab:-1,
  calY: new Date().getFullYear(),
  calM: new Date().getMonth(),
  modal:null, modalVal:"", rptTab:"awc2",
  adminUnlocked:false, logData:[], logFilter:{center:"",action:"",date:""},
  adminTab:"logs",
  con:{ loading:false, error:"", centers:[],
        selY:new Date().getFullYear(), selM:new Date().getMonth(), selSajo:"all" }
};


/* ============================================================
   OFFLINE-FIRST SYNC QUEUE
============================================================ */
let syncQueue = [];
let isSyncing = false;
let isOnline = navigator.onLine;

window.addEventListener('online', () => {
  isOnline = true;
  setStatus("🟢 Network OK — Syncing...", "#1b8f57");
  processSyncQueue();
});

window.addEventListener('offline', () => {
  isOnline = false;
  setStatus("🔴 Offline — Local save માત્ર", "#e67e22");
});

function addToSyncQueue(data){
  syncQueue = [];
  syncQueue.push({
    action: 'save',
    data: data,
    centerCode: centerCode,
    timestamp: Date.now(),
    retries: 0
  });
  localStorage.setItem("sync_queue_" + centerCode, JSON.stringify(syncQueue));
}

async function cloudSaveWithRetry(data, retries = 3, requeue = true){
  if(!_hasURL) return false;
  for(let attempt = 1; attempt <= retries; attempt++){
    try{
      setStatus(`⏳ Cloud save (${attempt}/${retries})...`, "#2563a8");
      const ctrl = new AbortController();
      const tid = setTimeout(()=>ctrl.abort(), 12000);
      const map = getCenterNameMap();
      const cName = currentCenterName || map[centerCode] || "";
      
      const res = await fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: {"Content-Type": "text/plain;charset=utf-8"},
        body: JSON.stringify({
          action: "SAVE",
          centerCode: centerCode,
          centerName: cName,
          sajoName: currentSajo,
          pin: currentCenterPin,
          inv: data.inv,
          ben: data.ben,
          p3: data.p3
        }),
        signal: ctrl.signal
      });
      clearTimeout(tid);
      
      const result = await res.json();
      if(result.success || result.status === "ok"){
        setStatus(`✅ Cloud saved — ${new Date().toLocaleTimeString('gu-IN')}`, "#1b8f57");
        sendLog("SAVE", `ક્લાઉડ સેવ successful`);
        return true;
      } else {
        throw new Error(result.message || result.msg || "Save failed");
      }
    } catch(e){
      if(attempt === retries){
        if(requeue) addToSyncQueue(data);
        setStatus(`📤 Queued for sync (${syncQueue.length} pending)`, "#f59e0b");
        return false;
      }
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
}

async function processSyncQueue(){
  if(!_hasURL || isSyncing || !isOnline || syncQueue.length === 0) return;
  
  isSyncing = true;
  let successCount = 0;
  let failedCount = 0;
  
  for(let i = 0; i < syncQueue.length; i++){
    const item = syncQueue[i];
    if(item.action === 'save'){
      const result = await cloudSaveWithRetry(item.data, 2, false);
      if(result){
        successCount++;
        syncQueue.splice(i, 1);
        i--;
      } else {
        failedCount++;
      }
      await new Promise(r => setTimeout(r, 500));
    }
  }
  
  if(syncQueue.length > 0){
    localStorage.setItem("sync_queue_" + centerCode, JSON.stringify(syncQueue));
  } else {
    localStorage.removeItem("sync_queue_" + centerCode);
  }
  
  isSyncing = false;
  
  if(successCount > 0){
    setStatus(`✅ ${successCount} synced | ${failedCount} pending`, "#1b8f57");
  }
  updateSyncStatus();
}

function loadSyncQueue(){
  const raw = localStorage.getItem("sync_queue_" + centerCode);
  if(raw){
    try{
      syncQueue = JSON.parse(raw);
      if(syncQueue.length > 0 && isOnline && _hasURL){
        setTimeout(processSyncQueue, 1000);
      }
    } catch(_){}
  }
}

let _saveTimer = null;
function scheduleSave(){ 
  clearTimeout(_saveTimer); 
  _saveTimer = setTimeout(saveState, 800); 
}

/* ============================================================
   STATUS BAR
============================================================ */
function updateSyncStatus(){
  const qCountEl = document.getElementById("queueCount");
  const qNumEl = document.getElementById("queueNum");
  const statusText = document.getElementById("syncStatusText");
  
  if(syncQueue.length > 0 && _hasURL){
    if(qCountEl) qCountEl.style.display = "inline-block";
    if(qNumEl) qNumEl.textContent = syncQueue.length;
    if(statusText) statusText.textContent = "Syncing pending...";
  } else {
    if(qCountEl) qCountEl.style.display = "none";
  }
}

function setStatus(msg, color="#1b8f57"){
  const s = document.getElementById("syncStatus");
  if(!s) return;
  s.style.display  = "block";
  const textEl = document.getElementById("syncStatusText");
  if(textEl) textEl.textContent = msg;
  s.style.background = color === "#1b8f57" ? "#e8f5e9" : (color === "#cc3d3d" ? "#fee2e2" : (color === "#f59e0b" ? "#fef3c7" : "#dbeafe"));
  s.style.color    = color;
  updateSyncStatus();
}

/* ============================================================
   ADMIN MESSAGE BANNER & HELP DESK ACTIONS
============================================================ */
function renderAdminMsgBanner(){
  const area = document.getElementById("adminMsgArea");
  if(!area) return;
  const visibleMsgs = (state.unreadMsgs || []).filter(m => !String(m.message || "").startsWith(INBOX_TAG));
  if(!centerCode || !visibleMsgs.length){
    area.innerHTML = "";
    return;
  }
  area.innerHTML = `<div class="container" style="padding-bottom:0">` + visibleMsgs.map(m => {
    const dt = m.timestamp ? new Date(m.timestamp).toLocaleString('gu-IN', {timeZone:'Asia/Kolkata'}) : "";
    return `<div class="admin-msg-banner">
      <div class="admin-msg-title">
        <span>📩 Admin તરફથી સૂચના</span>
        <span style="font-size:10px;font-weight:500;color:#78350f">${dt}</span>
      </div>
      <div class="admin-msg-text">${esc(m.message)}</div>
      <button class="admin-msg-ack" data-ack-msg="${m.id}">✅ સમજાઈ ગયું / બંધ કરો</button>
    </div>`;
  }).join("") + `</div>`;
}

async function acknowledgeMessage(msgId){
  state.unreadMsgs = (state.unreadMsgs || []).filter(m => m.id !== msgId);
  renderAdminMsgBanner();
  if(!_hasURL || !centerCode) return;
  try{
    await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({
        action: "READ_MSG",
        centerCode: centerCode,
        msgId: msgId
      })
    });
  }catch(_){}
}

async function sendHelpMessageFromCenter(){
  const txtEl = document.getElementById("helpMsgInput");
  const nameEl = document.getElementById("helpGuestCenter");
  const rawMsg = txtEl ? txtEl.value.trim() : "";
  if(!rawMsg){ alert("⚠️ તમારો પ્રશ્ન અથવા સમસ્યા લખો!"); return; }
  if(!_hasURL){ alert("❌ ઈન્ટરનેટ ચાલુ નથી, થોડીવાર પછી પ્રયાસ કરો."); return; }

  const map = getCenterNameMap();
  const cCode = centerCode || "GUEST";
  const cName = currentCenterName || map[centerCode] || (nameEl ? nameEl.value.trim() : "") || "નવું કેન્દ્ર";
  const sajoInfo = currentSajo ? ` [સેજો: ${currentSajo}]` : "";
  const formattedMsg = `${INBOX_TAG} ${cName} (${cCode})${sajoInfo}: ${rawMsg}`;

  state.helpSending = true;
  render();

  try{
    const res = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({
        action: "SEND_MSG",
        centerCode: cCode,
        centerName: cName,
        message: formattedMsg
      })
    });
    const data = await res.json();
    if(data.status === "ok" || data.success){
      state.helpSending = false;
      state.helpOpen = false;
      render();
      alert("✅ તમારો મેસેજ Admin ને મોકલાઈ ગયો છે! ટૂંક સમયમાં જવાબ એપમાં જ ઉપર દેખાશે.");
    } else {
      throw new Error(data.msg || "Send failed");
    }
  }catch(e){
    state.helpSending = false;
    render();
    alert("⚠️ મેસેજ મોકલવામાં ભૂલ થઈ, ફરી પ્રયાસ કરો.");
  }
}

function syncMsgChecks(){
  const list = state.msgTargets || [];
  document.querySelectorAll('input.msg-target').forEach(c => { c.checked = list.includes(c.value); });
  const el = document.getElementById("msgTargetCount");
  if(el) el.textContent = "પસંદ કરેલ: " + (list.includes("ALL") ? "બધા કેન્દ્રો" : list.length);
}

async function sendAdminMessage(){
  const txtEl = document.getElementById("msgBodyInput");
  const targets = (state.msgTargets || []).slice();
  const message = txtEl ? txtEl.value.trim() : "";
  if(!targets.length){ alert("⚠️ ઓછામાં ઓછું એક કેન્દ્ર પસંદ કરો"); return; }
  if(!message){ alert("⚠️ મેસેજ લખો"); return; }
  if(!_hasURL){ alert("❌ Offline mode માં મેસેજ મોકલી શકાય નહીં"); return; }

  const nameMap = getCenterNameMap();
  const failed = [];

  state.msgSending = true;
  render();

  for(let i = 0; i < targets.length; i++){
    const targetCode = targets[i];
    const targetName = targetCode === "ALL" ? "બધા કેન્દ્રો" : (nameMap[targetCode] || targetCode);
    setStatus(`⏳ મેસેજ મોકલાઈ રહ્યો છે (${i+1}/${targets.length})...`, "#2563a8");
    try{
      const res = await fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: {"Content-Type": "text/plain;charset=utf-8"},
        body: JSON.stringify({
          action: "SEND_MSG",
          centerCode: targetCode,
          centerName: targetName,
          message: message
        })
      });
      const data = await res.json();
      if(!(data.status === "ok" || data.success)) throw new Error(data.msg || "Send failed");
      sendLog("MSG", `To: ${targetName} (${targetCode}) | ${message.slice(0,40)}`);
    }catch(e){
      failed.push(targetCode);
    }
  }

  state.msgTargets = failed;
  await fetchMessageHistory(true);
  state.msgSending = false;
  render();
  if(failed.length){
    setStatus(`❌ ${failed.length} કેન્દ્રને મેસેજ નિષ્ફળ`, "#cc3d3d");
    alert("⚠️ આ કેન્દ્રોને મેસેજ ગયો નથી (તે હજી ટિક કરેલા છે):\n" + failed.map(c => nameMap[c] || c).join(", "));
  } else {
    setStatus(`✅ ${targets.length === 1 && targets[0] === "ALL" ? "બધા કેન્દ્રો" : targets.length + " કેન્દ્ર"} ને મેસેજ મોકલાઈ ગયો`, "#1b8f57");
  }
}

async function fetchMessageHistory(silent=false){
  if(!_hasURL) return;
  if(!silent) setStatus("⏳ મેસેજ હિસ્ટ્રી...", "#2563a8");
  try{
    const res = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({ action: "GET_MESSAGES" })
    });
    const data = await res.json();
    if(data.status === "ok"){
      state.adminMsgHistory = data.messages || [];
      if(!silent) setStatus(`✅ ${state.adminMsgHistory.length} messages`);
    }
  }catch(_){}
  render();
}

/* ============================================================
   CLOUD SAJO & CENTER AUTO-SYNC (60s ટાઈમઆઉટ)
============================================================ */
const _hasURL = APPS_SCRIPT_URL && !APPS_SCRIPT_URL.includes("YOUR_URL");
let _sajoSyncedOnce = false;

async function syncCloudSajos(){
  if(_sajoSyncedOnce || !_hasURL || !isOnline || state.sajoSyncing) return;
  _sajoSyncedOnce = true;
  state.sajoSyncing = true;
  render();

  const safetyTimer = setTimeout(() => {
    if(state.sajoSyncing){
      state.sajoSyncing = false;
      render();
    }
  }, 62000);

  try{
    const ctrl = new AbortController();
    const tid  = setTimeout(()=>ctrl.abort(), 60000);
    const [r1, r2] = await Promise.allSettled([
      fetch(`${APPS_SCRIPT_URL}?action=getAllCenters&t=${Date.now()}`, {signal: ctrl.signal}),
      fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: {"Content-Type": "text/plain;charset=utf-8"},
        body: JSON.stringify({action: "GET_CENTERS"}),
        signal: ctrl.signal
      })
    ]);
    clearTimeout(tid);

    const resCenters = r1.status === "fulfilled" ? r1.value : null;
    const resLogs    = r2.status === "fulfilled" ? r2.value : null;

    const custom = JSON.parse(localStorage.getItem('custom_sajo_list') || '[]');
    let listUpdated = false;

    const addSajoAndCenter = (sName, cName, cCode, ts) => {
      sName = String(sName || "").trim();
      cName = String(cName || "").trim();
      cCode = String(cCode || "").trim();
      if(sName && !DEFAULT_SAJO_LIST.includes(sName) && !custom.includes(sName)){
        custom.push(sName);
        listUpdated = true;
      }
      if(sName && cName && cCode){
        const key = 'sajo_' + sName + '_centers';
        const localList = JSON.parse(localStorage.getItem(key) || '[]');
        if(!localList.some(x => x.code === cCode)){
          localList.push({name: cName, code: cCode, createdAt: ts || new Date().toISOString()});
          localStorage.setItem(key, JSON.stringify(localList));
        }
      }
    };

    if(resCenters){
      try{
        const dataC = await resCenters.json();
        if(dataC && dataC.status === "ok" && Array.isArray(dataC.centers)){
          state.con.centers = dataC.centers;
          dataC.centers.forEach(c => {
            addSajoAndCenter(c.sajoName, c.centerName || c.name, c.centerCode, c.updatedAt);
          });
        }
      }catch(_){}
    }

    if(resLogs){
      try{
        const dataL = await resLogs.json();
        if(dataL && Array.isArray(dataL.data)){
          state.logData = dataL.data;
          dataL.data.forEach(l => {
            const det = String(l.details || "");
            const mSajo = det.match(/Sajo:\s*([^|]+)/);
            const mCenter = det.match(/Center:\s*([^|]+)/);
            addSajoAndCenter(
              mSajo && mSajo[1] ? mSajo[1] : "",
              mCenter && mCenter[1] ? mCenter[1] : "",
              l.centerCode,
              l.timestamp
            );
          });
        }
      }catch(_){}
    }

    if(listUpdated) localStorage.setItem('custom_sajo_list', JSON.stringify(custom));
  }catch(_){}

  clearTimeout(safetyTimer);
  state.sajoSyncing = false;
  render();
}

/* ============================================================
   PIN AUTHENTICATION & LOGIN FLOW
============================================================ */
async function initiateCenterLogin(sajo, finalName, finalCode){
  if(!_hasURL || !isOnline){
    completeLogin(sajo, finalName, finalCode, "", false);
    return;
  }

  state.pinModal = { mode: 'checking', sajo, name: finalName, code: finalCode, err: '', loading: true };
  render();

  try{
    const ctrl = new AbortController();
    const tid  = setTimeout(()=>ctrl.abort(), 15000);
    const res  = await fetch(`${APPS_SCRIPT_URL}?centerCode=${encodeURIComponent(finalCode)}&t=${Date.now()}`, {signal: ctrl.signal});
    clearTimeout(tid);
    const data = await res.json();

    if(data.status === "need_pin"){
      state.pinModal = { mode: 'verify', sajo, name: finalName, code: finalCode, err: '', loading: false };
    } else if(data.status === "need_new_pin"){
      state.pinModal = { mode: 'create', sajo, name: finalName, code: finalCode, err: '', loading: false };
    } else {
      state.pinModal = null;
      completeLogin(sajo, finalName, finalCode, "", data.status === "new_user");
      return;
    }
  }catch(e){
    state.pinModal = null;
    alert("⚠️ સર્વર સાથે સંપર્ક થઈ શક્યો નહીં, ફરી પ્રયાસ કરો.");
  }
  render();
}

async function submitPinModal(){
  const pm = state.pinModal;
  if(!pm) return;
  const p1 = (document.getElementById("pinInput1")?.value || "").trim();
  const p2 = (document.getElementById("pinInput2")?.value || "").trim();

  if(!/^\d{4}$/.test(p1)){
    pm.err = "⚠️ ફક્ત 4 અંકનો PIN (દા.ત. 1234) લખો!";
    render();
    return;
  }

  if(pm.mode === 'create'){
    if(p1 !== p2){
      pm.err = "❌ બંને PIN સરખા નથી! ફરીથી લખો.";
      render();
      return;
    }
  }

  pm.loading = true;
  pm.err = "";
  render();

  try{
    const ctrl = new AbortController();
    const tid  = setTimeout(()=>ctrl.abort(), 15000);
    const res  = await fetch(`${APPS_SCRIPT_URL}?centerCode=${encodeURIComponent(pm.code)}&pin=${encodeURIComponent(p1)}&t=${Date.now()}`, {signal: ctrl.signal});
    clearTimeout(tid);
    const data = await res.json();

    if(data.status === "wrong_pin"){
      pm.loading = false;
      pm.err = data.msg || "❌ ખોટો PIN! ફરી પ્રયાસ કરો.";
      render();
      return;
    }

    const isNew = (data.status === "new_user");
    const savedSajo = pm.sajo, savedName = pm.name, savedCode = pm.code;
    state.pinModal = null;
    completeLogin(savedSajo, savedName, savedCode, p1, isNew);
  }catch(e){
    pm.loading = false;
    pm.err = "⚠️ નેટવર્ક એરર, ફરી પ્રયાસ કરો.";
    render();
  }
}

function completeLogin(sajo, finalName, finalCode, pin, isNewLogin){
  const custom = JSON.parse(localStorage.getItem('custom_sajo_list') || '[]');
  if(!custom.includes(sajo) && !DEFAULT_SAJO_LIST.includes(sajo)){
    custom.push(sajo);
    localStorage.setItem('custom_sajo_list', JSON.stringify(custom));
  }

  const key = 'sajo_' + sajo + '_centers';
  const centers = JSON.parse(localStorage.getItem(key) || '[]');
  if(!centers.some(c => c.code === finalCode)){
    centers.push({name: finalName, code: finalCode, createdAt: new Date().toISOString()});
    localStorage.setItem(key, JSON.stringify(centers));
  }

  currentSajo = sajo;
  centerCode = finalCode;
  currentCenterName = finalName;
  currentCenterPin = pin || "";
  localStorage.setItem('current_sajo', sajo);
  localStorage.setItem('anganwadi_center_code', centerCode);
  localStorage.setItem('anganwadi_center_name', finalName);
  localStorage.setItem('anganwadi_center_pin', currentCenterPin);
  sendLog('LOGIN', `Sajo: ${sajo} | Center: ${finalName}`);
  bootApp(isNewLogin);
}

/* ============================================================
   CLOUD — load & save
============================================================ */
function bootApp(isNewLogin=false){
  if(!centerCode){ render(); return; }
  loadLocalFallback();
  loadSyncQueue();
  showNav();
  showHeaderInfo();
  render();
  setTimeout(async ()=>{
    if(!_hasURL){
      setStatus("🧪 Test / Offline Mode — Local save માત્ર", "#e67e22");
      return;
    }
    if(isOnline) {
      await processSyncQueue();
      await syncCloud(isNewLogin);        
    } else {
      setStatus("🔴 Offline — Local save માત્ર", "#e67e22");
    }
  }, 200);
}

function loadLocalFallback(){
  const raw = localStorage.getItem("mdr_offline_" + centerCode);
  if(raw){
    try{
      const d = JSON.parse(raw);
      if(d.inv) state.inv = normalizeInv(d.inv);
      if(d.ben) state.ben = d.ben;
      if(d.p3) state.p3 = d.p3;
      if(d.paidMonths) state.paidMonths = d.paidMonths;
    }catch(_){}
  }
  try{ state.buys = JSON.parse(localStorage.getItem("mdr_buys_" + centerCode) || "{}") || {}; }catch(_){ state.buys = {}; }
  const rawP3 = localStorage.getItem("mdr_p3_" + centerCode);
  if(rawP3){
    try{ state.p3 = JSON.parse(rawP3) || state.p3; }catch(_){}
  }
}

async function syncCloud(isNewLogin=false){
  if(!_hasURL){ setStatus("🧪 Test / Offline Mode — Local save માત્ર","#e67e22"); return; }
  if(!isOnline) { setStatus("🔴 Offline — Local માત્ર", "#e67e22"); return; }
  
  setStatus("⏳ Background sync...","#2563a8");
  try{
    const ctrl = new AbortController();
    const tid  = setTimeout(()=>ctrl.abort(), 15000);
    const res  = await fetch(`${APPS_SCRIPT_URL}?centerCode=${encodeURIComponent(centerCode)}&pin=${encodeURIComponent(currentCenterPin)}`,{signal:ctrl.signal});
    clearTimeout(tid);
    
    if(!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if(data.status === "wrong_pin" || data.status === "need_pin"){
      alert("🔒 આ કેન્દ્રનો PIN બદલાઈ ગયો છે અથવા રીસેટ થયો છે. કૃપા કરીને ફરીથી લોગિન કરો.");
      forceLogout();
      return;
    }

    if(data && Array.isArray(data.messages)){
      state.unreadMsgs = data.messages.filter(m => !String(m.message || "").startsWith(INBOX_TAG));
      renderAdminMsgBanner();
    }
    
    if(data && data.status !== "new_user" && data.status !== "error"){
      if(!syncQueue.length){
        if(data.inv) state.inv = normalizeInv(data.inv);
        if(data.ben) state.ben = data.ben;
        if(data.paidMonths && typeof data.paidMonths === 'object') state.paidMonths = data.paidMonths;
      }
      localStorage.setItem("mdr_offline_" + centerCode, JSON.stringify({inv:state.inv, ben:state.ben, p3:state.p3, paidMonths:state.paidMonths||{}}));
      setStatus(`☁️ Synced — ${centerCode}`);
      render();
    } else if(data.status === "new_user"){
      setStatus(`🆕 નવું કેન્દ્ર: ${centerCode}`);
      sendLog("NEW", `નવી આંગણ: ${centerCode}`);
      if(isNewLogin) saveState();
    } else {
      throw new Error(data.msg || "unknown");
    }
  }catch(e){
    const msg = e.name === "AbortError" ? "Timeout (15s)" : e.message;
    setStatus(`⚠️ Sync fail | ${msg}`, "#e67e22");
  }
}

async function saveState(){
  if(!centerCode) return;
  
  const dataToSave = {inv: state.inv, ben: state.ben, p3: state.p3, timestamp: new Date().toISOString()};
  localStorage.setItem("mdr_offline_" + centerCode, JSON.stringify(dataToSave));
  localStorage.setItem("mdr_p3_" + centerCode, JSON.stringify(state.p3 || {}));
  
  if(!_hasURL){ 
    setStatus(`💾 Local save OK — ${new Date().toLocaleTimeString('gu-IN')}`, "#1b8f57"); 
    return; 
  }
  
  if(!isOnline){
    addToSyncQueue(dataToSave);
    setStatus("📤 Queued (Offline) — Local save OK", "#f59e0b");
    return;
  }

  setStatus("⏳ ક્લાઉડ save...","#2563a8");
  try{
    const ctrl = new AbortController();
    const tid  = setTimeout(()=>ctrl.abort(), 15000);
    const map = getCenterNameMap();
    const cName = currentCenterName || map[centerCode] || "";
    
    const res  = await fetch(APPS_SCRIPT_URL,{
      method:"POST",
      headers:{"Content-Type":"text/plain;charset=utf-8"},
      body:JSON.stringify({
        action: "SAVE",
        centerCode: centerCode,
        centerName: cName,
        sajoName: currentSajo,
        pin: currentCenterPin,
        inv: state.inv, 
        ben: state.ben,
        p3: state.p3
      }),
      signal: ctrl.signal
    });
    
    clearTimeout(tid);
    const result = await res.json();
    
    if(result.success || result.status === "ok"){
      syncQueue = [];
      localStorage.removeItem("sync_queue_" + centerCode);
      setStatus(`✅ Cloud saved — ${new Date().toLocaleTimeString('gu-IN')}`);
      sendLog("SAVE", `ડેટા save — ${cName ? cName + ' (' + centerCode + ')' : centerCode}`);
    } else {
      addToSyncQueue(dataToSave);
      setStatus(`⚠️ Cloud error: ${result.message||result.msg||"?"} | Queued`,"#f59e0b");
    }
  }catch(e){
    const msg = e.name === "AbortError" ? "Timeout" : e.message;
    addToSyncQueue(dataToSave);
    setStatus(`⚠️ Cloud fail: ${msg} | Queued (${syncQueue.length})`,"#f59e0b");
  }
}

function forceLogout(){
  localStorage.removeItem("anganwadi_center_code");
  localStorage.removeItem("anganwadi_center_name");
  localStorage.removeItem("anganwadi_center_pin");
  centerCode="";
  currentCenterName="";
  currentCenterPin="";
  state.unreadMsgs=[];
  state.inv=normalizeInv(DEFAULT_INV);
  state.ben={};
  state.buys={};
  state.p3={};
  state.paidMonths={};
  syncQueue=[];
  clearTimeout(_saveTimer);
  invalidateCache();
  const bar=document.getElementById("centerInfoBar"), btn=document.getElementById("btnLogoutHeader");
  if(bar){bar.style.display="none";bar.innerHTML="";}
  if(btn) btn.style.display="none";
  document.getElementById("nav").style.display="none";
  _sajoSyncedOnce = false;
  render();
}

/* ============================================================
   CARRY FORWARD CLOSING BALANCE
============================================================ */
function carryLastMonthBalance(){
  let prevM = state.calM - 1;
  let prevY = state.calY;
  if(prevM < 0){ prevM = 11; prevY--; }
  const prevMonthName = MONTHS_FULL[prevM];
  const curMonthName  = MONTHS_FULL[state.calM];

  if(!confirm(`🔄 ${prevMonthName} ${prevY} ની બંધ સિલકને ${curMonthName} ${state.calY} ની ઊઘડતી સિલક બનાવવી છે?\n\n(આવક અને હેર-ફેર 0 થઈ જશે)`)) return;

  const prevMU = calcMonthUsage(prevY, prevM, state.ben);
  ITEMS.forEach(it => {
    const iv = state.inv[it.id] || {o:0, r:0, t:0};
    const opening = (Number(iv.o)||0) + (Number(iv.r)||0) + (Number(iv.t)||0);
    const used = (prevMU[it.id] || 0) / 1000;
    const closing = Math.max(0, Number((opening - used).toFixed(3)));
    state.inv[it.id] = { o: closing, r: 0, t: 0 };
  });
  invalidateCache();
  saveState();
  render();
  alert(`✅ ${prevMonthName} ની બંધ સિલક ઊઘડતી સિલકમાં સેટ થઈ ગઈ!`);
}

/* ============================================================
   HELPERS
============================================================ */
function showNav(){
  document.getElementById("nav").style.display = "flex";
  document.getElementById("syncStatus").style.display = "block";
  requestAnimationFrame(updateDimpleMenu);
}
function showHeaderInfo(){
  const bar = document.getElementById("centerInfoBar");
  const btn = document.getElementById("btnLogoutHeader");
  const map = getCenterNameMap();
  const cName = currentCenterName || map[centerCode] || "";
  if(bar && centerCode){
    bar.style.display="block";
    bar.innerHTML = cName
      ? `🏢 કેન્દ્ર: <b style="color:#f39c12">${cName}</b> <span style="opacity:.8">(${centerCode})</span> 🔒`
      : `🏢 કેન્દ્ર: <b style="color:#f39c12">${centerCode}</b> 🔒`;
  }
  if(btn) btn.style.display = "block";
}

async function sendLog(action, details){
  if(!_hasURL || !centerCode) return;
  try{
    await fetch(APPS_SCRIPT_URL,{
      method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},
      body:JSON.stringify({action:"LOG",centerCode,logAction:action,logDetails:details,timestamp:new Date().toISOString()})
    });
  }catch(_){}
}
async function fetchLogs(){
  if(!_hasURL){ setStatus("🧪 Offline Test Mode — Logs ઉપલબ્ધ નથી","#e67e22"); render(); return; }
  setStatus("⏳ Logs...","#2563a8");
  try{
    const res = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({
        action: "GET_CENTERS",
        centerCode: centerCode,
        sajoName: currentSajo
      })
    });
    const data = await res.json();
    state.logData = data.data || [];
    setStatus(`✅ ${state.logData.length} logs`);
  } catch(err) {
    state.logData = [];
    setStatus("❌ Log fetch નિષ્ફળ","#cc3d3d");
  }
  render();
}

async function fetchAllCenters(silent=false){
  if(!_hasURL){ if(!silent){ state.con.error = "Offline Test Mode માં Cloud URL સેટ નથી."; render(); } return; }
  // પહેલાં છેલ્લો સેવ કરેલો ડેટા તરત બતાવો
  if(!state.con.centers.length){
    try{ state.con.centers = JSON.parse(localStorage.getItem('mdr_con_cache') || '[]'); }catch(_){}
    if(state.con.centers.length) render();
  }
  if(!silent){ state.con.loading = !state.con.centers.length; state.con.error = ""; render(); setStatus("⏳ બધા centers લોડ થાય છે...","#2563a8"); }
  try{
    const ctrl = new AbortController();
    const tid  = setTimeout(()=>ctrl.abort(), 60000);
    const res  = await fetch(`${APPS_SCRIPT_URL}?action=getAllCenters&t=${Date.now()}`,{signal:ctrl.signal});
    clearTimeout(tid);
    const data = await res.json();
    if(data.status==="ok"){
      state.con.centers = data.centers || [];
      try{ localStorage.setItem('mdr_con_cache', JSON.stringify(state.con.centers.map(c => ({...c, pin: undefined})))); }catch(_){}
      const custom = JSON.parse(localStorage.getItem('custom_sajo_list') || '[]');
      let updated = false;
      state.con.centers.forEach(c => {
        const s = String(c.sajoName || "").trim();
        if(s && !DEFAULT_SAJO_LIST.includes(s) && !custom.includes(s)){
          custom.push(s); updated = true;
        }
      });
      if(updated) localStorage.setItem('custom_sajo_list', JSON.stringify(custom));
      if(!silent) setStatus(`✅ ${state.con.centers.length} centers loaded`);
    } else { throw new Error(data.msg||"unknown"); }
  }catch(e){
    if(!silent){ state.con.error = e.name==="AbortError"?"Timeout (60s)":e.message; setStatus("❌ Consolidation fail","#cc3d3d"); }
  }
  if(!silent) state.con.loading = false;
  render();
}

async function resetCenterPin(targetCode, targetName){
  if(!confirm(`🔓 શું તમારે "${targetName}" (${targetCode}) નો PIN રીસેટ કરવો છે?\n\nરીસેટ કર્યા પછી તે કેન્દ્રની બહેન પહેલીવાર લોગિન કરશે ત્યારે નવો 4-અંકનો PIN સેટ કરી શકશે.`)) return;
  setStatus("⏳ PIN રીસેટ થાય છે...", "#2563a8");
  try{
    const res = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({ action: "RESET_PIN", centerCode: targetCode })
    });
    const data = await res.json();
    if(data.status === "ok"){
      setStatus(`✅ ${targetName} નો PIN રીસેટ થઈ ગયો!`, "#1b8f57");
      await fetchAllCenters(true);
    } else {
      alert("❌ " + (data.msg || "PIN reset failed"));
    }
  }catch(e){
    alert("⚠️ નેટવર્ક એરર!");
  }
}

/* ============================================================
   ADMIN MESSAGE & CONSOLIDATION HTML
============================================================ */
function buildAdminMessageHTML(){
  const nameMap = getCenterNameMap();
  const codeSet = new Set();
  (state.con.centers || []).forEach(c => { if(c.centerCode) codeSet.add(c.centerCode); });
  (state.logData || []).forEach(l => { if(l.centerCode) codeSet.add(l.centerCode); });
  Object.keys(nameMap).forEach(k => codeSet.add(k));

  const picked = state.msgTargets || [];
  const centerChecks = ["ALL", ...Array.from(codeSet).filter(c => c !== "ALL" && c !== "GUEST").sort()].map(code => {
    const lbl = code === "ALL" ? "🌐 બધા કેન્દ્રો" : (nameMap[code] ? `${nameMap[code]} (${code})` : code);
    return `<label style="display:flex;align-items:center;gap:10px;padding:9px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;font-weight:700;cursor:pointer">
      <input type="checkbox" class="msg-target" value="${code}" ${picked.includes(code) ? "checked" : ""} style="width:18px;height:18px;flex-shrink:0;accent-color:#7c3aed">
      <span>${lbl}</span>
    </label>`;
  }).join("");

  const templates = [
    "બેન, તમે ઊઘડતી સિલક ગ્રામમાં નાખી છે, તે કિલોમાં નાખો.",
    "બેન, તમારા કેન્દ્રનો PIN રીસેટ કરી દીધો છે. હવે નવો 4-અંકનો PIN સેટ કરી લો.",
    "બેન, આજની દૈનિક લાભાર્થી હાજરી એપમાં અપડેટ કરી દેજો."
  ];

  const allMsgs = (state.adminMsgHistory || []).slice().reverse();
  const incomingMsgs = allMsgs.filter(m => String(m.message || "").startsWith(INBOX_TAG));
  const outgoingMsgs = allMsgs.filter(m => !String(m.message || "").startsWith(INBOX_TAG));

  const inboxRows = incomingMsgs.map(m => {
    const ts = m.timestamp ? new Date(m.timestamp).toLocaleString('gu-IN', {timeZone:'Asia/Kolkata'}) : "—";
    const cleanText = String(m.message || "").replace(INBOX_TAG, "").trim();
    const replyBtn = (m.centerCode && m.centerCode !== "GUEST")
      ? `<button class="msg-chip" data-reply-code="${m.centerCode}" style="background:#dcfce7;color:#166534;border-color:#86efac">↩️ જવાબ</button>`
      : "";
    return `<tr>
      <td>${ts}</td>
      <td style="white-space:normal;min-width:200px;font-weight:700;color:#0f172a">${esc(cleanText)}</td>
      <td>${replyBtn}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="3" style="padding:14px;color:#94a3b8;text-align:center">— હજી કોઈ બહેનનો પ્રશ્ન આવ્યો નથી —</td></tr>`;

  const histRows = outgoingMsgs.map(m => {
    const ts = m.timestamp ? new Date(m.timestamp).toLocaleString('gu-IN', {timeZone:'Asia/Kolkata'}) : "—";
    const readCount = Array.isArray(m.readBy) ? m.readBy.length : 0;
    const statusBadge = m.centerCode === "ALL"
      ? `<span class="log-badge log-SAVE">👁️ ${readCount} કેન્દ્રે વાંચ્યું</span>`
      : (readCount > 0
          ? `<span class="log-badge log-NEW">✅ વંચાયેલ</span>`
          : `<span class="log-badge log-LOGIN">⏳ બાકી (Unread)</span>`);
    return `<tr>
      <td>${ts}</td>
      <td><b>${formatCenterDisplay(m.centerCode, nameMap)}</b></td>
      <td style="white-space:normal;min-width:180px">${esc(m.message)}</td>
      <td>${statusBadge}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="4" style="padding:18px;color:#94a3b8;text-align:center">— હજી કોઈ મેસેજ મોકલ્યો નથી —</td></tr>`;

  return `<div style="padding:12px">
    <div style="background:#f0fdf4;border:1.5px solid #86efac;border-radius:10px;padding:10px;margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <h4 style="font-size:13px;color:#166534;margin:0">📥 બહેનો તરફથી આવેલા પ્રશ્નો (${incomingMsgs.length})</h4>
        <button id="btnRefreshMsgs" style="padding:5px 10px !important;background:#1b8f57;color:#fff;border:none;border-radius:6px;font-family:inherit;font-weight:700;font-size:11px !important;cursor:pointer;min-height:auto !important">🔄 Refresh</button>
      </div>
      <div class="log-table-wrap" style="max-height:240px">
        <table class="log-table">
          <thead><tr><th>📅 સમય</th><th>💬 બહેનનો પ્રશ્ન / કેન્દ્ર</th><th>⚡</th></tr></thead>
          <tbody>${inboxRows}</tbody>
        </table>
      </div>
    </div>

    <div style="background:#faf5ff;border:1px solid #e9d5ff;border-radius:10px;padding:12px;margin-bottom:14px">
      <label style="font-size:12px;font-weight:700;color:#5b21b6;display:block;margin-bottom:6px">🏢 કયા કેન્દ્રને જવાબ / સૂચના મોકલવી છે?</label>
      <div style="max-height:220px;overflow-y:auto;border:1.5px solid #c084fc;border-radius:8px;background:#fff;margin-bottom:4px">
        ${centerChecks}
      </div>
      <div id="msgTargetCount" style="font-size:11px;color:#6b21a8;font-weight:700;margin-bottom:10px">પસંદ કરેલ: ${picked.includes("ALL") ? "બધા કેન્દ્રો" : picked.length}</div>

      <div style="margin-bottom:8px">
        <div style="font-size:11px;color:#6b21a8;font-weight:700;margin-bottom:4px">⚡ ઝડપી મેસેજ પસંદ કરો:</div>
        ${templates.map(t => `<span class="msg-chip" data-msg-tpl="${t}">${t}</span>`).join("")}
      </div>

      <label style="font-size:12px;font-weight:700;color:#5b21b6;display:block;margin-bottom:4px">✍️ મેસેજ લખો:</label>
      <textarea id="msgBodyInput" rows="3" placeholder="અહીં સૂચના લખો..." style="width:100%;padding:10px;border:1.5px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:13px;margin-bottom:10px;resize:vertical"></textarea>

      <div style="display:flex;gap:8px">
        <button id="btnSendAdminMsg" ${state.msgSending ? 'disabled' : ''} style="flex:1;padding:10px;background:linear-gradient(135deg,#6b21a8,#9333ea);color:#fff;border:none;border-radius:8px;font-family:inherit;font-weight:800;font-size:13px;cursor:pointer">
          ${state.msgSending ? '⏳ મોકલાય છે...' : '📤 મેસેજ મોકલો'}
        </button>
      </div>
    </div>

    <h4 style="font-size:13px;color:#3b0764;margin-bottom:8px">📜 Admin તરફથી મોકલેલા મેસેજની હિસ્ટ્રી</h4>
    <div class="log-table-wrap">
      <table class="log-table">
        <thead><tr><th>📅 સમય</th><th>🏢 કેન્દ્ર</th><th>💬 મેસેજ</th><th>📌 સ્થિતિ</th></tr></thead>
        <tbody>${histRows}</tbody>
      </table>
    </div>
  </div>`;
}

function buildConsolidationHTML(){
  const con = state.con;
  const nameMap = getCenterNameMap();

  const filteredCenters = con.selSajo === "all"
    ? con.centers
    : con.centers.filter(c => getCenterSajo(c) === con.selSajo);

  const sajoOpts = "<option value='all'" + (con.selSajo==='all'?" selected":"") + ">🌐 ઓવરઓલ (બધા સેજા)</option>"
    + getSavedSajos().map(s =>
        "<option value='" + s + "'" + (s===con.selSajo?" selected":"") + ">" + s + "</option>"
      ).join("");

  const yOpts = [con.selY-1, con.selY, con.selY+1].map(y =>
    "<option value='" + y + "'" + (y===con.selY?" selected":"") + ">" + y + "</option>"
  ).join("");
  const mOpts = MONTHS_FULL.map((m,i) =>
    "<option value='" + i + "'" + (i===con.selM?" selected":"") + ">" + m + "</option>"
  ).join("");

  const toolbar = "<div class='con-toolbar'>"
    + "<select id='conSelSajo'>" + sajoOpts + "</select>"
    + "<select id='conSelY'>" + yOpts + "</select>"
    + "<select id='conSelM'>" + mOpts + "</select>"
    + "<button id='btnFetchCenters'>🔄 Refresh</button>"
    + "<button class='btn-export-con' id='btnExportCon'>📥 CSV</button>"
    + "<span style='font-size:11px;color:#64748b'>" + filteredCenters.length + " / " + con.centers.length + " centers</span>"
    + "</div>";

  if(con.loading) return toolbar
    + "<div class='con-loading'>⏳ ડેટા લોડ થઈ રહ્યો છે...</div>";

  if(con.error) return toolbar
    + "<div class='con-error'>❌ " + con.error
    + "<br><button onclick='fetchAllCenters()' style='margin-top:10px;padding:6px 14px;background:#5b21b6;color:#fff;border:none;border-radius:6px;font-family:inherit;font-weight:700;cursor:pointer'>ફરી try કરો</button></div>";

  if(!con.centers.length) return toolbar
    + "<div class='con-loading' style='color:#64748b'>📭 કોઈ center data નથી"
    + "<br><button onclick='fetchAllCenters()' style='margin-top:10px;padding:6px 14px;background:#5b21b6;color:#fff;border:none;border-radius:6px;font-family:inherit;font-weight:700;cursor:pointer'>Load Centers</button></div>";

  if(!filteredCenters.length) return toolbar
    + "<div class='con-loading' style='color:#64748b'>📭 આ સેજા (" + con.selSajo + ") માટે કોઈ કેન્દ્ર data નથી</div>";

  const rows = filteredCenters.map(c => {
    const mu  = calcMonthUsage(con.selY, con.selM, c.ben || {});
    const inv = centerInv(c, con.selY, con.selM);
    const closing = {};
    ITEMS.forEach(it => {
      const iv      = inv[it.id] || {o:0, r:0, t:0};
      const opening = (iv.o || 0) + (iv.r || 0) + (iv.t || 0);
      closing[it.id] = opening - (mu[it.id] || 0) / 1000;
    });
    return { code: c.centerCode, sajo: getCenterSajo(c), hasPin: c.hasPin, pin: c.pin, paidMonths: c.paidMonths || {}, mu, closing };
  }).sort((a,b) => b.mu.totalN - a.mu.totalN);

  const grand = { totalN:0, days:0 };
  ITEMS.forEach(it => {
    grand[it.id]          = 0;
    grand[it.id+"M"]      = 0;
    grand[it.id+"A"]      = 0;
    grand[it.id+"closing"]= 0;
  });
  rows.forEach(r => {
    grand.totalN += r.mu.totalN;
    grand.days   += r.mu.days;
    ITEMS.forEach(it => {
      grand[it.id]           += r.mu[it.id]     || 0;
      grand[it.id+"M"]       += r.mu[it.id+"M"] || 0;
      grand[it.id+"A"]       += r.mu[it.id+"A"] || 0;
      grand[it.id+"closing"] += r.closing[it.id]|| 0;
    });
  });

  const invHeads = ITEMS.map(it =>
    "<th colspan='4' style='background:" + it.color + "'>" + it.emoji + " " + it.name + "</th>"
  ).join("");
  const subHeads = ITEMS.map(() =>
    "<th>સ.વ.(g)</th><th>બ.વ.(g)</th><th>કુળ(g)</th>"
    + "<th style='color:#86efac'>બ.સિ.(kg)</th>"
  ).join("");

  const dataRows = rows.map((r,i) => {
    const cols = ITEMS.map(it =>
      "<td>" + (r.mu[it.id+"M"]||0) + "</td>"
      + "<td>" + (r.mu[it.id+"A"]||0) + "</td>"
      + "<td style='font-weight:700;color:" + (r.mu[it.id] ? "#e67e22" : "#cbd5e1") + "'>"
        + (r.mu[it.id]||0) + "</td>"
      + "<td style='font-weight:700;color:#1b8f57'>" + fmt(r.closing[it.id],3) + "</td>"
    ).join("");
    const sajoBadge = con.selSajo === "all"
      ? " <span style='background:#ede9fe;color:#5b21b6;border-radius:8px;padding:1px 5px;font-size:9px;margin-left:4px;font-weight:700'>" + r.sajo + "</span>"
      : "";
    const mkCon = getMonthKeyOnly(con.selY, con.selM);
    const paidNow = !!(r.paidMonths && r.paidMonths[mkCon]) || !!getLocalPaidMap()[getPaidMonthKey(r.code, con.selY, con.selM)];
    const paidBtn = `<button class="btn-paid-toggle ${paidNow ? 'btn-paid-yes' : 'btn-paid-no'}" data-toggle-paid="${r.code}" data-paid-state="${paidNow?'1':'0'}" title="${MONTHS_FULL[con.selM]} ${con.selY} માટે અનલોક/લોક કરો" style="margin-left:4px">${paidNow ? '🔓 Paid' : '🔒 Unpaid'}</button>`;
    const pinCtrl = (r.hasPin
      ? `<span style="font-weight:800;color:#166534;background:#dcfce7;padding:2px 6px;border-radius:4px;margin-right:4px">🔑 ${r.pin || '****'}</span><button class="btn-reset-pin" data-reset-pin="${r.code}" data-reset-name="${nameMap[r.code] || r.code}" title="PIN રીસેટ કરો">🔄</button>`
      : `<span style="font-size:10px;color:#94a3b8">🔓 બાકી</span>`) + paidBtn;

    return "<tr>"
      + "<td class='con-c1'>"
      + "<span style='background:#ede9fe;color:#5b21b6;border-radius:10px;padding:1px 6px;font-size:10px;margin-right:4px'>" + (i+1) + "</span>"
      + formatCenterDisplay(r.code, nameMap) + sajoBadge + "</td>"
      + "<td>" + pinCtrl + "</td>"
      + "<td style='font-weight:700;color:#2563a8'>" + r.mu.days + "</td>"
      + "<td style='font-weight:700;color:#1b8f57'>" + r.mu.totalN + "</td>"
      + "<td style='color:#64748b'>" + (r.mu.days ? fmt(r.mu.totalN/r.mu.days,1) : "—") + "</td>"
      + cols + "</tr>";
  }).join("");

  const n = rows.length || 1;
  const grandCols = ITEMS.map(it =>
    "<td>" + grand[it.id+"M"] + "</td>"
    + "<td>" + grand[it.id+"A"] + "</td>"
    + "<td style='font-weight:800'>" + grand[it.id] + "</td>"
    + "<td style='font-weight:800;color:#1b8f57'>" + fmt(grand[it.id+"closing"],3) + "</td>"
  ).join("");
  const totalLabel = con.selSajo === "all" ? ("Grand Total") : ("Total — " + con.selSajo);
  const totalRow = "<tr class='con-total'>"
    + "<td class='con-c1'>🔢 " + totalLabel + " (" + rows.length + " કેન્દ્ર)</td>"
    + "<td>—</td><td>" + grand.days + "</td><td>" + grand.totalN + "</td><td>—</td>"
    + grandCols + "</tr>";

  const avgCols = ITEMS.map(it =>
    "<td>" + fmt(grand[it.id+"M"]/n,0) + "</td>"
    + "<td>" + fmt(grand[it.id+"A"]/n,0) + "</td>"
    + "<td>" + fmt(grand[it.id]/n,0) + "</td>"
    + "<td style='color:#1b8f57'>" + fmt(grand[it.id+"closing"]/n,3) + "</td>"
  ).join("");
  const avgRow = "<tr class='con-avg'>"
    + "<td class='con-c1'>📊 સરેરાશ / center</td>"
    + "<td>—</td><td>" + fmt(grand.days/n,1) + "</td><td>" + fmt(grand.totalN/n,1) + "</td><td>—</td>"
    + avgCols + "</tr>";

  return toolbar
    + "<div class='con-table-wrap' style='max-height:520px'>"
    + "<table class='con-table'><thead>"
    + "<tr><th class='con-c1' rowspan='2'>🏢 કેન્દ્ર</th>"
    + "<th rowspan='2'>🔑 PIN</th>"
    + "<th rowspan='2'>દિ.</th><th rowspan='2'>કુળ લ.</th>"
    + "<th rowspan='2'>સ./દિ.</th>"
    + invHeads + "</tr>"
    + "<tr>" + subHeads + "</tr>"
    + "</thead>"
    + "<tbody>" + dataRows + totalRow + avgRow + "</tbody>"
    + "</table></div>";
}

function exportConsolidationCSV(){
  const con = state.con;
  const nameMap = getCenterNameMap();
  const filteredCenters = con.selSajo === "all"
    ? con.centers
    : con.centers.filter(c => getCenterSajo(c) === con.selSajo);
  if(!filteredCenters.length){ alert("Data નથી"); return; }
  let csv = "સેજો,કેન્દ્રનું નામ,કેન્દ્ર કોડ,દિ.,કુળ લ.,સ./દિ.";
  ITEMS.forEach(it => {
    csv += "," + it.name + " સ.વ.(g)," + it.name + " બ.વ.(g)," + it.name + " કુળ(g)," + it.name + " બ.સિ.(kg)";
  });
  csv += "\n";
  filteredCenters.forEach(c => {
    const mu  = calcMonthUsage(con.selY, con.selM, c.ben || {});
    const inv = centerInv(c, con.selY, con.selM);
    const cName = nameMap[c.centerCode] || "";
    csv += getCenterSajo(c) + "," + cName + "," + c.centerCode + "," + mu.days + "," + mu.totalN + "," + (mu.days ? fmt(mu.totalN/mu.days,1) : "0");
    ITEMS.forEach(it => {
      const iv      = inv[it.id] || {o:0, r:0, t:0};
      const opening = (iv.o||0) + (iv.r||0) + (iv.t||0);
      const closing = opening - (mu[it.id]||0)/1000;
      csv += "," + (mu[it.id+"M"]||0) + "," + (mu[it.id+"A"]||0) + "," + (mu[it.id]||0) + "," + fmt(closing,3);
    });
    csv += "\n";
  });
  const blob = new Blob(["\uFEFF" + csv], {type:"text/csv;charset=utf-8"});
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = "consolidation-" + (con.selSajo==="all"?"overall":con.selSajo) + "-" + MONTHS_FULL[con.selM] + "-" + con.selY + ".csv";
  a.click();
  URL.revokeObjectURL(url);
}

/* ============================================================
   USAGE RULES & WEEKLY MENU (ગોળ બપોરના 5g સહિત)
============================================================ */
function calcUsage(dow, n){
  n = Number(n) || 0;
  const u = {};
  ITEMS.forEach(it=>{ u[it.id]=0; u[it.id+"M"]=0; u[it.id+"A"]=0; u[it.id+"nM"]=0; u[it.id+"nA"]=0; });
  if(!n || dow === 0) return u;

  if(dow === 1){ // સોમવાર
    u.ghauM   = 30*n; u.ghaunM   = n;
    u.telM    = 5*n;  u.telnM    = n;
    u.shakM   = 10*n; u.shaknM   = n;
    u.talM    = 6*n;  u.talnM    = n;

    u.chokhaA = 50*n; u.chokhanA = n;
    u.mugA    = 10*n; u.mugnA    = n;
    u.dalA    = 15*n; u.dalnA    = n;
    u.shakA   = 20*n; u.shaknA   = n;
    u.telA    = 7*n;  u.telnA    = n;
  }
  if(dow === 2){ // મંગળવાર
    u.chanadalM = 30*n; u.chanadalnM = n;
    u.telM      = 5*n;  u.telnM      = n;
    u.talM      = 7*n;  u.talnM      = n;

    u.ghauA = 50*n; u.ghaunA = n;
    u.dalA  = 20*n; u.dalnA  = n;
    u.shakA = 10*n; u.shaknA = n;
    u.telA  = 5*n;  u.telnA  = n;
    u.golA  = 5*n; u.golnA  = n;
  }
  if(dow === 3){ // બુધવાર
    u.ghauM   = 30*n; u.ghaunM   = n;
    u.mugM    = 10*n; u.mugnM    = n;
    u.telM    = 5*n;  u.telnM    = n;
    u.talM    = 5*n;  u.talnM    = n;
    u.golM    = 10*n; u.golnM    = n;

    u.chokhaA = 50*n; u.chokhanA = n;
    u.chanaA  = 20*n; u.chananA  = n;
    u.shakA   = 10*n; u.shaknA   = n;
    u.telA    = 7*n;  u.telnA    = n;
  }
  if(dow === 4){ // ગુરુવાર
    u.chokhaM   = 30*n; u.chokhanM   = n;
    u.chanadalM = 10*n; u.chanadalnM = n;
    u.telM      = 5*n;  u.telnM      = n;
    u.talM      = 7*n;  u.talnM      = n;

    u.ghauA = 50*n; u.ghaunA = n;
    u.mugA  = 15*n; u.mugnA  = n;
    u.shakA = 20*n; u.shaknA = n;
    u.telA  = 7*n;  u.telnA  = n;
  }
  if(dow === 5){ // શુક્રવાર
    u.ghauM  = 30*n; u.ghaunM  = n;
    u.chanaM = 10*n; u.chananM = n;
    u.telM   = 5*n;  u.telnM   = n;
    u.shakM  = 5*n;  u.shaknM  = n;
    u.talM   = 5*n;  u.talnM   = n;

    u.chokhaA = 50*n; u.chokhanA = n;
    u.dalA    = 20*n; u.dalnA    = n;
    u.shakA   = 10*n; u.shaknA   = n;
    u.telA    = 7*n;  u.telnA    = n;
  }
  if(dow === 6){ // શનિવાર
    u.ghauM  = 30*n; u.ghaunM  = n;
    u.mugM   = 10*n; u.mugnM   = n;
    u.telM   = 5*n;  u.telnM   = n;
    u.talM   = 7*n;  u.talnM   = n;
    u.golM   = 10*n; u.golnM   = n;

    u.ghauA  = 50*n; u.ghaunA  = n;
    u.chanaA = 15*n; u.chananA = n;
    u.shakA  = 15*n; u.shaknA  = n;
    u.telA   = 8*n;  u.telnA   = n;
  }

  ITEMS.forEach(it=>{ u[it.id] = u[it.id+"M"] + u[it.id+"A"]; });
  return u;
}
const morU = (id,u) => u[id+"M"] || 0;
const aftU = (id,u) => u[id+"A"] || 0;

function dayHint(d){
  const h=[
    "🔴 રવિ — રજા (સ+બ બંધ)",
    "સ:ઘઉ30+તે5+શાક10+તલ6 (+ફળ) | બ:ચો50+મગ10+દા15+શાક20+તે7",
    "સ:ચદ30+તે5+તલ7 | બ:ઘઉ50+દા20+શાક10+તે5+ગોળ5",
    "સ:ઘઉ30+મગ10+તે5+તલ5+ગોળ10 | બ:ચો50+ચ20+શાક10+તે7",
    "સ:ચો30+ચદ10+તે5+તલ7 (+ફળ) | બ:ઘઉ50+મગ15+શાક20+તે7",
    "સ:ઘઉ30+ચ10+તે5+શાક5+તલ5 | બ:ચો50+દા20+શાક10+તે7",
    "સ:ઘઉ30+મગ10+તે5+તલ7+ગોળ10 | બ:ઘઉ50+ચ15+શાક15+તે8"
  ];
  return h[d] || "";
}

const WEEKLY_MENU = [
  { d: 1, day: "સોમવાર",  mor: "વેજીટેબલ મુઠીયા અને ફળ",              aft: "મિક્સ દાળ, ભાત, શાક" },
  { d: 2, day: "મંગળવાર", mor: "બેસનના ચિલ્લા",                        aft: "વેજીટેબલ દાળ ઢોકળી" },
  { d: 3, day: "બુધવાર",  mor: "મીઠા પુડલા/ભાખરી/કંસાર અને મગ મસાલા", aft: "વેજીટેબલ ચણા પુલાવ" },
  { d: 4, day: "ગુરુવાર", mor: "વેજીટેબલ ઢોકળા/હાંડવો/ડંગેલા અને ફળ",  aft: "લચકા મગ અને આલુ-પરાઠા" },
  { d: 5, day: "શુક્રવાર", mor: "પરાઠા અને ગ્રેવીવાળા ચણા",             aft: "વેજીટેબલ ખીચડી" },
  { d: 6, day: "શનિવાર",  mor: "મગ મસાલા અને સુખડી",                   aft: "દૂધી-ભાજીના થેપલા અને ગ્રેવીવાળા ચણા" }
];

const dkf = (y,m,d) => `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;

let _muCache = null, _muCacheKey = "";
function calcMonthUsage(y,m,ben){
  const key = `${y}-${m}-${JSON.stringify(ben)}`;
  if(_muCache && _muCacheKey === key) return _muCache;
  const total = {totalN:0,days:0};
  ITEMS.forEach(it=>{ total[it.id]=0;total[it.id+"M"]=0;total[it.id+"A"]=0;total[it.id+"nM"]=0;total[it.id+"nA"]=0; });
  const dim = new Date(y,m+1,0).getDate();
  for(let d=1;d<=dim;d++){
    const n = Number(ben[dkf(y,m,d)] || 0);
    if(!n) continue;
    const u = calcUsage(new Date(y,m,d).getDay(), n);
    ITEMS.forEach(it=>{ total[it.id]+=u[it.id];total[it.id+"M"]+=u[it.id+"M"];total[it.id+"A"]+=u[it.id+"A"];total[it.id+"nM"]+=u[it.id+"nM"];total[it.id+"nA"]+=u[it.id+"nA"]; });
    total.totalN += n; total.days++;
  }
  _muCache = total; _muCacheKey = key;
  return total;
}
function invalidateCache(){ _muCache = null; _muCacheKey = ""; }

const fmt = (n,d=0) => (n==null||isNaN(n)) ? "0" : Number(n).toFixed(d);

const BILL1_PARTS = [
  {n:"🚚 વાહતૂક", r:0.10}, {n:"⚙️ દળામણ", r:0.15}, {n:"🌶️ મસાલા", r:1.50},
  {n:"🟫 ગોળ", r:0.22}, {n:"🥬 શાકભાજી", r:0.22}
];
function billParts(n){
  const total = Math.round(n * 2.19);
  let used = 0;
  return BILL1_PARTS.map((p, i) => {
    const amt = (i === BILL1_PARTS.length - 1) ? total - used : Math.round(n * p.r);
    used += amt;
    return {n: p.n, r: p.r, amt};
  });
}

function billParts2(n, mu){
  const items = [{n:"🫘 તુવેરદાળ", id:"dal"}, {n:"🟤 ચણા", id:"chana"}, {n:"🟡 ચણાદાળનો લોટ / બેસન", id:"chanadal"}, {n:"🫛 મગ", id:"mug"}];
  const total = Math.round(n * 3.40);
  const sum = items.reduce((s, x) => s + (mu[x.id] || 0), 0);
  let used = 0;
  return items.map((x, i) => {
    const g = mu[x.id] || 0;
    const amt = (i === items.length - 1) ? total - used
      : Math.round(total * (sum > 0 ? g / sum : 1 / items.length));
    used += amt;
    return {n: x.n + " (" + fmt(g/1000, 2) + " કિ.)", r: n ? amt / n : 0, amt};
  });
}

function calcMonthBills(y, m, ben, curMU){
  let fruitBenCount = 0;
  const dim = new Date(y, m+1, 0).getDate();
  for(let d=1; d<=dim; d++){
    const k = dkf(y, m, d);
    const n = Number(ben[k] || 0);
    const dow = new Date(y, m, d).getDay();
    if(dow === 1 || dow === 4) fruitBenCount += n;
  }

  return [
    {
      group: "SNA",
      name: "🥬 ૧. દળામણ, વાહતૂક, શાકભાજી, મસાલા અને ગોળ",
      desc: "સ. ₹0.88 + બ. ₹1.31",
      qty: curMU.totalN,
      rate: 2.19,
      parts: billParts(curMU.totalN),
      total: Math.round(curMU.totalN * 2.19),
      note: `${curMU.totalN} લાભાર્થી × ₹2.19 (સવાર: ₹${Math.round(curMU.totalN*0.88)} + બપોર: ₹${Math.round(curMU.totalN*2.19) - Math.round(curMU.totalN*0.88)})`
    },
    {
      group: "SNA",
      name: "🍎 ૨. ફળ બિલ (અઠવાડિયામાં ૨ દિવસ)",
      desc: "ફળના દિવસ (સોમ/ગુરુ) ₹6.25",
      qty: fruitBenCount,
      rate: 6.25,
      total: Math.round(fruitBenCount * 6.25),
      note: `${fruitBenCount} લાભાર્થી (ફળના દિવસે) × ₹6.25 (પરિપત્ર: ₹6.25 × ૮ દિવસ = ₹50 પ્રતિ લાભાર્થી)`
    },
    {
      group: "SNA",
      name: "⚪ ૩. તલ બિલ",
      desc: "સ. ₹0.91 + બ. ₹0.00",
      qty: curMU.totalN,
      rate: 0.91,
      total: Math.round(curMU.totalN * 0.91),
      note: `${curMU.totalN} લાભાર્થી × ₹0.91`
    },
    {
      group: "STATE",
      name: "🫘 ૪. તુવેરદાળ / ચણા / ચણાદાળનો લોટ (બેસન), મગ (સ્ટેટ ટોપઅપ)",
      desc: "સ. ₹1.17 + બ. ₹2.23",
      qty: curMU.totalN,
      rate: 3.40,
      parts: billParts2(curMU.totalN, curMU),
      total: Math.round(curMU.totalN * 3.40),
      note: `${curMU.totalN} લાભાર્થી × ₹3.40 (સવાર: ₹${Math.round(curMU.totalN*1.17)} + બપોર: ₹${Math.round(curMU.totalN*3.40) - Math.round(curMU.totalN*1.17)})`
    }
  ];
}

/* ============================================================
   AWC STOCK 2-PAGE (3-LEVEL + HORIZONTAL SUMMARY BOXES)
============================================================ */
const P1_CONFIG = [
  { id:"ghau", title:"સત્વઆટો / ઘઉં", groups:[
    {lbl:"સવારના ૩૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:u=>u.ghauM?(u.ghauM/30):""},{lbl:"વપરાશ",fn:u=>u.ghauM||""}]},
    {lbl:"બપોર ના ૫૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:u=>u.ghauA?(u.ghauA/50):""},{lbl:"વપરાશ",fn:u=>u.ghauA||""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.ghau||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"chokha", title:"ચોખા", groups:[
    {lbl:"સવારના ૩૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:u=>u.chokhaM?(u.chokhaM/30):""},{lbl:"વપરાશ",fn:u=>u.chokhaM||""}]},
    {lbl:"બપોર ના ૫૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:u=>u.chokhaA?(u.chokhaA/50):""},{lbl:"વપરાશ",fn:u=>u.chokhaA||""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.chokha||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"tel", title:"તેલ", groups:[
    {lbl:"સવારના ૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:u=>u.telM?(u.telM/5):""},{lbl:"વપરાશ",fn:u=>u.telM||""}]},
    {lbl:"બપોર ના ૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===2&&u.telA)?(u.telA/5):""},{lbl:"વપરાશ",fn:(u,d)=>(d===2&&u.telA)?u.telA:""}]},
    {lbl:"બપોર ના ૭ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([1,3,4,5].includes(d)&&u.telA)?(u.telA/7):""},{lbl:"વપરાશ",fn:(u,d)=>([1,3,4,5].includes(d)&&u.telA)?u.telA:""}]},
    {lbl:"બપોર ના ૮ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===6&&u.telA)?(u.telA/8):""},{lbl:"વપરાશ",fn:(u,d)=>(d===6&&u.telA)?u.telA:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.tel||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"mug", title:"મગ", groups:[
    {lbl:"સવારના ૧૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:u=>u.mugM?(u.mugM/10):""},{lbl:"વપરાશ",fn:u=>u.mugM||""}]},
    {lbl:"બપોર ના ૧૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===1&&u.mugA)?(u.mugA/10):""},{lbl:"વપરાશ",fn:(u,d)=>(d===1&&u.mugA)?u.mugA:""}]},
    {lbl:"બપોર ના ૧૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===4&&u.mugA)?(u.mugA/15):""},{lbl:"વપરાશ",fn:(u,d)=>(d===4&&u.mugA)?u.mugA:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.mug||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"dal", title:"તુવેરદાળ", groups:[
    {lbl:"બપોર ના ૧૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===1&&u.dalA)?(u.dalA/15):""},{lbl:"વપરાશ",fn:(u,d)=>(d===1&&u.dalA)?u.dalA:""}]},
    {lbl:"બપોર ના ૨૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([2,5].includes(d)&&u.dalA)?(u.dalA/20):""},{lbl:"વપરાશ",fn:(u,d)=>([2,5].includes(d)&&u.dalA)?u.dalA:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.dal||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]}
];

const P2_CONFIG = [
  { id:"chana", title:"ચણા/બેસન", groups:[
    {lbl:"સવારના ૧૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>d===5&&u.chanaM?u.chanaM/10:(d===4&&u.chanadalM?u.chanadalM/10:"")},{lbl:"વપરાશ",fn:(u,d)=>d===5?(u.chanaM||""):(d===4?(u.chanadalM||""):"")}]},
    {lbl:"સવારના ૩૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===2&&u.chanadalM)?(u.chanadalM/30):""},{lbl:"વપરાશ",fn:(u,d)=>(d===2&&u.chanadalM)?u.chanadalM:""}]},
    {lbl:"બપોર ના ૨૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===3&&u.chanaA)?(u.chanaA/20):""},{lbl:"વપરાશ",fn:(u,d)=>(d===3&&u.chanaA)?u.chanaA:""}]},
    {lbl:"બપોર ના ૧૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===6&&u.chanaA)?(u.chanaA/15):""},{lbl:"વપરાશ",fn:(u,d)=>(d===6&&u.chanaA)?u.chanaA:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>(u.chana||0)+(u.chanadal||0)||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"shak", title:"શાકભાજી", groups:[
    {lbl:"સવારના ૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===5&&u.shakM)?(u.shakM/5):""},{lbl:"વપરાશ",fn:(u,d)=>(d===5&&u.shakM)?u.shakM:""}]},
    {lbl:"સવારના ૧૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===1&&u.shakM)?(u.shakM/10):""},{lbl:"વપરાશ",fn:(u,d)=>(d===1&&u.shakM)?u.shakM:""}]},
    {lbl:"બપોર ના ૧૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([2,3,5].includes(d)&&u.shakA)?(u.shakA/10):""},{lbl:"વપરાશ",fn:(u,d)=>([2,3,5].includes(d)&&u.shakA)?u.shakA:""}]},
    {lbl:"બપોર ના ૧૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===6&&u.shakA)?(u.shakA/15):""},{lbl:"વપરાશ",fn:(u,d)=>(d===6&&u.shakA)?u.shakA:""}]},
    {lbl:"બપોર ના ૨૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([1,4].includes(d)&&u.shakA)?(u.shakA/20):""},{lbl:"વપરાશ",fn:(u,d)=>([1,4].includes(d)&&u.shakA)?u.shakA:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.shak||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"gol", title:"ગોળ", groups:[
    {lbl:"સવારના ૧૦ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([3,6].includes(d)&&u.golM)?(u.golM/10):""},{lbl:"વપરાશ",fn:(u,d)=>([3,6].includes(d)&&u.golM)?u.golM:""}]},
    {lbl:"બપોર ના ૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===2&&u.golA)?(u.golA/5):""},{lbl:"વપરાશ",fn:(u,d)=>(d===2&&u.golA)?u.golA:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.gol||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]},
  { id:"tal", title:"તલ (સવારે જ)", groups:[
    {lbl:"સવારના ૫ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([3,5].includes(d)&&u.talM)?(u.talM/5):""},{lbl:"વપરાશ",fn:(u,d)=>([3,5].includes(d)&&u.talM)?u.talM:""}]},
    {lbl:"સવારના ૬ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>(d===1&&u.talM)?(u.talM/6):""},{lbl:"વપરાશ",fn:(u,d)=>(d===1&&u.talM)?u.talM:""}]},
    {lbl:"સવારના ૭ ગ્રામ",subs:[{lbl:"લાભાર્થી",fn:(u,d)=>([2,4,6].includes(d)&&u.talM)?(u.talM/7):""},{lbl:"વપરાશ",fn:(u,d)=>([2,4,6].includes(d)&&u.talM)?u.talM:""}]},
    {lbl:"કુલ વપરાશ",single:true,fn:u=>u.tal||"",bold:true},{lbl:"બચત",single:true,fn:(u,d,bal)=>fmt(bal,3),bold:true}
  ]}
];

function buildSummaryBoxHTML(title, id, stockRows, slabRows, totG){
  const iv = state.inv[id] || {o:0, r:0, t:0};
  const totalKg = iv.o + iv.r + iv.t;
  const usedKg  = (totG[id] || 0) / 1000;
  const saveKg  = totalKg - usedKg;
  const stockVals = {
    "ઉઘડતો": fmt(iv.o, 3), "આવેલ": fmt(iv.r, 3), "હેર-ફેર": fmt(iv.t, 3),
    "કુલ": fmt(totalKg, 3), "વપરાશ": fmt(usedKg, 3), "બચત": fmt(saveKg, 3)
  };
  const maxRows = Math.max(stockRows.length, slabRows.length);
  let trs = "";
  for(let i=0; i<maxRows; i++){
    const sLbl = stockRows[i] || "", sl = slabRows[i] || null;
    trs += `<tr>
      <td class="s-lbl">${sLbl}</td>
      <td class="s-val">${sLbl ? stockVals[sLbl] : ""}</td>
      <td class="s-lbl" style="text-align:center">${sl ? sl.lbl : ""}</td>
      <td class="s-val">${sl ? sl.val : ""}</td>
    </tr>`;
  }
  return `<table class="sum-box">
    <thead>
      <tr><th colspan="4" class="s-title">${title}</th></tr>
      <tr><th colspan="2" class="s-sub">જથ્થો (kg)</th><th colspan="2" class="s-sub">લાભાર્થી</th></tr>
    </thead>
    <tbody>${trs}</tbody>
  </table>`;
}

function buildConfigTableHTML(cfgList, title, y, m, dim, cLabel, mLabel, pageNum){
  const runBal={}, totG={}, colSpanMap={}, slabTotals={}; let totalCols=0;
  cfgList.forEach(cfg=>{
    const iv = state.inv[cfg.id] || {o:0, r:0, t:0};
    runBal[cfg.id] = iv.o + iv.r + iv.t;
    totG[cfg.id] = 0; slabTotals[cfg.id] = {};
    const span = cfg.groups.reduce((s,g)=>s+(g.single?1:g.subs.length),0);
    colSpanMap[cfg.id] = span; totalCols += span;
  });
  let h1 = `<th rowspan="3">તારીખ</th><th rowspan="3">વાર</th><th rowspan="3">F</th><th rowspan="3">M</th><th rowspan="3">કુલ</th>`, h2 = "", h3 = "";
  cfgList.forEach(cfg=>{
    h1 += `<th colspan="${colSpanMap[cfg.id]}">${cfg.title}</th>`;
    cfg.groups.forEach(g=>{
      if(g.single) h2 += `<th rowspan="2">${g.lbl}</th>`;
      else { h2 += `<th colspan="${g.subs.length}">${g.lbl}</th>`; g.subs.forEach(sub=>{ h3 += `<th>${sub.lbl}</th>`; }); }
    });
  });
  let rows = "", totalBen = 0;
  for(let d=1; d<=31; d++){
    if(d > dim){ rows += `<tr><td><b>${d}</b></td><td>—</td><td></td><td></td><td></td>` + `<td></td>`.repeat(totalCols) + `</tr>`; continue; }
    const dow = new Date(y,m,d).getDay(), n = Number(state.ben[dkf(y,m,d)]||0); totalBen += n;
    const u = calcUsage(dow,n); let colsHtml = "";
    cfgList.forEach(cfg=>{
      const usedG = (cfg.id==="chana" ? ((u.chana||0)+(u.chanadal||0)) : (u[cfg.id]||0));
      totG[cfg.id] += usedG; runBal[cfg.id] -= usedG/1000;
      cfg.groups.forEach(g=>{
        if(g.single) colsHtml += `<td class="${g.bold?'bold-col':''}">${g.fn(u,dow,runBal[cfg.id])}</td>`;
        else g.subs.forEach(sub=>{
          const val = sub.fn(u,dow,runBal[cfg.id]);
          if(sub.lbl==="લાભાર્થી" && val) slabTotals[cfg.id][g.lbl] = (slabTotals[cfg.id][g.lbl]||0) + Number(val);
          colsHtml += `<td>${val}</td>`;
        });
      });
    });
    rows += `<tr class="${dow===0?'sun-row':''}"><td><b>${d}</b></td><td>${DAYS_SHORT[dow]}</td><td></td><td></td><td><b>${n||""}</b></td>${colsHtml}</tr>`;
  }
  let totalRowCols = "";
  cfgList.forEach(cfg=>cfg.groups.forEach(g=>{
    if(g.single) totalRowCols += `<td>${g.lbl==="કુલ વપરાશ"?fmt(totG[cfg.id]):(g.lbl==="બચત"?fmt(runBal[cfg.id],3):"")}</td>`;
    else g.subs.forEach(sub=>{ totalRowCols += `<td>${sub.lbl==="લાભાર્થી"?(slabTotals[cfg.id][g.lbl]||""):""}</td>`; });
  }));
  rows += `<tr class="total-row"><td colspan="4"><b>કુલ</b></td><td><b>${totalBen}</b></td>${totalRowCols}</tr>`;

  const sumHTML = pageNum===1
    ? `<div class="sum-grid-wrap"><div class="sum-grid cols-5">
        ${buildSummaryBoxHTML("સત્વઆટો","ghau",["ઉઘડતો","આવેલ","હેર-ફેર","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૩૦",val:slabTotals.ghau["સવારના ૩૦ ગ્રામ"]||0},{lbl:"બપોર ૫૦",val:slabTotals.ghau["બપોર ના ૫૦ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("ચોખા","chokha",["ઉઘડતો","આવેલ","હેર-ફેર","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૩૦",val:slabTotals.chokha["સવારના ૩૦ ગ્રામ"]||0},{lbl:"બપોર ૫૦",val:slabTotals.chokha["બપોર ના ૫૦ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("તેલ","tel",["ઉઘડતો","આવેલ","હેર-ફેર","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૦૫",val:slabTotals.tel["સવારના ૫ ગ્રામ"]||0},{lbl:"બપોર ૦૫",val:slabTotals.tel["બપોર ના ૫ ગ્રામ"]||0},{lbl:"બપોર ૦૭",val:slabTotals.tel["બપોર ના ૭ ગ્રામ"]||0},{lbl:"બપોર ૦૮",val:slabTotals.tel["બપોર ના ૮ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("મગ","mug",["ઉઘડતો","આવેલ","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૧૦",val:slabTotals.mug["સવારના ૧૦ ગ્રામ"]||0},{lbl:"બપોર ૧૦",val:slabTotals.mug["બપોર ના ૧૦ ગ્રામ"]||0},{lbl:"બપોર ૧૫",val:slabTotals.mug["બપોર ના ૧૫ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("તુવેરદાળ","dal",["ઉઘડતો","આવેલ","કુલ","વપરાશ","બચત"],[{lbl:"બપોર ૧૫",val:slabTotals.dal["બપોર ના ૧૫ ગ્રામ"]||0},{lbl:"બપોર ૨૦",val:slabTotals.dal["બપોર ના ૨૦ ગ્રામ"]||0}],totG)}
      </div></div>`
    : `<div class="sum-grid-wrap"><div class="sum-grid cols-4">
        ${buildSummaryBoxHTML("ચણા / બેસન","chana",["ઉઘડતો","આવેલ","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૧૦",val:slabTotals.chana["સવારના ૧૦ ગ્રામ"]||0},{lbl:"સવાર ૩૦",val:slabTotals.chana["સવારના ૩૦ ગ્રામ"]||0},{lbl:"બપોર ૨૦",val:slabTotals.chana["બપોર ના ૨૦ ગ્રામ"]||0},{lbl:"બપોર ૧૫",val:slabTotals.chana["બપોર ના ૧૫ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("શાકભાજી","shak",["ઉઘડતો","આવેલ","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૧૦",val:slabTotals.shak["સવારના ૧૦ ગ્રામ"]||0},{lbl:"સવાર ૫",val:slabTotals.shak["સવારના ૫ ગ્રામ"]||0},{lbl:"બપોર ૧૦",val:slabTotals.shak["બપોર ના ૧૦ ગ્રામ"]||0},{lbl:"બપોર ૧૫",val:slabTotals.shak["બપોર ના ૧૫ ગ્રામ"]||0},{lbl:"બપોર ૨૦",val:slabTotals.shak["બપોર ના ૨૦ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("ગોળ","gol",["ઉઘડતો","આવેલ","કુલ","વપરાશ","બચત"],[{lbl:"૧૦ ગ્રામ",val:slabTotals.gol["સવારના ૧૦ ગ્રામ"]||0},{lbl:"૫ ગ્રામ",val:slabTotals.gol["બપોર ના ૫ ગ્રામ"]||0}],totG)}
        ${buildSummaryBoxHTML("તલ સવારે જ","tal",["ઉઘડતો","આવેલ","કુલ","વપરાશ","બચત"],[{lbl:"સવાર ૦૫",val:slabTotals.tal["સવારના ૫ ગ્રામ"]||0},{lbl:"સવાર ૦૬",val:slabTotals.tal["સવારના ૬ ગ્રામ"]||0},{lbl:"સવાર ૦૭",val:slabTotals.tal["સવારના ૭ ગ્રામ"]||0}],totG)}
      </div></div>`;

  return `<div class="awc-page">
    <div class="awc-hdr"><div style="font-size:15px;font-weight:900">${title}</div>
      <div class="awc-hdr-row"><span>આં.વા. નામ &amp; કોડ: <u>${cLabel}</u></span><span>સેજો: <u>${currentSajo}</u></span><span>માહે: <u>${mLabel}</u></span></div>
    </div>
    <div class="awc-scroll"><table class="awc-tbl"><thead><tr class="hdr-l1">${h1}</tr><tr class="hdr-l2">${h2}</tr><tr class="hdr-l3">${h3}</tr></thead><tbody>${rows}</tbody></table></div>
    ${sumHTML}
    <div class="awc-sign"><span>આંગણવાડી કાર્યકરની સહી</span><span>મુખ્ય સેવિકાની સહી</span></div>
  </div>`;
}

/* === MPR અને THR (પેઈઝ-૩) === */
function p3Val(key){
  return (state.p3 && state.p3[key] !== undefined) ? String(state.p3[key]).replace(/"/g, '&quot;') : "";
}
function p3Inp(key){
  return `<input type="text" class="p3-inp" data-p3="${key}" value="${p3Val(key)}">`;
}

function buildMprThrPageHTML(){
  const mLabel = `${MONTHS_FULL[state.calM]} ${state.calY}`;
  const cLabel = `${currentCenterName||'—'} (${centerCode||'—'})`;
  const rowInputs = (prefix, cols) => Array.from({length:cols}, (_,i)=>`<td>${p3Inp(prefix+'_'+i)}</td>`).join("");

  return `<div class="awc-page mpr-thr-page">
    <div class="awc-hdr">
      <div style="font-size:15px;font-weight:900">MPR અને THR પત્રક (પેઈઝ-૩: સર્વે, પૂ.પોષણ અને ટેક હોમ રાશન)</div>
      <div class="awc-hdr-row">
        <span>આં.વા. નામ &amp; કોડ: <u>${cLabel}</u></span>
        <span>સેજો: <u>${currentSajo}</u></span>
        <span>માસ: <u>${mLabel}</u></span>
      </div>
    </div>

    <div class="awc-scroll" style="margin-bottom:8px">
      <table class="awc-tbl">
        <thead>
          <tr class="hdr-l1">
            <th rowspan="3" style="width:110px">વિગત</th>
            <th rowspan="3">સગર્ભા</th>
            <th rowspan="3">ધાત્રી</th>
            <th colspan="4">કિશોરી</th>
            <th colspan="2">૭ માસ થી ૧ વર્ષ</th>
            <th colspan="2">૧ થી ૩ વર્ષ</th>
            <th colspan="2">૩ થી ૫ વર્ષ</th>
            <th colspan="2">૫ થી ૬ વર્ષ</th>
          </tr>
          <tr class="hdr-l2">
            <th colspan="2">૧૧ થી ૧૪</th>
            <th colspan="2">૧૫ થી ૧૮</th>
            <th rowspan="2">F</th><th rowspan="2">M</th>
            <th rowspan="2">M</th><th rowspan="2">F</th>
            <th rowspan="2">F</th><th rowspan="2">M</th>
            <th rowspan="2">F</th><th rowspan="2">M</th>
          </tr>
          <tr class="hdr-l3">
            <th>ન જતી</th><th>જતી</th>
            <th>ન જતી</th><th>જતી</th>
          </tr>
        </thead>
        <tbody>
          <tr><td class="bold-col" style="text-align:left">સર્વે રજીસ્ટર</td>${rowInputs('srv', 14)}</tr>
          <tr><td class="bold-col" style="text-align:left">પૂ. પોષણ આપેલ</td>${rowInputs('pup', 14)}</tr>
          <tr><td class="bold-col" style="text-align:left">સરાસરી</td>${rowInputs('avg', 14)}</tr>
        </tbody>
      </table>
    </div>

    <div class="awc-scroll" style="margin-bottom:8px">
      <table class="awc-tbl">
        <thead>
          <tr class="hdr-l1">
            <th rowspan="2" style="width:140px">વિગત</th>
            <th colspan="2">૩ થી ૪ વર્ષ</th>
            <th colspan="2">૪ થી ૫ વર્ષ</th>
            <th colspan="2">૫ થી ૬ વર્ષ</th>
          </tr>
          <tr class="hdr-l2">
            <th>કન્યા</th><th>કુમાર</th>
            <th>કન્યા</th><th>કુમાર</th>
            <th>કન્યા</th><th>કુમાર</th>
          </tr>
        </thead>
        <tbody>
          <tr><td class="bold-col" style="text-align:left">રજીસ્ટર</td>${rowInputs('p36_reg', 6)}</tr>
          <tr><td class="bold-col" style="text-align:left">પૂ. પોષણ</td>${rowInputs('p36_pup', 6)}</tr>
        </tbody>
      </table>
    </div>

    <div class="awc-scroll" style="margin-bottom:8px">
      <table class="awc-tbl">
        <thead>
          <tr class="hdr-l1">
            <th rowspan="2" style="width:100px">વિગત</th>
            <th colspan="3">વિ. કરેલ (સગર્ભા / માતા / કુલ)</th>
            <th colspan="3">તેલ</th>
            <th colspan="3">તુવેર</th>
            <th colspan="3">ચણા</th>
          </tr>
          <tr class="hdr-l2">
            <th>સગર્ભા</th><th>માતા</th><th>કુલ</th>
            <th>સગર્ભા</th><th>માતા</th><th>કુલ</th>
            <th>સગર્ભા</th><th>માતા</th><th>કુલ</th>
            <th>સગર્ભા</th><th>માતા</th><th>કુલ</th>
          </tr>
        </thead>
        <tbody>
          <tr><td class="bold-col" style="text-align:left">ખુલતી</td>${rowInputs('th_open', 12)}</tr>
          <tr><td class="bold-col" style="text-align:left">આવક</td>${rowInputs('th_rec', 12)}</tr>
          <tr><td class="bold-col" style="text-align:left">લેતી-દેતી</td>${rowInputs('th_tr', 12)}</tr>
          <tr><td class="bold-col" style="text-align:left">કુલ</td>${rowInputs('th_tot', 12)}</tr>
          <tr><td class="bold-col" style="text-align:left">વપરાશ</td>${rowInputs('th_use', 12)}</tr>
          <tr><td class="bold-col" style="text-align:left">બચત</td>${rowInputs('th_bal', 12)}</tr>
        </tbody>
      </table>
    </div>

    <div class="sum-grid-wrap">
      <div class="sum-grid" style="grid-template-columns:1.4fr 1fr 1fr;gap:8px;min-width:780px">
        <table class="awc-tbl">
          <thead>
            <tr class="hdr-l1"><th colspan="5">બાલશક્તિ (પેકેટમાં)</th></tr>
            <tr class="hdr-l2"><th style="text-align:left">વયજૂથ</th><th>જાતિ</th><th>લાભાર્થી</th><th>વિગત</th><th>જથ્થો</th></tr>
          </thead>
          <tbody>
            <tr><td rowspan="2" style="text-align:left">૬ માસ થી ૧ (સા. &amp; પીળા)</td><td>કન્યા</td><td>${p3Inp('bs_b1')}</td><td class="bold-col">ખુલતી</td><td>${p3Inp('bs_open')}</td></tr>
            <tr><td>કુમાર</td><td>${p3Inp('bs_b2')}</td><td class="bold-col">આવક</td><td>${p3Inp('bs_rec')}</td></tr>
            <tr><td rowspan="2" style="text-align:left">૬ માસ થી ૧ અતિ &amp; SAM</td><td>કન્યા</td><td>${p3Inp('bs_b3')}</td><td class="bold-col">લેતી-દેતી</td><td>${p3Inp('bs_tr')}</td></tr>
            <tr><td>કુમાર</td><td>${p3Inp('bs_b4')}</td><td class="bold-col">કુલ</td><td>${p3Inp('bs_tot')}</td></tr>
            <tr><td rowspan="2" style="text-align:left">૧ થી ૩ (સા. &amp; પીળા)</td><td>કન્યા</td><td>${p3Inp('bs_b5')}</td><td class="bold-col">વપરાશ</td><td>${p3Inp('bs_use')}</td></tr>
            <tr><td>કુમાર</td><td>${p3Inp('bs_b6')}</td><td class="bold-col">બચત</td><td>${p3Inp('bs_bal')}</td></tr>
            <tr><td rowspan="2" style="text-align:left">૧ થી ૩ અતિ &amp; SAM</td><td>કન્યા</td><td>${p3Inp('bs_b7')}</td><td colspan="2" rowspan="4"></td></tr>
            <tr><td>કુમાર</td><td>${p3Inp('bs_b8')}</td></tr>
            <tr><td rowspan="2" style="text-align:left">૩ થી ૬ અતિ &amp; SAM</td><td>કન્યા</td><td>${p3Inp('bs_b9')}</td></tr>
            <tr><td>કુમાર</td><td>${p3Inp('bs_b10')}</td></tr>
          </tbody>
        </table>

        <table class="awc-tbl">
          <thead>
            <tr class="hdr-l1"><th colspan="4">માતૃશક્તિ (પેકેટમાં)</th></tr>
            <tr class="hdr-l2"><th>કેટેગરી</th><th>લાભાર્થી</th><th>વિગત</th><th>જથ્થો</th></tr>
          </thead>
          <tbody>
            <tr><td class="bold-col">સગર્ભા</td><td>${p3Inp('ms_b1')}</td><td class="bold-col">ખુલતી</td><td>${p3Inp('ms_open')}</td></tr>
            <tr><td class="bold-col">ધાત્રી</td><td>${p3Inp('ms_b2')}</td><td class="bold-col">આવક</td><td>${p3Inp('ms_rec')}</td></tr>
            <tr><td class="bold-col">કુલ</td><td>${p3Inp('ms_tot_b')}</td><td class="bold-col">લેતી-દેતી</td><td>${p3Inp('ms_tr')}</td></tr>
            <tr><td colspan="2" rowspan="3"></td><td class="bold-col">કુલ</td><td>${p3Inp('ms_tot')}</td></tr>
            <tr><td class="bold-col">વપરાશ</td><td>${p3Inp('ms_use')}</td></tr>
            <tr><td class="bold-col">બચત</td><td>${p3Inp('ms_bal')}</td></tr>
          </tbody>
        </table>

        <table class="awc-tbl">
          <thead>
            <tr class="hdr-l1"><th colspan="4">પૂર્ણાશક્તિ (પેકેટમાં)</th></tr>
            <tr class="hdr-l2"><th>૧૫ થી ૧૮</th><th>લાભાર્થી</th><th>વિગત</th><th>જથ્થો</th></tr>
          </thead>
          <tbody>
            <tr><td class="bold-col">જતી</td><td>${p3Inp('ps_b1')}</td><td class="bold-col">ખુલતી</td><td>${p3Inp('ps_open')}</td></tr>
            <tr><td class="bold-col">ન જતી</td><td>${p3Inp('ps_b2')}</td><td class="bold-col">આવક</td><td>${p3Inp('ps_rec')}</td></tr>
            <tr><td class="bold-col">કુલ</td><td>${p3Inp('ps_tot_b')}</td><td class="bold-col">લેતી-દેતી</td><td>${p3Inp('ps_tr')}</td></tr>
            <tr><td colspan="2" rowspan="3"></td><td class="bold-col">કુલ</td><td>${p3Inp('ps_tot')}</td></tr>
            <tr><td class="bold-col">વપરાશ</td><td>${p3Inp('ps_use')}</td></tr>
            <tr><td class="bold-col">બચત</td><td>${p3Inp('ps_bal')}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="awc-sign">
      <span>આંગણવાડી કાર્યકરની સહી</span>
      <span>મુખ્ય સેવિકાની સહી</span>
    </div>
  </div>`;
}

/* === નવું પત્રક-૪ (final પત્રક -૪.pdf મુજબ) === */
function buildNewPatrak4HTML(){
  const y = state.calY, m = state.calM;
  const dim = new Date(y, m + 1, 0).getDate();
  const cName = currentCenterName || (getCenterNameMap()[centerCode] || "");
  const cLabel = cName ? `${cName} (${centerCode})` : (centerCode || '—');
  const mLabel = `${MONTHS_FULL[m]} / ${y}`;

  const getStock = (id) => {
    const iv = state.inv[id] || {o:0, r:0, t:0};
    return { o: Number(iv.o)||0, r: Number(iv.r)||0, t: Number(iv.t)||0, tot: (Number(iv.o)||0)+(Number(iv.r)||0)+(Number(iv.t)||0) };
  };

  const sGhau = getStock('ghau');
  const sChokha = getStock('chokha');
  const sTel = getStock('tel');
  const chanaIv = getStock('chana');
  const chanadalIv = getStock('chanadal');
  const sChanaTot = {
    o: chanaIv.o + chanadalIv.o,
    r: chanaIv.r + chanadalIv.r,
    t: chanaIv.t + chanadalIv.t,
    tot: chanaIv.tot + chanadalIv.tot
  };
  const sMug = getStock('mug');
  const sDal = getStock('dal');

  let bGhau = sGhau.tot, bChokha = sChokha.tot, bTel = sTel.tot;
  let bChana = sChanaTot.tot, bMug = sMug.tot, bDal = sDal.tot;

  const tot = {
    n: 0,
    ghauM:0, ghauA:0, ghau:0,
    chokhaM:0, chokhaA:0, chokha:0,
    telM:0, telA5:0, telA7:0, telA8:0, tel:0,
    chanaM10:0, chanaM30:0, chanaA15:0, chanaA20:0, chana:0,
    mugM:0, mugA10:0, mugA15:0, mug:0,
    dalA15:0, dalA20:0
  };

  let rows = "";
  for(let d = 1; d <= 31; d++){
    if(d > dim){
      rows += `<tr><td><b>${d}</b></td><td></td><td>—</td>` + `<td></td>`.repeat(28) + `</tr>`;
      continue;
    }
    const dow = new Date(y, m, d).getDay();
    const n = Number(state.ben[dkf(y, m, d)] || 0);
    const u = calcUsage(dow, n);

    const gM = u.ghauM||0, gA = u.ghauA||0, gT = u.ghau||0;
    const cM = u.chokhaM||0, cA = u.chokhaA||0, cT = u.chokha||0;

    // તેલ: સવાર ૫g | બપોર 5g (મંગળ), 7g (સોમ,બુધ,ગુરુ,શુક્ર), 8g (શનિ)
    const tM = u.telM||0;
    const tA5 = (dow === 2 && u.telA) ? u.telA : 0;
    const tA7 = ([1,3,4,5].includes(dow) && u.telA) ? u.telA : 0;
    const tA8 = (dow === 6 && u.telA) ? u.telA : 0;
    const tT = u.tel||0;

    // ચણા + ચણાદાળનો લોટ: સવાર ૧૦ ગ્રામ (શુક્ર/ગુરુ) | સવાર ૩૦ ગ્રામ (મંગળ) | બપોર ૧૫ ગ્રામ (શનિ) | બપોર ૨૦ ગ્રામ (બુધ)
    const chM10 = ((dow === 5 && u.chanaM) ? u.chanaM : 0) + ((dow === 4 && u.chanadalM) ? u.chanadalM : 0);
    const chM30 = (dow === 2 && u.chanadalM) ? u.chanadalM : 0;
    const chA15 = (dow === 6 && u.chanaA) ? u.chanaA : 0;
    const chA20 = (dow === 3 && u.chanaA) ? u.chanaA : 0;
    const chT = chM10 + chM30 + chA15 + chA20;

    // મગ: સવાર ૧૦ ગ્રામ | બપોર ૧૦ ગ્રામ (સોમ) | બપોર ૧૫ ગ્રામ (ગુરુ)
    const mM = u.mugM||0;
    const mA10 = (dow === 1 && u.mugA) ? u.mugA : 0;
    const mA15 = (dow === 4 && u.mugA) ? u.mugA : 0;
    const mT = u.mug||0;

    // તુવેર દાળ: બપોર ૧૫ ગ્રામ (સોમ) | બપોર ૨૦ ગ્રામ (મંગળ, શુક્ર)
    const dA15 = (dow === 1 && u.dalA) ? u.dalA : 0;
    const dA20 = ([2,5].includes(dow) && u.dalA) ? u.dalA : 0;
    const dT = u.dalA||0;

    bGhau -= gT/1000;
    bChokha -= cT/1000;
    bTel -= tT/1000;
    bChana -= chT/1000;
    bMug -= mT/1000;
    bDal -= dT/1000;

    tot.n += n;
    tot.ghauM += gM; tot.ghauA += gA; tot.ghau += gT;
    tot.chokhaM += cM; tot.chokhaA += cA; tot.chokha += cT;
    tot.telM += tM; tot.telA5 += tA5; tot.telA7 += tA7; tot.telA8 += tA8; tot.tel += tT;
    tot.chanaM10 += chM10; tot.chanaM30 += chM30; tot.chanaA15 += chA15; tot.chanaA20 += chA20; tot.chana += chT;
    tot.mugM += mM; tot.mugA10 += mA10; tot.mugA15 += mA15; tot.mug += mT;
    tot.dalA15 += dA15; tot.dalA20 += dA20;

    rows += `<tr class="${dow===0?'sun-row':''}">
      <td></td>
      <td><b>${d}</b></td>
      <td>${DAYS_SHORT[dow]}</td>
      <td><b>${n||""}</b></td>
      <td><b>${n||""}</b></td>
      <td>${gM||""}</td><td>${gA||""}</td><td class="bold-col">${gT||""}</td><td class="bold-col">${fmt(bGhau,3)}</td>
      <td>${cM||""}</td><td>${cA||""}</td><td class="bold-col">${cT||""}</td><td class="bold-col">${fmt(bChokha,3)}</td>
      <td>${tM||""}</td><td>${tA5||""}</td><td>${tA7||""}</td><td>${tA8||""}</td><td class="bold-col">${tT||""}</td><td class="bold-col">${fmt(bTel,3)}</td>
      <td>${chM10||""}</td><td>${chM30||""}</td><td>${chA15||""}</td><td>${chA20||""}</td><td class="bold-col">${chT||""}</td><td class="bold-col">${fmt(bChana,3)}</td>
      <td>${mM||""}</td><td>${mA10||""}</td><td>${mA15||""}</td><td class="bold-col">${mT||""}</td><td class="bold-col">${fmt(bMug,3)}</td>
      <td>${dA15||""}</td><td>${dA20||""}</td><td class="bold-col">${fmt(bDal,3)}</td>
    </tr>`;
  }

  // કુલ Row
  rows += `<tr class="total-row">
    <td colspan="3"><b>કુલ</b></td>
    <td><b>${tot.n}</b></td>
    <td><b>${tot.n}</b></td>
    <td><b>${tot.ghauM}</b></td><td><b>${tot.ghauA}</b></td><td><b>${tot.ghau}</b></td><td><b>${fmt(bGhau,3)}</b></td>
    <td><b>${tot.chokhaM}</b></td><td><b>${tot.chokhaA}</b></td><td><b>${tot.chokha}</b></td><td><b>${fmt(bChokha,3)}</b></td>
    <td><b>${tot.telM}</b></td><td><b>${tot.telA5}</b></td><td><b>${tot.telA7}</b></td><td><b>${tot.telA8}</b></td><td><b>${tot.tel}</b></td><td><b>${fmt(bTel,3)}</b></td>
    <td><b>${tot.chanaM10}</b></td><td><b>${tot.chanaM30}</b></td><td><b>${tot.chanaA15}</b></td><td><b>${tot.chanaA20}</b></td><td><b>${tot.chana}</b></td><td><b>${fmt(bChana,3)}</b></td>
    <td><b>${tot.mugM}</b></td><td><b>${tot.mugA10}</b></td><td><b>${tot.mugA15}</b></td><td><b>${tot.mug}</b></td><td><b>${fmt(bMug,3)}</b></td>
    <td><b>${tot.dalA15}</b></td><td><b>${tot.dalA20}</b></td><td><b>${fmt(bDal,3)}</b></td>
  </tr>`;

  // PDF મુજબ નીચેની 3 વધારાની લાઈનો: આપ/આપ્યા તા., લે/લીધા તા., બંધ સિલક
  const extraRows = `
    <tr>
      <td colspan="5" class="bold-col" style="text-align:left">આપ/આપ્યા તા.</td>
      <td colspan="4"></td><td colspan="4"></td><td colspan="6"></td><td colspan="6"></td><td colspan="5"></td><td colspan="3"></td>
    </tr>
    <tr>
      <td colspan="5" class="bold-col" style="text-align:left">લે/લીધા તા.</td>
      <td colspan="4"></td><td colspan="4"></td><td colspan="6"></td><td colspan="6"></td><td colspan="5"></td><td colspan="3"></td>
    </tr>
    <tr class="total-row">
      <td colspan="5" style="text-align:left"><b>બંધ સિલક (kg)</b></td>
      <td colspan="4"><b>${fmt(bGhau,3)}</b></td>
      <td colspan="4"><b>${fmt(bChokha,3)}</b></td>
      <td colspan="6"><b>${fmt(bTel,3)}</b></td>
      <td colspan="6"><b>${fmt(bChana,3)}</b></td>
      <td colspan="5"><b>${fmt(bMug,3)}</b></td>
      <td colspan="3"><b>${fmt(bDal,3)}</b></td>
    </tr>
  `;

  return `<div class="awc-page new-p4-page">
    <div class="awc-hdr">
      <div style="font-size:14px;font-weight:900">પૂરક આહારનો વપરાશ અને સ્ટોકની વિગતો &nbsp;|&nbsp; સેજો: <u>${currentSajo||'—'}</u> &nbsp;|&nbsp; આંગણવાડી કેન્દ્રનું નામ: <u>${cLabel}</u></div>
      <div style="font-size:12px;font-weight:700;margin-top:3px">રિપોર્ટનો મહિનો/વર્ષ: <u>${mLabel}</u> &nbsp;|&nbsp; દિવસમાં ખોરાક આપવાનું આયોજન</div>
    </div>
    <div class="awc-scroll">
      <table class="awc-tbl">
        <thead>
          <tr class="hdr-l1">
            <th rowspan="3">અ<br>નુ</th>
            <th rowspan="3">તારીખ</th>
            <th rowspan="3">વાર</th>
            <th colspan="2" rowspan="2">લાભાર્થી</th>
            <th colspan="4">આટો ઉઘડતી: ${fmt(sGhau.o,3)}<br>આવક: ${fmt(sGhau.r,3)}</th>
            <th colspan="4">ચોખા ઉઘડતી: ${fmt(sChokha.o,3)}<br>આવક: ${fmt(sChokha.r,3)}</th>
            <th colspan="6">તેલ ઉઘડતી: ${fmt(sTel.o,3)} &nbsp;|&nbsp; આવક: ${fmt(sTel.r,3)}</th>
            <th colspan="6">ચણા+ચણાદાળનો લોટ ઉઘડતી: ${fmt(sChanaTot.o,3)} &nbsp;|&nbsp; આવક: ${fmt(sChanaTot.r,3)}</th>
            <th colspan="5">મગ ઉઘડતી: ${fmt(sMug.o,3)} &nbsp;|&nbsp; આવક: ${fmt(sMug.r,3)}</th>
            <th colspan="3">તુવેર દાળ ઉઘડતી: ${fmt(sDal.o,3)}<br>આવક: ${fmt(sDal.r,3)}</th>
          </tr>
          <tr class="hdr-l2">
            <th>સવારનો<br>વપરાશ</th><th>બપોરનો<br>વપરાશ</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવારનો<br>વપરાશ</th><th>બપોરનો<br>વપરાશ</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવારનો<br>વપરાશ</th><th colspan="3">બપોરનો વપરાશ(૫/૭/૮ ગ્રામ)</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th colspan="2">સવારનો વપરાશ</th><th colspan="2">બપોરનો વપરાશ</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવારનો<br>વપરાશ</th><th colspan="2">બપોરનો વપરાશ</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th colspan="2">બપોરનો વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
          </tr>
          <tr class="hdr-l3">
            <th>સવાર</th><th>બપોર</th>
            <th>૩૦ ગ્રામ</th><th>૫૦ ગ્રામ</th>
            <th>૩૦ ગ્રામ</th><th>૫૦ ગ્રામ</th>
            <th>૫ ગ્રામ</th><th>5 ગ્રામ</th><th>7 ગ્રામ</th><th>8 ગ્રામ</th>
            <th>૧૦ ગ્રામ</th><th>૩૦ ગ્રામ</th><th>૧૫ ગ્રામ</th><th>૨૦ ગ્રામ</th>
            <th>૧૦ ગ્રામ</th><th>૧૦ ગ્રામ</th><th>૧૫ ગ્રામ</th>
            <th>૧૫ ગ્રામ</th><th>૨૦ ગ્રામ</th>
          </tr>
        </thead>
        <tbody>${rows}${extraRows}</tbody>
      </table>
    </div>
    <div class="awc-sign">
      <span>આંગણવાડી કાર્યકરની સહી</span>
      <span>મુખ્ય સેવિકાની સહી</span>
    </div>
  </div>`;
}

function buildAwcSummaryPagesHTML(){
  const y=state.calY, m=state.calM, dim=new Date(y,m+1,0).getDate();
  const cLabel=`${currentCenterName||'ભલગામડા'} (${centerCode||'૦૫'})`, mLabel=`${MONTHS_FULL[m]} ${y}`;
  return buildConfigTableHTML(P1_CONFIG,"પેઈઝ-૧: માસિક જથ્થા વપરાશ પત્રક (સત્વઆટો/ઘઉં, ચોખા, તેલ, મગ, તુવેરદાળ)",y,m,dim,cLabel,mLabel,1)
       + buildConfigTableHTML(P2_CONFIG,"પેઈઝ-૨: માસિક જથ્થા વપરાશ પત્રક (ચણા/બેસન, શાકભાજી, ગોળ, તલ)",y,m,dim,cLabel,mLabel,2);
}


function buildAwcCdpoPagesHTML(){
  const y = state.calY, m = state.calM;
  const dim = new Date(y, m + 1, 0).getDate();
  const cName = currentCenterName || (getCenterNameMap()[centerCode] || "");
  const cLabel = cName ? `${cName} (${centerCode})` : (centerCode || '—');
  const mLabel = `${MONTHS_FULL[m]} / ${y}`;

  const getStock = (id) => {
    const iv = state.inv[id] || {o:0, r:0, t:0};
    return { o: Number(iv.o)||0, r: Number(iv.r)||0, t: Number(iv.t)||0, tot: (Number(iv.o)||0)+(Number(iv.r)||0)+(Number(iv.t)||0) };
  };

  // Page 1 (Patrak-4 K): ઘઉં, ચોખા, તેલ, મગ, તુવેરદાળ
  const sGhau = getStock('ghau'), sChokha = getStock('chokha'), sTel = getStock('tel'), sMug = getStock('mug'), sDal = getStock('dal');
  let bGhau = sGhau.tot, bChokha = sChokha.tot, bTel = sTel.tot, bMug = sMug.tot, bDal = sDal.tot;
  const t1 = { n:0, gM:0, gA:0, gT:0, cM:0, cA:0, cT:0, tM:0, tA5:0, tA7:0, tA8:0, tT:0, mM:0, mA10:0, mA15:0, mT:0, dA15:0, dA20:0, dT:0 };
  let rows1 = "";

  // Page 2 (Patrak-4 S): ચણા+ચણાદાળનો લોટ, ગોળ (મંગળ બપોર 5g), તલ, બાલશક્તિ/માતૃશક્તિ/પૂર્ણાશક્તિ પેકેટ
  const chIv = getStock('chana'), chdIv = getStock('chanadal');
  const sChTot = { o: chIv.o + chdIv.o, r: chIv.r + chdIv.r, tot: chIv.tot + chdIv.tot };
  const sGol = getStock('gol'), sTal = getStock('tal');
  let bCh = sChTot.tot, bGol = sGol.tot, bTal = sTal.tot;
  const t2 = { n:0, chM10:0, chM30:0, chA15:0, chA20:0, chT:0, goM:0, goA:0, goT:0, ta5:0, ta6:0, ta7:0, taT:0 };
  let rows2 = "";

  for(let d = 1; d <= 31; d++){
    if(d > dim){
      rows1 += `<tr><td><b>${d}</b></td><td>—</td>` + `<td></td>`.repeat(22) + `</tr>`;
      rows2 += `<tr><td><b>${d}</b></td><td>—</td>` + `<td></td>`.repeat(28) + `</tr>`;
      continue;
    }
    const dow = new Date(y, m, d).getDay();
    const n = Number(state.ben[dkf(y, m, d)] || 0);
    const u = calcUsage(dow, n);
    const cls = dow === 0 ? 'sun-row' : '';

    // Page 1 math
    const gM=u.ghauM||0, gA=u.ghauA||0, gT=u.ghau||0;
    const cM=u.chokhaM||0, cA=u.chokhaA||0, cT=u.chokha||0;
    const teM=u.telM||0, teA5=(dow===2&&u.telA)?u.telA:0, teA7=([1,3,4,5].includes(dow)&&u.telA)?u.telA:0, teA8=(dow===6&&u.telA)?u.telA:0, teT=u.tel||0;
    const mM=u.mugM||0, mA10=(dow===1&&u.mugA)?u.mugA:0, mA15=(dow===4&&u.mugA)?u.mugA:0, mT=u.mug||0;
    const dA15=(dow===1&&u.dalA)?u.dalA:0, dA20=([2,5].includes(dow)&&u.dalA)?u.dalA:0, dT=u.dalA||0;
    bGhau -= gT/1000; bChokha -= cT/1000; bTel -= teT/1000; bMug -= mT/1000; bDal -= dT/1000;
    t1.n+=n; t1.gM+=gM; t1.gA+=gA; t1.gT+=gT; t1.cM+=cM; t1.cA+=cA; t1.cT+=cT;
    t1.tM+=teM; t1.tA5+=teA5; t1.tA7+=teA7; t1.tA8+=teA8; t1.tT+=teT;
    t1.mM+=mM; t1.mA10+=mA10; t1.mA15+=mA15; t1.mT+=mT; t1.dA15+=dA15; t1.dA20+=dA20; t1.dT+=dT;

    rows1 += `<tr class="${cls}">
      <td><b>${d}</b></td><td>${DAYS_SHORT[dow]}</td>
      <td><b>${n||""}</b></td><td><b>${n||""}</b></td>
      <td>${gM||""}</td><td>${gA||""}</td><td class="bold-col">${gT||""}</td><td class="bold-col">${fmt(bGhau,3)}</td>
      <td>${cM||""}</td><td>${cA||""}</td><td class="bold-col">${cT||""}</td><td class="bold-col">${fmt(bChokha,3)}</td>
      <td>${teM||""}</td><td>${teA5||""}</td><td>${teA7||""}</td><td>${teA8||""}</td><td class="bold-col">${teT||""}</td><td class="bold-col">${fmt(bTel,3)}</td>
      <td>${mM||""}</td><td>${mA10||""}</td><td>${mA15||""}</td><td class="bold-col">${mT||""}</td><td class="bold-col">${fmt(bMug,3)}</td>
      <td>${dA15||""}</td><td>${dA20||""}</td><td class="bold-col">${dT||""}</td><td class="bold-col">${fmt(bDal,3)}</td>
    </tr>`;

    // Page 2 math
    const chM10=((dow===5&&u.chanaM)?u.chanaM:0)+((dow===4&&u.chanadalM)?u.chanadalM:0);
    const chM30=(dow===2&&u.chanadalM)?u.chanadalM:0;
    const chA15=(dow===6&&u.chanaA)?u.chanaA:0;
    const chA20=(dow===3&&u.chanaA)?u.chanaA:0;
    const chT=chM10+chM30+chA15+chA20;
    const goM=u.golM||0, goA=u.golA||0, goT=u.gol||0; // મંગળ બપોર 5g રાખેલ છે
    const ta5=([3,5].includes(dow)&&u.talM)?u.talM:0, ta6=(dow===1&&u.talM)?u.talM:0, ta7=([2,4,6].includes(dow)&&u.talM)?u.talM:0, taT=u.tal||0;
    bCh -= chT/1000; bGol -= goT/1000; bTal -= taT/1000;
    t2.n+=n; t2.chM10+=chM10; t2.chM30+=chM30; t2.chA15+=chA15; t2.chA20+=chA20; t2.chT+=chT;
    t2.goM+=goM; t2.goA+=goA; t2.goT+=goT; t2.ta5+=ta5; t2.ta6+=ta6; t2.ta7+=ta7; t2.taT+=taT;

    rows2 += `<tr class="${cls}">
      <td><b>${d}</b></td><td>${DAYS_SHORT[dow]}</td>
      <td><b>${n||""}</b></td><td><b>${n||""}</b></td>
      <td>${chM10||""}</td><td>${chM30||""}</td><td>${chA15||""}</td><td>${chA20||""}</td><td class="bold-col">${chT||""}</td><td class="bold-col">${fmt(bCh,3)}</td>
      <td>${goM||""}</td><td>${goA||""}</td><td class="bold-col">${goT||""}</td><td class="bold-col">${fmt(bGol,3)}</td>
      <td>${ta5||""}</td><td>${ta6||""}</td><td>${ta7||""}</td><td class="bold-col">${taT||""}</td><td class="bold-col">${fmt(bTal,3)}</td>
      <td></td><td></td><td></td><td></td><td></td>
      <td></td><td></td><td></td><td></td>
      <td></td><td></td><td></td><td></td>
    </tr>`;
  }

  rows1 += `<tr class="total-row">
    <td colspan="2"><b>કુલ</b></td><td><b>${t1.n}</b></td><td><b>${t1.n}</b></td>
    <td><b>${t1.gM}</b></td><td><b>${t1.gA}</b></td><td><b>${t1.gT}</b></td><td><b>${fmt(bGhau,3)}</b></td>
    <td><b>${t1.cM}</b></td><td><b>${t1.cA}</b></td><td><b>${t1.cT}</b></td><td><b>${fmt(bChokha,3)}</b></td>
    <td><b>${t1.tM}</b></td><td><b>${t1.tA5}</b></td><td><b>${t1.tA7}</b></td><td><b>${t1.tA8}</b></td><td><b>${t1.tT}</b></td><td><b>${fmt(bTel,3)}</b></td>
    <td><b>${t1.mM}</b></td><td><b>${t1.mA10}</b></td><td><b>${t1.mA15}</b></td><td><b>${t1.mT}</b></td><td><b>${fmt(bMug,3)}</b></td>
    <td><b>${t1.dA15}</b></td><td><b>${t1.dA20}</b></td><td><b>${t1.dT}</b></td><td><b>${fmt(bDal,3)}</b></td>
  </tr>`;

  rows2 += `<tr class="total-row">
    <td colspan="2"><b>કુલ</b></td><td><b>${t2.n}</b></td><td><b>${t2.n}</b></td>
    <td><b>${t2.chM10}</b></td><td><b>${t2.chM30}</b></td><td><b>${t2.chA15}</b></td><td><b>${t2.chA20}</b></td><td><b>${t2.chT}</b></td><td><b>${fmt(bCh,3)}</b></td>
    <td><b>${t2.goM}</b></td><td><b>${t2.goA}</b></td><td><b>${t2.goT}</b></td><td><b>${fmt(bGol,3)}</b></td>
    <td><b>${t2.ta5}</b></td><td><b>${t2.ta6}</b></td><td><b>${t2.ta7}</b></td><td><b>${t2.taT}</b></td><td><b>${fmt(bTal,3)}</b></td>
    <td colspan="5"></td><td colspan="4"></td><td colspan="4"></td>
  </tr>`;

  const hdrTop = (sub) => `<div class="awc-hdr">
    <div style="font-size:13px;font-weight:800">ગુજરાત સરકારના મહિલા અને બાળ વિકાસ વિભાગ સંચાલિત સંકલિત બાળ વિકાસ સેવા યોજના</div>
    <div style="font-size:14.5px;font-weight:900;margin-top:2px">આંગણવાડી કક્ષાએ ખાદ્યસામગ્રીની આવક અને માસિક વપરાશના હિસાબો દર્શાવતું પત્રક નંબર-૪ (${sub})</div>
    <div class="awc-hdr-row">
      <span>જિલ્લો: <u>અમદાવાદ</u></span>
      <span>ઘટક/સેજો: <u>${currentSajo||'—'}</u></span>
      <span>આંગણવાડી કેન્દ્ર: <u>${cLabel}</u></span>
      <span>માસ/વર્ષ: <u>${mLabel}</u></span>
    </div>
  </div>`;

  const signFooter = `<div class="awc-sign" style="margin-top:10px">
    <span>આંગણવાડી કાર્યકરનું નામ &amp; સહી: _____________________</span>
    <span>મુખ્ય સેવિકાનું નામ &amp; સહી: _____________________</span>
    <span>તારીખ: _____________</span>
  </div>`;

  const page1 = `<div class="awc-page">
    ${hdrTop("પેજ-૧ / Patrak-4 K")}
    <div class="awc-scroll">
      <table class="awc-tbl">
        <thead>
          <tr class="hdr-l1">
            <th rowspan="3">તારીખ</th><th rowspan="3">વાર</th>
            <th colspan="2" rowspan="2">૩ થી ૬ ના લાભાર્થીની સંખ્યા</th>
            <th colspan="4">ઘઉં (આટો) ઉઘડતી: ${fmt(sGhau.o,3)} | આવક: ${fmt(sGhau.r,3)}</th>
            <th colspan="4">ચોખા ઉઘડતી: ${fmt(sChokha.o,3)} | આવક: ${fmt(sChokha.r,3)}</th>
            <th colspan="6">તેલ ઉઘડતી: ${fmt(sTel.o,3)} | આવક: ${fmt(sTel.r,3)}</th>
            <th colspan="5">મગ ઉઘડતી: ${fmt(sMug.o,3)} | આવક: ${fmt(sMug.r,3)}</th>
            <th colspan="4">તુવેર દાળ ઉઘડતી: ${fmt(sDal.o,3)} | આવક: ${fmt(sDal.r,3)}</th>
          </tr>
          <tr class="hdr-l2">
            <th>સવાર<br>30g</th><th>બપોર<br>50g</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવાર<br>30g</th><th>બપોર<br>50g</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવાર<br>5g</th><th colspan="3">બપોર (મંગળ 5 / 7 / શનિ 8g)</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવાર<br>10g</th><th colspan="2">બપોર</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th colspan="2">બપોર</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
          </tr>
          <tr class="hdr-l3">
            <th>સવાર</th><th>બપોર</th>
            <th>(ગ્રા)</th><th>(ગ્રા)</th>
            <th>(ગ્રા)</th><th>(ગ્રા)</th>
            <th>(ગ્રા)</th><th>5g</th><th>7g</th><th>8g</th>
            <th>(ગ્રા)</th><th>10g</th><th>15g</th>
            <th>15g</th><th>20g</th>
          </tr>
        </thead>
        <tbody>${rows1}</tbody>
      </table>
    </div>
    ${signFooter}
  </div>`;

  const page2 = `<div class="awc-page">
    ${hdrTop("પેજ-૨ / Patrak-4 S")}
    <div class="awc-scroll">
      <table class="awc-tbl">
        <thead>
          <tr class="hdr-l1">
            <th rowspan="3">તારીખ</th><th rowspan="3">વાર</th>
            <th colspan="2" rowspan="2">૩ થી ૬ ના લાભાર્થીની સંખ્યા</th>
            <th colspan="6">ચણા + ચણાદાળનો લોટ ઉઘડતી: ${fmt(sChTot.o,3)} | આવક: ${fmt(sChTot.r,3)}</th>
            <th colspan="4">ગોળ ઉઘડતી: ${fmt(sGol.o,3)} | આવક: ${fmt(sGol.r,3)}</th>
            <th colspan="5">તલ ઉઘડતી: ${fmt(sTal.o,3)} | આવક: ${fmt(sTal.r,3)}</th>
            <th colspan="5">બાલ શક્તિ પેકેટ વિતરણ<br>ઉઘડતી: _____ | આવક: _____</th>
            <th colspan="4">માતૃ શક્તિ પેકેટ<br>ઉઘડતી: _____ | આવક: _____</th>
            <th colspan="4">પૂર્ણ શક્તિ પેકેટ<br>ઉઘડતી: _____ | આવક: _____</th>
          </tr>
          <tr class="hdr-l2">
            <th colspan="2">સવાર</th><th colspan="2">બપોર</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th>સવાર<br>10g</th><th>બપોર<br>15g</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th colspan="3">સવાર (ગ્રા.)</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th rowspan="2">૭ માસ-૩<br>બાળકો</th><th rowspan="2">૭ માસ-૩<br>અતિકુ.</th><th rowspan="2">૩-૬ વર્ષ<br>અતિકુ.</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th rowspan="2">સગર્ભા</th><th rowspan="2">ધાત્રી</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
            <th rowspan="2">૧૫-૧૮<br>ન જતી</th><th rowspan="2">૧૫-૧૮<br>જતી</th><th rowspan="2">કુલ<br>વપરાશ</th><th rowspan="2">બંધ<br>સિલક</th>
          </tr>
          <tr class="hdr-l3">
            <th>સવાર</th><th>બપોર</th>
            <th>10g</th><th>30g</th><th>15g</th><th>20g</th>
            <th>બુ/શ</th><th>મંગળ</th>
            <th>5g</th><th>6g</th><th>7g</th>
          </tr>
        </thead>
        <tbody>${rows2}</tbody>
      </table>
    </div>
    ${signFooter}
  </div>`;

  return page1 + page2;
}

/* ============================================================
   RENDER — PAGES & PIN MODAL
============================================================ */
function renderPinModal(){
  const pm = state.pinModal;
  if(!pm) return "";

  if(pm.mode === 'checking'){
    return `<div class="modal-bg">
      <div class="modal" style="text-align:center">
        <div style="font-size:36px;margin-bottom:8px">🔒</div>
        <h3>કેન્દ્રની સુરક્ષા તપાસ...</h3>
        <p>${pm.name} (${pm.code})</p>
        <div style="color:#2563a8;font-weight:700;font-size:13px">⏳ કૃપા કરીને રાહ જુઓ...</div>
      </div>
    </div>`;
  }

  const isCreate = (pm.mode === 'create');
  return `<div class="modal-bg">
    <div class="modal" style="text-align:center">
      <div style="font-size:36px;margin-bottom:6px">${isCreate ? '🆕🔑' : '🔒'}</div>
      <h3>${isCreate ? 'નવો 4-અંકનો PIN બનાવો' : 'કેન્દ્રનો PIN દાખલ કરો'}</h3>
      <p>
        <b>${pm.name}</b> (${pm.code})<br>
        <span style="font-size:11px;color:#0369a1">
          ${isCreate
            ? 'તમારા કેન્દ્રનો ડેટા સુરક્ષિત રાખવા માટે કોઈપણ 4 અંકનો PIN બનાવો (અને યાદ રાખો).'
            : 'આ કેન્દ્ર સુરક્ષિત છે. આગળ વધવા 4-અંકનો PIN લખો.'}
        </span>
      </p>
      <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" id="pinInput1" placeholder="• • • •" style="letter-spacing:8px;font-size:22px">
      ${isCreate ? `<input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" id="pinInput2" placeholder="ફરીથી 4 અંક લખો" style="letter-spacing:4px;font-size:16px">` : ''}
      ${pm.err ? `<div style="color:#cc3d3d;font-size:12px;font-weight:700;margin-bottom:10px">${pm.err}</div>` : ''}
      <div class="modal-btns">
        <button class="btn-cancel" id="btnCancelPin" ${pm.loading ? 'disabled' : ''}>રદ</button>
        <button class="btn-save" id="btnSubmitPin" ${pm.loading ? 'disabled' : ''}>
          ${pm.loading ? '⏳...' : (isCreate ? '✅ PIN સેટ કરો' : '🔓 ખોલો')}
        </button>
      </div>
    </div>
  </div>`;
}

function renderSetupPage(){
  if(!_sajoSyncedOnce && _hasURL && isOnline && !state.sajoSyncing){
    setTimeout(syncCloudSajos, 50);
  }
  const sajos = getSavedSajos();
  const selEl = document.getElementById("sajoInput");
  const selectedVal = selEl ? selEl.value : "";
  const typedCenter = document.getElementById("centerNameInput")?.value || "";
  const typedNewSajo = document.getElementById("newSajoInput")?.value || "";

  const sajoOptions = `<option value="" ${selectedVal === '' ? 'selected' : ''}>-- પહેલા તમારો સેજો પસંદ કરો --</option>`
    + sajos.map(s => `<option value="${s}" ${s === selectedVal ? 'selected' : ''}>${s}</option>`).join('')
    + `<option value="__NEW__" ${selectedVal === '__NEW__' ? 'selected' : ''}>➕ નવો સેજો ઉમેરો...</option>`;

  const existingCenters = getCentersForSajo(selectedVal);
  const existingChipsHTML = (selectedVal && selectedVal !== "__NEW__" && existingCenters.length > 0)
    ? `<div style="text-align:left;background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:8px 10px;margin-bottom:12px">
        <div style="font-size:11px;font-weight:700;color:#0369a1;margin-bottom:4px">🏢 આ સેજાના નોંધાયેલા કેન્દ્રો (ટેપ કરીને પસંદ કરો):</div>
        <div>${existingCenters.map(c => `<span class="sajo-center-chip" data-pick-center="${c.name}" data-pick-code="${c.code}">${c.name}</span>`).join("")}</div>
      </div>`
    : "";

  return `<div class="setup-box">
    <h2>🌾 Sajo MDR System</h2>
    <p style="font-size:11.5px;color:#0f766e;background:#f0fdfa;padding:6px 8px;border-radius:6px;border:1px solid #99f6e4;margin-bottom:12px;font-weight:700">
      🔒 દરેક કેન્દ્ર 4-અંકના PIN થી સુરક્ષિત છે. તમારો સેજો અને કેન્દ્ર પસંદ કરી આગળ વધો.
      ${state.sajoSyncing ? '<br><span style="color:#2563a8">🔄 ક્લાઉડ પરથી સેજા લોડ થઈ રહ્યા છે...</span>' : ''}
    </p>
    
    <label style="font-size:11px;font-weight:700;color:#1a3c5e;margin-bottom:4px;display:block;text-align:left">📍 ૧. તમારો સેજો પસંદ કરો:</label>
    <select id="sajoInput" style="width:100%;padding:10px;border:2px solid #2563a8;border-radius:6px;font-family:inherit;font-size:13px;font-weight:700;margin-bottom:12px;background:#f8fafc">
      ${sajoOptions}
    </select>

    <div id="newSajoBox" style="display:${selectedVal === '__NEW__' ? 'block' : 'none'};margin-bottom:12px">
      <input type="text" id="newSajoInput" value="${typedNewSajo}" placeholder="નવા સેજાનું નામ લખો (દા.ત. બરવાળા)" autocomplete="off" style="width:100%;padding:10px;border:2px solid #2563a8;border-radius:6px;font-family:inherit;font-size:12px;box-sizing:border-box;margin-bottom:0">
    </div>

    ${existingChipsHTML}
    
    <label style="font-size:11px;font-weight:700;color:#1a3c5e;margin-bottom:4px;display:block;text-align:left">🏢 ૨. તમારા કેન્દ્રનું નામ (ગુજરાતીમાં લખો):</label>
    <input type="text" id="centerNameInput" value="${typedCenter}" placeholder="દા.ત. ભલગામડા" autocomplete="off" style="width:100%;padding:10px;border:1.5px solid #cbd5e1;border-radius:6px;font-family:inherit;font-size:13px;box-sizing:border-box;margin-bottom:14px">
    
    <button id="btnStart" style="width:100%;padding:11px;background:#2563a8;color:#fff;border:none;border-radius:6px;font-weight:700;font-family:inherit;font-size:13px;cursor:pointer">🚀 આગળ વધો (PIN)</button>
  </div>`;
}

function renderInventoryPage(curMU){
  const cards = ITEMS.map(it=>{
    const iv = state.inv[it.id] || {o:0, r:0, t:0};
    const opening = iv.o + iv.r + iv.t;
    const used    = (curMU[it.id] || 0) / 1000;
    const closing = opening - used;
    return `<div class="inv-card">
      <div class="inv-title" style="background:${it.bg};color:${it.color}">${it.emoji} ${it.name}</div>
      <div class="inv-row"><label>ઊઘડતી (kg):</label><input type="number" step="0.001" data-inv="${it.id}" data-field="o" value="${iv.o}"></div>
      <div class="inv-row"><label>આવક (kg):</label><input type="number" step="0.001" data-inv="${it.id}" data-field="r" value="${iv.r}"></div>
      <div class="inv-row"><label>હેર-ફેર (±):</label><input type="number" step="0.001" data-inv="${it.id}" data-field="t" value="${iv.t}"></div>
      <div class="inv-stat">કુલ જથ્થો: <b>${fmt(opening,3)}</b> kg<br>વપરાશ: <b style="color:#e67e22">${fmt(used,3)}</b> kg<br>બંધ સિલક: <b style="color:#1b8f57">${fmt(closing,3)}</b> kg</div>
    </div>`;
  }).join("");
  return `<div class="container tab-content">
    <div class="card">
      <div class="section-head">📦 ઈન્વેન્ટરી — પત્રક-૪ (${MONTHS_FULL[state.calM]} ${state.calY})
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <span style="font-size:12px">✅ ગયા મહિનાની બંધ સિલક આપોઆપ આવે છે</span>
          <span style="font-size:11px;background:rgba(255,255,255,0.2);padding:2px 8px;border-radius:8px">${currentCenterName ? currentCenterName + ' (' + centerCode + ')' : 'કોડ: ' + centerCode}</span>
        </div>
      </div>
      <div class="section-body"><div class="inv-grid">${cards}</div></div>
    </div>
    <div class="card">
      <div class="section-head" style="font-size:12px">📋 ભોજન નિયમ (પરિપત્ર તા. ૨૩/૧૧/૨૦૨૬ — અમલ ૧/૧૨/૨૦૨૬ થી)</div>
      <div class="section-body" style="font-size:11px;line-height:2">
        <b>સવાર:</b> ઘઉં 30g (સો/બુ/શુ/શ) | ચોખા 30g+ચદ 10g (ગુ) | ચદ 30g (મં) | મગ 10g (બુ/શ) | ચણા 10g (શુ) | તેલ 5g | શાક, તલ, ગોળ (વાર મુજબ)<br>
        <b>બપોર:</b> ઘઉં/ચોખા 50g | દાળ 15-20g | મગ 10-15g | ચણા 15-20g | શાક 10-20g | તેલ 5-8g | ગોળ 5g (મં) | 🔴 રવિ: બધું બંધ<br>
        <span class="rule-chip">સો: સ.ઘઉ30+તે5+શાક10+તલ6 (+ફળ) | બ.ચો50+મગ10+દા15+શાક20+તે7</span>
        <span class="rule-chip">મં: સ.ચદ30+તે5+તલ7 | બ.ઘઉ50+દા20+શાક10+તે5+ગોળ5</span>
        <span class="rule-chip">બુ: સ.ઘઉ30+મગ10+તે5+તલ5+ગોળ10 | બ.ચો50+ચ20+શાક10+તે7</span>
        <span class="rule-chip">ગુ: સ.ચો30+ચદ10+તે5+તલ7 (+ફળ) | બ.ઘઉ50+મગ15+શાક20+તે7</span>
        <span class="rule-chip">શુ: સ.ઘઉ30+ચ10+તે5+શાક5+તલ5 | બ.ચો50+દા20+શાક10+તે7</span>
        <span class="rule-chip">શ: સ.ઘઉ30+મગ10+તે5+તલ7+ગોળ10 | બ.ઘઉ50+ચ15+શાક15+તે8</span>
      </div>
    </div>
  </div>`;
}

function renderCalendarPage(){
  const y=state.calY, m=state.calM;
  const first=new Date(y,m,1).getDay();
  const dim=new Date(y,m+1,0).getDate();
  const today=new Date();
  let cells="", monthN=0, monthD=0;
  for(let i=0;i<first;i++) cells+=`<div class="cal-cell empty"></div>`;
  for(let d=1;d<=dim;d++){
    const k=dkf(y,m,d);
    const n=Number(state.ben[k]||0);
    const dow=new Date(y,m,d).getDay();
    const isToday=(d===today.getDate()&&m===today.getMonth()&&y===today.getFullYear());
    if(n>0){monthN+=n;monthD++;}
    cells+=`<div class="cal-cell ${dow===0?'sunday':''} ${isToday?'today':''}" data-day="${d}">
      <div class="d">${d}</div>
      <div class="n ${n===0?'zero':''}">${n>0?n:'—'}</div>
    </div>`;
  }
  const heads = DAYS_SHORT.map((d,i)=>`<div class="cal-day-head ${i===0?'sun':''}">${d}</div>`).join("");
  return `<div class="container tab-content">
    <div class="card">
      <div class="section-head">📅 હાજરી</div>
      <div class="cal-head">
        <button id="prevM">‹</button>
        <h3>${MONTHS_FULL[m]} ${y}</h3>
        <button id="nextM">›</button>
      </div>
      <div class="cal-grid">${heads}${cells}</div>
      <div class="cal-totals">
        <div>કુલ દિવસ<b>${monthD}</b></div>
        <div>કુલ લાભાર્થી<b>${monthN}</b></div>
        <div>સરેરાશ/દિ.<b>${monthD?fmt(monthN/monthD,1):0}</b></div>
      </div>
    </div>
  </div>`;
}

function renderDashboardPage(curMU){
  const bills = calcMonthBills(state.calY, state.calM, state.ben, curMU);
  const snaTotal   = bills.filter(b=>b.group==="SNA").reduce((s,b)=>s+b.total,0);
  const stateTotal = bills.filter(b=>b.group==="STATE").reduce((s,b)=>s+b.total,0);
  const totalBills = snaTotal + stateTotal;
  const attendance = curMU.days > 0 ? Math.round((curMU.totalN / (curMU.days * 25)) * 100) : 0;

  const todayDow = new Date().getDay();
  const todayMenu = WEEKLY_MENU.find(x => x.d === todayDow);
  const todayBox = todayMenu
    ? `<div style="padding:10px;background:#f0fdf4;border:1.5px solid #22c55e;border-radius:8px;margin-bottom:10px">
         <div style="font-size:11px;font-weight:800;color:#15803d;margin-bottom:4px">🍽️ આજનું મેનૂ (${todayMenu.day})</div>
         <div style="font-size:12px;color:#1e293b;line-height:1.6">
           <b>સવાર:</b> ${todayMenu.mor}<br>
           <b>બપોર:</b> ${todayMenu.aft}
         </div>
       </div>`
    : `<div style="padding:10px;background:#fef2f2;border:1.5px solid #ef4444;border-radius:8px;margin-bottom:10px;font-size:12px;font-weight:700;color:#991b1b">
         🔴 આજે રવિવાર છે — આંગણવાડી રજા (સવાર + બપોર બંધ)
       </div>`;

  const menuRows = WEEKLY_MENU.map(m => {
    const isToday = (m.d === todayDow);
    const bg = isToday ? "background:#fef9c3;font-weight:700;" : "";
    return `<tr style="${bg}">
      <td style="text-align:left;white-space:nowrap;font-weight:700;color:${isToday?'#92400e':'#1a3c5e'}">${isToday ? '👉 ' : ''}${m.day}</td>
      <td style="text-align:left;white-space:normal;font-size:10.5px">${m.mor}</td>
      <td style="text-align:left;white-space:normal;font-size:10.5px">${m.aft}</td>
    </tr>`;
  }).join("");

  const menuCardHTML = `
    <div class="card" style="margin-top:10px">
      <div class="section-head" style="background:linear-gradient(135deg,#0f766e,#0d9488);font-size:13px">
        🍲 સાપ્તાહિક ભોજન મેનૂ (પરિશિષ્ટ ૧ અને ૨)
      </div>
      <div class="section-body" style="padding:10px">
        ${todayBox}
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th style="text-align:left">વાર</th>
                <th style="text-align:left">સવારનો નાસ્તો</th>
                <th style="text-align:left">બપોરનું ભોજન</th>
              </tr>
            </thead>
            <tbody>${menuRows}</tbody>
          </table>
        </div>
      </div>
    </div>`;

  return `<div class="container tab-content">
    <div class="card">
      <div class="section-head" style="background:linear-gradient(135deg,#1e40af,#2563a8)">📊 ડેશબોર્ડ — ${MONTHS_FULL[state.calM]} ${state.calY}</div>
      <div style="padding:12px">
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:12px">
          <div style="padding:12px;background:linear-gradient(135deg,#e0f2fe,#cffafe);border-radius:8px;border-left:4px solid #0284c7">
            <div style="font-size:10px;color:#0369a1;font-weight:700">🗓️ કાર્ય દિવસ</div>
            <div style="font-size:24px;font-weight:900;color:#0c4a6e;margin-top:2px">${curMU.days}</div>
          </div>
          <div style="padding:12px;background:linear-gradient(135deg,#fef3c7,#fde68a);border-radius:8px;border-left:4px solid #f59e0b">
            <div style="font-size:10px;color:#b45309;font-weight:700">👥 કુલ લાભાર્થી</div>
            <div style="font-size:24px;font-weight:900;color:#78350f;margin-top:2px">${curMU.totalN}</div>
          </div>
          <div style="padding:12px;background:linear-gradient(135deg,#dbeafe,#bfdbfe);border-radius:8px;border-left:4px solid #3b82f6">
            <div style="font-size:10px;color:#1e40af;font-weight:700">📈 સરેરાશ/દિ.</div>
            <div style="font-size:24px;font-weight:900;color:#0c2340;margin-top:2px">${curMU.days ? fmt(curMU.totalN/curMU.days, 1) : '0'}</div>
          </div>
          <div style="padding:12px;background:linear-gradient(135deg,#e8f5e9,#c8e6c9);border-radius:8px;border-left:4px solid #4caf50">
            <div style="font-size:10px;color:#1b5e20;font-weight:700">✅ હાજરી %</div>
            <div style="font-size:24px;font-weight:900;color:#003d00;margin-top:2px">${attendance}%</div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
          <div style="padding:10px;background:#ecfdf5;border-radius:8px;border:1.5px solid #10b981">
            <div style="font-size:10px;color:#047857;font-weight:700">🏛️ બિલ-૧: SNA સ્પર્શ (₹5.10)</div>
            <div style="font-size:20px;font-weight:900;color:#065f46;margin-top:2px">₹${fmt(snaTotal, 2)}</div>
          </div>
          <div style="padding:10px;background:#f5f3ff;border-radius:8px;border:1.5px solid #8b5cf6">
            <div style="font-size:10px;color:#5b21b6;font-weight:700">🏦 બિલ-૨: સ્ટેટ ટોપઅપ (₹3.40)</div>
            <div style="font-size:20px;font-weight:900;color:#4c1d95;margin-top:2px">₹${fmt(stateTotal, 2)}</div>
          </div>
        </div>
        <div style="padding:12px;background:linear-gradient(135deg,#fef2f2,#fee2e2);border-radius:8px;border:2px solid #ef4444;margin-bottom:12px">
          <div style="font-size:11px;color:#991b1b;font-weight:700">💰 કુલ સ્થાનિક ખર્ચ બિલ રકમ (₹5.10 + ₹3.40)</div>
          <div style="font-size:28px;font-weight:900;color:#7f1d1d;margin-top:4px">₹${fmt(totalBills, 2)}</div>
        </div>
        <div style="padding:10px;background:#f8fafc;border-radius:8px;border:1px solid #cbd5e1;font-size:10px">
          <div style="font-weight:700;margin-bottom:6px">📦 બિલ બ્રેકડાઉન (પરિપત્ર મુજબ)</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
            <div style="padding:6px;background:#e8f5e9;border-radius:4px">🥬 દળામણ/શાક/ગોળ (₹2.19): <b>₹${fmt(bills[0].total,2)}</b></div>
            <div style="padding:6px;background:#fff3cd;border-radius:4px">🍎 ફળ - ૨ દિવસ (₹6.25/દિ.): <b>₹${fmt(bills[1].total,2)}</b></div>
            <div style="padding:6px;background:#e7f3ff;border-radius:4px">⚪ તલ (₹0.91): <b>₹${fmt(bills[2].total,2)}</b></div>
            <div style="padding:6px;background:#f0e7ff;border-radius:4px">🫘 દાળ/ચણા/મગ (₹3.40): <b>₹${fmt(bills[3].total,2)}</b></div>
          </div>
        </div>
      </div>
    </div>
    ${menuCardHTML}
  </div>`;
}

function renderBillPage(){
  const curMU = calcMonthUsage(state.calY, state.calM, state.ben);
  const bills = calcMonthBills(state.calY, state.calM, state.ben, curMU);

  // સવાર / બપોરના દર: ક્રમ ૧ થી ૪
  const SPLIT = [[0.88,1.31],[6.25,0],[0.91,0],[1.17,2.23]];
  const splitTable = (b,i) => {
    const am = SPLIT[i][1] ? Math.round(b.qty*SPLIT[i][0]) : b.total;
    const row = (lbl,rate,amt) => `<tr><td>${lbl}</td><td>${rate?b.qty:0}</td><td>₹${fmt(rate,2)}</td><td>₹${fmt(amt,0)}</td></tr>`;
    return `<div class="table-wrap" style="margin-bottom:10px"><table><thead><tr><th>સમય</th><th>સંખ્યા</th><th>દર</th><th>રકમ</th></tr></thead><tbody>${row('સવાર',SPLIT[i][0],am)}${row('બપોર',SPLIT[i][1],b.total-am)}</tbody></table></div>`;
  };

  const billCards = bills.map((b,i) => `
    <div class="card">
      <div class="section-head" style="background:${b.group==='STATE' ? 'linear-gradient(135deg,#4c1d95,#7c3aed)' : 'linear-gradient(135deg,#0f5132,#198754)'};display:flex;justify-content:space-between;align-items:center">
        <div>${b.name}</div>
        <div style="font-size:12px;color:rgba(255,255,255,0.9)">${b.desc}</div>
      </div>
      <div class="section-body">
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:12px">
          <div style="padding:10px;background:#f0f6f1;border-radius:8px;text-align:center">
            <div style="font-size:11px;color:#64748b;margin-bottom:4px">લાભાર્થી સંખ્યા</div>
            <div style="font-size:22px;font-weight:800;color:#198754">${b.qty}</div>
          </div>
          <div style="padding:10px;background:#fffbeb;border-radius:8px;text-align:center">
            <div style="font-size:11px;color:#64748b;margin-bottom:4px">દર (સ.+બ.)</div>
            <div style="font-size:20px;font-weight:800;color:#f59e0b">₹${fmt(b.rate,2)}</div>
          </div>
          <div style="padding:10px;background:#dbeafe;border-radius:8px;text-align:center">
            <div style="font-size:11px;color:#64748b;margin-bottom:4px">કુલ રકમ</div>
            <div style="font-size:22px;font-weight:800;color:#2563a8">₹${fmt(b.total,0)}</div>
          </div>
        </div>
        ${splitTable(b,i)}
        ${b.parts ? `<div class="table-wrap" style="margin-bottom:10px"><table><thead><tr><th style="text-align:left">વસ્તુ-વાર વિભાજન</th><th>દર/લાભાર્થી</th><th>રકમ</th></tr></thead><tbody>${b.parts.map(p => `<tr><td style="text-align:left;font-weight:700">${p.n}</td><td>₹${fmt(p.r,2)}</td><td style="font-weight:800;color:#065f46">₹${fmt(p.amt,0)}</td></tr>`).join("")}</tbody></table></div>` : ""}
        <div style="font-size:12px;color:#475569;padding:8px;background:#f8fafc;border-radius:6px;border-left:3px solid ${b.group==='STATE' ? '#7c3aed' : '#198754'}">
          ${b.note}
        </div>
      </div>
    </div>
  `).join("");

  const snaTotal   = bills.filter(b=>b.group==="SNA").reduce((sum, b) => sum + b.total, 0);
  const stateTotal = bills.filter(b=>b.group==="STATE").reduce((sum, b) => sum + b.total, 0);
  const grandTotal = snaTotal + stateTotal;

  return `<div class="container tab-content">
    <div class="card">
      <div class="section-head" style="background:linear-gradient(135deg,#0f5132,#198754)">🧾 (A) સ્થાનિક ખર્ચ બિલ — ${MONTHS_FULL[state.calM]} ${state.calY}</div>
      <div style="padding:14px;border-bottom:1px solid #d1dce8;background:#f0f6f1">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
          <div>
            <div style="font-size:11px;color:#64748b">કાર્ય દિવસ:</div>
            <div style="font-size:14px;font-weight:700;color:#198754">${curMU.days} દિવસ</div>
          </div>
          <div>
            <div style="font-size:11px;color:#64748b">કુલ લાભાર્થી:</div>
            <div style="font-size:14px;font-weight:700;color:#198754">${curMU.totalN}</div>
          </div>
          <div>
            <div style="font-size:11px;color:#64748b">દૈનિક દર (ફળ સહિત / વગર):</div>
            <div style="font-size:14px;font-weight:700;color:#198754">₹8.50 / ₹6.50</div>
          </div>
        </div>
      </div>
    </div>

    ${wrapIfLocked(billCards + `
    <div class="card">
      <div class="section-head" style="background:linear-gradient(135deg,#1e3a8a,#3b82f6)">📊 નિયમ નં. ૭ મુજબ બે અલગ બિલ તારણ</div>
      <div class="section-body">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
          <div style="padding:14px;background:#ecfdf5;border-radius:10px;border:2px solid #10b981;text-align:center">
            <div style="font-size:12px;color:#047857;font-weight:700">🏛️ બિલ-૧: SNA સ્પર્શ (ક્રમ ૧ થી ૩)</div>
            <div style="font-size:28px;font-weight:900;color:#065f46;margin:4px 0">₹${fmt(snaTotal, 0)}</div>
            <div style="font-size:10px;color:#047857">દર ₹5.10 (કેન્દ્ર 50% + રાજ્ય 50%)</div>
          </div>
          <div style="padding:14px;background:#f5f3ff;border-radius:10px;border:2px solid #8b5cf6;text-align:center">
            <div style="font-size:12px;color:#5b21b6;font-weight:700">🏦 બિલ-૨: સ્ટેટ ટોપઅપ (ક્રમ ૪)</div>
            <div style="font-size:28px;font-weight:900;color:#4c1d95;margin:4px 0">₹${fmt(stateTotal, 0)}</div>
            <div style="font-size:10px;color:#5b21b6">દર ₹3.40 (100% રાજ્ય સરકાર)</div>
          </div>
        </div>
        <div style="padding:14px;background:linear-gradient(135deg,#fefce8,#fef9c3);border-radius:10px;border:2px solid #eab308;text-align:center">
          <div style="font-size:13px;color:#854d0e;margin-bottom:4px;font-weight:700">કુલ માસિક સ્થાનિક ખર્ચ (બિલ-૧ + બિલ-૨)</div>
          <div style="font-size:38px;font-weight:900;color:#713f12">₹${fmt(grandTotal, 0)}</div>
          <div style="font-size:11px;color:#854d0e;margin-top:4px">પરિપત્ર નં. ૫૮૭૩૨/૭૯૨ તા. ૨૩/૧૧/૨૦૨૬ મુજબ</div>
        </div>
      </div>
    </div>`, MONTHS_FULL[state.calM] + ' ' + state.calY + ' ના બિલ તૈયાર છે!')}
    ${renderPurchasePage(snaTotal, stateTotal)}
  </div>`;
}

/* ============================================================
   ખરીદી નોંધ (અસલ વાઉચર મુજબ વસ્તુ-વાર ખર્ચ)
============================================================ */
const BUY_ITEMS = [
  {n:"ગોળ",g:"SNA"},{n:"શાકભાજી",g:"SNA"},{n:"દળામણ",g:"SNA"},{n:"વાહતૂક",g:"SNA"},
  {n:"મસાલા",g:"SNA"},{n:"ફળ",g:"SNA"},{n:"તલ",g:"SNA"},{n:"અન્ય ખર્ચ",g:"SNA"},
  {n:"તુવેરદાળ",g:"STATE"},{n:"ચણા / ચણાદાળનો લોટ (બેસન)",g:"STATE"},{n:"મગ",g:"STATE"}
];
const buyGroup = n => (BUY_ITEMS.find(x => x.n === n) || {g:"SNA"}).g;
const buyKey = () => "buy:" + state.calY + "-" + String(state.calM+1).padStart(2,"0");
function getBuys(){ const v = (state.buys || {})[buyKey()]; return Array.isArray(v) ? v : []; }

function saveBuys(){
  try{ localStorage.setItem("mdr_buys_" + centerCode, JSON.stringify(state.buys || {})); }catch(_){ alert("⚠️ ફોનમાં સેવ થઈ શક્યું નહીં"); }
}
function addPurchase(){
  const item = document.getElementById("buyItem")?.value;
  const amt  = parseFloat(document.getElementById("buyAmt")?.value);
  const date = document.getElementById("buyDate")?.value || "";
  if(!item){ alert("⚠️ વસ્તુ પસંદ કરો"); return; }
  if(!(amt > 0)){ alert("⚠️ રકમ લખો"); return; }
  if(!date.startsWith(state.calY + "-" + String(state.calM+1).padStart(2,"0"))){
    alert("⚠️ તારીખ " + MONTHS_FULL[state.calM] + " " + state.calY + " ની જ પસંદ કરો"); return;
  }
  if(amt > 500 && !confirm("⚠️ ₹500 થી વધુની ખરીદી માટે બિલ/વાઉચર હોવું જરૂરી છે.\n\nશું ₹" + fmt(amt,2) + " ઉમેરવા છે?")) return;
  const key = buyKey();
  const list = getBuys().slice();
  list.push({id: Date.now(), n: item, d: date, a: Math.round(amt*100)/100});
  state.buys = state.buys || {};
  state.buys[key] = list;
  saveBuys(); render();
}
function delPurchase(id){
  if(!confirm("આ ખરીદી નોંધ દૂર કરવી છે?")) return;
  const key = buyKey();
  const list = getBuys().filter(x => String(x.id) !== String(id));
  state.buys = state.buys || {};
  if(list.length) state.buys[key] = list; else delete state.buys[key];
  saveBuys(); render();
}
function shareBuys(){
  const list = getBuys().slice().sort((a,b) => a.d.localeCompare(b.d));
  const cLabel = currentCenterName ? `${currentCenterName} (${centerCode})` : centerCode;
  let txt = `🧾 ખરીદી નોંધ — ${MONTHS_FULL[state.calM]} ${state.calY}\n🏢 ${cLabel}\n\n`;
  list.forEach(x => { txt += `${x.d.slice(8)}/${x.d.slice(5,7)}  ${x.n}: ₹${fmt(x.a,2)}\n`; });
  txt += `\nકુલ: ₹${fmt(list.reduce((s,x)=>s+x.a,0),2)}`;
  if(navigator.share) navigator.share({title:"ખરીદી નોંધ",text:txt}).catch(()=>{});
  else navigator.clipboard.writeText(txt).then(()=>alert("✅ Copy થઈ ગયું"));
}

function renderPurchasePage(snaLimit, stateLimit){
  const list = getBuys().slice().sort((a,b) => a.d.localeCompare(b.d) || a.id - b.id);
  const mm = String(state.calM+1).padStart(2,"0");
  const dim = new Date(state.calY, state.calM+1, 0).getDate();
  const t = new Date();
  const defDate = (t.getFullYear()===state.calY && t.getMonth()===state.calM)
    ? `${state.calY}-${mm}-${String(t.getDate()).padStart(2,"0")}` : `${state.calY}-${mm}-01`;

  const spent = {SNA:0, STATE:0}, byItem = {};
  list.forEach(x => { spent[buyGroup(x.n)] += x.a; byItem[x.n] = (byItem[x.n]||0) + x.a; });

  const opts = ["SNA","STATE"].map(g =>
    `<optgroup label="${g==='SNA' ? 'બિલ-૧ (SNA સ્પર્શ)' : 'બિલ-૨ (સ્ટેટ ટોપઅપ)'}">`
    + BUY_ITEMS.filter(x => x.g===g).map(x => `<option value="${x.n}">${x.n}</option>`).join("")
    + `</optgroup>`).join("");

  const meter = (title, color, bg, used, limit) => {
    const left = limit - used;
    const pct = limit > 0 ? Math.min(100, Math.round(used/limit*100)) : 0;
    const over = used > limit + 0.005;
    return `<div style="padding:10px;background:${bg};border-radius:10px;border:1.5px solid ${color}">
      <div style="font-size:11px;font-weight:800;color:${color}">${title}</div>
      <div style="font-size:12px;margin-top:4px;line-height:1.7">મંજૂર: <b>₹${fmt(limit,2)}</b><br>ખર્ચ: <b>₹${fmt(used,2)}</b><br>
        ${over ? `<b style="color:#b91c1c">⚠️ વધારે: ₹${fmt(-left,2)}</b>` : `બાકી: <b style="color:#166534">₹${fmt(left,2)}</b>`}</div>
      <div style="height:8px;background:#e2e8f0;border-radius:6px;margin-top:6px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${over?'#dc2626':color}"></div></div>
    </div>`;
  };

  const itemChips = Object.keys(byItem).map(n =>
    `<span style="display:inline-block;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:14px;padding:4px 10px;font-size:12px;font-weight:700;margin:3px 3px 3px 0">${n}: ₹${fmt(byItem[n],2)}</span>`).join("")
    || `<span style="font-size:12px;color:#94a3b8">હજી કોઈ ખરીદી નોંધી નથી</span>`;

  const rows = list.map(x => `<tr>
      <td>${x.d.slice(8)}/${x.d.slice(5,7)}</td>
      <td style="text-align:left;font-weight:700">${x.n}</td>
      <td style="font-weight:800;color:#1e3a8a">₹${fmt(x.a,2)}</td>
      <td><button class="btn-del-log" data-buy-del="${x.id}">🗑️</button></td></tr>`).join("")
    || `<tr><td colspan="4" style="padding:14px;color:#94a3b8">— કોઈ નોંધ નથી —</td></tr>`;

  return `<div class="card">
    <div class="section-head" style="background:linear-gradient(135deg,#9a3412,#ea580c)">🧾 ખરીદી નોંધ — વસ્તુ-વાર ખર્ચ (અસલ વાઉચર મુજબ)</div>
    <div class="cal-head"><button id="prevM">‹</button><h3>${MONTHS_FULL[state.calM]} ${state.calY}</h3><button id="nextM">›</button></div>
    <div class="section-body">
      <div style="font-size:11.5px;color:#7c2d12;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:8px;margin-bottom:10px;line-height:1.6">
        ખરીદીનું અસલ બિલ/વાઉચર હાથમાં લઈને દરેક વસ્તુની રકમ અહીં નોંધો. ₹500 થી વધુની ખરીદીનું બિલ જરૂરી છે.<br>📱 આ નોંધ ફક્ત આ ફોનમાં સેવ રહે છે (ક્લાઉડમાં જતી નથી).
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
        <select id="buyItem" style="padding:10px;border:1.5px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:14px;font-weight:700;background:#fff">${opts}</select>
        <input type="number" id="buyAmt" inputmode="decimal" min="0" step="0.01" placeholder="રકમ ₹" style="padding:10px;border:1.5px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:14px;font-weight:700;text-align:center">
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">
        <input type="date" id="buyDate" value="${defDate}" min="${state.calY}-${mm}-01" max="${state.calY}-${mm}-${String(dim).padStart(2,'0')}" style="padding:10px;border:1.5px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:14px">
        <button id="btnBuyAdd" style="padding:10px;background:#ea580c;color:#fff;border:none;border-radius:8px;font-family:inherit;font-weight:800;font-size:14px;cursor:pointer">➕ ઉમેરો</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
        ${meter("🏛️ બિલ-૧ (SNA સ્પર્શ)", "#047857", "#ecfdf5", spent.SNA, snaLimit)}
        ${meter("🏦 બિલ-૨ (સ્ટેટ ટોપઅપ)", "#6d28d9", "#f5f3ff", spent.STATE, stateLimit)}
      </div>
      <div style="margin-bottom:8px"><div style="font-size:12px;font-weight:800;color:#1a3c5e;margin-bottom:2px">📦 વસ્તુ-વાર કુલ:</div>${itemChips}</div>
      <div class="table-wrap"><table><thead><tr><th>તારીખ</th><th style="text-align:left">વસ્તુ</th><th>રકમ</th><th>🗑️</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr class="total-row"><td colspan="2"><b>કુલ</b></td><td><b>₹${fmt(spent.SNA+spent.STATE,2)}</b></td><td></td></tr></tfoot></table></div>
      <div style="margin-top:10px"><button id="btnBuyShare" style="padding:8px 14px;background:#1b8f57;color:#fff;border:none;border-radius:6px;font-family:inherit;font-weight:700;font-size:12px;cursor:pointer">📤 Share</button></div>
    </div>
  </div>`;
}

function renderReportPage(){
  const today=new Date();
  const todayK=dkf(today.getFullYear(),today.getMonth(),today.getDate());
  const todayN=Number(state.ben[todayK]||0);
  const todayU=calcUsage(today.getDay(),todayN);
  const curMU=calcMonthUsage(state.calY,state.calM,state.ben);

  const dailyRows = ITEMS.map(it=>{
    const iv=state.inv[it.id]||{o:0,r:0,t:0}, opening=iv.o+iv.r+iv.t;
    const mor=morU(it.id,todayU), aft=aftU(it.id,todayU), tot=todayU[it.id]||0;
    return `<tr>
      <td style="text-align:left"><span class="badge" style="background:${it.bg};color:${it.color}">${it.emoji} ${it.name}</span></td>
      <td style="color:#2563a8;font-weight:700">${todayN}</td>
      <td style="color:#2980b9;font-weight:700">${fmt(opening,3)}</td>
      <td>${mor||"—"}</td><td>${aft||"—"}</td>
      <td style="color:#e67e22;font-weight:700">${tot||"—"}</td>
      <td style="color:#1b8f57;font-weight:700">${fmt(opening-tot/1000,3)}</td>
    </tr>`;
  }).join("");

  const runBal={};
  ITEMS.forEach(it=>{ const iv=state.inv[it.id]||{o:0,r:0,t:0}; runBal[it.id]=iv.o+iv.r+iv.t; });
  const totals={n:0};
  ITEMS.forEach(it=>{ totals[it.id+"M"]=0;totals[it.id+"A"]=0;totals[it.id]=0; });
  const dim=new Date(state.calY,state.calM+1,0).getDate();
  const dateRowsArr = [];
  for(let d=1;d<=dim;d++){
    const k=dkf(state.calY,state.calM,d);
    const n=Number(state.ben[k]||0);
    const dow=new Date(state.calY,state.calM,d).getDay();
    const u=calcUsage(dow,n);
    totals.n+=n;
    const colsArr=[];
    ITEMS.forEach(it=>{
      const mg=u[it.id+"M"]||0, ag=u[it.id+"A"]||0, t=u[it.id]||0;
      runBal[it.id]-=t/1000;
      totals[it.id+"M"]+=mg;totals[it.id+"A"]+=ag;totals[it.id]+=t;
      colsArr.push(`<td>${mg||"—"}</td><td>${ag||"—"}</td><td style="font-weight:700;color:${t?'#e67e22':'#cbd5e1'}">${t||"—"}</td><td style="font-weight:700;color:#1b8f57">${fmt(runBal[it.id],3)}</td>`);
    });
    dateRowsArr.push(`<tr class="${dow===0?'sun-row':''}"><td class="sticky-c1"><b>${d}</b></td><td class="sticky-c2">${DAYS_TBL[dow]}</td><td class="sticky-c3" style="${n>0?'color:#2563a8;font-weight:700':'color:#cbd5e1'}">${n||"—"}</td>${colsArr.join("")}</tr>`);
  }

  const totalCols=ITEMS.map(it=>`<td>${fmt(totals[it.id+"M"])}</td><td>${fmt(totals[it.id+"A"])}</td><td>${fmt(totals[it.id])}</td><td>${fmt(runBal[it.id],3)}</td>`).join("");
  const totalRow=`<tr class="total-row"><td class="sticky-c1"><b>ટો.</b></td><td class="sticky-c2"></td><td class="sticky-c3">${totals.n}</td>${totalCols}</tr>`;
  const invHeads=ITEMS.map(it=>`<th colspan="4" style="background:${it.color}">${it.emoji} ${it.name}</th>`).join("");
  const subHeads=ITEMS.map(()=>`<th>સ. વ. (g)</th><th>બ. વ. (g)</th><th>કુલ (g)</th><th>સિલક (kg)</th>`).join("");

  const summaryRows=ITEMS.map(it=>{
    const iv=state.inv[it.id]||{o:0,r:0,t:0}, opening=iv.o+iv.r+iv.t;
    const morN=curMU[it.id+"nM"]||0, aftN=curMU[it.id+"nA"]||0;
    const mor=curMU[it.id+"M"]||0, aft=curMU[it.id+"A"]||0, tot=curMU[it.id]||0;
    return `<tr>
      <td style="text-align:left"><span class="badge" style="background:${it.bg};color:${it.color}">${it.emoji} ${it.name}</span></td>
      <td><b style="color:#2563a8">${morN}</b></td><td><b style="color:#7c3aed">${aftN}</b></td>
      <td style="color:#2980b9;font-weight:700">${fmt(opening,3)}</td>
      <td>${fmt(mor)}</td><td>${fmt(aft)}</td>
      <td style="color:#e67e22;font-weight:700">${fmt(tot)}</td>
      <td style="color:#1b8f57;font-weight:700">${fmt(opening-tot/1000,3)}</td>
    </tr>`;
  }).join("");

  const dailyHtml=`<div class="card">
    <div class="section-head">📅 દૈનિક — ${today.getDate()} ${MONTHS_FULL[today.getMonth()]} ${today.getFullYear()} (${DAYS_FULL[today.getDay()]})</div>
    <div class="zoom-toolbar">
      <label>🔍 Zoom:</label>
      <button class="zoom-btn" id="zoomOut">−</button>
      <input type="range" class="zoom-slider" id="zoomSlider" min="50" max="150" value="100" step="5">
      <button class="zoom-btn" id="zoomIn">+</button>
      <span class="zoom-pct" id="zoomPct">100%</span>
      <button class="zoom-reset" id="zoomReset">Reset</button>
    </div>
    <div class="section-body" style="padding:8px">
      <p style="font-size:12px;color:#64748b;margin-bottom:8px">ભોજન: <b>${dayHint(today.getDay())}</b> | લાભાર્થી: <b style="color:#2563a8">${todayN}</b></p>
      <div class="zoomable-outer" id="zoomOuter">
        <div class="zoomable-inner" id="zoomInner">
          <table style="min-width:720px">
            <thead><tr>
              <th style="text-align:left">ઇન્વેન્ટરી</th>
              <th>લાભાર્થી</th>
              <th>ઊઘડતી (kg)</th>
              <th>સ. વપરાશ (g)</th>
              <th>બ. વપરાશ (g)</th>
              <th>કુલ (g)</th>
              <th>બંધ સિલક (kg)</th>
            </tr></thead>
            <tbody>${dailyRows}</tbody>
          </table>
        </div>
      </div>
    </div>
    <div class="actions"><button class="btn-print" id="btnPrint">🖨️ Print</button><button class="btn-share" id="btnShare">📤 Share</button></div>
  </div>`;

  const cNamePrint = currentCenterName || (getCenterNameMap()[centerCode] || "");

  const monthlyHtml=`<div class="card">
        <div class="print-only-header" style="display:none;padding:0 !important;border:2px solid #0f172a !important;border-radius:0 !important;background:#fff !important">
      <div style="padding:8px 12px;border-bottom:1.5px solid #0f172a;text-align:center;line-height:1.4">
        <div style="font-size:13.5px;font-weight:700;color:#0f172a">
          ગુજરાત સરકારના મહિલા અને બાળ વિકાસ વિભાગ સંચાલિત સંકલિત બાળ વિકાસ સેવા યોજના
        </div>
        <div style="font-size:15.5px;font-weight:900;color:#0f172a;margin-top:2px">
          આંગણવાડી કક્ષાએ ખાદ્યસામગ્રીની આવક અને માસિક વપરાશના હિસાબો દર્શાવતું પત્રક નંબર-૪
        </div>
      </div>
      <table style="width:100% !important;border-collapse:collapse !important;margin:0 !important;font-size:13px !important">
        <tr>
          <td style="width:22%;border:1px solid #0f172a !important;padding:6px 10px !important;text-align:left !important;vertical-align:top">
            <b>જિલ્લો :</b><br><span style="font-size:14px;font-weight:700">અમદાવાદ</span>
          </td>
          <td style="width:52%;border:1px solid #0f172a !important;padding:6px 10px !important;text-align:left !important;vertical-align:top">
            <b>આંગણવાડી કેન્દ્રનું નામ :</b><br><span style="font-size:14px;font-weight:700">${cNamePrint || centerCode} આં. કેન્દ્ર</span>
          </td>
          <td style="width:26%;border:1px solid #0f172a !important;padding:6px 10px !important;text-align:left !important;vertical-align:top">
            <b>માસ / વર્ષ :</b><br><span style="font-size:14px;font-weight:700">${MONTHS_FULL[state.calM]} / ${state.calY}</span>
          </td>
        </tr>
        <tr>
          <td style="border:1px solid #0f172a !important;padding:6px 10px !important;text-align:left !important;vertical-align:top">
            <b>ઘટક (સેજો) :</b><br><span style="font-size:14px;font-weight:700">${currentSajo || 'ધંધુકા'}</span>
          </td>
          <td style="border:1px solid #0f172a !important;padding:6px 10px !important;text-align:left !important;vertical-align:top">
            <b>આંગણવાડી કાર્યકરનું નામ :</b><br><span style="font-size:14px;font-weight:700">______________________</span>
          </td>
          <td style="border:1px solid #0f172a !important;padding:6px 10px !important;text-align:left !important;vertical-align:top">
            <b>આંગણવાડીનો કોડ નંબર :</b><br><span style="font-size:14px;font-weight:700">${centerCode || '—'}</span>
          </td>
        </tr>
      </table>
    </div>
    <div class="section-head">📊 માસિક પત્રક-૪ — ${MONTHS_FULL[state.calM]} ${state.calY}</div>
    <div class="cal-head"><button id="prevM">‹</button><h3>${MONTHS_FULL[state.calM]} ${state.calY}</h3><button id="nextM">›</button></div>
    <div class="zoom-toolbar">
      <label>🔍 Zoom:</label>
      <button class="zoom-btn" id="zoomOut">−</button>
      <input type="range" class="zoom-slider" id="zoomSlider" min="30" max="120" value="70" step="5">
      <button class="zoom-btn" id="zoomIn">+</button>
      <span class="zoom-pct" id="zoomPct">70%</span>
      <button class="zoom-reset" id="zoomReset">Reset</button>
    </div>
    <div class="section-body" style="padding:8px">
      <div class="zoomable-outer" id="zoomOuter" style="max-height:500px">
        <div class="zoomable-inner" id="zoomInner">
          <table style="min-width:2100px">
            <thead>
              <tr><th class="sticky-c1" rowspan="2">તારીખ</th><th class="sticky-c2" rowspan="2">વાર</th><th class="sticky-c3" rowspan="2">સં.</th>${invHeads}</tr>
              <tr>${subHeads}</tr>
            </thead>
            <tbody>${dateRowsArr.join("")}${totalRow}</tbody>
          </table>
        </div>
      </div>

      <div id="summarySectionBreak">
        <h4 style="color:#1a3c5e;margin:14px 0 8px;font-size:15px">📦 ઈન્વેન્ટરી સારાંશ (પત્રક-૪) — ${cNamePrint || centerCode} (${MONTHS_FULL[state.calM]} ${state.calY})</h4>
        <div class="zoom-toolbar" style="margin-bottom:4px">
          <label>🔍 Zoom:</label>
          <button class="zoom-btn" id="zoom2Out">−</button>
          <input type="range" class="zoom-slider" id="zoom2Slider" min="50" max="150" value="100" step="5">
          <button class="zoom-btn" id="zoom2In">+</button>
          <span class="zoom-pct" id="zoom2Pct">100%</span>
          <button class="zoom-reset" id="zoom2Reset">Reset</button>
        </div>
        <div class="zoomable-outer" id="zoom2Outer">
          <div class="zoomable-inner" id="zoom2Inner">
            <table style="min-width:820px">
              <thead><tr>
                <th style="text-align:left">ઇન્વેન્ટરી</th>
                <th>સ. લાભ.</th>
                <th>બ. લાભ.</th>
                <th>ઊઘડતી (kg)</th>
                <th>સ. વ. (g)</th>
                <th>બ. વ. (g)</th>
                <th>કુલ (g)</th>
                <th>બંધ (kg)</th>
              </tr></thead>
              <tbody>${summaryRows}</tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
    <div class="actions"><button class="btn-print" id="btnPrint">🖨️ Print</button><button class="btn-share" id="btnShareM">📤 Share</button></div>
  </div>`;

  const awcSummaryHtml = `
    <div class="card no-print">
      <div class="cal-head"><button id="prevM">‹</button><h3>${MONTHS_FULL[state.calM]} ${state.calY} — પત્રક4 (સારાંશ સાથે)</h3><button id="nextM">›</button></div>
      <div class="actions">
        <button class="btn-print" onclick="printAwcTwoPages()">🖨️ Print A3 (2 પેજ)</button>
        <button class="btn-share" id="btnShareM">📤 Share</button>
      </div>
    </div>
    ${buildAwcSummaryPagesHTML()}
  `;

  const awcCdpoHtml = `
    <div class="card no-print">
      <div class="cal-head"><button id="prevM">‹</button><h3>${MONTHS_FULL[state.calM]} ${state.calY} — પત્રક4 (CDPO)</h3><button id="nextM">›</button></div>
      <div class="actions">
        <button class="btn-print" onclick="printAwcTwoPages()">🖨️ Print A3 (2 પેજ)</button>
        <button class="btn-share" id="btnShareM">📤 Share</button>
      </div>
    </div>
    ${buildAwcCdpoPagesHTML()}
  `;

  const mprThrHtml = `
    <div class="card no-print">
      <div class="cal-head"><button id="prevM">‹</button><h3>${MONTHS_FULL[state.calM]} ${state.calY} — MPR અને THR</h3><button id="nextM">›</button></div>
      <div class="actions">
        <button class="btn-print" onclick="printMprThrPage()">🖨️ Print A3 (MPR અને THR)</button>
        <span style="font-size:11px;color:#475569;align-self:center">✍️ નીચેના ખાનામાં સીધા આંકડા લખો, ઓટો-સેવ થશે.</span>
      </div>
    </div>
    ${buildMprThrPageHTML()}
  `;

  const newP4Html = `
    <div class="card no-print">
      <div class="cal-head"><button id="prevM">‹</button><h3>${MONTHS_FULL[state.calM]} ${state.calY} — પત્રક4 (1 page)</h3><button id="nextM">›</button></div>
      <div class="actions">
        <button class="btn-print" onclick="printNewPatrak4()">🖨️ Print A3 (પત્રક4 - 1 page)</button>
      </div>
    </div>
    ${buildNewPatrak4HTML()}
  `;

  return `<div class="container tab-content">
    <div class="card no-print"><div class="report-tabs">
      <button data-rpt="awc2" class="${state.rptTab==='awc2'?'active':''}">📄 AWC Stock (2 પેજ)</button>
      <button data-rpt="cdpo" class="${state.rptTab==='cdpo'?'active':''}">📋 પત્રક4 (CDPO)</button>
      <button data-rpt="mpr" class="${state.rptTab==='mpr'?'active':''}">📝 MPR અને THR</button>
      <button data-rpt="newp4" class="${state.rptTab==='newp4'?'active':''}">📊 પત્રક-૪ (નવું)</button>
      <button data-rpt="daily" class="${state.rptTab==='daily'?'active':''}">📅 દૈનિક</button>
    </div></div>
    ${wrapIfLocked(
      state.rptTab==='cdpo' ? awcCdpoHtml :
      state.rptTab==='mpr' ? mprThrHtml :
      state.rptTab==='newp4' ? newP4Html :
      state.rptTab==='daily' ? dailyHtml :
      awcSummaryHtml,
      MONTHS_FULL[state.calM] + ' ' + state.calY + ' રિપોર્ટ તૈયાર છે!'
    )}
    <div class="card no-print"><div class="section-body" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center">
      <div>
        <button style="padding:8px 14px;border:none;border-radius:6px;font-family:inherit;color:#fff;font-weight:700;cursor:pointer;background:#d97706" id="btnPDF">📄 A3 PDF સેવ કરો</button>
        <button style="padding:8px 14px;border:none;border-radius:6px;font-family:inherit;color:#fff;font-weight:700;cursor:pointer;background:#7c3aed" id="btnExport">💾 Export</button>
        <button style="padding:8px 14px;border:none;border-radius:6px;font-family:inherit;color:#fff;font-weight:700;cursor:pointer;background:#0891b2" id="btnImport">📂 Import</button>
        <input type="file" id="fileImport" accept=".json" style="display:none">
      </div>
      <button id="btnLogout" style="padding:8px 14px;background:#cc3d3d;color:#fff;border:none;border-radius:6px;font-weight:700;cursor:pointer">🚪 કેન્દ્ર બદલો</button>
    </div></div>
  </div>`;
}

function renderAdminPage(){
  if(!state.adminUnlocked){
    return `<div class="container"><div class="card">
      <div class="section-head" style="background:linear-gradient(135deg,#3b0764,#5b21b6)">🛡️ Admin Panel</div>
      <div class="admin-gate"><div class="admin-gate-box">
        <div style="font-size:48px;margin-bottom:10px">🛡️</div>
        <h2>Admin Access</h2>
        <p>Admin password દાખલ કરો</p>
        <input id="adminPwdInput" type="password" class="admin-pwd-input" placeholder="• • • •" maxlength="30">
        <div id="adminPwdErr" class="admin-err"></div>
        <button class="admin-pwd-btn" id="adminPwdBtn">🔓 Unlock</button>
      </div></div>
    </div></div>`;
  }

  const nameMap = getCenterNameMap();
  const hiddenSet = getHiddenLogIds();
  const logs = (state.logData || []).filter(l => !hiddenSet.has(String(l.timestamp) + "|" + String(l.centerCode)));

  const fc=state.logFilter.center.toLowerCase(), fa=state.logFilter.action, fd=state.logFilter.date;
  const filtered=logs.filter(l=>{
    const cCode = String(l.centerCode||"").toLowerCase();
    const cName = String(nameMap[l.centerCode]||"").toLowerCase();
    if(fc && !cCode.includes(fc) && !cName.includes(fc)) return false;
    if(fa&&l.action!==fa) return false;
    if(fd&&localDay(l.timestamp)!==fd) return false;
    return true;
    });
  const allCenterCodes = new Set([
    ...(state.logData || []).map(l => l.centerCode).filter(Boolean),
    ...(state.con.centers || []).map(c => c.centerCode).filter(Boolean),
    ...Object.keys(nameMap)
  ]);
  const uniqueCenters = Array.from(allCenterCodes);

  const today=localDay(new Date());
  const actions=[...new Set(logs.map(l=>l.action).filter(Boolean))];
  const tableRows=filtered.length>0?filtered.slice().reverse().map(l=>{
    const ts=l.timestamp?new Date(l.timestamp).toLocaleString('gu-IN',{timeZone:'Asia/Kolkata'}):"—";
    return `<tr>
      <td>${ts}</td>
      <td><b>${formatCenterDisplay(l.centerCode, nameMap)}</b></td>
      <td><span class="log-badge log-${l.action||"SAVE"}">${l.action||"—"}</span></td>
      <td>${esc(l.details||"—")}</td>
      <td><button class="btn-del-log" data-ts="${l.timestamp}" data-code="${l.centerCode}" title="લોગ ડિલીટ કરો">🗑️</button></td>
    </tr>`;
  }).join(""):`<tr><td colspan="5" style="padding:20px;color:#94a3b8;text-align:center">— કોઈ log નથી —</td></tr>`;

  const tab = state.adminTab || "logs";

  return `<div class="container tab-content"><div class="card">
    <div class="section-head" style="background:linear-gradient(135deg,#3b0764,#5b21b6)">
      🛡️ Admin Panel
      <button id="btnAdminLock" style="background:rgba(255,255,255,.2);color:#fff;border:1px solid rgba(255,255,255,.35);padding:4px 10px;border-radius:6px;font-family:inherit;font-size:11px;font-weight:700;cursor:pointer">🔒 Lock</button>
    </div>
    <div class="stat-cards">
      <div class="stat-card"><div class="s-num">${uniqueCenters.length}</div><div class="s-lbl">🏢 કુલ કેન્દ્ર</div></div>
      <div class="stat-card"><div class="s-num">${logs.filter(l=>l.action==="NEW").length}</div><div class="s-lbl">🆕 New</div></div>
      <div class="stat-card"><div class="s-num">${logs.filter(l=>l.action==="SAVE").length}</div><div class="s-lbl">💾 Save</div></div>
      <div class="stat-card"><div class="s-num">${logs.filter(l=>localDay(l.timestamp)===today).length}</div><div class="s-lbl">📅 આજ</div></div>
      <div class="stat-card"><div class="s-num">${logs.length}</div><div class="s-lbl">📋 Total Logs</div></div>
    </div>
    <div class="admin-tabs">
      <button class="admin-tab-btn ${tab==='logs'?'active':''}" id="adminTabLogs">📋 Log Viewer</button>
      <button class="admin-tab-btn ${tab==='consolidation'?'active':''}" id="adminTabCon">📊 એકત્રીકરણ / PIN</button>
      <button class="admin-tab-btn ${tab==='messages'?'active':''}" id="adminTabMsg">💬 મેસેજ / પ્રશ્નો</button>
    </div>
    ${tab === 'logs' ? `
    ${uniqueCenters.length>0?`<div style="padding:10px 12px;background:#f0fdf4;border-top:1px solid #d1dce8"><b style="font-size:12px;color:#166534">🏢 Registered Centers (${uniqueCenters.length}):</b><div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px">${uniqueCenters.map(c=>`<span style="background:#dcfce7;color:#166534;border:1px solid #bbf7d0;border-radius:12px;padding:3px 10px;font-size:11px;font-weight:700">${formatCenterDisplay(c, nameMap)}</span>`).join("")}</div></div>`:""}
    <div class="log-filter">
      <input id="filterCenter" type="text" placeholder="કેન્દ્ર નામ / કોડ" value="${state.logFilter.center}">
      <select id="filterAction"><option value="">All</option>${actions.map(a=>`<option value="${a}" ${state.logFilter.action===a?"selected":""}>${a}</option>`).join("")}</select>
      <input id="filterDate" type="date" value="${state.logFilter.date}">
      <button id="btnApplyFilter">Filter</button>
      <button class="btn-refresh" id="btnRefreshLogs">🔄</button>
    </div>
    <div class="log-table-wrap"><table class="log-table">
      <thead><tr><th>📅 સમય</th><th>🏢 કેન્દ્ર</th><th>⚡ Action</th><th>📝 વિગત</th><th>🗑️</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table></div>
    <div style="padding:8px 12px;font-size:11px;color:#64748b;background:#f8fafc;border-top:1px solid #d1dce8;display:flex;justify-content:space-between;align-items:center">
      <span>${filtered.length}/${logs.length} entries</span>
      ${hiddenSet.size > 0 ? `<button id="btnRestoreLogs" style="background:none;border:none;color:#2563a8;font-size:11px;font-weight:700;cursor:pointer;text-decoration:underline;padding:0 !important;min-height:auto !important">♻️ ${hiddenSet.size} ડિલીટ કરેલ પાછા લાવો</button>` : ''}
    </div>
    ` : tab === 'consolidation' ? `
    ${buildConsolidationHTML()}
    ` : `
    ${buildAdminMessageHTML()}
    `}
  </div></div>`;
}

function renderModal(){
  if(!state.modal) return "";
  const {y,m,d}=state.modal;
  return `<div class="modal-bg" id="modalBg">
    <div class="modal">
      <h3>📅 ${d} ${MONTHS_FULL[m]} ${y}</h3>
      <p><b>${DAYS_FULL[new Date(y,m,d).getDay()]}</b><br><span style="font-size:11px;color:#5b21b6">${dayHint(new Date(y,m,d).getDay())}</span></p>
      <input type="number" id="modalInput" min="0" placeholder="લાભાર્થી સંખ્યા" value="${state.modalVal}" autofocus>
      <div class="modal-btns">
        <button class="btn-cancel" id="modalCancel">રદ</button>
        <button class="btn-clear"  id="modalClear">સાફ</button>
        <button class="btn-save"   id="modalSave">✅ સેવ</button>
      </div>
    </div>
  </div>`;
}

function renderHelpModal(){
  if(!state.helpOpen) return "";
  const map = getCenterNameMap();
  const cName = currentCenterName || map[centerCode] || "";
  const centerHeader = centerCode
    ? `<div style="background:#e0f2fe;color:#0369a1;padding:6px 10px;border-radius:8px;font-size:11.5px;font-weight:700;margin-bottom:10px">🏢 કેન્દ્ર: ${cName ? cName + ' (' + centerCode + ')' : centerCode}</div>`
    : `<input type="text" id="helpGuestCenter" placeholder="તમારા કેન્દ્ર અને સેજાનું નામ લખો" style="width:100%;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:13px;text-align:left;font-weight:600;margin-bottom:8px">`;

  return `<div class="modal-bg" id="helpModalBg">
    <div class="modal" style="text-align:left">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 style="margin:0;color:#0f766e">❓ મદદ અને માર્ગદર્શન</h3>
        <button id="btnCloseHelp" style="background:#e2e8f0;color:#475569;border:none;border-radius:6px;padding:4px 10px !important;font-size:12px !important;font-weight:700;cursor:pointer;min-height:auto !important;min-width:auto !important">✖</button>
      </div>

      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:9px;font-size:11.5px;line-height:1.65;color:#334155;margin-bottom:12px">
        <b>📌 ઝડપી સમજ:</b><br>
        • <b>PIN ભૂલી ગયા છો?</b> નીચે તમારા કેન્દ્રનું નામ લખી Admin ને મેસેજ મોકલો, તમારો PIN રીસેટ થઈ જશે.<br>
        • <b>ઈન્વેન્ટરી:</b> ઊઘડતી અને આવક <b>કિલોગ્રામ (kg)</b> માં નાખો (ગ્રામમાં નહીં).<br>
        • <b>નવો મહિનો:</b> ઈન્વેન્ટરીમાં <b>'🔄 ગયા મહિનાની બંધ સિલક લાવો'</b> દબાવો.
      </div>

      <div style="font-size:12.5px;font-weight:800;color:#1a3c5e;margin-bottom:6px">✍️ Admin ને સીધો મેસેજ / પ્રશ્ન મોકલો:</div>
      ${centerHeader}
      <textarea id="helpMsgInput" rows="3" placeholder="અહીં તમારો પ્રશ્ન લખો (દા.ત. મારા કેન્દ્રનો PIN રીસેટ કરો)..." style="width:100%;padding:9px;border:1.5px solid #0d9488;border-radius:8px;font-family:inherit;font-size:13px;margin-bottom:10px;resize:vertical"></textarea>

      <div class="modal-btns">
        <button class="btn-cancel" id="btnCancelHelp">બંધ કરો</button>
        <button class="btn-save" id="btnSendHelp" ${state.helpSending ? 'disabled' : ''} style="background:#0d9488">
          ${state.helpSending ? '⏳ મોકલાય છે...' : '📤 મેસેજ મોકલો'}
        </button>
      </div>
    </div>
  </div>`;
}

/* ============================================================
   MAIN RENDER
============================================================ */
let _renderPending = false;
function missingDays(y,m){
  const now=new Date(), list=[];
  const dim=new Date(y,m+1,0).getDate();
  for(let d=1;d<=dim;d++){
    const dt=new Date(y,m,d);
    if(dt>now) break;
    if(dt.getDay()!==0 && !Number(state.ben[dkf(y,m,d)])) list.push(d);
  }
  return list;
}
function stockWarnings(){
  const mu=calcMonthUsage(state.calY,state.calM,state.ben), out=[];
  ITEMS.forEach(it=>{
    const iv=state.inv[it.id]||{o:0,r:0,t:0};
    const used=(mu[it.id]||0)/1000;
    if(!used || !mu.days) return;
    const left=iv.o+iv.r+iv.t-used;
    const days=Math.floor(left/(used/mu.days));
    if(left<0) out.push(`${it.emoji} ${it.name}: ${fmt(-left,3)} kg ઘટ છે`);
    else if(days<7) out.push(`${it.emoji} ${it.name}: આશરે ${days} દિવસ ચાલશે`);
  });
  return out;
}
function todayButton(){
  const t=new Date();
  if(t.getDay()===0) return `<div class="today-btn done">આજે રવિવાર છે</div>`;
  const n=Number(state.ben[dkf(t.getFullYear(),t.getMonth(),t.getDate())]||0);
  return `<button class="today-btn ${n?'done':'due'}" data-today="1">${n?`✅ આજની હાજરી ભરાઈ ગઈ: ${n}`:'🔴 આજની હાજરી ભરવાની બાકી છે'}</button>`;
}
function monthCheck(){
  const miss=missingDays(state.calY,state.calM), low=stockWarnings();
  if(!miss.length && !low.length) return '';
  return `<div class="check-box no-print"><b>⚠️ ${MONTHS_FULL[state.calM]} ${state.calY} તપાસો</b>`
    +(miss.length?`<p>આ તારીખે હાજરી ખાલી છે (રજા હોય તો રહેવા દો):</p><div class="miss-row">${miss.map(d=>`<button class="cal-cell" data-day="${d}">${d}</button>`).join('')}</div>`:'')
    +low.map(x=>`<p>${x}</p>`).join('')+`</div>`;
}

function renderHomePage(){
  const tiles = [
    [0,'📦','સ્ટોક','આવક અને બાકી જથ્થો','#fff1d6'],
    [1,'📅','હાજરી','રોજના લાભાર્થી લખો','#dcf5e7'],
    [3,'📋','રિપોર્ટ','જુઓ અને પ્રિન્ટ કરો','#dcecff'],
    [5,'🧾','બિલ','મહિનાનું બિલ','#ffe3e8'],
    [2,'📊','ડેશબોર્ડ','મહિનાનો હિસાબ','#e2f4f4'],
    [4,'🛡️','Admin','ફક્ત સંચાલક માટે','#ece6ff']
  ];
  return `<div class="container tab-content"><div class="home-hello">🙏 નમસ્તે બહેન, તમારો આજનો દિવસ શુભ રહે!
</div>
    ${todayButton()}${monthCheck()}<div class="home-grid">${tiles.map(([n,i,t,d,c])=>`<button class="home-tile" data-home="${n}" style="background:${c}"><span class="h-ico">${i}</span><b>${t}</b><small>${d}</small></button>`).join('')}</div></div>`;
}

function render(){
  if(centerCode) applyMonthStock();
  if(_renderPending) return;
  _renderPending = true;
  requestAnimationFrame(()=>{
    _renderPending = false;
    const app = document.getElementById('app');
    if(!app) return;
    if(!centerCode){
      state.tab = -1;
      document.getElementById("nav").style.display = "none";
      document.getElementById("syncStatus").style.display = "none";
      document.getElementById("adminMsgArea").innerHTML = "";
      app.innerHTML = renderSetupPage() + renderPinModal() + renderHelpModal();
      if(state.pinModal && !state.pinModal.loading){
        document.getElementById("pinInput1")?.focus();
      }
      return;
    }
    document.querySelectorAll('#nav button').forEach(b=>{
      b.classList.toggle('active', Number(b.dataset.tab) === state.tab);
    });
    updateDimpleMenu();
    renderAdminMsgBanner();

    const curMU = calcMonthUsage(state.calY, state.calM, state.ben);
    let html="";
    if(state.tab===-1)     html=renderHomePage();
    else if(state.tab===0) html=renderInventoryPage(curMU);
    else if(state.tab===1) html=renderCalendarPage();
    else if(state.tab===2) html=renderDashboardPage(curMU);
    else if(state.tab===3) html=renderReportPage();
    else if(state.tab===5) html=renderBillPage();
    else if(state.tab===4) html=renderAdminPage();
    if(state.tab===3) html = `<div class="container">${monthCheck()}</div>` + html;
    if([0,2,3,5].includes(state.tab)) html = `<div class="month-bar no-print"><button id="prevM">◀</button><b>${MONTHS_FULL[state.calM]} ${state.calY}</b><button id="nextM">▶</button></div>` + html;
    if(state.tab!==-1){
      const back = `<div class="home-bar no-print"><button data-home="-1">⬅️ મુખ્ય મેનૂ</button></div>`;
      html = back + html + back;
    }
    html += renderModal() + renderHelpModal() + renderPayModal();
    app.innerHTML = html;
    if(state.modal){
      const inp=document.getElementById('modalInput');
      if(inp){ inp.focus(); inp.select(); }
    }
    if(state.tab === 3 && !state.modal) initReportZoom();
  });
}

/* ============================================================
   MODAL & CALENDAR HELPERS
============================================================ */
function openModal(d){ const k=dkf(state.calY,state.calM,d); state.modal={y:state.calY,m:state.calM,d}; state.modalVal=state.ben[k]||""; render(); }
function closeModal(){ state.modal=null; state.modalVal=""; render(); }
function saveModal(){
  const v=document.getElementById('modalInput').value.trim();
  const k=dkf(state.modal.y,state.modal.m,state.modal.d);
  if(v===""||Number(v)<=0){ delete state.ben[k]; } else { state.ben[k]=Number(v); }
  invalidateCache(); saveState(); closeModal();
}
function clearModal(){ const k=dkf(state.modal.y,state.modal.m,state.modal.d); delete state.ben[k]; invalidateCache(); saveState(); closeModal(); }
function prevMonth(){ state.calM--; if(state.calM<0){state.calM=11;state.calY--;} render(); }
function nextMonth(){ state.calM++; if(state.calM>11){state.calM=0;state.calY++;} render(); }

/* ============================================================
   SHARE / EXPORT / IMPORT / PDF (Gujarati Font Fixed)
============================================================ */
function shareReport(){
  const today=new Date(), todayK=dkf(today.getFullYear(),today.getMonth(),today.getDate());
  const todayN=Number(state.ben[todayK]||0), todayU=calcUsage(today.getDay(),todayN);
  const cLabel = currentCenterName ? `${currentCenterName} (${centerCode})` : centerCode;
  let txt=`🌾 My Daily Report (${cLabel})\n📅 ${today.getDate()} ${MONTHS_FULL[today.getMonth()]} ${today.getFullYear()} (${DAYS_FULL[today.getDay()]})\n👥 લાભાર્થી: ${todayN}\n\n`;
  ITEMS.forEach(it=>{
    const iv=state.inv[it.id]||{o:0,r:0,t:0};
    txt+=`${it.emoji} ${it.name}: સ.${morU(it.id,todayU)}g | બ.${aftU(it.id,todayU)}g | કુલ ${todayU[it.id]}g | સિલક ${fmt(iv.o+iv.r+iv.t-todayU[it.id]/1000,3)}kg\n`;
  });
  if(navigator.share) navigator.share({title:"My Daily Report",text:txt}).catch(()=>{});
  else navigator.clipboard.writeText(txt).then(()=>alert("✅ Copy થઈ ગયું"));
}
function shareMonthly(){
  const curMU=calcMonthUsage(state.calY,state.calM,state.ben);
  const cLabel = currentCenterName ? `${currentCenterName} (${centerCode})` : centerCode;
  let txt=`📊 ${MONTHS_FULL[state.calM]} ${state.calY} (${cLabel})\n👥 કુલ લાભાર્થી: ${curMU.totalN} | ${curMU.days} દિવસ\n\n`;
  ITEMS.forEach(it=>{
    const iv=state.inv[it.id]||{o:0,r:0,t:0};
    txt+=`${it.emoji} ${it.name}: ${fmt(curMU[it.id])}g | સિલક: ${fmt(iv.o+iv.r+iv.t-curMU[it.id]/1000,3)}kg\n`;
  });
  if(navigator.share) navigator.share({title:"માસિક રિપોર્ટ",text:txt}).catch(()=>{});
  else navigator.clipboard.writeText(txt).then(()=>alert("✅ Copy થઈ ગયું"));
}
function exportBackup(){
  const blob=new Blob([JSON.stringify({inv:state.inv,ben:state.ben,p3:state.p3,buys:state.buys||{}},null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download=`mdr-${centerCode}-${new Date().toISOString().slice(0,10)}.json`;
  a.click(); URL.revokeObjectURL(url);
}

function importBackup(file){
  const r=new FileReader();
  r.onload=e=>{
    try{
      const data=JSON.parse(e.target.result);
      if(data.inv) state.inv=normalizeInv(data.inv);
      if(data.ben) state.ben=data.ben;
      if(data.p3) state.p3=data.p3;
      if(data.buys){ state.buys=data.buys; saveBuys(); }
      invalidateCache(); saveState(); render();
      alert("✅ Restore થઈ ગયું!");
    }catch(_){ alert("❌ ખોટી file"); }
  };
  r.readAsText(file);
}

/* ============================================================
   ZOOM HELPERS
============================================================ */
function applyZoom(innerId, pctId, val){
  val = Math.max(25, Math.min(200, val));
  const inner = document.getElementById(innerId);
  const pct   = document.getElementById(pctId);
  if(inner) inner.style.zoom = (val/100);
  if(pct)   pct.textContent  = val + "%";
  return val;
}

function initZoomSet(prefix, innerId, pctId, defaultVal){
  const slider  = document.getElementById(prefix+"Slider");
  const btnOut  = document.getElementById(prefix+"Out");
  const btnIn   = document.getElementById(prefix+"In");
  const btnRst  = document.getElementById(prefix+"Reset");
  if(!slider) return;
  let cur = defaultVal || parseInt(slider.value) || 100;

  const sync = v => {
    cur = applyZoom(innerId, pctId, v);
    slider.value = cur;
  };

  slider.addEventListener('input', () => sync(parseInt(slider.value)));
  btnOut && btnOut.addEventListener('click', () => sync(cur - 10));
  btnIn  && btnIn.addEventListener('click',  () => sync(cur + 10));
  btnRst && btnRst.addEventListener('click', () => sync(defaultVal || 100));

  const outer = document.getElementById(innerId)?.parentElement;
  if(outer){
    let startDist = 0, startZoom = cur;
    outer.addEventListener('touchstart', e=>{
      if(e.touches.length===2){
        startDist = Math.hypot(e.touches[0].clientX-e.touches[1].clientX, e.touches[0].clientY-e.touches[1].clientY);
        startZoom = cur;
      }
    },{passive:true});
    outer.addEventListener('touchmove', e=>{
      if(e.touches.length===2){
        const dist = Math.hypot(e.touches[0].clientX-e.touches[1].clientX, e.touches[0].clientY-e.touches[1].clientY);
        const ratio = dist / (startDist || 1);
        sync(Math.round(startZoom * ratio));
      }
    },{passive:true});
  }
  sync(cur);
}

function initReportZoom(){
  if(state.rptTab === 'daily'){
    initZoomSet("zoom", "zoomInner", "zoomPct", 100);
  } else if(state.rptTab === 'monthly'){
    requestAnimationFrame(()=>{
      const tbl = document.querySelector('#zoomInner table');
      if(tbl){
        const c1 = tbl.querySelector('th.sticky-c1');
        const c2 = tbl.querySelector('th.sticky-c2');
        const offset = Math.ceil((c1?c1.offsetWidth:32) + (c2?c2.offsetWidth:52));
        tbl.querySelectorAll('.sticky-c3').forEach(el=>{ el.style.left = offset+'px'; });
      }
    });
    initZoomSet("zoom",  "zoomInner",  "zoomPct",  70);
    initZoomSet("zoom2", "zoom2Inner", "zoom2Pct", 100);
  }
}

/* ============================================================
   EVENT DELEGATION
============================================================ */
document.addEventListener('click', e=>{
  const t=e.target;

  
  const openPayBtn = t.closest('[data-open-pay]');
  if(openPayBtn){ openPayModal(); return; }
  if(t.id === 'btnClosePay'){ closePayModal(); return; }
  if(t.id === 'btnCopyUpi'){
    navigator.clipboard?.writeText(PAY_UPI_ID).then(()=>alert("✅ UPI ID Copy થઈ ગયું: " + PAY_UPI_ID)).catch(()=>alert("UPI ID: " + PAY_UPI_ID));
    return;
  }
  const paidToggleBtn = t.closest('[data-toggle-paid]');
  if(paidToggleBtn){
    const pCode = paidToggleBtn.dataset.togglePaid;
    const pY = state.con.selY, pM = state.con.selM;
    const mk = getMonthKeyOnly(pY, pM);
    const isNow = paidToggleBtn.dataset.paidState === '1';
    const nextVal = !isNow;
    setLocalPaid(pCode, nextVal, pY, pM);
    const targetC = (state.con.centers || []).find(c => c.centerCode === pCode);
    if(targetC){
      if(!targetC.paidMonths) targetC.paidMonths = {};
      if(nextVal) targetC.paidMonths[mk] = true; else delete targetC.paidMonths[mk];
    }
    if(pCode === centerCode){
      if(!state.paidMonths) state.paidMonths = {};
      if(nextVal) state.paidMonths[mk] = true; else delete state.paidMonths[mk];
    }
    setStatus((nextVal ? "⏳ Cloud Unlock: " : "⏳ Cloud Lock: ") + pCode + " (" + mk + ")", "#2563a8");
    render();
    if(_hasURL){
      fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: {"Content-Type": "text/plain;charset=utf-8"},
        body: JSON.stringify({
          action: "SET_PAID",
          centerCode: pCode,
          monthKey: mk,
          paid: nextVal
        })
      })
      .then(r => r.json())
      .then(res => {
        if(res && res.status === "ok"){
          setStatus((nextVal ? "🔓 Cloud Paid: " : "🔒 Cloud Unpaid: ") + pCode + " (" + mk + ")", nextVal ? "#1b8f57" : "#cc3d3d");
        } else {
          setStatus("⚠️ Cloud error: " + (res.msg || "fail"), "#cc3d3d");
        }
      })
      .catch(() => setStatus("⚠️ નેટવર્ક એરર", "#cc3d3d"));
    }
    return;
  }

  if(t.id === 'btnOpenHelp'){ state.helpOpen = true; render(); return; }
  if(t.id === 'btnCloseHelp' || t.id === 'btnCancelHelp'){ state.helpOpen = false; render(); return; }
  if(t.id === 'btnSendHelp'){ sendHelpMessageFromCenter(); return; }

  if(t.id === 'btnCancelPin'){ state.pinModal = null; render(); return; }
  if(t.id === 'btnSubmitPin'){ submitPinModal(); return; }

  const resetBtn = t.closest('[data-reset-pin]');
  if(resetBtn){
    resetCenterPin(resetBtn.dataset.resetPin, resetBtn.dataset.resetName);
    return;
  }

  const replyChip = t.closest('[data-reply-code]');
  if(replyChip){
    const box = document.getElementById("msgBodyInput");
    state.msgTargets = [replyChip.dataset.replyCode];
    syncMsgChecks();
    if(box) box.focus();
    return;
  }

  if(t.id === 'btnCarryBal'){ carryLastMonthBalance(); return; }

  const pickChip = t.closest('[data-pick-center]');
  if(pickChip){
    const inp = document.getElementById("centerNameInput");
    if(inp){
      inp.value = pickChip.dataset.pickCenter;
      inp.dataset.pickedCode = pickChip.dataset.pickCode || "";
    }
    return;
  }

  const buyDel = t.closest('[data-buy-del]');
  if(buyDel){ delPurchase(buyDel.dataset.buyDel); return; }

  const delBtn = t.closest('.btn-del-log');
  if(delBtn){
    const ts = delBtn.dataset.ts;
    const code = delBtn.dataset.code;
    if(!confirm(`આ લોગ એન્ટ્રી (${code}) Admin Panel માંથી દૂર કરવી છે?`)) return;
    hideLogEntry(ts, code);
    setStatus("✅ લોગ એન્ટ્રી દૂર થઈ ગઈ", "#1b8f57");
    render();
    return;
  }

  if(t.id === 'btnRestoreLogs'){
    if(confirm("ડિલીટ કરેલી બધી લોગ એન્ટ્રી પાછી લાવવી છે?")){
      restoreHiddenLogs();
      render();
    }
    return;
  }

  const ackBtn = t.closest('[data-ack-msg]');
  if(ackBtn){
    acknowledgeMessage(ackBtn.dataset.ackMsg);
    return;
  }

  const tplChip = t.closest('[data-msg-tpl]');
  if(tplChip){
    const box = document.getElementById("msgBodyInput");
    if(box){ box.value = tplChip.dataset.msgTpl; box.focus(); }
    return;
  }

  if(t.id==='btnSendAdminMsg'){ sendAdminMessage(); return; }
  if(t.id==='btnRefreshMsgs'){ fetchMessageHistory(); return; }

  if(t.id==='btnStart'){
    let sajo = document.getElementById("sajoInput").value.trim();
    if(!sajo){ alert("⚠️ પહેલા ઉપરથી તમારો 'સેજો' પસંદ કરો!"); return; }
    if(sajo === "__NEW__"){
      sajo = (document.getElementById("newSajoInput")?.value || "").trim();
      if(!sajo){ alert("⚠️ નવા સેજાનું નામ લખો"); return; }
    }
    const inpEl = document.getElementById("centerNameInput");
    const rawName = inpEl.value.trim().replace(/\s+/g, " ");
    if(!rawName){ alert("⚠️ તમારા કેન્દ્રનું નામ લખો!"); return; }

    const normInput = normalizeCenterKey(rawName);
    const existingList = getCentersForSajo(sajo);
    const matchedCenter = existingList.find(c =>
      (inpEl.dataset.pickedCode && c.code === inpEl.dataset.pickedCode) ||
      normalizeCenterKey(c.name) === normInput
    );

    const finalName = matchedCenter ? matchedCenter.name : rawName;
    const finalCode = matchedCenter ? matchedCenter.code : generateCenterCode(sajo, rawName);

    initiateCenterLogin(sajo, finalName, finalCode);
    return;
  }

  if(t.id==='adminPwdBtn'){
    const inp = document.getElementById("adminPwdInput");
    const err = document.getElementById("adminPwdErr");
    const btn = document.getElementById("adminPwdBtn");
    const pass = inp ? inp.value.trim() : "";
    if(!pass){ if(err) err.textContent="⚠️ પાસવર્ડ લખો!"; return; }
    if(!_hasURL){ if(err) err.textContent="❌ Offline mode માં Admin ખુલી શકે નહીં"; return; }

    btn.disabled = true;
    btn.textContent = "⏳ તપાસ થાય છે...";
    if(err) err.textContent = "";

    fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({ action: "CHECK_ADMIN", pass: pass })
    })
    .then(r => r.json())
    .then(res => {
      if(res && res.valid){
        state.adminUnlocked = true;
        fetchLogs();
        if(!state.con.centers.length && !state.con.loading) fetchAllCenters(true);
        fetchMessageHistory(true);
      } else {
        if(err) err.textContent = "❌ ખોટો પાસવર્ડ!";
        if(inp){ inp.value = ""; inp.focus(); }
      }
    })
    .catch(() => {
      if(err) err.textContent = "⚠️ નેટવર્ક એરર, ફરી પ્રયાસ કરો!";
    })
    .finally(() => {
      if(btn){ btn.disabled = false; btn.textContent = "🔓 Unlock"; }
    });
    return;
  }

  if(t.id==='btnAdminLock'){ state.adminUnlocked=false; render(); return; }
  if(t.id==='btnRefreshLogs'){ fetchLogs(); fetchAllCenters(true); return; }
  if(t.id==='adminTabLogs'){ state.adminTab="logs"; render(); return; }
  if(t.id==='adminTabCon'){
    state.adminTab="consolidation"; render();
    if(!state.con.centers.length && !state.con.loading) fetchAllCenters();
    return;
  }
  if(t.id==='adminTabMsg'){
    state.adminTab="messages"; render();
    if(!state.con.centers.length && !state.con.loading) fetchAllCenters(true);
    fetchMessageHistory(true);
    return;
  }
  if(t.id==='btnFetchCenters'){ fetchAllCenters(); return; }
  if(t.id==='btnExportCon'){ exportConsolidationCSV(); return; }
  if(t.id==='btnApplyFilter'){
    state.logFilter.center=document.getElementById("filterCenter")?.value||"";
    state.logFilter.action=document.getElementById("filterAction")?.value||"";
    state.logFilter.date=document.getElementById("filterDate")?.value||"";
    render(); return;
  }
  if(t.id==='btnLogoutHeader'||t.id==='btnLogout'){
    if(confirm("Logout કરવું છે?")){
      sendLog('LOGOUT',`Logout — ${currentCenterName ? currentCenterName + ' (' + centerCode + ')' : centerCode}`);
      forceLogout();
    } return;
  }
  if(t.closest('[data-today]')){
    const now=new Date(); state.calY=now.getFullYear(); state.calM=now.getMonth(); state.tab=1;
    openModal(now.getDate()); return;
  }
  const homeBtn = t.closest('[data-home]');
  if(homeBtn){ state.tab=Number(homeBtn.dataset.home); render(); window.scrollTo(0,0); return; }
  const navBtn = t.closest('#nav button');
  if(navBtn){ state.tab=Number(navBtn.dataset.tab); render(); return; }
  if(t.id==='prevM'){ prevMonth(); return; }
  if(t.id==='nextM'){ nextMonth(); return; }
  const cell=t.closest('.cal-cell');
  if(cell&&cell.dataset.day){ openModal(Number(cell.dataset.day)); return; }
  if(t.id==='modalCancel'){ closeModal(); return; }
  if(t.id==='modalSave'){ saveModal(); return; }
  if(t.id==='modalClear'){ clearModal(); return; }
  if(t.matches('.report-tabs button')){ state.rptTab=t.dataset.rpt; render(); return; }
  if(t.id==='btnPrint'){ if(!isCenterPaid(centerCode)){ openPayModal(); return; } window.print(); return; }
  if(t.id==='btnShare'){ shareReport(); return; }
  if(t.id==='btnBuyAdd'){ addPurchase(); return; }
  if(t.id==='btnBuyShare'){ shareBuys(); return; }
  if(t.id==='btnShareM'){ shareMonthly(); return; }
  if(t.id==='btnPDF'){
    if(!isCenterPaid(centerCode)){ openPayModal(); return; }
    printAwcTwoPages();
    return;
  }
  if(t.id==='btnExport'){ exportBackup(); return; }
  if(t.id==='btnImport'){ document.getElementById('fileImport').click(); return; }
});

document.addEventListener('input', e=>{
  const t=e.target;
  if(t.id==='centerNameInput'){ delete t.dataset.pickedCode; }
  if(t.matches('input[data-p3]')){
    if(!state.p3) state.p3 = {};
    state.p3[t.dataset.p3] = t.value;
    if(centerCode) localStorage.setItem("mdr_p3_" + centerCode, JSON.stringify(state.p3));
    scheduleSave();
  }
  if(t.matches('input[data-inv]')){
    if(!state.inv[t.dataset.inv]) state.inv[t.dataset.inv]={o:0,r:0,t:0};
    state.inv[t.dataset.inv][t.dataset.field] = parseFloat(t.value)||0;
    const store = state.p3._stock, k = stockKey(state.calY, state.calM);
    store[k] = store[k] || {};
    store[k][t.dataset.inv] = store[k][t.dataset.inv] || {};
    store[k][t.dataset.inv][t.dataset.field] = parseFloat(t.value)||0;
    invalidateCache();
    scheduleSave();
  }
  if(t.id==='modalInput') state.modalVal=t.value;
  if(t.id==='fileImport'&&t.files&&t.files[0]){ importBackup(t.files[0]); t.value=""; }
});

document.addEventListener('change', e=>{
  if(e.target.id==='chkPayConfirm'){
    const waBtn = document.getElementById('btnWaPayLink');
    if(waBtn) waBtn.classList.toggle('disabled', !e.target.checked);
    return;
  }
  if(e.target.id==='sajoInput'){
    render();
    if(e.target.value === '__NEW__'){
      requestAnimationFrame(() => document.getElementById('newSajoInput')?.focus());
    }
  }
  if(e.target.matches('input[data-inv]')) render();
  if(e.target.matches('input.msg-target')){
    const v = e.target.value;
    let list = (state.msgTargets || []).filter(c => c !== v);
    if(e.target.checked) list = v === "ALL" ? ["ALL"] : [...list.filter(c => c !== "ALL"), v];
    state.msgTargets = list;
    syncMsgChecks();
  }
  if(e.target.id==='conSelSajo'){ state.con.selSajo=e.target.value; render(); }
  if(e.target.id==='conSelY'){ state.con.selY=parseInt(e.target.value); render(); }
  if(e.target.id==='conSelM'){ state.con.selM=parseInt(e.target.value); render(); }
});

document.addEventListener('keydown', e=>{
  if(e.key==='Escape' && state.helpOpen){ state.helpOpen=false; render(); return; }
  if(state.pinModal && !state.pinModal.loading){
    if(e.key==='Enter'){ e.preventDefault(); submitPinModal(); return; }
    if(e.key==='Escape'){ state.pinModal=null; render(); return; }
  }
  if(!state.modal) return;
  if(e.key==='Enter'){e.preventDefault();saveModal();}
  if(e.key==='Escape') closeModal();
});

/* ============================================================
   BOOT
============================================================ */
if(centerCode){ bootApp(); } else { syncCloudSajos(); render(); }

setInterval(() => {
  if(centerCode && isOnline && syncQueue.length > 0 && _hasURL){
    processSyncQueue();
  }
  if(navigator.onLine !== isOnline){
    isOnline = navigator.onLine;
    if(isOnline && _hasURL){
      setStatus("🟢 Network OK — Syncing...", "#1b8f57");
      processSyncQueue();
    } else if(!isOnline) {
      setStatus("🔴 Offline — Local save માત્ર", "#e67e22");
    }
  }
}, 30000);

const CURRENT_VERSION='4.0.0';
const STORED_VERSION=localStorage.getItem('app_version');
if(STORED_VERSION!==CURRENT_VERSION){
  localStorage.setItem('app_version',CURRENT_VERSION);
  if('caches' in window){
    caches.keys().then(names=>names.forEach(n=>caches.delete(n)));
  }
}
  function printAwcTwoPages() { if(!isCenterPaid(centerCode)){ openPayModal(); return; }
  const pages = document.querySelectorAll('.awc-page');
  if (!pages.length) {
    alert('પહેલા AWC Stock (2 પેજ) ટેબ ખોલો.');
    return;
  }

  let oldFrame = document.getElementById('awcPrintFrame');
  if (oldFrame) oldFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'awcPrintFrame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const styles = Array.from(document.querySelectorAll('link[href="style.css"], style')).map(s => s.outerHTML).join('\n');
  const content = Array.from(pages).map(p => p.outerHTML).join('\n');

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html lang="gu">
    <head>
      <meta charset="UTF-8">
      <title>AWC Stock Report</title>
      ${styles}
      <style>
        @page { size: A3 landscape; margin: 4mm; }
html, body {
  margin: 0 !important;
  padding: 0 !important;
  background: #fff !important;
  color: #000 !important;
}
.awc-page {
  width: 100% !important;
  height: 286mm !important;        /* A3 landscape (297mm) - 8mm margin = 289mm */
  max-height: 286mm !important;
  overflow: hidden !important;     /* આનાથી 3જું કોરું પેજ ક્યારેય નહીં બને */
  margin: 0 !important;
  padding: 6px !important;
  border: 2px solid #000 !important;
  box-sizing: border-box !important;
  display: flex !important;
  flex-direction: column !important;
  justify-content: flex-start !important;
  gap: 8px !important;
  page-break-after: always !important;
  break-after: page !important;
}
.awc-scroll {
  flex: 1 !important;
  display: flex !important;
  flex-direction: column !important;
}
.awc-tbl {
  flex: 1 !important;
}
.awc-page:last-of-type {
  page-break-after: auto !important;
  break-after: auto !important;
}
.awc-hdr { padding-bottom: 4px !important; margin-bottom: 4px !important; }
.awc-hdr-row { font-size: 12px !important; color: #000 !important; }
.awc-tbl { width: 100% !important; min-width: 0 !important; border-collapse: collapse !important; }
.awc-tbl th, .awc-tbl td {
  padding: 5.5px 2px !important;
  font-size: 9.2px !important;
  line-height: 1.15 !important;
  color: #000 !important;
  border: 1px solid #000 !important;
  white-space: normal !important;
}
.sum-grid-wrap { margin-top: 6px !important; overflow: visible !important; }
.sum-grid { min-width: 0 !important; width: 100% !important; gap: 6px !important; }
.sum-grid.cols-5 { grid-template-columns: repeat(5, 1fr) !important; }
.sum-grid.cols-4 { grid-template-columns: repeat(4, 1fr) !important; }
.sum-box th, .sum-box td {
  padding: 3px 4px !important;
  font-size: 8.8px !important;
  line-height: 1.15 !important;
  color: #000 !important;
  font-weight: 700 !important;
  border: 1px solid #000 !important;
}
.awc-sign {
  margin-top: 8px !important;
  font-size: 12px !important;
  color: #000 !important;
}

      </style>
    </head>
    <body>${content}</body>
    </html>
  `);
  doc.close();

  setTimeout(() => {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  }, 400);
}

function printMprThrPage() { if(!isCenterPaid(centerCode)){ openPayModal(); return; }
  const page = document.querySelector('.mpr-thr-page');
  if (!page) { alert('પહેલા MPR અને THR ટેબ ખોલો.'); return; }
  page.querySelectorAll('input').forEach(inp => inp.setAttribute('value', inp.value));

  let oldFrame = document.getElementById('awcPrintFrame');
  if (oldFrame) oldFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'awcPrintFrame';
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);

  const styles = Array.from(document.querySelectorAll('link[href="style.css"], style')).map(s => s.outerHTML).join('\n');
  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`<!DOCTYPE html><html lang="gu"><head><meta charset="UTF-8"><title>MPR અને THR પત્રક</title>${styles}
    <style>
      @page { size: A3 landscape; margin: 4mm; }
      html,body{margin:0!important;padding:0!important;background:#fff!important;color:#000!important}
      .awc-page{width:100%!important;height:286mm!important;max-height:286mm!important;overflow:hidden!important;margin:0!important;padding:8px!important;border:2px solid #000!important;display:flex!important;flex-direction:column!important;justify-content:space-between!important}
      .awc-scroll,.sum-grid-wrap{overflow:visible!important}
      .awc-tbl{width:100%!important;min-width:0!important;border-collapse:collapse!important}
      .awc-tbl th,.awc-tbl td{padding:3.5px 2px!important;font-size:9px!important;color:#000!important;border:1px solid #000!important;white-space:normal!important}
      .p3-inp{border:none!important;background:transparent!important;font-size:9.5px!important;font-weight:700!important;color:#000!important;padding:0!important;width:100%!important}
      .sum-grid{min-width:0!important;width:100%!important}
    </style></head><body>${page.outerHTML}</body></html>`);
  doc.close();
  setTimeout(() => { iframe.contentWindow.focus(); iframe.contentWindow.print(); }, 400);
}
function printNewPatrak4() { if(!isCenterPaid(centerCode)){ openPayModal(); return; }
  const page = document.querySelector('.new-p4-page');
  if (!page) { alert('પહેલા પત્રક4 (1 page) ટેબ ખોલો.'); return; }

  let oldFrame = document.getElementById('awcPrintFrame');
  if (oldFrame) oldFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'awcPrintFrame';
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);

  const styles = Array.from(document.querySelectorAll('link[href="style.css"], style')).map(s => s.outerHTML).join('\n');
  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`<!DOCTYPE html><html lang="gu"><head><meta charset="UTF-8"><title>પત્રક4 (1 page)</title>${styles}
    <style>
      @page { size: A3 landscape; margin: 4mm; }
      html,body{margin:0!important;padding:0!important;background:#fff!important;color:#000!important}
      .awc-page{width:100%!important;height:286mm!important;max-height:286mm!important;overflow:hidden!important;margin:0!important;padding:6px!important;border:2px solid #000!important;display:flex!important;flex-direction:column!important;justify-content:space-between!important}
      .awc-scroll{overflow:visible!important}
      .awc-tbl{width:100%!important;min-width:0!important;border-collapse:collapse!important}
      .awc-tbl th,.awc-tbl td{padding:3px 2px!important;font-size:8.6px!important;line-height:1.15!important;color:#000!important;border:1px solid #000!important;white-space:normal!important}
      .awc-hdr{padding-bottom:4px!important;margin-bottom:4px!important}
      .awc-sign{margin-top:8px!important;font-size:12px!important;color:#000!important}
    </style></head><body>${page.outerHTML}</body></html>`);
  doc.close();
  setTimeout(() => { iframe.contentWindow.focus(); iframe.contentWindow.print(); }, 400);
}

if('serviceWorker' in navigator){ navigator.serviceWorker.register('sw.js').catch(()=>{}); }

// ફૂટર પર ફટાફટ 5 વાર ક્લિક કરવાથી Admin Panel ખૂલશે
(function () {
  let _adminTapCount = 0;
  let _adminTapTimer = null;

  document.addEventListener("DOMContentLoaded", function () {
    const footerEl = document.querySelector(".footer");
    if (!footerEl) return;

    footerEl.addEventListener("click", function (e) {
      // ઇમેઇલ લિંક પર ક્લિક થાય તો કાઉન્ટ ન થાય
      if (e.target.closest("a")) return;

      _adminTapCount++;
      clearTimeout(_adminTapTimer);

      if (_adminTapCount >= 5) {
        _adminTapCount = 0;
        const adminBtn = document.querySelector('#nav button[data-tab="4"]');
        if (adminBtn) {
          adminBtn.style.display = ""; // ફક્ત તમારા માટે બટન દેખાશે (જો જરૂર હોય તો)
          adminBtn.click();            // અને સીધું Admin ટેબ ખૂલી જશે
        }
      } else {
        // 2 સેકન્ડમાં 5 વાર ક્લિક ન થાય તો કાઉન્ટ ઝીરો થઈ જશે
        _adminTapTimer = setTimeout(function () {
          _adminTapCount = 0;
        }, 2000);
      }
    });
  });
})();
