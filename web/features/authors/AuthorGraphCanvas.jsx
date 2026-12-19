import { overlayGlass } from '@/components/glass/materials';
import { ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { GlassButtonGroupText } from '@/components/liquid-glass/glass-button-group';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { Progress } from '@/components/glass/data';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocateFixed, Minus, Network, Plus } from 'lucide-react';
import { useForceLayout } from '@/features/authors/authorGraph';
import { useGraphViewport } from '@/features/authors/useGraphViewport';
import { MAX_COLORED_COMMUNITIES, centeredView, fitView, communityColor } from './graphView';
import { GraphScene } from './GraphScene';
import { AuthorDetails } from './AuthorDetails';

export function AuthorGraphCanvas({
  nodes,
  edges,
  communities,
  meta,
  sizeMetric,
  searchQuery,
  selectedId,
  onSelect,
  onOpenAuthor,
  focusToken,
}) {
  const { t } = useTranslation('dashboard');
  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [hoveredId, setHoveredId] = useState(null);
  const [keyboardFocusId, setKeyboardFocusId] = useState(nodes[0]?.id ?? null);
  const [coarsePointer, setCoarsePointer] = useState(
    () => window.matchMedia?.('(any-pointer: coarse)').matches ?? false,
  );
  const { positions, settled, reducedMotion } = useForceLayout(nodes, edges, {
    ...size,
    sizeMetric,
  });
  const viewportApiRef = useRef(null);
  const handleDoubleTap = useCallback((point) => {
    viewportApiRef.current?.zoomAt(point, 1.55, { animated: true });
  }, []);
  const viewport = useGraphViewport({
    initialView: centeredView(800, 600),
    reducedMotion,
    onDoubleTap: handleDoubleTap,
  });
  viewportApiRef.current = viewport;
  const {
    view,
    viewRef,
    isInteracting,
    dragMovedRef,
    userInteractedRef,
    interactionVersionRef,
    markUserInteraction,
    commitView,
    animateTo,
    zoomAt,
    cancelAnimation,
    wheelHandler,
    bind,
  } = viewport;
  const lastFocusTokenRef = useRef(0);
  const pendingFocusRef = useRef(null);
  const previousNodesRef = useRef(nodes);
  const previousSelectedIdRef = useRef(null);

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const fitInsets = useMemo(() => {
    if (selectedId == null || !nodeById.has(selectedId)) return {};
    return size.width >= 768 ? { rightInset: 332 } : { bottomInset: size.height * 0.44 + 12 };
  }, [nodeById, selectedId, size.height, size.width]);
  const fittedView = useCallback(
    () => fitView(positions, size, fitInsets),
    [fitInsets, positions, size],
  );
  const neighborsById = useMemo(() => {
    const map = new Map(nodes.map((node) => [node.id, []]));
    for (const edge of edges) {
      const source = nodeById.get(edge.source);
      const target = nodeById.get(edge.target);
      if (!source || !target) continue;
      map.get(source.id).push({ node: target, weight: edge.weight });
      map.get(target.id).push({ node: source, weight: edge.weight });
    }
    for (const list of map.values())
      list.sort((a, b) => b.weight - a.weight || a.node.name.localeCompare(b.node.name));
    return map;
  }, [edges, nodeById, nodes]);

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();
  const matchedIds = useMemo(() => {
    if (!normalizedSearch) return null;
    const matches = new Set();
    for (const node of nodes) {
      if (node.name.toLocaleLowerCase().includes(normalizedSearch)) matches.add(node.id);
    }
    return matches;
  }, [nodes, normalizedSearch]);

  const focusedId = hoveredId ?? selectedId;
  const neighborIds = useMemo(() => {
    if (focusedId == null) return null;
    const result = new Set([focusedId]);
    for (const entry of neighborsById.get(focusedId) || []) result.add(entry.node.id);
    return result;
  }, [focusedId, neighborsById]);

  useEffect(() => {
    const media = window.matchMedia('(any-pointer: coarse)');
    const update = () => setCoarsePointer(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;
    const update = () => {
      const width = Math.round(element.clientWidth);
      const height = Math.round(element.clientHeight);
      setSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return undefined;
    element.addEventListener('wheel', wheelHandler, { passive: false });
    return () => element.removeEventListener('wheel', wheelHandler);
  }, [wheelHandler]);

  useEffect(() => {
    if (previousNodesRef.current === nodes) return;
    previousNodesRef.current = nodes;
    userInteractedRef.current = false;
    cancelAnimation();
    commitView(centeredView(size.width, size.height));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes]);

  useEffect(() => {
    if (!settled || userInteractedRef.current || positions.size !== nodes.length) return;
    if (!nodes.every((node) => positions.has(node.id))) return;
    animateTo(fittedView());
  }, [animateTo, fittedView, nodes, positions, settled, userInteractedRef]);

  const focusNode = useCallback(
    (nodeId) => {
      const position = positions.get(nodeId);
      if (!position) return;
      const current = viewRef.current;
      const k = Math.max(current.k, 1.05);
      const targetX =
        size.width >= 768 && selectedId != null ? (size.width - 320) / 2 : size.width / 2;
      const targetY = size.width < 768 && selectedId != null ? size.height * 0.32 : size.height / 2;
      animateTo({
        x: targetX - position.x * k,
        y: targetY - position.y * k,
        k,
      });
    },
    [animateTo, positions, selectedId, size.height, size.width, viewRef],
  );

  useEffect(() => {
    if (!focusToken || focusToken === lastFocusTokenRef.current) return;
    pendingFocusRef.current = {
      token: focusToken,
      nodeId: selectedId,
      interactionVersion: interactionVersionRef.current,
    };
  }, [focusToken, interactionVersionRef, selectedId]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || pending.token !== focusToken || !settled) return;
    if (selectedId == null) {
      lastFocusTokenRef.current = pending.token;
      pendingFocusRef.current = null;
      return;
    }
    if (!positions.has(selectedId)) return;
    lastFocusTokenRef.current = pending.token;
    pendingFocusRef.current = null;
    previousSelectedIdRef.current = selectedId;
    if (interactionVersionRef.current !== pending.interactionVersion) return;
    focusNode(selectedId);
  }, [focusNode, focusToken, interactionVersionRef, positions, selectedId, settled]);

  useEffect(() => {
    if (selectedId != null && !nodeById.has(selectedId)) onSelect(null);
  }, [nodeById, onSelect, selectedId]);

  useEffect(() => {
    if (selectedId != null) setKeyboardFocusId(selectedId);
    else if (keyboardFocusId == null || !nodeById.has(keyboardFocusId))
      setKeyboardFocusId(nodes[0]?.id ?? null);
  }, [keyboardFocusId, nodeById, nodes, selectedId]);

  const ensureNodeVisible = useCallback(
    (nodeId) => {
      const position = positions.get(nodeId);
      if (!position) return;
      const current = viewRef.current;
      const radius = position.radius * current.k;
      const screenX = current.x + position.x * current.k;
      const screenY = current.y + position.y * current.k;
      const horizontalPadding = 24 + radius;
      const verticalPadding = 24 + radius;
      const left = horizontalPadding;
      const right = size.width - (fitInsets.rightInset || 0) - horizontalPadding;
      const top = verticalPadding;
      const bottom = size.height - (fitInsets.bottomInset || 0) - verticalPadding;
      const targetX = right < left ? (left + right) / 2 : Math.min(right, Math.max(left, screenX));
      const targetY = bottom < top ? (top + bottom) / 2 : Math.min(bottom, Math.max(top, screenY));
      const dx = targetX - screenX;
      const dy = targetY - screenY;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      animateTo({ x: current.x + dx, y: current.y + dy, k: current.k });
    },
    [
      animateTo,
      fitInsets.bottomInset,
      fitInsets.rightInset,
      positions,
      size.height,
      size.width,
      viewRef,
    ],
  );

  useEffect(() => {
    if (selectedId == null) {
      previousSelectedIdRef.current = null;
      return;
    }
    if (pendingFocusRef.current?.nodeId === selectedId) return;
    if (previousSelectedIdRef.current === selectedId || !positions.has(selectedId)) return;
    previousSelectedIdRef.current = selectedId;
    ensureNodeVisible(selectedId);
  }, [ensureNodeVisible, positions, selectedId]);

  const moveKeyboardFocus = useCallback(
    (nodeId, key) => {
      const origin = positions.get(nodeId);
      if (!origin) return;
      const direction = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[key];
      if (!direction) return;
      let best = null;
      for (const node of nodes) {
        if (node.id === nodeId) continue;
        const candidate = positions.get(node.id);
        if (!candidate) continue;
        const dx = candidate.x - origin.x;
        const dy = candidate.y - origin.y;
        const forward = dx * direction[0] + dy * direction[1];
        if (forward <= 0) continue;
        const d = Math.hypot(dx, dy);
        const alignment = forward / Math.max(1, d);
        const score = d / Math.max(0.08, alignment * alignment);
        if (!best || score < best.score) best = { id: node.id, score };
      }
      if (!best) return;
      markUserInteraction();
      setKeyboardFocusId(best.id);
      requestAnimationFrame(() => {
        svgRef.current?.querySelector(`[data-node-id="${best.id}"]`)?.focus();
      });
    },
    [markUserInteraction, nodes, positions],
  );

  const findNodeAt = useCallback(
    (clientX, clientY) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const screenX = clientX - rect.left;
      const screenY = clientY - rect.top;
      const minimumRadius = coarsePointer ? 22 : 8;
      let best = null;
      for (const node of nodes) {
        const position = positions.get(node.id);
        if (!position) continue;
        const radius = position.radius * view.k;
        const distanceToCenter = Math.hypot(
          screenX - (view.x + position.x * view.k),
          screenY - (view.y + position.y * view.k),
        );
        if (distanceToCenter > Math.max(radius, minimumRadius)) continue;
        const insideVisibleBubble = distanceToCenter <= radius;
        const score = distanceToCenter - radius;
        if (
          !best ||
          (insideVisibleBubble && !best.insideVisibleBubble) ||
          (insideVisibleBubble === best.insideVisibleBubble && score < best.score)
        ) {
          best = { id: node.id, insideVisibleBubble, score };
        }
      }
      return best?.id ?? null;
    },
    [coarsePointer, nodes, positions, view.k, view.x, view.y],
  );

  const hoveredNode = hoveredId == null ? null : nodeById.get(hoveredId);
  const selectedNode = selectedId == null ? null : nodeById.get(selectedId);
  const selectedNeighbors = selectedId == null ? [] : neighborsById.get(selectedId) || [];
  const visibleCommunities = communities.slice(0, MAX_COLORED_COMMUNITIES);

  return (
    <div ref={containerRef} className="graph-stage">
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        className="select-none"
        role="group"
        aria-label={t('authors.graphAria', { nodes: meta.nodeCount, edges: meta.edgeCount })}
        {...bind}
        onDoubleClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          zoomAt({ x: event.clientX - rect.left, y: event.clientY - rect.top }, 1.55, {
            animated: true,
          });
        }}
        onClick={(event) => {
          if (!dragMovedRef.current) onSelect(findNodeAt(event.clientX, event.clientY));
        }}
        style={{ cursor: isInteracting ? 'grabbing' : 'grab', touchAction: 'none' }}
      >
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <GraphScene
            nodes={nodes}
            edges={edges}
            positions={positions}
            neighborIds={neighborIds}
            matchedIds={matchedIds}
            hoveredId={hoveredId}
            selectedId={selectedId}
            keyboardFocusId={keyboardFocusId}
            onHover={setHoveredId}
            onSelect={onSelect}
            onOpenAuthor={onOpenAuthor}
            onFocusNode={focusNode}
            onEnsureVisible={ensureNodeVisible}
            onKeyboardFocus={setKeyboardFocusId}
            onKeyboardMove={moveKeyboardFocus}
            dragMovedRef={dragMovedRef}
          />
        </g>
      </svg>

      {reducedMotion && positions.size !== nodes.length && (
        <Progress label={t('authors.layouting')} />
      )}

      <ToolbarGroup
        size="sm"
        className="graph-zoom"
        data-detail={selectedNode ? '' : undefined}
        aria-label={t('authors.zoomAria')}
      >
        <GlassButtonGroupItem
          onClick={() => {
            markUserInteraction();
            zoomAt({ x: size.width / 2, y: size.height / 2 }, 1 / 1.25, { animated: true });
          }}
          title={t('authors.zoomOut')}
          aria-label={t('authors.zoomOut')}
        >
          <Minus />
        </GlassButtonGroupItem>
        <GlassButtonGroupText className="graph-zoom-readout">
          {`${Math.round(view.k * 100)}%`}
        </GlassButtonGroupText>
        <GlassButtonGroupItem
          onClick={() => {
            markUserInteraction();
            zoomAt({ x: size.width / 2, y: size.height / 2 }, 1.25, { animated: true });
          }}
          title={t('authors.zoomIn')}
          aria-label={t('authors.zoomIn')}
        >
          <Plus />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem
          onClick={() => {
            markUserInteraction();
            userInteractedRef.current = false;
            animateTo(fittedView());
          }}
          title={t('authors.fitCanvas')}
          aria-label={t('authors.fitCanvas')}
        >
          <LocateFixed />
        </GlassButtonGroupItem>
      </ToolbarGroup>

      {hoveredNode && hoveredId !== selectedId ? (
        <GlassCard {...overlayGlass} className="graph-hover">
          <div className="graph-hover-title">{hoveredNode.name || t('authors.unnamed')}</div>
          <div className="graph-hover-meta">
            {t('authors.hoverPapers', {
              papers: hoveredNode.paperCount,
              degree: hoveredNode.metrics?.degree || 0,
            })}
          </div>
        </GlassCard>
      ) : null}

      {!selectedNode && visibleCommunities.length ? (
        <GlassCard {...overlayGlass} className="graph-legend hidden sm:block">
          <div className="graph-legend-title">
            <Network className="size-3.5" />
            {t('authors.mainCommunities')}
          </div>
          <div className="graph-legend-items">
            {visibleCommunities.map((community) => (
              <span key={community.id} className="graph-legend-item">
                <span
                  className="graph-swatch"
                  style={{ background: communityColor(community.id) }}
                />
                {t('authors.communityPeople', { id: community.id + 1, count: community.nodeCount })}
              </span>
            ))}
            {communities.length > visibleCommunities.length ? (
              <span className="graph-legend-item">{t('authors.otherCommunitiesGray')}</span>
            ) : null}
          </div>
        </GlassCard>
      ) : null}

      <AuthorDetails
        node={selectedNode}
        neighbors={selectedNeighbors}
        onClose={() => onSelect(null)}
      />
    </div>
  );
}
