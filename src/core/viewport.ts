import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { instantiatePackedProp, type PackedTab } from './atlasPacker';
import { getQualityProfile } from './qualityProfiles';
import type { QualityProfile, QualityProfileId, ScaleBarConfig } from './types';

export type ViewMode = 'showcase' | 'inspector';
export type CameraPreset = 'hero' | 'front' | 'side' | 'top';

export interface ViewportTelemetry {
  selectedTriangles: number;
  totalTriangles: number;
  drawCalls: number;
  fillPercent: number;
  fps: number;
}

export interface ShowcasePlacement {
  x: number;
  z: number;
}

/**
 * Compute balanced, collision-free showcase grid positions directly from prop bounding boxes.
 */
export function computeShowcasePositions(layout: PackedTab): {
  positions: ShowcasePlacement[];
  bounds: THREE.Box3;
} {
  const count = layout.props.length;
  if (count === 0) return { positions: [], bounds: new THREE.Box3() };

  const sizes = layout.props.map((prop) => {
    prop.geometry.computeBoundingBox();
    const box = prop.geometry.boundingBox ?? new THREE.Box3();
    const size = new THREE.Vector3();
    box.getSize(size);
    return size;
  });

  const maxW = Math.max(...sizes.map((s) => s.x), 0.8);
  const maxD = Math.max(...sizes.map((s) => s.z), 0.8);
  const maxSpan = Math.max(maxW, maxD);
  const pad = Math.max(0.65, maxSpan * 0.42);
  const stepX = maxW + pad;
  const stepZ = maxD + pad;

  const cols = count === 1 ? 1 : count <= 4 ? 2 : Math.ceil(Math.sqrt(count * 1.25));
  const rows = Math.ceil(count / cols);

  const positions: ShowcasePlacement[] = [];
  const totalBounds = new THREE.Box3();

  for (let i = 0; i < count; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? count - row * cols : cols;
    const x = (col - (itemsInRow - 1) * 0.5) * stepX;
    const z = (row - (rows - 1) * 0.5) * stepZ;
    positions.push({ x, z });

    const b = layout.props[i].geometry.boundingBox?.clone() ?? new THREE.Box3();
    b.translate(new THREE.Vector3(x, 0, z));
    totalBounds.union(b);
  }

  return { positions, bounds: totalBounds };
}

function makeCheckerTexture(): THREE.CanvasTexture {
  const size = 512;
  const tile = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create checker texture.');

  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const even = ((x / tile + y / tile) & 1) === 0;
      ctx.fillStyle = even ? '#d8dfea' : '#252d3a';
      ctx.fillRect(x, y, tile, tile);
      if ((x / tile) % 4 === 0 || (y / tile) % 4 === 0) {
        ctx.fillStyle = even ? 'rgba(72, 196, 255, 0.35)' : 'rgba(255, 149, 72, 0.3)';
        ctx.fillRect(x, y, 2, tile);
        ctx.fillRect(x, y, tile, 2);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const SUNNY_BG = 0xcdebff;
const SUNNY_FLOOR = 0xfff4d6;
const NEUTRAL_BG = 0xd8dde4;
const NEUTRAL_FLOOR = 0xb8c0ca;

function makeScaleLabel(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create scale label.');

  ctx.clearRect(0, 0, 320, 128);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.beginPath();
  ctx.roundRect(14, 20, 292, 88, 20);
  ctx.fill();
  ctx.strokeStyle = '#ff6b5e';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#27305a';
  ctx.font = '800 42px "Nunito", "Segoe UI Rounded", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 160, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.95, 0.38, 1);
  return sprite;
}

export class StudioViewport {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private readonly container: HTMLElement;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly floor: THREE.Mesh;
  private grid: THREE.GridHelper;
  private scaleBar: THREE.Group;
  private neutralStudio = false;
  private readonly scaleBarConfig: ScaleBarConfig;
  private readonly checkerMaterial: THREE.MeshStandardMaterial;
  private readonly checkerTexture: THREE.CanvasTexture;
  private readonly environmentTexture: THREE.Texture;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly resizeObserver: ResizeObserver;

  private lastFrameTime = performance.now();
  private elapsedTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;

  private quality: QualityProfile;
  private propObjects: THREE.Object3D[] = [];
  private showcasePositions: ShowcasePlacement[] = [];
  private showcaseBounds = new THREE.Box3();
  private layout: PackedTab | null = null;
  private baseMaterial: THREE.MeshStandardMaterial | null = null;
  private selectedIndex = 0;
  private mode: ViewMode = 'showcase';
  private checkerEnabled = false;
  private wireframeEnabled = false;
  private scaleVisible: boolean;
  private turntableEnabled = false;
  private animateRigs = true;
  private capturing = false;
  private lastDrawCalls = 0;
  private animationFrame = 0;
  private disposed = false;

  constructor(container: HTMLElement, qualityId: QualityProfileId, scaleBarConfig: ScaleBarConfig) {
    this.container = container;
    this.quality = getQualityProfile(qualityId);
    this.scaleBarConfig = scaleBarConfig;
    this.scaleVisible = scaleBarConfig.enabled;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // NeutralToneMapping preserves vivid, cheerful toy/stylized colors without muting them
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = this.quality.toneMappingExposure;
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(SUNNY_BG, 1);
    this.renderer.domElement.className = 'viewport-canvas';
    this.renderer.domElement.setAttribute('aria-label', '3D asset viewport');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SUNNY_BG);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 250);
    this.camera.position.set(6, 5, 8);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 80;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.494;
    this.controls.target.set(0, 0.55, 0);
    this.controls.update();

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environmentTexture = this.pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    this.scene.environment = this.environmentTexture;
    this.scene.environmentIntensity = this.quality.envMapIntensity;

    this.hemiLight = new THREE.HemisphereLight(0xeef8ff, 0xffe9b5, 0.72);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff7e6, this.quality.keyLightIntensity);
    this.keyLight.position.set(6, 10, 7);
    this.keyLight.castShadow = this.quality.shadows;
    this.keyLight.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 45;
    const sc = 8;
    this.keyLight.shadow.camera.left = -sc;
    this.keyLight.shadow.camera.right = sc;
    this.keyLight.shadow.camera.top = sc;
    this.keyLight.shadow.camera.bottom = -sc;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x9bd6ff, this.quality.rimLightIntensity);
    this.rimLight.position.set(-6, 4.5, -5.5);
    this.scene.add(this.rimLight);

    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: SUNNY_FLOOR, roughness: 0.92, metalness: 0.0 }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.006;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.grid = this.createGrid(false);
    this.scene.add(this.grid);

    this.scaleBar = this.buildScaleBar(scaleBarConfig);
    this.scaleBar.visible = this.scaleVisible;
    this.scene.add(this.scaleBar);

    this.checkerTexture = makeCheckerTexture();
    this.checkerMaterial = new THREE.MeshStandardMaterial({
      name: 'DiagnosticCheckerMaterial',
      map: this.checkerTexture,
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.04,
    });

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.capturing) this.resize();
    });
    this.resizeObserver.observe(container);
    this.resize();
    this.animationFrame = requestAnimationFrame(this.animate);
  }

  private buildScaleBar(config: ScaleBarConfig): THREE.Group {
    const group = new THREE.Group();
    group.name = 'ReferenceScaleBar';
    const h = Math.max(0.2, config.heightMeters);
    const points: number[] = [0, 0, 0, 0, h, 0];
    const step = h <= 2.5 ? 0.5 : 1.0;
    for (let y = 0; y <= h + 0.001; y += step) {
      const top = Math.abs(y - h) < 0.01;
      points.push(0, Math.min(y, h), 0, top ? 0.24 : 0.14, Math.min(y, h), 0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    group.add(
      new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ color: 0xff6b5e, transparent: true, opacity: 0.95, depthWrite: false }),
      ),
    );
    const label = makeScaleLabel(config.label);
    label.position.set(0.45, h + 0.24, 0);
    group.add(label);
    group.position.set(-2.5, 0, 2.0);
    return group;
  }

  setQualityProfile(id: QualityProfileId): void {
    this.quality = getQualityProfile(id);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap));
    this.renderer.toneMappingExposure = this.quality.toneMappingExposure;
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.keyLight.castShadow = this.quality.shadows;
    this.keyLight.intensity = this.quality.keyLightIntensity;
    this.keyLight.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    this.rimLight.intensity = this.quality.rimLightIntensity;
    this.scene.environmentIntensity = this.quality.envMapIntensity;
    if (this.baseMaterial) {
      this.baseMaterial.envMapIntensity = this.quality.envMapIntensity;
      this.baseMaterial.needsUpdate = true;
    }
  }

  getQualityProfile(): QualityProfile {
    return this.quality;
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private createGrid(neutral: boolean): THREE.GridHelper {
    const g = new THREE.GridHelper(
      24,
      24,
      neutral ? 0x6f7782 : 0x7cb9e8,
      neutral ? 0x9aa2ad : 0xe9dab0,
    );
    g.position.y = 0.002;
    const mats = Array.isArray(g.material) ? g.material : [g.material];
    for (const m of mats) {
      m.transparent = true;
      m.opacity = neutral ? 0.48 : 0.6;
      m.depthWrite = false;
    }
    return g;
  }

  /** Toggle between Sunny Toy Workshop backdrop and neutral grey studio for unbiased PBR checks. */
  setNeutralStudio(enabled: boolean): void {
    this.neutralStudio = enabled;
    const bg = enabled ? NEUTRAL_BG : SUNNY_BG;
    const floorColor = enabled ? NEUTRAL_FLOOR : SUNNY_FLOOR;
    this.scene.background = new THREE.Color(bg);
    this.renderer.setClearColor(bg, 1);
    (this.floor.material as THREE.MeshStandardMaterial).color.setHex(floorColor);
    this.hemiLight.color.setHex(enabled ? 0xffffff : 0xeef8ff);
    this.hemiLight.groundColor.setHex(enabled ? 0x808080 : 0xffe9b5);
    this.hemiLight.intensity = enabled ? 0.55 : 0.72;
    this.keyLight.color.setHex(enabled ? 0xffffff : 0xfff7e6);
    this.rimLight.color.setHex(enabled ? 0xdde5ee : 0x9bd6ff);

    const visible = this.grid.visible;
    this.scene.remove(this.grid);
    this.grid.geometry.dispose();
    const next = this.createGrid(enabled);
    next.visible = visible;
    this.grid = next;
    this.scene.add(this.grid);
  }

  isNeutralStudio(): boolean {
    return this.neutralStudio;
  }

  /** Lock viewport canvas to exact capture dimensions (used by videoRenderer). */
  beginCapture(width: number, height: number): () => void {
    this.capturing = true;
    const prevPos = this.camera.position.clone();
    const prevTarget = this.controls.target.clone();
    const prevCtrl = this.controls.enabled;
    const prevVis = this.propObjects.map((o) => o.visible);
    const prevRot = this.propObjects.map((o) => o.rotation.clone());
    // Bug 4 fix: also snapshot & restore object positions so Solo view stays at origin
    const prevObjPos = this.propObjects.map((o) => o.position.clone());

    this.controls.enabled = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    return () => {
      this.capturing = false;
      this.propObjects.forEach((o, i) => {
        o.visible = prevVis[i] ?? true;
        if (prevRot[i]) o.rotation.copy(prevRot[i]);
        if (prevObjPos[i]) o.position.copy(prevObjPos[i]);
      });
      this.camera.position.copy(prevPos);
      this.controls.target.copy(prevTarget);
      this.controls.enabled = prevCtrl;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap));
      this.resize();
      this.controls.update();
    };
  }

  getCaptureObjects(): THREE.Object3D[] {
    return this.propObjects;
  }

  getShowcaseBounds(): THREE.Box3 {
    return this.showcaseBounds.clone();
  }

  getShowcasePositions(): ShowcasePlacement[] {
    return this.showcasePositions;
  }

  renderNow(): void {
    this.renderer.render(this.scene, this.camera);
    this.lastDrawCalls = this.renderer.info.render.calls;
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.animationFrame = requestAnimationFrame(this.animate);
    if (this.capturing) return;

    const now = performance.now();
    const delta = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;
    this.elapsedTime += delta;

    this.fpsAccum += delta;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Bug 6 fix: Spin works in both Solo (Inspector) AND Grid (Showcase) views
    if (this.turntableEnabled) {
      if (this.mode === 'inspector') {
        const selected = this.propObjects[this.selectedIndex];
        if (selected) selected.rotation.y += delta * 0.48;
      } else {
        for (const obj of this.propObjects) {
          obj.rotation.y += delta * 0.36;
        }
      }
    }

    if (this.animateRigs && this.layout) {
      this.layout.props.forEach((prop, idx) => {
        const obj = this.propObjects[idx];
        if (obj && obj.visible && prop.blueprint.onAnimate) {
          prop.blueprint.onAnimate(obj, delta, this.elapsedTime);
        }
      });
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.lastDrawCalls = this.renderer.info.render.calls;
  };

  setTab(layout: PackedTab, material: THREE.MeshStandardMaterial): void {
    for (const obj of this.propObjects) this.scene.remove(obj);
    this.propObjects = [];
    this.layout = layout;
    this.baseMaterial = material;
    this.baseMaterial.envMapIntensity = this.quality.envMapIntensity;
    this.selectedIndex = 0;

    const { positions, bounds } = computeShowcasePositions(layout);
    this.showcasePositions = positions;
    this.showcaseBounds = bounds;

    // Fit shadow frustum & scale bar placement cleanly to the kit's real-world size
    const size = new THREE.Vector3();
    bounds.getSize(size);
    const radius = Math.max(size.x, size.z, size.y, 4) * 0.72;
    const sc = Math.min(Math.max(radius, 5), 28);
    this.keyLight.shadow.camera.left = -sc;
    this.keyLight.shadow.camera.right = sc;
    this.keyLight.shadow.camera.top = sc;
    this.keyLight.shadow.camera.bottom = -sc;
    this.keyLight.shadow.camera.updateProjectionMatrix();
    this.scaleBar.position.set(bounds.min.x - Math.max(0.7, this.scaleBarConfig.heightMeters * 0.25), 0, bounds.max.z);

    layout.props.forEach((prop, index) => {
      const obj = instantiatePackedProp(prop, material, index);
      this.propObjects.push(obj);
      this.scene.add(obj);
    });

    this.applyMaterialAssignment();
    this.applyLayout();
  }

  setMode(mode: ViewMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.applyLayout();
  }

  setSelected(index: number): void {
    if (index < 0 || index >= this.propObjects.length) return;
    this.selectedIndex = index;
    this.applyLayout();
  }

  setChecker(enabled: boolean): void {
    this.checkerEnabled = enabled;
    this.applyMaterialAssignment();
  }

  setWireframe(enabled: boolean): void {
    this.wireframeEnabled = enabled;
    this.applyMaterialAssignment();
  }

  setGridVisible(visible: boolean): void {
    this.grid.visible = visible;
  }

  setScaleVisible(visible: boolean): void {
    this.scaleVisible = visible;
    this.scaleBar.visible = visible;
  }

  setTurntable(enabled: boolean): void {
    this.turntableEnabled = enabled;
  }

  setAnimateRigs(enabled: boolean): void {
    this.animateRigs = enabled;
  }

  applyCameraPreset(preset: CameraPreset): void {
    const bounds = this.activeBounds();
    const center = new THREE.Vector3();
    const sphere = new THREE.Sphere();
    bounds.getCenter(center);
    bounds.getBoundingSphere(sphere);
    const dist = Math.max(2.0, sphere.radius * (this.mode === 'showcase' ? 2.55 : 2.9));

    const dirs: Record<CameraPreset, THREE.Vector3> = {
      hero: new THREE.Vector3(0.78, 0.52, 0.96).normalize(),
      front: new THREE.Vector3(0, 0.14, 1).normalize(),
      side: new THREE.Vector3(1, 0.14, 0).normalize(),
      top: new THREE.Vector3(0.01, 1, 0.08).normalize(),
    };

    this.camera.position.copy(dirs[preset].multiplyScalar(dist).add(center));
    this.controls.target.copy(center);
    this.controls.update();
  }

  private activeBounds(): THREE.Box3 {
    if (this.mode === 'inspector') {
      const prop = this.layout?.props[this.selectedIndex];
      if (prop) {
        prop.geometry.computeBoundingBox();
        return prop.geometry.boundingBox?.clone() ?? new THREE.Box3();
      }
    }
    return this.showcaseBounds.clone();
  }

  private applyMaterialAssignment(): void {
    if (this.baseMaterial) this.baseMaterial.wireframe = this.wireframeEnabled;
    this.checkerMaterial.wireframe = this.wireframeEnabled;
    const active = this.checkerEnabled ? this.checkerMaterial : this.baseMaterial;
    if (!active) return;
    for (const obj of this.propObjects) {
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).material = active;
        }
      });
    }
  }

  private applyLayout(): void {
    if (!this.layout) return;
    const inspector = this.mode === 'inspector';
    this.propObjects.forEach((obj, index) => {
      if (inspector) {
        obj.visible = index === this.selectedIndex;
        obj.position.set(0, 0, 0);
        obj.rotation.set(0, 0, 0);
      } else {
        obj.visible = true;
        const pos = this.showcasePositions[index] ?? { x: 0, z: 0 };
        obj.position.set(pos.x, 0, pos.z);
        obj.rotation.set(0, 0, 0);
      }
    });
    this.scaleBar.visible = this.scaleVisible && !inspector;
    this.applyCameraPreset('hero');
  }

  getSelectedIndex(): number {
    return this.selectedIndex;
  }

  getTelemetry(): ViewportTelemetry {
    const props = this.layout?.props ?? [];
    return {
      selectedTriangles: props[this.selectedIndex]?.triangleCount ?? 0,
      totalTriangles: props.reduce((sum, p) => sum + p.triangleCount, 0),
      drawCalls: this.lastDrawCalls,
      fillPercent: this.layout?.fillPercent ?? 0,
      fps: this.currentFps,
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.checkerTexture.dispose();
    this.checkerMaterial.dispose();
    this.environmentTexture.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
