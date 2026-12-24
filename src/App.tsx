import { useRoute, parseRoute } from './platform/router';
import { PlatformApp } from './platform/PlatformApp';
import { ExplorerShell } from './ExplorerShell';
import type { AppOptions } from './lib/options';
import './styles/platform.css';

export interface AppProps extends AppOptions {}

/**
 * Top-level router:
 *  - `#/explorer` → standalone 3D family explorer with the built-in sample family
 *  - everything else → the multi-clan Bandpey platform (home, clans, admin, …)
 *  - `#/clan/:id` is handled inside PlatformApp as a full-screen read-only explorer
 */
export function App(props: AppProps = {}) {
  const path = useRoute();
  const route = parseRoute(path);
  // Embedded (Obsidian) builds are fully offline: always render the local demo explorer.
  if (props.embedded || route.name === 'explorer') {
    return <ExplorerShell {...props} demo />;
  }
  return <PlatformApp path={path} />;
}
