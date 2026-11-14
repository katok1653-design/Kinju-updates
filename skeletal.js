// =====================================================================
//  skeletal.js : a very light view of the scene (flat colours, no sky, shadows, fog, reflections, post effects or dust)
//  that also shows the cameras, the paths they travel and the key points they pass through.
//  Turn it on with:  window.setSkeletal(true)   (or make it a mode of your 👁️ button, see step2-integration.md)
// =====================================================================
window.skeletal = false;
const SKEL = {};
const skelVs = `#version 300 es
    in vec3 aPosition;
    uniform mat4 uModelViewMatrix; uniform mat4 uProjectionMatrix;
    out vec3 vPos;
    void main() { vec4 vp = uModelViewMatrix * vec4(aPosition, 1.0); gl_Position = uProjectionMatrix * vp; vPos = vp.xyz; }
`;
const skelFs = `#version 300 es
    precision mediump float;
    in vec3 vPos; uniform vec3 uColor; out vec4 outColor;
    void main() {
        vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
        float l = 0.55 + 0.45 * max(dot(n, normalize(vec3(0.3, 0.8, 0.5))), 0.0);
        outColor = vec4(uColor * l, 1.0);
    }
`;
(function initSkeletal() {
    SKEL.prog = buildProgram(skelVs, [skelFs], "Skeletal", "Skeletal shader ready");
    SKEL.a = gl.getAttribLocation(SKEL.prog, 'aPosition');
    SKEL.u = { mv: gl.getUniformLocation(SKEL.prog, 'uModelViewMatrix'), proj: gl.getUniformLocation(SKEL.prog, 'uProjectionMatrix'), color: gl.getUniformLocation(SKEL.prog, 'uColor') };
    SKEL.lineP = gl.createBuffer(); SKEL.lineC = gl.createBuffer();
    // a simple floor grid made of lines (1 unit apart, brighter every 5), with coloured axes
    const P = [], C = [];
    for (let i = -30; i <= 30; i++) {
        const major = i % 5 === 0, g = major ? 0.42 : 0.24;
        P.push(i, 0, -30, i, 0, 30, -30, 0, i, 30, 0, i); for (let k = 0; k < 4; k++) C.push(g, g, g);
    }
    P.push(-30, 0.001, 0, 30, 0.001, 0, 0, 0.001, -30, 0, 0.001, 30, 0, 0, 0, 0, 3, 0); C.push(1, .3, .3, 1, .3, .3, .3, .5, 1, .3, .5, 1, .3, 1, .3, .3, 1, .3);
    SKEL.gridP = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, SKEL.gridP); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW);
    SKEL.gridC = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, SKEL.gridC); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(C), gl.STATIC_DRAW);
    SKEL.gridN = P.length / 3;
})();

const CAM_COLORS = [[0.2, 0.9, 1.0], [1.0, 0.3, 0.9], [1.0, 0.9, 0.2], [0.5, 1.0, 0.3], [1.0, 0.6, 0.2]];
function hsvToRgb(h, s, v) { const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s); return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6]; }
function skelColor(e, selected) {
    if (selected) return [1.0, 0.6, 0.1];
    if (e.isTextured) { let h = 0; const s = e.name || ''; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return hsvToRgb(((h >>> 0) % 360) / 360, 0.45, 0.85); }
    return (e.material && e.material.color) ? e.material.color : [0.8, 0.8, 0.8];
}

function drawFlat(entity, parentM, proj, selSet) {
    const m = multiply(parentM, entityLocalMatrix(entity));
    if (entity.posBuffer && entity.triCount > 0) {
        gl.uniformMatrix4fv(SKEL.u.mv, false, m); gl.uniform3fv(SKEL.u.color, skelColor(entity, selSet.indexOf(entity) >= 0));
        gl.bindBuffer(gl.ARRAY_BUFFER, entity.posBuffer); gl.vertexAttribPointer(SKEL.a, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(SKEL.a);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entity.idxBuffer); gl.drawElements(gl.TRIANGLES, entity.triCount, entity.indexType || gl.UNSIGNED_SHORT, 0);
        window.totalTriangles += entity.triCount / 3;
    }
    for (const c of (entity.children || [])) drawFlat(c, m, proj, selSet);
}

// coloured lines (positions + colours) through the simple axis shader
function drawLineSet(cameraMatrix, proj, posBuf, colBuf, count) {
    const A = axisProgramInfo; gl.useProgram(A.program);
    gl.uniformMatrix4fv(A.uniformLocations.projectionMatrix, false, proj); gl.uniformMatrix4fv(A.uniformLocations.modelViewMatrix, false, cameraMatrix);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.vertexAttribPointer(A.attribLocations.position, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(A.attribLocations.position);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.vertexAttribPointer(A.attribLocations.color, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(A.attribLocations.color);
    gl.drawArrays(gl.LINES, 0, count);
}
function drawDynamicLines(cameraMatrix, proj, P, C) {
    if (!P.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, SKEL.lineP); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, SKEL.lineC); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(C), gl.DYNAMIC_DRAW);
    drawLineSet(cameraMatrix, proj, SKEL.lineP, SKEL.lineC, P.length / 3);
}

// camera icons (a little frustum), and in the skeletal view also their paths and key points
function cameraLines(withPaths) {
    const P = [], C = [];
    const seg = (a, b, col) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2]); C.push(col[0], col[1], col[2], col[0], col[1], col[2]); };
    for (const cam of sceneObjects) {
        if (!cam.isCamera) continue;
        const col = CAM_COLORS[(cam.colorIndex || 0) % CAM_COLORS.length], M = entityWorldMatrix(cam), d = 0.6, hh = d * Math.tan((cam.fov || 50) * Math.PI / 360), hw = hh * 16 / 9;
        const o = mulPoint4(M, [0, 0, 0]), cn = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(c => mulPoint4(M, [c[0], c[1], -d]));
        for (let i = 0; i < 4; i++) { seg(o, cn[i], col); seg(cn[i], cn[(i + 1) % 4], col); }
        const t1 = mulPoint4(M, [-hw * 0.3, hh, -d]), t2 = mulPoint4(M, [0, hh * 1.45, -d]), t3 = mulPoint4(M, [hw * 0.3, hh, -d]); seg(t1, t2, col); seg(t2, t3, col);
        if (!withPaths || !cam.anim || !cam.anim.length) continue;
        const dur = ANIM.duration, step = Math.max(1 / 15, dur / 240); let prevPos = null;
        for (let t = 0; t <= dur + 1e-6; t += step) {   // the route the camera takes; bright while this camera is the one being recorded
            const p = evalPose(cam, Math.min(t, dur)), pos = [p.pos.x, p.pos.y, p.pos.z], on = activeCameraAt(Math.min(t, dur)) === cam, k = on ? 1 : 0.35;
            if (prevPos) seg(prevPos, pos, [col[0] * k, col[1] * k, col[2] * k]); prevPos = pos;
        }
        for (const k of cam.anim) {   // the key points: a cross and a line showing where the camera looks
            const c = [k.pos.x, k.pos.y, k.pos.z], s = 0.1, cx = Math.cos(k.rot.x), f = [-cx * Math.sin(k.rot.y), Math.sin(k.rot.x), -cx * Math.cos(k.rot.y)];
            seg([c[0] - s, c[1], c[2]], [c[0] + s, c[1], c[2]], [1, 1, 1]); seg([c[0], c[1] - s, c[2]], [c[0], c[1] + s, c[2]], [1, 1, 1]); seg([c[0], c[1], c[2] - s], [c[0], c[1], c[2] + s], [1, 1, 1]);
            seg(c, [c[0] + f[0] * 0.4, c[1] + f[1] * 0.4, c[2] + f[2] * 0.4], col);
        }
    }
    return { P: P, C: C };
}
function drawCameraIcons(cameraMatrix, proj) {   // normal view: only while you are in Animation mode
    if (document.body.dataset.mode !== 'animation') return;
    const look = typeof activeLookCamera === 'function' ? activeLookCamera() : null; if (look) return;
    const L = cameraLines(false); drawDynamicLines(cameraMatrix, proj, L.P, L.C);
}

function renderSkeletal() {
    const w = canvas.width, h = canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.clearColor(0.10, 0.11, 0.13, 1.0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const cameraMatrix = buildCameraMatrix(), proj = buildProjectionMatrix();
    drawLineSet(cameraMatrix, proj, SKEL.gridP, SKEL.gridC, SKEL.gridN);
    gl.useProgram(SKEL.prog); gl.uniformMatrix4fv(SKEL.u.proj, false, proj);
    const sel = getSelection();
    for (const e of sceneObjects) { if (!e.parent) drawFlat(e, cameraMatrix, proj, sel); }
    const L = cameraLines(true); drawDynamicLines(cameraMatrix, proj, L.P, L.C);
}

window.setSkeletal = function (on) {
    window.skeletal = !!on;
    const b = document.getElementById('skeletal-btn'); if (b) b.classList.toggle('hud-active', window.skeletal);
    trace(window.skeletal ? 'Skeletal view ON: flat colours only, no shadows, fog, reflections or effects' : 'Skeletal view OFF', "success");
};
let skeletalUIInited = false;
function initSkeletalUI() { 
    if (skeletalUIInited) return; // Prevents double-click listeners
    skeletalUIInited = true;
    
    const b = document.getElementById('skeletal-btn'); 
    if (b) b.addEventListener('click', () => window.setSkeletal(!window.skeletal)); 
}