import type { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import { callAppsScript } from '@/lib/appscript';

/**
 * Google Sign-In for the Potential Lead Management module.
 *
 * Any Google account can attempt sign-in (advisors use personal Gmail
 * accounts, e.g. name.10ms@gmail.com — NOT @10minuteschool.com).
 * Authorization is decided ONLY by the Apps Script `auth` action, which
 * checks the email server-side and returns the role:
 *     team-leader — ismail@10minuteschool.com (Admin / Team Leader, sees all leads)
 *     advisor    — an advisor row in the Employee Database sheet (sees only own leads)
 *     viewer     — any other @10minuteschool.com account (views Lead
 *                  Analytics Performance only — team totals, never
 *                  individual leads; cannot change anything)
 *     qa         — Quality Analysis accounts (Mamunur Rashid Refat,
 *                  Bipasha Das, MD. Al-Amin): read every lead like the
 *                  Team Leader, but cannot change or submit anything
 *     trainer    — Trainers (Syed Ibrahim Ahmed Nabid, Nasrin Akhter
 *                  Asha): exactly the same read-only all-access as QA
 *     assistant-manager — Assistant Manager (Sourav Kumar Saha):
 *                  exactly the same read-only all-access as QA
 *                  (see isReviewerRole in lib/roles.ts — the three
 *                  reviewer roles share one permission set)
 * Any other email is rejected at sign-in: the sheet + the 10 Minute
 * School domain are the allowlist, so removing the domain check does
 * not let outsiders in.
 * - The role and advisor name are stored in the JWT so API routes and the
 *   leads page can enforce them without another lookup on every request.
 *   The Apps Script leads endpoints re-derive the role from the email on
 *   every call, so the frontend can never escalate its own role.
 */

export type PortalRole = 'team-leader' | 'advisor' | 'viewer' | 'qa' | 'trainer' | 'assistant-manager';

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
      if (!email) return false;
      // No domain check here on purpose: advisors sign in with personal
      // Gmail accounts. The Apps Script `auth` action below is the only
      // gate — it allows the admin list, the QA list, emails listed in the
      // Employee Database sheet, and any other @10minuteschool.com account
      // (as a view-only analytics viewer), and rejects everyone else.
      try {
        const { json } = await callAppsScript({ action: 'auth', email });
        const auth = json as { ok?: boolean; role?: string; advisorName?: string; employeeId?: string };
        if (!auth || !auth.ok || (auth.role !== 'team-leader' && auth.role !== 'advisor' && auth.role !== 'viewer' && auth.role !== 'qa' && auth.role !== 'trainer' && auth.role !== 'assistant-manager')) return false;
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
