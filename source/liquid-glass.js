/*
 * SAO wallpaper liquid optics. Plain source: embed createSAOLiquidGlass in the
 * client factory. CSS owns backdrop blur, host positioning/clipping and the
 * z-index:1 foreground. This module only adds/removes its own inert canvases.
 * The only sampled content is the explicitly supplied, origin-clean wallpaper;
 * there is no DOM capture, chat sampling, network fetch or animation loop.
 *
 * Rounded-distance lens and shared-renderer design adapted from ACG-album:
 * https://github.com/GXinnnnnn/ACG-album (src/ui/liquid-glass.js)
 * MIT License
 * Copyright (c) 2026 友利奈绪的胖次 (GXinnnnnn)
 * https://github.com/GXinnnnnn
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
function createSAOLiquidGlass() {
  'use strict';
  const win = window, doc = win.document;
  const hosts = new Map(), surfaceOpacities = new Map(), surfaceBackgrounds = new Map(), edgeOnlySurfaces = new Set(), surfaceOpenEdges = new Map(), listeners = [];
  const clamp = (value, low, high, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
  };
  let disposed = false, enabled = false, opacity = 0.82, wallOpacity = 1;
  let position = { x: 50, y: 50, scale: 100 }, image = null, wallpaperBounds = null, clipWallpaper = false, wallpaperExclusion = null;
  let frame = 0, timer = 0, lastDraw = -Infinity;
  let shared = null, gl = null, program = null, texture = null, vao = null;
  let attempted = false, ready = false, lost = false, textureDirty = true;
  let sourceKey = '', sourceBaseKey = '', sampledImage = null, sampledKey = '', sample = null;
  let baseColor = null;
  let sourceWidth = 1, sourceHeight = 1, dark = false;
  let textureVersion = 0, textureHasImage = false;
  const uniforms = Object.create(null);
  const vertex = `#version 300 es
  precision highp float;
  out vec2 uv;
  void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    uv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  uniform sampler2D wallpaper;
  uniform vec2 size;
  uniform vec2 origin;
  uniform vec4 photo;
  uniform vec4 wallpaperClip;
  uniform vec4 wallpaperExclusion;
  uniform float clipWallpaper;
  uniform vec4 radiiX;
  uniform vec4 radiiY;
  uniform vec2 pixelSize;
  uniform vec2 bevel;
  uniform vec2 openEdges;
  uniform float opacity;
   uniform float edgeOnly;
  uniform float wallOpacity;
  uniform float dark;
  uniform float sceneOpacity;
  uniform vec3 sceneColor;
  uniform vec4 sceneBounds;
  uniform vec3 proxyColor;
  in vec2 uv;
  out vec4 color;
  float ellipseDistance(vec2 p, vec2 radius) {
    vec2 q = p / max(radius, vec2(0.0001));
    float k0 = length(q), k1 = length(q / max(radius, vec2(0.0001)));
    // Exact ellipse contour with a local distance approximation for AA/normals.
    return k1 > 0.0001 ? k0 * (k0 - 1.0) / k1 : -min(radius.x, radius.y);
  }
  float shape(vec2 p) {
    vec2 local = p + size * 0.5;
    // CSS permits a corner radius larger than half a side. Select its actual
    // corner region rather than a quadrant through the rectangle's center.
    if (openEdges.x < 0.5 && local.x < radiiX.x && local.y < radiiY.x)
      return ellipseDistance(local - vec2(radiiX.x, radiiY.x), vec2(radiiX.x, radiiY.x));
    if (openEdges.y < 0.5 && local.x > size.x - radiiX.y && local.y < radiiY.y)
      return ellipseDistance(local - vec2(size.x - radiiX.y, radiiY.y), vec2(radiiX.y, radiiY.y));
    if (openEdges.y < 0.5 && local.x > size.x - radiiX.z && local.y > size.y - radiiY.z)
      return ellipseDistance(local - size + vec2(radiiX.z, radiiY.z), vec2(radiiX.z, radiiY.z));
    if (openEdges.x < 0.5 && local.x < radiiX.w && local.y > size.y - radiiY.w)
      return ellipseDistance(local - vec2(radiiX.w, size.y - radiiY.w), vec2(radiiX.w, radiiY.w));
    // The shared frame has no internal side wall. Its distance/normal field
    // therefore keeps top/bottom optics without inventing a vertical bevel.
    float left = mix(-local.x, -1.0e6, openEdges.x);
    float right = mix(local.x - size.x, -1.0e6, openEdges.y);
    vec2 q = vec2(max(left, right), max(-local.y, local.y - size.y));
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }
  vec3 sampleScene(vec2 screen) {
    vec2 coord = clamp((screen - photo.xy) / photo.zw, 0.0, 1.0);
    vec4 pixel = texture(wallpaper, vec2(coord.x, 1.0 - coord.y));
    vec3 proxy = proxyColor;
    // The texture is premultiplied so transparent source pixels interpolate
    // without dark fringes; compose the same CSS image opacity over the base.
    vec3 scene = proxy * (1.0 - pixel.a * wallOpacity) + pixel.rgb * wallOpacity;
    // A cropped photo may extend beyond its box after cover/zoom. The right
    // pane also excludes wallpaper when floating over the conversation.
    bool inPhoto = all(greaterThanEqual(screen, wallpaperClip.xy)) && all(lessThan(screen, wallpaperClip.xy + wallpaperClip.zw));
    bool inRight = all(greaterThanEqual(screen, wallpaperExclusion.xy)) && all(lessThan(screen, wallpaperExclusion.xy + wallpaperExclusion.zw));
    vec2 pixelScreen = origin + vec2(uv.x, 1.0 - uv.y) * size;
    bool pixelInRight = all(greaterThanEqual(pixelScreen, wallpaperExclusion.xy)) && all(lessThan(pixelScreen, wallpaperExclusion.xy + wallpaperExclusion.zw));
    if (clipWallpaper > 0.5 && (!inPhoto || inRight || pixelInRight)) scene = proxy;
    // Overlay bounds are in screen coordinates, including the refracted sample.
    // A neighboring surface can sample outside the conversation without tinting it.
    bool inside = all(greaterThanEqual(screen, sceneBounds.xy)) &&
      all(lessThan(screen, sceneBounds.xy + sceneBounds.zw));
    return mix(scene, sceneColor, inside ? sceneOpacity : 0.0);
  }
  void main() {
    vec2 local = vec2(uv.x, 1.0 - uv.y) * size;
    vec2 p = local - size * 0.5;
    float d = shape(p);
    // Derivatives and finite differences use actual backing-pixel footprints,
    // including surfaces downscaled to respect the shared renderer's budget.
    float footprint = max(pixelSize.x, pixelSize.y);
    float aa = 0.5 * max(fwidth(d), footprint);
    float mask = 1.0 - smoothstep(-aa, aa, d);
    if (mask < 0.001) discard;
    float depth = max(0.0, -d);
    float shoulder = 1.0 - smoothstep(0.0, bevel.y, depth);
    float diffused = step(0.5, edgeOnly);
    // The native diffused center owns its pixels. Exit after derivatives, before
    // four normal-distance evaluations and all wallpaper texture reads.
    if (edgeOnly > 0.5 && shoulder < 0.001) discard;
    vec2 stepSize = pixelSize * 0.5;
    vec2 gradient = vec2((shape(p + vec2(stepSize.x, 0.0)) - shape(p - vec2(stepSize.x, 0.0))) / pixelSize.x,
                         (shape(p + vec2(0.0, stepSize.y)) - shape(p - vec2(0.0, stepSize.y))) / pixelSize.y);
    vec2 outward = gradient / max(length(gradient), 0.0001);
    // Independently derived convex quartic cross-section h(s)=(1-(1-s)^4)^.25.
    // Its derivative joins a truly flat center, unlike a spherical whole-card
    // magnifier. Clamp only the grazing tip, below the backing-pixel AA width.
    float s = clamp(depth / bevel.x, 0.0, 1.0);
    float q = 1.0 - s;
    float slope = min(4.0, q*q*q / pow(max(0.002, 1.0-q*q*q*q), 0.75));
    vec3 normal = normalize(vec3(outward * slope, 1.0));
    vec3 ray = refract(vec3(0.0, 0.0, -1.0), normal, 1.0 / 1.5);
    float edgeFade = smoothstep(0.0, max(1.5, footprint * 1.5), depth);
    float thickness = mix(min(42.0, bevel.x * 2.4), min(24.0, bevel.x * 1.2), diffused);
    vec2 bend = ray.xy / max(0.35, -ray.z) * thickness * edgeFade;
    vec2 screen = origin + local + bend;
    vec3 refracted = sampleScene(screen);
    float edge = 1.0 - smoothstep(0.0, bevel.x, depth);
    // Dispersion is confined to the curved rim: at most two extra reads in this
    // band, with total red-to-blue separation <=0.85 CSS px, never on DOM text.
    float dispersion = min(mix(0.425, 0.18, diffused), bevel.x * 0.0225) * edge * edgeFade;
    if (dispersion > 0.04) {
      vec2 split = outward * dispersion;
      refracted.r = sampleScene(screen + split).r;
      refracted.b = sampleScene(screen - split).b;
    }
    vec2 light = normalize(vec2(-0.65, -0.8));
    float toward = max(dot(outward, light), 0.0);
    float away = max(dot(outward, -light), 0.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - normal.z, 5.0);
    // A grazing reflection belongs to a light direction, not every point on
    // the contour. The old constant crest/fresnel tint painted a white frame.
    // Diffused reading surfaces need a broad, local glint rather than an
    // all-around copy of sharp wallpaper above their native blur. Other full
    // lenses retain their existing light profile and transmitted center.
    float glint = pow(toward, mix(6.0, 4.0, diffused)) + mix(0.16, 0.10, diffused) * pow(away, 8.0);
    float rim = glint * edge * edgeFade;
    float shadow = pow(away, 2.0) * edge * edgeFade;
    float crestWidth = max(mix(0.8, 1.6, diffused), footprint * mix(0.8, 1.25, diffused));
    float crestDepth = max(mix(1.3, 2.3, diffused), footprint * mix(1.1, 1.6, diffused));
    float crest = exp(-pow((depth - crestDepth) / crestWidth, 2.0)) * edgeFade;
    float echo = exp(-pow((depth - bevel.x * 0.55) / max(1.2, bevel.x * 0.15), 2.0));
    // Keep the refracted environment's hue. Bounded reflection approaches the
    // illuminant without adding/clipping the same white energy around the rim.
    vec3 reflection = mix(refracted, vec3(1.0), mix(0.45, 0.32, dark));
    vec3 optical = refracted * (1.0 - shadow * mix(0.10, 0.035, diffused) - echo * away * 0.018 * (1.0 - diffused));
    optical = mix(optical, reflection, fresnel * edgeFade * glint * 0.24);
    float highlight = rim * 0.22 + crest * glint * 0.38 + echo * pow(toward, 4.0) * 0.045;
    optical = mix(optical, vec3(1.0), clamp(highlight, 0.0, 0.6));
    // Broad shoulders transmit the bent background quietly; narrow directional
    // lobes supply the glint. CSS alone owns the material's fill and text contrast.
    float strength = 4.0 * opacity * (1.0 - opacity);
    float alpha = mask * strength * (0.035 + shoulder * 0.07 + edge * edgeFade * 0.12
      + crest * glint * 0.24 + rim * 0.06);
    // At the outer contour a diffused surface must contribute NO sharp texture:
    // its native fill/blur already defines that edge. A narrower inner bevel
    // transmits quietly and a soft directional crest supplies the glass cue.
    float readingAlpha = mask * strength * edgeFade * shoulder *
      (edge * 0.055 + crest * glint * 0.34 + rim * 0.10);
    alpha = mix(alpha, readingAlpha, diffused);
    // Match the premultiplied drawing buffer used by GL -> 2D presentation.
    color = vec4(clamp(optical, 0.0, 1.0) * alpha, alpha);
  }`;

  function on(target, type, callback, options) {
    target.addEventListener(type, callback, options);
    listeners.push(() => target.removeEventListener(type, callback, options));
  }
  function cancel() {
    if (frame) win.cancelAnimationFrame(frame);
    if (timer) win.clearTimeout(timer);
    frame = timer = 0;
  }
  function hasOpacity() {
    for (const host of hosts.keys()) {
      const amount = surfaceOpacities.get(host) ?? opacity;
      if (amount > 0 && amount < 1) return true;
    }
    return false;
  }
  function active() {
    return !disposed && enabled && hasOpacity() && !doc.hidden && hosts.size > 0;
  }
  function schedule(priority = false) {
    if (!active() || !ready) return;
    // Geometry changes must not wait behind a scroll throttle.
    if (priority === true && timer) { win.clearTimeout(timer); timer = 0; }
    if (frame || timer) return;
    if (priority === true) { frame = win.requestAnimationFrame(paint); return; }
    // Coalesce scroll bursts to <=30Hz; never schedule from paint itself.
    const wait = Math.max(0, 34 - (win.performance.now() - lastDraw));
    if (wait > 0) {
      timer = win.setTimeout(() => {
        timer = 0;
        if (active() && ready) frame = win.requestAnimationFrame(paint);
      }, wait);
    } else frame = win.requestAnimationFrame(paint);
  }
  function hide() {
    for (const entry of hosts.values()) entry.canvas.hidden = true;
  }
  function releaseGPU() {
    if (gl && !lost) {
      if (texture) gl.deleteTexture(texture);
      if (vao) gl.deleteVertexArray(vao);
      if (program) gl.deleteProgram(program);
    }
    texture = vao = program = null;
    ready = false;
  }
  function initialize() {
    if (disposed) return false;
    attempted = true;
    try {
      if (!shared) {
        shared = doc.createElement('canvas');
        // Stable shared backing; the scissored viewport shades <=180000 pixels.
        shared.width = shared.height = 1024;
        on(shared, 'webglcontextlost', (event) => {
          event.preventDefault();
          lost = true;
          ready = false;
          cancel();
          hide();
        });
        on(shared, 'webglcontextrestored', () => {
          lost = false;
          texture = vao = program = null;
          if (initialize()) schedule();
        });
      }
      gl = shared.getContext('webgl2', {
        alpha: true, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false, preserveDrawingBuffer: false,
        powerPreference: 'low-power'
      });
      if (!gl || gl.isContextLost()) return false;
      const shaders = [];
      try {
        for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
          const shader = gl.createShader(type);
          if (!shader) throw new Error('Liquid shader unavailable');
          shaders.push(shader);
          gl.shaderSource(shader, text);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            throw new Error(gl.getShaderInfoLog(shader) || 'Liquid shader compilation failed');
          }
        }
        program = gl.createProgram();
        if (!program) throw new Error('Liquid program unavailable');
        for (const shader of shaders) gl.attachShader(program, shader);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(program) || 'Liquid shader link failed');
        }
      } finally {
        for (const shader of shaders) gl.deleteShader(shader);
      }
      gl.useProgram(program);
      vao = gl.createVertexArray();
      texture = gl.createTexture();
      if (!vao || !texture) throw new Error('Liquid resources unavailable');
      gl.bindVertexArray(vao);
      for (const name of ['wallpaper', 'size', 'origin', 'photo', 'wallpaperClip', 'wallpaperExclusion', 'clipWallpaper', 'radiiX', 'radiiY', 'pixelSize', 'bevel', 'openEdges', 'opacity', 'edgeOnly', 'wallOpacity', 'dark', 'sceneOpacity', 'sceneColor', 'sceneBounds', 'proxyColor']) {
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(uniforms.wallpaper, 0);
      textureDirty = true;
      ready = true;
      return true;
    } catch (_) {
      releaseGPU();
      hide();
      return false;
    }
  }
  function imageKey() {
    return image ? [image.currentSrc || image.src || '', image.naturalWidth, image.naturalHeight, image.complete].join('|') : '';
  }
  function safeSample() {
    const key = imageKey();
    if (sampledImage === image && sampledKey === key) return sample;
    sampledImage = image;
    sampledKey = key;
    sample = null;
    if (!image || !image.complete || !image.naturalWidth || !image.naturalHeight) return null;
    try {
      const url = new URL(image.currentSrc || image.src, doc.baseURI);
      const local = (url.protocol === 'data:' && /^data:image\//i.test(url.href)) ||
        url.protocol === 'blob:' || url.origin === win.location.origin;
      if (!local) return null;
      const canvas = doc.createElement('canvas');
      const ratio = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight),
        Math.sqrt(2000000 / (image.naturalWidth * image.naturalHeight)));
      canvas.width = Math.max(1, Math.floor(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.floor(image.naturalHeight * ratio));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      // Validate origin cleanliness once per source. Tainted images never reach GL.
      context.getImageData(0, 0, 1, 1);
      sample = canvas;
      return sample;
    } catch (_) {
      return null;
    }
  }
  function themeDark() {
    const root = doc.documentElement;
    const declared = root.getAttribute('data-theme') || root.getAttribute('data-color-mode');
    if (declared === 'dark' || declared === 'light') return declared === 'dark';
    if (root.classList.contains('dark') || doc.body?.classList.contains('dark')) return true;
    const scheme = win.getComputedStyle(root).colorScheme;
    if (scheme === 'dark' || scheme === 'light') return scheme === 'dark';
    return !!media?.matches;
  }
  function backgroundColor(isDark) {
    return isDark ? [0.082, 0.106, 0.141] : [0.906, 0.937, 0.969];
  }
  function normalizedColor(value) {
    return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
      ? value.map(n => clamp(n, 0, 1, 0)) : null;
  }
  // A candidate previews the next CSS base before update; null selects native.
  // Always return a fresh array so callers cannot mutate the stored override.
  function sceneColor(base = baseColor) {
    return normalizedColor(base) || backgroundColor(themeDark());
  }
  function upload() {
    const nextDark = themeDark(), key = imageKey();
    const proxy = baseColor || backgroundColor(nextDark), baseKey = proxy.join('|');
    // Uploaded images depend on source only. Theme/base changes are uniforms;
    // only the tiny fallback texture depends on the effective base RGB itself.
    if (key !== sourceKey || (baseKey !== sourceBaseKey && !textureHasImage)) textureDirty = true;
    dark = nextDark;
    sourceKey = key;
    sourceBaseKey = baseKey;
    if (!textureDirty) return true;
    const picture = safeSample();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (picture) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      // Use original dimensions to avoid sample rounding changing cover alignment.
      sourceWidth = image.naturalWidth;
      sourceHeight = image.naturalHeight;
    } else {
      const rgb = [...proxy.map(n => Math.round(n * 255)), 255];
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgb));
      sourceWidth = sourceHeight = 1;
    }
    textureHasImage = !!picture;
    textureDirty = false;
    // Monotonic across context restores: no surface can reuse old GPU output.
    textureVersion++;
    return !gl.isContextLost();
  }
  function remove(host) {
    const entry = hosts.get(host);
    if (!entry) return;
    resizeObserver?.unobserve(host);
    entry.canvas.remove();
    hosts.delete(host);
    surfaceOpacities.delete(host);
    surfaceBackgrounds.delete(host);
    edgeOnlySurfaces.delete(host);
    surfaceOpenEdges.delete(host);
  }
  function prune() {
    for (const host of hosts.keys()) if (!host.isConnected) remove(host);
    if (!hosts.size) cancel();
  }
  function add(host) {
    if (hosts.has(host)) return;
    const canvas = doc.createElement('canvas');
    canvas.setAttribute('data-sao-liquid', '');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('role', 'presentation');
    canvas.setAttribute('inert', '');
    canvas.tabIndex = -1;
    canvas.hidden = true;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;border-radius:inherit;user-select:none;contain:strict;';
    const context = canvas.getContext('2d');
    if (!context) return;
    host.appendChild(canvas);
    hosts.set(host, { canvas, context });
    resizeObserver?.observe(host);
  }
  function radius(value, width, height) {
    const parts = String(value).trim().split(/\s+/);
    const read = (part, extent) => {
      const n = parseFloat(part);
      return Number.isFinite(n) ? Math.max(0, part.endsWith('%') ? n * extent / 100 : n) : 0;
    };
    const x = read(parts[0], width), y = read(parts[1] || parts[0], height);
    // CSS treats a corner as square when either radius axis is zero.
    return x > 0 && y > 0 ? [x, y] : [0, 0];
  }
  function paint() {
    frame = 0;
    if (!active() || !ready) return;
    lastDraw = win.performance.now();
    prune();
    const viewWidth = Math.max(1, win.innerWidth), viewHeight = Math.max(1, win.innerHeight);
    const rows = [], toHide = [];
    // Offscreen surfaces stay hidden. Unhiding every canvas before measuring
    // its host used to create hidden/visible mutations on every scroll pass.
    const visible = [];
    for (const [host, entry] of hosts) {
      const surfaceOpacity = surfaceOpacities.get(host) ?? opacity;
      if (surfaceOpacity === 0 || surfaceOpacity === 1) { toHide.push(entry); continue; }
      const bounds = host.getBoundingClientRect(), style = win.getComputedStyle(host);
      if (bounds.width < 2 || bounds.height < 2 || bounds.right <= 0 || bounds.bottom <= 0 ||
          bounds.left >= viewWidth || bounds.top >= viewHeight || !host.getClientRects().length ||
          style.visibility !== 'visible' || Number(style.opacity) === 0) {
        toHide.push(entry);
        continue;
      }
      visible.push({host, entry, style, surfaceOpacity});
    }
    for (const {host, entry} of visible) {
      if (entry.canvas.parentElement !== host) host.appendChild(entry.canvas);
      if (entry.canvas.hidden) entry.canvas.hidden = false;
    }
    // Read all canvas geometry together after restoring only visible surfaces.
    for (const {host, entry, style, surfaceOpacity} of visible) {
      // Measure the actual padding-box canvas; borders need not equal the host box.
      const rect = entry.canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) { toHide.push(entry); continue; }
      const corners = [style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius].map(value => radius(value, rect.width, rect.height));
      // Apply CSS's single overlap factor to both axes of every corner.
      const fit = Math.min(1, rect.width / Math.max(1, corners[0][0] + corners[1][0]),
        rect.height / Math.max(1, corners[1][1] + corners[2][1]),
        rect.width / Math.max(1, corners[2][0] + corners[3][0]),
        rect.height / Math.max(1, corners[3][1] + corners[0][1]));
      rows.push({ entry, rect, openEdges: surfaceOpenEdges.get(host) || [0,0], surfaceOpacity, edgeOnly: Number(edgeOnlySurfaces.has(host)), background: surfaceBackgrounds.get(host),
        corners: corners.map(pair => pair.map(n => n * fit)) });
    }
    for (const entry of toHide) if (!entry.canvas.hidden) entry.canvas.hidden = true;
    if (!rows.length) return;
    try {
      if (!upload()) { hide(); return; }
      // Equivalent to an inset:0 img within the wallpaper bounds (viewport by default),
      // with object-fit:cover; object-position:x% y%; scale about the area's center.
      // Keep photo's origin in screen coordinates for each surface's screen samples.
      const area = wallpaperBounds || { x: 0, y: 0, width: viewWidth, height: viewHeight };
      const exclusion = wallpaperExclusion ? [wallpaperExclusion.x,wallpaperExclusion.y,wallpaperExclusion.width,wallpaperExclusion.height] : [0,0,0,0];
      const cover = Math.max(area.width / sourceWidth, area.height / sourceHeight);
      const baseWidth = sourceWidth * cover, baseHeight = sourceHeight * cover;
      const zoom = position.scale / 100;
      const photoWidth = baseWidth * zoom, photoHeight = baseHeight * zoom;
      const left = area.x + area.width / 2 + ((area.width - baseWidth) * position.x / 100 - area.width / 2) * zoom;
      const top = area.y + area.height / 2 + ((area.height - baseHeight) * position.y / 100 - area.height / 2) * zoom;
      const pending = [], proxyColor = baseColor || backgroundColor(dark);
      for (const row of rows) {
        const { entry, rect, corners, openEdges, surfaceOpacity, edgeOnly, background } = row;
        const sceneOpacity = background?.opacity ?? 0;
        const sceneColor = background?.color || proxyColor;
        const sceneBounds = background?.bounds || [0, 0, 0, 0];
        const scale = Math.min(1.5, win.devicePixelRatio || 1,
          Math.sqrt(180000 / (rect.width * rect.height)), 1024 / Math.max(rect.width, rect.height));
        const width = Math.max(1, Math.floor(rect.width * scale));
        const height = Math.max(1, Math.floor(rect.height * scale));
        // These are every input affecting the rendered pixels. Chat scrolling
        // or an identical update need not redraw/copy a stationary surface.
        const key = [textureVersion, dark, wallOpacity, left, top, photoWidth, photoHeight,
          clipWallpaper, area.x, area.y, area.width, area.height, ...exclusion,
          surfaceOpacity, edgeOnly, ...openEdges, ...proxyColor, sceneOpacity, ...sceneColor, ...sceneBounds,
          rect.left, rect.top, rect.width, rect.height, width, height, ...corners.flat()];
        if (entry.canvas.width === width && entry.canvas.height === height && entry.renderKey &&
            key.every((value, index) => value === entry.renderKey[index])) continue;
        pending.push({ ...row, width, height, key, sceneOpacity, sceneColor, sceneBounds });
      }
      if (!pending.length) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.disable(gl.BLEND);
      gl.enable(gl.SCISSOR_TEST);
      gl.uniform4f(uniforms.photo, left, top, photoWidth, photoHeight);
      gl.uniform4f(uniforms.wallpaperClip, area.x, area.y, area.width, area.height);
      gl.uniform4f(uniforms.wallpaperExclusion, ...exclusion);
      gl.uniform1f(uniforms.clipWallpaper, Number(clipWallpaper));
      gl.uniform1f(uniforms.wallOpacity, wallOpacity);
      gl.uniform1f(uniforms.dark, Number(dark));
      gl.uniform3f(uniforms.proxyColor, ...proxyColor);
      for (const { entry, rect, corners, openEdges, surfaceOpacity, edgeOnly, width, height, key,
        sceneOpacity, sceneColor, sceneBounds } of pending) {
        gl.uniform1f(uniforms.opacity, surfaceOpacity);
        gl.uniform1f(uniforms.edgeOnly, edgeOnly);
        gl.uniform2f(uniforms.openEdges, ...openEdges);
        gl.uniform1f(uniforms.sceneOpacity, sceneOpacity);
        gl.uniform3f(uniforms.sceneColor, ...sceneColor);
        gl.uniform4f(uniforms.sceneBounds, ...sceneBounds);
        gl.viewport(0, 0, width, height);
        gl.scissor(0, 0, width, height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uniforms.size, rect.width, rect.height);
        gl.uniform2f(uniforms.origin, rect.left, rect.top);
        gl.uniform2f(uniforms.pixelSize, rect.width / width, rect.height / height);
        gl.uniform4f(uniforms.radiiX, corners[0][0], corners[1][0], corners[2][0], corners[3][0]);
        gl.uniform4f(uniforms.radiiY, corners[0][1], corners[1][1], corners[2][1], corners[3][1]);
        const half = Math.min(rect.width, rect.height) * 0.5;
        gl.uniform2f(uniforms.bevel, Math.max(1, Math.min(edgeOnly ? 12 : 24, half * (edgeOnly ? 0.20 : 0.30))),
          Math.max(1, Math.min(edgeOnly ? 18 : 38, half * (edgeOnly ? 0.32 : 0.50))));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (entry.canvas.width !== width) entry.canvas.width = width;
        if (entry.canvas.height !== height) entry.canvas.height = height;
        entry.context.clearRect(0, 0, width, height);
        entry.context.drawImage(shared, 0, 1024 - height, width, height, 0, 0, width, height);
        entry.renderKey = key;
        entry.canvas.hidden = false;
      }
    } catch (_) {
      releaseGPU();
      hide();
    }
  }

  const resizeObserver = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(() => schedule(true)) : null;
  const mutationObserver = typeof win.MutationObserver === 'function' ? new win.MutationObserver((records) => {
    if (disposed || !hosts.size) return;
    prune();
    let changed = false;
    for (const [host, entry] of hosts) {
      if (entry.canvas.parentElement !== host) changed = true;
      for (const record of records) {
        // Ignore our own backing/style changes, and never read text mutations.
        if (record.type === 'attributes' && record.target !== entry.canvas &&
            (record.target === host || record.target.contains?.(host))) changed = true;
      }
    }
    if (changed) schedule();
  }) : null;
  mutationObserver?.observe(doc.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'data-theme', 'data-color-mode']
  });
  const media = typeof win.matchMedia === 'function' ? win.matchMedia('(prefers-color-scheme: dark)') : null;
  if (media?.addEventListener) on(media, 'change', schedule);
  on(win, 'resize', schedule, { passive: true });
  on(doc, 'scroll', event => {
    const target = event.target;
    // Local settings/list scrolling cannot move unrelated glass hosts. Only
    // a viewport scroll or an ancestor of a surface needs new geometry.
    if (target instanceof win.Element && ![...hosts.keys()].some(host => target.contains(host))) return;
    schedule();
  }, { capture: true, passive: true });
  on(doc, 'visibilitychange', () => { if (doc.hidden) cancel(); else schedule(); });
  if (win.visualViewport) {
    on(win.visualViewport, 'resize', schedule, { passive: true });
    on(win.visualViewport, 'scroll', schedule, { passive: true });
  }
  function imageChanged() {
    sampledKey = '';
    textureDirty = true;
    schedule();
  }
  function update(options = {}) {
    if (disposed) return false;
    if ('enabled' in options) enabled = !!options.enabled;
    if ('opacity' in options) opacity = clamp(options.opacity, 0, 1, 0.82);
    if ('wallOpacity' in options) wallOpacity = clamp(options.wallOpacity, 0, 1, 1);
    if ('baseColor' in options) baseColor = normalizedColor(options.baseColor);
    if ('clipWallpaper' in options) clipWallpaper = options.clipWallpaper === true;
    if ('wallpaperExclusion' in options) {
      const box = options.wallpaperExclusion;
      wallpaperExclusion = box && [box.x,box.y,box.width,box.height].every(Number.isFinite) && box.width>0 && box.height>0 ? {...box} : null;
    }
    if ('bounds' in options) {
      const next = options.bounds;
      const x = Number(next?.x), y = Number(next?.y);
      const width = Number(next?.width), height = Number(next?.height);
      wallpaperBounds = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
        ? { x, y, width, height } : null;
    }
    if (options.position) position = {
      x: clamp(options.position.x, 0, 100, 50),
      y: clamp(options.position.y, 0, 100, 50),
      scale: clamp(options.position.scale, 100, 250, 100)
    };
    if ('image' in options) {
      const next = options.image instanceof win.HTMLImageElement ? options.image : null;
      if (next !== image) {
        image?.removeEventListener('load', imageChanged);
        image?.removeEventListener('error', imageChanged);
        image = next;
        image?.addEventListener('load', imageChanged);
        image?.addEventListener('error', imageChanged);
        sampledImage = null;
        sampledKey = '';
        sample = null;
        textureDirty = true;
      }
    }
    if ('surfaces' in options) {
      const allowed = new Set();
      if (Array.isArray(options.surfaces)) {
        for (const host of options.surfaces) {
          if (allowed.size >= 12) break;
          if (host instanceof win.HTMLElement && host.ownerDocument === doc && host.isConnected &&
              !/^(CANVAS|IMG|INPUT|BR|HR|META|LINK|SOURCE|VIDEO|AUDIO|IFRAME|TEXTAREA|SELECT)$/.test(host.tagName)) allowed.add(host);
        }
      }
      for (const host of hosts.keys()) if (!allowed.has(host)) remove(host);
      if (enabled) for (const host of allowed) add(host);
    }
    // Each update supplies a fresh optional override map; omitted hosts use
    // the global material opacity, and callers cannot mutate our stored values.
    surfaceOpacities.clear();
    if (options.surfaceOpacities instanceof Map) {
      for (const [host, value] of options.surfaceOpacities) {
        if (hosts.has(host) && Number.isFinite(value)) surfaceOpacities.set(host, clamp(value, 0, 1, 0));
      }
    }
    edgeOnlySurfaces.clear();
    if (options.edgeOnlySurfaces instanceof Set) for (const host of options.edgeOnlySurfaces) if (hosts.has(host)) edgeOnlySurfaces.add(host);
    surfaceOpenEdges.clear();
    if (options.surfaceOpenEdges instanceof Map) for (const [host, sides] of options.surfaceOpenEdges) {
      if (hosts.has(host) && sides) surfaceOpenEdges.set(host,[Number(sides.left === true),Number(sides.right === true)]);
    }
    // Background overlays are optional per-update snapshots, like opacity maps.
    // Invalid bounds cannot apply an accidental viewport-wide mask.
    surfaceBackgrounds.clear();
    if (options.surfaceBackgrounds instanceof Map) {
      for (const [host, value] of options.surfaceBackgrounds) {
        if (!hosts.has(host) || !value) continue;
        const bounds = value.bounds;
        const box = [bounds?.x, bounds?.y, bounds?.width, bounds?.height];
        const amount = clamp(value.opacity, 0, 1, 0);
        if (!amount || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) continue;
        const color = Array.isArray(value.color) && value.color.length === 3 && value.color.every(Number.isFinite)
          ? value.color.map(n => clamp(n, 0, 1, 0)) : null;
        surfaceBackgrounds.set(host, { opacity: amount, color, bounds: box });
      }
    }
    prune();
    if (!enabled) {
      cancel();
      for (const host of hosts.keys()) remove(host);
      return false;
    }
    if (!hasOpacity()) { cancel(); hide(); return ready && !lost; }
    if (hosts.size && !attempted) initialize();
    if (ready) schedule(); else hide();
    return ready && !lost;
  }
  function refreshLayout(next = {}) {
    if (disposed) return;
    const area = next.bounds, mask = next.backgroundBounds;
    if (area && [area.x,area.y,area.width,area.height].every(Number.isFinite) && area.width > 0 && area.height > 0) wallpaperBounds = { ...area };
    if (mask && [mask.x,mask.y,mask.width,mask.height].every(Number.isFinite) && mask.width > 0 && mask.height > 0) {
      for (const background of surfaceBackgrounds.values()) background.bounds = [mask.x,mask.y,mask.width,mask.height];
    }
    // The layout observer runs before presentation. Match this layout now,
    // cancelling the obsolete throttled draw rather than adding a second loop.
    cancel();
    if (active() && ready) paint();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancel();
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    for (const removeListener of listeners) removeListener();
    image?.removeEventListener('load', imageChanged);
    image?.removeEventListener('error', imageChanged);
    for (const host of hosts.keys()) remove(host);
    surfaceOpacities.clear();
    surfaceBackgrounds.clear();
    edgeOnlySurfaces.clear();
    surfaceOpenEdges.clear();
    releaseGPU();
    if (gl && !lost) gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (shared) shared.width = shared.height = 1;
    image = sample = sampledImage = shared = gl = null;
  }
  on(win, 'pagehide', dispose);
  return { update, refreshLayout, dispose, sceneColor };
}
