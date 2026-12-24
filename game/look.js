// The pixel look, in one pass over a small render of the 3D scene:
//   1. draw the scene at a few hundred lines tall, several samples per pixel
//   2. average each pixel's samples, so curves and thin parts stay readable
//   3. snap colour to a short set of tones, with a fine checker between neighbouring tones
//   4. draw a dark line where one part of the car meets another, and a light one on top edges
// The result goes to the page with hard-edged scaling, one art pixel = a whole number of screen pixels.
const Look = (() => {
  const STYLES = {
    chunky: { lines: 96, ss: 2, tones: 8, chroma: 9, dither: .35, outline: .9, glint: .25 },
    pick: { lines: 270, ss: 3, tones: 24, chroma: 30, dither: .30, outline: .55, glint: .16 },
    real: { lines: 1080, ss: 2, tones: 0, chroma: 0, dither: 0, outline: 0, glint: 0 },
  };
  let renderer, rt, quad, cam, post, seen;

  function init() {
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(1); renderer.autoClear = true; renderer.setClearColor(0, 0);
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); post = new THREE.Scene();
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        tCol: { value: null }, tDep: { value: null }, uSize: { value: new THREE.Vector2() }, uSS: { value: 1 }, uNear: { value: .1 }, uFar: { value: 1 },
        uTones: { value: 0 }, uChroma: { value: 0 }, uDither: { value: 0 }, uLine: { value: 0 }, uGlint: { value: 0 }, uExp: { value: 1 },
        uShade: { value: new THREE.Color() }, uLight: { value: new THREE.Color() },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        varying vec2 vUv; uniform sampler2D tCol, tDep; uniform vec2 uSize; uniform float uSS, uNear, uFar, uTones, uChroma, uDither, uLine, uGlint, uExp;
        uniform vec3 uShade, uLight;
        float z(vec2 p){ float d = texture2D(tDep, p).x * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - d * (uFar - uNear)); }
        float id(vec2 p){ return floor(texture2D(tCol, p).a * 64. + .5); }
        vec3 curve(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
        // mostly keeps the hue, so papaya stays papaya when the sun hits it
        vec3 film(vec3 x){ x *= uExp; float m = max(max(x.r, x.g), x.b) + 1e-5; return mix(x / m * curve(vec3(m)).r, curve(x), .3); }
        float bayer(vec2 p){
          p = mod(floor(p), 4.); vec2 a = mod(p, 2.), b = floor(p / 2.);
          float m = a.x * 2. + a.y * 3. - a.x * a.y * 4., n = b.x * 2. + b.y * 3. - b.x * b.y * 4.;
          return (m * 4. + n + .5) / 16. - .5;
        }
        void main(){
          vec2 px = 1. / uSize, cell = floor(vUv * uSize), c = (cell + .5) * px;
          vec3 col = vec3(0.); float n = 0.;
          for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) {
            if (float(i) >= uSS || float(j) >= uSS) continue;
            col += film(texture2D(tCol, (cell + (vec2(float(i), float(j)) + .5) / uSS) * px).rgb); n += 1.;
          }
          col = pow(col / n, vec3(1. / 2.2));
          if (uTones > 0.) {
            float me = id(c), zc = z(c), dark = 0., top = 0.;
            vec2 o[4]; o[0] = vec2(1., 0.); o[1] = vec2(-1., 0.); o[2] = vec2(0., 1.); o[3] = vec2(0., -1.);
            for (int k = 0; k < 4; k++) {
              vec2 q = c + o[k] * px; float zi = z(q), other = id(q), gap = zi - zc;
              if (me > 0. && gap > .035 * zc * .35 + .03) { dark = max(dark, other > 0. ? .8 : 1.); if (k == 2) top = 1.; }
              else if (me > 0. && other > 0. && other != me && gap > .004) dark = max(dark, .5);
            }
            float lum = dot(col, vec3(.299, .587, .114));
            col *= 1. - dark * uLine * mix(1., .35, top * step(.3, lum));
            col += top * uGlint * smoothstep(.2, .7, lum);
            // tones: shadows lean cool, lights lean warm, then snap
            lum = dot(col, vec3(.299, .587, .114));
            col = mix(col, col * uShade * 1.9, (1. - smoothstep(0., .42, lum)) * .45);
            col = mix(col, col * uLight, smoothstep(.55, 1., lum) * .5);
            lum = dot(col, vec3(.299, .587, .114));
            vec3 chroma = col - lum; float d = bayer(cell) * uDither;
            float l2 = floor(lum * uTones + .5 + d) / uTones;
            chroma = floor(chroma * uChroma + .5 + d * .5) / uChroma;
            col = clamp(l2 + chroma, 0., 1.);
          }
          gl_FragColor = vec4(col, 1.);
        }`,
    }));
    post.add(quad);
    return renderer;
  }

  // Render to a 2D canvas. The canvas ends up w x h art pixels in size.
  function draw(target, scene, camera, w, h, style, mood) {
    const s = STYLES[style], ss = w * h * s.ss * s.ss > 4e6 ? 1 : s.ss, W = w * ss, H = h * ss, u = quad.material.uniforms;
    if (!rt || rt.width !== W || rt.height !== H) {
      rt && (rt.depthTexture.dispose(), rt.dispose());
      rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });
    }
    const size = renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, camera); seen = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    u.tCol.value = rt.texture; u.tDep.value = rt.depthTexture; u.uSize.value.set(w, h); u.uSS.value = ss; u.uNear.value = camera.near; u.uFar.value = camera.far;
    u.uTones.value = s.tones; u.uChroma.value = s.chroma; u.uDither.value = s.dither; u.uLine.value = s.outline; u.uGlint.value = s.glint;
    u.uExp.value = mood.exposure; u.uShade.value.set(mood.shade); u.uLight.value.set(mood.light);
    renderer.setRenderTarget(null); renderer.render(post, cam);
    if (target.width !== w || target.height !== h) { target.width = w; target.height = h; }
    target.getContext('2d').drawImage(renderer.domElement, 0, 0);
  }
  return { STYLES, init, draw, info: () => ({ ...seen, geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures }) };
})();
