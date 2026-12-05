import * as THREE from 'three';

export interface RealityShaderUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSkyTopColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uSunColor: { value: THREE.Color };
  uNightFactor: { value: number };
}

export function createRealityUniforms(): RealityShaderUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.34, -0.75).normalize() },
    uSkyTopColor: { value: new THREE.Color(0x1f4b85) },
    uHorizonColor: { value: new THREE.Color(0xf3a36d) },
    uSunColor: { value: new THREE.Color(0xffdf9e) },
    uNightFactor: { value: 0.0 },
  };
}

/**
 * Enhances skyscraper glass curtain-wall PBR material with view-dependent Fresnel
 * sky reflections, sun specular glints, and subtle atmospheric depth sheen.
 */
export function applyGlassRealityShader(
  material: THREE.MeshStandardMaterial,
  uniforms: RealityShaderUniforms
): void {
  material.customProgramCacheKey = () => 'midtown_glass_reality_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSkyTopColor = uniforms.uSkyTopColor;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uSunColor = uniforms.uSunColor;
    shader.uniforms.uNightFactor = uniforms.uNightFactor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRealityWorldPos;
        varying vec3 vRealityWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 rWp = vec4( transformed, 1.0 );
        vec3 rWn = objectNormal;
        #ifdef USE_INSTANCING
          rWp = instanceMatrix * rWp;
          rWn = mat3( instanceMatrix ) * rWn;
        #endif
        rWp = modelMatrix * rWp;
        vRealityWorldPos = rWp.xyz;
        vRealityWorldNormal = normalize( mat3( modelMatrix ) * rWn );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSkyTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform float uNightFactor;
        varying vec3 vRealityWorldPos;
        varying vec3 vRealityWorldNormal;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 rViewDir = normalize( cameraPosition - vRealityWorldPos );
        vec3 rNorm = normalize( vRealityWorldNormal );
        float fresnel = pow( 1.0 - max( dot( rNorm, rViewDir ), 0.0 ), 3.2 );
        vec3 reflDir = reflect( -rViewDir, rNorm );
        float skyGrad = clamp( reflDir.y * 0.5 + 0.5, 0.0, 1.0 );
        vec3 skyRefl = mix( uHorizonColor, uSkyTopColor, pow( skyGrad, 0.7 ) );
        float sunGlint = pow( max( dot( reflDir, normalize( uSunDir ) ), 0.0 ), 38.0 );
        float isSideWall = 1.0 - step( 0.85, abs( rNorm.y ) );
        float panelPulse = 0.88 + 0.12 * sin( vRealityWorldPos.y * 0.45 + vRealityWorldPos.x * 0.12 );
        gl_FragColor.rgb += skyRefl * fresnel * ( 0.42 * isSideWall ) * panelPulse;
        gl_FragColor.rgb += uSunColor * sunGlint * ( 0.75 * isSideWall ) * ( 1.0 - uNightFactor * 0.55 );
        #include <dithering_fragment>`
      );
  };
}

/**
 * Enhances river water with multi-directional procedural ripples, Fresnel sky
 * reflections, and shimmering sun/moon water-path highlights in a single draw call.
 */
export function applyWaterRealityShader(
  material: THREE.MeshStandardMaterial,
  uniforms: RealityShaderUniforms
): void {
  material.customProgramCacheKey = () => 'midtown_water_reality_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSkyTopColor = uniforms.uSkyTopColor;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uSunColor = uniforms.uSunColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWaterWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wWp = modelMatrix * vec4( transformed, 1.0 );
        vWaterWorldPos = wWp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSkyTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        varying vec3 vWaterWorldPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec2 wpXZ = vWaterWorldPos.xz;
        float w1 = sin( wpXZ.x * 0.14 + uTime * 1.45 + wpXZ.y * 0.06 );
        float w2 = cos( wpXZ.y * 0.19 - uTime * 1.18 + wpXZ.x * 0.08 );
        float w3 = sin( ( wpXZ.x - wpXZ.y ) * 0.34 + uTime * 2.1 );
        vec3 waveN = normalize( vec3( ( w1 + w3 * 0.5 ) * 0.095, 1.0, ( w2 - w3 * 0.5 ) * 0.095 ) );
        vec3 wView = normalize( cameraPosition - vWaterWorldPos );
        float wFresnel = 0.06 + 0.94 * pow( 1.0 - max( dot( waveN, wView ), 0.0 ), 4.0 );
        vec3 wRefl = reflect( -wView, waveN );
        vec3 wSky = mix( uHorizonColor, uSkyTopColor, clamp( wRefl.y * 1.4, 0.0, 1.0 ) );
        float wSun = pow( max( dot( wRefl, normalize( uSunDir ) ), 0.0 ), 96.0 );
        float shoreCrest = 0.5 + 0.5 * ( w1 * 0.5 + w2 * 0.5 );
        gl_FragColor.rgb = mix( gl_FragColor.rgb * ( 0.85 + 0.22 * shoreCrest ), wSky, clamp( wFresnel * 0.72, 0.0, 0.82 ) );
        gl_FragColor.rgb += uSunColor * wSun * 1.45;
        #include <dithering_fragment>`
      );
  };
}

/**
 * Adds subtle damp asphalt sheen & sun specular streaks across avenues.
 */
export function applyAsphaltRealityShader(
  material: THREE.MeshStandardMaterial,
  uniforms: RealityShaderUniforms
): void {
  material.customProgramCacheKey = () => 'midtown_asphalt_reality_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uSunColor = uniforms.uSunColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoadWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vRoadWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        varying vec3 vRoadWorldPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 roadView = normalize( cameraPosition - vRoadWorldPos );
        float dampPatch = smoothstep( 0.25, 0.85, sin( vRoadWorldPos.x * 0.07 ) * cos( vRoadWorldPos.z * 0.07 ) * 0.5 + 0.5 );
        vec3 roadRefl = reflect( -roadView, vec3( 0.0, 1.0, 0.0 ) );
        float roadSun = pow( max( dot( roadRefl, normalize( uSunDir ) ), 0.0 ), 24.0 );
        float grazing = pow( 1.0 - max( roadView.y, 0.0 ), 3.5 );
        gl_FragColor.rgb += mix( uHorizonColor, uSunColor, 0.5 ) * ( grazing * 0.09 + roadSun * 0.22 ) * dampPatch;
        #include <dithering_fragment>`
      );
  };
}
