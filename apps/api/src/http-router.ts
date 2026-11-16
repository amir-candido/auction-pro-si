export interface MatchableRoute {
  method: string;
  path: string;
}

interface CompiledRoute<T extends MatchableRoute> {
  route: T;
  pattern: RegExp;
}

const compiledRoutes = new WeakMap<readonly MatchableRoute[], CompiledRoute<MatchableRoute>[]>();

export function matchRoute<T extends MatchableRoute>(
  routes: readonly T[],
  method: string,
  path: string,
): T | undefined {
  let compiled = compiledRoutes.get(routes) as CompiledRoute<T>[] | undefined;

  if (!compiled) {
    compiled = routes.map((route) => ({
      route,
      pattern: routePattern(route.path),
    }));
    compiledRoutes.set(routes, compiled as CompiledRoute<MatchableRoute>[]);
  }

  return compiled.find(({ route, pattern }) => route.method === method && pattern.test(path))
    ?.route;
}

function routePattern(path: string): RegExp {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\\\{[^}]+\\\}/g, '[^/]+')}$`);
}
