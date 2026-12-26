const VERTEX = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute vec3 aColor;
  uniform mat4 uCamera;
  uniform float uHighlight;
  varying vec3 vColor;
  void main() {
    vec3 key = normalize(vec3(-0.45, 0.87, 0.33));
    vec3 fill = normalize(vec3(0.7, 0.25, -0.5));
    float light = 0.55 + 0.43 * max(dot(aNormal, key), 0.0)
                       + 0.17 * max(dot(aNormal, fill), 0.0);
    vColor = mix(aColor * light, vec3(0.70, 0.88, 1.0), uHighlight);
    gl_Position = uCamera * vec4(aPosition, 1.0);
  }
`;
const FRAGMENT = `
  precision mediump float;
  varying vec3 vColor;
  void main() { gl_FragColor = vec4(vColor, 1.0); }
`;

const TAU = Math.PI * 2;
const START_ANGLE = -0.56;
const STRIDE = 9;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => a.map((value, index) => value - b[index]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function unit(vector) {
  const length = Math.hypot(...vector);
  return vector.map(value => value / (length || 1));
}

function perspective(aspect, far) {
  const focal = 1 / Math.tan(Math.PI / 7.6);
  const near = 0.1;
  return [
    focal / aspect, 0, 0, 0,
    0, focal, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0
  ];
}

function lookAt(eye, target) {
  const backward = unit(minus(eye, target));
  const right = unit(cross([0, 1, 0], backward));
  const up = cross(backward, right);
  return [
    right[0], up[0], backward[0], 0,
    right[1], up[1], backward[1], 0,
    right[2], up[2], backward[2], 0,
    -dot(right, eye), -dot(up, eye), -dot(backward, eye), 1
  ];
}

function multiply(left, right) {
  const result = new Float32Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      result[column * 4 + row] = left[row] * right[column * 4] + left[row + 4] * right[column * 4 + 1]
        + left[row + 8] * right[column * 4 + 2] + left[row + 12] * right[column * 4 + 3];
    }
  }
  return result;
}

function rgb(value) {
  if (!/^#[0-9a-f]{6}$/i.test(value)) return [0.45, 0.69, 0.87];
  return [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16) / 255);
}

function tint(color, target, amount) {
  return color.map((value, index) => value + (target[index] - value) * amount);
}

function polar(x, z, altitude, radius, angle) {
  return [x + radius * Math.cos(angle), altitude, z + radius * Math.sin(angle)];
}

function mesh() {
  const values = [];
  function triangle(a, b, c, color) {
    const normal = unit(cross(minus(b, a), minus(c, a)));
    for (const vertex of [a, b, c]) values.push(...vertex, ...normal, ...color);
  }
  const quad = (a, b, c, d, color) => {
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  };
  return { values, triangle, quad, get size() { return values.length / STRIDE; } };
}

function prism(output, {x, z, base, top, radius, topRadius = radius, sides = 6, angle = 0, color}) {
  for (let side = 0; side < sides; side++) {
    const start = angle + side * TAU / sides;
    const end = start + TAU / sides;
    const a = polar(x, z, base, radius, start);
    const b = polar(x, z, base, radius, end);
    const c = polar(x, z, top, topRadius, end);
    const d = polar(x, z, top, topRadius, start);
    output.quad(a, d, c, b, color);
    output.triangle([x, top, z], c, d, color);
  }
}

function ring(output, {x = 0, z = 0, altitude, radius, width, sides = 48, angle = 0, color}) {
  for (let side = 0; side < sides; side++) {
    const start = angle + side * TAU / sides;
    const end = start + TAU / sides;
    const outerStart = polar(x, z, altitude, radius, start);
    const outerEnd = polar(x, z, altitude, radius, end);
    const innerStart = polar(x, z, altitude, radius - width, start);
    const innerEnd = polar(x, z, altitude, radius - width, end);
    output.quad(outerStart, innerStart, innerEnd, outerEnd, color);
  }
}

function layout(groups) {
  const ordered = [...groups].sort((a, b) => {
    if (a.key === b.key) return 0;
    if (a.key == null) return 1;
    if (b.key == null) return -1;
    return String(a.key) < String(b.key) ? -1 : 1;
  });
  const orbits = [];
  const stations = [];
  for (let offset = 0, level = 1; offset < ordered.length; level++) {
    const count = Math.min(level * 6, ordered.length - offset);
    const radius = ordered.length === 1 ? 0 : (count <= 3 && level === 1 ? 2.6 : 3.25) * level;
    if (radius) orbits.push(radius);
    for (let index = 0; index < count; index++) {
      const group = ordered[offset++];
      const angle = (index + ((level - 1) % 2) * 0.5) * TAU / count + 0.3;
      const [x, , z] = polar(0, 0, 0, radius, angle);
      stations.push({key: group.key, x, z, angle, count: group.count, color: rgb(group.color)});
    }
  }
  return {orbits, stations, radius: (orbits.at(-1) || 0.65) + 1.55};
}

function buildScene(groups) {
  const {stations, orbits, radius} = layout(groups);
  const output = mesh();
  prism(output, {x: 0, z: 0, base: -0.29, top: -0.12, radius, sides: 48, color: [0.068, 0.105, 0.17]});
  ring(output, {altitude: -0.114, radius: radius - 0.13, width: 0.026, color: [0.18, 0.29, 0.43]});
  for (const orbit of orbits) {
    ring(output, {altitude: -0.113, radius: orbit, width: 0.021, color: [0.22, 0.34, 0.48]});
    for (let mark = 0; mark < 16; mark++) {
      const [x, , z] = polar(0, 0, 0, orbit + 0.24, mark * TAU / 16);
      prism(output, {x, z, base: -0.12, top: -0.095, radius: 0.045, sides: 4, color: [0.28, 0.45, 0.60]});
    }
  }
  if (orbits.length) {
    ring(output, {altitude: -0.112, radius: 0.79, width: 0.035, color: [0.27, 0.40, 0.56]});
    ring(output, {altitude: -0.111, radius: 0.53, width: 0.023, color: [0.17, 0.26, 0.40]});
  }
  for (const station of stations) {
    const {x, z, angle, count, color} = station;
    const dark = tint(color, [0.07, 0.12, 0.23], 0.69);
    const lit = tint(color, [0.78, 0.91, 1], 0.35);
    const base = {x, z, angle};
    station.start = output.size;
    prism(output, {...base, base: -0.12, top: 0.10, radius: 1.05, topRadius: 0.99, color: dark});
    prism(output, {...base, base: 0.10, top: 0.153, radius: 0.99, topRadius: 0.94, color: lit});
    prism(output, {...base, base: 0.153, top: 0.219, radius: 0.88, topRadius: 0.82, color: dark});
    ring(output, {...base, altitude: 0.22, radius: 0.72, width: 0.023, sides: 6, color: lit});
    const height = Math.min(1.60, 0.78 + Math.log2(Math.max(1, Number(count) || 1)) * 0.17);
    const tower = {x, z, radius: 0.40, angle: angle + TAU / 12};
    prism(output, {...tower, base: 0.219, top: height, topRadius: 0.31, color});
    prism(output, {...tower, base: height, top: height + 0.35, radius: 0.31, topRadius: 0.06, color: lit});
    if (count > 1) {
      for (let index = 0; index < Math.min(3, count - 1); index++) {
        const turn = angle + (index * TAU / 3);
        const [sideX, , sideZ] = polar(x, z, 0, 0.59, turn);
        prism(output, {x: sideX, z: sideZ, angle: turn, base: 0.22, top: 0.44 + index * 0.10,
          radius: 0.16, topRadius: 0.115, sides: 4, color: tint(color, lit, 0.52)});
      }
    }
    station.height = height + 0.35;
    station.end = output.size;
  }
  const staticCount = output.size;
  for (const station of stations) {
    station.ringStart = output.size;
    ring(output, {x: station.x, z: station.z, angle: station.angle,
      altitude: 0.034, radius: 1.24, width: 0.041, sides: 6, color: [0.64, 0.89, 1]});
    station.ringCount = output.size - station.ringStart;
  }
  return { data: new Float32Array(output.values), stations, radius, staticCount };
}

function makeShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function makeProgram(gl) {
  const vertex = makeShader(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = makeShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = vertex && fragment && gl.createProgram();
  if (program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (!program || gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

function project(camera, x, y, z, width, height) {
  const w = camera[3] * x + camera[7] * y + camera[11] * z + camera[15];
  if (w <= 0) return null;
  return {
    x: (1 + (camera[0] * x + camera[4] * y + camera[8] * z + camera[12]) / w) * width / 2,
    y: (1 - (camera[1] * x + camera[5] * y + camera[9] * z + camera[13]) / w) * height / 2,
    depth: w
  };
}

/** Mount a dependency-free theme scene. The surrounding view owns accessible controls and the list. */
export function createTopicSceneRenderer(canvas, {groups, activeKey, onUnavailable, onActivate}) {
  let gl;
  try {
    gl = canvas.getContext('webgl', {alpha: true, antialias: true, powerPreference: 'low-power'});
  } catch { return null; }
  if (!gl) return null;
  const program = makeProgram(gl);
  const buffer = gl.createBuffer();
  if (!program || !buffer) {
    if (program) gl.deleteProgram(program);
    if (buffer) gl.deleteBuffer(buffer);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }

  const scene = buildScene(groups);
  const stations = new Map(scene.stations.map(station => [station.key, station]));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, scene.data, gl.STATIC_DRAW);
  for (const [index, name] of ['aPosition', 'aNormal', 'aColor'].entries()) {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, STRIDE * 4, index * 3 * 4);
  }
  const cameraLocation = gl.getUniformLocation(program, 'uCamera');
  const highlightLocation = gl.getUniformLocation(program, 'uHighlight');
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0, 0, 0, 0);
  let angle = START_ANGLE;
  let scale = 1;
  let destinationAngle = angle;
  let destinationScale = scale;
  let cameraFrame;
  let camera;
  let pointer;
  let alive = true;
  let lost = false;

  function draw() {
    if (!alive || lost) return;
    const {width, height} = canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    const deviceScale = Math.min(window.devicePixelRatio || 1, 2, 2400 / Math.max(width, height));
    const pixelWidth = Math.max(1, Math.round(width * deviceScale));
    const pixelHeight = Math.max(1, Math.round(height * deviceScale));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const aspect = width / height;
    const distance = scene.radius * 2.48 / Math.min(1, aspect) / scale;
    const eye = [distance * 0.79 * Math.sin(angle), distance * 0.61 + 0.40, distance * 0.79 * Math.cos(angle)];
    camera = multiply(perspective(aspect, distance + scene.radius * 3 + 20), lookAt(eye, [0, 0.40, 0]));
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(cameraLocation, false, camera);
    gl.uniform1f(highlightLocation, 0);
    gl.drawArrays(gl.TRIANGLES, 0, scene.staticCount);
    const selected = stations.get(activeKey);
    if (selected) {
      gl.uniform1f(highlightLocation, 0.22);
      gl.drawArrays(gl.TRIANGLES, selected.start, selected.end - selected.start);
      gl.drawArrays(gl.TRIANGLES, selected.ringStart, selected.ringCount);
    }
  }

  function cancelCamera() {
    if (cameraFrame !== undefined) cancelAnimationFrame(cameraFrame);
    cameraFrame = undefined;
  }

  function moveCamera(nextAngle, nextScale) {
    if (!alive || lost) return;
    cancelCamera();
    destinationAngle = nextAngle;
    destinationScale = nextScale;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      angle = nextAngle;
      scale = nextScale;
      draw();
      return;
    }
    const fromAngle = angle;
    const fromScale = scale;
    const start = performance.now();
    function step(time) {
      const progress = Math.min(1, Math.max(0, (time - start) / 220));
      const eased = 1 - (1 - progress) ** 3;
      angle = fromAngle + (nextAngle - fromAngle) * eased;
      scale = fromScale + (nextScale - fromScale) * eased;
      draw();
      cameraFrame = progress < 1 ? requestAnimationFrame(step) : undefined;
    }
    cameraFrame = requestAnimationFrame(step);
  }

  function pointerDown(event) {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = {id: event.pointerId, startX: event.clientX, lastX: event.clientX, startY: event.clientY, dragging: false};
  }

  function pointerMove(event) {
    if (pointer?.id !== event.pointerId || !event.buttons) return;
    if (!pointer.dragging) {
      const xDistance = Math.abs(event.clientX - pointer.startX);
      if (xDistance < 6 || xDistance < Math.abs(event.clientY - pointer.startY)) return;
      pointer.dragging = true;
      canvas.setPointerCapture(event.pointerId);
      cancelCamera();
      destinationScale = scale;
    }
    angle -= (event.clientX - pointer.lastX) / 105;
    destinationAngle = angle;
    pointer.lastX = event.clientX;
    draw();
  }

  function pointerCancel() { pointer = undefined; }

  function pick(event) {
    if (!alive || lost || !camera || event.defaultPrevented) return;
    const dragged = pointer?.dragging;
    pointer = undefined;
    if (dragged) return;
    const {left, top, width, height} = canvas.getBoundingClientRect();
    const x = event.clientX - left;
    const y = event.clientY - top;
    let best;
    for (const station of scene.stations) {
      const center = project(camera, station.x, 0.19, station.z, width, height);
      const apex = project(camera, station.x, station.height, station.z, width, height);
      if (!center || !apex) continue;
      const radius = Math.max(9, height * 1.18 / center.depth);
      const baseHit = Math.hypot(x - center.x, (y - center.y) * 1.32) <= radius;
      const towerHit = y >= apex.y - 4 && y <= center.y && Math.abs(x - (center.x + apex.x) / 2) <= radius * 0.53;
      if ((baseHit || towerHit) && (!best || center.depth < best.depth)) best = {key: station.key, depth: center.depth};
    }
    if (best) onActivate?.(best.key);
  }

  function contextLost() {
    lost = true;
    cancelCamera();
    canvas.removeAttribute('data-renderer');
    onUnavailable?.();
  }

  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointercancel', pointerCancel);
  canvas.addEventListener('click', pick);
  canvas.addEventListener('webglcontextlost', contextLost);
  canvas.dataset.renderer = 'webgl';
  draw();

  return {
    draw,
    setActive(key) { activeKey = key; draw(); },
    orbit(degrees) {
      moveCamera(destinationAngle + degrees * TAU / 360, destinationScale);
    },
    zoom(factor) {
      moveCamera(destinationAngle, Math.max(0.65, Math.min(2.7, destinationScale * factor)));
    },
    reset() {
      const fullTurns = Math.round((angle - START_ANGLE) / TAU);
      moveCamera(START_ANGLE + fullTurns * TAU, 1);
    },
    destroy() {
      if (!alive) return;
      alive = false;
      cancelCamera();
      resize.disconnect();
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointercancel', pointerCancel);
      canvas.removeEventListener('click', pick);
      canvas.removeEventListener('webglcontextlost', contextLost);
      canvas.removeAttribute('data-renderer');
      if (!lost) {
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      }
    }
  };
}
