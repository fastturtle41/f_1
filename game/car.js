// The 2026 car as a model. Every car shares one merged shape per detail level; only its paint (one small atlas) differs.
// So a full grid of 22 costs about as much to draw as the single car of the look test did.
const CarModel = (() => {
  const AXLE = 1.7, WHEELS = [[1, AXLE, .28, .3525], [-1, AXLE, .28, .3525], [1, -AXLE, .375, .355], [-1, -AXLE, .375, .355]]; // side, z, width, radius
  const lerp = (a, b, t) => a + (b - a) * t;

  // Smooth interpolation of every numeric key across a list of cross-sections.
  function sample(st, t) {
    const n = st.length - 1, f = Math.min(t * n, n - 1e-6), i = Math.floor(f), u = f - i;
    const a = st[Math.max(i - 1, 0)], b = st[i], c = st[i + 1], d = st[Math.min(i + 2, n)], out = {};
    for (const k in b) {
      const m1 = (c[k] - a[k]) / 2, m2 = (d[k] - b[k]) / 2, u2 = u * u, u3 = u2 * u;
      out[k] = (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * c[k] + (u3 - u2) * m2;
    }
    return out;
  }

  // A closed grid surface. point(u, v) -> [x, y, z]; v wraps around.
  function surface(point, nu, nv, caps) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      pos.push(...point(i / nu, j / nv)); uv.push(i / nu, j / nv);
    }
    const w = nv + 1;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = i * w + j, b = a + w;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nrm = g.attributes.normal; // weld the seam
    for (let i = 0; i <= nu; i++) {
      const a = i * w, b = a + nv, v = new THREE.Vector3(nrm.getX(a) + nrm.getX(b), nrm.getY(a) + nrm.getY(b), nrm.getZ(a) + nrm.getZ(b)).normalize();
      nrm.setXYZ(a, v.x, v.y, v.z); nrm.setXYZ(b, v.x, v.y, v.z);
    }
    if (!caps) return orient(g, nu, nv);
    // flat caps, as separate vertices so the edge stays crisp
    for (const end of [0, 1]) {
      const base = pos.length / 3, ring = [];
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < nv; j++) { const p = point(end, j / nv); ring.push(p); cx += p[0]; cy += p[1]; cz += p[2]; }
      pos.push(cx / nv, cy / nv, cz / nv); uv.push(end, 0.5);
      ring.forEach((p, j) => { pos.push(...p); uv.push(end, j / nv); });
      for (let j = 0; j < nv; j++) {
        const a = base + 1 + j, b = base + 1 + (j + 1) % nv;
        end ? idx.push(base, a, b) : idx.push(base, b, a);
      }
    }
    const h = new THREE.BufferGeometry();
    h.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    h.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    h.setIndex(idx);
    h.computeVertexNormals();
    for (let i = 0; i < nrm.count; i++) h.attributes.normal.setXYZ(i, nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    return orient(h, nu, nv);
  }

  // Turn a surface right side out: its normals must point away from the middle of each ring.
  function orient(g, nu, nv) {
    const p = g.attributes.position, n = g.attributes.normal, w = nv + 1; let sum = 0;
    for (let i = 0; i <= nu; i++) {
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < nv; j++) { cx += p.getX(i * w + j) / nv; cy += p.getY(i * w + j) / nv; cz += p.getZ(i * w + j) / nv; }
      for (let j = 0; j < nv; j++) { const k = i * w + j; sum += (p.getX(k) - cx) * n.getX(k) + (p.getY(k) - cy) * n.getY(k) + (p.getZ(k) - cz) * n.getZ(k); }
    }
    if (sum < 0) flip(g);
    return g;
  }

  // Body section: a rounded box from yb to yt, half-width hw around cx.
  // e = squareness, tw/bw = width at top/bottom, uc = how far the lower part tucks inwards.
  const bodyPoint = (st, side = 1) => (u, v) => {
    const s = sample(st, u), a = v * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), p = 2 / s.e;
    const px = Math.sign(c) * Math.abs(c) ** p, py = Math.sign(n) * Math.abs(n) ** p;
    const t = (py + 1) / 2;
    const x = s.cx + s.hw * px * lerp(s.bw, s.tw, t) - s.uc * (1 - t) ** 1.6;
    return [x * side, lerp(s.yb, s.yt, t), s.z];
  };
  const S = (z, hw, yb, yt, e = 2.6, o = {}) => ({ z, cx: 0, hw, yb, yt, e, tw: 1, bw: 1, uc: 0, ...o });

  const CHASSIS = [
    S(2.78, .070, .165, .215, 2.2), S(2.70, .105, .150, .262, 2.3), S(2.45, .130, .165, .335, 2.5), S(2.10, .145, .200, .425, 2.8, { tw: .92 }),
    S(1.75, .165, .225, .505, 3.0, { tw: .9 }), S(1.40, .195, .215, .565, 3.2, { tw: .88 }), S(1.05, .245, .170, .610, 3.2, { tw: .86 }),
    S(.70, .300, .115, .640, 3.2, { tw: .86 }), S(.35, .335, .075, .655, 3.4, { tw: .87 }), S(0, .350, .060, .665, 3.6, { tw: .87 }),
    S(-.40, .340, .060, .700, 3.4, { tw: .80 }), S(-.75, .300, .060, .690, 3.0, { tw: .7 }),
  ];
  const COVER = [
    S(-.36, .105, .660, .925, 2.6, { bw: 1.2 }), S(-.46, .135, .560, .965, 2.5, { bw: 1.5 }), S(-.70, .145, .400, .955, 2.3, { bw: 1.8 }),
    S(-1.00, .140, .280, .880, 2.2, { bw: 1.9 }), S(-1.35, .122, .200, .745, 2.2, { bw: 1.8 }), S(-1.70, .100, .180, .600, 2.3, { bw: 1.5 }),
    S(-2.02, .075, .240, .470, 2.6, { bw: 1.2 }),
  ];
  const POD = [
    S(.46, .165, .375, .605, 4.2, { cx: .475 }), S(.34, .190, .320, .622, 3.8, { cx: .485, uc: .07 }), S(.05, .225, .200, .610, 3.4, { cx: .495, uc: .17 }),
    S(-.35, .235, .120, .565, 3.0, { cx: .485, uc: .16 }), S(-.75, .225, .085, .495, 2.7, { cx: .440, uc: .10 }), S(-1.15, .185, .075, .405, 2.5, { cx: .345, uc: .05 }),
    S(-1.50, .135, .075, .325, 2.4, { cx: .235, uc: .02 }), S(-1.80, .080, .100, .270, 2.4, { cx: .150 }),
  ];

  // Wing: an aerofoil swept along x. st: {x, y, z (leading edge), c (chord), a (angle, rad), t (thickness)}
  const wingPoint = st => (u, v) => {
    const s = sample(st, u), a = v * Math.PI * 2, k = (1 - Math.cos(a)) / 2;
    const th = Math.sin(a) * s.t * (1.1 * Math.sqrt(Math.max(k, 0)) * (1 - k) + .12) - Math.sin(k * Math.PI) * s.c * .05;
    const dz = -k * s.c, c = Math.cos(s.a), n = Math.sin(s.a);
    return [s.x, s.y + th * c - dz * n, s.z + dz * c + th * n];
  };

  // ---------- paint atlas: 1024 x 512, or half that for rivals ----------
  const AW = 1024, AH = 512;
  const SKINS = { chassis: [0, 0, 768, 128], cover: [0, 128, 512, 192], pod1: [0, 320, 512, 160], 'pod-1': [512, 320, 512, 160] };
  ['f0', 'f1l', 'f1r', 'f2l', 'f2r', 'r0', 'r1', 'r2'].forEach((k, i) => { SKINS[k] = [520 + (i >> 2) * 72, 134 + (i % 4) * 28, 64, 20]; });
  const SWATCHES = ['carbon', 'carbon2', 'hole', 'glass', 'visor', 'halo', 'helmet0', 'helmet1', 'suit', 'rim', 'fin', 'fendL', 'fendR', 'rendL', 'rendR', 'lipL', 'lipR', 'mirrorL', 'mirrorR', 'cam'];
  const swatchCell = k => { const i = SWATCHES.indexOf(k); return [680 + (i % 10) * 32, 134 + Math.floor(i / 10) * 32, 28, 28]; };
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const memo = new Map();
  const rgb = h => memo.get(h) || (memo.set(h, hex(h)), memo.get(h));

  // Lettering is drawn flat, then projected onto the flank (from the side) or the nose (from above).
  function decals(team, number) {
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); };
    const PX = 320, out = {};
    for (const side of [1, -1]) {
      const g = mk(3.2 * PX, 1 * PX), X = z => (side > 0 ? 1.0 - z : z + 2.2) * PX, Y = y => (1 - y) * PX;
      const auto = side > 0 ? '#e9eaec' : '#121316';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const text = (str, z, y, size, max, tilt = 0) => {
        g.save(); g.translate(X(z), Y(y)); g.rotate(tilt * side);
        g.font = `italic 900 ${size * PX}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
        g.fillText(str, 0, 0, max * PX); g.restore();
      };
      g.fillStyle = team.ink === 'auto' ? auto : team.ink;
      text(team.word, -.28, .445, .165, .95, .07);
      g.fillStyle = team.numberInk === 'auto' ? auto : team.numberInk;
      text(String(number), -.88, .70, .24, .5, .1);
      out[side] = { d: g.getImageData(0, 0, g.canvas.width, g.canvas.height), at: (z, y) => [X(z), Y(y)] };
    }
    const g = mk(160, 320);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = team.noseInk || team.numberInk;
    g.font = '900 150px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    g.save(); g.translate(80, 160); g.scale(1, 1.5); g.fillText(String(number), 0, 0, 130); g.restore();
    out.nose = { d: g.getImageData(0, 0, 160, 320), at: (x, z) => [80 + x / .20 * 160, 160 + (z - 2.06) / .50 * 320] };
    return out;
  }
  function stamp(layer, a, b, base) {
    const [fx, fy] = layer.at(a, b), x = Math.round(fx), y = Math.round(fy), d = layer.d;
    if (x < 0 || y < 0 || x >= d.width || y >= d.height) return base;
    const k = (y * d.width + x) * 4, al = d.data[k + 3] / 255;
    return al < .5 ? base : [d.data[k], d.data[k + 1], d.data[k + 2]];
  }

  // Paint one team's car. `scale` 1 for the player, .5 for rivals.
  function atlas(team, driver, scale = 1) {
    const w = AW * scale, h = AH * scale, data = new Uint8Array(w * h * 4), dec = decals(team, team.drivers[driver][1]), p = { part: '', x: 0, y: 0, z: 0, s: 0, i: 0 };
    const set = (x, y, c) => { const k = (y * w + x) * 4; data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 255; };
    const skin = (key, part, row, i = 0) => {
      const [x0, y0, sw, sh] = SKINS[key].map(v => Math.round(v * scale)); p.part = part; p.i = i;
      for (let a = 0; a < sw; a++) {
        const at = row((a + .5) / sw);
        for (let b = 0; b < sh; b++) {
          const v = (b + .5) / sh, q = at(v); p.x = q[0]; p.y = q[1]; p.z = q[2]; p.s = Math.abs(q[0]);
          let c = rgb(team.paint(p));
          if (part === 'pod' || part === 'cover') c = stamp(dec[p.x > 0 ? 1 : -1], p.z, p.y, c);
          else if (part === 'chassis' && Math.sin(v * Math.PI * 2) > .35) c = stamp(dec.nose, p.x, p.z, c);
          set(x0 + a, y0 + b, c);
        }
      }
    };
    skin('chassis', 'chassis', bodyRow(CHASSIS, 1)); skin('cover', 'cover', bodyRow(COVER, 1)); skin('pod1', 'pod', bodyRow(POD, 1)); skin('pod-1', 'pod', bodyRow(POD, -1));
    const flatRow = (st, side = 1) => u => { const s = sample(st, u); return () => [s.x * side, s.y, s.z]; };
    skin('f0', 'fwing', flatRow(FW[0]), 0); for (const i of [1, 2]) { skin(`f${i}l`, 'fwing', flatRow(FW[i]), i); skin(`f${i}r`, 'fwing', flatRow(FW[i], -1), i); }
    RW.forEach((st, i) => skin(`r${i}`, 'rwing', flatRow(st), i));
    const at = (part, x, y, z, i = 0) => team.paint({ part, x, y, z, s: Math.abs(x), i });
    const flat = {
      carbon: '#17181b', carbon2: '#222328', hole: '#050506', glass: '#9fb4c4', visor: '#0b0d12', halo: at('halo', .1, .9, .1), helmet0: team.helmet[0], helmet1: team.helmet[1],
      suit: team.swatch[0] === '#f2f3f6' ? '#2036c9' : team.swatch[0], rim: at('chassis', .2, .66, .1), fin: at('fin', .01, .8, -1.5),
      fendL: at('fend', .9, .15, 2.5, 1), fendR: at('fend', -.9, .15, 2.5, 1), rendL: at('rend', .53, .7, -2.1, 1), rendR: at('rend', -.53, .7, -2.1, 1),
      lipL: at('pod', .5, .6, .4), lipR: at('pod', -.5, .6, .4), mirrorL: at('mirror', .5, .7, .5), mirrorR: at('mirror', -.5, .7, .5), cam: driver ? '#e6f01e' : '#121316',
    };
    for (const k of SWATCHES) { const [x, y, sw, sh] = swatchCell(k).map(v => Math.round(v * scale)), c = rgb(flat[k]); for (let a = 0; a < sw; a++) for (let b = 0; b < sh; b++) set(x + a, y + b, c); }
    const t = new THREE.DataTexture(data, w, h);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }
  const bodyRow = (st, side) => u => {
    const s = sample(st, u), p = 2 / s.e;
    return v => { const a = v * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), t = (Math.sign(n) * Math.abs(n) ** p + 1) / 2; return [(s.cx + s.hw * Math.sign(c) * Math.abs(c) ** p * lerp(s.bw, s.tw, t) - s.uc * (1 - t) ** 1.6) * side, lerp(s.yb, s.yt, t), s.z]; };
  };

  const mir = half => [...half.slice().reverse().map(s => ({ ...s, x: -s.x })), ...half.slice(1)];
  const FW = [
    mir([{ x: 0, y: .118, z: 2.90, c: .25, a: .03, t: .05 }, { x: .28, y: .106, z: 2.89, c: .26, a: .05, t: .05 }, { x: .60, y: .090, z: 2.83, c: .25, a: .08, t: .045 }, { x: .885, y: .085, z: 2.74, c: .24, a: .08, t: .04 }]),
    [{ x: .10, y: .165, z: 2.71, c: .17, a: .28, t: .035 }, { x: .38, y: .150, z: 2.69, c: .18, a: .36, t: .035 }, { x: .66, y: .135, z: 2.63, c: .175, a: .36, t: .033 }, { x: .875, y: .125, z: 2.55, c: .16, a: .30, t: .03 }],
    [{ x: .12, y: .228, z: 2.585, c: .13, a: .42, t: .03 }, { x: .38, y: .225, z: 2.565, c: .16, a: .56, t: .03 }, { x: .66, y: .205, z: 2.505, c: .155, a: .55, t: .028 }, { x: .875, y: .178, z: 2.43, c: .13, a: .44, t: .025 }],
  ];
  const straight = (y, z, c, a, t) => [-.525, -.2, .2, .525].map(x => ({ x, y: y - Math.abs(x) * .02, z, c, a, t }));
  const RW = [straight(.735, -1.965, .22, .10, .05), straight(.800, -2.135, .17, .52, .035), straight(.885, -2.255, .13, .80, .03)];

  // ---------- shape ----------
  // look: where the paint comes from (a skin or a swatch), roughness, metalness, outline id
  function shape(detail) {
    const D = n => Math.max(5, Math.round(n * detail)), fine = detail > .7, mid = detail > .4, bins = { body: [], front: [], rear: [], lamp: [] };
    let id = 1;
    const put = (geo, look, { pos, rot, scale, bin = 'body', matrix } = {}) => {
      const m = matrix || new THREE.Matrix4().compose(new THREE.Vector3(...(pos || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0, 0, 0]))), new THREE.Vector3(...(scale || [1, 1, 1])));
      geo.applyMatrix4(m); bins[bin].push([geo, look]);
    };
    const L = (tex, rough, metal, fixed) => ({ tex, rough, metal, id: fixed || id++ });
    const paint = tex => L(tex, .24, .12), flat = (tex, r = .3, m = .1) => L(tex, r, m), carbon = L('carbon', .58, .1, 40), carbon2 = L('carbon2', .5, .15, 41), hole = L('hole', 1, 0, 42);
    const rod = (look, a, b, r, wide = 1) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), up = d.clone().normalize(), f = new THREE.Vector3(0, 0, 1).addScaledVector(up, -up.z).normalize(), s = new THREE.Vector3().crossVectors(up, f);
      const m = new THREE.Matrix4().makeBasis(s, up, f.multiplyScalar(wide)); m.setPosition(A.add(B).multiplyScalar(.5)); put(new THREE.CylinderGeometry(r, r, d.length(), fine ? 8 : 5), look, { matrix: m });
    };
    const box = (x, y, z) => new THREE.BoxGeometry(x, y, z), ball = (r, a, b, ...o) => new THREE.SphereGeometry(r, D(a), D(b), ...o);

    // body
    put(surface(bodyPoint(CHASSIS), D(90), D(40), true), paint('chassis')); put(surface(bodyPoint(COVER), D(60), D(36), true), paint('cover'));
    for (const side of [1, -1]) {
      const l = side > 0 ? 'L' : 'R';
      put(surface(bodyPoint(POD, side), D(60), D(36), true), paint('pod' + side));
      put(roundedPlate(.285, .165, .05), hole, { pos: [side * .475, .492, .464] });
      if (mid) put(roundedPlate(.305, .030, .012), flat('lip' + l), { pos: [side * .475, .597, .475] });
    }
    put(new THREE.CircleGeometry(1, D(24)), hole, { scale: [.085, .105, 1], pos: [0, .815, -.352] });
    if (fine) put(box(.012, .2, .01), carbon2, { pos: [0, .815, -.350] });
    const plate = (pts, depth, x) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(x + depth / 2, 0, 0); return g; };
    put(plate([[-.62, .945], [-.95, .955], [-1.78, .84], [-1.90, .50], [-1.6, .60], [-1.2, .78]], .012, 0), flat('fin'));

    // cockpit
    put(new THREE.CircleGeometry(1, D(32)), hole, { rot: [-Math.PI / 2, 0, 0], scale: [.205, .40, 1], pos: [0, .678, .06] });
    const V = a => a.map(p => new THREE.Vector3(...p));
    if (mid) put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(V([[0, .672, .50], [.17, .682, .36], [.225, .70, .02], [.215, .74, -.26], [.12, .77, -.37], [-.12, .77, -.37], [-.215, .74, -.26], [-.225, .70, .02], [-.17, .682, .36]]), true), D(60), .030, D(8), true), flat('rim'));
    if (fine) { put(box(.25, .10, .03), carbon2, { pos: [0, .655, .335], rot: [-.55, 0, 0] }); put(box(.09, .045, .006), flat('glass', .2, .2), { pos: [0, .668, .322], rot: [-.55, 0, 0] }); for (const x of [-.115, .115]) put(box(.035, .12, .04), carbon, { pos: [x, .655, .33], rot: [-.55, 0, 0] }); }
    const head = [0, .745, -.08];
    put(ball(.128, 28, 20), flat('helmet0', .16), { pos: head, scale: [.93, 1, 1.1] }); put(ball(.131, 24, 10, 0, 7, 0, .62), flat('helmet1', .16), { pos: head, scale: [.93, 1, 1.1] });
    put(ball(.132, 24, 8, Math.PI * .08, Math.PI * .84, 1.28, .50), flat('visor', .05, .6), { pos: head, scale: [.95, 1, 1.1] }); if (mid) put(ball(.17, 16, 10), flat('suit', .9, 0), { scale: [1.05, .5, .7], pos: [0, .60, -.04] });
    const halo = flat('halo', .3, .3);
    put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(V([[.265, .72, -.44], [.285, .83, -.26], [.275, .875, 0], [.20, .888, .24], [.085, .885, .38], [0, .882, .405], [-.085, .885, .38], [-.20, .888, .24], [-.275, .875, 0], [-.285, .83, -.26], [-.265, .72, -.44]])), D(56), .030, D(10)), halo);
    rod(halo, [0, .880, .40], [0, .655, .72], .024, 1.5);
    for (const side of [1, -1]) {
      const l = side > 0 ? 'L' : 'R';
      put(ball(1, 16, 10), flat('mirror' + l), { scale: [.095, .038, .055], pos: [side * .50, .725, .44] });
      if (fine) { put(box(.15, .045, .006), flat('glass', .1, .8), { pos: [side * .50, .725, .398] }); rod(carbon, [side * .30, .63, .46], [side * .46, .71, .45], .010); }
    }
    put(roundedPlate(.20, .040, .09), flat('cam', .5), { pos: [0, .992, -.55] }); if (fine) rod(carbon, [0, .64, .92], [0, .74, .90], .006);

    // floor
    const F = [[1.02, .20], [.92, .42], [.74, .62], [.55, .735], [.2, .745], [-1.02, .745], [-1.20, .70], [-1.33, .54], [-1.72, .50]];
    const floor = new THREE.ExtrudeGeometry(new THREE.Shape([...F.map(([z, x]) => new THREE.Vector2(x, z)), ...F.slice().reverse().map(([z, x]) => new THREE.Vector2(-x, z))]), { depth: .022, bevelEnabled: false }); floor.rotateX(Math.PI / 2); floor.translate(0, .062, 0); put(floor, carbon);
    for (const side of [1, -1]) {
      if (mid) { put(box(.012, .055, 1.35), carbon2, { pos: [side * .742, .095, -.35] }); [[.60, .60, .17], [.69, .50, .20], [.72, .38, .15]].forEach(([x, z, h]) => put(box(.010, h, .17), carbon2, { pos: [side * x, .07 + h / 2, z], rot: [0, side * .16, 0] })); }
      put(box(.012, .19, .50), carbon2, { pos: [side * .47, .175, -1.93], rot: [.2, 0, 0] });
      if (fine) for (const x of [.16, .31]) put(box(.010, .15, .42), carbon2, { pos: [side * x, .15, -1.93], rot: [.36, 0, 0] });
    }
    put(box(.95, .016, .62), carbon, { pos: [0, .165, -1.94], rot: [.40, 0, 0] }); put(box(.11, .10, .55), carbon2, { pos: [0, .335, -2.1] });
    put(box(.085, .075, .02), flat('hole'), { pos: [0, .335, -2.385], bin: 'lamp' });

    // wings: flaps go in their own bins so they can move
    FW.forEach((st, i) => (i ? [1, -1] : [1]).forEach(side => { const pt = wingPoint(st); put(surface((u, v) => { const [x, y, z] = pt(u, v); return [x * side, y, z]; }, D(i ? 20 : 34), D(18), true), paint(i ? `f${i}${side > 0 ? 'l' : 'r'}` : 'f0'), { bin: i && fine ? 'front' : 'body' }); }));
    RW.forEach((st, i) => put(surface(wingPoint(st), D(8), D(18), true), paint('r' + i), { bin: i && fine ? 'rear' : 'body' }));
    for (const side of [1, -1]) {
      const l = side > 0 ? 'L' : 'R';
      put(plate([[2.79, .055], [2.75, .155], [2.60, .235], [2.33, .265], [2.29, .055]], .014, side * .895), flat('fend' + l));
      put(plate([[-1.93, .56], [-1.90, .90], [-1.98, .975], [-2.40, .985], [-2.42, .62], [-2.30, .47], [-2.02, .46]], .014, side * .532), flat('rend' + l));
      if (mid) { put(box(.07, .012, .46), carbon2, { pos: [side * .915, .052, 2.52] }); put(box(.016, .07, .2), carbon2, { pos: [side * .075, .15, 2.70] }); }
      put(box(.016, .17, .012), flat('hole'), { pos: [side * .532, .80, -2.42], bin: 'lamp' }); rod(carbon2, [side * .085, .36, -1.98], [side * .085, .735, -2.06], .013, 3.4);
    }

    // suspension
    for (const [rs, z, width] of WHEELS) {
      const f = z > 0, inX = f ? .17 : .12, w = width / 2, outX = .95 - width - .02;
      if (mid) put(box(.05, .30, .22), carbon, { pos: [rs * (.95 - width - .02), .35, z] });
      const arms = f
        ? [[inX, .47, z + .20, outX, .47, z + .02], [inX, .45, z - .26, outX, .47, z - .02], [inX - .01, .26, z + .22, outX, .20, z + .02], [inX, .25, z - .28, outX, .20, z - .02], [inX, .49, z - .08, outX, .24, z], [inX, .30, z + .30, outX, .33, z + .10]]
        : [[inX, .46, z + .34, outX, .49, z + .02], [inX, .44, z - .16, outX, .49, z - .02], [inX, .22, z + .38, outX, .21, z + .02], [inX, .22, z - .16, outX, .21, z - .02], [inX, .25, z + .16, outX, .46, z + .02], [inX, .33, z, outX, .34, z]];
      arms.forEach((a, i) => { if (!mid && i > 3) return; const thick = i === 5 && !f; rod(thick ? carbon2 : carbon, [a[0] * rs, a[1], a[2]], [a[3] * rs, a[4], a[5]], thick ? .030 : .013, i === 5 ? 1 : 2.2); });
    }
    return Object.fromEntries(Object.entries(bins).map(([k, l]) => [k, l.length ? merge(l) : null]));
  }

  // Many small parts → one buffer. Each vertex carries its paint position and its surface (roughness, metalness, outline id).
  function merge(list) {
    let n = 0, m = 0; for (const [g] of list) { n += g.attributes.position.count; m += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), S = new Float32Array(n * 3), I = new Uint32Array(m); let v = 0, k = 0;
    for (const [g, look] of list) {
      const c = g.attributes.position.count, uv = g.attributes.uv, cell = SKINS[look.tex] || swatchCell(look.tex), whole = !!SKINS[look.tex];
      P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3);
      for (let i = 0; i < c; i++) {
        const a = whole ? .5 + uv.getX(i) * (cell[2] - 1) : cell[2] / 2, b = whole ? .5 + uv.getY(i) * (cell[3] - 1) : cell[3] / 2;
        U[(v + i) * 2] = (cell[0] + a) / AW; U[(v + i) * 2 + 1] = (cell[1] + b) / AH; S[(v + i) * 3] = look.rough; S[(v + i) * 3 + 1] = look.metal; S[(v + i) * 3 + 2] = look.id / 64;
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) I[k++] = g.index.getX(i) + v; else for (let i = 0; i < c; i++) I[k++] = v + i;
      v += c; g.dispose();
    }
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.BufferAttribute(U, 2)); o.setAttribute('surf', new THREE.BufferAttribute(S, 3)); o.setIndex(new THREE.BufferAttribute(I, 1));
    o.computeBoundingSphere(); return o;
  }

  function roundedPlate(w, h, d) {
    const r = Math.min(w, h) * .32, s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 3 }); g.translate(0, 0, -d / 2); return g;
  }
  function flip(g) {
    const i = g.index.array; for (let k = 0; k < i.length; k += 3) { const t = i[k]; i[k] = i[k + 1]; i[k + 1] = t; }
    const n = g.attributes.normal.array; for (let k = 0; k < n.length; k++) n[k] = -n[k];
  }

  // ---------- wheels ----------
  const COMPOUND = { soft: '#e5202b', medium: '#f7d120', hard: '#f2f2f2' };
  function wheelTexture(color, blurred) {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), R = 128;
    g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, 256, 256); g.translate(R, R);
    const disc = (r, f) => { g.fillStyle = f; g.beginPath(); g.arc(0, 0, r * R, 0, 7); g.fill(); };
    disc(.985, '#1d1d20'); disc(.92, '#232327'); g.strokeStyle = color; g.lineWidth = .06 * R;
    if (blurred) { g.globalAlpha = .82; g.beginPath(); g.arc(0, 0, .81 * R, 0, 7); g.stroke(); g.globalAlpha = 1; }
    else for (const a of [0, Math.PI]) { g.beginPath(); g.arc(0, 0, .81 * R, a + .32, a + Math.PI - .32); g.stroke(); }
    disc(.65, '#0c0c0e'); disc(.635, '#6d7178'); disc(.59, blurred ? '#33363b' : '#131417');
    if (blurred) { disc(.45, '#3b3e44'); disc(.3, '#44474e'); }
    else for (let i = 0; i < 10; i++) { g.save(); g.rotate(i * Math.PI / 5); g.fillStyle = '#5b5f67'; g.beginPath(); g.moveTo(-.05 * R, -.12 * R); g.lineTo(-.085 * R, -.6 * R); g.lineTo(.03 * R, -.6 * R); g.lineTo(.05 * R, -.12 * R); g.fill(); g.fillStyle = '#8b9099'; g.fillRect(-.055 * R, -.59 * R, .022 * R, .45 * R); g.restore(); }
    disc(.17, '#3a3d43'); disc(.12, '#b9bdc4'); disc(.06, '#c4252b');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function wheelShape(side, width, R, seg) {
    const w = width / 2, prof = [[.20, -w + .02], [.235, -w + .005], [.29, -w], [R - .03, -w + .008], [R - .008, -w + .028], [R, -w + .07], [R, w - .07], [R - .008, w - .028], [R - .03, w - .008], [.29, w], [.235, w - .005], [.20, w - .02]];
    const parts = [], tyre = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(...p)), seg); tyre.rotateZ(-Math.PI / 2);
    const disc = new THREE.CircleGeometry(R - .012, seg); disc.rotateY(side * Math.PI / 2); disc.translate(side * (w + .002), 0, 0);
    const back = new THREE.CylinderGeometry(.225, .225, .05, Math.round(seg * .6)); back.rotateZ(Math.PI / 2); back.translate(-side * (w - .02), 0, 0);
    parts.push([tyre, .82, 0, 50, false], [disc, .6, .15, 51, true], [back, .6, .1, 40, false]);
    const g = merge(parts.map(([geo, rough, metal, id]) => [geo, { tex: 'carbon', rough, metal, id }])), uv = g.attributes.uv; let v = 0;
    for (const [geo, , , , face] of parts) { const src = geo.attributes.uv; for (let i = 0; i < src.count; i++, v++) face ? uv.setXY(v, src.getX(i) * .985 + .0075, src.getY(i) * .985 + .0075) : uv.setXY(v, .01, .01); }
    return g;
  }

  // One material recipe for everything on a car: roughness, metalness and outline id come from the vertices.
  function material(map, { ghost = false } = {}) {
    const m = new THREE.MeshStandardMaterial({ map });
    m.onBeforeCompile = s => {
      s.vertexShader = 'attribute vec3 surf; varying vec3 vSurf;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = surf;');
      s.fragmentShader = 'varying vec3 vSurf;\n' + s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
        .replace('#include <dithering_fragment>', `gl_FragColor.a = vSurf.z;${ghost ? ' vec2 gp = floor(gl_FragCoord.xy / 3.); if (mod(gp.x + gp.y, 2.) < 1.) discard; gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.55, .8, 1.), .55);' : ''}`);
    };
    m.customProgramCacheKey = () => 'car' + ghost; return m;
  }

  let kit;
  function init() {
    if (kit) return kit;
    kit = { bodies: [shape(1), shape(.5), shape(.28)], wheels: [48, 20, 10].map(seg => WHEELS.map(([side, , w, R]) => wheelShape(side, w, R, seg))), faces: {}, lampMat: new THREE.MeshBasicMaterial({ color: '#ff2020' }) };
    for (const k in COMPOUND) kit.faces[k] = [material(wheelTexture(COMPOUND[k], false)), material(wheelTexture(COMPOUND[k], true))];
    kit.lampOff = new THREE.MeshBasicMaterial({ color: '#3a0808' });
    for (const m of [kit.lampMat, kit.lampOff]) { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 45. / 64.;'); }; m.customProgramCacheKey = () => 'lamp'; }
    const sc = document.createElement('canvas'); sc.width = 32; sc.height = 64; const g = sc.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 32, 64); g.filter = 'blur(3px)'; g.fillStyle = '#fff'; g.fillRect(7, 7, 18, 50);
    kit.blob = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: new THREE.CanvasTexture(sc), transparent: true, opacity: .55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    kit.blob.blending = THREE.CustomBlending; kit.blob.blendSrc = THREE.SrcAlphaFactor; kit.blob.blendDst = THREE.OneMinusSrcAlphaFactor; kit.blob.blendSrcAlpha = THREE.ZeroFactor; kit.blob.blendDstAlpha = THREE.OneFactor;
    kit.blobGeo = new THREE.PlaneGeometry(2.6, 6.2); kit.blobGeo.rotateX(-Math.PI / 2);
    return kit;
  }

  /** One car on screen. */
  class CarView {
    constructor(team, driver, { player = false, ghost = false } = {}) {
      init(); this.root = new THREE.Group(); this.player = player; this.level = -1; this.tyre = 'soft'; this.fast = false; this.angle = 0;
      this.map = atlas(team, driver, player ? 1 : .5); this.mat = material(this.map, { ghost }); this.ghost = ghost;
      const mesh = (g, m, parent = this.root) => { const o = new THREE.Mesh(g, m); o.castShadow = !ghost; o.receiveShadow = !ghost; parent.add(o); return o; };
      this.tilt = new THREE.Group(); this.root.add(this.tilt);
      this.body = mesh(kit.bodies[2].body, this.mat, this.tilt); this.lamp = mesh(kit.bodies[2].lamp, kit.lampOff, this.tilt); this.lamp.castShadow = false;
      if (player) { this.flaps = [['front', .215, 2.66], ['rear', .80, -2.135]].map(([k, y, z]) => { const h = new THREE.Group(); h.position.set(0, y, z); const m = mesh(kit.bodies[0][k], this.mat, h); m.position.set(0, -y, -z); this.tilt.add(h); return h; }); }
      this.hubs = WHEELS.map(([side, z, w, R], i) => { const h = new THREE.Group(); h.position.set(side * (.95 - w / 2), R, z); this.root.add(h); const m = mesh(kit.wheels[2][i], this.face(), h); return { h, m }; });
      if (ghost) for (const { m } of this.hubs) m.material = this.ghostWheel ||= material(wheelTexture('#bfe3ff', true), { ghost: true });
      else { this.blob = new THREE.Mesh(kit.blobGeo, kit.blob); this.blob.position.set(0, .03, .25); this.blob.renderOrder = 1; this.root.add(this.blob); }
      this.setLevel(player ? 0 : 1);
    }
    face() { return kit.faces[this.tyre][this.fast ? 1 : 0]; }
    setLevel(l) {
      if (l === this.level) return; this.level = l;
      this.body.geometry = kit.bodies[l].body; this.lamp.geometry = kit.bodies[l].lamp; this.hubs.forEach(({ m }, i) => { m.geometry = kit.wheels[l][i]; });
      // the flaps of the detailed shape live in separate meshes; rivals up close use the mid shape, which has them built in
      if (!this.player && l === 0) this.setLevel(1);
    }
    setTyre(t) { if (this.tyre === t || this.ghost) return; this.tyre = t; for (const { m } of this.hubs) m.material = this.face(); }
    /** pose: { x, y, z, h (yaw), slope, bank, steer, spin (rad/s), pitch, roll, heave, wing, brake } */
    update(p, dt) {
      const r = this.root; r.position.set(p.x, p.y, p.z); r.rotation.order = 'YXZ'; r.rotation.set(-Math.atan(p.slope || 0), p.h, p.bank || 0);
      this.tilt.rotation.set(p.pitch || 0, 0, p.roll || 0); this.tilt.position.y = p.heave || 0;
      this.angle = (this.angle + (p.spin || 0) * dt) % (Math.PI * 2);
      const fast = Math.abs(p.spin || 0) > 70; if (fast !== this.fast) { this.fast = fast; if (!this.ghost) for (const { m } of this.hubs) m.material = this.face(); }
      this.hubs.forEach(({ h, m }, i) => { if (i < 2) h.rotation.y = p.steer || 0; m.rotation.x = p.locked && p.locked[i] ? m.rotation.x : this.angle; });
      if (this.flaps) { this.flaps[0].rotation.x = -.34 * (p.wing || 0); this.flaps[1].rotation.x = -.62 * (p.wing || 0); }
      const on = p.brake > .1 || p.rain; this.lamp.material = on ? kit.lampMat : kit.lampOff;
    }
    dispose() { this.root.parent && this.root.parent.remove(this.root); this.map.dispose(); this.mat.dispose(); }
  }
  return { CarView, init, WHEELS };
})();
