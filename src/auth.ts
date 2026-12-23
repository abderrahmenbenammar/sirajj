import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

export const REMEMBER_ME_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const SHORT_SESSION_MAX_AGE_SECONDS = 24 * 60 * 60;

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  // Required for self-hosted production (next start): otherwise Auth.js
  // rejects every /api/auth/* request with UntrustedHost.
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: REMEMBER_ME_MAX_AGE_SECONDS,
  },
  pages: { signIn: "/auth/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        rememberMe: { label: "Remember Me", type: "text" },
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        const rawRemember = credentials?.rememberMe;
        const rememberMe =
          rawRemember === true ||
          rawRemember === "true" ||
          rawRemember === "1" ||
          rawRemember === "on";
        const user = await prisma.user.findUnique({ where: { email } });

        // OAuth accounts have no passwordHash and cannot use credentials login.
        // DISABLED accounts cannot log in at all. Role comes from the database.
        if (!user || !user.passwordHash || user.status !== "ACTIVE" || !(await bcrypt.compare(password, user.passwordHash))) {
          return null;
        }

        return {
          id: user.id,
          name: user.fullName,
          email: user.email,
          role: user.role,
          rememberMe,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      const authToken = token as typeof token & {
        userId?: string;
        role?: string;
        rememberMe?: boolean;
        sessionExpiresAt?: number;
      };

      if (user) {
        const rememberMe = Boolean(user.rememberMe);
        const nowSec = Math.floor(Date.now() / 1000);
        authToken.userId = user.id;
        authToken.role = user.role;
        authToken.rememberMe = rememberMe;
        authToken.sessionExpiresAt =
          nowSec + (rememberMe ? REMEMBER_ME_MAX_AGE_SECONDS : SHORT_SESSION_MAX_AGE_SECONDS);
        return authToken;
      }

      if (
        typeof authToken.sessionExpiresAt === "number" &&
        Math.floor(Date.now() / 1000) >= authToken.sessionExpiresAt
      ) {
        return null;
      }

      return authToken;
    },
    session({ session, token }) {
      const userId = (token as typeof token & { userId?: string }).userId;
      const role = (token as typeof token & { role?: string }).role;
      if (session.user && userId) session.user.id = userId;
      if (session.user && role) session.user.role = role;
      return session;
    },
  },
});

declare module "next-auth" {
  interface User {
    role?: string;
    rememberMe?: boolean;
  }

  interface Session {
    user: { id: string; name?: string | null; email?: string | null; image?: string | null; role?: string };
  }
}