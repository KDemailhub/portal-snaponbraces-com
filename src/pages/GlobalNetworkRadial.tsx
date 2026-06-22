// Legacy radial Workspace Network — kept behind a feature flag.
// The live default is `src/pages/GlobalNetwork.tsx`, which now renders the
// force-directed graph. Restore this view by importing it directly if you
// need to compare layouts.
export { default } from './GlobalNetworkLegacy';