/** @jsxRuntime automatic */
import type { IconKey } from '@kenyx/shared';
import type { ReactNode } from 'react';

/*
 * Drawings of common goods (hardware, groceries, dairy, electricals, machined parts, jewellery,
 * furniture, clothes, vehicle parts, farm supplies, food) on the icons' 24px grid, and the words that
 * name each. A product card shows the drawing of the product it names; a product nothing here names
 * shows the neutral box, never a drawing of something else (polish.tsx, goodsIcons).
 */
export const GOODS = {
  bolt: <path d="M8 2h8l2 3-2 3H8L6 5zM10 8v11l2 3 2-3V8M10 11l4 1.5M10 14l4 1.5M10 17l4 1.5" />,
  nut: (
    <>
      <path d="M7 3.5h10l5 8.5-5 8.5H7L2 12z" />
      <circle cx="12" cy="12" r="4" />
    </>
  ),
  washer: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
    </>
  ),
  screw: <path d="M5.5 6c0-5 13-5 13 0zM12 2.5V5M10 6v10l2 6 2-6V6M10 9l4 1.5M10 12l4 1.5M10 15l4 1.5" />,
  nail: <path d="M8 3h8M10.8 3v15l1.2 4 1.2-4V3" />,
  hammer: <path d="M4 3h9c4 0 6 2 7 5-2-1-3.5-1-5-1v2H4zM8 9h4v11a2 2 0 0 1-4 0z" />,
  pickaxe: <path d="M2 10C6 3 18 3 22 10c-5-3-15-3-20 0zM10.8 7.7h2.4V21a1.2 1.2 0 0 1-2.4 0z" />,
  shovel: <path d="M9 2h6M12 2v11M8 13h8v4c0 3-2 4-4 5-2-1-4-2-4-5z" />,
  trowel: <path d="M11 13 3 21l-1-9 5-5zM9 11l5-5h4M16 6l4-4 2 2-4 4z" />,
  spanner: <path d="M7 2v5l2 1.5h2L13 7V2a5.5 5.5 0 0 1 0 10v10H7V12A5.5 5.5 0 0 1 7 2zM10 17v2" />,
  screwdriver: <path d="M9 2h6v8l-1.5 2h-3L9 10zM12 12v7M10.5 19h3v3h-3zM12 4v4" />,
  pliers: (
    <>
      <path d="M11 9C7 7 7 4 9 2l2 4M13 9c4-2 4-5 2-7l-2 4M11 12c-4 2-5 5-5 10M13 12c4 2 5 5 5 10" />
      <circle cx="12" cy="10.5" r="2" />
    </>
  ),
  saw: <path d="M9 6l13 8v3l-2-1-2 2-2-2-2 2-2-2-3 2zM9 6H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h5M5 10v4" />,
  tape_measure: (
    <>
      <path d="M3 8a5 5 0 0 1 5-5h3a6 6 0 0 1 6 6v10H3zM17 15h5v4h-5M19.5 15v2" />
      <circle cx="10" cy="10" r="3.5" />
    </>
  ),
  pipe: <path d="M5 6v6a7 7 0 0 0 7 7h6M11 6v5a2 2 0 0 0 2 2h5M4 2h8v4H4zM18 12h4v8h-4z" />,
  hose: (
    <>
      <circle cx="10" cy="10" r="8" />
      <circle cx="10" cy="10" r="4.5" />
      <path d="M10 18h8M18 16h3v4h-3z" />
    </>
  ),
  faucet: <path d="M2 8h11a6 6 0 0 1 6 6v2h-5v-2a1 1 0 0 0-1-1H2zM8 8V4M4.5 4h7M16.5 18.5v3" />,
  valve: <path d="M2 10v8M22 10v8M2 12h4l6 2 6-2h4M2 16h4l6-2 6 2h4M12 14V6M7 4h10v2H7z" />,
  tank: (
    <path d="M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
  ),
  paint: <path d="M4 9h16l-1.5 13h-13zM5 9a7 6 0 0 1 14 0M8 9v5a1.5 1.5 0 0 0 3 0V9" />,
  brush: <path d="M6 2h12v8H6zM6 7h12M10 10v4l-.5 6a2.5 2.5 0 0 0 5 0L14 14v-4" />,
  lock: (
    <>
      <rect x="4" y="10" width="16" height="12" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v3" />
    </>
  ),
  hinge: (
    <path d="M2 4h8v16H2zM14 4h8v16h-8zM10 4h4v5h-4zM10 15h4v5h-4zM6 8h.01M6 16h.01M18 8h.01M18 16h.01" />
  ),
  handle: <path d="M4 2h5v20H4zM9 9h10a2.5 2.5 0 0 1 0 5H9M6.5 5h.01M6.5 19h.01" />,
  chain: <path d="M10 7H7a5 5 0 0 0 0 10h3M14 7h3a5 5 0 0 1 0 10h-3M8 12h8" />,
  wire: (
    <path d="M3 7c0-2 4-3.5 9-3.5S21 5 21 7s-4 3.5-9 3.5S3 9 3 7zM3 7v5c0 2 4 3.5 9 3.5s9-1.5 9-3.5V7M3 12v4c0 2 4 3.5 9 3.5h9" />
  ),
  mesh: <path d="M3 3h18v18H3zM3 12l9-9M3 21 21 3M12 21l9-9M12 3l9 9M3 3l18 18M3 12l9 9" />,
  roll: (
    <path d="M4 7c0-2 3.6-3.5 8-3.5S20 5 20 7s-3.6 3.5-8 3.5S4 9 4 7zM9 7c0-.8 1.3-1.4 3-1.4s3 .6 3 1.4-1.3 1.4-3 1.4S9 7.8 9 7zM4 7v10c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V7" />
  ),
  ladder: <path d="M7 2v20M17 2v20M7 6h10M7 11h10M7 16h10" />,
  bulb: <path d="M9 18h6M10 21.5h4M9 18c0-1.5-.2-2.3-1-3a6.5 6.5 0 1 1 8 0c-.8.7-1 1.5-1 3" />,
  tube_light: <path d="M5 8h14v5H5zM2 9.5h3v2H2zM19 9.5h3v2h-3M8 17l-1 2M12 17v2.5M16 17l1 2" />,
  switch: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <path d="M9 7h6v10H9zM9 12h6" />
    </>
  ),
  plug: <path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5" />,
  fan: (
    <>
      <circle cx="12" cy="12" r="2" />
      <path d="M12 10C8 8 8 2 12 2s4 6 0 8zM13.7 13c4.5-.5 9 3 7.2 6.2-2 3.3-7-.2-7.2-6.2zM10.3 13c-.2 6-5.2 9.5-7.2 6.2C1.3 16 5.8 12.5 10.3 13z" />
    </>
  ),
  battery: <path d="M3 7h18v13H3zM6 7V4h3v3M15 7V4h3v3M6 13h5M15.5 10.5v5M13 13h5" />,
  motor: <path d="M4 8h12v9H4zM16 10.5h3v4h-3M19 12.5h3M6 17v3h8v-3M7 8V5h5v3M7.5 11v3M10 11v3M12.5 11v3" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22M4.9 4.9l2.5 2.5M16.6 16.6l2.5 2.5M4.9 19.1l2.5-2.5M16.6 7.4l2.5-2.5" />
    </>
  ),
  shaft: <path d="M2 10h5v4H2zM7 8h9v8H7zM16 10h6v4h-6zM9.5 12h4" />,
  bush: (
    <path d="M4 6.5C4 4.6 7.6 3 12 3s8 1.6 8 3.5S16.4 10 12 10 4 8.4 4 6.5zM8 6.5C8 5.7 9.8 5 12 5s4 .7 4 1.5S14.2 8 12 8s-4-.7-4-1.5zM4 6.5v11C4 19.4 7.6 21 12 21s8-1.6 8-3.5v-11" />
  ),
  flange: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 5h.01M12 19h.01M5 12h.01M19 12h.01M7 7h.01M17 7h.01M7 17h.01M17 17h.01" />
    </>
  ),
  pulley: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  bearing: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="5" r="1.4" />
      <circle cx="12" cy="19" r="1.4" />
      <circle cx="5" cy="12" r="1.4" />
      <circle cx="19" cy="12" r="1.4" />
    </>
  ),
  bracket: <path d="M3 2h5v14h14v5H3zM8 10l6 6M5.5 6h.01M18 18.5h.01" />,
  housing: (
    <>
      <path d="M2 17h20v4H2zM5 17V9a7 7 0 0 1 14 0v8M4.5 19h.01M19.5 19h.01" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  sheets: <path d="M2 8l6-5h14l-6 5zM2 8v3h14V8M16 11l6-5V3M2 14v3h14l6-5M2 20h14l6-5" />,
  sack: (
    <path d="M7 2h10l-1.5 4C19 9 20.5 12 20.5 16c0 3.5-1.5 6-4.5 6H8c-3 0-4.5-2.5-4.5-6 0-4 1.5-7 5-10zM8.5 6h7M9 14h6" />
  ),
  bottle: <path d="M10 2h4v4l2.5 3.5V20a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V9.5L10 6zM7.5 13h9v5h-9z" />,
  jar: (
    <path d="M6.5 2h11v4h-11zM5 9a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM5 11h14v6H5" />
  ),
  packet: (
    <>
      <path d="M5 2h14l-1 3 1.5 14-1.5 3H6l-1.5-3L6 5zM6 5.5h12M5 18.5h14" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  soap: (
    <>
      <rect x="2" y="11" width="20" height="10" rx="4" />
      <path d="M8 16h8" />
      <circle cx="8" cy="5.5" r="2.5" />
      <circle cx="14.5" cy="4" r="1.5" />
      <circle cx="17" cy="8" r="1" />
    </>
  ),
  broom: <path d="M12 2v9M8 11h8l3 11H5zM9 15l-1 7M12 15v7M15 15l1 7" />,
  biscuit: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8 8h.01M14 7h.01M17 12h.01M12 12h.01M7 14h.01M11 17h.01M15 16.5h.01" />
    </>
  ),
  bread: <path d="M5 11a4.5 4.5 0 0 1 2-8h10a4.5 4.5 0 0 1 2 8v10H5zM9 11v6M15 11v6" />,
  cake: <path d="M3 12h18v9H3zM3 16c2 2 4 2 6 0 2 2 4 2 6 0 2 2 4 2 6 0M12 12V7M12 2c-2 3 2 3 0 5" />,
  sweets: (
    <>
      <circle cx="7.5" cy="14" r="3.5" />
      <circle cx="16.5" cy="14" r="3.5" />
      <circle cx="12" cy="7" r="3.5" />
      <path d="M2 18h20l-3 3H5z" />
    </>
  ),
  chocolate: <path d="M5 3h14v18H5zM12 3v18M5 9h14M5 15h14" />,
  ice_cream: <path d="M7 10a5 5 0 0 1 10 0M5 10h14l-7 12zM9 10l5 7M15 10l-5 7" />,
  milk: (
    <path d="M9 2h6v3H9zM9 5v2l-3 4v9a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-9l-3-4V5M6 14c2-1.5 4 1.5 6 0s4-1.5 6 0" />
  ),
  bowl: <path d="M2 11h20c0 5-3 8-6 9v2H8v-2c-3-1-6-4-6-9zM6 11c0-3 3-5 6-5s6 2 6 5" />,
  slab: <path d="M2 10l5-5h15v8l-5 5H2zM2 10h15v8M17 10l5-5M7 10v8" />,
  glass: <path d="M5 4h14l-2.5 18h-9zM6 10h12M13 4l2-3" />,
  fruit: (
    <path d="M12 7c-4-2.5-9-.5-9 5 0 5 3.5 10 6.5 10 1 0 1.5-.5 2.5-.5s1.5.5 2.5.5c3 0 6.5-5 6.5-10 0-5.5-5-7.5-9-5zM12 7c0-2.5 1-4 3.5-5" />
  ),
  chilli: <path d="M15 6c2 0 4 1.5 4 4 0 6-6 11-15 12 5-3 7-6 7-11 0-3 2-5 4-5zM15 6c0-2 1-3 3-4" />,
  onion: (
    <path d="M12 2c0 5-9 6-9 13 0 4 4 7 9 7s9-3 9-7c0-7-9-8-9-13zM12 8c-3 4-3 10 0 14M12 8c3 4 3 10 0 14" />
  ),
  ring: (
    <>
      <circle cx="12" cy="15.5" r="6.5" />
      <path d="M9 2h6l2.5 3L12 9 6.5 5zM6.5 5h11" />
    </>
  ),
  necklace: <path d="M3 2c0 9 4 14 9 14s9-5 9-14M12 16l3 3-3 4-3-4z" />,
  earring: <path d="M5 4a2 2 0 1 1 3 1.7V8M8 8l3 5-3 8-3-8zM14 4a2 2 0 1 1 3 1.7V8M17 8l3 5-3 8-3-8z" />,
  bangle: (
    <>
      <ellipse cx="12" cy="12" rx="10" ry="7.5" />
      <ellipse cx="12" cy="12" rx="7" ry="4.7" />
    </>
  ),
  sofa: (
    <path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M2 12.5a2.5 2.5 0 0 1 5 0V14h10v-1.5a2.5 2.5 0 0 1 5 0V19H2zM5 19v2M19 19v2" />
  ),
  chair: <path d="M7 2h10v10H7zM5 12h14v4H5zM7 16v6M17 16v6" />,
  table: <path d="M2 6h20v4H2zM5 10v11M19 10v11M5 15h14" />,
  bed: <path d="M2 4v17M2 17h20v4M22 17v-4a3 3 0 0 0-3-3H9v7M2 12h4a2 2 0 0 0 0-4H2" />,
  cupboard: <path d="M4 2h16v18H4zM12 2v18M10 10v3M14 10v3M6 20v2M18 20v2" />,
  shelf: <path d="M4 2v20M20 2v20M4 4h16M4 11h16M4 18h16M7 7v4M10 8v3M15 14v4M18 14v4" />,
  door: <path d="M5 22V2h14v20M2 22h20M15.5 12v1.5" />,
  trousers: <path d="M6 2h12l2 20h-5.5L12 10 9.5 22H4zM6 6h12M12 2v8" />,
  fabric: <path d="M3 5h18v5H3zM3 10h18v5H3zM3 15h18v5H3zM16 5v15" />,
  dress: <path d="M9 2l3 2.5L15 2l3 6-2.5 2L20 22H4l4.5-12L6 8zM8.5 10h7" />,
  shoe: <path d="M2 7h7l3.5 4.5 6.5 2a3 3 0 0 1 3 3V19H2zM2 16h20" />,
  tyre: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="1.5" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.7 1.7M17.3 17.3 19 19M5 19l1.7-1.7M17.3 6.7 19 5" />
    </>
  ),
  brake: (
    <>
      <circle cx="12" cy="14" r="8" />
      <circle cx="12" cy="14" r="3" />
      <path d="M3 5a13 13 0 0 1 18 0l-3 3a9 9 0 0 0-12 0z" />
    </>
  ),
  filter: <path d="M5 2h14v4H5zM6 6h12v12H6zM8 18h8v4H8zM9.5 6v12M12 6v12M14.5 6v12" />,
  helmet: <path d="M2 14a10 10 0 0 1 20 0v5h-8l-2.5-6H2zM11.5 13H22M2 14v3h4" />,
  spark_plug: <path d="M10 2h4v4h-4zM8.5 6h7v5h-7zM7 11h10v4H7zM9.5 15v5h5v-5M12 20v2h4" />,
  mirror: <path d="M4 4h13a4 4 0 0 1 4 4v2a5 5 0 0 1-5 5H7a4 4 0 0 1-4-4zM9 15l-2 7M7 7h3" />,
  seedling: <path d="M12 22v-9M12 13c0-5-4-7-10-7 0 5 4 7 10 7zM12 16c0-4 4-6 10-6 0 5-5 6-10 6z" />,
  sprayer: <path d="M4 9h10v13H4zM7 9V5h4v4M14 13h4l2-7M18.5 3l1 1M21.5 3l-1 1M23 6h-1" />,
  tractor: (
    <>
      <circle cx="7" cy="16" r="5" />
      <circle cx="19" cy="18.5" r="2.5" />
      <path d="M5 11V3h7v7l8 1v5M12 17h4.5M16 10V5" />
    </>
  ),
  fridge: <path d="M6 2h12v19H6zM6 9h12M9 5v2M9 12v4M8 21v1M16 21v1" />,
  washing_machine: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <circle cx="12" cy="14" r="5" />
      <path d="M7 5.5h4M16.5 5.5h.01" />
    </>
  ),
  air_conditioner: <path d="M2 4h20v9H2zM5 10h14M7 16v3M12 16v4M17 16v3" />,
  cooker: (
    <path d="M4 10h16v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3zM3 10h18M7 10a5 4 0 0 1 10 0M12 6V3M1 13h3M20 13h3" />
  ),
  speaker: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <circle cx="12" cy="15" r="4" />
      <circle cx="12" cy="6.5" r="1.5" />
    </>
  ),
  watch: (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 9v3l2 1.5M8.5 6.5 9 2h6l.5 4.5M8.5 17.5 9 22h6l.5-4.5" />
    </>
  ),
  pen: <path d="M3 21l1.5-6L16 3.5a2.8 2.8 0 0 1 4 4L8.5 19.5zM14 5.5l4.5 4.5" />,
  medicine: <path d="M5 11l6-6a5.5 5.5 0 0 1 8 8l-6 6a5.5 5.5 0 0 1-8-8zM8.5 8l7.5 7.5" />,
} satisfies Record<string, ReactNode>;
export type GoodsKey = keyof typeof GOODS;

/** The drawing, or one of the everyday icons that already shows the thing well. */
export type GoodsIcon = GoodsKey | IconKey | 'drill';

/**
 * What names each drawing, as a pattern for whole words. English names end with the thing itself, so
 * only a match at the end of the name counts ("Pipe wrench" is a wrench, "Masala dosa" no spice); of
 * two, the longer one ("Hose pipe" is a hose).
 */
const WORDS: [GoodsIcon, string][] = [
  // Hardware and building
  ['bolt', 'bolts?|studs?|threaded rods?|(?:anchor )?fasteners?|anchors?'],
  ['nut', 'nuts?'],
  ['washer', 'washers?|o[- ]?rings?|gaskets?|(?:oil )?seals?|piston rings?'],
  ['screw', 'screws?|wall plugs?'],
  ['nail', 'nails?|tacks?'],
  ['hammer', '(?:sledge ?)?hammers?|mallets?|hand ?tools?'],
  ['pickaxe', '(?:pick[- ]?)?axes?|mattocks?|kudalis?'],
  ['shovel', 'shovels?|spades?|hoes?|(?:garden|farm|farming) tools?'],
  ['trowel', 'trowels?'],
  ['spanner', 'spanners?|wrench(?:es)?|(?:spanner|tool) (?:sets?|kits?)|tool ?kits?'],
  ['screwdriver', 'screw ?drivers?(?: sets?)?|testers?'],
  ['pliers', 'pliers?|pincers?|wire cutters?'],
  ['saw', '(?:hack ?)?saws?|(?:hack ?)?saw blades?'],
  ['tape_measure', '(?:measuring|measure|measurement|steel|inch) ?tapes?|tape measures?'],
  [
    'pipe',
    'pipes?(?: and fittings?)?|tubes?|(?:pipe|plumbing) (?:fittings?|materials?)|elbows?|tees?|u?pvc|cpvc',
  ],
  [
    'hose',
    'hoses?|(?:garden |water |pvc )*hose ?pipes?|(?:garden|flexible|suction|drip) pipes?|flexible connection pipes?|drip (?:lines?|irrigation(?: kits?)?)',
  ],
  ['faucet', 'faucets?|(?:water )?taps?|bib ?cocks?|pillar cocks?|showers?|bath(?:room)? fittings?'],
  ['valve', 'valves?'],
  ['tank', '(?:water |storage )?tanks?|drums?'],
  ['paint', 'paints?|primers?|emulsions?|enamels?|distempers?|varnish(?:es)?|wood polish|(?:wall )?putty'],
  ['brush', '(?:paint ?)?brush(?:es)?|(?:paint )?rollers?'],
  ['lock', '(?:pad|door )?locks?|latch(?:es)?'],
  ['hinge', 'hinges?'],
  ['handle', '(?:door )?(?:handles?|knobs?)|door fittings?|(?:tower|door) bolts?|aldrops?'],
  ['chain', 'chains?|chain sprockets?'],
  ['wire', '(?:binding )?wires?|cables?|ropes?|cords?|strings?|twines?'],
  ['mesh', '(?:wire )?mesh(?:es)?|(?:shade )?nets?|netting|fencing|jalis?'],
  ['roll', '(?:insulation|electrical|teflon|ptfe|masking|packing|adhesive|cello|duct) tapes?|tapes?'],
  ['ladder', 'ladders?'],
  ['door', '(?:wooden )?doors?|windows?|(?:door )?frames?|shutters?|gates?|grills?'],
  [
    'sheets',
    '(?:(?:metal|steel|iron|gi|aluminium) )?sheets?|plates?|plywood|ply|boards?|laminates?|tiles?|marbles?|granites?|(?:steel |tmt )?bars?|tmt|bricks?|roofing(?: sheets?)?|sand ?papers?|emery papers?',
  ],
  // Electricals
  ['bulb', '(?:led )?(?:bulbs?|lights?)|lamps?|lighting|lanterns?'],
  ['tube_light', 'tube ?lights?|(?:led )?battens?|panel lights?'],
  [
    'switch',
    '(?:modular )?switch(?:es)?|switch ?boards?|regulators?|mcbs?|circuit breakers?|distribution boards?',
  ],
  [
    'plug',
    'plugs?|sockets?|extension (?:boards?|cords?)|(?:power|charging|travel) adapt[eo]rs?|chargers?|(?:bulb |lamp )?holders?|power strips?|plug tops?',
  ],
  ['fan', 'fans?|(?:air )?coolers?|blowers?'],
  ['battery', 'batter(?:y|ies)|inverters?|ups'],
  ['motor', 'motors?|(?:water )?pumps?|pump ?sets?|generators?|compressors?|engines?'],
  // Machined parts
  ['gear', 'gears?|sprockets?|pinions?|gear ?box(?:es)?'],
  ['shaft', 'shafts?|spindles?|axles?|(?:dowel )?pins?|rods?|couplings?'],
  ['bush', 'bush(?:es)?|bushings?|sleeves?|spacers?|collars?|liners?'],
  ['flange', 'flanges?|end plates?'],
  ['pulley', 'pulleys?|wheels?|(?:fan |v[- ]|conveyor )?belts?'],
  ['bearing', 'bearings?'],
  ['bracket', '(?:shelf )?brackets?|clamps?|fixtures?|jigs?'],
  ['housing', '(?:bearing )?housings?|castings?|(?:valve|pump) bod(?:y|ies)'],
  // Groceries and farm
  [
    'sack',
    'cement|sand|rice|basmati|wheat|flours?|atta|maida|besan|sugar|jaggery|salt|pulses?|da+ls?|lentils?|grains?|millets?|bajra|jowar|poha|rava|suji|fertili[sz]ers?|manure|(?:vermi)?compost|urea|(?:cattle |animal )?feeds?|chick ?peas?|chana|toor|moong|urad|rajma|beans',
  ],
  [
    'bottle',
    '(?:edible |cooking |engine |hair )?oils?|lubricants?|grease|ketchups?|sauces?|syrups?|sherbets?|(?:soft |cold )?drinks?|beverages?|colas?|sodas?|juices?|(?:drinking |mineral |packaged )?water|(?:water )?bottles?|shampoos?|phenyls?|(?:floor |toilet )?cleaners?|(?:pest|insect|herb|fung)icides?|crop protection|coolants?|thinners?|adhesives?|glues?|sealants?|perfumes?|attars?|sanitizers?|liquid detergents?|vinegar',
  ],
  ['jar', 'ghee|pickles?|jams?|honey|chutneys?|jars?|containers?|creams?|mukhwas'],
  [
    'packet',
    'namkeens?|farsan|snacks?|chips|wafers?|sev|ganthiya|gathiya|bhujia|che?i?vd[ao]|noodles?|pastas?|vermicelli|papads?|khakhras?|(?:salted|mixed|roasted) nuts|dry ?fruits?(?: and nuts)?|cashews?|cashew nuts?|almonds?|raisins?|peanuts?|groundnuts?|(?:detergent|washing) powders?|detergents?|popcorn|milk powders?|puffs?',
  ],
  ['soap', '(?:bath |washing )?soaps?|detergent (?:bars?|cakes?)|dish ?wash(?: bars?)?'],
  ['broom', 'brooms?|mops?|wipers?|dusters?'],
  [
    'chilli',
    'chill?i(?:es)?|(?:ground |whole )?spices?|masalas?|turmeric|cumin|coriander|(?:red )?chill?i powders?|(?:turmeric|coriander|spice) powders?|seasonings?',
  ],
  ['seedling', '(?:vegetable |cotton |hybrid )?seeds?|saplings?|seedlings?|(?:nursery )?plants?'],
  ['sprayer', 'sprayers?|spray pumps?'],
  ['tractor', 'tractors?|ploughs?|cultivators?|rotavators?|(?:farm )?implements?|trailers?|threshers?'],
  ['leaf', 'herbs?|(?:green )?fodder'],
  ['fruit', 'fruits?|mango(?:es)?|apples?|bananas?|vegetables?|tomato(?:es)?'],
  ['onion', 'onions?|garlic|potato(?:es)?'],
  // Dairy, sweets and food
  ['milk', 'milk|milk pouch(?:es)?'],
  [
    'bowl',
    'curds?|dahi|yogh?urts?|shrikhand|basundi|rabdi|kheer|khichdi|sabzi|sabji|curr(?:y|ies)|soups?|bowls?|paneer butter masala|dal fry|biryanis?|pulao|undhiyu',
  ],
  ['slab', 'paneer|butter|cheese|tofu'],
  [
    'glass',
    'lassi|cha+s|chha+s|buttermilk|(?:milk ?)?shakes?|smoothies?|lemonades?|glass(?:es)?|tumblers?|sugarcane juice',
  ],
  ['coffee', 'teas?|iced teas?|chai|coffees?|tea (?:powders?|leaves)|cups?|mugs?'],
  ['biscuit', 'biscuits?|cookies?|rusks?|toasts?|nankhatai|crackers?'],
  ['bread', 'breads?|buns?|pavs?|loa(?:f|ves)'],
  ['cake', '(?:birthday |cup ?)?cakes?|pastr(?:y|ies)|muffins?'],
  [
    'sweets',
    '(?:milk )?sweets?|mithai|pe(?:n)?das?|barfis?|burfis?|ladd?(?:oo|u)s?|kalakand|mawa|khoa|khoya|milk cakes?|gulab jamuns?|jalebis?|mohanthal|kaju katli|halwa|rasgullas?|chikkis?',
  ],
  ['chocolate', 'chocolates?|cand(?:y|ies)|toffees?'],
  ['ice_cream', 'ice ?creams?|kulfis?'],
  ['utensils', 'utensils?|cutlery|spoons?|thalis?|meals?|combos?|tiffins?|lunch ?boxes'],
  [
    'cooker',
    '(?:pressure |rice )?cookers?|(?:induction )?cook ?tops?|(?:gas )?stoves?|cook ?ware|kitchen ?ware|pots?|pans?|kettles?|mixer grinders?|mixers?|grinders?|ovens?|microwaves?',
  ],
  // Jewellery
  ['ring', '(?:(?:gold|silver|diamond|finger|engagement|wedding|couple) )?rings?'],
  [
    'necklace',
    'necklaces?(?: sets?)?|pendants?(?: sets?)?|mangalsutras?|(?:gold|silver) chains?|bridal (?:sets?|jewell?ery)|chokers?|lockets?',
  ],
  [
    'earring',
    'ear ?rings?|jhumkas?|ear ?studs?|(?:diamond|gold|silver) studs?|ear ?tops?|nose ?(?:pins?|rings?)',
  ],
  ['bangle', 'bangles?|bracelets?|kadas?|anklets?|payals?'],
  ['gem', 'gemstones?|diamonds?|(?:(?:gold|silver) )?coins?|jewell?ery'],
  // Furniture
  ['sofa', 'sofas?(?: sets?)?|sofa cum beds?|couch(?:es)?|recliners?'],
  ['chair', '(?:office |dining )?chairs?|stools?|bench(?:es)?'],
  ['table', '(?:dining |coffee |study |cent(?:er|re) )?tables?|desks?|dining (?:table )?sets?|counters?'],
  ['bed', 'beds?|cots?|mattress(?:es)?|pillows?|diwans?'],
  [
    'cupboard',
    'cupboards?|wardrobes?|almirahs?|almiras?|(?:kitchen )?cabinets?|lockers?|modular kitchens?|tv units?|dressing tables?|chest of drawers',
  ],
  ['shelf', '(?:book ?)?shel(?:f|ves)|(?:shoe )?racks?|book ?cases?|display units?'],
  // Clothes
  [
    'shirt',
    '(?:t[- ]?)?shirts?|jackets?|sweaters?|(?:school )?uniforms?|kurtas?|(?:kids|men.?s|mens) ?wear|garments?|blouses?|suits?|blazers?|hoodies?|kids clothing',
  ],
  ['trousers', 'trousers?|pants?|jeans|leggings?|shorts|pyjamas?'],
  ['dress', 'dress(?:es)?|kurtis?|gowns?|lehengas?|chaniya cholis?|frocks?|salwar suits?|skirts?'],
  [
    'fabric',
    'sarees?|saris?|dupattas?|fabrics?|cloths?|dress materials?|bed ?sheets?|towels?|curtains?|blankets?|shawls?|stoles?|tarpaulins?|carpets?|(?:floor )?mats?|seat covers?',
  ],
  ['shoe', 'shoes?|footwear|sandals?|slippers?|chappals?|(?:gum ?)?boots?'],
  ['shopping_bag', '(?:hand|school|carry)? ?bags?|purses?|backpacks?|wallets?'],
  ['watch', '(?:smart ?)?watch(?:es)?|(?:wall )?clocks?'],
  // Vehicles
  ['tyre', 't[iy]res?|alloy wheels?|(?:inner|tyre) tubes?'],
  ['brake', 'brakes?|brake (?:pads?|shoes?|discs?|parts)|clutch(?:es)?|clutch plates?'],
  ['filter', '(?:oil |air |fuel |water )?filters?|water purifiers?'],
  ['helmet', '(?:safety )?helmets?'],
  ['spark_plug', 'spark plugs?'],
  ['mirror', '(?:side |rear view )?mirrors?'],
  // Electronics and the rest
  ['fridge', 'fridges?|refrigerators?|(?:deep )?freezers?'],
  ['washing_machine', 'washing machines?'],
  ['air_conditioner', 'air conditioners?|acs?'],
  ['speaker', '(?:bluetooth )?speakers?|home theatres?|sound ?bars?|amplifiers?'],
  ['laptop', 'laptops?'],
  ['monitor', 'monitors?|televisions?|(?:(?:led|smart) )?tvs?|desktops?|(?:desktop )?computers?|displays?'],
  [
    'smartphone',
    '(?:smart ?|mobile )?phones?|mobiles?|(?:phone|mobile) covers?|screen guards?|mobile accessories',
  ],
  ['cpu', 'processors?|motherboards?|graphics cards?|control panels?'],
  ['hard_drive', 'hard (?:drives?|disks?)|ssds?|pen ?drives?|memory cards?'],
  ['printer', 'printers?|toners?|(?:ink )?cartridges?|scanners?'],
  ['wifi', '(?:wi-?fi )?routers?|modems?'],
  ['headphones', '(?:head|ear) ?phones?|ear ?buds?|headsets?|neck ?bands?'],
  ['gamepad', 'game ?pads?|gaming consoles?|joysticks?'],
  ['projector', 'projectors?'],
  ['camera', '(?:cctv |security )?cameras?|cctv|webcams?'],
  ['drill', 'drills?|drill(?:ing)? machines?|drill bits?(?: sets?)?|power tools?|angle grinders?'],
  ['scissors', 'scissors?|shears?|pruners?|knives|knife|sickles?'],
  ['pen', 'pens?|pencils?|markers?'],
  ['book', 'books?|note ?books?|registers?|diar(?:y|ies)'],
  ['medicine', 'medicines?|capsules?|ointments?'],
  ['package', 'box|boxes|cartons?'],
];
/** Words after the product that do not change what it is: "Earring sets", "Bolts 12 mm". */
const TAIL = '(?:[\\s,-]+(?:sets?|packs?|pairs?|pieces?|mm|inch|kg|ml|litres?|\\d\\S*))*[\\s.,]*$';
const RULES = WORDS.map(
  ([icon, words]) => [icon, new RegExp(`(?:^|[^a-z0-9])(${words})${TAIL}`, 'i')] as const,
);

/** In a jeweller's list these short words mean jewellery; anywhere else a plain ring is a machine part. */
const JEWELLERY: Partial<Record<GoodsIcon, GoodsIcon>> = { chain: 'necklace', bolt: 'earring' };

/** The drawing of the product a name speaks of, or null when none is sure. */
export function goodsIn(text: string, jewellery = false): GoodsIcon | null {
  // "Switches for homes", "Rice in bags": the product stands before the words that say where or how
  const name = text.replace(/\([^)]*\)/g, ' ').split(/\s(?:for|in|with|from|of|to|by)\s/i)[0]!;
  let best: { icon: GoodsIcon; words: string } | null = null;
  for (const [icon, pattern] of RULES) {
    const words = pattern.exec(name)?.[1];
    if (words && (!best || words.length > best.words.length)) best = { icon, words };
  }
  if (!best) return null;
  if (jewellery) return JEWELLERY[best.icon] ?? best.icon;
  return /^rings?$/i.test(best.words) ? 'washer' : best.icon;
}
