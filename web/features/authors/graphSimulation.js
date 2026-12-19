import { forceSimulation, forceManyBody, forceLink, forceCenter, forceCollide } from 'd3-force';

export function makeSimulation({ nodes: simNodes, edges: simLinks, width, height }) {
  const sim = forceSimulation(simNodes)
    .force('charge', forceManyBody().strength(-450).distanceMax(900))
    .force(
      'link',
      forceLink(simLinks)
        .id((d) => d.id)
        .distance((d) => 100 + 120 / Math.sqrt(d.weight))
        .strength((d) => Math.min(1, 0.25 + d.weight * 0.15)),
    )
    .force('center', forceCenter(width / 2, height / 2))
    .force(
      'collide',
      forceCollide((d) => d.radius + 8),
    )
    .alphaDecay(0.035);

  return sim.stop();
}
