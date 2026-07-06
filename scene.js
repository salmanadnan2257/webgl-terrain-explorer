var gl, canvas;
var litProgram, wireProgram, skyProgram, waterProgram;
var objects = [];
var keys = {};
var lastT = 0;
var pointerLocked = false;
var elapsed = 0;
//var debugMode = false;

// water mesh stuff
var waterObj = null;
var waterRes = 40;
var waterSz = 42;
var waterLevel = -0.25;

var cam = {
    pos: [0, 4, 10],
    pitch: -0.15, yaw: 0, roll: 0,
    speed: 5.0
};

var frustum = {
    left: -0.12, right: 0.12,
    bottom: -0.08, top: 0.08,
    near: 0.1, far: 120.0
};

var mode = 2; // 0=wireframe, 1=flat, 2=smooth
var lightDir = v3norm([0.6, 1.0, 0.8]);
var fogCol = [0.7, 0.8, 0.92];
var fogNear = 15.0, fogFar = 55.0;

// sky dome mesh
var skyPosBuf = null;
var skyColBuf = null;
var skyVerts = 0;

// -------- height function for terrain --------
function heightAt(x, z) {
    var h = 1.5 * Math.sin(x * 0.12) * Math.cos(z * 0.15);
    h += 0.7 * Math.sin(x * 0.3 + z * 0.25);
    h += 0.3 * Math.cos(x * 0.5) * Math.sin(z * 0.4);
    return h;
}

function heightColor(h) {
    if (h < -0.3) return [0.35, 0.28, 0.18];
    if (h < 0.8) {
        var t = (h + 0.3) / 1.1;
        return [0.2 + 0.15*t, 0.4 + 0.25*t, 0.15 + 0.1*t];
    }
    return [0.45, 0.38, 0.25];
}

// -------- mesh generators --------

function genTerrain(sz, res) {
    var pos = [], flatN = [], smoothN = [], col = [];
    var step = sz / res;
    var half = sz / 2;

    // precompute grid heights and smooth normals
    var heights = [];
    var sNorms = [];
    for (var j = 0; j <= res; j++) {
        heights[j] = [];
        sNorms[j] = [];
        for (var i = 0; i <= res; i++) {
            var x = i * step - half;
            var z = j * step - half;
            heights[j][i] = heightAt(x, z);
            // approximate normal from gradient
            var dx = heightAt(x + 0.01, z) - heightAt(x - 0.01, z);
            var dz = heightAt(x, z + 0.01) - heightAt(x, z - 0.01);
            sNorms[j][i] = v3norm([-dx / 0.02, 1, -dz / 0.02]);
        }
    }

    for (var j = 0; j < res; j++) {
        for (var i = 0; i < res; i++) {
            var x0 = i * step - half, x1 = (i+1) * step - half;
            var z0 = j * step - half, z1 = (j+1) * step - half;

            var p00 = [x0, heights[j][i], z0];
            var p10 = [x1, heights[j][i+1], z0];
            var p01 = [x0, heights[j+1][i], z1];
            var p11 = [x1, heights[j+1][i+1], z1];

            // tri 1: p00, p01, p10 (CCW from above)
            var e1 = v3sub(p01, p00), e2 = v3sub(p10, p00);
            var fn1 = v3norm(v3cross(e1, e2));

            // tri 2: p01, p11, p10
            var e3 = v3sub(p11, p01), e4 = v3sub(p10, p01);
            var fn2 = v3norm(v3cross(e3, e4));

            var c00 = heightColor(heights[j][i]);
            var c10 = heightColor(heights[j][i+1]);
            var c01 = heightColor(heights[j+1][i]);
            var c11 = heightColor(heights[j+1][i+1]);

            // push tri 1
            pos.push(...p00, ...p01, ...p10);
            flatN.push(...fn1, ...fn1, ...fn1);
            smoothN.push(...sNorms[j][i], ...sNorms[j+1][i], ...sNorms[j][i+1]);
            col.push(...c00, ...c01, ...c10);

            // push tri 2
            pos.push(...p01, ...p11, ...p10);
            flatN.push(...fn2, ...fn2, ...fn2);
            smoothN.push(...sNorms[j+1][i], ...sNorms[j+1][i+1], ...sNorms[j][i+1]);
            col.push(...c01, ...c11, ...c10);
        }
    }

    return makeMesh(pos, flatN, smoothN, col);
}

function genBox(w, h, d, color) {
    var hw = w/2, hh = h/2, hd = d/2;
    var faces = [
        // front
        [[-hw,-hh,hd],[hw,-hh,hd],[hw,hh,hd],[-hw,hh,hd], [0,0,1]],
        // back
        [[hw,-hh,-hd],[-hw,-hh,-hd],[-hw,hh,-hd],[hw,hh,-hd], [0,0,-1]],
        // right
        [[hw,-hh,hd],[hw,-hh,-hd],[hw,hh,-hd],[hw,hh,hd], [1,0,0]],
        // left
        [[-hw,-hh,-hd],[-hw,-hh,hd],[-hw,hh,hd],[-hw,hh,-hd], [-1,0,0]],
        // top
        [[-hw,hh,hd],[hw,hh,hd],[hw,hh,-hd],[-hw,hh,-hd], [0,1,0]],
        // bottom
        [[-hw,-hh,-hd],[hw,-hh,-hd],[hw,-hh,hd],[-hw,-hh,hd], [0,-1,0]]
    ];

    var pos = [], flatN = [], col = [];
    for (var f = 0; f < faces.length; f++) {
        var face = faces[f];
        var v0 = face[0], v1 = face[1], v2 = face[2], v3 = face[3], n = face[4];
        // two tris: v0,v1,v2 and v0,v2,v3
        pos.push(...v0, ...v1, ...v2, ...v0, ...v2, ...v3);
        for (var k = 0; k < 6; k++) { flatN.push(...n); col.push(...color); }
    }
    // for a box, smooth normals = flat normals (sharp edges)
    return makeMesh(pos, flatN, flatN.slice(), col);
}

function genCylinder(r, h, seg, color) {
    var pos = [], flatN = [], smoothN = [], col = [];
    var da = 2 * Math.PI / seg;

    for (var i = 0; i < seg; i++) {
        var a0 = i * da, a1 = (i+1) * da;
        var c0 = Math.cos(a0), s0 = Math.sin(a0);
        var c1 = Math.cos(a1), s1 = Math.sin(a1);

        // side quad (2 tris)
        var p0 = [r*c0, 0, r*s0];
        var p1 = [r*c1, 0, r*s1];
        var p2 = [r*c1, h, r*s1];
        var p3 = [r*c0, h, r*s0];

        var faceNorm = v3norm(v3cross(v3sub(p3,p0), v3sub(p1,p0)));

        var sn0 = [c0, 0, s0];
        var sn1 = [c1, 0, s1];

        pos.push(...p0, ...p3, ...p1, ...p1, ...p3, ...p2);
        flatN.push(...faceNorm,...faceNorm,...faceNorm,...faceNorm,...faceNorm,...faceNorm);
        smoothN.push(...sn0,...sn0,...sn1,...sn1,...sn0,...sn1);
        for (var k = 0; k < 6; k++) col.push(...color);

        // top cap
        pos.push(0,h,0, ...p3, ...p2);
        var tn = [0,1,0];
        flatN.push(...tn,...tn,...tn);
        smoothN.push(...tn,...tn,...tn);
        for (var k = 0; k < 3; k++) col.push(...color);

        // bottom cap
        pos.push(0,0,0, ...p1, ...p0);
        var bn = [0,-1,0];
        flatN.push(...bn,...bn,...bn);
        smoothN.push(...bn,...bn,...bn);
        for (var k = 0; k < 3; k++) col.push(...color);
    }
    return makeMesh(pos, flatN, smoothN, col);
}

function genCone(r, h, seg, color) {
    var pos = [], flatN = [], smoothN = [], col = [];
    var da = 2 * Math.PI / seg;
    var sl = Math.sqrt(r*r + h*h);
    var ny = r / sl;
    var nr = h / sl;

    for (var i = 0; i < seg; i++) {
        var a0 = i * da, a1 = (i+1) * da;
        var c0 = Math.cos(a0), s0 = Math.sin(a0);
        var c1 = Math.cos(a1), s1 = Math.sin(a1);

        var p0 = [r*c0, 0, r*s0];
        var p1 = [r*c1, 0, r*s1];
        var apex = [0, h, 0];

        var faceNorm = v3norm(v3cross(v3sub(p0,p1), v3sub(apex,p1)));

        var sn0 = v3norm([nr*c0, ny, nr*s0]);
        var sn1 = v3norm([nr*c1, ny, nr*s1]);
        var snApex = v3norm([nr*(c0+c1)/2, ny, nr*(s0+s1)/2]);

        pos.push(...p1, ...p0, ...apex);
        flatN.push(...faceNorm, ...faceNorm, ...faceNorm);
        smoothN.push(...sn1, ...sn0, ...snApex);
        for (var k = 0; k < 3; k++) col.push(...color);

        // base
        pos.push(0,0,0, ...p1, ...p0);
        var bn = [0,-1,0];
        flatN.push(...bn,...bn,...bn);
        smoothN.push(...bn,...bn,...bn);
        for (var k = 0; k < 3; k++) col.push(...color);
    }
    return makeMesh(pos, flatN, smoothN, col);
}

function genSphere(r, rings, segs, color) {
    var pos = [], flatN = [], smoothN = [], col = [];
    for (var i = 0; i < rings; i++) {
        var t0 = Math.PI * i / rings;
        var t1 = Math.PI * (i+1) / rings;
        for (var j = 0; j < segs; j++) {
            var p0 = Math.PI * 2 * j / segs;
            var p1 = Math.PI * 2 * (j+1) / segs;

            // NOTE: firefox was giving weird artifacts when rings < 6
            var v00 = sphPt(r, t0, p0), v10 = sphPt(r, t0, p1);
            var v01 = sphPt(r, t1, p0), v11 = sphPt(r, t1, p1);

            var n00 = v3norm(v00), n10 = v3norm(v10);
            var n01 = v3norm(v01), n11 = v3norm(v11);

            // tri 1
            var e1 = v3sub(v10, v00), e2 = v3sub(v01, v00);
            var fn1 = v3norm(v3cross(e1, e2));
            pos.push(...v00,...v10,...v01);
            flatN.push(...fn1,...fn1,...fn1);
            smoothN.push(...n00,...n10,...n01);
            col.push(...color,...color,...color);

            // tri 2
            var e3 = v3sub(v11, v10), e4 = v3sub(v01, v10);
            var fn2 = v3norm(v3cross(e3, e4));
            pos.push(...v10,...v11,...v01);
            flatN.push(...fn2,...fn2,...fn2);
            smoothN.push(...n10,...n11,...n01);
            col.push(...color,...color,...color);
        }
    }
    return makeMesh(pos, flatN, smoothN, col);
}

function sphPt(r, theta, phi) {
    return [
        r * Math.sin(theta) * Math.cos(phi),
        r * Math.cos(theta),
        r * Math.sin(theta) * Math.sin(phi)
    ];
}

function makeMesh(pos, flatN, smoothN, col) {
    var numVerts = pos.length / 3;
    // build wireframe lines from triangle verts
    var lines = [];
    for (var i = 0; i < numVerts; i += 3) {
        var i0 = i*3, i1 = (i+1)*3, i2 = (i+2)*3;
        lines.push(pos[i0],pos[i0+1],pos[i0+2], pos[i1],pos[i1+1],pos[i1+2]);
        lines.push(pos[i1],pos[i1+1],pos[i1+2], pos[i2],pos[i2+1],pos[i2+2]);
        lines.push(pos[i2],pos[i2+1],pos[i2+2], pos[i0],pos[i0+1],pos[i0+2]);
    }
    return {
        pos: new Float32Array(pos),
        flatN: new Float32Array(flatN),
        smoothN: new Float32Array(smoothN),
        col: new Float32Array(col),
        lines: new Float32Array(lines),
        nVerts: numVerts,
        nLineVerts: lines.length / 3
    };
}

// -------- sky dome --------
function buildSkyDome(r, rings, segs) {
    var pos = [], col = [];
    for (var i = 0; i < rings; i++) {
        var t0 = Math.PI * i / rings;
        var t1 = Math.PI * (i+1) / rings;
        for (var j = 0; j < segs; j++) {
            var p0 = 2 * Math.PI * j / segs;
            var p1 = 2 * Math.PI * (j+1) / segs;

            var v00 = sphPt(r, t0, p0), v10 = sphPt(r, t0, p1);
            var v01 = sphPt(r, t1, p0), v11 = sphPt(r, t1, p1);

            pos.push(...v00,...v10,...v01, ...v10,...v11,...v01);

            var verts = [v00,v10,v01, v10,v11,v01];
            for (var k = 0; k < 6; k++) {
                var ny = verts[k][1] / r;
                var c = skyGrad(ny);
                col.push(c[0], c[1], c[2]);
            }
        }
    }
    skyVerts = pos.length / 3;
    skyPosBuf = mkBuf(new Float32Array(pos));
    skyColBuf = mkBuf(new Float32Array(col));
}

function skyGrad(ny) {
    if (ny > 0.3) {
        var t = (ny - 0.3) / 0.7;
        return [0.3 - t*0.12, 0.5 - t*0.1, 0.85 + t*0.1];
    } else if (ny > -0.1) {
        var t = (ny + 0.1) / 0.4;
        return [0.75 - t*0.45, 0.82 - t*0.32, 0.92 - t*0.07];
    } else {
        var t = (ny + 1.0) / 0.9;
        return [0.65 - t*0.2, 0.6 - t*0.25, 0.55 - t*0.2];
    }
}

// -------- water plane --------
function genWaterGrid() {
    var step = waterSz / waterRes;
    var half = waterSz / 2;
    var pos = [], norms = [], col = [];
    var wc = [0.15, 0.35, 0.55];

    for (var j = 0; j < waterRes; j++) {
        for (var i = 0; i < waterRes; i++) {
            var x0 = i * step - half, x1 = (i+1) * step - half;
            var z0 = j * step - half, z1 = (j+1) * step - half;

            pos.push(x0, waterLevel, z0);
            pos.push(x0, waterLevel, z1);
            pos.push(x1, waterLevel, z0);
            pos.push(x0, waterLevel, z1);
            pos.push(x1, waterLevel, z1);
            pos.push(x1, waterLevel, z0);

            for (var k = 0; k < 6; k++) {
                norms.push(0, 1, 0);
                col.push(...wc);
            }
        }
    }
    var numVerts = pos.length / 3;
    var posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.DYNAMIC_DRAW);

    waterObj = {
        posBuf: posBuf,
        normBuf: mkBuf(new Float32Array(norms)),
        colBuf: mkBuf(new Float32Array(col)),
        nVerts: numVerts
    };
}

function updateWater(t) {
    if (!waterObj) return;
    var step = waterSz / waterRes;
    var half = waterSz / 2;
    var pos = [];

    for (var j = 0; j < waterRes; j++) {
        for (var i = 0; i < waterRes; i++) {
            var x0 = i * step - half, x1 = (i+1) * step - half;
            var z0 = j * step - half, z1 = (j+1) * step - half;

            var y00 = waterLevel + waveH(x0, z0, t);
            var y01 = waterLevel + waveH(x0, z1, t);
            var y10 = waterLevel + waveH(x1, z0, t);
            var y11 = waterLevel + waveH(x1, z1, t);

            pos.push(x0,y00,z0, x0,y01,z1, x1,y10,z0);
            pos.push(x0,y01,z1, x1,y11,z1, x1,y10,z0);
        }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, waterObj.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(pos));
}

function waveH(x, z, t) {
    return 0.08 * Math.sin(x * 0.5 + t * 1.2) +
           0.05 * Math.cos(z * 0.7 + t * 0.9) +
           0.03 * Math.sin((x + z) * 0.3 + t * 1.8);
}

// -------- buffer creation --------
function uploadMesh(mesh, modelMat) {
    var obj = {
        posBuf: mkBuf(mesh.pos),
        flatBuf: mkBuf(mesh.flatN),
        smoothBuf: mkBuf(mesh.smoothN),
        colBuf: mkBuf(mesh.col),
        lineBuf: mkBuf(mesh.lines),
        nVerts: mesh.nVerts,
        nLineVerts: mesh.nLineVerts,
        model: modelMat
    };
    objects.push(obj);
    return obj;
}

function mkBuf(data) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
}

// -------- shaders --------
var litVS = `
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec3 aCol;
uniform mat4 uMV;
uniform mat4 uP;
uniform mat4 uNorm;
varying vec3 vN;
varying vec3 vPos;
varying vec3 vCol;
void main() {
    vec4 mv = uMV * vec4(aPos, 1.0);
    vPos = mv.xyz;
    vN = normalize((uNorm * vec4(aNorm, 0.0)).xyz);
    vCol = aCol;
    gl_Position = uP * mv;
}`;

var litFS = `
precision mediump float;
varying vec3 vN;
varying vec3 vPos;
varying vec3 vCol;
uniform vec3 uLightDir;
uniform vec3 uFogCol;
uniform float uFogNear;
uniform float uFogFar;
void main() {
    vec3 n = normalize(vN);
    float diff = max(dot(n, uLightDir), 0.0);
    vec3 vd = normalize(-vPos);
    vec3 ref = reflect(-uLightDir, n);
    float spec = pow(max(dot(vd, ref), 0.0), 24.0);
    vec3 amb = vec3(0.18);
    vec3 c = vCol * (amb + vec3(0.85) * diff) + vec3(1.0) * spec * 0.2;
    //c = n * 0.5 + 0.5; // debug normals
    float dist = length(vPos);
    float fog = clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
    c = mix(c, uFogCol, fog);
    gl_FragColor = vec4(c, 1.0);
}`;

var wireVS = `
attribute vec3 aPos;
uniform mat4 uMV;
uniform mat4 uP;
void main() {
    gl_Position = uP * uMV * vec4(aPos, 1.0);
}`;

var wireFS = `
precision mediump float;
uniform vec3 uWireCol;
void main() {
    gl_FragColor = vec4(uWireCol, 1.0);
}`;

var skyVS = `
attribute vec3 aPos;
attribute vec3 aCol;
uniform mat4 uMV;
uniform mat4 uP;
varying vec3 vCol;
void main() {
    vCol = aCol;
    gl_Position = uP * uMV * vec4(aPos, 1.0);
}`;

var skyFS = `
precision mediump float;
varying vec3 vCol;
void main() {
    gl_FragColor = vec4(vCol, 1.0);
}`;

var waterVS = `
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec3 aCol;
uniform mat4 uMV;
uniform mat4 uP;
uniform mat4 uNorm;
varying vec3 vN;
varying vec3 vPos;
varying vec3 vCol;
void main() {
    vec4 mv = uMV * vec4(aPos, 1.0);
    vPos = mv.xyz;
    vN = normalize((uNorm * vec4(aNorm, 0.0)).xyz);
    vCol = aCol;
    gl_Position = uP * mv;
}`;

var waterFS = `
precision mediump float;
varying vec3 vN;
varying vec3 vPos;
varying vec3 vCol;
uniform vec3 uLightDir;
uniform vec3 uFogCol;
uniform float uFogNear;
uniform float uFogFar;
void main() {
    vec3 n = normalize(vN);
    float diff = max(dot(n, uLightDir), 0.0);
    vec3 vd = normalize(-vPos);
    vec3 ref = reflect(-uLightDir, n);
    float spec = pow(max(dot(vd, ref), 0.0), 32.0);
    vec3 amb = vec3(0.22);
    vec3 c = vCol * (amb + vec3(0.7) * diff) + vec3(1.0) * spec * 0.35;
    float dist = length(vPos);
    float fog = clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
    c = mix(c, uFogCol, fog);
    gl_FragColor = vec4(c, 0.55);
}`;

// -------- init --------
function init() {
    canvas = document.getElementById("glcanvas");
    gl = WebGLUtils.setupWebGL(canvas);
    if (!gl) return;
    console.log("webgl context ok");

    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.53, 0.72, 0.88, 1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);

    litProgram = initShaders(gl, litVS, litFS);
    wireProgram = initShaders(gl, wireVS, wireFS);
    skyProgram = initShaders(gl, skyVS, skyFS);
    waterProgram = initShaders(gl, waterVS, waterFS);

    buildScene();
    buildSkyDome(50, 16, 24);
    genWaterGrid();
    setupInput();
    requestAnimationFrame(tick);
}

// -------- scene --------
function buildScene() {
    // terrain: 40x40, size=40
    var terrain = genTerrain(40, 40);
    uploadMesh(terrain, m4());
    //console.log("terrain verts: " + terrain.nVerts);

    // boundary walls (4 thin walls along edges)
    // TODO: maybe make walls taller so you cant see over them
    var wallH = 3.5, wallThick = 0.3, half = 20;
    var wallCol = [0.55, 0.45, 0.35];
    // front wall (z = -half)
    uploadMesh(genBox(40, wallH, wallThick, wallCol), m4translate(0, wallH/2 + heightAt(0, -half), -half));
    // back wall (z = +half)
    uploadMesh(genBox(40, wallH, wallThick, wallCol), m4translate(0, wallH/2 + heightAt(0, half), half));
    // left wall (x = -half)
    uploadMesh(genBox(wallThick, wallH, 40, wallCol), m4translate(-half, wallH/2 + heightAt(-half, 0), 0));
    // right wall (x = +half)
    uploadMesh(genBox(wallThick, wallH, 40, wallCol), m4translate(half, wallH/2 + heightAt(half, 0), 0));

    // houses (3)
    var housePositions = [[6, 0, -5], [-8, 0, 4], [3, 0, 10]];
    var houseSizes = [[3, 3, 4], [4, 2.5, 3], [2.5, 3.5, 3.5]];
    var houseColors = [[0.85, 0.75, 0.6], [0.8, 0.7, 0.55], [0.9, 0.8, 0.65]];
    var roofCol = [0.55, 0.2, 0.15];
    for (var i = 0; i < 3; i++) {
        var hp = housePositions[i];
        var hs = houseSizes[i];
        var y = heightAt(hp[0], hp[2]);
        // walls
        uploadMesh(genBox(hs[0], hs[1], hs[2], houseColors[i]),
            m4translate(hp[0], y + hs[1]/2, hp[2]));
        // roof (pyramid-ish: use a cone with 4 segments for square roof look)
        uploadMesh(genCone(hs[0]*0.8, hs[1]*0.6, 4, roofCol),
            m4translate(hp[0], y + hs[1], hp[2]));
    }

    // trees (6)
    var treePos = [[-4, 0, -8], [10, 0, 3], [-12, 0, -3], [7, 0, -12], [-6, 0, 12], [14, 0, 8]];
    var trunkCol = [0.4, 0.25, 0.12];
    var leafCol = [0.15, 0.45, 0.12];
    for (var t = 0; t < treePos.length; t++) {
        var tp = treePos[t];
        var y = heightAt(tp[0], tp[2]);
        var tH = 1.2 + Math.random() * 0.6;
        var tR = 0.12 + Math.random() * 0.05;
        var lH = 1.8 + Math.random() * 0.8;
        var lR = 0.8 + Math.random() * 0.3;
        // trunk
        uploadMesh(genCylinder(tR, tH, 8, trunkCol),
            m4translate(tp[0], y, tp[2]));
        // foliage (layered cones)
        uploadMesh(genCone(lR, lH, 8, leafCol),
            m4translate(tp[0], y + tH * 0.6, tp[2]));
        uploadMesh(genCone(lR * 0.75, lH * 0.8, 8, [0.12, 0.5, 0.1]),
            m4translate(tp[0], y + tH * 0.6 + lH * 0.45, tp[2]));
    }

    // decorative spheres (rocks)
    var rockCol = [0.5, 0.48, 0.44];
    uploadMesh(genSphere(0.5, 8, 10, rockCol), m4translate(-2, heightAt(-2, 2) + 0.3, 2));
    uploadMesh(genSphere(0.35, 8, 10, [0.55, 0.5, 0.45]), m4translate(12, heightAt(12, -6) + 0.2, -6));
    uploadMesh(genSphere(0.6, 8, 10, [0.48, 0.45, 0.4]), m4translate(-10, heightAt(-10, -10) + 0.35, -10));
}

// -------- camera & view --------
//
// Conventions (these define EVERYTHING):
//   yaw=0 → looking along -Z;  yaw+ → turn RIGHT
//   pitch=0 → level;           pitch+ → look UP
//   roll=0 → level;            roll+ → tilt RIGHT (CW from camera's POV)
//
// Forward, right, up are computed directly from trig, no rotation matrices.

function camAxes() {
    var sy = Math.sin(cam.yaw),  cy = Math.cos(cam.yaw);
    var sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch);
    var sr = Math.sin(cam.roll),  cr = Math.cos(cam.roll);

    // yaw=0 → forward is [0, 0, -1] (into screen)
    // yaw+ → turn RIGHT → forward rotates toward +X
    // pitch+ → look UP → forward tilts toward +Y
    var fwd = v3norm([sy * cp, sp, -cy * cp]);

    // right is perpendicular to forward on XZ plane
    var rBase = [cy, 0, sy];
    var uBase = v3norm(v3cross(rBase, fwd));
    rBase = v3cross(fwd, uBase);

    // apply roll around forward axis
    var right = v3add(v3scale(rBase, cr), v3scale(uBase, -sr));
    var up    = v3add(v3scale(uBase, cr), v3scale(rBase, sr));

    return { forward: fwd, right: right, up: up };
}

function getViewMat() {
    var ax = camAxes();
    var r = new Float32Array(16);

    // row 0 = right,  row 1 = up,  row 2 = -forward
    r[0]  = ax.right[0];   r[4]  = ax.right[1];   r[8]  = ax.right[2];
    r[1]  = ax.up[0];      r[5]  = ax.up[1];      r[9]  = ax.up[2];
    r[2]  = -ax.forward[0]; r[6] = -ax.forward[1]; r[10] = -ax.forward[2];
    r[15] = 1;

    r[12] = -v3dot(ax.right, cam.pos);
    r[13] = -v3dot(ax.up, cam.pos);
    r[14] = v3dot(ax.forward, cam.pos);

    return r;
}

function getProjMat() {
    return m4frustum(frustum.left, frustum.right, frustum.bottom, frustum.top,
                     frustum.near, frustum.far);
}

function updateCam(dt) {
    var moveStep = cam.speed * dt;
    var ax = camAxes();

    // WASD: move relative to where you're looking
    if (keys["w"] || keys["W"]) cam.pos = v3add(cam.pos, v3scale(ax.forward, moveStep));
    if (keys["s"] || keys["S"]) cam.pos = v3add(cam.pos, v3scale(ax.forward, -moveStep));
    if (keys["d"] || keys["D"]) cam.pos = v3add(cam.pos, v3scale(ax.right, moveStep));
    if (keys["a"] || keys["A"]) cam.pos = v3add(cam.pos, v3scale(ax.right, -moveStep));
    if (keys[" "]) cam.pos = v3add(cam.pos, v3scale(ax.up, moveStep));
    if (keys["Shift"]) cam.pos = v3add(cam.pos, v3scale(ax.up, -moveStep));

    // Arrow keys: explicit sign matches convention comments above
    var rotSpd = 1.5 * dt;
    if (keys["ArrowUp"])    cam.pitch += rotSpd;   // look up
    if (keys["ArrowDown"])  cam.pitch -= rotSpd;   // look down
    if (keys["ArrowRight"]) cam.yaw   += rotSpd;   // turn right
    if (keys["ArrowLeft"])  cam.yaw   -= rotSpd;   // turn left
    if (keys["e"] || keys["E"]) cam.roll += rotSpd; // tilt right
    if (keys["q"] || keys["Q"]) cam.roll -= rotSpd; // tilt left
    //console.log("pitch=" + cam.pitch.toFixed(2) + " yaw=" + cam.yaw.toFixed(2));

    // clamp position
    var bound = 19;
    cam.pos[0] = Math.max(-bound, Math.min(bound, cam.pos[0]));
    cam.pos[2] = Math.max(-bound, Math.min(bound, cam.pos[2]));
    var minY = heightAt(cam.pos[0], cam.pos[2]) + 1.7;
    if (cam.pos[1] < minY) cam.pos[1] = minY;
    if (cam.pos[1] > 25) cam.pos[1] = 25; // dont go above skybox basically
    cam.pitch = Math.max(-Math.PI/2 + 0.05, Math.min(Math.PI/2 - 0.05, cam.pitch));
    // wrap yaw and roll so they dont grow forever
    cam.yaw = cam.yaw % (2 * Math.PI);
    cam.roll = cam.roll % (2 * Math.PI);
}

// -------- render --------
function render() {
    if (mode === 0) gl.clearColor(0.08, 0.08, 0.12, 1.0);
    else gl.clearColor(fogCol[0], fogCol[1], fogCol[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var view = getViewMat();
    var proj = getProjMat();

    if (mode === 0) {
        renderWireframe(view, proj);
    } else {
        renderSky(view, proj);
        renderLit(view, proj);
        renderWater(view, proj);
    }
}

function renderSky(view, proj) {
    gl.useProgram(skyProgram);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    // center sky dome on camera
    var skyModel = m4translate(cam.pos[0], cam.pos[1], cam.pos[2]);
    var skyMV = m4mul(view, skyModel);

    gl.uniformMatrix4fv(gl.getUniformLocation(skyProgram, "uP"), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(skyProgram, "uMV"), false, skyMV);

    var aPos = gl.getAttribLocation(skyProgram, "aPos");
    var aCol = gl.getAttribLocation(skyProgram, "aCol");
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aCol);

    gl.bindBuffer(gl.ARRAY_BUFFER, skyPosBuf);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyColBuf);
    gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.TRIANGLES, 0, skyVerts);

    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aCol);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
}

function renderLit(view, proj) {
    gl.useProgram(litProgram);

    var uP = gl.getUniformLocation(litProgram, "uP");
    var uMV = gl.getUniformLocation(litProgram, "uMV");
    var uNorm = gl.getUniformLocation(litProgram, "uNorm");
    var uLight = gl.getUniformLocation(litProgram, "uLightDir");

    gl.uniformMatrix4fv(uP, false, proj);
    gl.uniform3fv(uLight, lightDir);
    gl.uniform3fv(gl.getUniformLocation(litProgram, "uFogCol"), fogCol);
    gl.uniform1f(gl.getUniformLocation(litProgram, "uFogNear"), fogNear);
    gl.uniform1f(gl.getUniformLocation(litProgram, "uFogFar"), fogFar);

    var aPos = gl.getAttribLocation(litProgram, "aPos");
    var aNorm = gl.getAttribLocation(litProgram, "aNorm");
    var aCol = gl.getAttribLocation(litProgram, "aCol");

    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aNorm);
    gl.enableVertexAttribArray(aCol);

    for (var i = 0; i < objects.length; i++) {
        var obj = objects[i];
        var modelView = m4mul(view, obj.model);
        var normMat = m4normalMatrix(modelView);

        gl.uniformMatrix4fv(uMV, false, modelView);
        gl.uniformMatrix4fv(uNorm, false, normMat);

        gl.bindBuffer(gl.ARRAY_BUFFER, obj.posBuf);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, mode === 1 ? obj.flatBuf : obj.smoothBuf);
        gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, obj.colBuf);
        gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 0, 0);

        gl.drawArrays(gl.TRIANGLES, 0, obj.nVerts);
    }

    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aNorm);
    gl.disableVertexAttribArray(aCol);
}

function renderWireframe(view, proj) {
    gl.useProgram(wireProgram);

    var uP = gl.getUniformLocation(wireProgram, "uP");
    var uMV = gl.getUniformLocation(wireProgram, "uMV");
    var uWireColor = gl.getUniformLocation(wireProgram, "uWireCol");

    gl.uniformMatrix4fv(uP, false, proj);
    gl.uniform3fv(uWireColor, [0.9, 0.95, 1.0]);

    var aPos = gl.getAttribLocation(wireProgram, "aPos");
    gl.enableVertexAttribArray(aPos);

    for (var i = 0; i < objects.length; i++) {
        var obj = objects[i];
        var modelView = m4mul(view, obj.model);
        gl.uniformMatrix4fv(uMV, false, modelView);

        gl.bindBuffer(gl.ARRAY_BUFFER, obj.lineBuf);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.LINES, 0, obj.nLineVerts);
    }

    gl.disableVertexAttribArray(aPos);
}

function renderWater(view, proj) {
    if (!waterObj) return;
    gl.useProgram(waterProgram);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);

    var waterMV = m4mul(view, m4());
    var waterNM = m4normalMatrix(waterMV);

    gl.uniformMatrix4fv(gl.getUniformLocation(waterProgram, "uP"), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(waterProgram, "uMV"), false, waterMV);
    gl.uniformMatrix4fv(gl.getUniformLocation(waterProgram, "uNorm"), false, waterNM);
    gl.uniform3fv(gl.getUniformLocation(waterProgram, "uLightDir"), lightDir);
    gl.uniform3fv(gl.getUniformLocation(waterProgram, "uFogCol"), fogCol);
    gl.uniform1f(gl.getUniformLocation(waterProgram, "uFogNear"), fogNear);
    gl.uniform1f(gl.getUniformLocation(waterProgram, "uFogFar"), fogFar);

    var aPos = gl.getAttribLocation(waterProgram, "aPos");
    var aNorm = gl.getAttribLocation(waterProgram, "aNorm");
    var aCol = gl.getAttribLocation(waterProgram, "aCol");
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aNorm);
    gl.enableVertexAttribArray(aCol);

    gl.bindBuffer(gl.ARRAY_BUFFER, waterObj.posBuf);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, waterObj.normBuf);
    gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, waterObj.colBuf);
    gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.TRIANGLES, 0, waterObj.nVerts);

    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aNorm);
    gl.disableVertexAttribArray(aCol);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
}

// -------- input --------
function setupInput() {
    document.addEventListener("keydown", function(e) {
        keys[e.key] = true;
        if (e.key === " " || e.key.startsWith("Arrow")) e.preventDefault();
        if (e.key === "1") { mode = 0; updBtns(); }
        if (e.key === "2") { mode = 1; updBtns(); }
        if (e.key === "3") { mode = 2; updBtns(); }
        if (e.key === "r" || e.key === "R") {
            cam.pos = [0, 4, 10]; cam.pitch = -0.15; cam.yaw = 0; cam.roll = 0;
        }
    });
    document.addEventListener("keyup", function(e) { keys[e.key] = false; });

    canvas.addEventListener("click", function() {
        canvas.requestPointerLock();
    });
    document.addEventListener("pointerlockchange", function() {
        pointerLocked = (document.pointerLockElement === canvas);
    });
    document.addEventListener("mousemove", function(e) {
        if (!pointerLocked) return;
        cam.yaw   += e.movementX * 0.003;  // mouse right → turn right
        cam.pitch -= e.movementY * 0.003;  // mouse up → look up (movementY is negative when up)
    });

    // sliders
    bindSlider("sNear", function(v) { frustum.near = v; });
    bindSlider("sFar", function(v) { frustum.far = v; });
    bindSlider("sLeft", function(v) { frustum.left = v; });
    bindSlider("sRight", function(v) { frustum.right = v; });
    bindSlider("sBottom", function(v) { frustum.bottom = v; });
    bindSlider("sTop", function(v) { frustum.top = v; });
    bindSlider("sSpeed", function(v) { cam.speed = v; });
}

function bindSlider(id, callback) {
    var elem = document.getElementById(id);
    if (!elem) return;
    elem.addEventListener("input", function() {
        callback(parseFloat(this.value));
        var disp = document.getElementById(id + "V");
        if (disp) disp.textContent = parseFloat(this.value).toFixed(3);
    });
}

// -------- HUD --------
function updateHUD() {
    var modes = ["Wireframe", "Flat Shading", "Smooth (Phong)"];
    var hud = document.getElementById("hud");
    if (hud) {
        hud.innerHTML =
            "Mode: <b>" + modes[mode] + "</b> &nbsp;|&nbsp; " +
            "Pos: (" + cam.pos[0].toFixed(1) + ", " + cam.pos[1].toFixed(1) + ", " + cam.pos[2].toFixed(1) + ") &nbsp;|&nbsp; " +
            "Speed: " + cam.speed.toFixed(1) + " &nbsp;|&nbsp; " +
            "Pitch: " + (cam.pitch * 180/Math.PI).toFixed(1) + "° " +
            "Yaw: " + (cam.yaw * 180/Math.PI).toFixed(1) + "° " +
            "Roll: " + (cam.roll * 180/Math.PI).toFixed(1) + "°";
    }
}

// -------- main loop --------
function tick(t) {
    var dt = Math.min((t - lastT) / 1000, 0.05);
    lastT = t;
    elapsed += dt;

    updateCam(dt);
    updateWater(elapsed);
    render();
    updateHUD();
    requestAnimationFrame(tick);
}

window.onload = init;
window.addEventListener("resize", function() {
    if (!canvas) return;
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    gl.viewport(0, 0, canvas.width, canvas.height);
});
