// Builds a 2026-regulation F1 car in metres: 3.4 m wheelbase, 1.9 m wide, 18-inch wheels,
// three-element front and rear wings with moving flaps, twin rear pylons, no beam wing.
// Axes: +z forward, +y up, +x to the car's left. Origin on the ground, midway between the axles.
const Car = (() => {
  const AXLE = 1.7;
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

  // ---------- paint ----------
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

  function skin(team, dec, part, point, w, h, extra = {}) {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) {
        const v = (j + .5) / h, [x, y, z] = point((i + .5) / w, v);
        let c = rgb(team.paint({ part, x, y, z, s: Math.abs(x), ...extra }));
        if (dec && (part === 'pod' || part === 'cover')) c = stamp(dec[x > 0 ? 1 : -1], z, y, c);
        if (dec && part === 'chassis' && Math.sin(v * Math.PI * 2) > .35) c = stamp(dec.nose, x, z, c);
        const k = (j * w + i) * 4;
        data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 255;
      }
    }
    const t = new THREE.DataTexture(data, w, h);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }

  // ---------- wheel art ----------
  function wheelTexture(compound) {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d'), R = 256;
    g.translate(R, R);
    const disc = (r, f) => { g.fillStyle = f; g.beginPath(); g.arc(0, 0, r * R, 0, 7); g.fill(); };
    disc(1, '#1d1d20'); disc(.93, '#232327');
    // the compound band, broken twice like the real sidewall marking
    g.strokeStyle = compound; g.lineWidth = .055 * R;
    for (const a of [0, Math.PI]) { g.beginPath(); g.arc(0, 0, .825 * R, a + .32, a + Math.PI - .32); g.stroke(); }
    g.fillStyle = '#e9e9e9'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${.1 * R}px "Barlow Condensed", Arial`;
    disc(.66, '#0c0c0e'); disc(.645, '#6d7178'); disc(.60, '#131417');
    for (let i = 0; i < 10; i++) {
      g.save(); g.rotate(i * Math.PI / 5);
      g.fillStyle = '#5b5f67'; g.beginPath(); g.moveTo(-.05 * R, -.12 * R); g.lineTo(-.085 * R, -.61 * R); g.lineTo(.03 * R, -.61 * R); g.lineTo(.05 * R, -.12 * R); g.fill();
      g.fillStyle = '#8b9099'; g.fillRect(-.055 * R, -.6 * R, .022 * R, .46 * R);
      g.restore();
    }
    disc(.17, '#3a3d43'); disc(.12, '#b9bdc4'); disc(.06, '#c4252b');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  const COMPOUND = { soft: '#e5202b', medium: '#f7d120', hard: '#f2f2f2' };

  // Every material carries an id. The pixel pass draws a dark line wherever the id changes.
  let nextId = 1;
  function mat(opts, id) {
    const m = new THREE.MeshStandardMaterial(opts);
    const value = (id || nextId++) / 64;
    m.onBeforeCompile = s => {
      s.uniforms.uId = { value };
      s.fragmentShader = 'uniform float uId;\n' + s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = uId;');
    };
    m.customProgramCacheKey = () => 'id';
    return m;
  }

  function build(team, { driver = 0, compound = 'soft' } = {}) {
    nextId = 1;
    const car = new THREE.Group(), number = team.drivers[driver][1], dec = decals(team, number);
    const own = []; // things to dispose
    const add = (geo, material, parent = car) => {
      const m = new THREE.Mesh(geo, material); m.castShadow = m.receiveShadow = true; parent.add(m); own.push(geo, material); if (material.map) own.push(material.map);
      return m;
    };
    const gloss = map => mat({ map, roughness: .24, metalness: .12 });
    const flat = (color, roughness = .3, metalness = .1) => mat({ color, roughness, metalness });
    const carbon = mat({ color: '#17181b', roughness: .58, metalness: .1 }, 40);
    const carbon2 = mat({ color: '#222328', roughness: .5, metalness: .15 }, 41);
    const hole = mat({ color: '#050506', roughness: 1, metalness: 0 }, 42);
    const colorAt = (part, x, y, z, i = 0) => team.paint({ part, x, y, z, s: Math.abs(x), i });

    // --- body ---
    const chassis = bodyPoint(CHASSIS);
    add(surface(chassis, 90, 40, true), gloss(skin(team, dec, 'chassis', chassis, 768, 160)));
    const cover = bodyPoint(COVER);
    add(surface(cover, 60, 36, true), gloss(skin(team, dec, 'cover', cover, 512, 256)));
    for (const side of [1, -1]) {
      const pod = bodyPoint(POD, side), g = surface(pod, 60, 36, true);
      add(g, gloss(skin(team, dec, 'pod', pod, 640, 256)));
      // radiator inlet
      const inlet = add(roundedPlate(.285, .165, .05), hole); inlet.position.set(side * .475, .492, .464);
      const lip = add(roundedPlate(.305, .030, .012), flat(colorAt('pod', side * .5, .6, .4))); lip.position.set(side * .475, .597, .475);
    }
    // engine air intake above the driver's head
    const intake = add(new THREE.CircleGeometry(1, 24), hole); intake.scale.set(.085, .105, 1); intake.position.set(0, .815, -.352);
    const split = add(new THREE.BoxGeometry(.012, .2, .01), carbon2); split.position.set(0, .815, -.350);

    // fin along the spine
    const fin = new THREE.Shape([[-.62, .945], [-.95, .955], [-1.78, .84], [-1.90, .50], [-1.6, .60], [-1.2, .78]].map(p => new THREE.Vector2(...p)));
    const fg = new THREE.ExtrudeGeometry(fin, { depth: .012, bevelEnabled: false }); fg.rotateY(-Math.PI / 2); fg.translate(.006, 0, 0);
    add(fg, flat(colorAt('fin', .01, .8, -1.5)));

    // --- cockpit ---
    const well = add(new THREE.CircleGeometry(1, 32), hole); well.rotation.x = -Math.PI / 2; well.scale.set(.205, .40, 1); well.position.set(0, .678, .06);
    const rim = new THREE.CatmullRomCurve3([[0, .672, .50], [.17, .682, .36], [.225, .70, .02], [.215, .74, -.26], [.12, .77, -.37], [-.12, .77, -.37], [-.215, .74, -.26], [-.225, .70, .02], [-.17, .682, .36]].map(p => new THREE.Vector3(...p)), true);
    add(new THREE.TubeGeometry(rim, 60, .030, 8, true), flat(colorAt('chassis', .2, .66, .1)));
    const wheelS = add(new THREE.BoxGeometry(.24, .11, .03), carbon2); wheelS.position.set(0, .675, .31); wheelS.rotation.x = -.5;

    const head = new THREE.Group(); head.position.set(0, .745, -.08); car.add(head);
    const helmet = add(new THREE.SphereGeometry(.128, 28, 20), flat(team.helmet[0], .16), head); helmet.scale.set(.93, 1, 1.1);
    const crown = add(new THREE.SphereGeometry(.131, 24, 10, 0, 7, 0, .62), flat(team.helmet[1], .16), head); crown.scale.set(.93, 1, 1.1);
    const visor = add(new THREE.SphereGeometry(.132, 24, 8, Math.PI * .08, Math.PI * .84, 1.28, .50), flat('#0b0d12', .05, .6), head); visor.scale.set(.95, 1, 1.1);
    const sh = add(new THREE.SphereGeometry(.17, 16, 10), flat(team.swatch[0] === '#f2f3f6' ? '#2036c9' : team.swatch[0], .9, 0)); sh.scale.set(1.05, .5, .7); sh.position.set(0, .60, -.04);

    // halo
    const haloMat = flat(colorAt('halo', .1, .9, .1), .3, .3);
    const hoop = new THREE.CatmullRomCurve3([[.265, .72, -.44], [.285, .83, -.26], [.275, .875, 0], [.20, .888, .24], [.085, .885, .38], [0, .882, .405], [-.085, .885, .38], [-.20, .888, .24], [-.275, .875, 0], [-.285, .83, -.26], [-.265, .72, -.44]].map(p => new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(hoop, 56, .030, 10), haloMat);
    rod(car, add, haloMat, [0, .880, .40], [0, .655, .72], .024, 1.5);

    // mirrors, camera pod, antenna
    for (const side of [1, -1]) {
      const m = add(new THREE.SphereGeometry(1, 16, 10), flat(colorAt('mirror', side * .5, .7, .5))); m.scale.set(.095, .038, .055); m.position.set(side * .50, .725, .44);
      const glass = add(new THREE.BoxGeometry(.15, .045, .006), flat('#9fb4c4', .1, .8)); glass.position.set(side * .50, .725, .398);
      rod(car, add, carbon, [side * .30, .63, .46], [side * .46, .71, .45], .010);
    }
    const cam = add(roundedPlate(.20, .040, .09), flat(driver ? '#e6f01e' : '#121316', .5)); cam.position.set(0, .992, -.55);
    rod(car, add, carbon, [0, .64, .92], [0, .74, .90], .006);

    // --- floor ---
    const F = [[1.02, .20], [.92, .42], [.74, .62], [.55, .735], [.2, .745], [-1.02, .745], [-1.20, .70], [-1.33, .54], [-1.72, .50]];
    const fs = new THREE.Shape([...F.map(([z, x]) => new THREE.Vector2(x, z)), ...F.slice().reverse().map(([z, x]) => new THREE.Vector2(-x, z))]);
    const floor = new THREE.ExtrudeGeometry(fs, { depth: .022, bevelEnabled: false }); floor.rotateX(Math.PI / 2); floor.translate(0, .062, 0);
    add(floor, carbon);
    for (const side of [1, -1]) {
      // floor edge and the 2026 boards ahead of the sidepods
      const edge = add(new THREE.BoxGeometry(.012, .055, 1.35), carbon2); edge.position.set(side * .742, .095, -.35);
      [[.60, .60, .17], [.69, .50, .20], [.72, .38, .15]].forEach(([x, z, h]) => {
        const b = add(new THREE.BoxGeometry(.010, h, .17), carbon2); b.position.set(side * x, .07 + h / 2, z); b.rotation.y = side * .16;
      });
      const kick = add(new THREE.BoxGeometry(.012, .19, .50), carbon2); kick.position.set(side * .47, .175, -1.93); kick.rotation.x = .2;
      for (const x of [.16, .31]) { const k = add(new THREE.BoxGeometry(.010, .15, .42), carbon2); k.position.set(side * x, .15, -1.93); k.rotation.x = .36; }
    }
    const diff = add(new THREE.BoxGeometry(.95, .016, .62), carbon); diff.position.set(0, .165, -1.94); diff.rotation.x = .40;
    const crash = add(new THREE.BoxGeometry(.11, .10, .55), carbon2); crash.position.set(0, .335, -2.1);
    const lamp = add(new THREE.BoxGeometry(.085, .075, .02), mat({ color: '#300', emissive: '#ff1a1a', emissiveIntensity: 2.4 })); lamp.position.set(0, .335, -2.385);

    // --- front wing ---
    const mir = half => [...half.slice().reverse().map(s => ({ ...s, x: -s.x })), ...half.slice(1)];
    const FW = [
      mir([{ x: 0, y: .118, z: 2.90, c: .25, a: .03, t: .05 }, { x: .28, y: .106, z: 2.89, c: .26, a: .05, t: .05 }, { x: .60, y: .090, z: 2.83, c: .25, a: .08, t: .045 }, { x: .885, y: .085, z: 2.74, c: .24, a: .08, t: .04 }]),
      [{ x: .10, y: .165, z: 2.71, c: .17, a: .28, t: .035 }, { x: .38, y: .150, z: 2.69, c: .18, a: .36, t: .035 }, { x: .66, y: .135, z: 2.63, c: .175, a: .36, t: .033 }, { x: .875, y: .125, z: 2.55, c: .16, a: .30, t: .03 }],
      [{ x: .12, y: .228, z: 2.585, c: .13, a: .42, t: .03 }, { x: .38, y: .225, z: 2.565, c: .16, a: .56, t: .03 }, { x: .66, y: .205, z: 2.505, c: .155, a: .55, t: .028 }, { x: .875, y: .178, z: 2.43, c: .13, a: .44, t: .025 }],
    ];
    const flaps = { front: [], rear: [] };
    FW.forEach((st, i) => (i ? [1, -1] : [1]).forEach(side => {
      const pt = wingPoint(st), P = (u, v) => { const [x, y, z] = pt(u, v); return [x * side, y, z]; };
      const g = surface(P, 34, 18, true);
      const holder = new THREE.Group(); car.add(holder);
      const m = add(g, gloss(skin(team, null, 'fwing', P, 64, 16, { i })), holder);
      if (i) { hinge(holder, m, st[1].y, st[1].z); flaps.front.push(holder); }
    }));
    for (const side of [1, -1]) {
      const e = new THREE.Shape([[2.79, .055], [2.75, .155], [2.60, .235], [2.33, .265], [2.29, .055]].map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(e, { depth: .014, bevelEnabled: false }); g.rotateY(-Math.PI / 2);
      const m = add(g, flat(colorAt('fend', side * .9, .15, 2.5, 1))); m.position.x = side * .895 + .007;
      const foot = add(new THREE.BoxGeometry(.07, .012, .46), carbon2); foot.position.set(side * .915, .052, 2.52);
    }
    for (const side of [1, -1]) { const p = add(new THREE.BoxGeometry(.016, .07, .2), carbon2); p.position.set(side * .075, .15, 2.70); }

    // --- rear wing ---
    const straight = (y, z, c, a, t) => [-.525, -.2, .2, .525].map(x => ({ x, y: y - Math.abs(x) * .02, z, c, a, t }));
    [straight(.735, -1.965, .22, .10, .05), straight(.800, -2.135, .17, .52, .035), straight(.885, -2.255, .13, .80, .03)].forEach((st, i) => {
      const P = wingPoint(st), g = surface(P, 12, 18, true);
      const holder = new THREE.Group(); car.add(holder);
      const m = add(g, gloss(skin(team, null, 'rwing', P, 32, 16, { i })), holder);
      if (i) { hinge(holder, m, st[0].y, st[0].z); flaps.rear.push(holder); }
    });
    for (const side of [1, -1]) {
      const e = new THREE.Shape([[-1.93, .56], [-1.90, .90], [-1.98, .975], [-2.40, .985], [-2.42, .62], [-2.30, .47], [-2.02, .46]].map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(e, { depth: .014, bevelEnabled: false }); g.rotateY(-Math.PI / 2);
      const m = add(g, flat(colorAt('rend', side * .53, .7, -2.1, 1))); m.position.x = side * .532 + .007;
      const led = add(new THREE.BoxGeometry(.016, .17, .012), mat({ color: '#300', emissive: '#ff1a1a', emissiveIntensity: 2 })); led.position.set(side * .532, .80, -2.42);
      rod(car, add, carbon2, [side * .085, .36, -1.98], [side * .085, .735, -2.06], .013, 3.4);
    }

    // --- wheels and suspension ---
    const face = wheelTexture(COMPOUND[compound]);
    own.push(face);
    const rubber = mat({ color: '#1b1b1d', roughness: .82, metalness: 0 }, 50);
    const wall = mat({ map: face, roughness: .6, metalness: .15 }, 51);
    const steer = [], spin = [];
    for (const [z, width, R] of [[AXLE, .28, .3525], [-AXLE, .375, .355]]) for (const side of [1, -1]) {
      const x = side * (.95 - width / 2), hub = new THREE.Group(), wheel = new THREE.Group();
      hub.position.set(x, R, z); hub.add(wheel); car.add(hub); spin.push(wheel); if (z > 0) steer.push(hub);
      const w = width / 2, prof = [[.20, -w + .02], [.235, -w + .005], [.29, -w], [R - .03, -w + .008], [R - .008, -w + .028], [R, -w + .07], [R, w - .07], [R - .008, w - .028], [R - .03, w - .008], [.29, w], [.235, w - .005], [.20, w - .02]];
      const tyre = add(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(...p)), 48), rubber, wheel); tyre.rotation.z = -Math.PI / 2;
      const disc = add(new THREE.CircleGeometry(R - .012, 48), wall, wheel); disc.rotation.y = side * Math.PI / 2; disc.position.x = side * (w + .002);
      const back = add(new THREE.CylinderGeometry(.225, .225, .05, 28), carbon, wheel); back.rotation.z = Math.PI / 2; back.position.x = -side * (w - .02);
      const duct = add(new THREE.BoxGeometry(.05, .30, .22), carbon, hub); duct.position.x = -side * (w + .02);

      const f = z > 0, inX = f ? .17 : .12, outX = Math.abs(x) - w - .02, rs = side;
      const arms = f
        ? [[inX, .47, z + .20, outX, .47, z + .02], [inX, .45, z - .26, outX, .47, z - .02], [inX - .01, .26, z + .22, outX, .20, z + .02], [inX, .25, z - .28, outX, .20, z - .02], [inX, .49, z - .08, outX, .24, z], [inX, .30, z + .30, outX, .33, z + .10]]
        : [[inX, .46, z + .34, outX, .49, z + .02], [inX, .44, z - .16, outX, .49, z - .02], [inX, .22, z + .38, outX, .21, z + .02], [inX, .22, z - .16, outX, .21, z - .02], [inX, .25, z + .16, outX, .46, z + .02], [inX, .33, z, outX, .34, z]];
      arms.forEach((a, i) => rod(car, add, i === 5 && !f ? carbon2 : carbon, [a[0] * rs, a[1], a[2]], [a[3] * rs, a[4], a[5]], i === 5 && !f ? .030 : .013, i === 5 ? 1 : 2.2));
    }

    // Straight-line mode lays both wings' flaps flat; corner mode stands them up. k: 0 = corner, 1 = straight.
    car.userData = {
      spin(d) { for (const w of spin) w.rotation.x += d; },
      steer(a) { for (const h of steer) h.rotation.y = a; },
      aero(k) { flaps.front.forEach(h => { h.rotation.x = -.34 * k; }); flaps.rear.forEach((h, i) => { h.rotation.x = -(i ? .72 : .42) * k; }); },
      lamp: on => { lamp.material.emissiveIntensity = on ? 3 : .15; },
      dispose() { for (const o of new Set(own)) o.dispose(); },
    };
    return car;
  }

  function hinge(holder, mesh, y, z) { mesh.position.set(0, -y, -z); holder.position.set(0, y, z); }
  function flip(g) {
    const i = g.index.array; for (let k = 0; k < i.length; k += 3) { const t = i[k]; i[k] = i[k + 1]; i[k + 1] = t; }
    const n = g.attributes.normal.array; for (let k = 0; k < n.length; k++) n[k] = -n[k];
  }
  function roundedPlate(w, h, d) {
    const r = Math.min(w, h) * .32, s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
  }
  // A strut between two points; `flat` widens it front-to-back like a faired suspension arm.
  function rod(parent, add, material, a, b, r, flat = 1) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 8); const m = add(g, material, parent);
    m.position.copy(A).add(B).multiplyScalar(.5);
    const up = d.clone().normalize(), fwd = new THREE.Vector3(0, 0, 1).addScaledVector(up, -up.z).normalize(), side = new THREE.Vector3().crossVectors(up, fwd);
    m.setRotationFromMatrix(new THREE.Matrix4().makeBasis(side, up, fwd)); m.scale.set(1, 1, flat);
    return m;
  }

  return { build };
})();
