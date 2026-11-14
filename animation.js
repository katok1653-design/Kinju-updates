// =====================================================================
//  animation.js : cameras, key frames, playback, camera cuts and the timeline
// =====================================================================
const ANIM = { time: 0, duration: 10, fps: 30, playing: false, interp: 'smooth', lookThrough: false, cuts: [], lastTick: 0, dirty: false };
window.ANIM = ANIM;

function allCameras() { return sceneObjects.filter(e => e.isCamera); }
function camLetter(n) { return String.fromCharCode(65 + (n % 26)) + (n >= 26 ? String(Math.floor(n / 26)) : ''); }

function createCamera() {
    const n = allCameras().length, pos = getCameraPos(), T = window.cameraTarget || [0, 1, 0], f = v3norm(v3sub(T, pos));
    const cam = {
        name: 'Camera ' + camLetter(n), isCamera: true, colorIndex: n,
        pos: { x: pos[0], y: pos[1], z: pos[2] }, rot: { x: Math.asin(Math.max(-1, Math.min(1, f[1]))), y: Math.atan2(-f[0], -f[2]), z: 0 }, scale: { x: 1, y: 1, z: 1 },
        fov: window.fovValue || 60, material: makeMaterial('matte', [1, 1, 1]), posBuffer: null, triCount: 0, pickRadius: 0.3, children: [], parent: null
    };
    sceneObjects.push(cam); setSelection([cam], cam);
    trace(cam.name + ' added at your current view. Move and turn it with the gizmo.', "success");
    return cam;
}
function cameraView(cam) {
    const M = entityWorldMatrix(cam);
    return { view: invert4(M), pos: [M[12], M[13], M[14]], fov: cam.fov, forward: [-M[8], -M[9], -M[10]] };
}
function withCamera(cam, fn) {
    const cv = cameraView(cam), keep = { fov: window.fovValue, target: window.cameraTarget, ov: window.camOverride };
    window.camOverride = cv; window.fovValue = cam.fov;
    const d = ((window.ENV && ENV.shadowDistance) || 12) * 0.4;
    window.cameraTarget = [cv.pos[0] + cv.forward[0] * d, cv.pos[1] + cv.forward[1] * d, cv.pos[2] + cv.forward[2] * d];   
    try { return fn(); } finally { window.camOverride = keep.ov; window.fovValue = keep.fov; window.cameraTarget = keep.target; }
}

function snapshotOf(e, t) {
    const s = { t: t, pos: { x: e.pos.x, y: e.pos.y, z: e.pos.z }, rot: { x: e.rot.x, y: e.rot.y, z: e.rot.z }, scale: { x: e.scale.x, y: e.scale.y, z: e.scale.z } };
    if (e.isCamera) s.fov = e.fov;
    return s;
}
function addKeyframe(list, t) {
    const eps = 0.5 / ANIM.fps; let n = 0;
    for (const e of list) {
        if (e.isGroup) continue;
        e.anim = e.anim || []; const i = e.anim.findIndex(k => Math.abs(k.t - t) < eps), s = snapshotOf(e, t);
        if (i >= 0) { s.t = e.anim[i].t; e.anim[i] = s; } else { e.anim.push(s); e.anim.sort((a, b) => a.t - b.t); }
        n++;
    }
    refreshMarkers(); return n;
}
function deleteKeyframes(list, t) {
    const eps = 0.5 / ANIM.fps; let n = 0;
    for (const e of list) { if (!e.anim) continue; const before = e.anim.length; e.anim = e.anim.filter(k => Math.abs(k.t - t) >= eps); n += before - e.anim.length; if (!e.anim.length) delete e.anim; }
    refreshMarkers(); return n;
}
function catmull(p0, p1, p2, p3, u) { return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u); }

function evalPose(e, t) {
    const k = e.anim; 
    if (!k || !k.length) return null;
    if (t <= k[0].t) return k[0];
    if (t >= k[k.length - 1].t) return k[k.length - 1];
    if (k.length === 1) return k[0];

    let i = 0; 
    while (i < k.length - 2 && t > k[i + 1].t) i++;
    
    const a = k[i], b = k[i + 1], u = (t - a.t) / (b.t - a.t);
    const p0 = k[Math.max(0, i - 1)], p3 = k[Math.min(k.length - 1, i + 2)];
    const f = (get) => ANIM.interp === 'smooth' ? catmull(get(p0), get(a), get(b), get(p3), u) : get(a) + (get(b) - get(a)) * u;
    const o = { 
        t: t, 
        pos: { x: f(q => q.pos.x), y: f(q => q.pos.y), z: f(q => q.pos.z) }, 
        rot: { x: f(q => q.rot.x), y: f(q => q.rot.y), z: f(q => q.rot.z) }, 
        scale: { x: f(q => q.scale.x), y: f(q => q.scale.y), z: f(q => q.scale.z) } 
    };
    if (a.fov !== undefined) o.fov = f(q => q.fov === undefined ? a.fov : q.fov);
    return o;
}
function applyAnimation(t) {
    for (const e of sceneObjects) {
        const p = evalPose(e, t); if (!p) continue;
        e.pos.x = p.pos.x; e.pos.y = p.pos.y; e.pos.z = p.pos.z; e.rot.x = p.rot.x; e.rot.y = p.rot.y; e.rot.z = p.rot.z; e.scale.x = p.scale.x; e.scale.y = p.scale.y; e.scale.z = p.scale.z;
        if (p.fov !== undefined) e.fov = p.fov;
    }
}

function activeCameraAt(t) { let cam = null; for (const c of ANIM.cuts) { if (c.t <= t + 1e-6 && sceneObjects.indexOf(c.cam) >= 0) cam = c.cam; } return cam; }
function addCut(cam, t) {
    const eps = 0.5 / ANIM.fps; ANIM.cuts = ANIM.cuts.filter(c => Math.abs(c.t - t) > eps); ANIM.cuts.push({ t: t, cam: cam }); ANIM.cuts.sort((a, b) => a.t - b.t); refreshCutsUI();
}
function activeLookCamera() { return ANIM.lookThrough ? activeCameraAt(ANIM.time) : null; }

function animationTick() {
    const now = performance.now(), dt = ANIM.lastTick ? (now - ANIM.lastTick) / 1000 : 0; ANIM.lastTick = now;
    if (ANIM.playing) {
        ANIM.time += Math.min(dt, 0.1);
        if (ANIM.time >= ANIM.duration) { ANIM.time = ANIM.duration; ANIM.playing = false; updatePlayButton(); }
        ANIM.dirty = true;
    }
    if (ANIM.dirty) { if (typeof applyAnimation === 'function') applyAnimation(ANIM.time); ANIM.dirty = false; }
    if (typeof updateTimelineUI === 'function') updateTimelineUI();
}

const $id = (id) => document.getElementById(id);
const onEl = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); return el; };
let lastTimeText = '';
function updatePlayButton() { const b = $id('tl-play'); if (b) b.textContent = ANIM.playing ? '⏸' : '▶'; }
function updateTimelineUI() {
    const s = $id('tl-slider'), t = $id('tl-time'); if (!s || !t) return;
    const txt = ANIM.time.toFixed(2) + ' / ' + ANIM.duration.toFixed(1) + 's';
    if (txt !== lastTimeText) { lastTimeText = txt; t.textContent = txt; s.value = ANIM.time; }
}
function refreshMarkers() {
    const box = $id('tl-markers'); if (!box) return; box.innerHTML = '';
    const times = []; for (const e of getSelection()) { for (const k of (e.anim || [])) { if (!times.some(x => Math.abs(x - k.t) < 0.5 / ANIM.fps)) times.push(k.t); } }
    for (const t of times) { const m = document.createElement('div'); m.className = 'tl-mark'; m.style.left = (100 * t / ANIM.duration) + '%'; box.appendChild(m); }
}
function refreshCutsUI() {
    const box = $id('tl-cuts'); if (!box) return; box.innerHTML = '';
    ANIM.cuts.forEach((c, i) => {
        const chip = document.createElement('span'); chip.className = 'tl-chip'; chip.textContent = c.t.toFixed(1) + 's → ' + c.cam.name + ' ✕';
        chip.onclick = () => { ANIM.cuts.splice(i, 1); refreshCutsUI(); };
        box.appendChild(chip);
    });
}
function refreshCameraSelects() {
    const sel = $id('tl-cut-cam'); if (!sel) return; const keep = sel.value; sel.innerHTML = '';
    allCameras().forEach((c, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = c.name; sel.appendChild(o); });
    if (keep !== '') sel.value = keep;
}
function refreshCameraPanel() {
    const row = $id('cam-fov-row'), s = window.selectedEntity; if (!row) return;
    const isCam = !!(s && s.isCamera); row.style.display = isCam ? 'flex' : 'none';
    if (isCam) $id('cam-fov').value = s.fov;
}

function initAnimationUI() {
    const slider = $id('tl-slider'); if (slider) slider.max = ANIM.duration;
    onEl('tl-duration', 'change', (e) => {
        const d = Math.max(1, Math.min(600, parseFloat(e.target.value) || 10)); ANIM.duration = d; if (slider) slider.max = d; e.target.value = d;
        if (ANIM.time > d) ANIM.time = d; refreshMarkers(); ANIM.dirty = true;
    });
    onEl('tl-slider', 'input', () => { ANIM.playing = false; ANIM.time = parseFloat(slider.value); ANIM.dirty = true; updatePlayButton(); });
    onEl('tl-play', 'click', () => { if (!ANIM.playing && ANIM.time >= ANIM.duration - 1e-3) ANIM.time = 0; ANIM.playing = !ANIM.playing; ANIM.dirty = true; updatePlayButton(); });
    onEl('tl-rewind', 'click', () => { ANIM.playing = false; ANIM.time = 0; ANIM.dirty = true; updatePlayButton(); });
    onEl('tl-key', 'click', () => {
        const sel = getSelection(); if (!sel.length) { trace("Select an object first (or use the ◆ All button)", "warning"); return; }
        trace(`Key frame at ${ANIM.time.toFixed(2)}s for ${addKeyframe(sel, ANIM.time)} object(s)`, "success");
    });
    onEl('tl-keyall', 'click', () => trace(`Key frame at ${ANIM.time.toFixed(2)}s for ${addKeyframe(sceneObjects, ANIM.time)} object(s)`, "success"));
    onEl('tl-delkey', 'click', () => {
        const sel = getSelection(); trace(`Removed ${deleteKeyframes(sel.length ? sel : sceneObjects, ANIM.time)} key frame(s) at ${ANIM.time.toFixed(2)}s`, "success"); ANIM.dirty = true;
    });
    onEl('tl-cut', 'click', () => {
        refreshCameraSelects(); const cams = allCameras(), sel = $id('tl-cut-cam'), cam = cams[parseInt((sel && sel.value) || '0', 10)];
        if (!cam) { trace("Add a camera first (Cameras panel)", "warning"); return; }
        addCut(cam, ANIM.time); trace(`From ${ANIM.time.toFixed(2)}s the video uses ${cam.name}`, "success");
    });
    onEl('anim-add-camera', 'click', () => { createCamera(); refreshCameraSelects(); refreshCameraPanel(); });
    onEl('cam-fov', 'input', (e) => { const s = window.selectedEntity; if (s && s.isCamera) s.fov = parseFloat(e.target.value); });
    onEl('anim-lookthrough', 'change', (e) => { ANIM.lookThrough = e.target.checked; });
    onEl('anim-interp', 'change', (e) => { ANIM.interp = e.target.value; ANIM.dirty = true; });
    onEl('anim-fps', 'change', (e) => { ANIM.fps = parseInt(e.target.value, 10) || 30; });
    const prev = window.onSelectionChanged;
    window.onSelectionChanged = function () { if (prev) prev(); refreshCameraPanel(); refreshCameraSelects(); refreshMarkers(); };
    refreshCameraSelects(); updatePlayButton();
}

window.initStep2 = function () {
    if (window.__step2Inited) return; window.__step2Inited = true;
    initAnimationUI();
    if (typeof initVideoUI === 'function') initVideoUI();
    if (typeof initSkeletalUI === 'function') initSkeletalUI();
};
setTimeout(function () { if (!window.__step2Inited) window.initStep2(); }, 2000);