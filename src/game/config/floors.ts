import type { ArchetypeId } from '../types';

export interface FloorPalette {
  /** Emissive trims, runes, crystals. */
  glow: string;
  /** Sky zenith, horizon and the corona around the eclipse. */
  zenith: string;
  horizon: string;
  corona: string;
  fog: string;
  key: string;
  ambientSky: string;
  ambientGround: string;
  stone: string;
}

export interface FloorDef {
  index: number;
  name: string;
  subtitle: string;
  waves: readonly (readonly ArchetypeId[])[];
  /** Offered in the draft when nothing was collected on the floor. */
  coreFallback: ArchetypeId;
  palette: FloorPalette;
}

export const FLOORS: readonly FloorDef[] = [
  {
    index: 1, name: 'Ashen Threshold', subtitle: 'Ngưỡng Tro Tàn',
    waves: [['wraith_blade'], ['wraith_blade', 'cinder_hound']],
    coreFallback: 'wraith_blade',
    palette: { glow: '#7a42ff', zenith: '#0b0818', horizon: '#3a2470', corona: '#b48bff', fog: '#1a1232', key: '#dcd0ff', ambientSky: '#7565c4', ambientGround: '#251a3c', stone: '#ffffff' },
  },
  {
    index: 2, name: 'Cinder Kennel', subtitle: 'Chuồng Than Hồng',
    waves: [['cinder_hound', 'cinder_hound'], ['cinder_hound', 'cinder_hound', 'wraith_blade']],
    coreFallback: 'cinder_hound',
    palette: { glow: '#ff5a1c', zenith: '#120709', horizon: '#6a2416', corona: '#ffb067', fog: '#2a1010', key: '#ffdcc0', ambientSky: '#a2604f', ambientGround: '#36161a', stone: '#ffe6da' },
  },
  {
    index: 3, name: 'Lancer Vault', subtitle: 'Hầm Thương Hư Không',
    waves: [['void_lancer'], ['void_lancer', 'wraith_blade', 'wraith_blade']],
    coreFallback: 'void_lancer',
    palette: { glow: '#4a64ff', zenith: '#050a1c', horizon: '#1d3678', corona: '#9db6ff', fog: '#0f1836', key: '#d2deff', ambientSky: '#5c76c8', ambientGround: '#161d3e', stone: '#e4eaff' },
  },
  {
    index: 4, name: 'Drowned Bastion', subtitle: 'Pháo Đài Chìm',
    waves: [['tide_warden'], ['tide_warden', 'void_lancer', 'cinder_hound']],
    coreFallback: 'tide_warden',
    palette: { glow: '#12d8c6', zenith: '#03121a', horizon: '#0e4f5a', corona: '#8ff7e6', fog: '#08242c', key: '#d2fff6', ambientSky: '#4b9ca4', ambientGround: '#0f2c36', stone: '#dcfaf6' },
  },
  {
    index: 5, name: 'Throne of Ruin', subtitle: 'Ngai Vàng Tàn Phế',
    waves: [['ruin_sovereign']],
    coreFallback: 'ruin_sovereign',
    palette: { glow: '#ff2340', zenith: '#0f0408', horizon: '#5c0f20', corona: '#ff8a70', fog: '#240911', key: '#ffd5cc', ambientSky: '#96505f', ambientGround: '#320f1b', stone: '#ffe2e2' },
  },
];
