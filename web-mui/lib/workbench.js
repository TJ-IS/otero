export const workbenchEnabled = () => process.env.OTERO_WORKBENCH_ENABLED === '1';

export function workbenchURL(path) {
  return `/workbench${path}`;
}
