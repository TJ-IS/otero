// Force-directed layout for the author co-authorship bubble map.
// Uses d3-force purely for physics; rendering is plain React/SVG.

import { useEffect, useRef, useState } from 'react';
// Bubble radius scales with sqrt(paperCount) so *area* (not radius) tracks
// paper count linearly, matching how humans perceive bubble size.
const MIN_RADIUS = 6;
const MAX_RADIUS = 34;
const UNIFORM_RADIUS = 18;
// >1 pushes low/mid paperCount nodes down relative to the top end, so hub
// authors balloon out while small nodes stay near MIN_RADIUS — exaggerates
// the visual contrast instead of the strictly area-linear sqrt scaling.
const EXAGGERATION = 1.5;

export function radiusScale(value, maxValue, minValue = maxValue) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return MIN_RADIUS;
  if (maxValue === minValue) return UNIFORM_RADIUS;
  const safeValue = Math.max(0, Number(value) || 0);
  const t = Math.pow(Math.sqrt(safeValue) / Math.sqrt(maxValue), EXAGGERATION);
  return MIN_RADIUS + t * (MAX_RADIUS - MIN_RADIUS);
}

export function nodeMetricValue(node, metric = 'paperCount') {
  if (metric === 'degree') return Number(node.metrics?.degree) || 0;
  if (metric === 'weightedDegree') return Number(node.metrics?.weightedDegree) || 0;
  if (metric === 'betweenness') return Number(node.metrics?.betweenness) || 0;
  return Number(node.paperCount) || 0;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);
  return reduced;
}

export function useForceLayout(nodes, edges, { width, height, sizeMetric = 'paperCount' }) {
  const [positions, setPositions] = useState(new Map());
  const [settled, setSettled] = useState(false);
  const latest = useRef(new Map());
  const reducedMotion = usePrefersReducedMotion();
  useEffect(() => {
    if (!nodes.length || !width || !height) {
      setPositions(new Map());
      setSettled(true);
      return;
    }
    const metrics = nodes.map((n) => nodeMetricValue(n, sizeMetric));
    const max = Math.max(...metrics),
      min = Math.min(...metrics);
    const input = {
      nodes: nodes.map(({ id }, i) => {
        const last = latest.current.get(id);
        return { id, x: last?.x, y: last?.y, radius: radiusScale(metrics[i], max, min) };
      }),
      edges: edges.map(({ source, target, weight }) => ({ source, target, weight })),
      width,
      height,
      reducedMotion,
    };
    setSettled(false);
    let disposed = false,
      worker,
      frame;
    function publish({ positions, settled }) {
      if (disposed) return;
      latest.current = new Map(positions.map((n) => [n.id, n]));
      setPositions(latest.current);
      setSettled(settled);
    }
    async function fallback() {
      const { makeSimulation } = await import('./graphSimulation.js');
      if (disposed) return;
      const sim = makeSimulation(input);
      function step() {
        const start = performance.now();
        do {
          sim.tick();
        } while (sim.alpha() > sim.alphaMin() && performance.now() - start < 8);
        const done = sim.alpha() <= sim.alphaMin();
        if (done || !reducedMotion) publish({ positions: input.nodes, settled: done });
        if (!done) frame = requestAnimationFrame(step);
      }
      step();
    }
    try {
      worker = new Worker(new URL('./graphLayout.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => publish(data);
      worker.onerror = () => {
        worker.terminate();
        fallback();
      };
      worker.postMessage(input);
    } catch {
      fallback();
    }
    return () => {
      disposed = true;
      worker?.terminate();
      cancelAnimationFrame(frame);
    };
  }, [nodes, edges, width, height, sizeMetric, reducedMotion]);
  return { positions, settled, reducedMotion };
}
