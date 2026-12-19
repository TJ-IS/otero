import { CATEGORICAL_COLORS } from '@/lib/chartColors';
import { GRAPH_MIN_ZOOM } from '@/features/authors/useGraphViewport';

export const MAX_COLORED_COMMUNITIES = CATEGORICAL_COLORS.length;
const DEFAULT_ZOOM = 0.78;

export function centeredView(width, height, k = DEFAULT_ZOOM) {
  return {
    x: (width * (1 - k)) / 2,
    y: (height * (1 - k)) / 2,
    k,
  };
}

export function fitView(positions, { width, height }, { rightInset = 0, bottomInset = 0 } = {}) {
  const values = [...positions.values()];
  if (!values.length || width <= 0 || height <= 0) return centeredView(width, height);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of values) {
    const radius = Number(node.radius) || 0;
    minX = Math.min(minX, node.x - radius);
    minY = Math.min(minY, node.y - radius);
    maxX = Math.max(maxX, node.x + radius);
    maxY = Math.max(maxY, node.y + radius);
  }
  const padding = width < 640 ? 24 : 48;
  const availableWidth = Math.max(120, width - rightInset - padding * 2);
  const availableHeight = Math.max(120, height - bottomInset - padding * 2);
  const graphWidth = Math.max(1, maxX - minX);
  const graphHeight = Math.max(1, maxY - minY);
  const k = Math.min(
    1.1,
    Math.max(GRAPH_MIN_ZOOM, Math.min(availableWidth / graphWidth, availableHeight / graphHeight)),
  );
  const screenCenterX = padding + availableWidth / 2;
  const screenCenterY = padding + availableHeight / 2;
  return {
    x: screenCenterX - ((minX + maxX) / 2) * k,
    y: screenCenterY - ((minY + maxY) / 2) * k,
    k,
  };
}

export function communityColor(community) {
  if (!Number.isInteger(community) || community < 0 || community >= MAX_COLORED_COMMUNITIES) {
    return 'hsl(var(--muted-foreground))';
  }
  return CATEGORICAL_COLORS[community];
}
