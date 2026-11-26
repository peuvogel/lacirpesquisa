import { lazy, Suspense } from 'react';
import {
  createBrowserRouter,
  createHashRouter,
  type RouteObject,
} from 'react-router-dom';
import { RELEASE_MANIFEST, type ReleaseRoute } from '@/release/releaseManifest';
import { AppShell } from './AppShell';
import { RouteError } from './RouteError';
import { EstatisticaPage } from '../routes/estatistica/EstatisticaPage';
import { ComingSoonPage } from '../routes/ComingSoonPage';

export type DistributionMode = 'pages' | 'offline';

export interface AppRouterOptions {
  distribution: DistributionMode;
  baseUrl: string;
}

export function resolveRouterBasename(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed || trimmed === '/' || trimmed === './') return '/';
  const rooted = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return rooted.replace(/\/+$/, '') || '/';
}

/** Coletor de variáveis (/variaveis): página, catálogo e territórios carregados sob demanda, fora do bundle inicial. */
const VariableCollectorPage = lazy(() => import('../features/variables/ui/VariableCollectorPage'));

function createRouteElement(route: ReleaseRoute) {
  if (route.availability !== 'active') return <ComingSoonPage />;
  if (route.id === 'variaveis') {
    return <Suspense fallback={<p role="status" className="p-6 text-sm text-muted-foreground">Carregando o coletor de variáveis…</p>}><VariableCollectorPage /></Suspense>;
  }
  return <EstatisticaPage />;
}

export const appRouteChildren: RouteObject[] = RELEASE_MANIFEST.routes.map((route) => ({
  path: route.path,
  element: createRouteElement(route),
}));

export function createAppRouter({
  distribution,
  baseUrl,
}: AppRouterOptions): ReturnType<typeof createBrowserRouter> {
  const routes: RouteObject[] = [
    {
      element: <AppShell />,
      errorElement: <RouteError />,
      children: appRouteChildren,
    },
  ];

  return distribution === 'offline'
    ? createHashRouter(routes)
    : createBrowserRouter(routes, { basename: resolveRouterBasename(baseUrl) });
}
