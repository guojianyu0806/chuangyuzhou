import { stackWave } from './card-layouts.js';
import { TOPIC_ASSIGNMENT_LIMIT } from './workspace-topics-model.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
const degrees = Math.PI / 180;
const card = (x, y, w, h, z = 1, transform = 'none', opacity = 1) =>
  ({ x, y, w, h, z, transform, opacity });

// Hover changes only the painted face. A stationary pointer must not select the
// next card as soon as the lifted face uncovers it.
function lift(item, hovered, count, pixels, radians = 0) {
  item.rest = { y: item.y, z: item.z, radians };
  if (hovered) {
    item.y = Math.max(2, item.y - pixels);
    item.z = count + 1;
    item.transform = 'rotate(0rad)';
  }
  return item;
}

export function hitBoxCard({ items }, x, y) {
  let best = -1, highest = -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i], rest = item.rest;
    if (!rest || rest.z < highest) continue;
    const dx = x - item.x - item.w / 2, dy = y - rest.y - item.h / 2;
    const c = Math.cos(rest.radians), s = Math.sin(rest.radians);
    if (Math.abs(dx * c + dy * s) <= item.w / 2 && Math.abs(dy * c - dx * s) <= item.h / 2) {
      best = i;
      highest = rest.z;
    }
  }
  return best;
}

function stack({ width, height, count, hover }) {
  const gaps = count - 1;
  // Grow title bands with the box. The front card consumes all remaining
  // height. Scroll only when preserving those bands would crush its content.
  const minStep = Math.max(38, Math.round(19 + height * .06 + Math.min(width, height * 2) * .011));
  const minFace = Math.max(96, minStep * 1.5);
  const top = gaps ? Math.max(8, Math.min(height * .042, height - 6 - minFace - gaps * minStep)) : 8;
  const available = height - top - 6;
  const step = gaps ? clamp(Math.floor((available - minFace) / gaps), minStep, minStep + 6) : available;
  const h = Math.max(minFace, available - gaps * step);
  const contentHeight = Math.max(height, top + h + gaps * step + 6);
  const items = Array.from({ length: count }, (_, i) => {
    const inset = 6 + Math.min(4, gaps - i) * Math.max(3, width * .007);
    const item = card(inset, top + i * step, width - 2 * inset, h, i + 1);
    return lift(item, i === hover, count, Math.min(h * .36, step * .74));
  });
  return { items, contentHeight, step, activeIndex: hover >= 0 ? hover : gaps };
}

function wave({ width, height, count, focus }) {
  if (count === 1) {
    return { items: [card(36, 4, width - 42, height - 8)], contentHeight: height,
      pointerY: height / 2, activeIndex: 0 };
  }
  const t = focus / (count - 1);
  const pointerY = 18 + (height - 36) * t;
  const h = Math.max(88, height * Math.max(.48, .72 - count * .06));
  const w = width - 54;
  // When a wide card tilts during the half-index handoff, protect its corners.
  const pad = clamp(w * .006 - h * .005, 4, (height - h) / 2);
  const runway = height - h - 2 * pad;
  const step = Math.max(28, Math.min(runway / (count - 1), height * (count === 2 ? .30 : .17)));
  const activeIndex = Math.round(focus);
  const items = Array.from({ length: count }, (_, i) => {
    const d = i - focus;
    const { openness, offset, scale, rotate } = stackWave(d, h, step);
    // Let non-focal cards leave the window. Keep both contenders in view
    // across the half-index boundary, without snapping the underlying wave.
    const slack = Math.max(0, Math.abs(d) - .5) * (step + h);
    const y = pad + clamp(runway * t + d * step + offset, -slack, runway + slack);
    const transform = 'rotate(' + rotate + 'deg) scale(' + scale + ')';
    return card(36 + 11 * openness, y, w, h, count - Math.abs(i - activeIndex),
      transform, y + h < -12 || y > height + 12 ? 0 : 1);
  });
  return { items, contentHeight: height, pointerY, activeIndex };
}

function fan({ width, height, count, hover }) {
  if (count === 1) {
    const item = lift(card(6, 8, width - 12, height - 14), hover === 0, count, 6);
    return { items: [item], contentHeight: height, activeIndex: 0, rows: 1 };
  }
  // Split large decks before the exposed corners become too narrow to pick.
  const rows = Math.ceil(count / Math.max(3, Math.floor(width / 38)));
  const rowHeight = rows === 1 ? height : Math.max(144, height / rows);
  const contentHeight = Math.max(height, rowHeight * rows);
  const top = Math.max(10, Math.min(rowHeight * .087, width * .18));
  const span = width - 12, depth = rowHeight - top - 6;
  const items = [];
  for (let r = 0; r < rows; r++) {
    const size = Math.ceil((count - items.length) / (rows - r));
    const w = Math.max(Math.min(142, span * .62), span * (.42 + .24 * Math.exp((2 - size) / 3)));
    // A tall card needs a shallower angle to keep its lower corners apart.
    // A short card needs room for the extra height of its rotated title edge.
    const angle = Math.min(28 * degrees, (size - 1) * 9 * degrees,
      .4 * (span - w) / depth, .32 * depth / (w + .26 * (span - w)));
    const sin = Math.sin(angle), cos = Math.cos(angle);
    // Solve the two outer corners against the available width and height.
    // The top-edge midpoints follow one circle. Their corners trace another.
    const outer = (span - w * cos) / (2 * sin);
    const crown = Math.hypot(outer, w / 2) - outer;
    const h = (depth - crown - outer * (1 - cos) - w / 2 * sin) / cos;
    const radius = outer - h / 2;
    const base = r * rowHeight + top + crown;
    for (let k = 0; k < size; k++) {
      const theta = (2 * k / (size - 1) - 1) * angle;
      const x = (width - w) / 2 + radius * Math.sin(theta);
      const y = base + radius * (1 - Math.cos(theta));
      const item = card(x, y, w, h, items.length + 1, 'rotate(' + theta + 'rad)');
      items.push(lift(item, items.length === hover, count, Math.min(y - r * rowHeight - 2, rowHeight * .22), theta));
    }
  }
  return { items, contentHeight, activeIndex: hover, rows };
}

function coverflow({ width, height, count, focus }) {
  const activeIndex = Math.round(focus);
  // Reserve a wing only where a neighbor exists. The projected outside edge
  // of that neighbor stays six pixels inside the box at every resting index.
  const left = Math.min(1, focus), right = Math.min(1, count - 1 - focus);
  const w = (width - 12) / (1 + .37 * (left + right));
  const h = height - 2 * Math.max(5, height * .036);
  const x0 = 6 + left * w * .37;
  const perspective = Math.max(700, w * 3);
  const half = w * .84 / 2, angle = 48 * degrees;
  const offset = w * .87 - half * Math.cos(angle) / (1 - half * Math.sin(angle) / perspective);
  const items = Array.from({ length: count }, (_, i) => {
    const d = i - focus, distance = Math.abs(d);
    const side = Math.min(1, distance), outer = clamp(distance - 1, 0, 1);
    const x = x0 + Math.sign(d) * (offset * side + outer * w * .28);
    const y = (height - h) / 2 + h * .04 * side;
    const yaw = -Math.sign(d) * (side * 48 + outer * 12);
    const scale = 1 - .16 * side - .14 * outer;
    const transform = 'perspective(' + perspective + 'px) rotateY(' + yaw + 'deg) scale(' + scale + ')';
    const opacity = (1 - .12 * side - .4 * outer) * clamp(2 - distance, 0, 1);
    return card(x, y, w, h, count - Math.abs(i - activeIndex), transform, opacity);
  });
  return { items, contentHeight: height, activeIndex };
}

function tiles({ width, height, count, mode }) {
  const timeline = mode === 'timeline';
  const columns = timeline ? 1 : Math.min(count, clamp(Math.floor(width / 192), 1, 3));
  const left = timeline ? 30 : 5, gap = 10;
  const rows = Math.ceil(count / columns);
  // Fill the window with whole rows before allowing internal scrolling.
  const rowsInView = Math.min(rows, Math.max(1, Math.floor(height / (timeline ? 86 : 122))));
  const step = height / rowsInView;
  const items = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const cells = Math.min(columns, count - row * columns);
    const w = (width - left - 5 - (cells - 1) * gap) / cells;
    return card(left + i % columns * (w + gap), 5 + row * step, w, step - gap);
  });
  return { items, columns, rows, contentHeight: Math.max(height, rows * step), activeIndex: -1 };
}

/** Local box coordinates only. Neither the card order nor desktop geometry is mutated. */
export function layoutBoxCards({ mode, width, height, count, focus, hover } = {}) {
  count = clamp(Math.trunc(finite(count, 0)), 0, TOPIC_ASSIGNMENT_LIMIT);
  width = clamp(finite(width, 360), 200, 100000);
  height = clamp(finite(height, 280), 112, 100000);
  if (!count) return { items: [], contentHeight: height, activeIndex: -1, pointerY: height / 2, step: 0 };
  focus = clamp(finite(focus, 0), 0, count - 1);
  hover = Number.isInteger(hover) && hover >= 0 && hover < count ? hover : -1;
  const options = { width, height, count, mode, focus, hover };
  switch (mode) {
    case 'wave': return wave(options);
    case 'fan': return fan(options);
    case 'coverflow': return coverflow(options);
    case 'grid':
    case 'timeline': return tiles(options);
    default: return stack(options);
  }
}
