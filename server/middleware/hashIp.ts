import { createHash } from 'node:crypto';

/**
 * Stable, non-reversible per-IP key used for rate limiting and abuse detection.
 */
export function hashIp(ip: string | undefined): string {
  return createHash('sha256')
    .update(ip || 'unknown')
    .digest('hex')
    .slice(0, 16);
}
