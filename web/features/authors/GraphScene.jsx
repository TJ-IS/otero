import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_COLORED_COMMUNITIES, communityColor } from './graphView';

function graphLabel(name, unnamedLabel) {
  const value = name || unnamedLabel;
  return value.length > 22 ? `${value.slice(0, 21)}…` : value;
}

export const GraphScene = memo(function GraphScene({
  nodes,
  edges,
  positions,
  neighborIds,
  matchedIds,
  hoveredId,
  selectedId,
  keyboardFocusId,
  onHover,
  onSelect,
  onOpenAuthor,
  onFocusNode,
  onEnsureVisible,
  onKeyboardFocus,
  onKeyboardMove,
  dragMovedRef,
}) {
  const { t } = useTranslation('dashboard');
  const unnamedLabel = t('authors.unnamed');

  return (
    <>
      <g>
        {edges.map((edge) => {
          const source = positions.get(edge.source);
          const target = positions.get(edge.target);
          if (!source || !target) return null;
          const dimmed =
            neighborIds && !(neighborIds.has(edge.source) && neighborIds.has(edge.target));
          return (
            <line
              key={`${edge.source}-${edge.target}`}
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              stroke="hsl(var(--muted-foreground))"
              strokeWidth={Math.min(2.5, 0.45 + Math.sqrt(edge.weight) * 0.45)}
              strokeOpacity={dimmed ? 0.035 : Math.min(0.58, 0.12 + edge.weight * 0.1)}
            />
          );
        })}
      </g>

      <g>
        {nodes.map((node) => {
          const position = positions.get(node.id);
          if (!position) return null;
          const isHovered = hoveredId === node.id;
          const isSelected = selectedId === node.id;
          const isKeyboardTarget = keyboardFocusId === node.id;
          const isMatched = matchedIds?.has(node.id);
          const dimmedByFocus = neighborIds && !neighborIds.has(node.id);
          const dimmedBySearch =
            !neighborIds && matchedIds && matchedIds.size > 0 && !isMatched && !isSelected;
          const dimmed = dimmedByFocus || dimmedBySearch;
          const fill = communityColor(node.community);
          const mutedCommunity = node.community < 0 || node.community >= MAX_COLORED_COMMUNITIES;
          const showLabel = position.radius > 16 || isHovered || isSelected || isMatched;
          const displayName = node.name || unnamedLabel;
          const degree = node.metrics?.degree || 0;
          return (
            <g
              key={node.id}
              transform={`translate(${position.x},${position.y})`}
              role="button"
              tabIndex={isKeyboardTarget ? 0 : -1}
              data-node-id={node.id}
              aria-label={t('authors.nodeAria', {
                name: displayName,
                papers: node.paperCount,
                degree,
              })}
              onMouseEnter={() => onHover(node.id)}
              onMouseLeave={() => onHover((current) => (current === node.id ? null : current))}
              onFocus={() => {
                onKeyboardFocus(node.id);
                onHover(node.id);
                onEnsureVisible(node.id);
              }}
              onBlur={() => onHover((current) => (current === node.id ? null : current))}
              onClick={(event) => {
                event.stopPropagation();
                if (!dragMovedRef.current) {
                  onKeyboardFocus(node.id);
                  onSelect(node.id);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.stopPropagation();
                  onOpenAuthor(node.id);
                } else if (event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onSelect(node.id);
                } else if (event.key.startsWith('Arrow')) {
                  event.preventDefault();
                  event.stopPropagation();
                  onKeyboardMove(node.id, event.key);
                }
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                if (!dragMovedRef.current) {
                  onSelect(node.id);
                  onFocusNode(node.id);
                }
              }}
              style={{ cursor: 'pointer' }}
            >
              {isSelected ? (
                <circle
                  r={position.radius + 5}
                  fill="none"
                  stroke="hsl(var(--foreground))"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                  opacity="0.9"
                />
              ) : null}
              {isMatched && !isSelected ? (
                <circle
                  r={position.radius + 4}
                  fill="none"
                  stroke="hsl(var(--foreground))"
                  strokeWidth="1.5"
                  opacity="0.8"
                />
              ) : null}
              <circle
                r={position.radius}
                fill={fill}
                fillOpacity={
                  dimmed ? 0.07 : isHovered || isSelected ? 0.88 : mutedCommunity ? 0.38 : 0.62
                }
                stroke={fill}
                strokeOpacity={dimmed ? 0.15 : 0.95}
                strokeWidth={isHovered || isSelected ? 2 : 1}
              />
              {showLabel ? (
                <text
                  textAnchor="middle"
                  dy="0.32em"
                  fontSize={Math.min(14, Math.max(12, position.radius * 0.45))}
                  fill="hsl(var(--foreground))"
                  stroke="hsl(var(--background))"
                  strokeWidth="1.8"
                  fontWeight="550"
                  paintOrder="stroke"
                  opacity={dimmed ? 0.18 : 1}
                  style={{ pointerEvents: 'none' }}
                >
                  {graphLabel(node.name, unnamedLabel)}
                </text>
              ) : null}
              <title>
                {t('authors.nodeTitle', { name: displayName, papers: node.paperCount })}
              </title>
            </g>
          );
        })}
      </g>
    </>
  );
});
