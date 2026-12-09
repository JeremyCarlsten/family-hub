import { deviceHub } from '@/server/hub';

export const dynamic = 'force-dynamic';

/** TRMNL-style display endpoint polled by Devices. */
export function GET(request: Request) {
  return deviceHub().handle(request);
}
