import * as LocalThree from './vendor/three/three.module.js';

const TAU = Math.PI * 2;
const sharedAssets = new WeakMap();

function resourceScope(three, root) {
  let cache = sharedAssets.get(three);
  if (!cache) {
    cache = new Map();
    sharedAssets.set(three, cache);
  }
  const owned = new Set();
  const leases = new Map();
  let disposed = false;
  return {
    get disposed() { return disposed; },
    own(resource) { owned.add(resource); return resource; },
    share(key, create) {
      if (leases.has(key)) return leases.get(key).asset;
      let entry = cache.get(key);
      if (!entry) {
        entry = {asset: create(), users: 0};
        cache.set(key, entry);
      }
      entry.users += 1;
      leases.set(key, entry);
      return entry.asset;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      root.clear();
      for (const resource of owned) resource.dispose();
      for (const [key, entry] of leases) {
        entry.users -= 1;
        if (entry.users === 0) {
          cache.delete(key);
          entry.asset.dispose();
        }
      }
      owned.clear();
      leases.clear();
    }
  };
}

/** Smooth radial glow/shadow DataTexture (offline + headless safe). */
function softDiscTexture(three, assets, sharpness = 2.4) {
  return assets.share(`soft-disc-${sharpness}`, () => {
    const side = 64;
    const pixels = new Uint8Array(side * side * 4);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const r = Math.hypot((x + 0.5) * 2 / side - 1, (y + 0.5) * 2 / side - 1);
        const alpha = Math.max(0, 1 - r * r) ** 2.2 * Math.exp(-sharpness * r * r);
        const off = (y * side + x) * 4;
        pixels[off] = pixels[off + 1] = pixels[off + 2] = 255;
        pixels[off + 3] = Math.round(255 * Math.min(1, alpha));
      }
    }
    const tex = new three.DataTexture(pixels, side, side, three.RGBAFormat);
    tex.magFilter = three.LinearFilter;
    tex.minFilter = three.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  });
}


function smoothOrbGeometry(three, assets) {
  return assets.share('orb', () => new three.SphereGeometry(1, 64, 40));
}

function halo(three, assets, color, size, opacity) {
  const material = assets.own(new three.SpriteMaterial({
    color, map: softDiscTexture(three, assets), transparent: true, opacity,
    depthWrite: false
  }));
  const sprite = new three.Sprite(material);
  sprite.scale.setScalar(size);
  sprite.renderOrder = -3;
  return sprite;
}

// 每个格点的 RG 分别存当前层和相邻层。一次线性采样后沿 z 插值，
// 多个星球共享同一张 128 KiB 的离线噪声图，不需要在每个像素重复做格点哈希。
function weatherField(three, assets) {
  return assets.share('weather-volume', () => {
    const size = 256, mask = size - 1;
    const data = new Uint8Array(size * size * 2);
    let seed = 3827;
    for (let i = 0; i < data.length; i += 2) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      data[i] = seed >>> 24;
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        data[2*(x+y*size)+1] = data[2*(((x+37)&mask)+((y+17)&mask)*size)];
      }
    }
    const texture = new three.DataTexture(data,size,size,three.RGFormat);
    texture.minFilter = texture.magFilter = three.LinearFilter;
    texture.wrapS = texture.wrapT = three.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  });
}

// 球体、环带共用观察空间主光源，变换到各自的局部坐标后计算遮蔽。
const solarVector = 'normalize(vec3(-.72,.67,.38))';
const surfaceVertex = `
  varying vec3 vLocal, vNormal, vView, vSun;
  varying vec2 vUv;
  void main() {
    vLocal = position;
    vNormal = normalMatrix * normal;
    vSun = normalize(${solarVector} * mat3(modelViewMatrix));
    vUv = uv;
    vec4 p = modelViewMatrix * vec4(position, 1.);
    vView = -p.xyz;
    gl_Position = projectionMatrix * p;
  }
`;

const planetFragment = `
  varying vec3 vLocal, vNormal, vView, vSun;
  uniform vec3 pigment, ice, shade;
  uniform sampler2D weather;
  uniform float night, seed, time, emphasis, ringed, alpha, climate, detail;
  float noise3(vec3 p) {
    vec3 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 uv=i.xy+vec2(37.,17.)*i.z+f.xy+.5;
    vec2 layers=texture2D(weather,uv/256.).rg;
    return mix(layers.x,layers.y,f.z);
  }
  float clouds(vec3 p) {
    float n=.56*noise3(p)+.28*noise3(p.zxy*2.07+3.9);
    if (detail<.5) return n+.08;
    return n+.12*noise3(p.yzx*4.17+9.2)+.04*noise3(p*8.3);
  }
  float ringShadow(vec3 p) {
    float t=-p.y/(abs(vSun.y)<.001 ? .001 : vSun.y);
    float r=length(p.xz+t*vSun.xz);
    float gap=1.-.62*(1.-smoothstep(.006,.04,abs(r-1.72)));
    return step(0.,t)*smoothstep(.01,.15,abs(vSun.y))*gap
      *smoothstep(1.21,1.32,r)*(1.-smoothstep(1.85,2.,r));
  }
  void main() {
    vec3 n=normalize(vNormal), v=normalize(vView), p=normalize(vLocal);
    vec3 light=${solarVector};
    float nl=dot(n,light);
    float facing=clamp(dot(n,v),0.,1.);
    float day=smoothstep(-.32,.84,nl);
    vec3 q=p*2.1+seed;
    float storm=clouds(q+vec3(time*.024,0.,0.));
    float lat=p.y+.36*(storm-.5)+.063*sin(4.*p.z+seed);
    float stratus=clouds(vec3(q.x,lat*8.5,q.z)+storm*1.4);
    float eddy=stratus+storm*.48-.74;
    float band=.5+.5*sin(lat*(13.+5.*sin(seed))+5.2*eddy+seed);
    float specWeight=.36;
    vec3 base;
    if (climate<.5) {
      // 细云丝穿插在涡旋云带之间，远处淡出高频成分。
      float w=lat*56.+16.*eddy;
      float filament=.5+.5*sin(w);
      band=mix(band,filament,.22*(1.-smoothstep(.65,2.4,fwidth(w))));
      base=mix(shade,pigment,.18+.82*band);
      base=mix(base,ice,.06+smoothstep(.4,.76,stratus)*(.18+.51*band));
      base+=ice*.28*smoothstep(.8,.99,filament)*smoothstep(.4,.75,storm)*detail;
    } else {
      // 海岸、浅滩和雪冠取自同一高度场，水面的镜面瓣比陆地更窄。
      float h=clouds(p*3.3+storm*1.83+seed);
      float land=smoothstep(.49,.54,h);
      float coast=smoothstep(.39,.52,h)*(1.-land);
      vec3 ocean=mix(shade,pigment,.28+.53*storm);
      vec3 shelf=mix(pigment,vec3(.18,.82,.89),.35);
      base=mix(ocean,shelf,coast);
      base=mix(base,mix(pigment,ice,.21+.52*stratus),land);
      float polar=smoothstep(.74,.99,abs(p.y)+.32*(storm-.5));
      float veil=smoothstep(.52,.77,stratus+.18*eddy);
      base=mix(base,ice,max(polar*.88,veil*.72));
      specWeight=mix(.98,.16,max(land,veil));
    }
    float eclipse=ringed*ringShadow(p);
    vec3 rgb=mix(shade*.32,base,mix(.21,.086,night)+day*.94);
    rgb+=pow(max(0.,dot(n,normalize(vec3(.76,-.5,-.35)))),2.)*pigment*.36;
    float spec=max(0.,dot(n,normalize(light+v)));
    rgb+=vec3(1.,.93,.9)*(specWeight*pow(spec,76.)+.17*pow(spec,12.));
    rgb+=vec3(.98,.92,1.)*.12*smoothstep(.56,.77,stratus)*day;
    rgb*=1.-.54*eclipse*day;
    vec3 scatter=mix(pigment,vec3(.19,.57,1.),.29);
    rgb+=scatter*(.04+.12*night)*pow(max(0.,1.-abs(nl)),5.);
    // 从背光的冷色薄雾到向阳一侧的窄暖光边。
    rgb+=scatter*(pow(1.-facing,2.5)*(.82+.36*emphasis)+.034*emphasis);
    rgb+=mix(ice,vec3(1.),.73)*pow(1.-facing,5.)*(.25+day*1.65);
    gl_FragColor=vec4(rgb,alpha);
    #include <colorspace_fragment>
  }
`;

// 环粒子按像素足迹淡出细纹，行星背光面在环上投下弧形半影。
const ringFragment = `
  varying vec2 vBand;
  varying vec3 vPoint, vSun;
  uniform vec3 pigment, ice;
  uniform float night, alpha, time, seed;
  void main(){
    float r=vBand.x, a=vBand.y;
    float edge=smoothstep(0.,.095,r)*(1.-smoothstep(.87,1.,r));
    float footprint=fwidth(r);
    float gap=smoothstep(.018,.049,abs(r-.67));
    float fine=1.-smoothstep(.011,.045,footprint);
    float grains=.065*sin(83.*r)+.042*sin(169.*r+seed);
    float dust=.56+.13*sin(28.*r)*(1.-smoothstep(.06,.18,footprint))+fine*grains;
    float ridge=1.-smoothstep(.0,.051,abs(r-.23));
    float outer=1.-smoothstep(.0,.033,abs(r-.905));
    float shine=.5+.5*cos(a*2.+.65);
    float penumbra=step(dot(vPoint,vSun),0.)*(1.-smoothstep(.88,1.09,length(cross(vPoint,vSun))));
    vec3 tint=mix(pigment,ice,.11+.5*shine+.27*ridge);
    float sweep=pow(.5+.5*cos(a+time*.28+seed),38.);
    tint+=vec3(.84,.9,1.)*(.48*pow(shine,8.)+.36*outer+.51*sweep)+night*.045;
    tint*=1.-.78*penumbra;
    float density=edge*dust*mix(.045,1.,gap)+.41*ridge+.34*outer;
    density=mix(density,edge*.57,smoothstep(.044,.20,footprint));
    gl_FragColor=vec4(tint,alpha*min(1.,density*(1.16-.13*night)));
    #include <colorspace_fragment>
  }
`;

function ringGeometry(three, assets) {
  return assets.share('dust-band', () => {
    const geometry = new three.RingGeometry(1.24, 1.96, 144);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, i < 145 ? 0 : 1, (i % 145) / 144 * TAU);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  });
}

// 连续三叶纽结。两条边缘反光与沿曲线行进的高光共享曲面 UV。
function createNucleus(three, assets) {
  const nucleus = new three.Group();
  const uniforms = {time: {value: 0}, night: {value: 0}};
  const ribbon = assets.own(new three.ShaderMaterial({
    uniforms, vertexShader: surfaceVertex,
    fragmentShader: `
      varying vec3 vNormal,vLocal,vView;
      varying vec2 vUv;
      uniform float time, night;
      void main() {
        vec3 n=normalize(vNormal),v=normalize(vView);
        vec3 r=reflect(-v,n);
        float rim=pow(1.-clamp(dot(n,v),0.,1.),2.6);
        float shift=smoothstep(-1.,1.,sin(vLocal.x*1.55+vLocal.z*1.2+time*.33));
        vec3 tint=mix(vec3(.32,.052,.86),vec3(.025,.67,.85),shift);
        float along=vUv.x*6.283185;
        float crossSection=cos(vUv.y*12.56637);
        float bevel=smoothstep(.74,.98,crossSection);
        float flow=pow(.5+.5*cos(along*3.-time*1.26),14.);
        vec3 rgb=tint*(.18+.69*(.5+.5*n.y)+.26*night);
        rgb+=vec3(.78,.74,1.)*pow(.5+.5*sin(r.y*5.+r.x*2.),5.)*.64;
        rgb+=vec3(.96,.48,.66)*smoothstep(.64,1.,-r.y)*.66;
        rgb+=vec3(.62,.85,1.)*rim+.16*tint*bevel;
        rgb+=mix(vec3(.93,.84,1.),vec3(1.,.66,.29),bevel)*flow*(.4+bevel);
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`
  }));
  const winding = assets.share('double-orbit', () => {
    const curve = new three.CatmullRomCurve3(Array.from({length: 160}, (_, i) => {
      const u = TAU*i/160, a = 1.05+.54*Math.cos(3*u);
      return new three.Vector3(a*Math.cos(2*u),a*Math.sin(2*u),.58*Math.sin(3*u));
    }), true);
    return new three.TubeGeometry(curve, 288, .151, 20, true);
  });
  const knot = new three.Mesh(winding, ribbon);
  const light = new three.Mesh(smoothOrbGeometry(three,assets), assets.own(new three.ShaderMaterial({
    uniforms, vertexShader:surfaceVertex,
    fragmentShader:`
      varying vec3 vNormal,vView;
      uniform float time;
      void main() {
        float edge=1.-clamp(dot(normalize(vNormal),normalize(vView)),0.,1.);
        vec3 rgb=mix(vec3(1.,.98,.86),vec3(1.,.38,.048),smoothstep(.08,.75,edge));
        rgb+=vec3(.4,.38,.28)*(.75+.25*sin(time*1.6))*pow(edge,4.);
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`
  })));
  light.scale.setScalar(.345);
  const shine = halo(three,assets,'#987bff',5.9,.58);
  const spark = halo(three,assets,'#ffdaa3',2.3,.62);
  spark.renderOrder = 2;
  spark.position.z = .28;
  // 极细的衍射光芒只出现在光核上，沿相机朝向，不随纽结翻转。
  const flare = new three.Mesh(assets.own(new three.PlaneGeometry(3.6,3.6)),assets.own(new three.ShaderMaterial({
    transparent:true, depthWrite:false, uniforms,
    vertexShader:surfaceVertex,
    fragmentShader:`
      varying vec2 vUv;
      uniform float time,night;
      void main(){
        vec2 d=abs(vUv*2.-1.);
        float width=max(.012,fwidth(d.y)*.65);
        float beam=exp(-d.y/width)*pow(1.-d.x,2.)+.55*exp(-d.x/width)*pow(1.-d.y,4.);
        gl_FragColor=vec4(1.,.94,.76,min(1.,beam*(.91+.28*night+.13*sin(time*1.6))));
        #include <colorspace_fragment>
      }`
  })));
  flare.renderOrder = 3;
  flare.position.z = .36;
  flare.rotation.z = -.22;
  nucleus.add(knot,shine,light,spark,flare);
  return {nucleus, uniforms, knot, shine};
}

// 在远景平面上用同一张小尺寸随机纹理合成星云，避免每帧生成纹理或加载图片。
function nebula(three, assets, lights) {
  const cloud = assets.share('cloud-field', () => {
    const pixels = new Uint8Array(128*128*4);
    let seed = 827;
    for (let i = 0; i < pixels.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels[i] = seed >>> 24;
    }
    const texture = new three.DataTexture(pixels,128,128);
    texture.minFilter = texture.magFilter = three.LinearFilter;
    texture.wrapS = texture.wrapT = three.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  });
  const plane = new three.Mesh(assets.own(new three.PlaneGeometry(2,2)),assets.own(new three.ShaderMaterial({
    uniforms: {...lights, field:{value:cloud}, horizon:{value:new three.Vector3()}},
    depthWrite:false, depthTest:false, transparent:true,
    vertexShader: `
      varying vec2 coords;
      void main() { coords=uv; gl_Position=vec4(position.xy,1.,1.); }
    `,
    fragmentShader: `
      uniform sampler2D field;
      uniform vec3 horizon;
      uniform float night, time;
      varying vec2 coords;
      void main() {
        vec2 p=coords-.5;
        vec2 q=vec2(p.x*horizon.z,p.y+.54*p.x)+horizon.xy;
        q+=vec2(.012*sin(time*.057),.009*sin(time*.084));
        vec2 warp=texture2D(field,q*.035).rg-.5;
        q+=warp*.12;
        float v=texture2D(field,q*.085).r*.48 + texture2D(field,q*.21).g*.26
              + texture2D(field,q*.46).b*.17 + texture2D(field,q*1.17).a*.09;
        float shape=exp(-16.*pow(abs(q.y+v*.31-.17),2.));
        float density=shape*smoothstep(.23,.84,v);
        vec3 sky=mix(vec3(.025,.18,.58),vec3(.32,.084,.66),smoothstep(-.46,.43,p.x+warp.y*.36));
        float veil=shape*smoothstep(.55,.92,v);
        sky+=veil*mix(vec3(.03,.23,.21),vec3(.2,.045,.11),smoothstep(-.16,.19,p.x));
        vec3 cloud=mix(mix(vec3(.65,.6,1.),vec3(.39,.84,.99),veil),sky,night);
        gl_FragColor=vec4(cloud,density*(.36+.12*night));
        #include <colorspace_fragment>
      }
    `
  })));
  plane.frustumCulled = false;
  plane.renderOrder = -6;
  return plane;
}

export function createCosmicEnvironment(THREE = LocalThree) {
  const group = new THREE.Group();
  const assets = resourceScope(THREE, group);
  const {nucleus: centerHub, knot, uniforms, shine} = createNucleus(THREE, assets);
  const sky = nebula(THREE,assets,uniforms);
  const horizon = sky.material.uniforms.horizon.value;
  group.add(sky,centerHub);
  centerHub.visible = false;
  // 星尘固定在相机远处的天球上，拉近时没有亮点穿过前景。
  const count = 5600;
  const positions = new Float32Array(count * 3), phases = new Float32Array(count);
  let seed = 409;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const a = rand() * TAU, y = rand()*2-1, r = Math.sqrt(1-y*y);
    positions.set([r*Math.cos(a),y,r*Math.sin(a)],i*3);
    phases[i] = rand();
  }
  const geo = assets.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(positions,3));
  geo.setAttribute('phase', new THREE.BufferAttribute(phases,1));
  const dust = new THREE.Points(geo,assets.own(new THREE.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader: `
      attribute float phase;
      varying float strength,glint;
      uniform float time;
      void main(){
        vec3 dir=mat3(viewMatrix)*position;
        vec4 p=projectionMatrix*vec4(dir,1.);
        gl_Position=p.xyww;
        glint=step(.96,phase);
        gl_PointSize=1.6+2.1*phase+glint*6.;
        strength=(.28+.7*phase)*(.78+.22*sin(phase*111.+time*.85));
      }`,
    fragmentShader: `
      varying float strength,glint;
      uniform float night;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float center=1.-smoothstep(.0,.93,length(p)*(1.+glint*1.65));
        float ray=glint*max(0.,1.-max(p.x,p.y))*exp(-min(p.x,p.y)*13.);
        vec3 color=mix(vec3(.32,.21,.89),vec3(.83,.9,1.),night);
        color=mix(color,vec3(1.,.75,.4),glint*.52*night);
        gl_FragColor=vec4(color,min(1.,center+ray)*strength*mix(.62,.97,night));
        #include <colorspace_fragment>
      }`
  })));
  dust.frustumCulled = false;
  dust.renderOrder = -5;
  group.add(dust);
  return {
    group, centerHub,
    setTheme(theme) {
      uniforms.night.value = theme === 'dark' ? 1 : 0;
      shine.material.opacity = theme === 'dark' ? .64 : .44;
    },
    update(t, reduce, visible, camera) {
      uniforms.time.value = reduce ? 0 : t;
      // 背景只取相机朝向，不跟随近景公转；竖屏收窄采样，星云保持柔和层次。
      const matrix = camera.matrixWorld.elements;
      horizon.set(-matrix[8]*.085, (.55-matrix[9])*.085, Math.min(2.2,Math.max(.78,camera.aspect)));
      centerHub.visible = visible;
      if (!visible) return;
      centerHub.quaternion.copy(camera.quaternion);
      knot.rotation.set(.33+.12*Math.sin(uniforms.time.value*.23), .17*Math.sin(uniforms.time.value*.3), .42+uniforms.time.value*.092);
    },
    dispose() { assets.dispose(); }
  };
}


/** 星轨的亮点与渐隐尾迹共用一圈顶点。 */
export function createOrbitalTrackRing(THREE = LocalThree, {radius, colorHex, isBelt = false, theme = 'light'}) {
  const object = new THREE.Group();
  const assets = resourceScope(THREE, object);
  const geo = assets.share('orbit', () => {
    const points = Array.from({length: 257}, (_,i) =>
      new THREE.Vector3(Math.cos(i*TAU/256),0,Math.sin(i*TAU/256)));
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    geometry.setAttribute('fraction',new THREE.Float32BufferAttribute(points.map((_,i) => i/256),1));
    return geometry;
  });
  const uniforms = {tint:{value:new THREE.Color(colorHex)}, alpha:{value:.5}};
  const line = new THREE.Line(geo,assets.own(new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, uniforms,
    vertexShader: `
      attribute float fraction;
      varying float along;
      void main() {
        along=fraction;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying float along;
      uniform vec3 tint;
      uniform float alpha;
      void main(){
        float tail=exp(-along*19.);
        gl_FragColor=vec4(tint+tail*.28,(.48+.52*tail)*alpha);
        #include <colorspace_fragment>
      }`
  })));
  line.scale.setScalar(radius);
  line.renderOrder = -2;
  const bead = new THREE.Mesh(assets.share('moon', () => new THREE.SphereGeometry(1,24,16)),
    assets.own(new THREE.MeshBasicMaterial({color:colorHex})));
  bead.position.x = radius;
  bead.scale.setScalar(.062);
  const glint = halo(THREE,assets,colorHex,.74,.55);
  glint.position.copy(bead.position);
  object.add(line, bead, glint);
  let opacity;
  function setTheme(nextTheme) {
    const dark = nextTheme === 'dark';
    opacity = dark ? .85 : .72;
    uniforms.alpha.value = opacity;
    bead.material.color.set(colorHex).lerp(new THREE.Color(0xffffff),dark ? .72 : .05);
  }
  setTheme(theme);
  return {
    object, setTheme,
    update(t, reduce, fade = 1) {
      uniforms.alpha.value = opacity*fade;
      glint.material.opacity = .55*fade;
      bead.scale.setScalar(.062*fade);
      object.rotation.y = .38 + (reduce ? 0 : t*(isBelt ? .16 : .21));
    },
    dispose() { assets.dispose(); }
  };
}

export function createTopicIslandMesh(THREE = LocalThree, {
  color, cardCount = 0, isUnclassified = false, isPreview = false, theme = 'light', variant = 0
}) {
  const root = new THREE.Group();
  const assets = resourceScope(THREE, root);
  const pigment = new THREE.Color(color);
  const ice = pigment.clone().lerp(new THREE.Color(isUnclassified ? '#d3dbff' : '#fff8eb'),.52);
  const shade = pigment.clone().multiplyScalar(.115).add(new THREE.Color('#190d43'));
  const ringed = variant % 3 !== 1 || isPreview;
  const uniforms = {
    weather:{value:weatherField(THREE,assets)}, detail:{value:1},
    climate:{value:Number(!ringed || variant%5===3)},
    pigment:{value:pigment}, ice:{value:ice}, shade:{value:shade},
    night:{value:0}, seed:{value:1.84*variant+.2}, time:{value:0},
    emphasis:{value:0}, ringed:{value:Number(ringed)}, alpha:{value:1}
  };
  const system = new THREE.Group();
  const axis = new THREE.Group();
  const tilt = [.39,-.32,-.5,.52,-.28][variant % 5];
  axis.rotation.set(-.13 + .09*(variant%3),0,tilt);
  system.add(axis);
  root.add(system);
  const orb = new THREE.Mesh(smoothOrbGeometry(THREE, assets),assets.own(new THREE.ShaderMaterial({
    uniforms, vertexShader:surfaceVertex, fragmentShader:planetFragment,
    transparent:true, depthWrite:true
  })));
  orb.renderOrder = -1;
  axis.add(orb);
  const shine = halo(THREE,assets,pigment,5.4,.37);
  system.add(shine);
  if (ringed) {
    const ring = new THREE.Mesh(ringGeometry(THREE,assets),assets.own(new THREE.ShaderMaterial({
      uniforms, side:THREE.DoubleSide, transparent:true, depthWrite:false, forceSinglePass:true,
      vertexShader: `
        varying vec2 vBand;
        varying vec3 vPoint, vSun;
        void main() {
          vBand=uv;
          vPoint=position;
          vSun=normalize(${solarVector} * mat3(modelViewMatrix));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:ringFragment
    })));
    axis.add(ring);
  }
  // 小卫星只表示规模，精确数量由主题名牌提供，避免大组形成一圈刻度。
  const count = Math.min(3, Math.ceil(Math.sqrt(cardCount / 3)));
  const matrix = new THREE.Matrix4();
  const moons = assets.own(new THREE.InstancedMesh(
    assets.share('moon', () => new THREE.SphereGeometry(1,24,16)),
    assets.own(new THREE.MeshStandardMaterial({
      color:ice, emissive:pigment, roughness:.36, transparent:true
    })), count));
  moons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  moons.frustumCulled = false;
  axis.add(moons);
  let highlighted = false, dimmed = false, lastTime;
  function setTheme(nextTheme) {
    const dark = nextTheme === 'dark';
    uniforms.night.value = Number(dark);
    moons.material.emissiveIntensity = dark ? .52 : .11;
  }
  setTheme(theme);
  return {
    root, setTheme, ringed,
    setVisualState({dimmed: dim, focused, hovered, compact, distant}) {
      highlighted = focused || hovered;
      uniforms.detail.value = Number(highlighted || !distant);
      dimmed = dim;
      root.visible = !(compact && dim);
    },
    update(t, reduce, phase = 0) {
      if (assets.disposed || !root.visible) return;
      const dt = Math.min(.1, t - (lastTime ?? t));
      lastTime = t;
      const blend = reduce ? 1 : 1 - Math.exp(-dt*9);
      const time = reduce ? 0 : t;
      uniforms.time.value = time;
      uniforms.emphasis.value += (Number(highlighted)-uniforms.emphasis.value)*blend;
      uniforms.alpha.value += ((dimmed ? .12 : 1)-uniforms.alpha.value)*blend;
      const pulse = isPreview ? .12*Math.cos(time*1.8) : 0;
      shine.material.opacity = (.29+.23*uniforms.night.value+.16*uniforms.emphasis.value+pulse)*uniforms.alpha.value;
      system.position.y = reduce ? 0 : .038*Math.sin(time*1.15+phase);
      system.scale.setScalar(1+.045*uniforms.emphasis.value);
      orb.rotation.y = phase + time*(.061+.009*(variant%3));
      moons.material.opacity = uniforms.alpha.value;
      for (let i = 0; i < count; i++) {
        const a = phase+i*TAU/count+time*(.28+i*.035);
        const size = .115-.024*i, r = (ringed ? 2.17 : 1.57)+.16*i;
        matrix.makeScale(size,size,size).setPosition(Math.cos(a)*r,.18*Math.sin(2*a),Math.sin(a)*r);
        moons.setMatrixAt(i,matrix);
      }
      moons.instanceMatrix.needsUpdate = true;
    },
    dispose() { assets.dispose(); }
  };
}

/** Silky Bézier arc connecting floating planet core to each card, adapting cleanly to light/dark themes. */
export function createLightTetherMesh(THREE = LocalThree, {colorHex, dashed = false, theme = 'light'}) {
  const group = new THREE.Group();
  const assets = resourceScope(THREE, group);
  const segs = 24;
  const positions = new Float32Array((segs + 1) * 3);
  const geo = assets.own(new THREE.BufferGeometry());
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);

  const distances = dashed ? new THREE.BufferAttribute(new Float32Array(segs+1),1).setUsage(THREE.DynamicDrawUsage) : null;
  if (distances) geo.setAttribute('lineDistance', distances);
  const tint = new THREE.Color(colorHex);
  const mat = assets.own(dashed
    ? new THREE.LineDashedMaterial({color: tint, transparent: true, opacity: 0.65, dashSize: 0.2, gapSize: 0.14, depthWrite: false})
    : new THREE.LineBasicMaterial({color: tint, transparent: true, opacity: 0.44, depthWrite: false}));
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;

  const pulseMat = assets.own(new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: tint,
    emissiveIntensity: 0.65,
    roughness: 0.16,
    metalness: 0.1,
    transparent: true,
    opacity: 0.94
  }));
  const pulseOrb = new THREE.Mesh(assets.share('moon', () => new THREE.SphereGeometry(1,24,16)), pulseMat);
  pulseOrb.scale.setScalar(0.068);
  group.add(line, pulseOrb);
  group.visible = false;

  let isDark = theme === 'dark';
  const curve = new THREE.QuadraticBezierCurve3();
  const tmpPt = new THREE.Vector3(), previous = new THREE.Vector3();

  function setTheme(nextTheme) {
    isDark = nextTheme === 'dark';
    pulseMat.emissiveIntensity = isDark ? 0.95 : 0.55;
  }

  return {
    group,
    setTheme,
    update(fromPos, toPos, phase, {dimmed = false, isPreview = false, reduce = false} = {}) {
      if (assets.disposed) return;
      group.visible = fromPos.distanceToSquared(toPos) > 0.00001;
      if (!group.visible) return;
      curve.v0.copy(fromPos);
      curve.v2.copy(toPos);
      curve.v1.set(
        (fromPos.x + toPos.x) * 0.5,
        Math.min(fromPos.y, toPos.y) + Math.abs(fromPos.y - toPos.y) * 0.24 - 0.28,
        (fromPos.z + toPos.z) * 0.5
      );
      for (let i = 0; i <= segs; i++) {
        curve.getPoint(i / segs, tmpPt);
        tmpPt.toArray(positions, i * 3);
        if (distances) {
          if (i) distances.setX(i, distances.getX(i-1)+previous.distanceTo(tmpPt));
          previous.copy(tmpPt);
        }
      }
      posAttr.needsUpdate = true;
      if (distances) distances.needsUpdate = true;
      mat.opacity = dimmed ? 0.08 : (isPreview ? 0.49 : (isDark ? 0.29 : 0.24));
      pulseOrb.visible = !dimmed && !reduce;
      if (pulseOrb.visible) {
        const p = THREE.MathUtils.clamp(phase, 0, 1);
        curve.getPoint(p, pulseOrb.position);
      }
    },
    dispose() { assets.dispose(); }
  };
}
