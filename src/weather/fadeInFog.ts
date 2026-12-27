/**
 * Écume, trace, ligne de cap, contacts avec l'eau… : ces effets transparents ont
 * leur propre shader, sans brume (invisible par temps clair). Dans le brouillard,
 * ils flotteraient en blanc au loin : on les efface avec la distance.
 */
import * as THREE from 'three';

export function fadeInFog(scene: THREE.Scene, density: { value: number }): number {
  const done = new Set<THREE.ShaderMaterial>();
  scene.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (!(mat instanceof THREE.ShaderMaterial) || mat.fog || !mat.transparent || done.has(mat)) return;
    done.add(mat);
    mat.uniforms.uFogFade = density;
    const end = mat.fragmentShader.lastIndexOf('}');
    // 1 / gl_FragCoord.w = distance devant la caméra (projection en perspective).
    mat.fragmentShader = `uniform float uFogFade;\n${mat.fragmentShader.slice(0, end)}
      { float fogD = uFogFade / gl_FragCoord.w; gl_FragColor.a *= exp(-fogD * fogD); }\n}`;
    mat.needsUpdate = true;
  });
  return done.size;
}
