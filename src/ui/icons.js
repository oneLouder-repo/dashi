import { svg } from '../core/svg.js';
import { PHOSPHOR } from './phosphor.js';

/**
 * Monochrome line icons on a 24×24 grid, drawn with currentColor so they
 * follow the text colour. A tool's `icon` can be one of these names or raw
 * SVG path data.
 */
export const ICONS = {
  scissors: 'M6 9 A3 3 0 1 0 6 3 A3 3 0 1 0 6 9 Z M6 21 A3 3 0 1 0 6 15 A3 3 0 1 0 6 21 Z M8.5 7.5 L20 18 M8.5 16.5 L20 6',
  skipBack: 'M6 5 V19 M19 5 L9 12 L19 19 Z',
  waveform: 'M3 12 H5 M7 8 V16 M11 4 V20 M15 7 V17 M19 10 V14 M21 12 H21',
  sun: 'M12 3 V5 M12 19 V21 M3 12 H5 M19 12 H21 M5.6 5.6 L7 7 M17 17 L18.4 18.4 M5.6 18.4 L7 17 M17 7 L18.4 5.6 M12 8 A4 4 0 1 0 12 16 A4 4 0 1 0 12 8 Z',
  moon: 'M19.5 14.6 A7.5 7.5 0 0 1 9.4 4.5 A7.5 7.5 0 1 0 19.5 14.6 Z',
  listBullets: 'M9.5 6 H20 M9.5 12 H20 M9.5 18 H20 M4.6 5.4 h0.8 v0.8 h-0.8 Z M4.6 11.4 h0.8 v0.8 h-0.8 Z M4.6 17.4 h0.8 v0.8 h-0.8 Z',
  listNumbers: 'M10 6 H20 M10 12 H20 M10 18 H20 M4 4.8 L5.4 4 V8.4 M3.8 14.6 Q5.4 13.4 6.2 14.6 Q6.6 15.6 3.8 18.8 H6.4',
  alignLeft: 'M4 6 H20 M4 10 H14 M4 14 H20 M4 18 H14',
  alignCenter: 'M4 6 H20 M7 10 H17 M4 14 H20 M7 18 H17',
  alignRight: 'M4 6 H20 M10 10 H20 M4 14 H20 M10 18 H20',
  eraser: 'M9 20 H20 M4.5 15.5 L14 6 L19.5 11.5 L11 20 H9 Z M9.2 10.8 L14.7 16.3',
  select: 'M6 3 L18 13 L12.5 13.8 L15.5 20 L13 21 L10 14.8 L6 18.5 Z',
  actor: 'M4 7 H20 V17 H4 Z',
  agent: 'M4 7 H20 V17 H4 Z M20 7 H15 L20 12 Z',
  dataviz: 'M12 9.5 A2.5 2.5 0 1 0 12.01 9.5 Z M5 5 A1.6 1.6 0 1 0 5.01 5 Z M19 5 A1.6 1.6 0 1 0 19.01 5 Z M5 19 A1.6 1.6 0 1 0 5.01 19 Z M19 19 A1.6 1.6 0 1 0 19.01 19 Z M6.3 6.3 L10.2 10.2 M17.7 6.3 L13.8 10.2 M6.3 17.7 L10.2 13.8 M17.7 17.7 L13.8 13.8',
  tidy: 'M4 4 H10 V10 H4 Z M14 4 H20 V10 H14 Z M4 14 H10 V20 H4 Z M14 14 H20 V20 H14 Z',
  connect: 'M5 19 L18 6 M10 6 H18 V14',
  pan: 'M12 3 V21 M3 12 H21 M12 3 L9.5 5.5 M12 3 L14.5 5.5 M12 21 L9.5 18.5 M12 21 L14.5 18.5 M3 12 L5.5 9.5 M3 12 L5.5 14.5 M21 12 L18.5 9.5 M21 12 L18.5 14.5',
  eye: 'M2 12 C5 6.5 8.5 5 12 5 S19 6.5 22 12 C19 17.5 15.5 19 12 19 S5 17.5 2 12 Z M12 9 A3 3 0 1 0 12.01 9 Z',
  eyeOff: 'M2 12 C5 6.5 8.5 5 12 5 S19 6.5 22 12 C19 17.5 15.5 19 12 19 S5 17.5 2 12 Z M4 4 L20 20',
  lock: 'M6 11 H18 V20 H6 Z M8.5 11 V8 A3.5 3.5 0 0 1 15.5 8 V11',
  unlock: 'M6 11 H18 V20 H6 Z M8.5 11 V8 A3.5 3.5 0 0 1 15.2 6.5',
  plus: 'M12 5 V19 M5 12 H19',
  check: 'M5 12.5 L10 17.5 L19 7',
  download: 'M12 4 V15 M7 10.5 L12 15.5 L17 10.5 M5 20 H19',
  chevronDown: 'M6 9 L12 15 L18 9',
  menu: 'M4 7 L20 7 M4 12 L20 12 M4 17 L20 17',
  chevronUp: 'M6 15 L12 9 L18 15',
  chevronRight: 'M9 6 L15 12 L9 18',
  chevronLeft: 'M15 6 L9 12 L15 18',
  close: 'M6 6 L18 18 M18 6 L6 18',
  fit: 'M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15',
  home: 'M4 11 L12 4 L20 11 M6 9.5 V20 H18 V9.5',
  mapper: 'M6 7 A2.5 2.5 0 1 0 6.01 7 Z M18 6 A2.5 2.5 0 1 0 18.01 6 Z M12 18 A2.5 2.5 0 1 0 12.01 18 Z M8 8.5 L11 16 M16.5 8 L13 16 M8.5 6.5 H15.5',
  strategy: 'M12 3 V8 M6 8 H18 M6 8 V12 M18 8 V12 M3 12 H9 V16 H3 Z M15 12 H21 V16 H15 Z M9 3 H15 V6 H9 Z M18 16 V19 H14 V21 H22 V19',
  org: 'M8 8 A3 3 0 1 0 8.01 8 Z M17 9 A2.5 2.5 0 1 0 17.01 9 Z M2.5 20 C3 15.5 5 14 8 14 S13 15.5 13.5 20 M14 14.5 C14.8 13.6 15.8 13.2 17 13.2 C19.5 13.2 21.2 15 21.5 19',
  timeline: 'M3 12 H21 M7 9 V15 M12 10 V14 M17 8 V16',
  trash: 'M4 7 H20 M9 7 V4 H15 V7 M6 7 L7 20 H17 L18 7',
  palette: 'M12 3 C6.5 3 3 7 3 11.5 C3 16 6.5 20 11 20 C12.5 20 13 19 12.5 17.8 C12 16.5 12.8 15.5 14 15.5 H16.5 C19 15.5 21 13.5 21 11 C21 6.5 17 3 12 3 Z M7.5 11 A1 1 0 1 0 7.51 11 Z M10.5 7 A1 1 0 1 0 10.51 7 Z M15.5 7.5 A1 1 0 1 0 15.51 7.5 Z',
  globe: 'M12 3 A9 9 0 1 0 12.01 3 Z M3 12 H21 M12 3 C9 6 9 18 12 21 M12 3 C15 6 15 18 12 21',
  doc: 'M6 3 H14 L19 8 V21 H6 Z M14 3 V8 H19 M9 13 H16 M9 17 H16',
  link: 'M10 14 L14 10 M8.5 11.5 L6 14 A3 3 0 0 0 10 18 L12.5 15.5 M11.5 8.5 L14 6 A3 3 0 0 1 18 10 L15.5 12.5',
  book: 'M4 5 C7 4 10 4.5 12 6 C14 4.5 17 4 20 5 V19 C17 18 14 18.5 12 20 C10 18.5 7 18 4 19 Z M12 6 V20',
  media: 'M3 5 H21 V19 H3 Z M10 9 V15 L15 12 Z',
  person: 'M12 8 A3.5 3.5 0 1 0 12.01 8 Z M5 20 C5.5 15.5 8 14 12 14 S18.5 15.5 19 20',
  chart: 'M4 4 V20 H20 M8 16 V12 M12 16 V8 M16 16 V11',
  mic: 'M9 5 A3 3 0 0 1 15 5 V11 A3 3 0 0 1 9 11 Z M5.5 10.5 A6.5 6.5 0 0 0 18.5 10.5 M12 17 V21 M8 21 H16',
  news: 'M4 5 H17 V19 H6 A2 2 0 0 1 4 17 Z M17 9 H20 V17 A2 2 0 0 1 16 19 M7 9 H14 M7 12 H14 M7 15 H11',
  workbench: 'M3 10 H21 V13 H3 Z M5 13 V20 M19 13 V20 M5 17 H19 M7 10 V6 H11 V10 M14.5 10 L16 4.5 L18 5 L17 10',
  studio: 'M3 4 H21 V16 H3 Z M7 20 H17 M12 16 V20 M7 8 H10 V11 H7 Z M14 8 H17 V11 H14 Z M10 9.5 H14',
  gift: 'M4 9 H20 V13 H4 Z M5 13 V20 H19 V13 M12 9 V20 M12 9 C10 5 6.5 5 7 7.5 C7.3 9 12 9 12 9 C14 5 17.5 5 17 7.5 C16.7 9 12 9 12 9',
  story: 'M4 4 H11 V20 H4 Z M13 4 H20 V9 H13 Z M13 11 H20 V20 H13 Z M6 8 H9 M6 11 H9 M6 14 H8',
  star: 'M12 3.5 L14.6 9 L20.5 9.6 L16 13.6 L17.3 19.5 L12 16.5 L6.7 19.5 L8 13.6 L3.5 9.6 L9.4 9 Z',
  upload: 'M12 16 V4 M7 9 L12 4 L17 9 M4 16 V20 H20 V16',
  radio: 'M4 9 H20 V20 H4 Z M7 9 L17 4 M8 14.5 A2 2 0 1 0 8.01 14.5 Z M13 13 H17 M13 16 H17',
  help: 'M12 3 A9 9 0 1 0 12.01 3 Z M9.5 9.5 A2.5 2.5 0 1 1 12 12 V14 M12 17 V17.5',
  play: 'M7 4 V20 L20 12 Z',
  pause: 'M7 4 H10 V20 H7 Z M14 4 H17 V20 H14 Z',
  rss: 'M5 5 A14 14 0 0 1 19 19 M5 10 A9 9 0 0 1 14 19 M6 18 A1 1 0 1 0 6.01 18 Z',
  settings: 'M12 9 A3 3 0 1 0 12.01 9 Z M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22 M4.9 4.9 L7 7 M17 17 L19.1 19.1 M4.9 19.1 L7 17 M17 7 L19.1 4.9',
  swap: 'M4 8 H18 L14 4 M20 16 H6 L10 20',
  // Where a panel sits: docked left, floating, docked right.
  dockLeft: 'M3 4 H21 V20 H3 Z M9 4 V20 M5 7 H7 M5 10 H7',
  dockRight: 'M3 4 H21 V20 H3 Z M15 4 V20 M17 7 H19 M17 10 H19',
  float: 'M3 4 H21 V20 H3 Z M8 8 H16 V15 H8 Z',
  alert: 'M12 3 L22 20 H2 Z M12 9 V14 M12 17 V17.5',
  spark: 'M12 2 V7 M12 17 V22 M2 12 H7 M17 12 H22 M5 5 L8.5 8.5 M15.5 15.5 L19 19 M5 19 L8.5 15.5 M15.5 8.5 L19 5',
  tag: 'M3 12 V4 H11 L20 13 L13 20 Z M7.5 8.5 A1 1 0 1 0 7.51 8.5 Z',
  deviceMobile: 'M7 2.5 H17 V21.5 H7 Z M11 18.5 H13',
  deviceDesktop: 'M3 4 H21 V16 H3 Z M8 20 H16 M12 16 V20',
  // EoViz: water, air, soil, the lab.
  drop: 'M12 3 C9 7.5 6 10.6 6 14 A6 6 0 0 0 18 14 C18 10.6 15 7.5 12 3 Z M9.2 14.5 A2.8 2.8 0 0 0 12 17.3',
  wind: 'M3 9 H14.5 A2.5 2.5 0 1 0 12 6.5 M3 13 H18.5 A2.5 2.5 0 1 1 16 15.5 M3 17 H10',
  leaf: 'M5 19 C5 10 10 5 20 4 C19 14 14 19 5 19 Z M5 19 L13 11',
  flask: 'M9.5 3 H14.5 M10.5 3 V9 L5 19 A1.4 1.4 0 0 0 6.2 21 H17.8 A1.4 1.4 0 0 0 19 19 L13.5 9 V3 M7.5 15 H16.5',
  waves: 'M3 8 C5.5 6 7 10 9.5 8 S13.5 6 16 8 S19 10 21 8 M3 13 C5.5 11 7 15 9.5 13 S13.5 11 16 13 S19 15 21 13 M3 18 C5.5 16 7 20 9.5 18 S13.5 16 16 18 S19 20 21 18',
  ticket: 'M3 7 H21 V10 A2 2 0 0 0 21 14 V17 H3 V14 A2 2 0 0 0 3 10 Z M14 7 V17',
};

/**
 * Dashi's own section icons (the "Grid" direction): circles, squares and
 * straight lines on a 4px grid, flat ends, one accent piece in the
 * section's tone (--accent, else the text colour). Raw SVG on 24×24.
 */
const AC = 'class="accent-stroke"';
const ACF = 'class="accent-fill"';
export const SECTION_ICONS = {
  'sec-home': `<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><path d="M13 20 A7 7 0 0 1 20 13 V20 Z" ${ACF}/>`,
  'sec-mapper': `<path d="M8.7 7.3 L15.3 7.3 M7 9.2 L10.6 15.2 M17 9.2 L13.4 15.2"/><circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="7" r="2.5"/><circle cx="12" cy="18" r="2.5" ${ACF}/>`,
  'sec-strategy': `<path d="M3 20 H8 V15 H13 V10 H17"/><circle cx="19" cy="6" r="2.5" ${AC}/><path d="M3 4 V20" stroke-dasharray="1 3"/>`,
  'sec-studio': `<rect x="4" y="4" width="16" height="16"/><path d="M12 4 V20 M4 12 H20"/><circle cx="16" cy="8" r="2" ${ACF}/>`,
  'sec-data': `<path d="M4 20 H20 M7 20 V14 M12 20 V11 M17 20 V13"/><path d="M5 9 L10 6 L14 8 L19 4" ${AC}/>`,
  'sec-podcasts': `<circle cx="12" cy="12" r="4"/><path d="M6.3 6.3 A8 8 0 0 0 6.3 17.7 M17.7 6.3 A8 8 0 0 1 17.7 17.7"/><circle cx="12" cy="12" r="1.5" ${ACF}/>`,
  'sec-library': `<rect x="3" y="5" width="3.5" height="15"/><rect x="7.5" y="3" width="3.5" height="17"/><rect x="12" y="6" width="3" height="14" ${ACF}/><path d="M16.2 7.2 L19.4 6.4 L22 19 L18.8 19.8 Z"/><path d="M2 21 H22"/>`,
  'sec-sites': `<rect x="3" y="4" width="18" height="16"/><path d="M3 8.5 H21"/><circle cx="6" cy="6.25" r="0.4"/><path d="M7 20 A5 5 0 0 1 17 20"/><circle cx="17.5" cy="13" r="2.4" ${ACF}/>`,
  'sec-org': `<rect x="9" y="3" width="6" height="6" ${AC}/><path d="M12 9 V13 M6 13 H18 M6 13 V15 M18 13 V15"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/>`,
  'sec-help': `<path d="M8 8 A4 4 0 1 1 12 12 V14"/><rect x="10.5" y="17" width="3" height="3" ${ACF}/><path d="M3 3 H7 M3 3 V7 M21 3 H17 M21 3 V7 M3 21 H7 M3 21 V17 M21 21 H17 M21 21 V17"/>`,
  'sec-assets': `<path d="M4 8 H20 V20 H4 Z"/><path d="M6 5 H18 M8 2.5 H16"/><circle cx="12" cy="14" r="2.5" ${ACF}/>`,
  'sec-graph': `<path d="M6 6 L12 12 L18 7 M12 12 L7 18 M12 12 L18 17"/><circle cx="6" cy="6" r="2"/><circle cx="18" cy="7" r="2"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="17" r="2"/><circle cx="12" cy="12" r="2.6" ${ACF}/>`,
  'sec-rhizome': `<path d="M2.5 13 C6 11 8 14.5 12 12.5 S18 10.5 21.5 12.5"/><path d="M7 12.2 L5.5 6.5 M7 12.2 L8.5 19 M12 12.5 L13.5 5.5 M16.5 11.6 L18.5 18.5 M16.5 11.6 L15.5 6.5"/><circle cx="12" cy="12.5" r="2.4" ${ACF}/>`,
  'sec-teach': `<path d="M3 6 H21 M3 12 H21 M3 18 H21" stroke-opacity=".35"/><rect x="4" y="4" width="7" height="4" rx="1"/><rect x="9" y="10" width="9" height="4" rx="1" ${ACF}/><rect x="6" y="16" width="5" height="4" rx="1"/><path d="M15 2.5 V21.5"/>`,
  // Lyceum: a portico (open learning, for anyone) with a lit lamp on the step.
  'sec-lyceum': `<path d="M3 9 L12 4 L21 9 Z"/><path d="M5 9.5 V17 M9.7 9.5 V17 M14.3 9.5 V17 M19 9.5 V17"/><path d="M3 17.5 H21 M2 20.5 H22"/><circle cx="12" cy="7.2" r="1.3" ${ACF}/>`,
  'sec-learn': `<path d="M12 5 L2.5 9.5 L12 14 L21.5 9.5 Z"/><path d="M6 11.5 V16 C8.5 18.5 15.5 18.5 18 16 V11.5"/><path d="M21.5 9.5 V15"/><circle cx="21.5" cy="16.5" r="1.6" ${ACF}/>`,
  // EoViz, the eco data lens: a lens over a line of readings, with a leaf in its tone.
  'sec-eoviz': `<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.2 15.2 L20.5 20.5"/><path d="M2.5 13 L6 11 L9 12.5 L12 8 L15 9.5" stroke-opacity=".45"/><path d="M8 13.5 C8 9.8 10 7.8 13.6 7.4 C13.3 11 11.4 13.2 8 13.5 Z" ${AC}/>`,
  // Mobilize, knowledge mobilization: a loop that goes out and comes back, around a seed of knowledge.
  'sec-convene': `<rect x="3.5" y="5" width="17" height="15" rx="1"/><path d="M3.5 9.5 H20.5 M8 3 V6.5 M16 3 V6.5"/><circle cx="9" cy="14.5" r="1.6" ${ACF}/><circle cx="15" cy="14.5" r="1.6" ${ACF}/><path d="M12 13.2 V15.8"/>`,
  'sec-hub': `<circle cx="12" cy="5.5" r="2.4" ${ACF}/><circle cx="5" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 8 V16 M12 11 L5.6 16.1 M12 11 L18.4 16.1"/>`,
  'sec-mobilize': `<path d="M5 12 A7 7 0 0 1 17.5 7.5"/><path d="M19 12 A7 7 0 0 1 6.5 16.5"/><path d="M15.5 4.8 L17.8 7.6 L14.6 8.6"/><path d="M8.5 19.2 L6.2 16.4 L9.4 15.4"/><circle cx="12" cy="12" r="2.6" ${ACF}/>`,
  'sec-groove': `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10 H21"/><rect x="5.6" y="12.6" width="2.6" height="3.8" rx="0.6" ${ACF}/><rect x="10.7" y="12.6" width="2.6" height="3.8" rx="0.6"/><rect x="15.8" y="12.6" width="2.6" height="3.8" rx="0.6" ${ACF}/><circle cx="6.5" cy="7.5" r="0.6"/>`,
  'sec-practice': `<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="4.5" r="2" ${ACF}/><circle cx="5.5" cy="15.8" r="2"/><circle cx="18.5" cy="15.8" r="2" ${ACF}/><path d="M9.6 12.6 H14.4 M12 10.2 V15"/>`,
  'sec-place': `<path d="M3 19.5 C6 17.5 8.5 20.5 12 18.8 S18 17 21 19"/><path d="M12 15.5 C9 12 7.5 9.8 7.5 8 A4.5 4.5 0 0 1 16.5 8 C16.5 9.8 15 12 12 15.5 Z"/><circle cx="12" cy="8" r="1.9" ${ACF}/>`,
  'sec-plugins': `<rect x="4" y="4" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/><path d="M4 13 H11 V20 H4 Z" stroke-dasharray="2 2"/><circle cx="16.5" cy="7.5" r="3.5" ${AC}/>`,
};
// The section names the pages used before: they now draw the Grid icons.
for (const [old, sec] of [['home', 'sec-home'], ['mapper', 'sec-mapper'], ['strategy', 'sec-strategy'], ['studio', 'sec-studio'], ['workbench', 'sec-data'], ['org', 'sec-org']]) {
  SECTION_ICONS[old] = SECTION_ICONS[sec];
}

/** Every icon name: Dashi's section icons, then Phosphor, then the board's own line icons above. */
export const iconNames = () => [...new Set([...Object.keys(SECTION_ICONS), ...Object.keys(PHOSPHOR), ...Object.keys(ICONS)])];

export function icon(nameOrPath, size = 20) {
  if (SECTION_ICONS[nameOrPath]) {
    const el = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'icon icon-grid', 'aria-hidden': 'true' });
    el.innerHTML = SECTION_ICONS[nameOrPath];
    return el;
  }
  if (nameOrPath === 'help') nameOrPath = 'question';
  // The board's own drawing tools keep their line icons; everything else is Phosphor.
  if (PHOSPHOR[nameOrPath] && !BOARD_OWN.has(nameOrPath)) {
    const el = svg('svg', { viewBox: '0 0 256 256', width: size, height: size, class: 'icon icon-ph', 'aria-hidden': 'true' });
    svg('path', { d: PHOSPHOR[nameOrPath] }, el);
    return el;
  }
  const el = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'icon', 'aria-hidden': 'true' });
  svg('path', { d: ICONS[nameOrPath] ?? nameOrPath }, el);
  return el;
}
const BOARD_OWN = new Set(['actor', 'agent']);

/** An icon as SVG text (for places that build HTML strings). */
export const iconSvg = (name, size = 20) => icon(name, size).outerHTML;

// Custom board cursors: a black arrow with a small badge, tip at (3, 2).
const ARROW = 'M3 2 L3 17 L7 13.2 L9.8 19.5 L12.2 18.4 L9.5 12.3 L14.8 12.3 Z';
const BADGES = {
  addActor: '<rect x="15" y="15" width="12" height="12" fill="#fff" stroke="#000" stroke-width="1.4"/><path d="M21 17.5 V24.5 M17.5 21 H24.5" stroke="#000" stroke-width="1.6"/>',
  connect: '<circle cx="17" cy="25" r="2.2" fill="#000"/><path d="M17 25 L26 16 M21 16 H26 V21" fill="none" stroke="#000" stroke-width="1.6"/>',
};

export const CURSORS = Object.fromEntries(
  Object.entries(BADGES).map(([name, badge]) => {
    const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30"><path d="${ARROW}" fill="#000" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/>${badge}</svg>`;
    return [name, `url("data:image/svg+xml,${encodeURIComponent(svgText)}") 3 2, crosshair`];
  }),
);

export function cursorFor(name) {
  return CURSORS[name] ?? name ?? '';
}
