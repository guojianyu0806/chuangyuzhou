// 动态银河的引力连线与 DDL 标记。所有尺寸使用星球的局部坐标。
const TAU = Math.PI * 2;

const surfaceVertex = /* glsl */`
  varying vec2 vUv;
  varying vec3 vNormal, vView;
  void main() {
    vec4 point = modelViewMatrix * vec4(position, 1.0);
    vUv = uv;
    vNormal = normalMatrix * normal;
    vView = -point.xyz;
    gl_Position = projectionMatrix * point;
  }
`;

function createEffects(THREE, colorHex) {
  const resources = [];
  const luminousMaterials = [];
  const tint = { value: new THREE.Color(colorHex) };
  const night = { value: 0 };
  const time = { value: 0 };
  const own = resource => {
    resources.push(resource);
    return resource;
  };

  function material(fragmentShader, {
    vertexShader = surfaceVertex, uniforms = {}, solid = false
  } = {}) {
    const result = own(new THREE.ShaderMaterial({
      uniforms: { tint, night, time, ...uniforms },
      vertexShader,
      fragmentShader,
      transparent: !solid,
      depthWrite: solid,
      toneMapped: false
    }));
    if (!solid) luminousMaterials.push(result);
    return result;
  }

  function setTheme(theme) {
    night.value = Number(theme === 'dark');
    const blending = night.value ? THREE.AdditiveBlending : THREE.NormalBlending;
    for (const glow of luminousMaterials) glow.blending = blending;
  }

  function dispose() {
    for (const resource of resources) resource.dispose();
    resources.length = 0;
    luminousMaterials.length = 0;
  }

  return { own, material, time, setTheme, dispose };
}

// 相邻截面共用顶点。管面和丝带都使用索引三角形。
function stripIndices(sections, columns) {
  const indices = new Uint16Array(sections * (columns - 1) * 6);
  let cursor = 0;
  for (let row = 0; row < sections; row++) {
    for (let col = 0; col < columns - 1; col++) {
      const a = row * columns + col;
      const b = a + columns;
      indices[cursor++] = a;
      indices[cursor++] = b;
      indices[cursor++] = a + 1;
      indices[cursor++] = b;
      indices[cursor++] = b + 1;
      indices[cursor++] = a + 1;
    }
  }
  return indices;
}

function createHalo(THREE, effects, size, strength, core = 0) {
  const alpha = { value: strength };
  const mesh = new THREE.Mesh(effects.own(new THREE.PlaneGeometry(size, size)), effects.material(/* glsl */`
    uniform vec3 tint;
    uniform float night, strength, core;
    varying vec2 vUv;
    void main() {
      float r = length(vUv * 2.0 - 1.0);
      float veil = exp(-5.5 * r * r) * (1.0 - smoothstep(.63, 1.0, r));
      float point = core * (1.0 - smoothstep(.16, .38, r));
      vec3 shade = mix(tint * .72, tint, night);
      vec3 color = mix(shade, vec3(1.0, .94, .78), point * .88 + veil * .08);
      gl_FragColor = vec4(color, strength * max(veil * mix(.47, .67, night), point));
      #include <colorspace_fragment>
    }
  `, {
    uniforms: { strength: alpha, core: { value: core } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        center.xy += position.xy * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * center;
      }
    `
  }));
  mesh.renderOrder = 3;
  return { mesh, alpha };
}

export function createGravityArcMesh(THREE, colorHex, theme = 'light') {
  const root = new THREE.Group();
  root.visible = false;
  const effects = createEffects(THREE, colorHex);
  const sections = 56;
  const sides = 10;
  const columns = sides + 1;
  const positions = new Float32Array((sections + 1) * columns * 3);
  const normals = new Float32Array(positions.length);
  const distances = new Float32Array(positions.length / 3);
  const centers = new Float32Array((sections + 1) * 3);
  const accumulated = new Float32Array(sections + 1);
  const radialCos = new Float32Array(columns);
  const radialSin = new Float32Array(columns);
  for (let side = 0; side < columns; side++) {
    radialCos[side] = Math.cos(TAU * side / sides);
    radialSin[side] = Math.sin(TAU * side / sides);
  }

  const geometry = effects.own(new THREE.BufferGeometry());
  const position = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage);
  const distance = new THREE.BufferAttribute(distances, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('aDistance', distance);
  geometry.setIndex(new THREE.BufferAttribute(stripIndices(sections, columns), 1));

  const strength = { value: 0 };
  const pathLength = { value: 0 };
  const head = { value: 0 };
  const halo = createHalo(THREE, effects, .35, 0, 1);
  const tube = new THREE.Mesh(geometry, effects.material(/* glsl */`
    uniform vec3 tint;
    uniform float night, strength, pathLength, head;
    varying float vDistance;
    varying vec3 vNormal, vView;
    void main() {
      float facing = max(0.0, dot(normalize(vNormal), normalize(vView)));
      float ends = smoothstep(0.0, .24, min(vDistance, pathLength - vDistance));
      float behind = head - vDistance;
      float signal = exp(-max(0.0, behind) * 3.8)
        * smoothstep(-.10, .02, behind)
        * (1.0 - smoothstep(.7, 1.45, behind));
      float edge = smoothstep(.03, .84, facing);
      vec3 pigment = mix(tint * .70, tint, night);
      vec3 color = mix(pigment, vec3(.97, .93, 1.0), edge * .21 + signal * .48);
      gl_FragColor = vec4(color, ends * edge * strength * mix(.79, 1.0, night) * (.49 + .51 * signal));
      #include <colorspace_fragment>
    }
  `, {
    uniforms: { strength, pathLength, head },
    vertexShader: /* glsl */`
      attribute float aDistance;
      varying float vDistance;
      varying vec3 vNormal, vView;
      void main() {
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        vDistance = aDistance;
        vNormal = normalMatrix * normal;
        vView = -point.xyz;
        gl_Position = projectionMatrix * point;
      }
    `
  }));
  tube.frustumCulled = false;
  tube.renderOrder = 1;
  root.add(tube, halo.mesh);
  effects.setTheme(theme);

  const tangent = new THREE.Vector3();
  const across = new THREE.Vector3();
  const vertical = new THREE.Vector3();
  const direction = new THREE.Vector3();
  // 静止端点及静态帧可以直接复用上一帧的几何。
  const lastStart = new THREE.Vector3(Infinity, Infinity, Infinity);
  const lastEnd = new THREE.Vector3(Infinity, Infinity, Infinity);
  let radius = 0;

  function sweep(start, end, width) {
    direction.subVectors(end, start);
    const span = direction.length();
    const horizontal = Math.hypot(direction.x, direction.z);
    const lift = Math.min(Math.max(1.6, span * .26), horizontal * 3);
    across.set(-direction.z, 0, direction.x);
    if (horizontal === 0) across.set(1, 0, 0);
    across.normalize();

    let length = 0;
    for (let row = 0; row <= sections; row++) {
      const u = row / sections;
      const cx = start.x + direction.x * u;
      const cy = start.y + direction.y * u + 2 * lift * u * (1 - u);
      const cz = start.z + direction.z * u;
      const point = row * 3;
      if (row > 0) length += Math.hypot(cx - centers[point - 3], cy - centers[point - 2], cz - centers[point - 1]);
      centers[point] = cx;
      centers[point + 1] = cy;
      centers[point + 2] = cz;
      accumulated[row] = length;

      tangent.set(direction.x, direction.y + 2 * lift * (1 - 2 * u), direction.z).normalize();
      vertical.crossVectors(across, tangent);
      const thickness = width * (.42 + .58 * Math.sin(Math.PI * u) ** .55);
      for (let side = 0; side < columns; side++) {
        const cosine = radialCos[side], sine = radialSin[side];
        const nx = across.x * cosine + vertical.x * sine;
        const ny = across.y * cosine + vertical.y * sine;
        const nz = across.z * cosine + vertical.z * sine;
        const vertex = row * columns + side;
        position.setXYZ(vertex, cx + nx * thickness, cy + ny * thickness, cz + nz * thickness);
        normal.setXYZ(vertex, nx, ny, nz);
        distances[vertex] = length;
      }
    }
    pathLength.value = accumulated[sections];
    position.needsUpdate = normal.needsUpdate = distance.needsUpdate = true;
  }

  return {
    root,
    setTheme: effects.setTheme,
    update(start, end, t, options = undefined) {
      const highlighted = options?.highlighted;
      const dimmed = options?.dimmed;
      const reduce = options?.reduce;
      root.visible = start.distanceToSquared(end) > .000001;
      if (!root.visible) return;

      const width = highlighted ? .064 : .049;
      if (width !== radius || !start.equals(lastStart) || !end.equals(lastEnd)) {
        sweep(start, end, width);
        lastStart.copy(start);
        lastEnd.copy(end);
        radius = width;
      }

      const length = pathLength.value;
      // 按累计弧长移动，越过终点后给尾晕留出退场距离。
      const travel = reduce ? length * .5 : THREE.MathUtils.euclideanModulo(t * 5.4, length + 1.45);
      head.value = travel;
      strength.value = dimmed ? .19 : highlighted ? 1 : .73;
      const beadDistance = Math.min(length, travel);
      let row = 1;
      while (row < sections && accumulated[row] < beadDistance) row++;
      const from = accumulated[row - 1];
      const blend = (beadDistance - from) / (accumulated[row] - from);
      const a = (row - 1) * 3, b = row * 3;
      halo.mesh.position.set(
        THREE.MathUtils.lerp(centers[a], centers[b], blend),
        THREE.MathUtils.lerp(centers[a + 1], centers[b + 1], blend),
        THREE.MathUtils.lerp(centers[a + 2], centers[b + 2], blend)
      );
      halo.mesh.scale.setScalar(highlighted ? 1.16 : .88);
      halo.alpha.value = (dimmed ? .13 : .94)
        * THREE.MathUtils.smoothstep(travel, 0, .28)
        * (1 - THREE.MathUtils.smoothstep(travel, length - .28, length));
    },
    dispose: effects.dispose
  };
}

function createGemMaterial(effects) {
  return effects.material(/* glsl */`
    uniform vec3 tint;
    uniform float night;
    varying vec3 vNormal, vView;
    void main() {
      vec3 normal = normalize(vNormal);
      vec3 view = normalize(vView);
      vec3 key = normalize(vec3(-.53, .71, .57));
      float lit = max(0.0, dot(normal, key));
      float spec = pow(max(0.0, dot(normal, normalize(key + view))), 24.0);
      float rim = pow(1.0 - max(0.0, dot(normal, view)), 2.5);
      vec3 gold = vec3(1.0, .85, .57);
      vec3 color = tint * (.30 + .54 * lit + .24 * night);
      color += gold * (.15 * lit + .67 * spec + (.24 + .19 * night) * rim);
      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
    }
  `, { solid: true });
}

function createBeacon(THREE, effects, gemMaterial) {
  const group = new THREE.Group();
  const gold = effects.material(/* glsl */`
    uniform vec3 tint;
    uniform float night;
    varying vec3 vNormal, vView;
    void main() {
      float facing = abs(dot(normalize(vNormal), normalize(vView)));
      vec3 color = mix(tint * .73, vec3(1.0, .87, .57), .25 + .46 * facing + .15 * night);
      gl_FragColor = vec4(color, (.31 + .63 * facing) * mix(.87, 1.0, night));
      #include <colorspace_fragment>
    }
  `);
  for (const radius of [.105, .165]) {
    const geometry = effects.own(new THREE.TorusGeometry(radius, .011, 8, 48));
    const ring = new THREE.Mesh(geometry, gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.012;
    ring.renderOrder = 1;
    group.add(ring);
  }

  const pillarFragment = /* glsl */`
    uniform vec3 tint;
    uniform float night, time, layer;
    varying vec2 vUv;
    varying vec3 vNormal, vView;
    void main() {
      float altitude = vUv.y;
      float facing = abs(dot(normalize(vNormal), normalize(vView)));
      float fresnel = 1.0 - facing;
      float profile = pow(1.0 - fresnel, 1.45);
      float envelope = smoothstep(0.0, .13, altitude)
        * (1.0 - smoothstep(.24, 1.0, altitude));
      float drift = .91 + .09 * cos(altitude * 11.0 - time * 1.7);
      vec3 color = mix(tint * mix(.71, 1.0, night), vec3(1.0, .91, .69), .17 + .35 * layer);
      gl_FragColor = vec4(color, profile * envelope * drift * mix(.33, .58, layer) * mix(.75, 1.0, night));
      #include <colorspace_fragment>
    }
  `;
  for (const [radius, layer] of [[.155, 0], [.074, 1]]) {
    const material = effects.material(pillarFragment, { uniforms: { layer: { value: layer } } });
    const cylinder = effects.own(new THREE.CylinderGeometry(radius * .31, radius, .65, 32, 1, true));
    const mesh = new THREE.Mesh(cylinder, material);
    mesh.position.y = 1.344;
    mesh.renderOrder = 1 + layer;
    group.add(mesh);
  }

  const crown = new THREE.Group();
  const gem = new THREE.Mesh(effects.own(new THREE.OctahedronGeometry(.109)), gemMaterial);
  gem.scale.y = 1.24;
  const ring = new THREE.Mesh(effects.own(new THREE.TorusGeometry(.157, .008, 8, 48)), gold);
  ring.rotation.set(1.13, -.28, .29);
  ring.renderOrder = 2;
  const halo = createHalo(THREE, effects, .28, .52);
  crown.add(gem, ring, halo.mesh);
  group.add(crown);
  return { group, crown, gem };
}

function createCountdown(THREE, effects, gemMaterial, remaining) {
  const group = new THREE.Group();
  group.rotation.set(.36, .08, .22);
  const radius = 1.31;
  const sections = 144;
  const vertices = new Float32Array((sections + 1) * 6);
  const uvs = new Float32Array((sections + 1) * 4);
  for (let row = 0; row <= sections; row++) {
    const turn = row / sections;
    const x = Math.cos(turn * TAU), z = Math.sin(turn * TAU);
    for (let side = 0; side < 2; side++) {
      const edge = radius + (side ? .067 : -.017);
      const vertex = row * 2 + side;
      vertices[vertex * 3] = x * edge;
      vertices[vertex * 3 + 2] = z * edge;
      uvs[vertex * 2] = turn;
      uvs[vertex * 2 + 1] = side;
    }
  }
  const dialGeometry = effects.own(new THREE.BufferGeometry());
  dialGeometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  dialGeometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  dialGeometry.setIndex(new THREE.BufferAttribute(stripIndices(sections, 2), 1));
  const dialMaterial = effects.material(/* glsl */`
    uniform vec3 tint;
    uniform float night;
    varying vec2 vUv;
    void main() {
      float sector = vUv.x * 48.0 + .5;
      float mark = abs(fract(sector) - .5);
      float aa = max(fwidth(sector) * .64, .02);
      float major = 1.0 - step(.5, mod(floor(sector), 4.0));
      float tick = (1.0 - smoothstep(.095, .095 + aa, mark))
        * (1.0 - smoothstep(mix(.58, .89, major), mix(.70, 1.0, major), vUv.y))
        * smoothstep(.10, .23, vUv.y);
      float baseline = 1.0 - smoothstep(.05, .17, abs(vUv.y - .21));
      vec3 color = mix(tint * mix(.62, .96, night), vec3(1.0, .86, .58), major * tick * .43);
      gl_FragColor = vec4(color, max(baseline * .38, tick * (.48 + .20 * major)));
      #include <colorspace_fragment>
    }
  `);
  dialMaterial.side = THREE.DoubleSide;
  dialMaterial.forceSinglePass = true;
  const dial = new THREE.Mesh(dialGeometry, dialMaterial);
  group.add(dial);

  const span = remaining * TAU;
  if (span > 0) {
    const progressMaterial = effects.material(/* glsl */`
      uniform vec3 tint;
      uniform float night;
      varying vec2 vUv;
      varying vec3 vNormal, vView;
      void main() {
        float facing = max(0.0, dot(normalize(vNormal), normalize(vView)));
        float sheen = smoothstep(.16, .99, facing);
        vec3 color = mix(tint * mix(.64, 1.0, night), vec3(1.0, .89, .64),
          .12 + .44 * sheen + .18 * vUv.x);
        gl_FragColor = vec4(color, mix(.68, 1.0, sheen));
        #include <colorspace_fragment>
      }
    `);
    const progressGeometry = effects.own(new THREE.TorusGeometry(
      radius, .024, 10, Math.max(6, Math.ceil(sections * remaining)), span
    ));
    const progress = new THREE.Mesh(progressGeometry, progressMaterial);
    progress.rotation.x = Math.PI / 2;
    progress.position.y = .023;
    progress.renderOrder = 1;
    group.add(progress);
  }

  const cursor = new THREE.Mesh(effects.own(new THREE.IcosahedronGeometry(.068, 0)), gemMaterial);
  cursor.position.set(radius * Math.cos(span), .023, radius * Math.sin(span));
  const halo = createHalo(THREE, effects, .29, .59);
  cursor.add(halo.mesh);
  group.add(cursor);
  return { group, cursor, halo };
}

function createComet(THREE, effects, gemMaterial) {
  const group = new THREE.Group();
  group.rotation.set(.39, 0, -.28);
  const orbit = new THREE.Group();
  const radius = 1.34;
  const sections = 36;
  const positions = new Float32Array((sections + 1) * 6);
  const tangents = new Float32Array(positions.length);
  const uvs = new Float32Array((sections + 1) * 4);

  // 尾迹在彗星局部空间预生成。公转只旋转整个轨道节点。
  for (let row = 0; row <= sections; row++) {
    const along = row / sections;
    const angle = -along * 1.36;
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    for (let side = 0; side < 2; side++) {
      const point = row * 2 + side;
      positions[point * 3] = radius * cosine;
      positions[point * 3 + 2] = radius * sine;
      tangents[point * 3] = -sine;
      tangents[point * 3 + 2] = cosine;
      uvs[point * 2] = along;
      uvs[point * 2 + 1] = side;
    }
  }
  const geometry = effects.own(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(stripIndices(sections, 2), 1));

  const dust = effects.material(/* glsl */`
    uniform vec3 tint;
    uniform float night, time;
    varying vec2 vUv;
    float grain(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    void main() {
      float crossSection = abs(vUv.y * 2.0 - 1.0);
      float envelope = pow(1.0 - vUv.x, 1.9);
      float veil = (1.0 - smoothstep(.17, 1.0, crossSection)) * envelope;
      vec2 cell = vUv * vec2(36.0, 5.0);
      float seed = grain(floor(cell));
      vec2 offset = vec2(seed - .5, grain(floor(cell) + 19.0) - .5) * .52;
      float speck = length(fract(cell) - .5 - offset);
      float sparkle = (1.0 - smoothstep(.06, .18, speck))
        * (.71 + .29 * sin(time * 2.5 + seed * 37.0))
        * (1.0 - smoothstep(.35, 1.0, length(fwidth(cell))));
      float filament = pow(max(0.0, 1.0 - crossSection), 4.0);
      vec3 pigment = mix(tint * .68, tint, night);
      vec3 color = mix(pigment, vec3(1.0, .92, .71), .46 * filament + .42 * sparkle);
      gl_FragColor = vec4(color, veil * (.49 + .30 * filament + .20 * sparkle) * mix(.86, 1.0, night));
      #include <colorspace_fragment>
    }
  `, {
    vertexShader: /* glsl */`
      attribute vec3 aTangent;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        vec2 direction = (modelViewMatrix * vec4(aTangent, 0.0)).xy;
        float projected = length(direction);
        vec2 across = vec2(-direction.y, direction.x) / max(projected, .0001);
        float halfWidth = .094 * pow(1.0 - uv.x, .79);
        point.xy += across * (2.0 * uv.y - 1.0) * halfWidth * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * point;
      }
    `
  });
  dust.side = THREE.DoubleSide;
  dust.forceSinglePass = true;
  const tail = new THREE.Mesh(geometry, dust);
  tail.frustumCulled = false;
  tail.renderOrder = 1;
  orbit.add(tail);

  const head = new THREE.Mesh(effects.own(new THREE.SphereGeometry(.064, 20, 12)), gemMaterial);
  head.position.x = radius;
  const halo = createHalo(THREE, effects, .34, .83, .84);
  halo.mesh.position.z = .025;
  head.add(halo.mesh);
  orbit.add(head);
  group.add(orbit);
  return { group, orbit };
}

export function createDdlVisualizerMesh(THREE, { colorHex = 0xf59e0b, urgencyRatio = 0.7, theme = 'light' } = {}) {
  const root = new THREE.Group();
  root.visible = false;
  const effects = createEffects(THREE, colorHex);
  const urgency = Number.isFinite(urgencyRatio) ? THREE.MathUtils.clamp(urgencyRatio, 0, 1) : .7;
  const gemMaterial = createGemMaterial(effects);
  const beacon = createBeacon(THREE, effects, gemMaterial);
  const countdown = createCountdown(THREE, effects, gemMaterial, 1 - urgency);
  const comet = createComet(THREE, effects, gemMaterial);
  root.add(beacon.group, countdown.group, comet.group);
  effects.setTheme(theme);

  return {
    root,
    group: root,
    setTheme: effects.setTheme,
    update(t, style = 'beacon', visible = true, reduce = false) {
      beacon.group.visible = style === 'beacon';
      countdown.group.visible = style === 'arc';
      comet.group.visible = style === 'comet';
      root.visible = visible && (beacon.group.visible || countdown.group.visible || comet.group.visible);
      if (!root.visible) return;

      const time = reduce ? 0 : t;
      effects.time.value = time;
      if (beacon.group.visible) {
        beacon.crown.position.y = 1.65 + .049 * Math.sin(time * 1.85);
        beacon.crown.rotation.y = time * .65;
        beacon.gem.rotation.y = time * .72;
      } else if (countdown.group.visible) {
        const breath = Math.sin(time * 2.8);
        countdown.cursor.rotation.y = time * .83;
        countdown.halo.mesh.scale.setScalar(1 + .10 * breath);
        countdown.halo.alpha.value = .57 + .09 * breath;
      } else {
        comet.orbit.rotation.y = -time * (1.08 + .69 * urgency);
      }
    },
    dispose: effects.dispose
  };
}
