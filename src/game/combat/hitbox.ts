import { MathUtils } from 'three';
import type { HitShape } from '../types';

/** Does a circle of radius `pr` at (px, pz) touch the footprint cast from (ax, az) towards `yaw`? */
export function inHitbox(shape: HitShape, ax: number, az: number, yaw: number, px: number, pz: number, pr: number): boolean {
  const dx = px - ax;
  const dz = pz - az;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const forward = dx * sin + dz * cos;
  const side = dx * cos - dz * sin;
  switch (shape.kind) {
    case 'arc': {
      const dist = Math.hypot(dx, dz);
      if (dist > shape.radius + pr) return false;
      if (dist <= pr || shape.angle >= 360) return true;
      // Widen the wedge by the angle the target's own radius covers.
      const slack = Math.asin(Math.min(1, pr / dist));
      return Math.abs(Math.atan2(side, forward)) <= MathUtils.degToRad(shape.angle / 2) + slack;
    }
    case 'line':
      return forward >= -pr && forward <= shape.length + pr && Math.abs(side) <= shape.width / 2 + pr;
    case 'circle':
      return Math.hypot(forward - shape.offset, side) <= shape.radius + pr;
  }
}
