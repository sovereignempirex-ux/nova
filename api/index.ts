import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server/app.ts';

/**
 * Vercel Function entrypoint.
 *
 * The Express app is created once per cold start and reused across warm
 * invocations so routing tables and the SEO catalog are not rebuilt on every
 * request. `createApp()` never calls `listen()`, which is what makes the same
 * app usable from both this Function and the standalone `server.ts`.
 *
 * Vercel's Node types are intentionally not imported: the local
 * `IncomingMessage`/`ServerResponse` shapes are what Express accepts, and
 * avoiding `@vercel/node` keeps `npm run lint` dependency-free.
 */

/** Path this Function is mounted at by `vercel.json`. */
const FUNCTION_ENTRY_PATH = '/api/index';

/** Query key carrying the visitor's real path through the rewrite. */
const ORIGINAL_PATH_PARAM = '__nova_path';

const appPromise = createApp();

type NextFunction = (err?: unknown) => void;

/**
 * Put the URL the visitor actually requested back onto the request.
 *
 * `vercel.json` rewrites every route to this Function while forwarding the
 * original path in `__nova_path`. Depending on Vercel's routing internals the
 * Function may be handed either that destination URL or the original one, so
 * the original is restored only when the destination is what arrived — the
 * original path, its query string, and the `request.query` helper all end up
 * matching what the browser asked for.
 */
function restoreOriginalRequestUrl(req: IncomingMessage): void {
  const url = req.url ?? '/';
  const separator = url.indexOf('?');
  const pathname = separator === -1 ? url : url.slice(0, separator);

  // Already the visitor's URL — nothing to repair.
  if (pathname !== FUNCTION_ENTRY_PATH) return;

  const params = new URLSearchParams(separator === -1 ? '' : url.slice(separator + 1));
  const originalPath = params.get(ORIGINAL_PATH_PARAM);
  if (originalPath === null) return;

  params.delete(ORIGINAL_PATH_PARAM);
  const query = params.toString();
  const normalizedPath = originalPath.startsWith('/') ? originalPath : `/${originalPath}`;
  req.url = `${normalizedPath || '/'}${query ? `?${query}` : ''}`;

  // Vercel exposes `request.query` as a helper; refresh it when it was already
  // materialised so Express routes read the visitor's real query string.
  try {
    Object.defineProperty(req, 'query', {
      value: Object.fromEntries(params),
      writable: true,
      configurable: true,
      enumerable: true,
    });
  } catch {
    // Helper absent or non-configurable — Express parses `req.url` itself.
  }
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  restoreOriginalRequestUrl(req);

  // Express accepts raw Node request/response objects at runtime; its typed
  // call signature is declared against the decorated Express types instead.
  const app = (await appPromise) as unknown as (
    request: IncomingMessage,
    response: ServerResponse,
    next?: NextFunction
  ) => void;

  await new Promise<void>((resolve, reject) => {
    app(req, res, ((err?: unknown) => (err ? reject(err) : resolve())) as NextFunction);
  });
}
