// Tyre smoke, dust, sparks and the rubber left on the road. Smoke is drawn as a checkerboard of pixels, never as soft fog.
class Effects {
  constructor(scene) {
    this.N = 420; this.scene = scene; this.p = Array.from({ length: this.N }, () => ({ life: 0 })); this.next = 0;
    const q = new THREE.PlaneGeometry(1, 1), g = this.geo = new THREE.InstancedBufferGeometry(); g.index = q.index; g.attributes = { ...q.attributes }; g.instanceCount = this.N;
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4).setUsage(THREE.DynamicDrawUsage); this.col = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAt', this.at); g.setAttribute('aCol', this.col);
    const m = this.mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); m.onBeforeCompile = s => {
      s.vertexShader = 'attribute vec4 aAt, aCol; varying vec4 vCol; varying vec2 vQ;\n' + s.vertexShader.replace('#include <project_vertex>', `vCol = aCol; vQ = position.xy;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); vec4 mvPosition = viewMatrix * vec4(aAt.xyz + (right * position.x + up * position.y) * aAt.w, 1.); gl_Position = projectionMatrix * mvPosition; vCol.a *= smoothstep(aAt.w * 1.6, aAt.w * 1.6 + 3.5, -mvPosition.z);`);
      s.fragmentShader = 'varying vec4 vCol; varying vec2 vQ;\n' + s.fragmentShader.replace('#include <map_fragment>', `float r = length(vQ) * 2., a = vCol.a * smoothstep(1., .25, r); vec2 b = mod(floor(gl_FragCoord.xy / 3.), 4.); float th = mod(b.x * 5. + b.y * 7. + b.x * b.y * 3., 16.) / 16. + .03; if (a < th) discard; diffuseColor.rgb = vCol.rgb;`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
    }; m.customProgramCacheKey = () => 'puff'; this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; scene.add(this.mesh);

    this.S = 900; const sp = this.sp = new THREE.BufferAttribute(new Float32Array(this.S * 12), 3).setUsage(THREE.DynamicDrawUsage), idx = []; for (let i = 0; i < this.S; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    const sg = this.skidGeo = new THREE.BufferGeometry(); sg.setAttribute('position', sp); sg.setIndex(idx);
    const sm = this.skidMat = new THREE.MeshBasicMaterial({ color: '#0c0c0e', transparent: true, opacity: .5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    sm.blending = THREE.CustomBlending; sm.blendSrc = THREE.SrcAlphaFactor; sm.blendDst = THREE.OneMinusSrcAlphaFactor; sm.blendSrcAlpha = THREE.ZeroFactor; sm.blendDstAlpha = THREE.OneFactor;
    this.skids = new THREE.Mesh(sg, sm); this.skids.frustumCulled = false; this.skids.renderOrder = 1; scene.add(this.skids); this.skidNext = 0; this.trail = [null, null, null, null];
  }
  puff(x, y, z, o) { const p = this.p[this.next = (this.next + 1) % this.N]; Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0, size: .5, grow: 1.4, life: .8, max: .8, r: 1, g: 1, b: 1, a: .7, fall: 0 }, o); p.max = p.life; }
  smoke(x, y, z, vx, vz, k) { this.puff(x, y + .15, z, { vx: vx * .25 + (Math.random() - .5), vz: vz * .25 + (Math.random() - .5), vy: .7 + Math.random() * .8, size: .35 + k * .3, grow: 2.2, life: .55 + k * .6, r: .82, g: .83, b: .86, a: .35 + k * .4 }); }
  dust(x, y, z, vx, vz, kind) { const c = kind === 1 ? [.72, .62, .46] : [.34, .42, .20]; this.puff(x, y + .1, z, { vx: vx * .35 + (Math.random() - .5) * 2, vz: vz * .35 + (Math.random() - .5) * 2, vy: 1 + Math.random() * 1.8, size: .28, grow: 1.5, life: .55, r: c[0], g: c[1], b: c[2], a: .7, fall: 1.5 }); }
  stone(x, y, z, vx, vz, k) { const g = .55 + Math.random() * .35; this.puff(x + (Math.random() - .5) * .3, y + .06, z + (Math.random() - .5) * .3, { vx: vx * (.25 + Math.random() * .5) + (Math.random() - .5) * 5 * k, vz: vz * (.25 + Math.random() * .5) + (Math.random() - .5) * 5 * k, vy: 1.5 + Math.random() * 3.6 * k, size: .07 + Math.random() * .07, grow: 0, life: .35 + Math.random() * .5, r: g, g: g * .9, b: g * .72, a: 1.6, fall: 9.8 }); }
  spark(x, y, z, vx, vz) { this.puff(x + (Math.random() - .5) * .8, y + .06, z + (Math.random() - .5) * .3, { vx: vx * (.45 + Math.random() * .4) + (Math.random() - .5) * 5, vz: vz * (.45 + Math.random() * .4) + (Math.random() - .5) * 5, vy: .6 + Math.random() * 2.6, size: .07 + Math.random() * .05, grow: 0, life: .22 + Math.random() * .4, r: 2.6, g: 1.5 + Math.random() * .6, b: .4, a: 1.4, fall: 7 }); }
  /** One wheel's contact point this frame. dark: 0 = leave nothing. */
  skid(i, x, y, z, hx, hz, width, dark) {
    const px = hz * width / 2, pz = -hx * width / 2, now = [x - px, y + .02, z - pz, x + px, y + .02, z + pz], was = this.trail[i];
    if (dark && was && Math.hypot(was[0] - now[0], was[2] - now[2]) < 6) { if (Math.hypot(was[0] - now[0], was[2] - now[2]) < .35) return; this.sp.array.set([...was, ...now], this.skidNext * 12); this.skidNext = (this.skidNext + 1) % this.S; this.sp.needsUpdate = true; }
    this.trail[i] = dark ? now : null;
  }
  update(dt) {
    const A = this.at.array, C = this.col.array;
    this.p.forEach((p, i) => { if (p.life > 0) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= p.fall * dt; p.size += p.grow * dt; p.vx *= 1 - dt * 1.5; p.vz *= 1 - dt * 1.5; } const k = Math.max(0, p.life / (p.max || 1)); A[i * 4] = p.x || 0; A[i * 4 + 1] = p.y || 0; A[i * 4 + 2] = p.z || 0; A[i * 4 + 3] = p.life > 0 ? p.size : 0; C[i * 4] = p.r || 0; C[i * 4 + 1] = p.g || 0; C[i * 4 + 2] = p.b || 0; C[i * 4 + 3] = (p.a || 0) * k; });
    this.at.needsUpdate = this.col.needsUpdate = true;
  }
  dispose() { this.scene.remove(this.mesh, this.skids); this.geo.dispose(); this.mat.dispose(); this.skidGeo.dispose(); this.skidMat.dispose(); }
}
