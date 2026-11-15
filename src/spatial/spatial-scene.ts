import * as THREE from 'three';
import { TrackballControls } from 'three/addons/controls/TrackballControls.js';
import type { BoardGeometry, Vec3 } from '../geometry/types.ts';
import { CubeBoardPainter, cubeFacePlacements } from './cube-texture.ts';
import type { PaintableCell, PaintOptions } from './palette.ts';
import { PolyhedronPainter } from './polyhedron-texture.ts';

export type SpatialShapeKind = 'cube' | 'polyhedron';

export interface SpatialSceneCallbacks {
  onOpen(index: number): void;
  onFlag(index: number): void;
  onChord(index: number): void;
}

const LONG_PRESS_MS = 380; // 与 mini-board 一致：移动端长按插旗
const CLICK_SLOP_PX = 6;

// three.js 场景管理：相机/灯光/轨道控制/射线拾取/hover 高亮。
// 魔方 = 6 张 CanvasTexture 面片；多面体 = 单 mesh + atlas 纹理。
export class SpatialScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: TrackballControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly callbacks: SpatialSceneCallbacks;
  private readonly container: HTMLElement;
  private readonly resizeObserver: ResizeObserver;
  private meshes: THREE.Mesh[] = [];
  private sceneExtras: THREE.Object3D[] = [];
  private disposables: Array<{ dispose(): void }> = [];
  private cubePainter: CubeBoardPainter | null = null;
  private polyPainter: PolyhedronPainter | null = null;
  private cubeN = 0;
  private triangleCells: number[] = [];
  private patches: Vec3[][] = [];
  private highlight: THREE.Mesh | null = null;
  private hovered = -1;
  private rafHandle = 0;
  private downPos: {
    x: number;
    y: number;
    button: number;
    time: number;
  } | null = null;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressFired = false;

  constructor(container: HTMLElement, callbacks: SpatialSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.classList.add('spatial-canvas');
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    // 轨迹球控制：按四元数旋转，无极点钳制，任意方向无限翻转（OrbitControls
    // 是球坐标轨道，俯仰角被 0~π 钳死，拖到正上/正下方会卡住）
    this.controls = new TrackballControls(
      this.camera,
      this.renderer.domElement,
    );
    this.controls.rotateSpeed = 3.2;
    this.controls.zoomSpeed = 1.1;
    this.controls.noPan = true;
    this.controls.staticMoving = false; // 惯性阻尼
    this.controls.dynamicDampingFactor = 0.12;
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(5, 8, 6);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-6, -4, -5);
    this.scene.add(fill);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.bindPointerEvents();
    this.loop();
  }

  // 重建棋盘网格与纹理
  setBoard(geometry: BoardGeometry, kind: SpatialShapeKind): void {
    this.clearBoard();
    this.patches = geometry.patches as Vec3[][];
    const radius = Math.max(
      ...this.patches.flat().map((p) => Math.hypot(p[0], p[1], p[2])),
    );
    this.camera.position.set(radius * 1.7, radius * 1.3, radius * 2.1);
    this.controls.minDistance = radius * 1.35;
    this.controls.maxDistance = radius * 4.5;

    if (kind === 'cube') {
      const n = Math.round(Math.sqrt(geometry.size / 6));
      this.cubeN = n;
      this.cubePainter = new CubeBoardPainter(n);
      const placements = cubeFacePlacements();
      const textureMaterial = (index: number) =>
        new THREE.MeshLambertMaterial({
          map: this.cubePainter!.faces[index].texture,
        });
      placements.forEach((placement, face) => {
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(2, 2),
          textureMaterial(face),
        );
        mesh.position.set(
          placement.position[0],
          placement.position[1],
          placement.position[2],
        );
        const xAxis = new THREE.Vector3(...placement.axisU);
        const yAxis = new THREE.Vector3(...placement.axisV);
        const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis);
        mesh.quaternion.setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis),
        );
        mesh.userData.face = face;
        this.addMesh(mesh);
      });
      // 深色内核，避免面片间缝隙露出背景；登记进 extras 供换形状时移除
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(1.98, 1.98, 1.98),
        new THREE.MeshLambertMaterial({ color: 0x151515 }),
      );
      this.scene.add(core);
      this.sceneExtras.push(core);
      this.disposables.push(core.geometry, core.material as THREE.Material);
    } else {
      this.polyPainter = new PolyhedronPainter(this.patches);
      const mesh = this.buildPolyhedronMesh();
      this.addMesh(mesh);
    }
  }

  private buildPolyhedronMesh(): THREE.Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    this.triangleCells = [];
    this.patches.forEach((patch, cell) => {
      const base = positions.length / 3;
      const uv = this.polyPainter!.getUVs(cell);
      patch.forEach((p, i) => {
        positions.push(p[0], p[1], p[2]);
        uvs.push(uv[i * 2], uv[i * 2 + 1]);
      });
      for (let k = 1; k + 1 < patch.length; k++) {
        indices.push(base, base + k, base + k + 1);
        this.triangleCells.push(cell);
      }
    });
    const bufferGeometry = new THREE.BufferGeometry();
    bufferGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    bufferGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    bufferGeometry.setIndex(indices);
    bufferGeometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      bufferGeometry,
      new THREE.MeshLambertMaterial({ map: this.polyPainter!.texture }),
    );
    return mesh;
  }

  private addMesh(mesh: THREE.Mesh): void {
    this.meshes.push(mesh);
    this.scene.add(mesh);
    this.disposables.push(mesh.geometry, mesh.material as THREE.Material);
  }

  private clearBoard(): void {
    for (const mesh of this.meshes) this.scene.remove(mesh);
    this.meshes = [];
    for (const extra of this.sceneExtras) this.scene.remove(extra);
    this.sceneExtras = [];
    if (this.highlight) {
      this.scene.remove(this.highlight);
      this.highlight.geometry.dispose();
      (this.highlight.material as THREE.Material).dispose();
      this.highlight = null;
    }
    for (const disposable of this.disposables) disposable.dispose();
    this.disposables = [];
    this.cubePainter = null;
    this.polyPainter = null;
    this.hovered = -1;
  }

  redraw(cells: readonly PaintableCell[], options: PaintOptions): void {
    if (this.cubePainter) this.cubePainter.redrawAll(cells, options);
    if (this.polyPainter) this.polyPainter.redrawAll(cells, options);
  }

  private resize(): void {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private loop = (): void => {
    this.rafHandle = requestAnimationFrame(this.loop);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  // —— 拾取与交互 ——

  private bindPointerEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', (event) => event.preventDefault());
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerleave', () => this.setHover(-1));
    dom.addEventListener('dblclick', (event) => {
      const index = this.pick(event);
      if (index >= 0) this.callbacks.onChord(index);
    });
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.downPos = {
      x: event.clientX,
      y: event.clientY,
      button: event.button,
      time: Date.now(),
    };
    this.longPressFired = false;
    if (event.pointerType === 'touch') {
      this.longPressTimer = setTimeout(() => {
        const index = this.pickAt(this.downPos!.x, this.downPos!.y);
        if (index >= 0) {
          this.longPressFired = true;
          this.callbacks.onFlag(index);
          navigator.vibrate?.(30);
        }
      }, LONG_PRESS_MS);
    }
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    const down = this.downPos;
    this.downPos = null;
    if (!down || this.longPressFired) return;
    const moved =
      Math.abs(event.clientX - down.x) + Math.abs(event.clientY - down.y);
    if (moved > CLICK_SLOP_PX) return; // 拖拽旋转不触发点击
    const index = this.pickAt(event.clientX, event.clientY);
    if (index < 0) return;
    if (down.button === 2) this.callbacks.onFlag(index);
    else if (down.button === 0) this.callbacks.onOpen(index);
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    this.setHover(this.pickAt(event.clientX, event.clientY));
  };

  private setHover(index: number): void {
    if (index === this.hovered) return;
    this.hovered = index;
    if (this.highlight) {
      this.scene.remove(this.highlight);
      this.highlight.geometry.dispose();
      this.highlight = null;
    }
    if (index < 0 || !this.patches[index]) return;
    this.highlight = new THREE.Mesh(
      this.buildHighlightGeometry(this.patches[index]),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      }),
    );
    this.scene.add(this.highlight);
  }

  private buildHighlightGeometry(patch: Vec3[]): THREE.BufferGeometry {
    const centroid = patch.reduce(
      (acc, p) => [
        acc[0] + p[0] / patch.length,
        acc[1] + p[1] / patch.length,
        acc[2] + p[2] / patch.length,
      ],
      [0, 0, 0] as Vec3,
    );
    const positions: number[] = [];
    const indices: number[] = [];
    patch.forEach((p, i) => {
      positions.push(
        centroid[0] + (p[0] - centroid[0]) * 1.04,
        centroid[1] + (p[1] - centroid[1]) * 1.04,
        centroid[2] + (p[2] - centroid[2]) * 1.04,
      );
      if (i >= 1 && i + 1 < patch.length) {
        indices.push(0, i, i + 1);
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setIndex(indices);
    return geometry;
  }

  private pick(event: { clientX: number; clientY: number }): number {
    return this.pickAt(event.clientX, event.clientY);
  }

  private pickAt(clientX: number, clientY: number): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes, false);
    if (!hits.length) return -1;
    const hit = hits[0];
    if (hit.object.userData.face != null) {
      const face = hit.object.userData.face as number;
      const uv = hit.uv;
      if (!uv) return -1;
      const col = Math.min(this.cubeN - 1, Math.floor(uv.x * this.cubeN));
      const row = Math.min(this.cubeN - 1, Math.floor(uv.y * this.cubeN));
      return face * this.cubeN * this.cubeN + row * this.cubeN + col;
    }
    const triangle = hit.faceIndex ?? -1;
    return this.triangleCells[triangle] ?? -1;
  }

  dispose(): void {
    cancelAnimationFrame(this.rafHandle);
    this.resizeObserver.disconnect();
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
    const dom = this.renderer.domElement;
    this.controls.dispose();
    this.clearBoard();
    this.renderer.dispose();
    dom.remove();
  }
}
