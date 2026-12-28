import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

export const REMEMBER_ME_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const SHORT_SESSION_MAX_AGE_SECONDS = 24 * 60 * 60;

const googleClientId = process.env.AUTH_GOOGLE_ID?.trim();
const googleClientSecret = process.env.AUTH_GOOGLE_SECRET?.trim();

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
    ...(googleClientId && googleClientSecret
      ? [
          Google({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            authorization: { params: { prompt: "select_account" } },
          }),
        ]
      : []),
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
          image: user.avatarUrl ?? null,
          role: user.role,
          rememberMe,
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") {
        return true;
      }

      const googleProfile = profile as
        | { email?: unknown; email_verified?: unknown; name?: unknown; picture?: unknown }
        | undefined;
      const rawEmail =
        typeof googleProfile?.email === "string"
          ? googleProfile.email
          : typeof user.email === "string"
            ? user.email
            : "";
      const email = rawEmail.trim().toLowerCase();
      const emailVerified = googleProfile?.email_verified === true;

      if (!email || !emailVerified) {
        return false;
      }

      const googleAvatar =
        typeof googleProfile?.picture === "string" && googleProfile.picture.trim()
          ? googleProfile.picture.trim()
          : typeof user.image === "string" && user.image.trim()
            ? user.image.trim()
            : null;

      const existing = await prisma.user.findUnique({
        where: { email },
        select: { id: true, fullName: true, role: true, status: true, avatarUrl: true },
      });

      if (existing) {
        if (existing.status !== "ACTIVE") {
          return false;
        }
        if (!existing.avatarUrl && googleAvatar) {
          await prisma.user
            .update({
              where: { id: existing.id },
              data: { avatarUrl: googleAvatar },
            })
            .catch(() => {});
        }
        user.id = existing.id;
        user.name = existing.fullName;
        user.image = existing.avatarUrl ?? googleAvatar;
        user.role = existing.role;
        user.rememberMe = true;
        return true;
      }

      const rawName =
        typeof googleProfile?.name === "string" && googleProfile.name.trim()
          ? googleProfile.name.trim()
          : typeof user.name === "string" && user.name.trim()
            ? user.name.trim()
            : email.split("@")[0] || "طالب سراج";

      try {
        const created = await prisma.user.create({
          data: {
            fullName: rawName.slice(0, 100),
            email,
            passwordHash: null,
            authProvider: "google",
            role: "STUDENT",
            status: "ACTIVE",
            avatarUrl: googleAvatar,
          },
          select: { id: true, fullName: true, role: true },
        });
        user.id = created.id;
        user.name = created.fullName;
        user.image = googleAvatar;
        user.role = created.role;
        user.rememberMe = true;
        return true;
      } catch {
        const retry = await prisma.user.findUnique({
          where: { email },
          select: { id: true, fullName: true, role: true, status: true, avatarUrl: true },
        });
        if (!retry || retry.status !== "ACTIVE") {
          return false;
        }
        user.id = retry.id;
        user.name = retry.fullName;
        user.image = retry.avatarUrl ?? googleAvatar;
        user.role = retry.role;
        user.rememberMe = true;
        return true;
      }
    },
    async jwt({ token, user, account }) {
      const authToken = token as typeof token & {
        userId?: string;
        role?: string;
        rememberMe?: boolean;
        sessionExpiresAt?: number;
        picture?: string | null;
      };

      if (account?.provider === "google") {
        const email = String(user?.email ?? authToken.email ?? "").trim().toLowerCase();
        if (!email) return null;
        const dbUser = await prisma.user.findUnique({
          where: { email },
          select: { id: true, fullName: true, role: true, status: true, avatarUrl: true },
        });
        if (!dbUser || dbUser.status !== "ACTIVE") {
          return null;
        }
        const nowSec = Math.floor(Date.now() / 1000);
        authToken.userId = dbUser.id;
        authToken.name = dbUser.fullName;
        authToken.email = email;
        authToken.role = dbUser.role;
        authToken.picture =
          dbUser.avatarUrl ??
          (typeof user?.image === "string" && user.image.trim() ? user.image.trim() : null);
        authToken.rememberMe = true;
        authToken.sessionExpiresAt = nowSec + REMEMBER_ME_MAX_AGE_SECONDS;
        return authToken;
      }

      if (user) {
        const rememberMe = Boolean(user.rememberMe);
        const nowSec = Math.floor(Date.now() / 1000);
        authToken.userId = user.id;
        authToken.role = user.role;
        authToken.picture =
          typeof user.image === "string" && user.image.trim() ? user.image.trim() : null;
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
      const authToken = token as typeof token & {
        userId?: string;
        role?: string;
        picture?: string | null;
      };
      if (session.user && authToken.userId) session.user.id = authToken.userId;
      if (session.user && authToken.role) session.user.role = authToken.role;
      if (session.user) {
        if (typeof authToken.picture === "string" && authToken.picture.trim()) {
          session.user.image = authToken.picture.trim();
        } else if (authToken.picture === null) {
          session.user.image = null;
        }
      }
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