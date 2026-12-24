'use strict';
// Sprachchat und Bildschirm teilen. Ton und Bild laufen direkt zwischen den PCs (WebRTC, verschluesselt mit DTLS-SRTP).
// Der Server vermittelt nur den Verbindungsaufbau, und auch den sieht er nicht: Die Vermittlung ist mit dem Raumschluessel
// verschluesselt und vom Geraet unterschrieben. So kann niemand dazwischen die Pruefsummen der Verbindung austauschen.
const Voice = (() => {
  const st = { room: null, muted: false, deaf: false, screen: null, cam: null, peers: new Map(), speaking: new Set(), local: null, ice: [], level: 0, jam: null, jams: new Map() };
  let ctx = null, timer = 0;
  const hooks = { change: () => {}, level: () => {} };
  const cfg = () => soc().voice;
  const changed = () => hooks.change();

  // ---- Mikrofon: Aufnahme, Pegel, Rauschsperre ----
  async function openMic() {
    const v = cfg(), want = id => ({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: v.ec, noiseSuppression: v.ns, autoGainControl: v.agc }, video: false });
    let raw;
    try { raw = await navigator.mediaDevices.getUserMedia(want(v.input)); }
    catch (e) {
      if (v.input && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) raw = await navigator.mediaDevices.getUserMedia(want(''));   // gemerktes Mikrofon ist weg: Standard nehmen
      else if (e.name === 'NotAllowedError' && S.micAllowed) throw Object.assign(new Error('Windows gibt das Mikrofon nicht frei. Schalte in Windows unter Datenschutz und Sicherheit › Mikrofon den Zugriff für Desktop-Apps ein.'), { micBlocked: true });
      else throw new Error(e.name === 'NotAllowedError' ? 'Ohne das Mikrofon geht der Sprachchat nicht. Beim nächsten Beitreten fragt Game Hub noch einmal.' : e.name === 'NotFoundError' ? 'Kein Mikrofon gefunden.' : 'Das Mikrofon lässt sich nicht öffnen (' + e.name + ').');
    }
    ctx = ctx || new AudioContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const src = ctx.createMediaStreamSource(raw), an = ctx.createAnalyser(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
    an.fftSize = 512; src.connect(an); src.connect(gain); gain.connect(dest);
    st.local = { raw, out: dest.stream, an, gain, src, until: 0 };
  }
  function closeMic() { if (!st.local) return; st.local.raw.getTracks().forEach(t => t.stop()); st.local.out.getTracks().forEach(t => t.stop()); try { st.local.src.disconnect(); } catch (e) { } st.local = null; }
  async function reopenMic() {   // nach geaenderten Einstellungen: neues Mikrofon in die laufenden Verbindungen legen
    if (!st.room) return;
    const old = st.local; st.local = null;
    try { await openMic(); } catch (e) { st.local = old; throw e; }
    const track = st.local.out.getAudioTracks()[0];
    for (const p of st.peers.values()) for (const s of p.pc.getSenders()) if (s.track && s.track.kind === 'audio') await s.replaceTrack(track);
    old.raw.getTracks().forEach(t => t.stop()); old.out.getTracks().forEach(t => t.stop());
    applyMute();
  }
  const rms = an => { const b = new Float32Array(an.fftSize); an.getFloatTimeDomainData(b); let s = 0; for (const x of b) s += x * x; return Math.sqrt(s / b.length); };
  function tick() {
    const now = performance.now(), v = cfg(), talk = new Set();
    if (st.local) {
      st.level = rms(st.local.an);
      // Rauschsperre: unter der Schwelle wird nichts gesendet. Im Hintergrund laufen Zeitgeber ungenau, dann bleibt sie offen.
      if (st.level > v.gate) st.local.until = now + 350;
      const open = !v.gateOn || document.hidden || now < st.local.until;
      st.local.gain.gain.value = open ? 1 : 0;
      if (!st.muted && st.level > Math.max(.012, v.gateOn ? v.gate : 0) ) talk.add(net.me.id);
    }
    for (const p of st.peers.values()) if (p.an && rms(p.an) > .012) talk.add(p.id);
    const same = talk.size === st.speaking.size && [...talk].every(x => st.speaking.has(x));
    st.speaking = talk;
    if (!same) hooks.level();
  }
  function applyMute() {
    if (st.local) st.local.raw.getAudioTracks().forEach(t => { t.enabled = !st.muted && !st.deaf; });
    for (const p of st.peers.values()) if (p.audio) p.audio.muted = st.deaf;
  }
  const postState = () => netCall('/v1/voice/state', { muted: st.muted || st.deaf, deaf: st.deaf, screen: !!st.screen, jam: !!st.jam }).catch(() => {});

  // ---- Verbindungen: jeder mit jedem ----
  // Wer gerade aufgelegt hat, bekommt manchmal noch eine letzte Vermittlung nachgeschickt; der Server lehnt sie ab. Das ist kein Fehler.
  const enqueue = (p, fn) => { p.q = p.q.then(fn).catch(e => { if (!/nicht_im_raum/.test(e.message || '')) console.warn('Sprache', p.id, e.message || e); }); return p.q; };
  async function sendSig(p, obj) {
    const env = await E2E.encryptSignal(st.room, p.id, obj);
    await netCall('/v1/voice/signal', Object.assign({ room: st.room, to: p.id }, env));
  }
  function tune(p) {   // Bildschirm: Bitrate begrenzen, weil jeder Empfaenger einen eigenen Strom bekommt
    if (!p.screenSender) return;
    const n = st.peers.size, par = p.screenSender.getParameters();
    if (!par.encodings || !par.encodings.length) par.encodings = [{}];
    par.encodings[0].maxBitrate = n <= 2 ? 4000000 : n <= 4 ? 2200000 : 1200000;
    p.screenSender.setParameters(par).catch(() => {});
  }
  // ---- Musik-Jam: eine zweite Tonspur, fuer Musik eingestellt (Opus, Stereo, bis 510 kbit/s, ohne Sprachfilter) ----
  const MUSIC = 'stereo=1;sprop-stereo=1;maxaveragebitrate=510000;maxplaybackrate=48000;usedtx=0;useinbandfec=1';
  // Abschnitte der Verbindungsbeschreibung, die eine Musikspur tragen, merken (erkannt an der Kennung des Stroms)
  function noteMusic(p, sdp) {
    const ids = [st.jam && st.jam.stream.id, p.jamId].filter(Boolean);
    for (const sec of (sdp || '').split(/\r\n(?=m=)/)) { const mid = /\r\na=mid:([^\r\n]+)/.exec(sec); if (mid && ids.some(id => sec.includes('a=msid:' + id + ' '))) p.jamMids.add(mid[1]); }
  }
  function tuneMusic(p, sdp) {
    if (!p.jamMids.size) return sdp;
    return sdp.split(/\r\n(?=m=)/).map(sec => {
      const mid = /\r\na=mid:([^\r\n]+)/.exec(sec), pt = /\r\na=rtpmap:(\d+) opus\/48000\/2/i.exec(sec);
      if (!mid || !pt || !p.jamMids.has(mid[1]) || !sec.startsWith('m=audio')) return sec;
      const line = new RegExp('\r\na=fmtp:' + pt[1] + ' [^\r\n]*');
      return line.test(sec) ? sec.replace(line, '\r\na=fmtp:' + pt[1] + ' minptime=10;' + MUSIC) : sec.replace(pt[0], pt[0] + '\r\na=fmtp:' + pt[1] + ' minptime=10;' + MUSIC);
    }).join('\r\n');
  }
  async function setLocal(p) {
    const pc = p.pc;
    if (pc.remoteDescription) noteMusic(p, pc.remoteDescription.sdp);
    const d = pc.signalingState === 'have-remote-offer' ? await pc.createAnswer() : await pc.createOffer();
    noteMusic(p, d.sdp);
    await pc.setLocalDescription({ type: d.type, sdp: tuneMusic(p, d.sdp) });
  }
  const jamMsg = () => ({ id: st.jam.stream.id, info: st.jam.info });
  function sendJamTrack(p) {
    const track = st.jam.stream.getAudioTracks()[0];
    enqueue(p, () => sendSig(p, { jam: jamMsg() }));   // erst ankuendigen, dann die Spur: so erkennt die Gegenseite sie als Musik
    p.jamSender = p.pc.addTrack(track, st.jam.stream);
    const par = p.jamSender.getParameters();
    if (!par.encodings || !par.encodings.length) par.encodings = [{}];
    par.encodings[0].maxBitrate = 510000; par.encodings[0].priority = 'high'; par.encodings[0].networkPriority = 'high';
    p.jamSender.setParameters(par).catch(() => {});
  }
  function startJam(stream, info) {
    if (!st.room) throw new Error('Tritt zuerst dem Sprachraum bei.');
    if (st.jam) stopJam();
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error('Diese Quelle liefert keinen Ton.');
    track.contentHint = 'music'; track.onended = () => stopJam();
    st.jam = { stream, info: info || {} };
    for (const p of st.peers.values()) sendJamTrack(p);
    postState(); changed();
  }
  function updateJam(info) { if (!st.jam) return; st.jam.info = info; for (const p of st.peers.values()) enqueue(p, () => sendSig(p, { jam: jamMsg() })); changed(); }
  function stopJam() {
    if (!st.jam) return;
    for (const p of st.peers.values()) { if (p.jamSender) { try { p.pc.removeTrack(p.jamSender); } catch (e) { } p.jamSender = null; } enqueue(p, () => sendSig(p, { jamEnd: true })); }
    st.jam.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); st.jam = null;
    postState(); changed();
  }
  // ---- Kamera: ein eigener Bildstrom neben dem Bildschirm. Die Gegenseite erkennt ihn an der vorab gemeldeten Kennung. ----
  function tuneCam(p) {   // jeder Empfaenger bekommt einen eigenen Strom: je mehr Leute, desto sparsamer
    if (!p.camSender) return;
    const n = st.peers.size, par = p.camSender.getParameters();
    if (!par.encodings || !par.encodings.length) par.encodings = [{}];
    par.encodings[0].maxBitrate = n <= 2 ? 1800000 : n <= 4 ? 1000000 : 600000; par.encodings[0].maxFramerate = 30;
    p.camSender.setParameters(par).catch(() => {});
  }
  function sendCamTrack(p) {
    enqueue(p, () => sendSig(p, { cam: { id: st.cam.id } }));   // erst ankuendigen, dann die Spur
    p.camSender = p.pc.addTrack(st.cam.getVideoTracks()[0], st.cam); tuneCam(p);
  }
  async function startCam() {
    if (!st.room) throw new Error('Tritt zuerst dem Sprachraum bei.');
    if (st.cam) return true;
    const v = cfg(), want = id => ({ video: { deviceId: id ? { exact: id } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }, audio: false });
    let s = null, err = null;
    try { s = await navigator.mediaDevices.getUserMedia(want(v.cam)); }
    catch (e) { err = e; if (v.cam && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) { try { s = await navigator.mediaDevices.getUserMedia(want('')); } catch (e2) { err = e2; } } }   // gemerkte Kamera ist weg: Standard nehmen
    if (!s) {
      if (err.name === 'NotAllowedError' && S.camAllowed) throw Object.assign(new Error('Windows gibt die Kamera nicht frei. Schalte in Windows unter Datenschutz und Sicherheit › Kamera den Zugriff für Desktop-Apps ein.'), { camBlocked: true });
      throw new Error(err.name === 'NotAllowedError' ? 'Die Kamera bleibt aus. Beim nächsten Einschalten fragt Game Hub noch einmal.' : err.name === 'NotFoundError' ? 'Keine Kamera gefunden.' : err.name === 'NotReadableError' ? 'Die Kamera wird gerade von einem anderen Programm benutzt.' : 'Die Kamera lässt sich nicht öffnen (' + err.name + ').');
    }
    if (!st.room || st.cam) { s.getTracks().forEach(t => t.stop()); return !!st.cam; }   // inzwischen aufgelegt oder doppelt gedrueckt
    const t = s.getVideoTracks()[0]; t.contentHint = 'motion'; t.onended = () => stopCam();
    st.cam = s;
    for (const p of st.peers.values()) sendCamTrack(p);
    changed();
    return true;
  }
  function stopCam() {
    if (!st.cam) return;
    for (const p of st.peers.values()) { if (p.camSender) { try { p.pc.removeTrack(p.camSender); } catch (e) { } p.camSender = null; } enqueue(p, () => sendSig(p, { camEnd: true })); }
    st.cam.getTracks().forEach(t => { t.onended = null; t.stop(); }); st.cam = null;
    changed();
  }
  async function reopenCam() { if (!st.cam) return; stopCam(); await startCam(); }   // andere Kamera gewaehlt

  function endRemoteJam(p) { const j = st.jams.get(p.id); if (j) { j.audio.srcObject = null; st.jams.delete(p.id); } p.jamId = ''; }
  function setJamVolume(pct) { for (const j of st.jams.values()) j.audio.volume = Math.min(1, pct / 100); }

  function peer(id) {
    let p = st.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: st.ice, bundlePolicy: 'max-bundle' });
    p = { id, pc, polite: net.me.id < id, ignore: false, audio: null, an: null, video: null, state: 'new', q: Promise.resolve(), screenSender: null, retried: false, jamId: '', jamMids: new Set(), jamSender: null, cam: null, camId: '', camSender: null };
    st.peers.set(id, p);
    for (const t of st.local.out.getAudioTracks()) pc.addTrack(t, st.local.out);
    if (st.screen) { p.screenSender = pc.addTrack(st.screen.getVideoTracks()[0], st.screen); tune(p); }
    if (st.jam) sendJamTrack(p);
    if (st.cam) sendCamTrack(p);
    pc.onnegotiationneeded = () => enqueue(p, async () => { if (pc.signalingState !== 'stable') return; await setLocal(p); await sendSig(p, { d: pc.localDescription }); });
    pc.onicecandidate = e => { if (e.candidate) enqueue(p, () => sendSig(p, { c: e.candidate })); };
    pc.onconnectionstatechange = () => {
      p.state = pc.connectionState;
      if (p.state === 'failed' && !p.retried) { p.retried = true; pc.restartIce(); }
      changed();
    };
    pc.ontrack = e => {
      const s = e.streams[0] || new MediaStream([e.track]);
      if (e.track.kind === 'audio' && p.jamId && s.id === p.jamId) {
        // Musikspur eines anderen: eigene Lautstaerke, zaehlt nicht als Sprechen
        const a = new Audio(); a.srcObject = s; a.autoplay = true; a.volume = Math.min(1, (cfg().jamVol == null ? 80 : cfg().jamVol) / 100);
        if (cfg().output && a.setSinkId) a.setSinkId(cfg().output).catch(() => {});
        a.play().catch(() => {});
        let an = null; try { an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(s).connect(an); } catch (err) { }
        st.jams.set(p.id, { audio: a, stream: s, an, info: p.jamInfo || {} });
        e.track.onended = () => { endRemoteJam(p); changed(); };
      } else if (e.track.kind === 'audio') {
        const a = new Audio(); a.srcObject = s; a.autoplay = true; a.muted = st.deaf; a.volume = Math.min(1, (cfg().vol[id] == null ? 100 : cfg().vol[id]) / 100);
        if (cfg().output && a.setSinkId) a.setSinkId(cfg().output).catch(() => {});
        a.play().catch(() => {});
        p.audio = a;
        try { p.an = ctx.createAnalyser(); p.an.fftSize = 512; ctx.createMediaStreamSource(s).connect(p.an); } catch (err) { p.an = null; }
      } else if (p.camId && s.id === p.camId) {
        p.cam = s;
        e.track.onended = () => { if (p.cam === s) { p.cam = null; changed(); } };
      } else {
        p.video = s;
        e.track.onmute = e.track.onended = () => { if (p.video === s) { p.video = null; changed(); } };
        e.track.onunmute = () => { p.video = s; changed(); };
      }
      changed();
    };
    return p;
  }
  function drop(id) { const p = st.peers.get(id); if (!p) return; endRemoteJam(p); try { p.pc.close(); } catch (e) { } if (p.audio) { p.audio.srcObject = null; } st.peers.delete(id); }

  // Vermittlung vom Server: entschluesseln, Absender pruefen, dann erst anwenden
  async function onSignal(m) {
    if (!st.room || m.room !== st.room) return;
    const inRoom = (net.voice[st.room] || []).some(v => v.user === m.from && v.device === m.dev);
    const r = inRoom && await E2E.decryptSignal(m);
    if (!r || !r.body || !r.verified) { console.warn('Sprache: Vermittlung von', m.from, 'verworfen'); return; }
    const old = st.peers.get(m.from);
    if (old && old.dev && old.dev !== m.dev) drop(m.from);   // dasselbe Mitglied ist von einem anderen Geraet neu beigetreten: Die alte Verbindung passt nicht mehr
    const p = peer(m.from), pc = p.pc, o = r.body; p.dev = m.dev;
    enqueue(p, async () => {
      if (o.jam && typeof o.jam.id === 'string') { p.jamId = o.jam.id; p.jamInfo = o.jam.info && typeof o.jam.info === 'object' ? o.jam.info : {}; const j = st.jams.get(p.id); if (j) j.info = p.jamInfo; changed(); return; }
      if (o.jamEnd) { endRemoteJam(p); changed(); return; }
      if (o.cam && typeof o.cam.id === 'string') { p.camId = o.cam.id.slice(0, 80); changed(); return; }
      if (o.camEnd) { p.cam = null; p.camId = ''; changed(); return; }
      if (o.d) {
        const offer = o.d.type === 'offer', clash = offer && pc.signalingState !== 'stable';
        p.ignore = !p.polite && clash;
        if (p.ignore) return;
        await pc.setRemoteDescription(o.d);
        if (offer) { await setLocal(p); await sendSig(p, { d: pc.localDescription }); }
      } else if (o.c) { try { await pc.addIceCandidate(o.c); } catch (e) { if (!p.ignore) throw e; } }
    });
  }
  // Stand vom Server: wer ist im Raum. Wer gegangen ist, wird getrennt.
  function onState() {
    if (!st.room) return;
    const list = net.voice[st.room] || [], mine = list.find(v => v.user === net.me.id);
    if (!mine || mine.device !== net.me.device) { cleanup(); changed(); return; }   // nicht mehr im Raum (entfernt, Raum geloescht, anderes eigenes Geraet)
    for (const id of [...st.peers.keys()]) if (!list.some(v => v.user === id)) drop(id);
    for (const p of st.peers.values()) { tune(p); tuneCam(p); }
  }
  function cleanup() {
    for (const id of [...st.peers.keys()]) drop(id);
    if (st.screen) { st.screen.getTracks().forEach(t => t.stop()); st.screen = null; }
    if (st.jam) { st.jam.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); st.jam = null; }
    if (st.cam) { st.cam.getTracks().forEach(t => { t.onended = null; t.stop(); }); st.cam = null; }   // die Kamera laeuft nie ohne Raum weiter
    st.jams.clear();
    closeMic(); clearInterval(timer); timer = 0;
    st.room = null; st.speaking = new Set(); st.level = 0;
    say('voiceActive', { on: false });
  }

  async function join(roomId) {
    if (st.room === roomId) return;
    if (st.room) await leave();
    if (!E2E.ready(roomId) && !await E2E.syncRoom(roomId)) throw new Error('Für diesen Raum hat dieses Gerät noch keinen Schlüssel. Er kommt, sobald ein anderes Mitglied online ist.');
    await openMic();
    try {
      const r = await netCall('/v1/voice/join', { room: roomId, muted: st.muted || st.deaf, deaf: st.deaf });
      st.ice = r.ice || []; st.room = roomId;
      for (const u of r.peers) peer(u);   // wer neu dazukommt, baut die Verbindungen zu den anderen auf
    } catch (e) { closeMic(); throw e; }
    applyMute();
    timer = setInterval(tick, 80);
    say('voiceActive', { on: true });
    changed();
  }
  async function leave() { if (!st.room) return; cleanup(); changed(); try { await netCall('/v1/voice/leave', {}); } catch (e) { } }
  function setMuted(v) { st.muted = v; if (!v) st.deaf = false; applyMute(); postState(); changed(); }
  function setDeaf(v) { st.deaf = v; applyMute(); postState(); changed(); }   // taub schaltet auch das eigene Mikrofon ab
  function setVolume(user, pct) { const p = st.peers.get(user); if (p && p.audio) p.audio.volume = Math.min(1, pct / 100); }
  function setOutput(id) { for (const p of st.peers.values()) if (p.audio && p.audio.setSinkId) p.audio.setSinkId(id || '').catch(() => {}); }

  // ---- Bildschirm teilen ----
  async function startScreen() {
    if (!st.room) throw new Error('Tritt zuerst dem Sprachraum bei.');
    let s;
    try { s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 }, width: { max: 2560 }, height: { max: 1440 } }, audio: false }); }
    catch (e) { if (e.name === 'NotAllowedError' || e.name === 'AbortError') return false; throw new Error('Der Bildschirm lässt sich nicht aufnehmen (' + e.name + ').'); }
    shareStream(s);
    return true;
  }
  function shareStream(s) {
    if (st.screen) stopScreen();
    const t = s.getVideoTracks()[0];
    st.screen = s; t.contentHint = 'detail'; t.onended = () => stopScreen();
    for (const p of st.peers.values()) { p.screenSender = p.pc.addTrack(t, s); tune(p); }
    postState(); changed();
  }
  function stopScreen() {
    if (!st.screen) return;
    for (const p of st.peers.values()) if (p.screenSender) { try { p.pc.removeTrack(p.screenSender); } catch (e) { } p.screenSender = null; }
    st.screen.getTracks().forEach(t => { t.onended = null; t.stop(); }); st.screen = null;
    postState(); changed();
  }

  async function devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return { inputs: all.filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications'), outputs: all.filter(d => d.kind === 'audiooutput' && d.deviceId !== 'communications'), cams: all.filter(d => d.kind === 'videoinput') };
  }
  // Nach einer unterbrochenen Verbindung zum Server: wieder in den Raum
  async function resume() { const room = st.room; if (!room) return; cleanup(); try { await join(room); } catch (e) { changed(); } }

  return { st, hooks, join, leave, setMuted, setDeaf, setVolume, setOutput, startScreen, shareStream, stopScreen, startCam, stopCam, reopenCam, reopenMic, devices, onSignal, onState, resume, startJam, updateJam, stopJam, setJamVolume, audioContext: () => ctx };
})();
