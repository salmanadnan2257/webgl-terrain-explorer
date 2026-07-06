// ---- Vec3 helpers ----
function v3(x, y, z) { return [x, y, z]; }

function v3add(a, b) { return [a[0]+b[0], a[1]+b[1], a[2]+b[2]]; }
function v3sub(a, b) { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
function v3scale(a, s) { return [a[0]*s, a[1]*s, a[2]*s]; }
function v3dot(a, b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }
function v3cross(a, b) {
    return [
        a[1]*b[2] - a[2]*b[1],
        a[2]*b[0] - a[0]*b[2],
        a[0]*b[1] - a[1]*b[0]
    ];
}
function v3len(a) { return Math.sqrt(v3dot(a, a)); }
function v3norm(a) {
    var l = v3len(a);
    if (l < 1e-8) return [0, 0, 0];
    return [a[0]/l, a[1]/l, a[2]/l];
}
function v3negate(a) { return [-a[0], -a[1], -a[2]]; }

// ---- Mat4 (column-major Float32Array) ----
function m4() {
    return new Float32Array([
        1,0,0,0,
        0,1,0,0,
        0,0,1,0,
        0,0,0,1
    ]);
}

function m4mul(a, b) {
    var r = new Float32Array(16);
    for (var c = 0; c < 4; c++) {
        for (var row = 0; row < 4; row++) {
            var sum = 0;
            for (var k = 0; k < 4; k++) {
                sum += a[k*4 + row] * b[c*4 + k];
            }
            r[c*4 + row] = sum;
        }
    }
    return r;
}

function m4translate(tx, ty, tz) {
    var r = m4();
    r[12] = tx; r[13] = ty; r[14] = tz;
    return r;
}

function m4scale(sx, sy, sz) {
    var r = m4();
    r[0] = sx; r[5] = sy; r[10] = sz;
    return r;
}

function m4rotX(rad) {
    var r = m4();
    var c = Math.cos(rad), s = Math.sin(rad);
    r[5] = c; r[6] = s;
    r[9] = -s; r[10] = c;
    return r;
}

function m4rotY(rad) {
    var r = m4();
    var c = Math.cos(rad), s = Math.sin(rad);
    r[0] = c; r[2] = -s;
    r[8] = s; r[10] = c;
    return r;
}

function m4rotZ(rad) {
    var r = m4();
    var c = Math.cos(rad), s = Math.sin(rad);
    r[0] = c; r[1] = s;
    r[4] = -s; r[5] = c;
    return r;
}

function m4perspective(fovY, aspect, near, far) {
    var r = new Float32Array(16);
    var f = 1.0 / Math.tan(fovY / 2);
    var nf = 1 / (near - far);
    r[0] = f / aspect;
    r[5] = f;
    r[10] = (far + near) * nf;
    r[11] = -1;
    r[14] = 2 * far * near * nf;
    return r;
}

function m4frustum(l, r, b, t, n, f) {
    var out = new Float32Array(16);
    var rl = r - l, tb = t - b, fn = f - n;
    out[0] = 2*n / rl;
    out[5] = 2*n / tb;
    out[8] = (r+l) / rl;
    out[9] = (t+b) / tb;
    out[10] = -(f+n) / fn;
    out[11] = -1;
    out[14] = -2*f*n / fn;
    return out;
}

function m4lookAt(eye, center, up) {
    var f = v3norm(v3sub(center, eye));
    var s = v3norm(v3cross(f, up));
    var u = v3cross(s, f);

    var r = m4();
    r[0] = s[0]; r[4] = s[1]; r[8]  = s[2];
    r[1] = u[0]; r[5] = u[1]; r[9]  = u[2];
    r[2] = -f[0]; r[6] = -f[1]; r[10] = -f[2];
    r[12] = -v3dot(s, eye);
    r[13] = -v3dot(u, eye);
    r[14] = v3dot(f, eye);
    return r;
}

function m4transpose(m) {
    var r = new Float32Array(16);
    for (var i = 0; i < 4; i++)
        for (var j = 0; j < 4; j++)
            r[j*4+i] = m[i*4+j];
    return r;
}

function m4inverse(m) {
    var inv = new Float32Array(16);
    var a = m;

    inv[0]  =  a[5]*a[10]*a[15] - a[5]*a[11]*a[14] - a[9]*a[6]*a[15] + a[9]*a[7]*a[14] + a[13]*a[6]*a[11] - a[13]*a[7]*a[10];
    inv[4]  = -a[4]*a[10]*a[15] + a[4]*a[11]*a[14] + a[8]*a[6]*a[15] - a[8]*a[7]*a[14] - a[12]*a[6]*a[11] + a[12]*a[7]*a[10];
    inv[8]  =  a[4]*a[9]*a[15]  - a[4]*a[11]*a[13] - a[8]*a[5]*a[15] + a[8]*a[7]*a[13] + a[12]*a[5]*a[11] - a[12]*a[7]*a[9];
    inv[12] = -a[4]*a[9]*a[14]  + a[4]*a[10]*a[13] + a[8]*a[5]*a[14] - a[8]*a[6]*a[13] - a[12]*a[5]*a[10] + a[12]*a[6]*a[9];

    inv[1]  = -a[1]*a[10]*a[15] + a[1]*a[11]*a[14] + a[9]*a[2]*a[15] - a[9]*a[3]*a[14] - a[13]*a[2]*a[11] + a[13]*a[3]*a[10];
    inv[5]  =  a[0]*a[10]*a[15] - a[0]*a[11]*a[14] - a[8]*a[2]*a[15] + a[8]*a[3]*a[14] + a[12]*a[2]*a[11] - a[12]*a[3]*a[10];
    inv[9]  = -a[0]*a[9]*a[15]  + a[0]*a[11]*a[13] + a[8]*a[1]*a[15] - a[8]*a[3]*a[13] - a[12]*a[1]*a[11] + a[12]*a[3]*a[9];
    inv[13] =  a[0]*a[9]*a[14]  - a[0]*a[10]*a[13] - a[8]*a[1]*a[14] + a[8]*a[2]*a[13] + a[12]*a[1]*a[10] - a[12]*a[2]*a[9];

    inv[2]  =  a[1]*a[6]*a[15] - a[1]*a[7]*a[14] - a[5]*a[2]*a[15] + a[5]*a[3]*a[14] + a[13]*a[2]*a[7] - a[13]*a[3]*a[6];
    inv[6]  = -a[0]*a[6]*a[15] + a[0]*a[7]*a[14] + a[4]*a[2]*a[15] - a[4]*a[3]*a[14] - a[12]*a[2]*a[7] + a[12]*a[3]*a[6];
    inv[10] =  a[0]*a[5]*a[15] - a[0]*a[7]*a[13] - a[4]*a[1]*a[15] + a[4]*a[3]*a[13] + a[12]*a[1]*a[7] - a[12]*a[3]*a[5];
    inv[14] = -a[0]*a[5]*a[14] + a[0]*a[6]*a[13] + a[4]*a[1]*a[14] - a[4]*a[2]*a[13] - a[12]*a[1]*a[6] + a[12]*a[2]*a[5];

    inv[3]  = -a[1]*a[6]*a[11] + a[1]*a[7]*a[10] + a[5]*a[2]*a[11] - a[5]*a[3]*a[10] - a[9]*a[2]*a[7] + a[9]*a[3]*a[6];
    inv[7]  =  a[0]*a[6]*a[11] - a[0]*a[7]*a[10] - a[4]*a[2]*a[11] + a[4]*a[3]*a[10] + a[8]*a[2]*a[7] - a[8]*a[3]*a[6];
    inv[11] = -a[0]*a[5]*a[11] + a[0]*a[7]*a[9]  + a[4]*a[1]*a[11] - a[4]*a[3]*a[9]  - a[8]*a[1]*a[7] + a[8]*a[3]*a[5];
    inv[15] =  a[0]*a[5]*a[10] - a[0]*a[6]*a[9]  - a[4]*a[1]*a[10] + a[4]*a[2]*a[9]  + a[8]*a[1]*a[6] - a[8]*a[2]*a[5];

    var det = a[0]*inv[0] + a[1]*inv[4] + a[2]*inv[8] + a[3]*inv[12];
    if (Math.abs(det) < 1e-10) return m4();

    det = 1.0 / det;
    for (var i = 0; i < 16; i++) inv[i] *= det;
    return inv;
}

function m4normalMatrix(modelView) {
    return m4transpose(m4inverse(modelView));
}

// multiply mat4 * vec4
function m4mulV(m, v) {
    var r = [0, 0, 0, 0];
    for (var i = 0; i < 4; i++) {
        r[i] = m[i] * v[0] + m[4+i] * v[1] + m[8+i] * v[2] + m[12+i] * v[3];
    }
    return r;
}

function rad(deg) { return deg * Math.PI / 180; }
