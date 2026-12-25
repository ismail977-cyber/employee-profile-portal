// Executive Command Center — server shell with the same login gate as
// the directory: signed-out visitors get the Welcome Page and no data
// is fetched for them. Signed-in users get the client dashboard,
// which reads /api/executive-dashboard (role-scoped server-side).
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import WelcomePage from '@/components/WelcomePage';
import DashboardClient from './DashboardClient';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Performance Overview | CX Digital Team Portal' };

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session) return <WelcomePage />;
  return <DashboardClient />;
}
