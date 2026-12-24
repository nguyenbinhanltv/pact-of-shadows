/** Renders one bust per echo at load time, so the UI shows the actual models instead of placeholder icons. */
import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3, type WebGLRenderer } from 'three';
import { ECHOES, ELEMENTS, ENEMIES } from '../config/echoes';
import { EchoBody } from '../entities/EchoBody';
import { ARCHETYPES, type ArchetypeId } from '../types';
import type { AssetLibrary } from './AssetLibrary';
import type { DisposalRegistry } from './DisposalRegistry';

const W = 600;
const H = 720;
/** Rendered larger and scaled down: the canvas itself has no MSAA. */
const SUPERSAMPLE = 1.5;

/** Yaw, vertical aim (fraction of height) and framing distance (in heights) per silhouette. */
const FRAMING: Record<ArchetypeId, { yaw: number; aim: number; distance: number }> = {
  wraith_blade: { yaw: 0.5, aim: 0.80, distance: 1.05 },
  void_lancer: { yaw: 0.55, aim: 0.80, distance: 1.0 },
  cinder_hound: { yaw: 0.7, aim: 0.68, distance: 1.75 },
  tide_warden: { yaw: 0.45, aim: 0.76, distance: 1.15 },
  ruin_sovereign: { yaw: 0.45, aim: 0.80, distance: 1.05 },
};

export function renderPortraits(renderer: WebGLRenderer, assets: AssetLibrary, registry: DisposalRegistry): Record<ArchetypeId, string> {
  const scope = registry.scope('portraits');
  const scene = new Scene();
  const key = new DirectionalLight('#ffffff', 2.6);
  key.position.set(2.5, 4, 3);
  scene.add(key, new HemisphereLight('#8f86d8', '#1c1630', 2.2));
  scope.trackObject(scene);
  const camera = new PerspectiveCamera(30, W / H, 0.05, 40);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  renderer.setPixelRatio(1);
  renderer.setSize(W * SUPERSAMPLE, H * SUPERSAMPLE, false);
  renderer.setRenderTarget(null);
  const out = {} as Record<ArchetypeId, string>;
  for (const id of ARCHETYPES) {
    const color = ELEMENTS[ECHOES[id].element].color;
    const body = new EchoBody(id, assets, scope, { rimColor: ENEMIES[id].rim, rimStrength: 1.5, glow: 1.5 }, true);
    body.play('idle', 0);
    for (let i = 0; i < 40; i++) body.update(1 / 60);
    scene.add(body.root);
    scene.background = new Color(color).multiplyScalar(0.16).lerp(new Color('#0a0912'), 0.45);
    const f = FRAMING[id];
    const aim = body.core.getWorldPosition(new Vector3()).setY(body.height * f.aim);
    aim.x *= 0.5;
    camera.position.set(Math.sin(f.yaw), 0.05, Math.cos(f.yaw)).multiplyScalar(f.distance * body.height).add(aim);
    camera.lookAt(aim);
    renderer.clear();
    renderer.render(scene, camera);
    // The drawing buffer is only valid within this task, so copy it straight away.
    ctx.drawImage(renderer.domElement, 0, 0, W, H);
    out[id] = canvas.toDataURL('image/webp', 0.86);
    scene.remove(body.root);
  }
  scope.dispose();
  return out;
}
