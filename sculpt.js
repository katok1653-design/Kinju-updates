// sculpt.js
window.isSculpting = false;
window.sculptTool = 'raise';
let sculptTarget = null;

window.initSculpt = function() {
    const ui = document.getElementById('sculptUI');
    const exitBtn = document.getElementById('sculpt_exit');
    const toolBtns = document.querySelectorAll('.sculpt-btn');
    const sculptBtn = document.getElementById('sculpt-btn');

    toolBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            window.sculptTool = btn.dataset.tool;
            toolBtns.forEach(b => {
                b.style.background = 'transparent';
                b.style.borderColor = '#555';
                b.classList.remove('active');
            });
            btn.style.background = 'rgba(126,231,135,0.2)';
            btn.style.borderColor = '#7ee787';
            btn.classList.add('active');
        });
    });

    exitBtn?.addEventListener('click', () => {
        window.isSculpting = false;
        ui.style.display = 'none';
        sculptTarget = null;
        trace("Sculpt Mode OFF", "success");
    });

    const prevOnSel = window.onSelectionChanged;
    window.onSelectionChanged = function() {
        if (prevOnSel) prevOnSel();
        
        const sel = getSelection();
        const isModeling = document.body.dataset.mode === 'modeling';
        
        if (isModeling && sel.length > 0 && !sel[0].group) {
            sculptBtn.style.display = 'flex';
        } else {
            sculptBtn.style.display = 'none';
            if (window.isSculpting) {
                window.isSculpting = false;
                ui.style.display = 'none';
            }
        }
    };

    document.querySelectorAll('#mode-switch button').forEach(btn => {
        btn.addEventListener('click', () => {
            if (window.onSelectionChanged) window.onSelectionChanged();
        });
    });

    window.startSculpting = function() {
        const sel = getSelection();
        if (!sel.length) return trace("Select a cube first", "warning");
        
        sculptTarget = sel[0];
        if (!sculptTarget.isSculptable) {
            convertToSculptable(sculptTarget);
        }
        
        window.isSculpting = true;
        ui.style.display = 'block';
        trace("Sculpt Mode ON: Drag on the object to deform it.", "success");
    };
};

// Capture a snapshot of the mesh BEFORE we start dragging
window.pushSculptUndo = function() {
    if (!sculptTarget || !sculptTarget.isSculptable) return;
    
    const target = sculptTarget; // Capture the specific object
    const snapshot = new Float32Array(target.cpuPos); // Copy the current vertices
    
    window.pushAction({
        type: 'sculpt',
        undo: function() {
            if (target) {
                target.cpuPos.set(snapshot); // Restore vertices
                if (typeof updateNormals === 'function') updateNormals(target); // Recalculate lighting
            }
        }
    });
};

function convertToSculptable(e) {
    const segs = 64; 
    const pos = [], idx = [], uvs = [];
    const step = 1.0 / segs;
    let vIdx = 0;
    
    const addFace = (nX, nY, nZ, uX, uY, uZ, vX, vY, vZ) => {
        const start = vIdx;
        for (let i = 0; i <= segs; i++) {
            for (let j = 0; j <= segs; j++) {
                const u = i * step - 0.5, v = j * step - 0.5;
                pos.push((nX*0.5) + (uX*u) + (vX*v), (nY*0.5) + (uY*u) + (vY*v), (nZ*0.5) + (uZ*u) + (vZ*v));
                uvs.push(i/segs, j/segs);
                vIdx++;
            }
        }
        for (let i = 0; i < segs; i++) {
            for (let j = 0; j < segs; j++) {
                const a = start + i * (segs + 1) + j;
                idx.push(a, a + segs + 1, a + 1, a + 1, a + segs + 1, a + segs + 2);
            }
        }
    };
    
    addFace(0,0,1, 1,0,0, 0,1,0); addFace(0,0,-1, -1,0,0, 0,1,0);
    addFace(1,0,0, 0,0,-1, 0,1,0); addFace(-1,0,0, 0,0,1, 0,1,0);
    addFace(0,1,0, 1,0,0, 0,0,-1); addFace(0,-1,0, 1,0,0, 0,0,1);

    const map = new Map();
    const wPos = [], wUvs = [];
    const indexMap = new Array(pos.length / 3);
    let wIdx = 0;

    for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i+1], z = pos[i+2];
        const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
        if (map.has(key)) {
            indexMap[i/3] = map.get(key);
        } else {
            map.set(key, wIdx);
            indexMap[i/3] = wIdx;
            wPos.push(x, y, z);
            const uIdx = i/3 * 2;
            wUvs.push(uvs[uIdx], uvs[uIdx+1]);
            wIdx++;
        }
    }

    const wIdxArray = new Uint32Array(idx.length);
    for (let i = 0; i < idx.length; i++) {
        wIdxArray[i] = indexMap[idx[i]];
    }

    const pBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wPos), gl.DYNAMIC_DRAW);
    const nBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wPos.length), gl.DYNAMIC_DRAW);
    const uBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wUvs), gl.STATIC_DRAW);
    const iBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wIdxArray, gl.STATIC_DRAW);

    e.posBuffer = pBuf; e.normalBuffer = nBuf; e.uvBuffer = uBuf; e.idxBuffer = iBuf;
    e.triCount = wIdxArray.length; e.indexType = gl.UNSIGNED_INT;
    e.isSculptable = true; e.cpuPos = new Float32Array(wPos); e.cpuIdx = wIdxArray;
    e.cpuNorm = new Float32Array(wPos.length);
    
    e.material.pixelClean = false;
    updateNormals(e); 
}

function updateNormals(e) {
    for (let i = 0; i < e.cpuNorm.length; i++) e.cpuNorm[i] = 0;
    for (let i = 0; i < e.cpuIdx.length; i += 3) {
        const a = e.cpuIdx[i] * 3, b = e.cpuIdx[i+1] * 3, c = e.cpuIdx[i+2] * 3;
        const e1x = e.cpuPos[b] - e.cpuPos[a], e1y = e.cpuPos[b+1] - e.cpuPos[a+1], e1z = e.cpuPos[b+2] - e.cpuPos[a+2];
        const e2x = e.cpuPos[c] - e.cpuPos[a], e2y = e.cpuPos[c+1] - e.cpuPos[a+1], e2z = e.cpuPos[c+2] - e.cpuPos[a+2];
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        
        e.cpuNorm[a] += nx; e.cpuNorm[a+1] += ny; e.cpuNorm[a+2] += nz;
        e.cpuNorm[b] += nx; e.cpuNorm[b+1] += ny; e.cpuNorm[b+2] += nz;
        e.cpuNorm[c] += nx; e.cpuNorm[c+1] += ny; e.cpuNorm[c+2] += nz;
    }
    for (let i = 0; i < e.cpuNorm.length; i += 3) {
        const l = Math.sqrt(e.cpuNorm[i]*e.cpuNorm[i] + e.cpuNorm[i+1]*e.cpuNorm[i+1] + e.cpuNorm[i+2]*e.cpuNorm[i+2]) || 1;
        e.cpuNorm[i] /= l; e.cpuNorm[i+1] /= l; e.cpuNorm[i+2] /= l;
    }
    
    gl.bindBuffer(gl.ARRAY_BUFFER, e.posBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e.cpuPos);
    gl.bindBuffer(gl.ARRAY_BUFFER, e.normalBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e.cpuNorm);
}

window.handleSculptTouch = function(clientX, clientY) {
    if (!sculptTarget) return;
    
    const ray = screenRay(clientX, clientY);
    const inv = invert4(entityWorldMatrix(sculptTarget)); if (!inv) return;
    const o = mulPoint4(inv, ray.o), d = mulDir4(inv, ray.d);
    
    let hitPoint = null, hitDist = Infinity;
    let hitNormal = [0, 1, 0];
    
    for (let i = 0; i < sculptTarget.cpuIdx.length; i += 3) {
        const a = sculptTarget.cpuIdx[i]*3, b = sculptTarget.cpuIdx[i+1]*3, c = sculptTarget.cpuIdx[i+2]*3;
        const A = [sculptTarget.cpuPos[a], sculptTarget.cpuPos[a+1], sculptTarget.cpuPos[a+2]];
        const B = [sculptTarget.cpuPos[b], sculptTarget.cpuPos[b+1], sculptTarget.cpuPos[b+2]];
        const C = [sculptTarget.cpuPos[c], sculptTarget.cpuPos[c+1], sculptTarget.cpuPos[c+2]];
        
        const e1 = [B[0]-A[0], B[1]-A[1], B[2]-A[2]], e2 = [C[0]-A[0], C[1]-A[1], C[2]-A[2]];
        const pv = [d[1]*e2[2]-d[2]*e2[1], d[2]*e2[0]-d[0]*e2[2], d[0]*e2[1]-d[1]*e2[0]];
        const det = e1[0]*pv[0] + e1[1]*pv[1] + e1[2]*pv[2]; 
        
        if (Math.abs(det) < 1e-9) continue; 
        
        const s = [o[0]-A[0], o[1]-A[1], o[2]-A[2]], u = (s[0]*pv[0] + s[1]*pv[1] + s[2]*pv[2]) / det; if (u < 0 || u > 1) continue;
        const q = [s[1]*e1[2]-s[2]*e1[1], s[2]*e1[0]-s[0]*e1[2], s[0]*e1[1]-s[1]*e1[0]], v = (d[0]*q[0] + d[1]*q[1] + d[2]*q[2]) / det; if (v < 0 || u + v > 1) continue;
        const tt = (e2[0]*q[0] + e2[1]*q[1] + e2[2]*q[2]) / det; 
        
        if (tt > 0 && tt < hitDist) {
            hitDist = tt;
            hitPoint = [o[0] + d[0]*tt, o[1] + d[1]*tt, o[2] + d[2]*tt];
            
            const nx = e1[1]*e2[2]-e1[2]*e2[1], ny = e1[2]*e2[0]-e1[0]*e2[2], nz = e1[0]*e2[1]-e1[1]*e2[0];
            const nl = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;
            hitNormal = [nx/nl, ny/nl, nz/nl];
            
            if (hitNormal[0]*d[0] + hitNormal[1]*d[1] + hitNormal[2]*d[2] > 0) {
                hitNormal[0] *= -1; hitNormal[1] *= -1; hitNormal[2] *= -1;
            }
        }
    }
    
    if (!hitPoint) return;

    const radius = parseFloat(document.getElementById('sculptBrushSize').value) * 0.5;
    const radiusSq = radius * radius;
    let changed = false;
    const strength = 0.02; 

    for (let i = 0; i < sculptTarget.cpuPos.length; i += 3) {
        const vx = sculptTarget.cpuPos[i], vy = sculptTarget.cpuPos[i+1], vz = sculptTarget.cpuPos[i+2];
        const distSq = (vx-hitPoint[0])**2 + (vy-hitPoint[1])**2 + (vz-hitPoint[2])**2;
        
        if (distSq < radiusSq) {
            changed = true;
            
            const dist = Math.sqrt(distSq);
            const t = Math.max(0, Math.min(1, dist / radius));
            const falloff = 1.0 - (t * t * (3 - 2 * t)); 
            const pushAmt = falloff * strength;
            
            if (window.sculptTool === 'raise') {
                sculptTarget.cpuPos[i] += hitNormal[0] * pushAmt;
                sculptTarget.cpuPos[i+1] += hitNormal[1] * pushAmt;
                sculptTarget.cpuPos[i+2] += hitNormal[2] * pushAmt;
            } else if (window.sculptTool === 'lower') {
                sculptTarget.cpuPos[i] -= hitNormal[0] * pushAmt;
                sculptTarget.cpuPos[i+1] -= hitNormal[1] * pushAmt;
                sculptTarget.cpuPos[i+2] -= hitNormal[2] * pushAmt;
            } else if (window.sculptTool === 'flatten') {
                sculptTarget.cpuPos[i] += (hitPoint[0] - vx) * falloff * 0.2;
                sculptTarget.cpuPos[i+1] += (hitPoint[1] - vy) * falloff * 0.2;
                sculptTarget.cpuPos[i+2] += (hitPoint[2] - vz) * falloff * 0.2;
            }
        }
    }
    
    if (changed) updateNormals(sculptTarget);
};