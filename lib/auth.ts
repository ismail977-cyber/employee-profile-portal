import type { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import { callAppsScript } from '@/lib/appscript';

/**
 * Google Sign-In for the Potential Lead Management module.
 *
 * - Only @10minuteschool.com Google accounts can sign in.
 * - The Apps Script `auth` action checks the email against the Employee
 *   Database sheet (server-side) and returns the role:
 *     team-leader — ismail@10minuteschool.com (Admin / Team Leader, sees all leads)
 *     advisor    — an advisor row in the Employee Database sheet (sees only own leads)
 * - Any other email is rejected at sign-in.
 * - The role and advisor name are stored in the JWT so API routes and the
 *   leads page can enforce them without another lookup on every request.
 *   The Apps Script leads endpoints re-derive the role from the email on
 *   every call, so the frontend can never escalate its own role.
 */

export type PortalRole = 'team-leader' | 'advisor';

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    }),
  ],
  pages: {
    signIn: '/login',
  },
  callbacks: {
    async signIn({ user }) {
      const email = (user.email || '').trim().toLowerCase();
      if (!email.endsWith('@10minuteschool.com')) return false;
      try {
        const { json } = await callAppsScript({ action: 'auth', email });
        const auth = json as { ok?: boolean; role?: string; advisorName?: string; employeeId?: string };
        if (!auth || !auth.ok || (auth.role !== 'team-leader' && auth.role !== 'advisor')) return false;
        (user as unknown as Record<string, unknown>).role = auth.role;
        (user as unknown as Record<string, unknown>).advisorName = auth.advisorName || '';
        (user as unknown as Record<string, unknown>).employeeId = auth.employeeId || '';
        return true;
      } catch {
        return false;
      }
    },
    async jwt({ token, user }) {
      if (user) {
        const u = user as unknown as Record<string, unknown>;
        token.role = u.role as PortalRole | undefined;
        token.advisorName = u.advisorName as string | undefined;
        token.employeeId = u.employeeId as string | undefined;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.role = token.role as PortalRole | undefined;
        session.user.advisorName = token.advisorName as string | undefined;
        session.user.employeeId = token.employeeId as string | undefined;
      }
      return session;
    },
  },
};
