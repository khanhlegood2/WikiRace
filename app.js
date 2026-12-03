'use strict';
/* Game9KWikiRace: a frontend-only party game.
   The host's tab holds the game state and sends it to every guest over WebRTC (PeerJS).
   Articles come from Wikipedia's API and are rendered in the page so link clicks can be counted.
   POOL (the list of possible start and target articles) is defined in pool.js.
   Every word on screen comes from i18n.js. The language (English or Vietnamese) belongs to the
   whole room: the host picks it in the waiting room, it travels with the game state, and it also
   decides which Wikipedia the articles are read from (en.wikipedia.org or vi.wikipedia.org). */

const PREFIX = 'wikirace-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
// A room can live under several PeerJS names, NAME, NAME_2, NAME_3… so that a host whose tab
// crashed while still holding NAME does not block the room: everyone falls through, in the same
// order, to the next free name. Players only ever see NAME.
const MAX_ROOM_SLOTS = 4;
const ROOM_SLOT_RE = /_([2-9])$/;
const slotName = (code, slot) => PREFIX + code + (slot > 1 ? '_' + slot : '');
const slotOf = peerId => Number((ROOM_SLOT_RE.exec(String(peerId || '')) || [])[1]) || 1;
// When the host leaves, the lowest-numbered remaining player takes the room over first; the
// stagger keeps everyone from opening a host tab at the same instant and fighting over the name.
const HANDOVER_STAGGER_MS = 1500;
// How long a tab that is already in a room keeps trying to find its next host before giving up.
const REJOIN_DEADLINE_MS = 90000;
const COUNTDOWN_MS = 6000;
const DNF_PENALTY = 10;
const MAX_PLAYERS = 12;
// Cameras are sent from every tab to every other tab, so a room full of them would have each tab
// uploading one copy of its own picture per person. Four at once is the limit that keeps a big
// room playable; the fifth player to press the button is told to wait for a free place.
const MAX_CAMS = 4;
const COLORS = ['#ff5a8a', '#ffdd33', '#1fcf7a', '#ff8a3d', '#35c9ff', '#b98cff', '#ff6b5e', '#a6e22e', '#ffb3de', '#2ee6c5', '#ffffff', '#c9d4ff'];

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(area, k) { try { return window[area].getItem(k); } catch { return null; } },
  set(area, k, v) { try { window[area].setItem(k, v); } catch {} },
};
const rand = n => Math.floor(Math.random() * n);

// ICE servers: a direct connection whenever the networks allow it, plus a TURN relay when the
// site ships relay.js (or Vercel hands out credentials through /api/turn). WebRTC data channels
// are all this game needs, but a relay is what gets two players past a strict company firewall.
let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
const peerOptions = () => ({ config: { iceServers } });
const relay = window.GAME9K_RELAY || {};
async function loadRelay() {
  try {
    if (typeof relay.load === 'function') { const list = await relay.load(); if (Array.isArray(list) && list.length) return [...iceServers, ...list]; }
    if (relay.turnCredentialsUrl) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(relay.turnCredentialsUrl, { signal: ctrl.signal });
      clearTimeout(timer);
      const list = await res.json();
      if (Array.isArray(list) && list.length) return [...iceServers, ...list];
    }
  } catch (err) {
    // No relay is not a failure: without it the game still connects directly on ordinary networks.
    console.info('TURN relay unavailable; direct connections only.', err && err.message);
  }
  return iceServers;
}
const fmtClock = ms => { const t = Math.floor(Math.max(0, ms) / 100); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`; };
const fmtScore = x => x.toFixed(1);
const normTitle = t => { t = String(t).replace(/_/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const same = (a, b) => normTitle(a) === normTitle(b);
const colorOf = p => COLORS[(p.color | 0) % COLORS.length];
const cursor = color => `<svg class="cur" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2.5v17l4.7-4.2 3 7 2.9-1.3-3-6.8 6.3-.2z" fill="${color}" stroke="#0d1233" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const minLabel = limit => { const m = Math.round(limit / 60), key = `min${m}`, s = t(key); return s === key ? `${fmtNum(m)} ${w('minute', m)}` : s; };

// ---------- identity ----------
// `peerId` is filled in when this tab's PeerJS peer opens; the room keeps a copy of it so calls
// can go straight from one player to another.
const me = { pid: store.get('sessionStorage', 'wr-pid') || '', name: '', peerId: '' };
if (!me.pid) { me.pid = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); store.set('sessionStorage', 'wr-pid', me.pid); }

let peer = null, isHost = false, state = null;

// The room's language when it is known, otherwise the language of this screen.
const roomLang = () => (state && LANGS[state.lang] ? state.lang : lang);
// Each language has its own article pool, and the round draws its pair from there.
const poolOf = code => (code === 'vi' && POOL_VI && POOL_VI.length ? POOL_VI : POOL);
const wikiAPI = code => `https://${LANGS[code].wiki}.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*`;

// ---------- sound, confetti, toast ----------
let actx = null, muted = store.get('localStorage', 'wr-muted') === '1';
function beep(freq, dur = 0.12, when = 0, vol = 0.07) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime + when, o = actx.createOscillator(), g = actx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
  } catch {}
}
const sfx = {
  tick: () => beep(440, 0.1),
  go: () => beep(880, 0.3),
  join: () => { beep(587, 0.08); beep(784, 0.1, 0.08); },
  other: () => beep(784, 0.14),
  arrive: () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.18, i * 0.09)),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => beep(f, 0.24, i * 0.12)),
};
function paintMute() { $('mute').textContent = muted ? t('soundOff') : t('soundOn'); $('mute').setAttribute('aria-pressed', String(!muted)); }
$('mute').addEventListener('click', () => { muted = !muted; store.set('localStorage', 'wr-muted', muted ? '1' : '0'); paintMute(); if (!muted) sfx.other(); });
paintMute();

function confetti(n = 90) {
  if (reducedMotion()) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.cssText = `left:${Math.random() * 100}%;background:${COLORS[rand(COLORS.length)]};width:${8 + rand(9)}px;height:${10 + rand(12)}px;animation-duration:${1.8 + Math.random() * 1.8}s;animation-delay:${Math.random() * 0.5}s;--sway:${(Math.random() * 2 - 1) * 140}px;--rot:${(Math.random() * 2 - 1) * 900}deg`;
    box.append(p);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 4800);
}

let toastTimer = 0, langToastAt = 0;
function toast(text, ms = 4000) { const el = $('toast'); el.textContent = text; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms); }
function offline(text) { const o = $('offline'); o.hidden = !text; o.textContent = text || ''; }

// ---------- drifting wall of article links ----------
function paintWall() {
  const pool = poolOf(roomLang());
  let html = '';
  for (let r = 0; r < 11; r++) {
    let half = '';
    for (let i = 0; i < 18; i++) half += `<span>${esc(pool[rand(pool.length)])}</span>`;
    html += `<div class="wrow" style="animation-duration:${100 + rand(80)}s">${half}${half}</div>`;
  }
  $('wall').innerHTML = html;
}
paintWall();

// =====================================================================
// Host: holds the one true game state and sends it to everyone on change
// =====================================================================
const conns = new Map(); // pid -> connection
const used = new Set();
let roundStartAt = 0, limitTimer = 0, doneTimer = 0;

// Settings outlive a room, so "play again" and this browser's next room start from the same numbers.
const DEFAULT_SETTINGS = { rounds: 3, limit: 180, factor: 0.1 };
function savedSettings() {
  try {
    const s = JSON.parse(store.get('localStorage', 'wr-settings') || '{}');
    return {
      rounds: Math.min(10, Math.max(1, Math.round(Number(s.rounds) || DEFAULT_SETTINGS.rounds))),
      limit: [60, 120, 180, 300, 600].includes(Number(s.limit)) ? Number(s.limit) : DEFAULT_SETTINGS.limit,
      factor: Math.min(2, Math.max(0, Number.isFinite(+s.factor) ? +s.factor : DEFAULT_SETTINGS.factor)),
    };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
function newState(code) {
  // `allow` is what the host lets the room use. Camera and microphone travel together (one button
  // asks for both), so they share one switch; highlights are the other thing a room can turn off.
  return { code, phase: 'lobby', lang, settings: savedSettings(), allow: { media: true, highlight: true }, round: 0, start: null, target: null, sinceStartMs: 0, players: [], history: [] };
}
function newPlayer(pid, name, host) {
  const taken = new Set(state.players.map(p => p.color));
  let color = 0; while (taken.has(color) && color < COLORS.length - 1) color++;
  // `since` is the round a player is scored from, and only hostStartRound moves it. Anyone joining
  // after that round has begun has it behind them: this round does not score them, the next one does.
  // `peerId` is the signalling name this player's tab answers on, so calls can go straight to them
  // without routing media through the host; `cam` says whether they have media switched on.
  // `since` is the round a player is scored from. Joining in the waiting room or between rounds
  // means starting from the round about to be played, which is one past the one on the board.
  // `lateJoin` is the player's own history: they walked into a game that was already running. It
  // stays true for the rest of the room, so the boards can say why their number of rounds is small.
  return { pid, name, host, color, peerId: '', cam: false, connected: true, clicks: 0, path: [], finished: false, timeMs: null, since: state.phase === 'results' ? state.round + 1 : state.round, joinedAt: 0, lateJoin: state.phase !== 'lobby' };
}

// ---------- camera and microphone ----------
// Media does not travel over the game's own data channel. Every tab with a person in the room dials
// every other tab (peer.call), and every tab answers whatever comes in (peer.on('call')). A call
// carries the caller's picture to the person who answers, so two people seeing each other means one
// call each way. The room's state only says who has a camera on; the calls carry the pictures.
// Off by default: the browser is asked for the camera only when a player presses the button.
let localStream = null, callsOffered = new Map(), callsAnswered = new Set(), callStreams = new Map();

const roomPeers = () => (state ? state.players.filter(p => p.pid !== me.pid && p.peerId) : []);

// What the host lets this room use. An older room (or a state from before this existed) allows
// everything, so nothing ever breaks by being undefined.
const allowOf = (s = state) => ({ media: !(s && s.allow && s.allow.media === false), highlight: !(s && s.allow && s.allow.highlight === false) });
// The players whose camera is on, in the order they got into the room: the first MAX_CAMS of them
// hold a place. Everyone works this out from the same state, so they all agree who is on screen.
const camsOn = (s = state) => (s ? s.players.filter(p => p.cam) : []).sort((a, b) => s.players.indexOf(a) - s.players.indexOf(b));
// Free camera places, counted the way a player about to press the button needs it: a place I am
// already holding is not a free one.
const camSeatsLeft = (s = state) => Math.max(0, MAX_CAMS - camsOn(s).length);
// The first MAX_CAMS players (in the order they joined) whose camera is on: the ones on screen.
const camSeatPids = (s = state) => new Set(camsOn(s).slice(0, MAX_CAMS).map(p => p.pid));

// Ask the browser for camera and microphone. Called only from the button, never on arrival.
async function startMedia() {
  if (localStream) return true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast(t('camUnsupported')); return false; }
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 320 }, height: { ideal: 240 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (err) {
    // Denied, no camera, or a device already in use: all worth the same plain sentence.
    toast(err && err.name === 'NotAllowedError' ? t('camDenied') : t('camFailed'), 6000);
    return false;
  }
  return true;
}

// Give the camera back: stop the tracks (the browser's camera light must go out) and hang up every
// call in both directions.
function stopMedia() {
  for (const [, call] of callsOffered) { try { call.close(); } catch {} }
  callsOffered.clear();
  for (const call of callsAnswered) { try { call.close(); } catch {} }
  callsAnswered.clear();
  if (localStream) { for (const track of localStream.getTracks()) { try { track.stop(); } catch {} } }
  localStream = null;
  callStreams.clear();
  paintCallTiles();
}

// Our side changed (camera on or off, or the room changed): redraw, tell the room, and make or
// break the calls that should or should not exist now.
function syncCam() {
  const own = state && state.players.find(p => p.pid === me.pid);
  if (own) {
    const want = !!localStream;
    const peerId = me.peerId || '';
    // The host holds the room's copy of this; a guest asks the host to write it. Our own local edit
    // does not count: otherwise a guest would think the room already knew.
    if (isHost) {
      if (own.cam !== want || (want && own.peerId !== peerId)) {
        own.cam = want;
        if (peerId) own.peerId = peerId;
        broadcast();
      }
    } else if (own.cam !== want || (want && own.peerId !== peerId)) {
      send({ t: 'media', cam: want, peerId });
    }
  }
  callEveryone();
  paintCallTiles();
}

// Dial every other tab. A call is how the caller's picture reaches the callee, so every tab dials,
// camera or not: the answer is also how the callee's picture comes back.
function callEveryone() {
  const want = new Map(roomPeers().map(p => [p.peerId, p]));
  for (const [peerId, call] of [...callsOffered]) {
    // A call carries whatever stream it was opened with. If ours had no camera then, that call can
    // never show our face: it is replaced by a fresh one now that there is something to send.
    const p = want.get(peerId);
    const stale = call.closed || (!!localStream && !call.sentStream) || (!!p && !!p.cam !== !!call.toCam);
    if (!want.has(peerId) || stale) { try { call.close(); } catch {} callsOffered.delete(peerId); }
  }
  if (!peer || peer.destroyed || !peer.open) return;
  for (const [peerId, p] of want) {
    if (callsOffered.has(peerId)) continue;
    try {
      const call = peer.call(peerId, localStream || undefined);
      // Their answer can only carry a picture if they had a camera on when the call arrived. If
      // they switched on afterwards, the room's flag says so, and this call is replaced then.
      if (call) { call.sentStream = localStream || null; call.toCam = !!p.cam; callsOffered.set(peerId, call); watchCall(call); }
    } catch (err) { console.info('video call failed', peerId, err && err.message); }
  }
}

// Our own call: the answer brings the other person's picture here.
function watchCall(call) {
  call.on('stream', stream => paintCallTiles(stream, call.peer));
  const gone = () => { for (const [id, c] of callsOffered) if (c === call) callsOffered.delete(id); paintCallTiles(); };
  call.on('close', gone);
  call.on('error', gone);
}

// Somebody is calling us: answer, with our camera if it is on. Their picture arrives either way.
function answerCall(call) {
  callsAnswered.add(call);
  call.on('stream', stream => paintCallTiles(stream, call.peer));
  call.on('close', () => { callsAnswered.delete(call); paintCallTiles(); });
  call.on('error', () => { callsAnswered.delete(call); paintCallTiles(); });
  try { call.answer(localStream || undefined); } catch (err) { console.info('answering a call failed', err && err.message); }
  paintCallTiles();
}

// Every peer, host or guest, can be called: a tab that inherits a room must take calls too.
function wireMedia(p) {
  p.on('call', answerCall);
}

// The strip of faces. A tile exists for someone whose picture we actually have; our own picture is
// local, so it needs no call. Nobody's face is drawn twice, and nobody's is drawn without a stream.
function paintCallTiles(stream, peerId) {
  if (stream && peerId) callStreams.set(peerId, stream);
  // The waiting room and the race each have their own strip: draw into the one on screen.
  const wrap = (state && state.phase === 'playing') ? $('raceCams') : $('lobbyCams');
  if (!wrap) return;
  const other = wrap.id === 'raceCams' ? $('lobbyCams') : $('raceCams');
  if (other) { other.hidden = true; other.textContent = ''; }
  // Faces we can draw: everyone in the room but us whose picture has arrived. Only while our own
  // camera is on: the room shows a face to someone only once they are showing theirs.
  const seats = camSeatPids();
  const meSeated = !state || !state.players.some(p => p.pid === me.pid) || seats.has(me.pid);
  const list = localStream && meSeated ? roomPeers().filter(p => callStreams.has(p.peerId) && seats.has(p.pid)) : [];
  for (const k of [...callStreams.keys()]) if (!roomPeers().some(p => p.peerId === k)) callStreams.delete(k);
  wrap.hidden = !(localStream && meSeated) && !list.length;
  const keep = new Map([...wrap.children].map(el => [el.dataset.k, el]));
  let i = 0;
  const place = (key, name, src, mine) => {
    let card = keep.get(key);
    if (card) keep.delete(key);
    else {
      card = document.createElement('figure');
      card.className = 'cam' + (mine ? ' own' : '');
      card.dataset.k = key;
      card.innerHTML = `<video autoplay playsinline${mine ? ' muted' : ''}></video><figcaption></figcaption>`;
    }
    card.querySelector('figcaption').textContent = name;
    const video = card.querySelector('video');
    if (video.srcObject !== src) { video.srcObject = src; if (video.play) video.play().catch(() => {}); }
    if (wrap.children[i] !== card) wrap.insertBefore(card, wrap.children[i] || null);
    i++;
  };
  if (localStream && meSeated) place('me', t('camYou'), localStream, true);
  for (const p of list) place(p.peerId, p.name, callStreams.get(p.peerId), false);
  for (const el of keep.values()) el.remove();
}
function uniqueName(name) {
  let n = name, i = 2;
  while (state.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = `${name} ${i++}`;
  return n;
}
function cleanPath(path) { return Array.isArray(path) ? path.slice(0, 300).map(x => String(x).slice(0, 200)) : []; }

// The room this tab is in: the code players type, and the PeerJS name suffix (slot) the room ended
// up on. Holding it here is what lets hosting move from one browser to another under the same code
// (see claimRoom()).
const room = { code: '', slot: 1 };

function hostCreate() {
  isHost = true;
  joined = true;
  loadRelay().then(servers => {
    iceServers = servers;
    openHost(1);
  });
}


// Open the room under NAME, or NAME_2/NAME_3… when a crashed host still holds NAME.
function openHost(slot) {
  if (slot > MAX_ROOM_SLOTS) { homeError(t('errRoomBusy')); return; }
  let code = room.code || (state && state.code);
  if (!code) { code = ''; for (let i = 0; i < 4; i++) code += CODE_CHARS[rand(CODE_CHARS.length)]; }
  room.code = code;
  joinCode = code;
  room.slot = slot;
  const p = new Peer(slotName(code, slot), peerOptions());
  peer = p;
  let opened = false;
  p.on('open', () => {
    if (peer !== p) return;
    opened = true;
    joinSlot = slot;
    if (!state) {
      state = newState(code);
      state.players.push(newPlayer(me.pid, me.name, true));
      hostComposeRound();
    } else {
      // Back at the controls: the player is in, whatever they were doing a moment ago.
      const own = state.players.find(x => x.pid === me.pid);
      if (own) own.connected = true;
      for (const x of state.players) x.host = x.pid === me.pid;
    }
    wireHostPeer(p);
    wireMedia(p);
    claimPeerId(p.id);
    offline('');
    broadcast();
  });
  p.on('error', err => {
    if (peer !== p) return;
    // A name that is taken means a stale tab (or a fresh copy of us) holds it: move down a slot.
    if (err.type === 'unavailable-id' && !opened) {
      p.destroy();
      openHost(slot + 1);
      return;
    }
    if (!state) homeError(t('errRoomOpen'));
    else if (err.type === 'network' || err.type === 'server-error') toast(t('errServiceDropped'));
  });
}

function hostJoin(conn, msg) {
  const pid = String(msg.pid || '').slice(0, 40);
  if (!pid) return;
  let p = state.players.find(x => x.pid === pid);
  const copy = SERVER_STRINGS[roomLang()] || SERVER_STRINGS.en;
  const reject = reason => { conn.send({ t: 'reject', reason }); setTimeout(() => conn.close(), 600); };
  let late = false;
  if (!p) {
    if (state.players.length >= MAX_PLAYERS) return reject(copy.full);
    p = newPlayer(pid, uniqueName(String(msg.name || '').trim().slice(0, 20) || copy.defaultName), false);
    // Anyone may join after the start. A newcomer dropped into a round already running starts on
    // the same article as everyone else and may try to reach the target in the time that is left;
    // if they do not make it, that round simply does not score them (see hostEndRound), so a late
    // arrival never eats a DNF. `since` holds the round they are scored from: joining between
    // rounds means being counted from the round about to start, joining during one leaves that
    // round behind them. On the final board there is nothing left to race, so they wait for
    // "play again" like everyone else.
    if (state.phase === 'playing') p.path = [state.start];
    if (state.phase !== 'lobby') late = true;
    // Joining mid-round puts this newcomer in the round that is running: they start from the same
    // article, their clock starts now (not at the countdown), and if they reach the target in the
    // time that is left it counts on this round's board. If they do not, they are not scored — a
    // late arrival never eats a did-not-finish they never had time to avoid.
    p.since = state.round - 1;
    p.joinedAt = state.phase === 'playing' ? Date.now() : 0;
    p.host = false;
    p.peerId = String(msg.peerId || '').slice(0, 64);
    state.players.push(p);
  } else {
    const old = conns.get(pid);
    if (old && old !== conn) { old.pid = null; old.close(); }
    p.connected = true;
  }
  conn.pid = pid;
  conns.set(pid, conn);
  broadcast();
  // only the newcomer needs the explanation, and only once per connection
  if (late && conn.open) conn.send({ t: 'late' });
  // anyone re-joining a room whose host changed gets a short word about why the screen flickered
  if (!late && conn.open && state.hostMoved) conn.send({ t: 'resumed' });
}

function hostDrop(conn) {
  const pid = conn.pid;
  if (!pid || conns.get(pid) !== conn) return;
  conns.delete(pid);
  if (state.phase === 'lobby') state.players = state.players.filter(p => p.pid !== pid);
  else { const p = state.players.find(x => x.pid === pid); if (p) p.connected = false; }
  broadcast();
  if (state.phase === 'playing') hostCheckDone();
}

function hostHandle(pid, msg) {
  const p = state.players.find(x => x.pid === pid);
  if (!p) return;
  // A highlight is a shared mark on an article, not a race move: it is accepted whenever it makes
  // sense, and the host is the one that keeps the list so every tab draws the same marks.
  if (msg.t === 'highlight') {
    hostHighlight(pid, msg);
    return;
  }
  // Camera flags are not part of the race: they change whenever a player likes, in any phase.
  if (msg.t === 'media') {
    p.cam = !!msg.cam;
    if (msg.peerId) p.peerId = String(msg.peerId).slice(0, 64);
    broadcast();
    return;
  }
  if (state.phase !== 'playing' || p.finished || msg.round !== state.round) return;
  if (msg.t === 'progress' || msg.t === 'finish') {
    p.clicks = Math.max(0, msg.clicks | 0);
    p.path = cleanPath(msg.path);
    if (msg.t === 'finish') {
      p.finished = true;
      p.timeMs = Math.max(0, Math.min(Number(msg.timeMs) || 0, state.settings.limit * 1000));
    }
    broadcast();
    if (p.finished) hostCheckDone();
  }
}

// The tab's own signalling name, kept in the room so everyone can call it directly.
// The host keeps at most a screenful of marks: the last 60, so a room cannot be flooded with them.
function hostHighlight(pid, msg) {
  if (!allowOf(state).highlight) return;
  const p = state.players.find(x => x.pid === pid);
  if (!p) return;
  const text = String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (text.length < 4) return;
  const page = normTitle(String(msg.page || '').slice(0, 200));
  const before = Math.max(0, Math.min(Number(msg.before) || 0, 2000000));
  state.highlights = [...(state.highlights || []), { pid, name: p.name, color: p.color, page, text, before, seq: ++hiSeq }].slice(-60);
  broadcast();
}

function claimPeerId(id) {
  if (!id) return;
  me.peerId = String(id);
  if (!state) return;
  // A name belongs to one player only. Taking one over (a player who inherits the room re-opens it
  // under her own name) must clear it from anyone the state still has on it, or a call would go to
  // the player who left instead of to her.
  let mine = null;
  for (const p of state.players) {
    if (p.peerId === me.peerId && p.pid !== me.pid) p.peerId = '';
    if (p.pid === me.pid) mine = p;
  }
  if (mine && (mine.peerId !== me.peerId || !mine.cam === !localStream)) {
    mine.peerId = me.peerId;
    if (isHost) broadcast();
  }
}

function broadcast() {
  // How far into the round the room is, measured from the round's own first instant (the start of the
  // countdown), so a tab that takes the room over mid-round can put the clock back where it was.
  // The countdown is part of that span, which is why this is not clamped at zero.
  // A tab that has just inherited the room has not set its clock yet (roundStartAt is 0, or belongs
  // to a round it has not begun); it must keep what the last host said rather than invent a number.
  if (state.phase === 'playing' && roundStartAt) state.sinceStartMs = Date.now() - roundStartAt;
  const msg = { t: 'state', state };
  for (const c of conns.values()) if (c.open) c.send(msg);
  onState(state);
}

function pickPair(code) {
  const pool = poolOf(code);
  if (pool.length - used.size < 2) used.clear();
  const pick = () => { let t; do { t = pool[rand(pool.length)]; } while (used.has(t)); used.add(t); return t; };
  return [pick(), pick()];
}

// Chooses the pair for the next round as soon as the language is known, so the waiting room and the
// countdown already name the two articles. A language change simply prepares a different pair.
function hostComposeRound() {
  if (state.phase === 'playing') return;
  [state.nextStart, state.nextTarget] = pickPair(state.lang);
}

function hostStartRound() {
  if (!state.nextStart || !state.nextTarget) hostComposeRound();
  const a = state.nextStart, b = state.nextTarget;
  state.nextStart = state.nextTarget = null;
  state.round++;
  state.start = a; state.target = b; state.phase = 'playing';
  // A fresh round scores everyone who is here for it, late arrivals included.
  for (const p of state.players) if (p.connected) p.since = state.round - 1;
  roundStartAt = Date.now() + COUNTDOWN_MS;
  for (const p of state.players) { p.clicks = 0; p.path = [a]; p.finished = false; p.timeMs = null; p.joinedAt = 0; }
  clearTimeout(limitTimer); clearTimeout(doneTimer);
  limitTimer = setTimeout(hostEndRound, COUNTDOWN_MS + state.settings.limit * 1000 + 1500);
  broadcast();
}

function hostCheckDone() {
  // End the round early only when everyone who is racing this round has arrived. A player who
  // joined mid-round is not counted here: their clock never started, so waiting for them would
  // hold the room up for a round they were never part of.
  const active = state.players.filter(p => p.connected && (p.since < state.round || p.finished));
  if (active.length && active.every(p => p.finished)) { clearTimeout(doneTimer); doneTimer = setTimeout(hostEndRound, 1800); }
}

function hostEndRound() {
  if (state.phase !== 'playing') return;
  clearTimeout(limitTimer); clearTimeout(doneTimer);
  const { factor, limit } = state.settings;
  // Everyone who raced this round is scored: the players who were here for it, anyone who arrived at
  // the target, and anyone who joined mid-round and got far enough to click. A player who arrived
  // mid-round and reached the target in the time that was left counts here too — on the clock they
  // actually had, not on the room's full limit.
  // A round nobody appears in still gets a (lone) row, so every board has someone on it.
  // A player who walked in while this round was running is only on this board if they reached the
  // target: not arriving in the few seconds they had is not a did-not-finish. (`clicks > 0` covers a
  // player who was already clicking when the round ended.)
  const racing = state.players.filter(p => (p.since < state.round && !p.joinedAt) || p.finished || p.clicks > 0);
  const results = (racing.length ? racing : state.players.slice(0, 1))
    .map(p => {
      const secs = p.finished ? (p.timeMs / 1000) : limit;
      return { pid: p.pid, name: p.name, color: p.color, clicks: p.clicks, secs, finished: p.finished,
        late: !!p.joinedAt, lateJoin: !!p.lateJoin, path: p.path,
        score: p.clicks + factor * secs + (p.finished ? 0 : DNF_PENALTY) };
    });
  state.history.push({ start: state.start, target: state.target, lang: state.lang, results });
  state.phase = 'results';
  broadcast();
}

function hostNext() {
  if (state.round >= state.settings.rounds) {
    state.phase = 'final';
    for (const p of state.players) p.since = 0;     // "play again" starts a clean board
    broadcast();
  }
  else hostStartRound();
}

function hostPlayAgain() {
  state.history = []; state.round = 0; state.phase = 'lobby';
  state.players = state.players.filter(p => p.connected);
  for (const p of state.players) p.since = 0;
  hostComposeRound();
  broadcast();
}

// =====================================================================
// Guest: connects to the host's tab, and keeps the room alive when it goes
// =====================================================================
// The room lives under a PeerJS name, NAME or a backup NAME_2, NAME_3… A tab that creates the room
// takes the first free name. A tab that joins walks the names in order until one answers, so the
// whole room always ends up on the same one, even when a crashed host still holds NAME.
// A tab that takes a room over does the same: a silent name is a dead host's reservation, and the
// room simply moves one name along.
let hostConn = null, joinCode = '', joined = false, rejected = false, reconnectTimer = 0;
let joinSlot = 1, joinDeadline = 0, leftRoom = false, handoverRankAt = -1;
// True from the moment this tab starts opening the room itself until it has it: a connection closing
// during that window is part of the attempt, never a fresh "the host left".
let claiming = false;

// Stop trying to stay in the room: used when the player leaves on purpose, and by homeError().
function leaveRoom() {
  leftRoom = true;
  rejected = true;
  stopMedia();
  clearTimeout(reconnectTimer); reconnectTimer = 0;
  if (hostConn) { try { hostConn.close(); } catch {} }
  hostConn = null;
}
function backToHome(text) {
  leaveRoom();
  // Out of the room for good: the next one starts from a fresh code, not this one's name.
  room.code = '';
  homeError(text);
}

// A tab that wants in on a room: create the first free name, or take over a room that is already
// there. This is how both a brand-new host and a player who inherits a room start.
function claimRoom(slot = 1) {
  if (slot > MAX_ROOM_SLOTS) { backToHome(t('errRoomBusy')); return; }
  if (!state) { backToHome(t('errLostRoom')); return; }
  joinCode = state.code;
  hostConn = null;
  claiming = true;
  if (peer && !peer.destroyed) peer.destroy();
  const p = new Peer(slotName(joinCode, slot), peerOptions());
  peer = p;
  let opened = false;
  p.on('open', () => {
    if (peer !== p) return;
    opened = true;
    claiming = false;
    joinSlot = slot;
    isHost = true;
    state.hostMoved = true;
    for (const x of state.players) x.host = x.pid === me.pid;
    const own = state.players.find(x => x.pid === me.pid);
    if (own) own.connected = true;
    wireHostPeer(p);
    wireMedia(p);
    claimPeerId(p.id);
    offline('');
    // Taking the room over ends the hunt: a channel of the old peer closing late must not send the
    // new host back out looking for a room that she is now keeping.
    joinDeadline = 0;
    handoverRankAt = -1;
    // A round that was running keeps running for everyone already in it: their clocks are local.
    // The clock goes back where it was BEFORE the first broadcast, or that first state would say the
    // round began at the beginning of time and the round would end on the spot.
    resumeClock();
    broadcast();
    toast(t('youHostNow'), 7000);
    joined = true;
  });
  p.on('error', err => {
    if (peer !== p) return;
    if (err.type === 'unavailable-id' && !opened) {
      p.destroy();
      // `claiming` stays true through the probe: a channel closing while we ask "is anybody at this
      // name?" is the answer, not a fresh handover.
      // The name may be a live host (someone else got there first, so join them) or a dead tab's
      // reservation (nobody answers, so open the room on the next name along). Keep our own peer
      // until this question is settled, or the first connection made while asking would replace it.
      trySlots(slot, res => {
        if (res.state || res.reject || res.lost) return;
        peer = null; isHost = false;
        claimRoom(slot + 1);
      }, true);
      return;
    }
    if (err.type === 'network' || err.type === 'server-error') toast(t('errServiceDropped'));
  });
}

// Everything a host peer needs, whether it was opened fresh (hostCreate) or inherited (claimRoom).
function wireHostPeer(p) {
  p.on('connection', conn => {
    conn.on('data', msg => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join') hostJoin(conn, msg);
      else if (conn.pid) hostHandle(conn.pid, msg);
    });
    conn.on('close', () => hostDrop(conn));
    conn.on('error', () => hostDrop(conn));
  });
  p.on('disconnected', () => { if (peer === p && !p.destroyed) p.reconnect(); });
  p.on('error', err => {
    if (peer !== p) return;
    if (!state) homeError(t('errRoomOpen'));
    else if (err.type === 'network' || err.type === 'server-error') toast(t('errServiceDropped'));
  });
}

function guestJoin() {
  isHost = false; joined = false; rejected = false;
  // Ask the relay settings once; a slow or missing answer must not hold up the join.
  Promise.race([
    loadRelay().then(servers => { iceServers = servers; }),
    new Promise(r => setTimeout(r, 2500)),
  ]).then(() => connectToHost());
}

function guestPeer() {
  if (peer && !peer.destroyed) return peer;
  const p = new Peer(peerOptions());
  peer = p;
  p.on('open', id => claimPeerId(id));
  wireMedia(p);
  p.on('disconnected', () => { if (peer === p && !p.destroyed) p.reconnect(); });
  p.on('error', err => {
    if (peer !== p) return;
    // Only the very first connection can fail the join: later losses are the handover's business.
    if (!joined && !rejected) backToHome(err.type === 'peer-unavailable' ? t('errNoRoom') : t('errConnect'));
  });
  return p;
}

// Try one room name. Calls done(res) exactly once:
//   { state }  somebody hosts this name and let us in
//   { reject } a host answered but turned us away (room full)
//   { miss }   nobody is at this name
//   { lost }   a host answered, then its tab went away
function trySlot(slot, done, probing = claiming) {
  const p = guestPeer();
  const at = () => {
    if (peer !== p) return;
    const conn = p.connect(slotName(joinCode, slot), { reliable: true, serialization: 'json' });
    hostConn = conn;
    let settled = false;
    const finish = res => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(res);
    };
    const timer = setTimeout(() => { try { conn.close(); } catch {} finish({ miss: true }); }, 7000);
    conn.on('open', () => { clearTimeout(timer); conn.send({ t: 'join', pid: me.pid, name: me.name, peerId: me.peerId || '' }); });
    conn.on('data', msg => {
      if (!msg || typeof msg !== 'object') return;
      // The channel outlives the join: every later state broadcast arrives here too.
      if (msg.t === 'state') {
        if (settled) { if (hostConn === conn && !isHost) onState(msg.state); return; }
        joinSlot = slot;
        finish({ state: msg.state });
        return;
      }
      if (settled && hostConn !== conn) return;
      if (msg.t === 'late') toast(t('joinedLate'));
      else if (msg.t === 'resumed') toast(t('hostMoved', { name: hostName() }), 6000);
      else if (msg.t === 'reject') finish({ reject: msg.reason });
    });
    // The channel outlives the join: after it, a close means the host's tab went away, and that
    // must start the handover. Before it, a close just means this name did not answer.
    const dropped = () => {
      if (peer !== p || hostConn !== conn) return;
      if (settled) { if (joined && !isHost && !probing) hostLost(); return; }
      // While this tab is opening the room itself, a channel that closes is "nobody is at this name",
      // not a handover: the name we are holding is the one that just went quiet.
      finish(joined && !probing ? { lost: true } : { miss: true });
    };
    conn.on('close', dropped);
    conn.on('error', dropped);
  };
  if (p.open) at(); else p.on('open', at);
}

// Walk the room's names until one answers.
function trySlots(slot = 1, onDone, probing = claiming) {
  if (slot > MAX_ROOM_SLOTS) {
    if (onDone) onDone({ miss: true });
    else backToHome(t('errNoRoom'));
    return;
  }
  trySlot(slot, res => {
    if (res.miss) { trySlots(slot + 1, onDone, probing); return; }
    if (res.reject) { backToHome(String(res.reject || t('rejectOther'))); return; }
    // A channel that closed while this tab was only asking "is anybody at this name?" is not a
    // handover: the caller (claimRoom) decides what to do with the answer.
    if (res.lost) { if (!probing) hostLost(); else if (onDone) onDone(res); return; }
    if (res.state) {
      joined = true; joinDeadline = 0; handoverRankAt = -1;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = 0; }
      offline(''); onState(res.state);
    }
    if (onDone) onDone(res);
  });
}

function connectToHost() { trySlots(1); }

// Where we stand in the room: the order players got into it, which is the order handovers go in.
function handoverRank(current) {
  const players = current.players || [];
  // Whoever was hosting is gone; only the players left in the room count, so the first of them is 0.
  // A player who already left (a host who was missed once, then whose row went quiet) cannot take a
  // room over, so their row must not push anyone else back either.
  const gone = (players.find(x => x.host && x.pid !== me.pid) || {}).pid;
  const left = new Set(players.filter(x => x.connected === false).map(x => x.pid));
  left.add(gone);
  const others = players.filter(x => x.pid !== me.pid && !left.has(x.pid));
  const order = (state && state.code === current.code && state.players.length === players.length)
    ? state.players.map(x => x.pid) : players.map(x => x.pid);
  const mine = order.indexOf(me.pid);
  if (mine < 0) return others.length; // a newcomer falls in behind everyone already in the room
  return others.filter(x => order.indexOf(x.pid) < mine).length;
}

// The host's tab is gone. Every player knows the room as it was a moment ago, and its players are
// in a fixed order; the first of them opens the room again on the first free name, and everyone
// else re-joins it. Nothing is lost: the last state each tab received is the state it keeps.
function hostLost() {
  if (isHost || !joined || rejected || leftRoom) return;
  // While this tab is trying to open the room itself, a channel closing is not news: it is the
  // question "is anybody still at this name?" being answered, not the host leaving again.
  if (claiming) return;
  hostConn = null;
  // Who is next in line is decided from the room as it was the moment the host was missed, and kept:
  // a second notice of the same loss must not push the next player back a place and leave the room
  // with nobody to open it.
  if (handoverRankAt < 0) handoverRankAt = handoverRank(state || { code: joinCode, players: [] });
  // The host who left is not in the room any more, whatever the last state said: showing them as away
  // is honest, and it keeps everyone else's place in the line from drifting.
  if (state) {
    const gone = state.players.find(x => x.host && x.pid !== me.pid);
    if (gone) { gone.host = false; gone.connected = false; }
  }
  if (!joinDeadline) joinDeadline = Date.now() + REJOIN_DEADLINE_MS;
  if (Date.now() > joinDeadline) { joined = false; backToHome(t('errLostRoom')); return; }
  offline(t('errHostLeft'));
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = 0;
    if (isHost || !joined) return;
    // Whoever is first re-opens the room; the others find whoever got there first, wherever it is.
    if (handoverRankAt === 0) claimRoom(1);
    else rejoin();
  }, handoverRankAt * HANDOVER_STAGGER_MS + Math.random() * 300);
}

// Look for the room again without ever creating it: a player who is not first in line must not
// end up with two rooms running.
function rejoin(tries = 0) {
  if (isHost || !joined || rejected || leftRoom) return;
  const limit = 6;
  trySlots(1, res => {
    if (res.state || res.reject) return;
    if (tries < limit) {
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => { reconnectTimer = 0; rejoin(tries + 1); }, 1200 + Math.random() * 600);
    } else {
      joined = false; backToHome(t('errLostRoom'));
    }
  });
}

// A tab that took the room over puts the clock back where it was for the round in progress.
function resumeClock() {
  if (!state || state.phase !== 'playing') return;
  clearTimeout(limitTimer); clearTimeout(doneTimer);
  // `sinceStartMs` counts from the start of the round, and the countdown counts as time in it: the
  // clock the players see begins at zero once the countdown ends, and the round has `limit` seconds
  // from there. So the time already spent is what has passed since the round's own first instant.
  // In `sinceStartMs`, zero is the moment the countdown starts and COUNTDOWN_MS is the moment the
  // race does. A tab that takes over during the countdown has spent none of the round yet.
  const budget = COUNTDOWN_MS + state.settings.limit * 1000;
  const spent = Math.min(budget, Math.max(0, Number(state.sinceStartMs) || 0));
  roundStartAt = Date.now() - spent;
  limitTimer = setTimeout(hostEndRound, Math.max(0, budget - spent) + 1500);
}

function send(msg) {
  msg.round = localRound;
  if (isHost) hostHandle(me.pid, msg);
  else if (hostConn && hostConn.open) hostConn.send(msg);
}

// =====================================================================
// Home
// =====================================================================
function homeError(text) {
  if (peer && !peer.destroyed) peer.destroy();
  peer = null; state = null; joined = false; isHost = false;
  clearInterval(tickId); tickId = 0;
  offline('');
  document.body.classList.remove('playing');
  $('homeErr').textContent = text;
  $('createBtn').disabled = $('joinBtn').disabled = false;
  show('home');
  paintLangSwitch();
}

function enter(mode) {
  leftRoom = false;
  $('homeErr').textContent = '';
  if (typeof Peer === 'undefined') { $('homeErr').textContent = t('errNoLibrary'); return; }
  me.name = $('name').value.trim().slice(0, 20);
  if (!me.name) { $('homeErr').textContent = t('errNoName'); $('name').focus(); return; }
  store.set('localStorage', 'wr-name', me.name);
  if (mode === 'join') {
    joinCode = $('code').value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(joinCode)) { $('homeErr').textContent = t('errBadCode'); $('code').focus(); return; }
  }
  $('createBtn').disabled = $('joinBtn').disabled = true;
  beep(660, 0.08);
  if (mode === 'join') { room.code = ''; guestJoin(); }
  else {
    // A new room gets a new code: the last room this tab was in is not it.
    room.code = '';
    hostCreate();
  }
}
$('enter').addEventListener('submit', e => {
  e.preventDefault();
  // Pressing Enter in a field joins when a code is filled in, and creates a room otherwise.
  const typed = document.activeElement && document.activeElement.tagName === 'INPUT';
  const mode = typed ? ($('code').value.trim() ? 'join' : 'create') : (e.submitter && e.submitter.value === 'join' ? 'join' : 'create');
  enter(mode);
});

$('name').value = store.get('localStorage', 'wr-name') || '';
// Closing the host tab no longer ends the room: the next player takes it over. Warn first when
// there are others in it, because the room will miss a beat while the handover happens.
window.addEventListener('beforeunload', e => { if (isHost && state && state.players.filter(p => p.pid !== me.pid).length) { e.preventDefault(); e.returnValue = ''; } });

// =====================================================================
// Rendering
// =====================================================================
const SCREENS = ['home', 'lobby', 'game', 'results', 'final'];
function show(id) { for (const s of SCREENS) $(s).hidden = s !== id; }

// What we had already seen in the previous state, so sounds and animations fire once per change.
let seen = { phase: null, round: 0, lang: null, pids: new Set(), done: new Set() };

function onState(s) {
  state = s;
  // The host keeps the room's list of marks; the marks themselves live on the article, so a change
  // means painting the open page again. Painting only when the list really changed keeps a plain
  // state broadcast (a click, a camera) from touching the article under the reader.
  highlights = Array.isArray(s.highlights) ? s.highlights : [];
  const hiNow = JSON.stringify(highlights.map(h => [h.pid, h.page, h.text, h.before, h.seq]));
  if (hiNow !== hiPainted) { hiPainted = hiNow; paintHighlights(); }
  // The host can switch media off for the whole room: every tab then gives its camera back, because
  // the room's word is the same on every screen. Switching it back on does not turn anyone's camera
  // on: that stays a private decision, one press per player.
  if (!allowOf(s).media && localStream) { stopMedia(); toast(t('mediaBlocked')); syncCam(); return; }
  // Two players can press the camera button at the same instant, both seeing a free place; the room
  // order settles it, and the one who ends up fifth hands the camera back.
  if (localStream && !camSeatPids(s).has(me.pid) && s.players.some(p => p.pid === me.pid)) {
    stopMedia(); toast(t('camFull', { n: MAX_CAMS })); syncCam(); return;
  }
  // Every fresh state may have changed who has a camera on, and who is reachable where.
  syncCam();
  // The room's language wins on every screen; setLang() redraws, so nothing else is done in this call.
  if (s.lang && LANGS[s.lang] && s.lang !== lang) { setLang(s.lang); return; }
  const entered = seen.phase !== s.phase || seen.round !== s.round;
  if (s.phase === 'lobby') {
    localRound = 0;
    if (seen.phase === 'lobby' && s.players.some(p => !seen.pids.has(p.pid) && p.pid !== me.pid)) sfx.join();
    if (seen.phase === 'lobby' && seen.lang && seen.lang !== s.lang) {
      toast(t('langChanged', { lang: LANGS[s.lang].label }));
      langToastAt = Date.now();
    }
  }
  if (s.phase === 'playing') {
    if (localRound !== s.round) beginRound(s);
    else for (const p of s.players) {
      if (p.finished && !seen.done.has(p.pid) && p.pid !== me.pid) { toast(t('madeIt', { name: p.name, n: fmtNum(p.clicks), word: w('click', p.clicks) })); sfx.other(); }
    }
  } else { clearInterval(tickId); tickId = 0; $('countdown').hidden = true; $('banner').hidden = true; }
  document.body.classList.toggle('playing', s.phase === 'playing');
  if (s.phase === 'lobby') renderLobby();
  else if (s.phase === 'playing') renderGame();
  else if (s.phase === 'results') renderResults(entered);
  else renderFinal(entered);
  // The camera controls belong to every screen inside a room, not just the ones that redraw tiles.
  paintCamButtons();
  show(s.phase === 'playing' ? 'game' : s.phase);
  paintLangSwitch();
  if (entered && s.phase !== 'playing') { window.scrollTo(0, 0); if (Date.now() - langToastAt > 1500) $('toast').hidden = true; }
  if (entered && s.phase === 'final') { confetti(150); sfx.win(); }
  seen = { phase: s.phase, round: s.round, lang: s.lang, pids: new Set(s.players.map(p => p.pid)), done: new Set(s.players.filter(p => p.finished).map(p => p.pid)) };
}

const hostName = () => (state.players.find(p => p.host) || {}).name || t('theHost');

function ruleText() {
  const { factor, limit } = state.settings;
  return t('rule', { factor: fmtNum(factor), limit: minLabel(limit), word: w('minute', limit / 60), penalty: DNF_PENALTY });
}

// The language switch is free on the home screen. Inside a room only the host may move it, and only
// from the waiting room or between rounds; a round in progress keeps the language it started with.
function canSetLang() {
  if (!state) return true;
  if (isHost && (state.phase === 'lobby' || state.phase === 'final')) return true;
  toast(t(state.phase === 'playing' || state.phase === 'results' ? 'langLocked' : 'hostPicksLang'));
  return false;
}
function paintLangSwitch() {
  const locked = !!(state && !(isHost && (state.phase === 'lobby' || state.phase === 'final')));
  const box = document.querySelector('.langSwitch');
  box.classList.toggle('locked', locked);
  box.title = t('langTitle');
}

// The language switch listens in i18n.js; this decides whether the change is allowed.
function onLangChosen(next) {
  if (!canSetLang()) return;
  setLang(next);
}

document.addEventListener('langchange', () => {
  paintMute();
  paintWall();
  applyAttribution();
  if (isHost && state) {                  // the room follows the host's pick
    state.lang = lang;
    if (state.phase === 'lobby') hostComposeRound();
    broadcast();
  } else if (state) onState(state);       // guests just redraw whatever is on screen
  else { paintLangSwitch(); $('homeErr').textContent = ''; }  // home: the static copy is already swapped
});

// ---------- waiting room ----------
function renderLobby() {
  const s = state;
  $('lobbyCode').innerHTML = [...s.code].map(ch => `<span>${esc(ch)}</span>`).join('');
  $('peopleHead').textContent = s.players.length === 1 ? t('playersOne') : t('players', { n: fmtNum(s.players.length) });
  // keyed update, so tags already on screen keep bobbing and only new ones pop in
  const ul = $('lobbyPeople'), have = new Map([...ul.children].map(el => [el.dataset.k, el]));
  s.players.forEach((p, i) => {
    let el = have.get(p.pid);
    if (el) have.delete(p.pid);
    else { el = document.createElement('li'); el.className = 'tag'; el.dataset.k = p.pid; el.style.setProperty('--d', (0.45 + (i % 5) * 0.37) + 's'); }
    const html = `${cursor(colorOf(p))}<span class="nm">${esc(p.name)}${p.host ? `<small>${esc(t('host'))}</small>` : ''}${p.pid === me.pid ? `<small>${esc(t('you'))}</small>` : ''}</span>`;
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; el.style.setProperty('--c', colorOf(p)); }
    if (ul.children[i] !== el) ul.insertBefore(el, ul.children[i] || null);
  });
  for (const el of have.values()) el.remove();

  const sync = (el, v) => { el.disabled = !isHost; if (document.activeElement !== el || !isHost) el.value = v; };
  sync($('setRounds'), s.settings.rounds);
  sync($('setLimit'), s.settings.limit);
  sync($('setFactor'), s.settings.factor);
  $('lobbyRule').textContent = ruleText();
  // The host's switches are live on the host's screen and a plain statement of the rules on every
  // other; a guest sees what the room is allowed to use before the race starts.
  const allow = allowOf();
  for (const [id, key] of [['allowMedia', 'media'], ['allowHi', 'highlight']]) {
    const box = $(id);
    box.checked = allow[key];
    box.disabled = !isHost || state.phase !== 'lobby';
    box.parentNode.classList.toggle('on', allow[key]);
  }
  $('allowBox').classList.toggle('hostView', isHost);
  const lock = [];
  if (!allow.media) lock.push(t('allowOffMedia'));
  if (!allow.highlight) lock.push(t('allowOffHi'));
  $('allowWait').hidden = isHost || !lock.length;
  $('allowWait').textContent = lock.join(' · ');
  $('startBtn').hidden = !isHost;
  $('lobbyWait').textContent = isHost
    ? (s.players.length === 1 ? t('startAlone') : '')
    : t('waitingStart', { host: hostName() });
  paintCallTiles();
}
// Only the host decides what the room may use, and only from the waiting room, so everybody can see
// the rules before the race rather than discovering them mid-article.
function setAllow(key, on) {
  if (!isHost || !state || state.phase !== 'lobby') return;
  if (!state.allow) state.allow = { media: true, highlight: true };
  if (!!state.allow[key] === !!on) return;
  state.allow[key] = !!on;
  broadcast();
  // Switching the camera off for the room also switches it off here, at once.
  if (key === 'media' && !on && localStream) { stopMedia(); syncCam(); }
}

function settingsChanged() {
  if (!isHost || !state) return;
  const clamp = (v, lo, hi, d) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  state.settings.rounds = Math.round(clamp(parseFloat($('setRounds').value), 1, 10, state.settings.rounds));
  state.settings.limit = clamp(parseInt($('setLimit').value, 10), 60, 600, 180);
  state.settings.factor = Math.round(clamp(parseFloat($('setFactor').value), 0, 2, state.settings.factor) * 100) / 100;
  store.set('localStorage', 'wr-settings', JSON.stringify({ rounds: state.settings.rounds, limit: state.settings.limit, factor: state.settings.factor }));
  broadcast();
}
for (const id of ['setRounds', 'setLimit', 'setFactor']) $(id).addEventListener('change', settingsChanged);
$('allowMedia').addEventListener('change', e => setAllow('media', e.target.checked));
$('allowHi').addEventListener('change', e => setAllow('highlight', e.target.checked));
$('hiBtnGame').addEventListener('click', highlightSelected);
$('startBtn').addEventListener('click', () => { if (isHost) hostStartRound(); });
// The invite link and the QR code must always agree, so both come from QR.linkFor().
const inviteLink = () => QR.linkFor(state.code, state.lang);
$('copyBtn').addEventListener('click', async () => {
  const link = inviteLink();
  try { await navigator.clipboard.writeText(link); toast(t('inviteCopied')); }
  catch { toast(t('copyManual', { link })); }
});

// ---------- QR codes: the same invite, big enough for a phone across the table ----------
const qr = QR.init({
  // The room on screen, or — before a room exists — the code already typed or scanned into the form.
  getCode: () => (state && state.code) || QR.codeFrom('?room=' + $('code').value),
  getLang: () => roomLang(),
  t,
  screen: () => (state ? (state.phase === 'playing' ? 'game' : state.phase) : 'home'),
});
for (const id of ['homeQrBtn', 'lobbyQrBtn', 'gameQrBtn', 'resQrBtn', 'finQrBtn']) {
  $(id).addEventListener('click', () => qr.open());
}
// A room code typed by hand and a scanned link share one rule, so they can never disagree.
{
  const code = QR.codeFrom(location.search);
  if (code) $('code').value = code;
}

// ---------- the race ----------
let localRound = 0, t0 = 0, my = null, busy = false, tickId = 0, lastCd = null;
// When this tab's own clock started because the player arrived mid-round (0 when they have been in
// the round from the start), so a clock that starts at zero is not mistaken for a countdown.
let lateStart = 0;

function beginRound(s) {
  localRound = s.round;
  const code = s.lang || lang;
  const mine = s.players.find(p => p.pid === me.pid) || {};
  // The room's clock started at the countdown. A player who walked in midway gets their own clock
  // instead, starting when they arrived, and it runs for the same time limit — the advantage of
  // having been there from the start is that your clicks are already counted, not that your clock
  // is shorter. (A player who arrived after the countdown and has been scored since then is not a
  // late arrival any more and uses the room's clock.)
  const late = liveLate(s, mine);
  lateStart = late ? Date.now() : 0;
  t0 = late ? performance.now() : performance.now() - s.sinceStartMs;
  my = {
    clicks: mine.clicks || 0,
    path: mine.path && mine.path.length ? mine.path.slice() : [s.start],
    finished: !!mine.finished, timeMs: mine.timeMs,
    // A late arrival cannot run out of time: their clock starts with them.
    timeUp: false,
  };
  busy = false; lastCd = null;
  $('banner').hidden = true;
  if (my.finished) arrivedBanner();
  $('cdRound').textContent = t('roundOf', { n: s.round, total: s.settings.rounds });
  $('cdStart').textContent = s.start;
  $('cdTarget').textContent = s.target;
  $('cdBlurb').textContent = '';
  $('gTarget').title = '';
  fetchBlurb(s.target, code).then(d => {
    if (localRound !== s.round || !d) return;
    $('cdBlurb').textContent = d.charAt(0).toUpperCase() + d.slice(1);
    $('gTarget').title = d;
  });
  clearArticle();
  const round = s.round;
  setLoading(true);
  fetchArticle(my.path[my.path.length - 1], code)
    .then(art => { if (localRound === round) showArticle(art); })
    .catch(() => toast(t('startFailed')))
    .finally(() => { if (localRound === round) setLoading(false); });
  if (!tickId) tickId = setInterval(tick, 100);
  tick();
}

// Is this player joining a round that is already running? The room says so with `joinedAt`: the host
// stamps it when someone walks in mid-round, and a new round clears it for everybody.
const liveLate = (s, mine) => !!(s && s.phase === 'playing' && mine && mine.joinedAt);

function tick() {
  if (!state || state.phase !== 'playing' || !my) return;
  const el = performance.now() - t0, limitMs = state.settings.limit * 1000;
  // A player who arrived mid-round has no countdown to wait for: their clock is already running.
  $('countdown').hidden = el >= 0 || !!lateStart;
  if (el < 0) {
    const n = Math.ceil(-el / 1000);
    if (n !== lastCd) {
      lastCd = n;
      const c = $('cdNum');
      c.textContent = n;
      c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
      if (n <= 3) sfx.tick();
    }
  } else if (lastCd !== null) { lastCd = null; sfx.go(); }
  const shown = my.finished ? my.timeMs : Math.min(Math.max(el, 0), limitMs);
  $('timer').textContent = fmtClock(shown);
  $('limitFill').style.width = (100 * shown / limitMs) + '%';
  if (!my.finished && !my.timeUp && el >= limitMs) {
    my.timeUp = true;
    const b = $('banner'); b.textContent = t('timeUp'); b.hidden = false;
  }
}

function renderGame() {
  const s = state;
  $('gRound').textContent = t('roundOf', { n: s.round, total: s.settings.rounds });
  $('gStart').textContent = s.start;
  $('gTarget').textContent = s.target;
  $('endBtn').hidden = !isHost;
  $('hudPlayers').innerHTML = s.players.map(p => {
    const mine = p.pid === me.pid && my;
    const clicks = mine ? my.clicks : p.clicks;
    const done = mine ? my.finished : p.finished;
    const time = mine ? my.timeMs : p.timeMs;
    const right = done ? t('doneLine', { clicks: fmtNum(clicks), secs: (time / 1000).toFixed(1) }) : numWord(clicks, 'click');
    const away = p.connected ? '' : ` <span class="away">(${esc(t('away'))})</span>`;
    return `<li class="${mine ? 'me ' : ''}${done ? 'done ' : ''}${p.connected ? '' : 'off'}"><span class="n">${cursor(colorOf(p))}<span>${esc(p.name)}${away}</span></span><span class="c">${right}</span></li>`;
  }).join('');
  // Faces stay on screen through the race, in the small strip over the article.
  paintCallTiles();
  paintCamButtons();
}

// ---------- camera and microphone: the controls ----------
// The button pair sits in the waiting room and in the race bar; both show the same state.
function paintCamButtons() {
  const on = !!localStream;
  const micOn = on && localStream.getAudioTracks().every(t => t.enabled !== false);
  for (const id of ['camBtnLobby', 'camBtnGame']) {
    const el = $(id); if (!el) continue;
    el.setAttribute('aria-pressed', String(on));
    el.classList.toggle('off', !on);
    el.title = on ? t('camOn') : t('camOff');
    el.setAttribute('aria-label', el.title);
    el.hidden = !state;
  }
  const hi = $('hiBtnGame');
  if (hi) {
    const open = !!state && state.phase === 'playing' && allowOf().highlight;
    hi.hidden = !open;
    hi.classList.toggle('off', !open);
    hi.title = t(state && !allowOf().highlight ? 'hiBlocked' : 'hiTitle');
    hi.setAttribute('aria-label', hi.title);
  }
  for (const id of ['micBtnLobby', 'micBtnGame']) {
    const el = $(id); if (!el) continue;
    el.setAttribute('aria-pressed', String(micOn));
    el.classList.toggle('off', !on);
    el.title = micOn ? t('micOn') : t('micOff');
    el.setAttribute('aria-label', el.title);
    el.hidden = !state;
  }
}

async function toggleCam() {
  if (localStream) { stopMedia(); syncCam(); paintCamButtons(); toast(t('camOffToast')); return; }
  // Two reasons a camera cannot go on here, each said plainly rather than by a dead button: the host
  // has switched media off for the room, or four people already have theirs on.
  if (!allowOf().media) { toast(t('mediaBlocked')); return; }
  if (camSeatsLeft() <= 0) { toast(t('camFull', { n: MAX_CAMS })); return; }
  if (await startMedia()) {
    // The room may have filled between the press and the permission prompt; if it did, give the
    // camera straight back rather than push a fifth picture onto everyone.
    if (camSeatsLeft() <= 0 && !(state && state.players.some(p => p.pid === me.pid && p.cam))) {
      stopMedia(); paintCamButtons(); toast(t('camFull', { n: MAX_CAMS })); return;
    }
    syncCam(); paintCamButtons(); toast(t('camOnToast'));
  }
}

function toggleMic() {
  if (!localStream) { toast(t('micNoCam')); return; }
  const tracks = localStream.getAudioTracks();
  if (!tracks.length) return;
  const on = !tracks[0].enabled;
  for (const track of tracks) track.enabled = on;
  paintCamButtons();
  toast(on ? t('micOnToast') : t('micOffToast'));
}

for (const id of ['camBtnLobby', 'camBtnGame']) $(id).addEventListener('click', toggleCam);
for (const id of ['micBtnLobby', 'micBtnGame']) $(id).addEventListener('click', toggleMic);
$('endBtn').addEventListener('click', () => { if (isHost) hostEndRound(); });

function arrivedBanner() {
  const b = $('banner');
  b.textContent = t('reached', { target: state.target, n: fmtNum(my.clicks), word: w('click', my.clicks), secs: (my.timeMs / 1000).toFixed(1) });
  b.hidden = false;
}

const canClick = () => state && state.phase === 'playing' && my && !busy && !my.finished && !my.timeUp && performance.now() - t0 >= 0;

async function go(title, frag) {
  if (!canClick()) return;
  const round = localRound;
  busy = true; setLoading(true);
  my.clicks++;
  const finish = () => {
    my.finished = true;
    my.timeMs = performance.now() - t0;
    send({ t: 'finish', clicks: my.clicks, timeMs: my.timeMs, path: my.path });
    arrivedBanner(); confetti(80); sfx.arrive();
  };
  if (same(title, state.target)) { my.path.push(state.target); finish(); }
  else renderGame();
  try {
    const art = await fetchArticle(title, roomLang());
    if (round !== localRound || state.phase !== 'playing') return;
    if (!my.finished) {
      my.path.push(art.title);
      if (same(art.title, state.target)) finish();
      else send({ t: 'progress', clicks: my.clicks, path: my.path });
    }
    showArticle(art, frag);
  } catch {
    if (round === localRound && !my.finished) {
      my.clicks--;
      renderGame();
      toast(t('loadingFailed'));
    }
  } finally {
    if (round === localRound) { busy = false; setLoading(false); }
  }
}

// ---------- Wikipedia ----------
const cache = new Map();
async function fetchArticle(title, code = roomLang()) {
  const key = code + '|' + normTitle(title);
  if (cache.has(key)) return cache.get(key);
  const url = `${wikiAPI(code)}&action=parse&redirects=1&prop=text%7Cdisplaytitle&disableeditsection=1&page=${encodeURIComponent(title)}`;
  let res;
  for (let attempt = 0; ; attempt++) {   // Wikipedia throttles bursts from one network; wait and retry
    res = await fetch(url);
    if (res.ok || attempt >= 3) break;
    const wait = Math.min(Number(res.headers.get('Retry-After')) || 0, 5) * 1000 || 800 * (attempt + 1);
    await new Promise(r => setTimeout(r, wait));
  }
  if (!res.ok) throw new Error('Wikipedia returned ' + res.status);
  const j = await res.json();
  if (!j.parse) throw new Error(j.error ? j.error.info : 'No article');
  const art = { title: j.parse.title, display: j.parse.displaytitle || esc(j.parse.title), html: j.parse.text, lang: code };
  cache.set(key, art); cache.set(code + '|' + normTitle(art.title), art);
  return art;
}
async function fetchBlurb(title, code = roomLang()) {
  try {
    const res = await fetch(`${wikiAPI(code)}&action=query&prop=description&redirects=1&titles=${encodeURIComponent(title)}`);
    const j = await res.json();
    return (j.query.pages[0] && j.query.pages[0].description) || '';
  } catch { return ''; }
}

const NAMESPACES = {
  en: /^(File|Image|Media|Category|Help|Wikipedia|WP|Special|Template|Talk|Portal|User|Draft|Module|MediaWiki|Book|TimedText|Education[ _]Program|Gadget|[A-Za-z]+[ _]talk):/i,
  vi: /^(Thể[ _]loại|Tập[ _]tin|Hình[ _]ảnh|Phương[ _]tiện|Trợ[ _]giúp|Wikipedia|WP|Đặc[ _]biệt|Bản[ _]mẫu|Thảo[ _]luận|Cổng[ _]thông[ _]tin|Thành[ _]viên|Mô[ _]đun|Chủ[ _]đề|MediaWiki|Book|Gadget):/i,
};
const isArticleLink = (title, code) => !(NAMESPACES[code] || NAMESPACES.en).test(title) && title !== LANGS[code].mainPage.replace(/ /g, '_');
const ARTICLE_CSS = `
:host{display:block}
.wr-page{max-width:980px;margin:0 auto;padding:28px 36px 240px;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#202122;overflow-wrap:break-word}
.wr-page.loading{opacity:.45;pointer-events:none}
h1.wr-title{font:400 2em/1.25 "Linux Libertine",Georgia,"Times New Roman",serif;margin:0;padding-bottom:.12em;border-bottom:1px solid #a2a9b1}
.wr-from{font-size:13px;color:#54595d;margin:.3em 0 1.2em}
.wr-body{overflow-x:auto}
.wr-body::after{content:"";display:block;clear:both}
.wr-license{font-size:12px;color:#72777d;margin-top:3em;border-top:1px solid #eaecf0;padding-top:1em;clear:both}
h2{font:400 1.6em/1.3 "Linux Libertine",Georgia,"Times New Roman",serif;border-bottom:1px solid #a2a9b1;margin:1.2em 0 .4em;padding-bottom:.1em}
h3{font-size:1.2em;margin:1em 0 .3em}
h4,h5,h6{font-size:1.02em;margin:.9em 0 .2em}
p{margin:.5em 0}
a{color:#3366cc;text-decoration:none;cursor:pointer}
a:hover{text-decoration:underline}
a:focus-visible{outline:2px solid #8b3fe0;outline-offset:1px}
img{max-width:100%;height:auto;vertical-align:middle}
ul,ol{margin:.3em 0 .3em 1.6em;padding:0}
li{margin-bottom:.1em}
dd{margin-left:1.6em}
dt{font-weight:bold}
blockquote{margin:1em 2em}
sup,sub{line-height:1}
sup.reference{font-size:80%}
code,pre{font-family:ui-monospace,Consolas,monospace;background:#f8f9fa}
figure{margin:0;max-width:100%}
.infobox,.sidebar{float:right;clear:right;width:22em;max-width:46%;margin:0 0 1em 1.4em;border:1px solid #a2a9b1;background:#f8f9fa;padding:.2em;font-size:88%;line-height:1.5;border-spacing:3px}
.infobox th,.infobox td{vertical-align:top;text-align:left;padding:.15em .3em}
.infobox .infobox-above,.infobox .infobox-title,.infobox .infobox-image,.infobox .infobox-header,.infobox .infobox-subheader,.infobox .infobox-full-data,.infobox caption{text-align:center}
.infobox caption{font-weight:bold;font-size:125%}
.wikitable{border-collapse:collapse;border:1px solid #a2a9b1;background:#f8f9fa;margin:1em 0}
.wikitable th,.wikitable td{border:1px solid #a2a9b1;padding:.2em .4em}
.wikitable th{background:#eaecf0;text-align:center}
.wikitable caption{font-weight:bold}
figure[typeof~="mw:File/Thumb"],figure[typeof~="mw:File/Frame"]{display:table;float:right;clear:right;margin:.4em 0 1.2em 1.4em;border:1px solid #c8ccd1;background:#f8f9fa;padding:3px}
figure.mw-halign-left{float:left;clear:left;margin:.4em 1.4em 1.2em 0}
figure.mw-halign-center,figure.mw-halign-none{float:none;clear:none;margin:.6em auto}
figure.mw-halign-none{margin-left:0}
figcaption{display:table-caption;caption-side:bottom;font-size:88%;line-height:1.4;padding:4px 3px;border:1px solid #c8ccd1;border-top:0;background:#f8f9fa}
figure[typeof~="mw:File"]:not([typeof~="mw:File/Thumb"]):not([typeof~="mw:File/Frame"]) figcaption{display:none}
.thumb{margin-bottom:1em}
.tright,.floatright{float:right;clear:right;margin:.4em 0 1em 1.4em}
.tleft,.floatleft{float:left;clear:left;margin:.4em 1.4em 1em 0}
.thumbinner{border:1px solid #c8ccd1;background:#f8f9fa;padding:3px;font-size:94%;max-width:100%}
.thumbcaption{font-size:88%;line-height:1.4;padding:3px}
.hatnote{font-style:italic;padding-left:1.6em;margin-bottom:.5em}
.reflist,.references,.refbegin{font-size:90%}
.gallery{list-style:none;margin:1em 0;padding:0}
.gallerybox{display:inline-block;vertical-align:top;margin:4px}
.gallerytext{font-size:88%}
.nowrap{white-space:nowrap}
.shortdescription,.mw-empty-elt,.mw-collapsible-toggle,.geo-nondefault,.geo-multi-punct,.mw-cite-backlink .cite-accessibility-label{display:none}
`;

const shadow = $('article').attachShadow({ mode: 'open' });
shadow.innerHTML = `<style>${ARTICLE_CSS}</style><div class="wr-page"><h1 class="wr-title"></h1><p class="wr-from" data-role="credit">From Wikipedia, the free encyclopedia</p><div class="wr-body mw-parser-output"></div><p class="wr-license" data-role="license">Text from Wikipedia, available under the Creative Commons Attribution-ShareAlike 4.0 License.</p></div>`;
const pageEl = shadow.querySelector('.wr-page'), titleEl = shadow.querySelector('.wr-title'), bodyEl = shadow.querySelector('.wr-body');

let lastArtLang = null;
function applyAttribution() {
  const code = LANGS[lastArtLang] ? lastArtLang : roomLang();
  pageEl.lang = LANGS[code].htmlLang;
  for (const role of ['credit', 'license']) {
    const el = shadow.querySelector(`[data-role="${role}"]`);
    el.lang = LANGS[code].htmlLang;
    el.textContent = t(role);
  }
}
applyAttribution();

function setLoading(on) { $('loadbar').hidden = !on; pageEl.classList.toggle('loading', on); }
function clearArticle() { titleEl.textContent = ''; bodyEl.textContent = ''; hiPainted = ''; }

function showArticle(art, frag) {
  const code = art.lang || roomLang();
  lastArtLang = code;
  const doc = new DOMParser().parseFromString(art.html, 'text/html');
  doc.querySelectorAll('script,link,meta,form,input,button,iframe,object,embed,.mw-editsection,.navbox,.navbox-styles,.ambox,.side-box,.sistersitebox,.authority-control,.portal-bar,.mw-indicators').forEach(n => n.remove());
  doc.querySelectorAll('area').forEach(a => a.removeAttribute('href'));
  for (const el of doc.body.querySelectorAll('*')) {
    for (const at of [...el.attributes]) if (at.name.startsWith('on')) el.removeAttribute(at.name);
  }
  // links to other articles are the moves of the game; everything else is stripped
  for (const a of doc.querySelectorAll('a')) {
    const href = a.getAttribute('href') || '';
    a.removeAttribute('target');
    if (href.startsWith('#')) {            // footnote or section jump on the same page: free
      try { a.dataset.frag = decodeURIComponent(href.slice(1)); } catch { a.dataset.frag = href.slice(1); }
      a.setAttribute('href', '#');
      continue;
    }
    const m = href.match(/^\/wiki\/([^#?]+)(?:#(.*))?$/);
    if (m) {
      let title = m[1], target = m[2] || '';
      try { title = decodeURIComponent(title); target = decodeURIComponent(target); } catch {}
      if (isArticleLink(title, code)) {
        a.dataset.title = title.replace(/_/g, ' ');
        if (target) a.dataset.frag = target;
        a.setAttribute('href', '#');
        continue;
      }
    }
    a.replaceWith(...a.childNodes);          // external, file, red and special links are not playable
  }
  const host = LANGS[code].wikiHost;
  const abs = v => v.replace(/(^|,\s*)\/\//g, '$1https://').replace(/(^|,\s*)\/(?!\/)/g, `$1https://${host}/`);
  for (const el of doc.querySelectorAll('img,source,video,audio')) {
    for (const at of ['src', 'srcset', 'poster']) { const v = el.getAttribute(at); if (v) el.setAttribute(at, abs(v)); }
    if (el.tagName === 'IMG') el.setAttribute('loading', 'lazy');
  }
  applyAttribution();
  titleEl.innerHTML = art.display;
  bodyEl.replaceChildren(...doc.body.childNodes);
  $('article').scrollTop = 0;
  if (frag) jump(frag);
  paintHighlights();
}
function jump(id) { const el = shadow.getElementById(id) || shadow.getElementById(id.replace(/ /g, '_')); if (el) el.scrollIntoView(); }

// ---------- highlights ----------
// A player marks a passage in the article and the whole room sees it picked out in their colour.
// Only a short description travels — which article, the words, and how far into the page they were —
// never the article itself, so the mark lands even where Wikipedia rendered the page a little
// differently on two screens.
let highlights = [];       // { pid, name, color, page, text, before, seq }
let hiSeq = 0;             // a fresh number per mark, so the same words can be marked twice
let hiPainted = '';        // what the article shows now, so a state that changes nothing draws nothing

const HI_CSS = 'mark.wr-hi{background:var(--hi-bg,#ffdd33);color:inherit;padding:0 .06em;border-radius:2px;box-decoration-break:clone;-webkit-box-decoration-break:clone}';
const normHi = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Every place a quote appears in the article body, with how far into the text it starts.
function findAllText(quote) {
  const want = normHi(quote);
  const out = [];
  if (!want) return out;
  const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT);
  let node, seen = 0;
  while ((node = walker.nextNode())) {
    const raw = node.nodeValue || '';
    if (raw) {
      const low = raw.toLowerCase();
      let i = 0;
      while ((i = low.indexOf(want, i)) >= 0) { out.push({ node, start: i, end: i + want.length, at: seen + i }); i += want.length; }
      seen += raw.length;
    }
  }
  return out;
}
// Where in this rendering of the article the quote was selected: the stored character count picks
// between the appearances of the same words.
function locateQuote(quote, before) {
  const said = findAllText(quote);
  if (!said.length) return null;
  const at = Number(before) || 0;
  let best = said[0], gap = Math.abs(said[0].at - at);
  for (const spot of said) { const d = Math.abs(spot.at - at); if (d < gap) { best = spot; gap = d; } }
  return best;
}
// How far into the article's text the selected words begin, stored so the mark can be found again.
function charsBefore(quote) {
  const want = normHi(quote);
  const spot = want ? findAllText(quote)[0] : null;
  return spot ? spot.at : 0;
}
function paintHighlights() {
  if (!shadow.querySelector('style[data-hi]')) {
    const st = document.createElement('style');
    st.dataset.hi = '1';
    st.textContent = HI_CSS;
    shadow.insertBefore(st, shadow.firstChild);
  }
  // Take the last painting apart, then draw the whole list again from scratch: a handful of marks at
  // most, and it cannot leave half an old one behind.
  for (const mark of [...bodyEl.querySelectorAll('mark.wr-hi')]) {
    const parent = mark.parentNode;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
  const page = normTitle((state && state.start) || '');
  for (const h of highlights) drawHighlight(h, page);
}
function drawHighlight(h, page) {
  if (h.page !== page) return;
  const spot = locateQuote(h.text, h.before);
  if (!spot) return;
  const mark = document.createElement('mark');
  mark.className = 'wr-hi';
  mark.dataset.pid = h.pid;
  mark.dataset.hi = String(h.seq || '');
  mark.style.setProperty('--hi-bg', colorOf(h));
  mark.title = h.name || '';
  try {
    const range = document.createRange();
    range.setStart(spot.node, spot.start);
    range.setEnd(spot.node, spot.end);
    range.surroundContents(mark);
  } catch { /* a quote that crosses an element border is left undrawn rather than broken */ }
}

// The passage the player selected, if it is inside the article and worth sharing.
function selectionQuote() {
  const sel = (shadow.getSelection && shadow.getSelection()) || (document.getSelection && document.getSelection()) || window.getSelection();
  if (!sel || sel.isCollapsed) return '';
  const text = String(sel.toString() || '');
  if (normHi(text).length < 4 || text.length > 240) return '';
  for (let n = sel.anchorNode; n; n = n.parentNode) if (n === bodyEl) return text;
  return '';
}
function canHighlight() {
  if (!state) return false;
  if (!allowOf().highlight) { toast(t('hiBlocked')); return false; }
  if (state.phase !== 'playing') { toast(t('hiPlaying')); return false; }
  return true;
}
function highlightSelected() {
  if (!canHighlight()) return;
  const text = selectionQuote();
  if (!text) { toast(t('hiSelect')); return; }
  const page = normTitle((state && state.start) || '');
  send({ t: 'highlight', page, text, before: charsBefore(text) });
}

function onLink(e) {
  const a = e.target.closest && e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  if (e.type !== 'click') return;
  if (a.dataset.title) go(a.dataset.title, a.dataset.frag);
  else if (a.dataset.frag) jump(a.dataset.frag);
}
shadow.addEventListener('click', onLink);
shadow.addEventListener('auxclick', onLink);

// ---------- round results ----------
// Every player's races added up. `rounds` is how many of the room's rounds actually scored this
// player: someone who joined halfway has a smaller number here, which is what lets the final board
// compare averages rather than totals — a player who raced two rounds well can outrank one who
// raced five rounds badly, and nobody is punished for having been in the room from the start.
function totals(s) {
  const m = new Map();
  for (const h of s.history) for (const r of h.results) {
    const t2 = m.get(r.pid) || { pid: r.pid, name: r.name, color: r.color, rounds: 0, late: 0, lateJoin: false, clicks: 0, secs: 0, score: 0, finishes: 0 };
    t2.name = r.name; t2.rounds += 1; t2.late += r.late ? 1 : 0; t2.lateJoin = t2.lateJoin || !!r.lateJoin;
    t2.clicks += r.clicks; t2.secs += r.secs; t2.score += r.score; t2.finishes += r.finished ? 1 : 0;
    m.set(r.pid, t2);
  }
  // The mean score of the rounds this player raced: the number the board is ordered by.
  for (const t2 of m.values()) t2.avg = t2.rounds ? t2.score / t2.rounds : 0;
  return [...m.values()];
}
const stat = (value, label, cls = '') => `<div class="stat ${cls}"><b>${value}</b><small>${label}</small></div>`;
// A small label after the name: "you" for this tab, and "joined late" for a player whose first
// scored round was one that was already running when they walked in. Both are quiet on purpose —
// the board is about the racing, and the label is an explanation, not a mark against anyone.
// The round board passes a result row (it says what happened in this round); the final board passes
// a totals row with a `rounds` count (it says what this player has been through all game). Same
// label, two sentences: "came in mid-round" beats "joined late" on a board about one round.
const lateLabel = r => {
  if (!r) return '';
  const perRound = !('rounds' in r);
  if (perRound) return r.late ? `<span class="late" title="${esc(t('lateTitleRound'))}">${esc(t('lateTagRound'))}</span>` : '';
  return r.lateJoin ? `<span class="late" title="${esc(t('lateTitle'))}">${esc(t('lateTag'))}</span>` : '';
};
const whoLine = r => `<div class="nmline">${cursor(colorOf(r))}<span>${esc(r.name)}</span>${r.pid === me.pid ? `<span class="you">${esc(t('you'))}</span>` : ''}${lateLabel(r)}</div>`;

function renderResults(entered) {
  const s = state, h = s.history[s.history.length - 1], n = s.history.length;
  const tot = new Map(totals(s).map(x => [x.pid, x]));
  const last = n >= s.settings.rounds;
  $('resTitle').textContent = t('roundResults', { n });
  $('resRoute').innerHTML = `<u>${esc(h.start)}</u><span aria-hidden="true">&rarr;</span><mark>${esc(h.target)}</mark>`;
  const body = $('resBody');
  body.classList.toggle('enter', entered);
  body.innerHTML = [...h.results].sort((a, b) => a.score - b.score).map((r, i) => {
    const path = r.path.map((title, k) => r.finished && k === r.path.length - 1 ? `<mark>${esc(title)}</mark>` : `<u>${esc(title)}</u>`).join('<i>&rarr;</i>');
    return `<li class="row" style="--c:${colorOf(r)};--i:${i}">
      <span class="rank">${i + 1}</span>
      <div class="who">${whoLine(r)}<div class="path">${path}</div></div>
      ${stat(fmtNum(r.clicks), w('click', r.clicks))}
      ${r.finished ? stat(r.secs.toFixed(1), t('seconds')) : stat(`<span class="dnf">${esc(t('dnf'))}</span>`, t('outOfTime'))}
      ${stat(fmtScore(r.score), t('points'), 'score')}
      ${stat(fmtScore(tot.get(r.pid).avg), t('avgSoFar'), 'total')}
    </li>`;
  }).join('');
  $('resRule').textContent = ruleText();
  $('nextBtn').hidden = !isHost;
  $('nextBtn').textContent = last ? t('showFinal') : t('startRound', { n: n + 1 });
  // A player who arrived after this round began has no entry in it: say so, rather than letting
  // them wonder where their name went.
  $('resWait').textContent = !h.results.some(r => r.pid === me.pid) ? t('noRoundForYou')
    : isHost ? '' : t(last ? 'waitingFinal' : 'waitingNext', { host: hostName() });
}
$('nextBtn').addEventListener('click', () => { if (isHost) hostNext(); });

// ---------- final results ----------
const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 1.5 4 14h6.5l-1.5 8.5L19 9.5h-6.5z" fill="#0d1233"/></svg>';
function renderFinal(entered) {
  const s = state, all = totals(s), n = s.history.length;
  // The final board is ordered by the average round, not the total: a player who joined late has
  // fewer rounds behind them, and comparing totals would simply rank the room by who arrived first.
  const byScore = [...all].sort((a, b) => a.avg - b.avg || b.finishes - a.finishes || a.clicks - b.clicks);
  const best = key => [...all].sort((a, b) => b.finishes - a.finishes || a[key] - b[key])[0];
  const win = byScore[0], fast = best('secs'), few = best('clicks');
  $('finTitle').textContent = t('wins', { name: win.name });
  $('finSub').textContent = t('winsSub', { points: fmtScore(win.avg), rounds: numWord(win.rounds, 'round') });
  $('finSupers').innerHTML = fast.finishes === 0
    ? `<div class="award none"><p class="name">${esc(t('noneTitle'))}</p><p class="how">${esc(t('noneHow'))}</p></div>`
    : `<div class="award"><span class="ico">${BOLT}</span><p class="what">${esc(t('fastest'))}</p><p class="name">${esc(fast.name)}</p><p class="how">${esc(t('fastestHow', { secs: fast.secs.toFixed(1), n: fmtNum(n), word: w('round', n) }))}</p></div>
       <div class="award"><span class="ico">${cursor('#fff')}</span><p class="what">${esc(t('fewestClicks'))}</p><p class="name">${esc(few.name)}</p><p class="how">${esc(t('fewestHow', { n: fmtNum(few.clicks), word: w('click', few.clicks), rounds: numWord(n, 'round') }))}</p></div>`;
  const body = $('finBody');
  body.classList.toggle('enter', entered);
  body.innerHTML = byScore.map((x, i) => `<li class="row" style="--c:${colorOf(x)};--i:${i + 4}">
      <span class="rank">${i + 1}</span>
      <div class="who">${whoLine(x)}</div>
      ${stat(`${x.finishes}/${x.rounds}`, t('finished'))}
      ${stat(fmtNum(x.clicks), w('click', x.clicks))}
      ${stat(x.secs.toFixed(1), t('seconds'))}
      ${stat(fmtScore(x.avg), t('pointsPerRound'), 'score')}
    </li>`).join('');
  $('finRule').textContent = ruleText();
  $('againBtn').hidden = !isHost;
  $('finWait').textContent = isHost ? '' : t('waitingAgain', { host: hostName() });
}
$('againBtn').addEventListener('click', () => { if (isHost) hostPlayAgain(); });

// A host may change their mind between rounds; the round-pair is re-picked in the langchange
// handler above, so the words on screen and the articles can never disagree.
document.addEventListener('langpicked', e => onLangChosen(e.detail));
document.addEventListener('langchange', () => qr.refresh());

// first paint of the language switch (locked or not) once everything is defined
paintLangSwitch();
