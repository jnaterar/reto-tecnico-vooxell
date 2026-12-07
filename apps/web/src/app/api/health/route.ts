import { NextResponse } from 'next/server';
import { getWebHealthSnapshot } from '../../../server/health';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(getWebHealthSnapshot(), { status: 200 });
}
