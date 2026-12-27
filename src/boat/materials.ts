/**
 * Matériaux du voilier. Coque blanche classique de First 265, antifouling bleu
 * marine, liserés bleus, voiles Dacron blanc cassé avec bande anti-UV bleue sur le génois.
 */
import * as THREE from 'three';

/** Coque : la peinture dépend de la hauteur dans le repère du bateau (elle gîte avec lui). */
export function hullMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.35, metalness: 0.0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float band;\nvarying float vBand;\nvarying float vHeight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBand = band;\nvHeight = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBand;\nvarying float vHeight;')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `vec3 hullCol = diffuse;
        if (vHeight < 0.04) hullCol = vec3(0.07, 0.10, 0.17);           // antifouling
        else if (vHeight < 0.10) hullCol = vec3(0.05, 0.20, 0.45);      // ligne de flottaison
        else if (vBand > -0.17 && vBand < -0.12) hullCol = vec3(0.05, 0.20, 0.45); // liseré de tonture
        vec4 diffuseColor = vec4( hullCol, opacity );`,
      );
  };
  m.customProgramCacheKey = () => 'simulboat-hull';
  return m;
}

/**
 * Toile de voile : coutures horizontales discrètes ; `uvStrip` ajoute la bande
 * anti-UV bleue (chute et bordure) des génois sur enrouleur.
 */
export function sailMaterial(uvStrip: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xf7f5ee, roughness: 0.85, side: THREE.DoubleSide });
  const uStrip = { value: uvStrip ? 1 : 0 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStrip = uStrip;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sailuv;\nvarying vec2 vSailUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSailUv = sailuv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSailUv;\nuniform float uStrip;')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `vec3 sailCol = diffuse;
        float seam = abs(fract(vSailUv.y * 9.0) - 0.5);
        if (seam > 0.485) sailCol *= 0.88;
        if (uStrip > 0.5 && (vSailUv.x > 0.94 || vSailUv.y < 0.03)) sailCol = vec3(0.06, 0.16, 0.38);
        vec4 diffuseColor = vec4( sailCol, opacity );`,
      );
  };
  m.customProgramCacheKey = () => 'simulboat-sail';
  return m;
}

/**
 * Toile de spi (nylon léger), coupe tri-radiale. Quatre décors proposés à fab, un seul sera gardé :
 * 0 = jaune fluo et noir, 1 = anthracite et orange, 2 = turquoise, marine et citron, 3 = noir, magenta et orange.
 * Un peu de lumière propre imite la toile fine éclairée par derrière.
 */
export function spinnakerMaterial(design = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDesign = { value: design };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sailuv;\nvarying vec2 vSailUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSailUv = sailuv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSailUv;\nuniform float uDesign;\nvec3 spiColor;')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `float v = vSailUv.y;
        // Repère à plat de la toile : x en travers (0 = milieu), y en hauteur, même échelle.
        vec2 q = vec2((vSailUv.x - 0.5) * 0.66 * pow(max(1.0 - v, 0.0), 0.55) * (1.0 + 0.9 * v), v);
        #define EDGE(d) smoothstep(-fwidth(d), fwidth(d), d)
        vec3 black = vec3(0.012, 0.014, 0.02), white = vec3(0.92);
        if (uDesign < 0.5) {
          vec3 y = vec3(0.80, 0.90, 0.01);
          float d = q.y - 0.42 - 1.0 * q.x;
          spiColor = mix(y, black, EDGE(d) * (1.0 - EDGE(d - 0.20)));
          spiColor = mix(spiColor, black, EDGE(d - 0.25) * (1.0 - EDGE(d - 0.29)));
        } else if (uDesign < 1.5) {
          vec3 o = vec3(0.95, 0.17, 0.005);
          float r = q.y - 0.50 + 0.9 * abs(q.x);
          float ray = 0.25 - abs(fract(vSailUv.x * 5.0) - 0.5);
          spiColor = mix(vec3(0.035, 0.04, 0.05), o, EDGE(r) * EDGE(ray));
          spiColor = mix(spiColor, o, EDGE(r + 0.10) * (1.0 - EDGE(r + 0.03)));
        } else if (uDesign < 2.5) {
          vec3 t = vec3(0.0, 0.50, 0.48), n = vec3(0.008, 0.03, 0.10), l = vec3(0.72, 0.90, 0.02);
          float c = q.y + 0.7 * abs(q.x);
          spiColor = mix(t, n, EDGE(c - 0.60));
          spiColor = mix(spiColor, l, EDGE(c - 0.50) * (1.0 - EDGE(c - 0.60)));
          spiColor = mix(spiColor, n, EDGE(c - 0.40) * (1.0 - EDGE(c - 0.45)));
        } else {
          vec3 m = vec3(0.80, 0.01, 0.20), o = vec3(0.98, 0.30, 0.01);
          float d = q.y - 0.42 + 0.9 * q.x + 2.2 * q.x * q.x;
          spiColor = mix(black, m, EDGE(d));
          spiColor = mix(spiColor, o, EDGE(d - 0.17));
          spiColor = mix(spiColor, white, EDGE(d) * (1.0 - EDGE(d - 0.03)));
        }
        // Coutures : rayons depuis la tête, laizes horizontales au milieu, rayons depuis les points bas.
        float seam;
        if (v > 0.62) seam = abs(fract(vSailUv.x * 8.0) - 0.5);
        else if (v > 0.40) seam = abs(fract(v * 18.0) - 0.5);
        else seam = abs(fract(atan(v + 0.02, min(vSailUv.x, 1.0 - vSailUv.x) + 0.02) * 5.0) - 0.5);
        if (seam > 0.475) spiColor *= 0.82;
        vec4 diffuseColor = vec4( spiColor, opacity );`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += spiColor * 0.18;');
  };
  m.customProgramCacheKey = () => 'simulboat-spinnaker';
  return m;
}

export function createMaterials() {
  return {
    hull: hullMaterial(),
    deck: new THREE.MeshStandardMaterial({ color: 0xe6e3da, roughness: 0.9, side: THREE.DoubleSide }),
    roof: new THREE.MeshStandardMaterial({ color: 0xf2f1ec, roughness: 0.5, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1a2128, roughness: 0.15, metalness: 0.3, side: THREE.DoubleSide }),
    antifouling: new THREE.MeshStandardMaterial({ color: 0x1b2232, roughness: 0.8 }),
    aluminium: new THREE.MeshStandardMaterial({ color: 0xc3c7cc, roughness: 0.35, metalness: 0.7 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.6 }),
    wire: new THREE.MeshStandardMaterial({ color: 0x9da3aa, roughness: 0.3, metalness: 0.8 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x9a6b3c, roughness: 0.6 }),
    black: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 }),
    furled: new THREE.MeshStandardMaterial({ color: 0x1d3a6b, roughness: 0.8 }),
    mainSheet: new THREE.LineBasicMaterial({ color: 0x2d5fa8 }),
    jibSheet: new THREE.LineBasicMaterial({ color: 0xc23a2b }),
    control: new THREE.LineBasicMaterial({ color: 0xe0b020 }),
    /** Toile de ris ferlée sur la bôme, garcettes, bandes de ris (renforts) sur la GV. */
    reefCloth: new THREE.MeshStandardMaterial({ color: 0xeeebe2, roughness: 0.9 }),
    reefTie: new THREE.MeshStandardMaterial({ color: 0x2a5a9a, roughness: 0.7 }),
    reefBand: new THREE.LineBasicMaterial({ color: 0x3b6aa8 }),
  };
}

export type BoatMaterials = ReturnType<typeof createMaterials>;
