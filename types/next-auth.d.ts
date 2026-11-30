import 'next-auth';
import type { PortalRole } from '@/lib/auth';

declare module 'next-auth' {
  interface Session {
    user: {
      name?: string | null;
      email?: string | null;
      image?: string | null;
      role?: PortalRole;
      advisorName?: string;
      employeeId?: string;
    };
  }
  interface User {
    role?: PortalRole;
    advisorName?: string;
    employeeId?: string;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    role?: PortalRole;
    advisorName?: string;
    employeeId?: string;
  }
}
