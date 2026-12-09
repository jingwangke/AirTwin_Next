import * as THREE from 'three';
import type { SceneDocument } from '../../api/buildingGeometry';

type Station = SceneDocument['baseStations'][number];
export interface StationTower {
    root: THREE.Group;
    node: THREE.Mesh;
    mast: THREE.Mesh;
    sectors: THREE.Group;
}

/** Share marker geometry and materials for the life of a single canvas. */
export function createStationTowers(span: number) {
    const nodeRadius = THREE.MathUtils.clamp(span * .003, 1.5, 16);
    const sectorRadius = THREE.MathUtils.clamp(span * .025, 18, 55);
    const mastGeometry = new THREE.BoxGeometry(1, 1, 1);
    const nodeGeometry = new THREE.OctahedronGeometry(nodeRadius);
    const sectorGeometry = new THREE.CircleGeometry(sectorRadius, 20, -Math.PI / 6, Math.PI / 3);
    const sectorEdges = new THREE.EdgesGeometry(sectorGeometry);
    const mastMaterial = new THREE.MeshBasicMaterial({toneMapped:false});
    const nodeMaterial = new THREE.MeshBasicMaterial({toneMapped:false});
    const sectorMaterial = new THREE.MeshBasicMaterial({side:THREE.DoubleSide,transparent:true,opacity:.26,depthWrite:false,toneMapped:false});
    const sectorEdgeMaterial = new THREE.LineBasicMaterial({transparent:true,opacity:.62,depthWrite:false,toneMapped:false});

    return {
        add(station: Station): StationTower {
            const {xM, yM, heightM} = station;
            const root = new THREE.Group();
            root.position.set(xM, yM, 0);
            const mast = new THREE.Mesh(mastGeometry, mastMaterial);
            const mastWidth = nodeRadius * .38;
            mast.scale.set(mastWidth, mastWidth, heightM);
            mast.position.z = heightM / 2;
            const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
            node.position.z = heightM;
            const sectors = new THREE.Group();
            sectors.position.z = heightM;
            root.add(mast, node, sectors);
            for (const sector of station.sectors ?? []) {
                if (sector.pattern === 'OMNI' || typeof sector.azimuthDeg !== 'number' || !Number.isFinite(sector.azimuthDeg)) continue;
                const wedge = new THREE.Mesh(sectorGeometry, sectorMaterial);
                // The arc faces +X at rotation zero. Compass azimuth starts at +Y and turns clockwise.
                wedge.rotation.z = Math.PI / 2 - THREE.MathUtils.degToRad(sector.azimuthDeg);
                const outline = new THREE.LineSegments(sectorEdges, sectorEdgeMaterial);
                wedge.renderOrder = -2;
                outline.renderOrder = -1;
                wedge.add(outline);
                sectors.add(wedge);
            }
            return {root, node, mast, sectors};
        },
        setTheme(dark: boolean) {
            mastMaterial.color.setHex(dark ? 0x94a3b8 : 0x475569);
            nodeMaterial.color.setHex(dark ? 0xfda687 : 0xc24124);
            const sectorColor = dark ? 0xfbbf24 : 0xd97706;
            sectorMaterial.color.setHex(sectorColor);
            sectorEdgeMaterial.color.setHex(sectorColor);
        },
        dispose() {
            for (const resource of [mastGeometry,nodeGeometry,sectorGeometry,sectorEdges,mastMaterial,nodeMaterial,sectorMaterial,sectorEdgeMaterial])
                resource.dispose();
        },
    };
}
