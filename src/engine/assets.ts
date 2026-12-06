import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ASSET_URLS } from '../data/migrationData';

export interface PreparedModel {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
}

export interface LoadedAssets {
  sky: THREE.Texture;
  moon: THREE.Texture;
  dawn: THREE.Texture;
  crystals: THREE.Texture;
  gooseVortex: PreparedModel;
  gooseLow: PreparedModel;
  bunting: PreparedModel;
  owl: PreparedModel;
}

/**
 * Converts every quantized/interleaved attribute to plain Float32 BufferAttribute,
 * applies the mesh's world matrix, rotates the owl (+90° X then +90° Y),
 * centers on bounding box, scales so Z wingspan === 1, and recomputes normals.
 */
function prepareBirdGeometry(
  sourceGeo: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  isOwl: boolean,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();

  if (sourceGeo.index) {
    const idx = sourceGeo.index;
    const count = idx.count;
    const arr = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      arr[i] = idx.getX(i);
    }
    geo.setIndex(new THREE.BufferAttribute(arr, 1));
  }

  for (const name of Object.keys(sourceGeo.attributes)) {
    const attr = sourceGeo.attributes[name];
    const itemSize = attr.itemSize;
    const count = attr.count;
    const out = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < itemSize; c++) {
        out[i * itemSize + c] =
          attr instanceof THREE.BufferAttribute
            ? attr.getComponent(i, c)
            : c === 0
              ? attr.getX(i)
              : c === 1
                ? attr.getY(i)
                : c === 2
                  ? attr.getZ(i)
                  : attr.getW(i);
      }
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }

  geo.applyMatrix4(worldMatrix);

  if (isOwl) {
    geo.rotateX(Math.PI / 2);
    geo.rotateY(Math.PI / 2);
  }

  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    geo.boundingBox.getCenter(center);
    geo.boundingBox.getSize(size);
    geo.translate(-center.x, -center.y, -center.z);
    const wingspan = size.z > 0.0001 ? size.z : Math.max(size.x, size.y, 1);
    const inv = 1 / wingspan;
    geo.scale(inv, inv, inv);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Fallback procedural bird geometry (head on +X, back on +Y, wings along Z, span = 1)
 * used only if an external GLB fails to download.
 */
function createFallbackBirdGeometry(): THREE.BufferGeometry {
  const vertices = new Float32Array([
    // Fuselage top/bottom
    0.34, 0.02, 0.0,   -0.28, 0.01, 0.04,  -0.28, 0.01, -0.04,
    0.34, 0.02, 0.0,   -0.28, -0.02, -0.04, -0.28, -0.02, 0.04,
    // Left wing (+Z)
    0.14, 0.02, 0.03,  -0.08, 0.02, 0.03,   0.02, 0.05, 0.28,
    0.02, 0.05, 0.28,  -0.08, 0.02, 0.03,  -0.14, 0.03, 0.26,
    0.02, 0.05, 0.28,  -0.14, 0.03, 0.26,  -0.06, 0.02, 0.5,
    // Right wing (-Z)
    0.14, 0.02, -0.03,  0.02, 0.05, -0.28, -0.08, 0.02, -0.03,
    0.02, 0.05, -0.28, -0.14, 0.03, -0.26, -0.08, 0.02, -0.03,
    0.02, 0.05, -0.28, -0.06, 0.02, -0.5,  -0.14, 0.03, -0.26,
    // Tail fan
    -0.24, 0.01, 0.0,  -0.36, 0.01, 0.09,  -0.36, 0.01, -0.09,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

function createFallbackTexture(kind: 'sky' | 'moon' | 'dawn' | 'crystals'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  if (kind === 'sky') {
    const g = ctx.createRadialGradient(256, 256, 20, 256, 256, 256);
    g.addColorStop(0, '#c8c8ce');
    g.addColorStop(0.55, '#6e6d73');
    g.addColorStop(1, '#262427');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 30 + Math.random() * 90;
      const cg = ctx.createRadialGradient(x, y, 2, x, y, r);
      cg.addColorStop(0, 'rgba(220,220,226,0.14)');
      cg.addColorStop(1, 'rgba(30,28,31,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, 512, 512);
    }
  } else if (kind === 'moon') {
    ctx.fillStyle = '#b4b4ba';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 180; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 4 + Math.random() * 34;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(85,84,88,0.22)' : 'rgba(225,225,230,0.18)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'dawn') {
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#464449');
    g.addColorStop(0.35, '#8a898e');
    g.addColorStop(0.6, '#d9d7d4');
    g.addColorStop(1, '#2d2b2f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#eeeff2';
    const centers = [
      [128, 128],
      [384, 128],
      [128, 384],
      [384, 384],
    ];
    centers.forEach(([cx, cy], idx) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.lineWidth = 2.5;
      for (let a = 0; a < 6; a++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -86);
        ctx.moveTo(0, -34);
        ctx.lineTo(18 + idx * 3, -52);
        ctx.moveTo(0, -34);
        ctx.lineTo(-(18 + idx * 3), -52);
        ctx.moveTo(0, -60);
        ctx.lineTo(14, -74);
        ctx.moveTo(0, -60);
        ctx.lineTo(-14, -74);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function loadTexture(
  loader: THREE.TextureLoader,
  url: string,
  fallbackKind: 'sky' | 'moon' | 'dawn' | 'crystals',
  configure?: (tex: THREE.Texture) => void,
): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      const fb = createFallbackTexture(fallbackKind);
      configure?.(fb);
      resolve(fb);
    }, 18000);

    loader.load(
      url,
      (tex) => {
        window.clearTimeout(timer);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        configure?.(tex);
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => {
        window.clearTimeout(timer);
        const fb = createFallbackTexture(fallbackKind);
        configure?.(fb);
        resolve(fb);
      },
    );
  });
}

function loadModel(
  loader: GLTFLoader,
  url: string,
  isOwl: boolean,
): Promise<PreparedModel> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      resolve({ geometry: createFallbackBirdGeometry(), map: null });
    }, 18000);

    loader.load(
      url,
      (gltf) => {
        window.clearTimeout(timer);
        gltf.scene.updateMatrixWorld(true);
        let found: THREE.Mesh | null = null;
        gltf.scene.traverse((obj) => {
          if (!found && (obj as THREE.Mesh).isMesh) {
            found = obj as THREE.Mesh;
          }
        });
        if (!found) {
          resolve({ geometry: createFallbackBirdGeometry(), map: null });
          return;
        }
        const mesh = found as THREE.Mesh;
        const geometry = prepareBirdGeometry(mesh.geometry, mesh.matrixWorld, isOwl);
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const map = (mat as THREE.MeshStandardMaterial | undefined)?.map ?? null;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = 4;
          map.needsUpdate = true;
        }
        mesh.geometry.dispose();
        resolve({ geometry, map });
      },
      undefined,
      () => {
        window.clearTimeout(timer);
        resolve({ geometry: createFallbackBirdGeometry(), map: null });
      },
    );
  });
}

export async function loadAllAssets(onProgress: (pct: number) => void): Promise<LoadedAssets> {
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  const gltfLoader = new GLTFLoader();
  gltfLoader.setCrossOrigin('anonymous');
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  const total = 8;
  let loaded = 0;
  const tick = <T,>(p: Promise<T>): Promise<T> =>
    p.then((res) => {
      loaded += 1;
      onProgress(Math.round((loaded / total) * 100));
      return res;
    });

  const [sky, moon, dawn, crystals, gooseVortex, gooseLow, bunting, owl] = await Promise.all([
    tick(
      loadTexture(texLoader, ASSET_URLS.sky, 'sky', (t) => {
        t.wrapS = THREE.MirroredRepeatWrapping;
        t.wrapT = THREE.MirroredRepeatWrapping;
      }),
    ),
    tick(loadTexture(texLoader, ASSET_URLS.moon, 'moon')),
    tick(
      loadTexture(texLoader, ASSET_URLS.dawn, 'dawn', (t) => {
        t.wrapS = THREE.MirroredRepeatWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
      }),
    ),
    tick(loadTexture(texLoader, ASSET_URLS.crystals, 'crystals')),
    tick(loadModel(gltfLoader, ASSET_URLS.gooseVortex, false)),
    tick(loadModel(gltfLoader, ASSET_URLS.gooseLow, false)),
    tick(loadModel(gltfLoader, ASSET_URLS.bunting, false)),
    tick(loadModel(gltfLoader, ASSET_URLS.owl, true)),
  ]);

  return { sky, moon, dawn, crystals, gooseVortex, gooseLow, bunting, owl };
}
