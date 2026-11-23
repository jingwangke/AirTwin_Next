import * as THREE from 'three';

export type CampusViewMode = 'perspective' | 'overview';

/** Display only: keep ENU footprints, station positions and simulation altitudes in metres. */
export const CAMPUS_BUILDING_HEIGHT_SCALE = 1.2;

export function scaleCampusBuildingHeight<T extends THREE.Object3D>(mesh: T): T {
    mesh.scale.z = CAMPUS_BUILDING_HEIGHT_SCALE;
    return mesh;
}

export function campusCameraPose(width: number, length: number, buildingTop: number,
    resultTop: number, aspect: number, fov: number, mode: CampusViewMode, cityContext=false) {
    const span = Math.max(width, length, 1);
    if (mode === 'perspective') {
        const target = new THREE.Vector3(width / 2, length / 2, Math.max(buildingTop * .25, span * .018));
        // A low, oblique view puts real foreground buildings at the bottom of the frame.
        const close = cityContext ? .48 : .73;
        const distance = span * THREE.MathUtils.clamp(close / Math.sqrt(Math.min(aspect, 1.6) / 1.6), close, 1.3);
        const position = target.clone().add(new THREE.Vector3(.32 * distance, -.9474 * distance, (cityContext ? .26 : .40) * distance));
        return { target, position };
    }

    const top = Math.max(buildingTop, resultTop, 0);
    const target = new THREE.Vector3(width / 2, length / 2, top / 2);
    const back = new THREE.Vector3(.42, -.86, 1.42).normalize();
    const right = new THREE.Vector3(0, 0, 1).cross(back).normalize();
    const up = back.clone().cross(right);
    const tanV = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * .88;
    const tanH = tanV * aspect;
    let distance = 0;
    for (const x of [0, width]) for (const y of [0, length]) for (const z of [0, top]) {
        const delta = new THREE.Vector3(x, y, z).sub(target);
        distance = Math.max(distance, delta.dot(back) +
            Math.max(Math.abs(delta.dot(right)) / tanH, Math.abs(delta.dot(up)) / tanV));
    }
    return { target, position: target.clone().addScaledVector(back, Math.max(distance, 1)) };
}

/** North-up plan view for geographic selection; all coordinates remain metres. */
export function citySelectionCameraPose(width:number,length:number,aspect:number,fov:number,west=0,south=0) {
    const height=Math.max(length,width/Math.max(aspect,.1),10)/(2*Math.tan(THREE.MathUtils.degToRad(fov/2))*.82);
    const target=new THREE.Vector3(west+width/2,south+length/2,0);
    return {target,position:target.clone().add(new THREE.Vector3(0,-height*.001,height))};
}

export function createCampusBackdrop(span: number) {
    const uniforms = {
        basisZ: { value: new THREE.Vector3() },
        halfFrustum: { value: new THREE.Vector2() },
        sky: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        ground: { value: new THREE.Color() },
    };
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
        uniforms, depthTest: false, depthWrite: false, toneMapped: false,
        vertexShader: `
            varying vec2 screenPosition;
            void main() {
                screenPosition = position.xy;
                gl_Position = vec4(position.xy, 1.0, 1.0);
            }
        `,
        fragmentShader: `
            varying vec2 screenPosition;
            uniform vec3 basisZ, sky, horizon, ground;
            uniform vec2 halfFrustum;
            void main() {
                vec3 ray = normalize(vec3(screenPosition * halfFrustum, 1.0));
                float elevation = dot(ray, basisZ);
                vec3 color = elevation >= 0.0
                    ? mix(horizon, sky, smoothstep(0.0, 0.72, elevation))
                    : mix(horizon, ground, smoothstep(0.0, 0.30, -elevation));
                gl_FragColor = vec4(color, 1.0);
                #include <colorspace_fragment>
            }
        `,
    });
    const mesh = new THREE.Mesh(geometry, material);
    // The backdrop spans the screen, not the simulation's world/depth range.
    mesh.frustumCulled = false;
    mesh.renderOrder = -1000;
    mesh.raycast = () => {};
    // Both datasets share the surrounding city's material and distance haze.
    const buildings = new THREE.MeshLambertMaterial({flatShading:true,side:THREE.DoubleSide});
    const cityHazeRange = {value:new THREE.Vector2(span*1.05,span*3.2)};
    buildings.onBeforeCompile = shader => {
        shader.uniforms.campusHorizon=uniforms.horizon;
        shader.uniforms.campusGround=uniforms.ground;
        shader.uniforms.campusBasisZ=uniforms.basisZ;
        shader.uniforms.cityHazeRange=cityHazeRange;
        shader.fragmentShader = `uniform vec3 campusHorizon, campusGround, campusBasisZ;
            uniform vec2 cityHazeRange;
            ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
            vec3 ray = normalize(vec3(-vViewPosition.xy, vViewPosition.z));
            float depression = -dot(ray, campusBasisZ);
            vec3 distantGround = mix(campusHorizon, campusGround, smoothstep(0.0, 0.30, depression));
            float haze = smoothstep(cityHazeRange.x, cityHazeRange.y, length(vViewPosition));
            outgoingLight = mix(outgoingLight, distantGround, haze);
            #include <opaque_fragment>
        `);
    };
    function setTheme(dark: boolean) {
        uniforms.sky.value.setHex(dark ? 0x162638 : 0x82a2bd);
        uniforms.horizon.value.setHex(dark ? 0x455661 : 0xaebfc8);
        uniforms.ground.value.setHex(dark ? 0x343d40 : 0xb1bdb9);
        buildings.color.setHex(dark ? 0x728790 : 0xaab6bd);
    }
    setTheme(false);
    return {
        mesh, buildings, setTheme,
        updateCamera(camera: THREE.PerspectiveCamera) {
            camera.updateMatrixWorld();
            const m = camera.matrixWorld.elements;
            uniforms.basisZ.value.set(m[2], m[6], -m[10]);
            const half = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
            uniforms.halfFrustum.value.set(half * camera.aspect, half);
        },
        dispose() { geometry.dispose(); material.dispose(); buildings.dispose(); },
    };
}

