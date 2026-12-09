import { deviceHub } from '@/server/hub';

/** Published Dashboard renderings (PNG for e-ink, HTML for browsers), addressed by content hash. */
export function GET(request: Request) {
  return deviceHub().handle(request);
}
