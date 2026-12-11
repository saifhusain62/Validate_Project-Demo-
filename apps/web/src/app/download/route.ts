import { NextResponse, type NextRequest } from 'next/server';
import { apiRaw } from '@/lib/server/api';

/** Streams CSV exports from the API with the user's token. Only known export paths are allowed. */
const ALLOWED = [
  /^\/v1\/batches\/template\.csv$/,
  /^\/v1\/batches\/[0-9a-f-]{36}\/(export|validation)\.csv$/,
  /^\/v1\/audit-events\/export\.csv(\?[\w=&%-]*)?$/,
];

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get('path') ?? '';
  if (!ALLOWED.some((r) => r.test(path))) return new NextResponse('Not found', { status: 404 });
  const res = await apiRaw(path);
  if (!res.ok) return new NextResponse('Not available', { status: res.status });
  return new NextResponse(res.body, { headers: {
    'content-type': res.headers.get('content-type') ?? 'text/csv',
    'content-disposition': res.headers.get('content-disposition') ?? 'attachment',
    'cache-control': 'no-store',
  } });
}
