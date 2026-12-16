import { makeSimulation } from './graphSimulation.js';

self.onmessage = ({ data }) => {
  const simulation = makeSimulation(data);
  // Limit structured clones and main-thread SVG updates for dense networks.
  for (let step = 0; step < 200; step += 10) {
    simulation.tick(10);
    const settled = step === 190;
    if (settled || (!data.reducedMotion && step % (data.nodes.length > 200 ? 50 : 20) === 0)) {
      self.postMessage({ positions: data.nodes, settled });
    }
  }
};
