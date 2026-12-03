// A fake browser and a fake PeerJS signalling network, big enough to run Game9KWikiRace's real
// code. Two kinds of test use it:
//   - the game itself (data channels between tabs): joining, late joins, host handover, races;
//   - media (peer.call / peer.answer): who sees whose face, the four-camera rule, the host's switches.
// Nothing here knows about the app's internals: a "tab" is a jsdom window with index.html's body and
// the app's scripts loaded in the same order as the page.
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP_FILES = ['pool.js', 'pool.vi.js', 'i18n.js', 'qr.js', 'relay.js', 'app.js'];
const html = read('index.html');

/* ------------------------------------------------------------------ fake network */

function makeNetwork() {
  const net = {
    peers: new Map(),        // id -> peer, or null while a host is mid-handover
    conns: [],               // every connection ever opened
    calls: [],               // every media call ever opened
    connSeq: 0,
    callSeq: 0,
    mediaAsked: 0,           // how many times a tab asked the browser for a camera
    wired: {},               // which events any peer ever had a handler for
    log: [],
  };

  // A tab that has left for good: its name is taken again, so nobody can open it, and it never
  // answers anything.
  net.gone = new Set();

  // A tab closing: its name is free again (a real signalling server drops the reservation with the
  // socket), and every channel it was an end of breaks, which is what starts the handover.
  net.destroyPeer = id => {
    const p = net.peers.get(id);
    if (!p) return;
    p.handlers = {};               // no more callbacks from the dead peer itself
    net.peers.delete(id);
    if (p.destroyed !== true) { p.destroyed = true; p.open = false; }
    for (const c of [...net.conns]) {
      if (c.closed) continue;
      if (c.me === p || (c.other && c.other.me === p) || c.peer === id) c.close();
    }
    for (const c of [...net.calls]) if (!c.closed && (c.callerPeer === p || c.calleeId === id)) c.close();
  };
  return net;
}

function FakePeer(net) {
  const peer = {
    id: '',
    open: false,
    destroyed: false,
    handlers: {},
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); (net.wired[ev] = (net.wired[ev] || 0) + 1); return this; },
    emit(ev, arg) { for (const fn of [...(this.handlers[ev] || [])]) fn(arg); },
    fail(type) { this.emit('error', { type }); },
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true; this.open = false;
      if (net.peers.get(this.id) === this) net.peers.delete(this.id);
      net.gone.add(this.id);
      for (const c of [...net.conns]) if (c.open && c.me === this) c.close();
      for (const c of [...net.calls]) if (!c.closed && c.callerPeer === this) c.close();
    },
    reconnect() {},
    /* one tab calls another: the offer carries whatever stream was passed at call time */
    call(peerId, stream) {
      if (this.destroyed || !this.open) throw new Error('peer is not open');
      const callee = net.peers.get(peerId);
      const call = {
        kind: 'media', incoming: false, callerPeer: this, peer: peerId, calleeId: peerId,
        connectionId: 'c' + (++net.callSeq),
        stream: stream || null,          // what this end sends
        remoteStream: null,              // what arrives from the other end
        closed: false, answered: false,
        handlers: {},
        on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; },
        emit(ev, arg) { for (const fn of [...(this.handlers[ev] || [])]) fn(arg); },
        close() {
          if (this.closed) return;
          this.closed = true;
          this.emit('close');
          if (this.inbound) this.inbound.closed = true;
          if (this.outbound) this.outbound.closed = true;
        },
      };
      net.calls.push(call);
      if (!callee) {
        // Nobody there: the call hangs, exactly as PeerJS leaves it. It is never answered.
        return call;
      }
      const inbound = {
        kind: 'media', incoming: true, inbound: true, outbound: call, peer: this.id,
        connectionId: call.connectionId,
        stream: call.stream,             // what the caller is sending
        remoteStream: null,              // what the answerer sends back
        closed: false, answered: false,
        handlers: {},
        on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; },
        emit(ev, arg) { for (const fn of [...(this.handlers[ev] || [])]) fn(arg); },
        close() {
          if (this.closed) return;
          this.closed = true;
          this.emit('close');
          if (!call.closed) { call.closed = true; call.emit('close'); }
        },
        // The callee answers with its own stream (or none). Each end then receives the OTHER end's
        // picture — never its own: that is the whole point of a call.
        answer(stream) {
          if (this.answered) return;
          this.answered = true; call.answered = true;
          this.remoteStream = stream || null;
          call.remoteStream = call.stream || null;
          setTimeout(() => {
            if (this.closed) return;
            if (call.remoteStream) call.emit('stream', call.remoteStream);
            if (this.remoteStream) this.emit('stream', this.remoteStream);
          }, 0);
        },
      };
      call.outbound = inbound;
      net.calls.push(inbound);
      setTimeout(() => { if (!callee.destroyed) callee.emit('call', inbound); }, 0);
      return call;
    },
    /* a data channel */
    connect(peerId, opts) {
      if (this.destroyed || !this.open) throw new Error('peer is not open');
      const self = this;
      const conn = {
        kind: 'data', peer: peerId, me: self, callerPeer: self, connectionId: 'k' + (++net.connSeq),
        open: false, closed: false, other: null, pid: null, handlers: {},
        on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; },
        emit(ev, arg) { for (const fn of [...(this.handlers[ev] || [])]) fn(arg); },
        send(msg) {
          if (!this.open) throw new Error('connection is not open');
          const wire = JSON.parse(JSON.stringify(msg));
          setTimeout(() => {
            if (this.closed || !this.other || this.other.closed) return;
            this.other.emit('data', JSON.parse(JSON.stringify(wire)));
          }, 0);
        },
        close() {
          if (this.closed) return;
          this.closed = true; this.open = false;
          this.emit('close');
          if (this.other && !this.other.closed) { this.other.closed = true; this.other.open = false; this.other.emit('close'); }
        },
      };
      net.conns.push(conn);
      const host = peerId ? net.peers.get(peerId) : null;
      setTimeout(() => {
        if (conn.closed) return;
        if (!host || host.destroyed) { conn.emit('close'); conn.closed = true; return; }
        const inbound = {
          kind: 'data', peer: self.id, me: host, connectionId: conn.connectionId,
          open: true, closed: false, other: conn, pid: null, handlers: {},
          on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; },
          emit(ev, arg) { for (const fn of [...(this.handlers[ev] || [])]) fn(arg); },
          send(msg) {
            if (!this.open) throw new Error('connection is not open');
            const wire = JSON.parse(JSON.stringify(msg));
            setTimeout(() => {
              if (this.closed || !this.other || this.other.closed) return;
              this.other.emit('data', JSON.parse(JSON.stringify(wire)));
            }, 0);
          },
          close() {
            if (this.closed) return;
            this.closed = true; this.open = false;
            this.emit('close');
            if (this.other && !this.other.closed) { this.other.closed = true; this.other.open = false; this.other.emit('close'); }
          },
        };
        net.conns.push(inbound);
        conn.other = inbound;
        conn.open = true;
        host.emit('connection', inbound);
        conn.emit('open');
      }, 0);
      return conn;
    },
  };
  return peer;
}

/* ------------------------------------------------------------------ fake camera */

function FakeMedia() {
  const track = kind => ({ kind, enabled: true, readyState: 'live', stop() { this.readyState = 'ended'; } });
  return {
    stream: {
      __fake: true, id: 'stream-' + Math.random().toString(36).slice(2, 8),
      getTracks() { return [this.a, this.v]; },
      getAudioTracks() { return [this.a]; },
      getVideoTracks() { return [this.v]; },
      a: track('audio'), v: track('video'),
    },
  };
}

/* ------------------------------------------------------------------ one tab */

function makeWindow(net, opts = {}) {
  const logs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', err => logs.push('jsdomError: ' + (err && err.message)));
  vc.on('error', (...a) => logs.push('error: ' + a.join(' ')));
  vc.on('warn', (...a) => logs.push('warn: ' + a.join(' ')));
  const dom = new JSDOM(html.replace(/<script[^>]*><\/script>/g, ''), {
    url: 'https://example.org/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(w) {
      // PeerJS: the module-level constructor the app expects.
      w.Peer = function (idOrOpts, maybeOpts) {
        const p = FakePeer(net);
        const wanted = typeof idOrOpts === 'string' ? idOrOpts : '';
        p.id = wanted || 'peer-' + (++net.connSeq);
        if (typeof idOrOpts === 'string' && net.peers.has(wanted)) {
          setTimeout(() => p.fail('unavailable-id'), 0);
          return p;
        }
        if (typeof idOrOpts === 'string' && net.gone.has(wanted)) {
          setTimeout(() => p.fail('unavailable-id'), 0);
          return p;
        }
        net.peers.set(p.id, p);
        setTimeout(() => { p.open = true; p.emit('open', p.id); }, 0);
        return p;
      };
      // The QR encoder works on bytes; jsdom does not carry the Node text classes over.
      w.TextEncoder = global.TextEncoder;
      w.TextDecoder = global.TextDecoder;
      // Camera and microphone.
      w.navigator.mediaDevices = {
        getUserMedia() {
          net.mediaAsked++;
          if (opts.denyMedia) { const e = new Error('denied'); e.name = 'NotAllowedError'; return Promise.reject(e); }
          return Promise.resolve(FakeMedia().stream);
        },
      };
      // Network the app touches on load: Wikipedia is never fetched in tests.
      w.fetch = () => Promise.resolve({ ok: false, status: 503, headers: { get: () => '0' }, json: async () => ({}) });
      w.AbortController = w.AbortController || function () { return { signal: {}, abort() {} }; };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
      w.scrollTo = () => {};
      // jsdom has no <dialog>: show/open/close are the three things the QR dialog uses.
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; };
      // jsdom cannot draw: the QR canvas only needs to accept a context and a size.
      w.HTMLCanvasElement.prototype.getContext = function () {
        return { fillStyle: '', fillRect() {}, clearRect() {}, drawImage() {}, getImageData: () => ({ data: [] }), putImageData() {}, createImageData: () => ({ data: [] }), beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, setTransform() {}, canvas: this };
      };
      w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
      // <video> in jsdom cannot play: play() returns undefined instead of a promise.
      w.HTMLMediaElement.prototype.play = function () { this.__playing = true; return Promise.resolve(); };
      w.HTMLMediaElement.prototype.pause = function () { this.__playing = false; };
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.Element.prototype.scrollIntoView = function () {};
      w.AudioContext = function () { throw new Error('no audio in tests'); };
      w.console = {
        log: (...a) => logs.push(a.join(' ')),
        info: (...a) => logs.push(a.join(' ')),
        warn: (...a) => logs.push('warn: ' + a.join(' ')),
        error: (...a) => logs.push('error: ' + a.join(' ')),
      };
      if (opts.storage) Object.assign(w.localStorage, opts.storage);
    },
  });
  const w = dom.window;
  for (const f of APP_FILES) {
    const el = w.document.createElement('script');
    el.textContent = read(f);
    w.document.body.append(el);
  }
  return { d: w.document, w, logs, net };
}

/* ------------------------------------------------------------------ small helpers */

const wait = ms => new Promise(r => setTimeout(r, ms));

async function until(check, ms = 3000, step = 15) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (check()) return true; } catch (e) { /* a throw is just "not yet" */ }
    await wait(step);
  }
  return false;
}

// Fill in the name and press a button on the home screen, then wait for the room to exist.
async function createRoom(tab, name, opts = {}) {
  tab.d.getElementById('name').value = name;
  tab.d.getElementById('createBtn').click();
  await until(() => tab.w.eval('!!state && state.phase === "lobby"'), opts.ms || 6000);
  return tab.w.eval('state && state.code');
}

async function joinRoom(tab, code, name, opts = {}) {
  tab.d.getElementById('name').value = name;
  tab.d.getElementById('code').value = code;
  tab.d.getElementById('joinBtn').click();
  await until(() => tab.w.eval('!!state && !!hostConn'), opts.ms || 8000);
  return tab.w.eval('state && state.code');
}

// A tab's own view of the room: how many faces it draws that are not its own.
const otherTiles = (tab, strip) => tab.d.querySelectorAll(`#${strip} .cam:not(.own)`).length;
const tiles = (tab, strip) => tab.d.querySelectorAll(`#${strip} .cam`).length;

module.exports = { makeNetwork, makeWindow, wait, until, createRoom, joinRoom, otherTiles, tiles, FakeMedia };
