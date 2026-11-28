/* 합동 비서실 — 실시간 공유 오피스
   Firebase Realtime Database + 순수 DOM 렌더링 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getDatabase, ref, onValue, get, set, update, push, remove, onDisconnect, off
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyCCt42d8fM-R-shx1jNmB2MxUvOrGb45TU",
  authDomain: "pickle-office-deff0.firebaseapp.com",
  databaseURL: "https://pickle-office-deff0-default-rtdb.firebaseio.com",
  projectId: "pickle-office-deff0",
  storageBucket: "pickle-office-deff0.firebasestorage.app",
  messagingSenderId: "378331309084",
  appId: "1:378331309084:web:9337a0de2ab9784bf1ebd9"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const OFFICE = "offices/main";
/* PIN은 코드·DB에 원문으로 두지 않습니다. 화면에서 받은 PIN을 SHA-256 해시로만 저장·비교합니다.
   PIN_SALT는 해시 도메인 분리용 상수이며, PIN 원문은 어디에도 남기지 않습니다. */
const PIN_SALT = "pickle-office-v1:";
const PIN_MIN_LEN = 4;
const PROFILE_KEY = "pickle-office-profile";   // 이름·자음·색상만 기억 (PIN은 저장하지 않음)

const INITIALS = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const COLORS = ["#4f7cf7", "#7c5cff", "#0ea5a4", "#f59e0b", "#ef4444", "#ec4899", "#22c55e", "#64748b"];

const STATUS = {
  idle:    { key: "idle",    label: "대기 중", dot: "idle",    solid: "#64748b" },
  work:    { key: "work",    label: "작업 중", dot: "work",    solid: "#2f6df6" },
  meeting: { key: "meeting", label: "회의 중", dot: "meeting", solid: "#8250df" },
  rest:    { key: "rest",    label: "휴식 중", dot: "break",   solid: "#12a37a" }
};
const ZONES = {
  seats:   { name: "좌석 구역", icon: "🪑" },
  meeting: { name: "회의실",   icon: "💬" },
  work:    { name: "작업실",   icon: "🛠️" },
  lounge:  { name: "공용 라운지", icon: "☕" }
};
const TASK_COLS = [
  { key: "todo",  label: "요청됨" },
  { key: "doing", label: "진행 중" },
  { key: "done",  label: "완료됨" }
];
/* 연동 AI 멤버 — 실시간 접속자가 아니라 늘 자리를 지키는 고정 멤버.
   정적 공개 페이지이므로 폴더 ID·이메일 같은 개인정보는 두지 않고,
   Firebase RTDB 상태(선택)만 받아 마지막 작업을 보여 줍니다. */
const AI_MEMBERS = {
  gemini: {
    key: "gemini",
    id: "ai:gemini",
    name: "Gemini",
    emoji: "✨",
    badge: "AI 브리지 · Drive 연동",
    role: "Deep Research · 장문 분석 · 영어 예습",
    idleState: "상시 대기 (Drive 경유)",
    color: "#7c5cff"
  }
};

const ON_MS = 120000;          // 이 시간 안에 heartbeat가 있으면 접속 중
const STALE_MS = 10 * 60 * 1000;

const state = {
  me: null,                   // { id, name, initial, color, status, message, zone }
  presence: {},
  meta: {},
  agendas: {},
  activeAgenda: null,
  chat: {},
  votes: {},
  pins: {},
  tasks: {},
  notes: {},
  members: {},
  view: "map",
  connected: false,
  roomId: null, chatOff: null, voteOff: null, pinOff: null,
  lastChatLen: 0
};

/* ---------------- 유틸 ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k === "style") node.setAttribute("style", v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  return node;
}

function timeStr(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function dateStr(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
function dayKey(ts) { return new Date(ts).toDateString(); }

let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2400);
}

function statusOf(key) { return STATUS[key] || STATUS.idle; }

function escInitial(v) {
  return INITIALS.includes(v) ? v : (String(v || "").trim().slice(0, 1) || "ㅎ");
}
function safeColor(v) { return COLORS.includes(v) ? v : COLORS[0]; }

/* ---------------- PIN 해시 (Web Crypto) ---------------- */
function hasWebCrypto() {
  return !!(window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === "function");
}

async function hashPin(pin) {
  const bytes = new TextEncoder().encode(PIN_SALT + String(pin));
  const buf = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------------- 테마 ---------------- */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = $("#theme-btn");
  if (btn) btn.textContent = theme === "dark" ? "☀️" : "🌙";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#0d1119" : "#4f7cf7");
  try { localStorage.setItem("pickle-office-theme", theme); } catch (e) {}
}
applyTheme(document.documentElement.getAttribute("data-theme") || "light");

/* ---------------- 모달 ---------------- */
let modalClose = null;
function openModal({ title, body, actions = [], onClose = null }) {
  const root = $("#modal-root");
  const card = $(".modal-card", root);
  const bodyEl = $("#modal-body");
  const footEl = $("#modal-foot");
  $("#modal-title").textContent = title;
  bodyEl.replaceChildren();
  for (const node of [].concat(body)) {
    if (node) bodyEl.appendChild(typeof node === "string" ? document.createTextNode(node) : node);
  }
  footEl.replaceChildren();
  const close = () => {
    root.hidden = true;
    document.removeEventListener("keydown", onKey);
    if (onClose) onClose();
    modalClose = null;
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  modalClose = close;
  for (const a of actions) {
    footEl.appendChild(el("button", {
      class: `btn ${a.kind === "primary" ? "primary" : a.kind === "danger" ? "danger" : a.kind === "ghost" ? "ghost" : ""}`,
      type: "button",
      text: a.label,
      onclick: () => { const r = a.onClick ? a.onClick(close) : undefined; if (r !== false) close(); }
    }));
  }
  root.hidden = false;
  document.addEventListener("keydown", onKey);
  const firstInput = bodyEl.querySelector("input, textarea, select");
  if (firstInput) setTimeout(() => firstInput.focus(), 30);
  card.scrollTop = 0;
  return close;
}

$("#modal-root").addEventListener("click", (e) => {
  if (e.target.dataset && e.target.dataset.close === "1" && modalClose) modalClose();
});

function confirmDialog(title, message, okLabel = "삭제", danger = true) {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title,
      body: el("p", { class: "form-hint", text: message }),
      actions: [
        { label: "취소", kind: "ghost", onClick: () => { answered = true; resolve(false); } },
        { label: okLabel, kind: danger ? "danger" : "primary", onClick: () => { answered = true; resolve(true); } }
      ],
      onClose: () => { if (!answered) resolve(false); }
    });
  });
}

function field(labelText, inputNode, hint) {
  return el("div", { class: "form-row" }, [
    el("label", { text: labelText, for: inputNode.id || undefined }),
    inputNode,
    hint ? el("span", { class: "form-hint", text: hint }) : null
  ]);
}

/* ---------------- 입장 화면 ---------------- */
let gateMode = "join";   // join: 기존 PIN 확인 · setup: 새 PIN 정하기(첫 설정)

const gate = {
  name: $("#gate-name"),
  initials: $("#gate-initials"),
  colors: $("#gate-colors"),
  pin: $("#gate-pin"),
  pinLabel: $("#gate-pin-label"),
  pinHint: $("#gate-pin-hint"),
  pin2: $("#gate-pin2"),
  pin2Field: $("#gate-pin2-field"),
  error: $("#gate-error"),
  submit: $("#gate-submit"),
  status: $("#gate-status"),
  mark: $("#gate-mark-letter"),
  initial: "ㅎ",
  color: COLORS[0]
};

function gateSubmitLabel() { return gateMode === "setup" ? "PIN 정하고 입장" : "입장하기"; }

function setGateMode(mode) {
  gateMode = mode === "setup" ? "setup" : "join";
  const setup = gateMode === "setup";
  if (gate.pin2Field) gate.pin2Field.hidden = !setup;
  if (gate.pin2 && !setup) gate.pin2.value = "";
  if (gate.pinLabel) gate.pinLabel.textContent = setup ? "새 PIN 정하기" : "방 입장 PIN";
  if (gate.pin) {
    gate.pin.placeholder = setup ? "새 PIN (4자리 이상)" : "오피스 PIN 4자리";
    gate.pin.setAttribute("autocomplete", setup ? "new-password" : "off");
  }
  if (gate.pinHint) {
    gate.pinHint.textContent = setup
      ? "처음 여는 비서실입니다. 함께 쓸 PIN(4자리 이상)을 정하면 이후 이 PIN으로 입장합니다. PIN은 해시로만 저장됩니다."
      : "비서실에서 정한 PIN을 입력하세요. 이름·자음·색상은 이 브라우저에 기억되며, PIN은 저장되지 않습니다.";
  }
  if (gate.submit && !gate.submit.disabled) gate.submit.textContent = gateSubmitLabel();
}

/* ---------------- 입장 정보 기억 (이름·자음·색상, PIN 제외) ---------------- */
function loadProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return null;
    return {
      name: typeof p.name === "string" ? p.name.trim().slice(0, 16) : "",
      initial: INITIALS.includes(p.initial) ? p.initial : null,
      color: COLORS.includes(p.color) ? p.color : null
    };
  } catch (e) { return null; }
}

function saveProfile() {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({
      name: gate.name.value.trim().slice(0, 16),
      initial: escInitial(gate.initial),
      color: safeColor(gate.color)
    }));
  } catch (e) {}
}

function paintGateMark() {
  if (!gate.mark) return;
  gate.mark.textContent = gate.initial;
  const box = gate.mark.parentElement;
  if (box) box.style.background = `linear-gradient(145deg, ${gate.color}, color-mix(in srgb, ${gate.color} 55%, #6d3ff0))`;
}

/* 저장된 값 복원 — 없거나 깨진 값이면 기본값(ㅎ · COLORS[0]) 그대로 */
(function restoreProfile() {
  const p = loadProfile();
  if (!p) return;
  if (p.name) gate.name.value = p.name;
  if (p.initial) gate.initial = p.initial;
  if (p.color) gate.color = p.color;
})();

function buildGate() {
  for (const ini of INITIALS) {
    gate.initials.appendChild(el("button", {
      class: "initial-chip" + (ini === gate.initial ? " selected" : ""),
      type: "button",
      role: "radio",
      "aria-checked": ini === gate.initial ? "true" : "false",
      text: ini,
      dataset: { ini },
      onclick: () => {
        gate.initial = ini;
        $$(".initial-chip", gate.initials).forEach((b) => {
          const on = b.dataset.ini === ini;
          b.classList.toggle("selected", on);
          b.setAttribute("aria-checked", on ? "true" : "false");
        });
        paintGateMark();
        saveProfile();
      }
    }));
  }
  for (const c of COLORS) {
    gate.colors.appendChild(el("button", {
      class: "swatch" + (c === gate.color ? " selected" : ""),
      type: "button",
      role: "radio",
      "aria-checked": c === gate.color ? "true" : "false",
      "aria-label": "색상 " + c,
      style: `background:${c}`,
      dataset: { color: c },
      onclick: () => {
        gate.color = c;
        $$(".swatch", gate.colors).forEach((b) => {
          const on = b.dataset.color === c;
          b.classList.toggle("selected", on);
          b.setAttribute("aria-checked", on ? "true" : "false");
        });
        paintGateMark();
        saveProfile();
      }
    }));
  }
}
buildGate();
paintGateMark();

function gateError(msg) {
  gate.error.textContent = msg;
  gate.error.hidden = !msg;
}

function setGateStatus(text) { gate.status.textContent = text; }

/* PIN 초기 확인 — 처음 여는 오피스면 '새 PIN 정하기' 모드로, 예전 평문 PIN이 남아 있으면 해시로 이전합니다. */
async function ensureOffice() {
  if (!hasWebCrypto()) {
    setGateStatus("이 브라우저에서는 보안 PIN 확인(Web Crypto)을 쓸 수 없습니다. 최신 브라우저로 열어 주세요.");
    gate.submit.disabled = true;
    return;
  }
  try {
    const snap = await get(ref(db, `${OFFICE}/meta`));
    const meta = snap.val() || {};
    if (meta.pinHash) {
      setGateMode("join");
      setGateStatus("오피스 연결됨 · PIN을 입력해 입장하세요.");
    } else if (meta.pin) {
      /* 예전 평문 meta/pin → SHA-256 해시 1회 이전. PIN 값은 그대로 유지되므로 잠길 위험이 없습니다. */
      const pinHash = await hashPin(String(meta.pin));
      await update(ref(db, `${OFFICE}/meta`), {
        pinHash, pin: null,
        pinUpdatedAt: Number(meta.updatedAt || meta.createdAt || Date.now()),
        updatedAt: Date.now()
      });
      setGateMode("join");
      setGateStatus("오피스 연결됨 · PIN을 입력해 입장하세요.");
    } else {
      setGateMode("setup");
      setGateStatus("처음 여는 비서실입니다. 함께 쓸 새 PIN을 정해 주세요.");
    }
    gate.submit.disabled = false;
  } catch (err) {
    setGateStatus("오피스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    gate.submit.disabled = true;
  }
}

let failCount = 0;
let gateCooldown = false;

function gateBusy(on) {
  gate.submit.textContent = on ? "확인 중…" : gateSubmitLabel();
  gate.submit.disabled = on ? true : gateCooldown;
}

function gateFail(msg) {
  failCount += 1;
  gateError(msg);
  gate.pin.select();
  if (failCount >= 5) {
    gateCooldown = true;
    gateError("입력 횟수가 많습니다. 10초 후에 다시 시도해 주세요.");
    gate.submit.disabled = true;
    setTimeout(() => { gateCooldown = false; failCount = 0; gate.submit.disabled = false; }, 10000);
  }
}

async function tryJoin(e) {
  if (e) e.preventDefault();
  if (gateCooldown) return;
  gateError("");
  const name = gate.name.value.trim();
  const pin = gate.pin.value.trim();
  if (!name) { gateError("피클 이름을 입력해 주세요."); gate.name.focus(); return; }
  if (name.length > 16) { gateError("이름은 16자까지 가능합니다."); return; }
  if (!pin) { gateError(gateMode === "setup" ? "새 PIN을 입력해 주세요." : "방 입장 PIN을 입력해 주세요."); gate.pin.focus(); return; }
  if (gateMode === "setup") {
    if (pin.length < PIN_MIN_LEN) { gateError(`PIN은 ${PIN_MIN_LEN}자리 이상으로 정해 주세요.`); gate.pin.focus(); return; }
    if (pin !== gate.pin2.value.trim()) { gateError("확인용 PIN이 서로 다릅니다. 다시 입력해 주세요."); gate.pin2.focus(); return; }
  }
  if (!hasWebCrypto()) { gateError("이 브라우저에서는 보안 PIN 확인을 쓸 수 없습니다. 최신 브라우저로 열어 주세요."); return; }

  gateBusy(true);
  try {
    const snap = await get(ref(db, `${OFFICE}/meta/pinHash`));
    const stored = snap.val() ? String(snap.val()) : "";
    const hashed = await hashPin(pin);

    if (!stored) {
      /* 아직 PIN이 없는 오피스 — 지금 입력한 PIN으로 첫 설정 */
      if (gateMode !== "setup") {
        setGateMode("setup");
        gateError("아직 정해진 PIN이 없습니다. 새 PIN을 정해 주세요.");
        return;
      }
      await update(ref(db, `${OFFICE}/meta`), {
        pinHash: hashed, pin: null, pinUpdatedAt: Date.now(), updatedAt: Date.now()
      });
      setGateMode("join");
      await enterOffice(name);
      return;
    }

    if (gateMode === "setup") {
      setGateMode("join");
      gateError("다른 참여자가 먼저 PIN을 정했습니다. 그 PIN으로 입장해 주세요.");
      return;
    }
    if (hashed !== stored) {
      gateFail("PIN이 맞지 않습니다. 비서실에서 안내받은 PIN을 확인해 주세요.");
      return;
    }
    await enterOffice(name);
  } catch (err) {
    gateError("입장 처리 중 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.");
  } finally {
    gateBusy(false);
  }
}

$("#gate-form").addEventListener("submit", tryJoin);
gate.name.addEventListener("change", saveProfile);

function clientId() {
  let id = sessionStorage.getItem("pickle-office-cid");
  if (!id) {
    id = "c_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    sessionStorage.setItem("pickle-office-cid", id);
  }
  return id;
}

async function enterOffice(name) {
  saveProfile();
  const id = clientId();
  const saved = JSON.parse(sessionStorage.getItem("pickle-office-me") || "null");
  const me = {
    id,
    name,
    initial: gate.initial,
    color: gate.color,
    status: (saved && saved.status) || "idle",
    message: (saved && typeof saved.message === "string") ? saved.message : "",
    zone: (saved && ZONES[saved.zone]) ? saved.zone : "seats"
  };
  state.me = me;
  sessionStorage.setItem("pickle-office-me", JSON.stringify(me));

  const presRef = ref(db, `${OFFICE}/presence/${id}`);
  await set(presRef, {
    name, initial: me.initial, color: me.color, status: me.status,
    message: me.message, zone: me.zone, joinedAt: Date.now(), lastSeen: Date.now()
  });
  onDisconnect(presRef).remove();
  window.addEventListener("pagehide", () => { try { remove(presRef); } catch (e) {} });

  $("#gate").hidden = true;
  $("#app").hidden = false;
  syncMeBar();
  setView(state.view);
  startHeartbeat();
  toast(`${name} 님, 비서실에 입장했습니다.`);
}

/* ---------------- 실시간 구독 ---------------- */
function subscribeAll() {
  onValue(ref(db, ".info/connected"), (snap) => {
    state.connected = !!snap.val();
    const badge = $("#online-badge");
    badge.classList.toggle("offline", !state.connected);
    if (state.connected && state.me) {
      const presRef = ref(db, `${OFFICE}/presence/${state.me.id}`);
      onDisconnect(presRef).remove();
    }
  });

  onValue(ref(db, `${OFFICE}/presence`), (snap) => {
    state.presence = snap.val() || {};
    renderPresence();
  });
  onValue(ref(db, `${OFFICE}/meta`), (snap) => {
    state.meta = snap.val() || {};
  });
  onValue(ref(db, `${OFFICE}/agendas`), (snap) => {
    state.agendas = snap.val() || {};
    const ids = Object.keys(state.agendas).sort((a, b) => (state.agendas[a].createdAt || 0) - (state.agendas[b].createdAt || 0));
    if (!state.activeAgenda || !ids.includes(state.activeAgenda)) {
      const remembered = sessionStorage.getItem("pickle-office-agenda");
      state.activeAgenda = (remembered && ids.includes(remembered)) ? remembered : (ids[0] || null);
    }
    if (state.activeAgenda) subscribeRoom(state.activeAgenda);
    else { state.roomId = null; state.chat = {}; state.votes = {}; state.pins = {}; }
    renderAgendas();
    renderChat();
    renderVotes();
    renderPins();
  });
  onValue(ref(db, `${OFFICE}/tasks`), (snap) => {
    state.tasks = snap.val() || {};
    renderKanban();
  });
  onValue(ref(db, `${OFFICE}/notes`), (snap) => {
    state.notes = snap.val() || {};
    renderNotes();
  });
  onValue(ref(db, `${OFFICE}/members`), (snap) => {
    state.members = snap.val() || {};
    renderAiMembers();
  });

  setInterval(cleanStale, 90000);
}

function subscribeRoom(aid) {
  if (state.roomId === aid) return;
  state.roomId = aid;
  if (state.chatOff) { off(state.chatOff); state.chatOff = null; }
  if (state.voteOff) { off(state.voteOff); state.voteOff = null; }
  if (state.pinOff) { off(state.pinOff); state.pinOff = null; }
  state.chat = {}; state.votes = {}; state.pins = {};

  state.chatOff = ref(db, `${OFFICE}/rooms/${aid}/chat`);
  onValue(state.chatOff, (snap) => {
    state.chat = snap.val() || {};
    renderChat(true);
  });
  state.voteOff = ref(db, `${OFFICE}/rooms/${aid}/votes`);
  onValue(state.voteOff, (snap) => {
    state.votes = snap.val() || {};
    renderVotes();
  });
  state.pinOff = ref(db, `${OFFICE}/rooms/${aid}/pins`);
  onValue(state.pinOff, (snap) => {
    state.pins = snap.val() || {};
    renderPins();
  });
}

/* ---------------- 접속/상태 ---------------- */
function onlinePresence() {
  const now = Date.now();
  return Object.entries(state.presence)
    .filter(([, p]) => p && (now - (p.lastSeen || 0) < ON_MS))
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
}

function startHeartbeat() {
  setInterval(() => {
    if (!state.me) return;
    update(ref(db, `${OFFICE}/presence/${state.me.id}`), { lastSeen: Date.now() }).catch(() => {});
  }, 25000);
}

function cleanStale() {
  const now = Date.now();
  for (const [id, p] of Object.entries(state.presence)) {
    if (!p || (state.me && id === state.me.id)) continue;
    if (now - (p.lastSeen || 0) > STALE_MS) remove(ref(db, `${OFFICE}/presence/${id}`)).catch(() => {});
  }
}

function myPresence() {
  return state.me ? (state.presence[state.me.id] || state.me) : null;
}

function syncMeBar() {
  const me = state.me;
  if (!me) return;
  const cur = myPresence();
  const st = statusOf(cur.status);
  $("#me-name").textContent = me.name;
  $("#me-status").textContent = st.label + (cur.message ? " · " + cur.message : "");
  const av = $("#me-avatar");
  av.textContent = me.initial;
  av.style.background = me.color;
}

function renderPresence() {
  const list = onlinePresence();
  $("#online-count").textContent = String(list.length);
  $("#me-btn").title = "내 상태 변경";
  syncMeBar();

  const byZone = { seats: [], meeting: [], work: [], lounge: [] };
  for (const p of list) {
    const z = ZONES[p.zone] ? p.zone : "seats";
    byZone[z].push(p);
  }

  for (const zone of Object.keys(ZONES)) {
    const body = document.querySelector(`[data-body="${zone}"]`);
    if (!body) continue;
    body.replaceChildren();
    const items = byZone[zone];
    const cntEl = document.querySelector(`[data-count="${zone}"]`);
    if (cntEl) cntEl.textContent = String(items.length);
    if (!items.length) {
      body.appendChild(el("span", { class: "zone-empty", text: "비어 있음" }));
      continue;
    }
    for (const p of items) {
      const st = statusOf(p.status);
      const mine = state.me && p.id === state.me.id;
      const bubbleText = (p.message && String(p.message).trim()) ? String(p.message).trim() : st.label;
      const av = el("button", {
        class: "avatar" + (mine ? " mine" : ""),
        type: "button",
        title: `${p.name} · ${st.label}${p.message ? " · " + p.message : ""}`,
        onclick: (ev) => { ev.stopPropagation(); openPerson(p); },
        onkeydown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); openPerson(p); } }
      }, [
        el("span", { class: "face", style: `background:${safeColor(p.color)}` }, [
          document.createTextNode(String(p.initial || "ㅎ")),
          el("i", { class: `status-dot ${st.dot}` })
        ]),
        el("span", { class: "nm", text: p.name || "이름 없음" }),
        el("span", {
          class: "bubble" + (p.message ? "" : " solid"),
          style: p.message ? "" : `background:${st.solid};opacity:.92`,
          text: bubbleText
        })
      ]);
      body.appendChild(av);
    }
  }

  const zoneEls = $$(".zone");
  for (const z of zoneEls) {
    const mine = state.me && myPresence() && (myPresence().zone || "seats") === z.dataset.zone;
    z.classList.toggle("current", !!mine);
  }

  renderRoster(list);
}

/* ---------------- 연동 AI 멤버 ---------------- */
function aiInfo(key = "gemini") {
  const raw = state.members ? state.members[key] : null;
  const m = raw && typeof raw === "object" ? raw : null;
  const idle = AI_MEMBERS[key].idleState;
  const lastTitle = m && typeof m.lastTitle === "string" ? m.lastTitle.trim().slice(0, 80) : "";
  const rawTs = m ? Number(m.lastAt || m.updatedAt || 0) : 0;
  const lastTs = rawTs > 0 ? rawTs : 0;
  const stateText = m && typeof m.state === "string" && m.state.trim() ? m.state.trim().slice(0, 40) : idle;
  return { lastTitle, lastTs, stateText, busy: !!(m && m.busy) };
}

function renderAiMembers() {
  const info = aiInfo();
  const stateEl = $("#ai-gemini-state");
  if (stateEl) stateEl.textContent = info.stateText;
  const card = $("#ai-gemini");
  if (card) card.classList.toggle("busy", info.busy);
  const lastEl = $("#ai-gemini-last");
  if (!lastEl) return;
  if (info.lastTitle) {
    const when = info.lastTs ? ` (${dateStr(info.lastTs)} ${timeStr(info.lastTs)})` : "";
    lastEl.textContent = `최근 작업 · ${info.lastTitle}${when}`;
    lastEl.hidden = false;
  } else {
    lastEl.textContent = "";
    lastEl.hidden = true;
  }
}

function openAiMember() {
  const def = AI_MEMBERS.gemini;
  const info = aiInfo();
  const row = (k, v) => el("div", { class: "kv-row" }, [el("span", { class: "k", text: k }), el("span", { class: "v", text: v })]);
  const last = info.lastTitle
    ? `${info.lastTitle}${info.lastTs ? ` · ${dateStr(info.lastTs)} ${timeStr(info.lastTs)}` : ""}`
    : "—";
  openModal({
    title: "연동 AI 멤버",
    body: el("div", { class: "modal-body" }, [
      el("div", { class: "detail" }, [
        el("span", { class: `detail-face ai`, text: def.emoji }),
        el("div", {}, [
          el("div", { class: "detail-name", text: def.name }),
          el("div", { class: "detail-status" }, [el("i", { class: "status-dot ai" }), document.createTextNode(info.stateText)])
        ])
      ]),
      el("div", { class: "detail-message", text: def.role }),
      el("div", { class: "kv" }, [
        row("구분", def.badge),
        row("연결", "Google Drive 경유 (비공개 폴더)"),
        row("최근 작업", last),
        row("작업실", "작업 추가에서 담당으로 선택")
      ]),
      el("p", { class: "form-hint", text: "접속 인원에는 포함되지 않습니다. 결과물은 작업실 보드에 담당 Gemini로 올립니다." })
    ]),
    actions: [{ label: "닫기", kind: "ghost" }]
  });
}

function renderRoster(list) {
  const box = $("#roster");
  box.replaceChildren();
  $("#roster-count").textContent = `${list.length}명`;
  if (!list.length) {
    box.appendChild(el("p", { class: "roster-empty", text: "아직 아무도 없습니다." }));
    return;
  }
  for (const p of list) {
    const st = statusOf(p.status);
    const mine = state.me && p.id === state.me.id;
    box.appendChild(el("button", {
      class: "roster-item", type: "button",
      onclick: () => openPerson(p)
    }, [
      el("span", { class: "roster-face", style: `background:${safeColor(p.color)}`, text: String(p.initial || "ㅎ") }),
      el("span", { class: "roster-info" }, [
        el("span", { class: "roster-name" }, [
          el("span", { class: "t", text: p.name || "이름 없음" }),
          mine ? el("span", { class: "me-tag", text: "나" }) : null
        ]),
        el("span", { class: "roster-sub", text: `${st.label} · ${ZONES[p.zone] ? ZONES[p.zone].name : "좌석 구역"}` })
      ]),
      el("i", { class: `status-dot ${st.dot}` })
    ]));
  }
}

function openPerson(p) {
  const st = statusOf(p.status);
  const mine = state.me && p.id === state.me.id;
  const body = el("div", { class: "modal-body" }, [
    el("div", { class: "detail" }, [
      el("span", { class: "detail-face", style: `background:${safeColor(p.color)}`, text: String(p.initial || "ㅎ") }),
      el("div", {}, [
        el("div", { class: "detail-name", text: p.name || "이름 없음" }),
        el("div", { class: "detail-status" }, [el("i", { class: `status-dot ${st.dot}` }), document.createTextNode(st.label)])
      ])
    ]),
    el("div", { class: "detail-message", text: (p.message && String(p.message).trim()) || "상태 메시지가 없습니다." }),
    el("div", { class: "kv" }, [
      el("div", { class: "kv-row" }, [el("span", { class: "k", text: "위치" }), el("span", { class: "v", text: ZONES[p.zone] ? ZONES[p.zone].name : "좌석 구역" })]),
      el("div", { class: "kv-row" }, [el("span", { class: "k", text: "입장" }), el("span", { class: "v", text: p.joinedAt ? `${dateStr(p.joinedAt)} ${timeStr(p.joinedAt)}` : "—" })]),
      el("div", { class: "kv-row" }, [el("span", { class: "k", text: "최근 활동" }), el("span", { class: "v", text: p.lastSeen ? timeStr(p.lastSeen) : "—" })])
    ])
  ]);
  const actions = mine
    ? [{ label: "내 상태 변경", kind: "primary", onClick: () => { setTimeout(openStatusModal, 10); } }]
    : [{ label: "같은 구역으로 가기", kind: "primary", onClick: () => { moveTo(ZONES[p.zone] ? p.zone : "seats"); } }];
  actions.push({ label: "닫기", kind: "ghost" });
  openModal({ title: mine ? "내 상태" : "피클 정보", body, actions });
}

function moveTo(zone) {
  if (!state.me) return;
  if (!ZONES[zone]) zone = "seats";
  const cur = myPresence() || state.me;
  update(ref(db, `${OFFICE}/presence/${state.me.id}`), {
    name: state.me.name, initial: state.me.initial, color: state.me.color,
    status: cur.status || "idle", message: cur.message || "", zone, lastSeen: Date.now()
  })
    .then(() => {
      state.me.zone = zone;
      sessionStorage.setItem("pickle-office-me", JSON.stringify(state.me));
      toast(`${ZONES[zone].name}으로 이동했습니다.`);
      if (zone === "meeting" || zone === "work") setView(zone);
    })
    .catch(() => toast("이동하지 못했습니다. 다시 시도해 주세요."));
}

function openStatusModal() {
  const cur = myPresence();
  let status = cur.status || "idle";
  const msgInput = el("input", { type: "text", maxlength: "60", value: cur.message || "", placeholder: "예: 화요일 보고서 정리 중 (한 줄 상태 메시지)" });
  const chips = el("div", { class: "status-chips" });
  const draw = () => {
    chips.replaceChildren();
    for (const s of Object.values(STATUS)) {
      chips.appendChild(el("button", {
        class: "status-chip" + (s.key === status ? " selected" : ""),
        type: "button",
        onclick: () => { status = s.key; draw(); }
      }, [el("i", { class: `status-dot ${s.dot}` }), document.createTextNode(s.label)]));
    }
  };
  draw();
  openModal({
    title: "내 상태 변경",
    body: [el("div", { class: "form-row" }, [el("span", { class: "lbl", text: "상태" }), chips]), field("한 줄 상태 메시지", msgInput)],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "저장", kind: "primary", onClick: (close) => {
          const message = msgInput.value.trim().slice(0, 60);
          update(ref(db, `${OFFICE}/presence/${state.me.id}`), { status, message, lastSeen: Date.now() })
            .then(() => {
              Object.assign(state.me, { status, message });
              sessionStorage.setItem("pickle-office-me", JSON.stringify(state.me));
              syncMeBar();
              toast("상태를 변경했습니다.");
            })
            .catch(() => toast("저장하지 못했습니다."));
          close();
        }
      }
    ]
  });
}

function openPinModal() {
  const curInput = el("input", { type: "password", inputmode: "numeric", maxlength: "8", placeholder: "현재 PIN", autocomplete: "off" });
  const newInput = el("input", { type: "password", inputmode: "numeric", maxlength: "8", placeholder: "새 PIN (4자리 이상)", autocomplete: "new-password" });
  const err = el("p", { class: "form-error", hidden: true });
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };

  const changePin = async (close) => {
    const cur = curInput.value.trim();
    const next = newInput.value.trim();
    if (!next || next.length < PIN_MIN_LEN) { fail(`새 PIN은 ${PIN_MIN_LEN}자리 이상으로 정해 주세요.`); return; }
    if (!hasWebCrypto()) { fail("이 브라우저에서는 보안 PIN 저장을 쓸 수 없습니다."); return; }
    try {
      const snap = await get(ref(db, `${OFFICE}/meta`));
      const meta = snap.val() || {};
      if (meta.pinHash) {
        if ((await hashPin(cur)) !== String(meta.pinHash)) { fail("현재 PIN이 맞지 않습니다."); return; }
      } else if (meta.pin) {
        if (cur !== String(meta.pin)) { fail("현재 PIN이 맞지 않습니다."); return; }
      }
      const pinHash = await hashPin(next);
      await update(ref(db, `${OFFICE}/meta`), {
        pinHash, pin: null, pinUpdatedAt: Date.now(),
        updatedAt: Date.now(), updatedBy: state.me.name
      });
      toast("입장 PIN을 변경했습니다.");
      close();
    } catch (e) {
      fail("PIN을 변경하지 못했습니다.");
    }
  };

  openModal({
    title: "입장 PIN 변경",
    body: [
      el("p", { class: "form-hint", text: "비서실에 함께 쓰는 PIN입니다. 바꾸면 이후 입장하는 피클은 새 PIN이 필요합니다. PIN은 SHA-256 해시로만 저장되어 화면·DB에 원문이 남지 않습니다." }),
      field("현재 PIN", curInput),
      field("새 PIN", newInput),
      err
    ],
    actions: [
      { label: "취소", kind: "ghost" },
      { label: "변경", kind: "primary", onClick: (close) => { changePin(close); return false; } }
    ]
  });
}

async function leaveOffice() {
  const ok = await confirmDialog("비서실 나가기", "접속 목록에서 사라지고 입장 화면으로 돌아갑니다.", "나가기");
  if (!ok) return;
  try { await remove(ref(db, `${OFFICE}/presence/${state.me.id}`)); } catch (e) {}
  sessionStorage.removeItem("pickle-office-cid");
  sessionStorage.removeItem("pickle-office-me");
  location.reload();
}

/* ---------------- 뷰 전환 ---------------- */
function setView(view) {
  if (!["map", "meeting", "work"].includes(view)) view = "map";
  state.view = view;
  for (const sec of $$(".view")) sec.hidden = sec.dataset.view !== view;
  for (const tab of $$(".tab")) {
    const on = tab.dataset.view === view;
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-selected", on ? "true" : "false");
  }
}

/* ---------------- 안건 ---------------- */
function renderAgendas() {
  const box = $("#agenda-list");
  box.replaceChildren();
  const ids = Object.keys(state.agendas).sort((a, b) => (state.agendas[a].createdAt || 0) - (state.agendas[b].createdAt || 0));
  $("#agenda-hint").hidden = ids.length > 0;
  $("#chat-hint").hidden = !!state.activeAgenda;
  if (!ids.length) {
    $("#tab-meeting-count").hidden = true;
    return;
  }
  for (const id of ids) {
    const a = state.agendas[id];
    const active = id === state.activeAgenda;
    const item = el("div", {
      class: "agenda-item" + (active ? " active" : ""),
      role: "button", tabindex: "0",
      onclick: () => selectAgenda(id),
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectAgenda(id); } }
    }, [
      el("i", { class: "dot-live" }),
      el("span", { class: "agenda-body" }, [
        el("span", { class: "agenda-title", text: a.title || "안건" }),
        el("span", { class: "agenda-sub", text: a.createdBy ? `${a.createdBy} · ${timeStr(a.createdAt)}` : "" })
      ]),
      el("button", {
        class: "agenda-del", type: "button", title: "안건 삭제", text: "✕",
        onclick: async (ev) => {
          ev.stopPropagation();
          const ok = await confirmDialog("안건 삭제", `"${a.title}" 안건과 그 안의 대화·투표·결론이 함께 삭제됩니다.`, "삭제");
          if (!ok) return;
          await remove(ref(db, `${OFFICE}/rooms/${id}`)).catch(() => {});
          await remove(ref(db, `${OFFICE}/agendas/${id}`)).catch(() => {});
          if (state.activeAgenda === id) {
            state.activeAgenda = null;
            state.roomId = null;
            state.chat = {}; state.votes = {}; state.pins = {};
            sessionStorage.removeItem("pickle-office-agenda");
          }
          toast("안건을 삭제했습니다.");
        }
      })
    ]);
    box.appendChild(item);
  }
}

function selectAgenda(id) {
  if (state.activeAgenda === id) return;
  state.activeAgenda = id;
  sessionStorage.setItem("pickle-office-agenda", id);
  subscribeRoom(id);
  renderAgendas();
  renderPins();
  renderVotes();
  renderChat(true);
}

function newAgenda() {
  const input = el("input", { type: "text", maxlength: "60", placeholder: "예: 11월 4주차 비서실 주간 회의" });
  openModal({
    title: "새 안건",
    body: [field("안건 이름", input, "안건마다 대화·투표·결론이 따로 쌓입니다.")],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "만들기", kind: "primary", onClick: (close) => {
          const title = input.value.trim();
          if (!title) { input.focus(); return false; }
          const newRef = push(ref(db, `${OFFICE}/agendas`));
          set(newRef, { title, createdBy: state.me.name, createdAt: Date.now() }).then(() => {
            toast("안건을 만들었습니다.");
            close();
            setTimeout(() => selectAgenda(newRef.key), 120);
          }).catch(() => toast("안건을 만들지 못했습니다."));
          return false;
        }
      }
    ]
  });
}

/* ---------------- 채팅 ---------------- */
function renderChat(resetScroll = false) {
  const box = $("#chat-list");
  const aid = state.activeAgenda;
  const items = Object.entries(state.chat || {})
    .map(([id, m]) => ({ id, ...m }))
    .filter((m) => m && m.ts)
    .sort((a, b) => a.ts - b.ts)
    .slice(-300);

  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  box.replaceChildren();

  if (!aid) {
    box.appendChild(el("p", { class: "chat-empty", text: "안건을 먼저 만들어 주세요." }));
    return;
  }
  if (!items.length) {
    box.appendChild(el("p", { class: "chat-empty", text: "첫 메시지를 남겨 보세요." }));
    return;
  }

  let lastDay = null;
  for (const m of items) {
    const dk = dayKey(m.ts);
    if (dk !== lastDay) {
      box.appendChild(el("div", { class: "chat-day", text: dateStr(m.ts) }));
      lastDay = dk;
    }
    const mine = state.me && m.cid === state.me.id;
    box.appendChild(el("div", { class: "chat-msg" + (mine ? " mine" : "") }, [
      el("span", { class: "chat-face", style: `background:${safeColor(m.color)}`, text: String(m.initial || "ㅎ") }),
      el("div", { class: "chat-body" }, [
        el("div", { class: "chat-top" }, [
          el("span", { class: "chat-name", text: m.name || "이름 없음" }),
          el("span", { class: "chat-time", text: timeStr(m.ts) })
        ]),
        el("div", { class: "chat-text", text: String(m.text || "") })
      ])
    ]));
  }
  if (resetScroll || nearBottom) box.scrollTop = box.scrollHeight;
}

$("#chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text) return;
  if (!state.activeAgenda) { toast("먼저 안건을 선택해 주세요."); return; }
  const me = state.me;
  const st = statusOf((myPresence() || {}).status);
  push(ref(db, `${OFFICE}/rooms/${state.activeAgenda}/chat`), {
    text: text.slice(0, 500),
    name: me.name, initial: me.initial, color: me.color, cid: me.id,
    status: st.key, ts: Date.now()
  }).then(() => {
    input.value = "";
    input.focus();
  }).catch(() => toast("메시지를 보내지 못했습니다."));
});

/* ---------------- 투표 ---------------- */
function renderVotes() {
  const box = $("#vote-list");
  box.replaceChildren();
  const aid = state.activeAgenda;
  if (!aid) { box.appendChild(el("p", { class: "empty-hint", text: "안건을 선택하면 투표를 만들 수 있습니다." })); return; }
  const list = Object.entries(state.votes || {})
    .map(([id, v]) => ({ id, ...v }))
    .filter((v) => v && v.question)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) { box.appendChild(el("p", { class: "empty-hint", text: "아직 투표가 없습니다." })); return; }

  for (const v of list) {
    const options = Object.entries(v.options || {}).map(([id, o]) => ({ id, text: (o && o.text) || "" }));
    const votes = v.votes || {};
    const total = Object.keys(votes).length;
    const myVote = state.me ? votes[state.me.id] : null;
    const card = el("div", { class: "vote-card" });
    card.appendChild(el("div", { class: "vote-q" }, [
      el("span", { text: v.question }),
      v.closed ? el("span", { class: "closed", text: "마감" }) : null
    ]));
    const opts = el("div", { class: "vote-opts" });
    if (!options.length) opts.appendChild(el("p", { class: "empty-hint", text: "보기가 없습니다." }));
    for (const o of options) {
      const count = Object.values(votes).filter((x) => x === o.id).length;
      const pct = total ? Math.round((count / total) * 100) : 0;
      const btn = el("button", {
        class: "vote-opt" + (myVote === o.id ? " chosen" : ""),
        type: "button",
        onclick: () => castVote(v, o.id)
      }, [
        el("span", { class: "bar", style: `width:${pct}%` }),
        el("span", { class: "lbl", text: o.text }),
        el("span", { class: "pct", text: `${pct}%` }),
        el("span", { class: "cnt", text: `${count}` })
      ]);
      if (v.closed) btn.disabled = true;
      opts.appendChild(btn);
    }
    card.appendChild(opts);
    const mine = state.me && v.createdBy === state.me.name;
    card.appendChild(el("div", { class: "vote-meta" }, [
      el("span", { text: `참여 ${total}명 · ${v.createdBy || "—"}` }),
      el("span", { class: "acts" }, [
        el("button", {
          class: "mini-btn", type: "button", text: v.closed ? "다시 열기" : "마감",
          onclick: () => update(ref(db, `${OFFICE}/rooms/${aid}/votes/${v.id}`), { closed: !v.closed }).catch(() => {})
        }),
        el("button", {
          class: "mini-btn del", type: "button", text: "삭제",
          onclick: async () => {
            const ok = await confirmDialog("투표 삭제", `"${v.question}" 투표를 삭제합니다.`, "삭제");
            if (!ok) return;
            remove(ref(db, `${OFFICE}/rooms/${aid}/votes/${v.id}`)).catch(() => {});
          }
        })
      ])
    ]));
    box.appendChild(card);
  }
}

function castVote(v, optionId) {
  if (!state.me) return;
  const aid = state.activeAgenda;
  if (!aid) return;
  if (v.closed) { toast("마감된 투표입니다."); return; }
  const votes = v.votes || {};
  const path = `${OFFICE}/rooms/${aid}/votes/${v.id}/votes/${state.me.id}`;
  if (votes[state.me.id] === optionId) {
    remove(ref(db, path)).catch(() => toast("투표를 취소하지 못했습니다."));
  } else {
    set(ref(db, path), optionId).catch(() => toast("투표하지 못했습니다."));
  }
}

function newVote() {
  if (!state.activeAgenda) { toast("먼저 안건을 선택해 주세요."); return; }
  const qInput = el("input", { type: "text", maxlength: "120", placeholder: "예: 이번 주 회의는 목요일 16시로 할까요?" });
  const rowsBox = el("div", { style: "display:flex;flex-direction:column;gap:6px" });
  const rows = [];
  const addBtn = el("button", { class: "btn small ghost", type: "button", text: "+ 보기 추가" });
  const addRow = () => {
    if (rows.length >= 5) return;
    const input = el("input", { type: "text", maxlength: "60", placeholder: `보기 ${rows.length + 1}` });
    rows.push(input);
    rowsBox.appendChild(input);
    addBtn.disabled = rows.length >= 5;
    addBtn.hidden = rows.length >= 5;
  };
  addBtn.addEventListener("click", () => addRow());
  addRow(); addRow();
  const wrap = el("div", { class: "form-row" }, [rowsBox, addBtn]);
  const err = el("p", { class: "form-error", hidden: true });

  openModal({
    title: "새 투표",
    body: [field("질문", qInput), el("div", { class: "form-row" }, [el("span", { class: "lbl", text: "보기 (2~5개)" }), wrap]), err],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "만들기", kind: "primary", onClick: (close) => {
          const question = qInput.value.trim();
          const texts = rows.map((r) => r.value.trim()).filter(Boolean);
          if (!question) { err.textContent = "질문을 입력해 주세요."; err.hidden = false; return false; }
          if (texts.length < 2) { err.textContent = "보기를 2개 이상 입력해 주세요."; err.hidden = false; return false; }
          const options = {};
          for (const t of texts) options["o_" + Math.random().toString(36).slice(2, 10)] = { text: t };
          push(ref(db, `${OFFICE}/rooms/${state.activeAgenda}/votes`), {
            question, options, votes: null, closed: false,
            createdBy: state.me.name, createdAt: Date.now()
          }).then(() => { toast("투표를 만들었습니다."); close(); })
            .catch(() => { err.textContent = "투표를 만들지 못했습니다."; err.hidden = false; });
          return false;
        }
      }
    ]
  });
}

/* ---------------- 회의 결론 (Pin) ---------------- */
function renderPins() {
  const box = $("#pin-list");
  box.replaceChildren();
  const aid = state.activeAgenda;
  if (!aid) { box.appendChild(el("p", { class: "empty-hint", text: "안건을 선택하면 결론을 고정할 수 있습니다." })); return; }
  const list = Object.entries(state.pins || {})
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => p && p.text)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!list.length) { box.appendChild(el("p", { class: "empty-hint", text: "아직 고정된 결론이 없습니다." })); return; }
  for (const p of list) {
    box.appendChild(el("div", { class: "pin-item" }, [
      el("div", { style: "flex:1;min-width:0" }, [
        el("div", { class: "pin-text", text: p.text }),
        el("div", { class: "pin-meta", text: `${p.by || "—"} · ${p.updatedAt ? "수정 " + timeStr(p.updatedAt) : timeStr(p.createdAt)}` })
      ]),
      el("div", { class: "pin-actions" }, [
        el("button", { class: "mini-btn", type: "button", text: "수정", onclick: () => editPin(p) }),
        el("button", {
          class: "mini-btn del", type: "button", text: "삭제",
          onclick: async () => {
            const ok = await confirmDialog("결론 삭제", "이 결론을 보드에서 지웁니다.", "삭제");
            if (!ok) return;
            remove(ref(db, `${OFFICE}/rooms/${aid}/pins/${p.id}`)).catch(() => {});
          }
        })
      ])
    ]));
  }
}

function addPin() {
  if (!state.activeAgenda) { toast("먼저 안건을 선택해 주세요."); return; }
  const ta = el("textarea", { maxlength: "300", placeholder: "예: 다음 주 화요일 15시에 2차 회의를 열기로 함" });
  openModal({
    title: "회의 결론 추가",
    body: [field("합의 사항", ta, "상단에 고정되어 모든 피클이 함께 봅니다.")],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "고정", kind: "primary", onClick: (close) => {
          const text = ta.value.trim();
          if (!text) { ta.focus(); return false; }
          push(ref(db, `${OFFICE}/rooms/${state.activeAgenda}/pins`), {
            text, by: state.me.name, initial: state.me.initial, color: state.me.color, createdAt: Date.now()
          }).then(() => { toast("결론을 고정했습니다."); close(); }).catch(() => toast("저장하지 못했습니다."));
          return false;
        }
      }
    ]
  });
}

function editPin(p) {
  const ta = el("textarea", { maxlength: "300", value: p.text });
  openModal({
    title: "결론 수정",
    body: [field("합의 사항", ta)],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "저장", kind: "primary", onClick: (close) => {
          const text = ta.value.trim();
          if (!text) { ta.focus(); return false; }
          update(ref(db, `${OFFICE}/rooms/${state.activeAgenda}/pins/${p.id}`), { text, updatedAt: Date.now(), editedBy: state.me.name })
            .then(() => { toast("결론을 수정했습니다."); close(); }).catch(() => toast("수정하지 못했습니다."));
          return false;
        }
      }
    ]
  });
}

/* ---------------- 공동 태스크 ---------------- */
function renderKanban() {
  const box = $("#kanban");
  box.replaceChildren();
  const list = Object.entries(state.tasks || {})
    .map(([id, t]) => ({ id, ...t }))
    .filter((t) => t && t.title)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const col of TASK_COLS) {
    const items = list.filter((t) => (t.status || "todo") === col.key);
    const colEl = el("div", { class: "kcol", dataset: { status: col.key } }, [
      el("div", { class: "kcol-head" }, [document.createTextNode(col.label), el("span", { class: "n", text: String(items.length) })])
    ]);
    if (!items.length) colEl.appendChild(el("p", { class: "empty-col", text: "비어 있음" }));
    for (const t of items) colEl.appendChild(taskCard(t));
    box.appendChild(colEl);
  }
}

function taskCard(t) {
  const idx = TASK_COLS.findIndex((c) => c.key === (t.status || "todo"));
  const prev = TASK_COLS[idx - 1];
  const next = TASK_COLS[idx + 1];
  const isAi = t.assigneeKind === "ai" || t.assigneeId === AI_MEMBERS.gemini.id;
  const assignee = t.assignee && t.assignee !== "none"
    ? el("span", { class: "assignee" + (isAi ? " ai" : ""), title: isAi ? AI_MEMBERS.gemini.badge : undefined }, [
        isAi
          ? el("span", { class: "aface ai", text: AI_MEMBERS.gemini.emoji })
          : el("span", { class: "aface", style: `background:${safeColor(t.assigneeColor)}`, text: String(t.assigneeInitial || "ㅎ") }),
        el("span", { class: "t", text: t.assignee })
      ])
    : el("span", { class: "assignee none", text: "담당 미정" });
  return el("div", { class: "task-card" }, [
    el("div", { class: "task-title", text: t.title }),
    t.desc ? el("div", { class: "task-desc", text: t.desc }) : null,
    el("div", { class: "task-foot" }, [
      assignee,
      el("div", { class: "task-acts" }, [
        prev ? el("button", { class: "mini-btn", type: "button", title: `${prev.label}으로`, text: "◀", onclick: () => moveTask(t, prev.key) }) : null,
        next ? el("button", { class: "mini-btn", type: "button", title: `${next.label}으로`, text: "▶", onclick: () => moveTask(t, next.key) }) : null,
        el("button", {
          class: "mini-btn del", type: "button", title: "삭제", text: "✕",
          onclick: async () => {
            const ok = await confirmDialog("작업 삭제", `"${t.title}" 작업을 삭제합니다.`, "삭제");
            if (!ok) return;
            remove(ref(db, `${OFFICE}/tasks/${t.id}`)).catch(() => {});
          }
        })
      ])
    ]),
    el("div", { class: "note-meta", text: `${t.by || "—"} · ${timeStr(t.createdAt)}` })
  ]);
}

function moveTask(t, status) {
  update(ref(db, `${OFFICE}/tasks/${t.id}`), { status, updatedAt: Date.now(), updatedBy: state.me.name })
    .catch(() => toast("옮기지 못했습니다."));
}

function newTask() {
  const titleInput = el("input", { type: "text", maxlength: "80", placeholder: "예: 12월 회의 일정 정리" });
  const descInput = el("textarea", { maxlength: "300", placeholder: "필요하면 설명을 적어 주세요 (선택)" });
  const sel = el("select");
  sel.appendChild(el("option", { value: "", text: "담당 미정" }));
  sel.appendChild(el("option", { value: AI_MEMBERS.gemini.id, text: `${AI_MEMBERS.gemini.emoji} ${AI_MEMBERS.gemini.name} (AI 브리지)` }));
  for (const p of onlinePresence()) sel.appendChild(el("option", { value: p.id, text: p.name }));
  const err = el("p", { class: "form-error", hidden: true });

  openModal({
    title: "작업 추가",
    body: [field("제목", titleInput), field("설명", descInput), field("담당", sel, "✨ Gemini는 Drive로 전달된 결과물을 올릴 때 고릅니다."), err],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "추가", kind: "primary", onClick: (close) => {
          const title = titleInput.value.trim();
          if (!title) { err.textContent = "제목을 입력해 주세요."; err.hidden = false; return false; }
          const isAi = sel.value === AI_MEMBERS.gemini.id;
          const p = !isAi && sel.value ? onlinePresence().find((x) => x.id === sel.value) : null;
          push(ref(db, `${OFFICE}/tasks`), {
            title, desc: descInput.value.trim(), status: "todo",
            assignee: isAi ? `${AI_MEMBERS.gemini.emoji} ${AI_MEMBERS.gemini.name}` : (p ? p.name : "none"),
            assigneeId: isAi ? AI_MEMBERS.gemini.id : (p ? p.id : null),
            assigneeInitial: isAi ? AI_MEMBERS.gemini.emoji : (p ? p.initial : null),
            assigneeColor: isAi ? AI_MEMBERS.gemini.color : (p ? p.color : null),
            assigneeKind: isAi ? "ai" : null,
            by: state.me.name, createdAt: Date.now()
          }).then(() => { toast("작업을 추가했습니다."); close(); })
            .catch(() => { err.textContent = "추가하지 못했습니다."; err.hidden = false; });
          return false;
        }
      }
    ]
  });
}

/* ---------------- 공유 메모 ---------------- */
function renderNotes() {
  const box = $("#note-list");
  box.replaceChildren();
  const list = Object.entries(state.notes || {})
    .map(([id, n]) => ({ id, ...n }))
    .filter((n) => n && (n.title || n.text || n.url))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) { box.appendChild(el("p", { class: "empty-hint", text: "공유할 메모나 링크를 등록해 보세요." })); return; }
  for (const n of list) {
    const safeUrl = n.url && /^https?:\/\//i.test(n.url) ? n.url : null;
    box.appendChild(el("div", { class: "note-item" }, [
      el("div", { class: "note-top" }, [
        el("span", { class: "note-title", text: n.title || (safeUrl ? safeUrl.replace(/^https?:\/\//, "") : "메모") }),
        el("button", {
          class: "mini-btn del", type: "button", title: "삭제", text: "✕",
          onclick: async () => {
            const ok = await confirmDialog("메모 삭제", "이 메모를 보드에서 지웁니다.", "삭제");
            if (!ok) return;
            remove(ref(db, `${OFFICE}/notes/${n.id}`)).catch(() => {});
          }
        })
      ]),
      n.text ? el("div", { class: "note-text", text: n.text }) : null,
      safeUrl ? el("a", { class: "note-link", href: safeUrl, target: "_blank", rel: "noopener noreferrer", text: safeUrl }) : null,
      el("div", { class: "note-meta", text: `${n.by || "—"} · ${timeStr(n.createdAt)}` })
    ]));
  }
}

function newNote() {
  const titleInput = el("input", { type: "text", maxlength: "80", placeholder: "예: 회의실 예약 규칙" });
  const urlInput = el("input", { type: "url", maxlength: "300", placeholder: "https:// (선택)" });
  const textInput = el("textarea", { maxlength: "500", placeholder: "메모 내용 (선택)" });
  const err = el("p", { class: "form-error", hidden: true });
  openModal({
    title: "공유 메모 · 링크 추가",
    body: [field("제목", titleInput), field("링크", urlInput), field("메모", textInput), err],
    actions: [
      { label: "취소", kind: "ghost" },
      {
        label: "등록", kind: "primary", onClick: (close) => {
          const title = titleInput.value.trim();
          const url = urlInput.value.trim();
          const text = textInput.value.trim();
          if (!title && !url && !text) { err.textContent = "제목·링크·메모 중 하나는 입력해 주세요."; err.hidden = false; return false; }
          if (url && !/^https?:\/\//i.test(url)) { err.textContent = "링크는 https:// 로 시작해야 합니다."; err.hidden = false; return false; }
          push(ref(db, `${OFFICE}/notes`), { title, url, text, by: state.me.name, createdAt: Date.now() })
            .then(() => { toast("공유 보드에 등록했습니다."); close(); })
            .catch(() => { err.textContent = "등록하지 못했습니다."; err.hidden = false; });
          return false;
        }
      }
    ]
  });
}

/* ---------------- 이벤트 연결 ---------------- */
$("#theme-btn").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  applyTheme(next);
});
$("#me-btn").addEventListener("click", openStatusModal);
$("#pin-btn").addEventListener("click", openPinModal);
$("#leave-btn").addEventListener("click", leaveOffice);

$$(".tab").forEach((tab) => tab.addEventListener("click", () => setView(tab.dataset.view)));

$$(".zone").forEach((zone) => {
  const go = () => moveTo(zone.dataset.zone);
  zone.addEventListener("click", (e) => { if (!e.target.closest(".avatar")) go(); });
  zone.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && !e.target.closest(".avatar")) { e.preventDefault(); go(); }
  });
});

$("#new-agenda-btn").addEventListener("click", newAgenda);
$("#add-pin-btn").addEventListener("click", addPin);
$("#new-vote-btn").addEventListener("click", newVote);
$("#new-task-btn").addEventListener("click", newTask);
$("#ai-gemini").addEventListener("click", openAiMember);
$("#new-note-btn").addEventListener("click", newNote);

window.addEventListener("beforeunload", () => {
  if (state.me) { try { remove(ref(db, `${OFFICE}/presence/${state.me.id}`)); } catch (e) {} }
});

/* ---------------- 부팅 ---------------- */
renderAiMembers();
subscribeAll();
ensureOffice();

/* 이미 입장한 탭이면 바로 이어서 */
(function resume() {
  const saved = JSON.parse(sessionStorage.getItem("pickle-office-me") || "null");
  const cid = sessionStorage.getItem("pickle-office-cid");
  if (!saved || !cid || !saved.name) return;
  state.me = { ...saved, id: cid };
  gate.initial = saved.initial;
  gate.color = saved.color;
  $("#gate").hidden = true;
  $("#app").hidden = false;
  syncMeBar();
  setView(state.view);
  startHeartbeat();
  const presRef = ref(db, `${OFFICE}/presence/${cid}`);
  set(presRef, {
    name: saved.name, initial: saved.initial, color: saved.color,
    status: saved.status || "idle", message: saved.message || "",
    zone: saved.zone || "seats", joinedAt: Date.now(), lastSeen: Date.now()
  }).then(() => onDisconnect(presRef).remove()).catch(() => {});
})();

/* 테스트/디버그용 표면 (개인정보·비밀 없음) */
window.__office = { state, setView, gateMode: () => gateMode, hashPin };
