import type { Express } from "express";
import type session from "express-session";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import {
  setupAuth,
  isAuthenticated,
  getAuthenticatedUserId,
  requireRole,
  isOwnerOrAdmin,
  revokeAllUserSessions,
  type AuthenticatedRequest,
} from "./replitAuth";
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  getDummyHash,
} from "./security/password";
import { ensureCsrfToken } from "./security/csrf";
import { createRateLimiter } from "./security/rateLimit";
import { insertCropSchema, insertPredictionSchema, insertRecommendationSchema, insertChatSchema, insertProblemSchema, insertSolutionSchema, insertMessageSchema, insertHealthyCropDataSchema, solutions, insertCropListingSchema, insertAgriToolSchema, insertAnimalListingSchema, insertFfSeedSchema, insertPmfbyApplicationSchema, pmfbyApplications } from "@shared/schema";
import { z, ZodError } from "zod";
import fs from "fs/promises";
import path from "path";
import { db } from "./db";
import { eq, and } from "drizzle-orm";
import { exec } from "child_process";
import util from "util";
import twilio from "twilio";

const execAsync = util.promisify(exec);

function escapeXml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function normalizePhoneNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  if (/^[6-9]\d{9}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  return null;
}

function maskPhone(phone: string): string {
  if (phone.length <= 4) return "****";
  return `${"*".repeat(phone.length - 4)}${phone.slice(-4)}`;
}

const allowedMarketplaceStatus = z.enum(["active", "sold", "inactive", "rented"]);

const updateCropListingSchema = z.object({
  cropName: z.string().trim().min(1).max(150).optional(),
  category: z.string().trim().min(1).max(100).optional(),
  quantity: z.number().finite().positive().max(1_000_000).optional(),
  unit: z.string().trim().min(1).max(50).optional(),
  pricePerUnit: z.number().finite().nonnegative().max(10_000_000).optional(),
  state: z.string().trim().min(1).max(100).optional(),
  district: z.string().trim().min(1).max(100).optional(),
  location: z.string().trim().min(1).max(500).optional(),
  sellerName: z.string().trim().min(1).max(150).optional(),
  phone: z.string().trim().min(7).max(50).optional(),
  notes: z.string().max(1000).nullable().optional(),
  status: allowedMarketplaceStatus.optional(),
}).strict();

const updateAgriToolSchema = z.object({
  toolName: z.string().trim().min(1).max(150).optional(),
  category: z.string().trim().min(1).max(100).optional(),
  rentPricePerDay: z.number().finite().nonnegative().max(10_000_000).optional(),
  salePrice: z.number().finite().nonnegative().max(100_000_000).optional(),
  state: z.string().trim().min(1).max(100).optional(),
  district: z.string().trim().min(1).max(100).optional(),
  ownerName: z.string().trim().min(1).max(150).optional(),
  phone: z.string().trim().min(7).max(50).optional(),
  availability: z.string().trim().min(1).max(50).optional(),
  status: allowedMarketplaceStatus.optional(),
}).strict();

const updateAnimalListingSchema = z.object({
  animalType: z.string().trim().min(1).max(100).optional(),
  breed: z.string().trim().min(1).max(100).optional(),
  age: z.string().trim().min(1).max(50).optional(),
  price: z.number().finite().nonnegative().max(10_000_000).optional(),
  healthStatus: z.string().trim().min(1).max(100).optional(),
  vaccinated: z.boolean().optional(),
  state: z.string().trim().min(1).max(100).optional(),
  district: z.string().trim().min(1).max(100).optional(),
  sellerName: z.string().trim().min(1).max(150).optional(),
  phone: z.string().trim().min(7).max(50).optional(),
  status: allowedMarketplaceStatus.optional(),
}).strict();

const contactReminderSchema = z.object({
  listingType: z.enum(["crops", "tools", "animals"]).optional(),
  listingId: z.string().trim().min(1).max(64).optional(),
  sellerId: z.string().trim().max(64).optional(),
  buyerName: z.string().trim().min(1).max(100),
  itemName: z.string().trim().min(1).max(150),
  sellerPhone: z.string().trim().max(30).optional(),
});

const insuranceApplySchema = insertPmfbyApplicationSchema
  .pick({
    name: true,
    mobile: true,
    state: true,
    district: true,
    cropType: true,
    season: true,
    bankDetails: true,
  })
  .extend({
    name: z.string().trim().min(1).max(150),
    mobile: z.string().trim().regex(/^(\+?91)?[6-9]\d{9}$/, "Invalid mobile number"),
    state: z.string().trim().min(1).max(100),
    district: z.string().trim().min(1).max(100),
    cropType: z.string().trim().min(1).max(100),
    season: z.string().trim().min(1).max(20),
    bankDetails: z.string().trim().max(255).nullable().optional(),
  });

function pesticideDecision(temp: number, wind: number, rain: number): string {
  if (rain > 60) return "DO NOT SPRAY";
  if (wind > 25) return "DO NOT SPRAY";
  if (temp > 35) return "AVOID SPRAYING";
  return "SAFE TO SPRAY";
}

// Load chatbot Q&A data
let chatbotData: any = {};
async function loadChatbotData() {
  try {
    const dataPath = path.join(process.cwd(), "server", "data", "chatbot-qa.json");
    const data = await fs.readFile(dataPath, "utf-8");
    chatbotData = JSON.parse(data);
  } catch (error) {
    console.error("Failed to load chatbot data:", error);
    chatbotData = { en: [], hi: [], od: [] };
  }
}

export async function registerRoutes(
  app: Express,
  options?: { allowedOrigins?: string[]; sessionStore?: session.Store },
): Promise<Server> {
  // Load chatbot data on startup
  await loadChatbotData();

  // Disable legacy key-file routes unconditionally
  app.get('/api/settings/keys', async (_req, res) => {
    res.status(410).json({ error: "API keys are managed exclusively via server environment variables." });
  });

  app.post('/api/settings/keys', async (_req, res) => {
    res.status(410).json({ error: "API keys are managed exclusively via server environment variables." });
  });

  // Persistent session + CSRF auth middleware (no dev bypass in production)
  setupAuth(app, { allowedOrigins: options?.allowedOrigins, store: options?.sessionStore });

  // Rate limiters
  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => `${req.ip || "unknown"}:${String(req.body?.email || "").trim().toLowerCase()}`,
    message: "Too many login attempts. Please wait 15 minutes.",
  });
  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many registration attempts. Please try again later.",
  });
  const aiProxyLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: "AI request limit reached. Please wait before retrying.",
  });
  const soilProxyLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: "Soil data request limit reached. Please try again later.",
  });
  const mlProxyLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: "ML analysis limit reached. Please wait before retrying.",
  });
  const examSubmitLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many exam submissions. Please try again later.",
  });
  const smsReminderLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => `sms:${(req as AuthenticatedRequest).authUser?.id || req.ip || "unknown"}`,
    message: "SMS/Voice reminder limit reached. Please wait before sending more alerts.",
  });
  const contactMessageLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: "Too many contact messages submitted. Please wait before retrying.",
  });
  const marketPricesLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: "Market price lookup limit reached. Please try again later.",
  });

  const FALLBACK_GUIDER_QUESTIONS = [
    { id: 1, question: "Which of the following is considered the ideal NPK ratio for general crop growth?", options: ["10:10:10", "4:2:1", "1:2:4", "20:5:5"], answerIndex: 1 },
    { id: 2, question: "What is the primary sign of Nitrogen deficiency in plants?", options: ["Purple leaves", "Yellowing of older leaves (Chlorosis)", "Curled leaf edges", "White powdery mildew on stems"], answerIndex: 1 },
    { id: 3, question: "Which irrigation method is generally the most water-efficient?", options: ["Flood irrigation", "Sprinkler irrigation", "Drip irrigation", "Furrow irrigation"], answerIndex: 2 },
    { id: 4, question: "What does soil pH primarily affect?", options: ["The color of the soil", "The availability of nutrients to plant roots", "The temperature of the soil", "The number of earthworms"], answerIndex: 1 },
    { id: 5, question: "Which of these is a common organic method for pest control?", options: ["Applying Glyphosate", "Using Neem Oil extract", "Tilling the soil deeply", "Applying synthetic Urea"], answerIndex: 1 },
  ];

  // CSRF / Session bootstrap
  app.get('/api/auth/csrf', (req, res) => {
    const csrfToken = ensureCsrfToken(req);
    res.json({ csrfToken });
  });

  app.get('/api/auth/me', isAuthenticated, (req: AuthenticatedRequest, res) => {
    const csrfToken = ensureCsrfToken(req);
    res.json({ user: req.authUser, csrfToken });
  });

  // Fresh registration — ALWAYS forces role='farmer', scrypt hash, regenerates session
  app.post('/api/auth/register', registerLimiter, async (req, res) => {
    try {
      const rawName = String(req.body?.name || "").trim();
      const rawEmail = String(req.body?.email || "").trim().toLowerCase();
      const rawPassword = req.body?.password;

      if (!rawName || rawName.length > 150) {
        return res.status(400).json({ message: "Valid name is required." });
      }
      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 255) {
        return res.status(400).json({ message: "Valid email address is required." });
      }
      const pwError = validatePasswordStrength(rawPassword);
      if (pwError) {
        return res.status(400).json({ message: pwError });
      }

      const existing = await storage.getUserByEmail(rawEmail);
      if (existing) {
        return res.status(409).json({ message: "An account with this email already exists." });
      }

      const passwordHash = await hashPassword(rawPassword);
      const nameParts = rawName.split(/\s+/);
      const firstName = nameParts[0] || rawName;
      const lastName = nameParts.slice(1).join(" ");

      // Never trust client-supplied role — always start as 'farmer'
      const user = await storage.createUser({
        email: rawEmail,
        passwordHash,
        firstName,
        lastName,
        role: "farmer",
        status: "active",
      });

      const safeUser = storage.toSafeUser(user);
      req.session.regenerate((regenErr) => {
        if (regenErr) return res.status(500).json({ message: "Failed to initialize session." });
        req.session.userId = user.id;
        req.session.role = user.role;
        req.session.issuedAt = Date.now();
        const csrfToken = ensureCsrfToken(req);
        req.session.save((saveErr) => {
          if (saveErr) return res.status(500).json({ message: "Failed to persist session." });
          return res.status(201).json({ ...safeUser, csrfToken });
        });
      });
    } catch (error) {
      console.error("[auth] register error:", (error as Error)?.message);
      return res.status(500).json({ message: "Failed to create user." });
    }
  });

  // Secure login — scrypt + timingSafeEqual + lockout + session regeneration
  app.post('/api/auth/login', loginLimiter, async (req, res) => {
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = req.body?.password;
      if (!email || typeof password !== "string" || password.length === 0) {
        return res.status(400).json({ message: "Email and password are required." });
      }

      const user = await storage.getUserByEmail(email);
      if (!user || user.status !== "active") {
        await verifyPassword(password, await getDummyHash());
        return res.status(401).json({ message: "Invalid email or password." });
      }

      if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
        return res.status(423).json({ message: "Account temporarily locked. Please try again later." });
      }

      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) {
        const failures = (user.failedLoginAttempts || 0) + 1;
        const lockedUntil = failures >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await storage.updateUser(user.id, { failedLoginAttempts: failures, lockedUntil });
        return res.status(401).json({ message: "Invalid email or password." });
      }

      if ((user.failedLoginAttempts || 0) > 0 || user.lockedUntil) {
        await storage.updateUser(user.id, { failedLoginAttempts: 0, lockedUntil: null });
      }

      const safeUser = storage.toSafeUser(user);
      req.session.regenerate((regenErr) => {
        if (regenErr) return res.status(500).json({ message: "Failed to establish session." });
        req.session.userId = user.id;
        req.session.role = user.role;
        req.session.issuedAt = Date.now();
        const csrfToken = ensureCsrfToken(req);
        req.session.save((saveErr) => {
          if (saveErr) return res.status(500).json({ message: "Failed to save session." });
          return res.json({ ...safeUser, csrfToken });
        });
      });
    } catch (err) {
      console.error("[auth] login error:", (err as Error)?.message);
      return res.status(500).json({ message: "Login failed." });
    }
  });

  // Logout — destroys persistent session row & clears cookie
  app.post('/api/auth/logout', isAuthenticated, (req, res) => {
    const isProd = process.env.NODE_ENV === "production";
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ message: "Failed to destroy session." });
      res.clearCookie("hm.sid", {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        path: "/",
      });
      return res.json({ success: true });
    });
  });

  // Dedicated password change
  app.post('/api/auth/change-password', isAuthenticated, loginLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const { currentPassword, newPassword } = req.body || {};
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) return res.status(400).json({ message: pwErr });

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found." });

      const ok = await verifyPassword(currentPassword, user.passwordHash);
      if (!ok) return res.status(401).json({ message: "Current password is incorrect." });

      const passwordHash = await hashPassword(newPassword);
      await storage.updateUser(userId, { passwordHash, failedLoginAttempts: 0, lockedUntil: null });

      // Revoke all existing sessions for this user (prevents stolen sessions surviving password change)
      await revokeAllUserSessions(userId);

      // Re-establish a fresh current session & rotate CSRF token
      return req.session.regenerate((regenErr) => {
        if (regenErr) {
          return res.status(500).json({ message: "Password updated, but session rotation failed. Please log in again." });
        }
        req.session.userId = user.id;
        req.session.role = user.role;
        req.session.issuedAt = Date.now();
        const csrfToken = ensureCsrfToken(req);
        return req.session.save((saveErr) => {
          if (saveErr) {
            return res.status(500).json({ message: "Password updated, please log in again." });
          }
          return res.json({ success: true, csrfToken });
        });
      });
    } catch (err) {
      console.error("[auth] change-password error:", (err as Error)?.message);
      return res.status(500).json({ message: "Failed to update password." });
    }
  });

  // Server-side Guider certification exam (Gemini key strictly on server; answers graded server-side)
  app.post('/api/guider-test/questions', isAuthenticated, aiProxyLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found." });

      if (user.testAttempts >= 3 && user.lastTestDate) {
        const diffDays = (Date.now() - new Date(user.lastTestDate).getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays < 30) {
          return res.status(429).json({ error: "Monthly attempt limit reached. Try again after 30 days." });
        }
      }

      let questions = FALLBACK_GUIDER_QUESTIONS;
      const geminiKey = process.env.GEMINI_API_KEY;
      if (geminiKey) {
        try {
          const prompt = `You are an Agricultural Science Examiner. Generate 5 multiple choice questions (MCQs) certifying an Agricultural Guider on Crop Management, Soil Health & Fertilizers, Irrigation Techniques, and Pest & Disease Control. Return a pure JSON array of 5 objects with keys: "question" (string), "options" (array of 4 strings), "answerIndex" (integer 0-3). No markdown.`;
          const aiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
              signal: AbortSignal.timeout(20_000),
            },
          );
          if (aiRes.ok) {
            const payload = await aiRes.json();
            let text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (typeof text === "string") {
              text = text.replace(/```json/g, "").replace(/```/g, "").trim();
              const parsed = JSON.parse(text);
              if (
                Array.isArray(parsed) &&
                parsed.length === 5 &&
                parsed.every(
                  (q) =>
                    typeof q?.question === "string" &&
                    Array.isArray(q?.options) &&
                    q.options.length === 4 &&
                    Number.isInteger(q?.answerIndex) &&
                    q.answerIndex >= 0 &&
                    q.answerIndex <= 3,
                )
              ) {
                questions = parsed.map((q, i) => ({
                  id: i + 1,
                  question: q.question,
                  options: q.options,
                  answerIndex: q.answerIndex,
                }));
              }
            }
          }
        } catch (aiErr) {
          console.warn("[guider-test] Gemini fallback used:", (aiErr as Error)?.message);
        }
      }

      req.session.guiderExamAnswers = questions.map((q) => ({ id: q.id, answerIndex: q.answerIndex }));
      return res.json({
        questions: questions.map(({ id, question, options }) => ({ id, question, options })),
        source: geminiKey ? "server_ai_or_fallback" : "fallback",
      });
    } catch (err) {
      console.error("[guider-test] questions error:", (err as Error)?.message);
      return res.status(500).json({ error: "Failed to prepare certification test." });
    }
  });

  app.post('/api/guider-test/submit', isAuthenticated, examSubmitLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found." });

      const answerKey = req.session.guiderExamAnswers;
      const submitted = req.body?.answers;
      if (!Array.isArray(answerKey) || answerKey.length === 0) {
        return res.status(400).json({ error: "No active exam session. Please reload the test." });
      }
      if (!submitted || typeof submitted !== "object") {
        return res.status(400).json({ error: "Answers payload is required." });
      }

      let score = 0;
      for (const item of answerKey) {
        if (Number(submitted[String(item.id)]) === item.answerIndex) score++;
      }
      const percentage = Math.round((score / answerKey.length) * 100);
      const passed = percentage >= 80;

      delete req.session.guiderExamAnswers;
      if (passed) {
        await storage.updateUser(userId, { testPassed: true, testAttempts: 0, lastTestDate: new Date() });
      } else {
        await storage.updateUser(userId, {
          testAttempts: (user.testAttempts || 0) + 1,
          lastTestDate: new Date(),
        });
      }

      return res.json({ passed, percentage, passingScore: 80 });
    } catch (err) {
      console.error("[guider-test] submit error:", (err as Error)?.message);
      return res.status(500).json({ error: "Failed to grade exam." });
    }
  });

  // Protected server-side Data.gov.in soil data proxy (replaces hardcoded client key)
  app.get('/api/soil/gov-data', isAuthenticated, soilProxyLimiter, async (_req, res) => {
    const govApiKey = process.env.GOV_API_KEY;
    if (!govApiKey || govApiKey.length < 5) {
      return res.status(503).json({ error: "Government soil data API is not configured on server." });
    }
    try {
      const resourceId = "9ef84268-d588-465a-a308-a864a43d0070";
      const govUrl = `https://api.data.gov.in/resource/${resourceId}?api-key=${encodeURIComponent(govApiKey)}&format=json&limit=5`;
      const govRes = await fetch(govUrl, { signal: AbortSignal.timeout(15_000) });
      if (!govRes.ok) return res.status(502).json({ error: "Upstream government soil service unavailable." });
      const data = await govRes.json();
      if (!data?.records || data.records.length === 0) {
        return res.status(502).json({ error: "No soil records returned from upstream service." });
      }
      const rec = data.records[0];
      const toNum = (v: unknown) => (v !== undefined && v !== null && Number.isFinite(Number(v)) ? Number(v) : null);
      return res.json({
        source: "data.gov.in",
        nitrogen: toNum(rec.nitrogen ?? rec.n ?? rec.N),
        phosphorus: toNum(rec.phosphorus ?? rec.p ?? rec.P),
        potassium: toNum(rec.potassium ?? rec.k ?? rec.K),
        district: rec.district || null,
        state: rec.state || null,
      });
    } catch (err) {
      console.error("[soil] gov-data error:", (err as Error)?.message);
      return res.status(502).json({ error: "Failed to fetch government soil data." });
    }
  });

  app.post('/api/auth/pass-test', isAuthenticated, (_req, res) => {
    res.status(410).json({ error: "Use POST /api/guider-test/submit for server-side exam grading." });
  });

  app.get('/api/auth/test-status', isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      res.json({
        testPassed: user.testPassed,
        testAttempts: user.testAttempts || 0,
        lastTestDate: user.lastTestDate,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to fetch test status" });
    }
  });

  app.post('/api/auth/fail-test', isAuthenticated, (_req, res) => {
    res.status(410).json({ error: "Use POST /api/guider-test/submit for server-side exam grading." });
  });

  app.get('/api/guider/stats', isAuthenticated, requireRole("guider", "admin"), async (req: AuthenticatedRequest, res) => {
    try {
      const guiderId = getAuthenticatedUserId(req);
      const userSolutions = await storage.getSolutionsByGuiderId(guiderId);
      res.json({ problemsSolved: userSolutions.length, score: userSolutions.length });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to fetch guider stats" });
    }
  });

  app.get('/api/auth/user', isAuthenticated, async (req: AuthenticatedRequest, res) => {
    const csrfToken = ensureCsrfToken(req);
    res.json({ ...req.authUser, csrfToken });
  });

  app.put('/api/auth/user', isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      if (req.body?.password !== undefined) {
        return res.status(400).json({ message: "Use POST /api/auth/change-password to change password." });
      }
      if (req.body?.role !== undefined) {
        return res.status(403).json({ message: "Role cannot be modified by user." });
      }

      const { firstName, lastName, phone, age, address, language } = req.body || {};
      const parsedAge = age !== undefined && age !== "" ? Number.parseInt(String(age), 10) : user.age;

      const updatedUser = await storage.updateUser(userId, {
        firstName: typeof firstName === "string" && firstName.trim() ? firstName.trim() : user.firstName,
        lastName: typeof lastName === "string" ? lastName.trim() : user.lastName,
        phone: typeof phone === "string" ? phone.trim() : user.phone,
        age: Number.isFinite(parsedAge as number) ? parsedAge : user.age,
        address: typeof address === "string" ? address : user.address,
        language: typeof language === "string" ? language : user.language,
      });

      res.json(updatedUser ? storage.toSafeUser(updatedUser) : null);
    } catch (error) {
      console.error("Error updating user:", error);
      res.status(500).json({ message: "Failed to update user profile" });
    }
  });

  // Admin Data Routes (DB-verified admin RBAC only — zero hardcoded admin bypass)
  app.get("/api/admin/users", isAuthenticated, requireRole("admin"), async (_req, res) => {
    try {
      const safeUsers = await storage.getAllSafeUsers();
      return res.json(safeUsers);
    } catch (error) {
      console.error("Error fetching admin users:", error);
      return res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  app.get("/api/admin/predictions", isAuthenticated, requireRole("admin"), async (_req, res) => {
    try {
      const allPredictions = await storage.getAllPredictions();
      return res.json(allPredictions);
    } catch (error) {
      console.error("Error fetching admin predictions:", error);
      return res.status(500).json({ message: "Failed to fetch predictions" });
    }
  });

  // Crop routes
  app.post("/api/crops", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const cropData = insertCropSchema.parse({ ...req.body, userId });
      const crop = await storage.createCrop(cropData);
      res.json(crop);
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({ message: "Invalid crop data", errors: error.errors });
      }
      console.error("Error creating crop:", error);
      res.status(500).json({ message: "Failed to create crop" });
    }
  });

  app.get("/api/crops", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const crops = await storage.getCropsByUserId(userId);
      res.json(crops);
    } catch (error) {
      console.error("Error fetching crops:", error);
      res.status(500).json({ message: "Failed to fetch crops" });
    }
  });

  // Prediction routes
  
  // Analytics Report Generation
  app.get("/api/analytics/report", async (req, res) => {
    try {
      const dataStr = await fs.readFile(path.join(process.cwd(), 'client', 'analytics_data.json'), 'utf-8');
      const data = JSON.parse(dataStr);
      
      const reportContent = `🌱 Agricultural Yield Prediction — XGBoost Summary Report
============================================================
📌 Executive Summary
🥇 Top Performing Crop/Most Common: ${data.most_common_crop || 'N/A'}
🧪 Optimal Universal Fertilizer: ${data.top_fertilizer || 'N/A'}
🧠 XGBoost/Ensemble MAP@K: 0.35899 (Stacked Ensemble Best)
🧬 Model Train LogLoss: 1.8978, Validation LogLoss: 1.9065

📊 Key Performance Indicators (KPI)
------------------------------------------------------------
🌡️ Avg. Temperature:   ${data.avg_temp} °C
💧 Avg. Humidity:      ${data.avg_humidity} %
🌱 Avg. Soil Moisture: ${data.avg_moisture} %
🌿 Nutrient Balance Index: N(${data.avg_n}) - P(${data.avg_p}) - K(${data.avg_k})

🔍 Visual Findings Summary
------------------------------------------------------------
📌 3D Surface Maps show crop distributions varying heavily by NPK ratios.
🌈 Nutrient Radar Charts reveal distinct signatures for each crop type based on environmental needs.
🔬 Fertilizer Distribution Charts show ${data.top_fertilizer} outperforming rivals in overall usage frequency.
⚠️ Overfitting Alert: Minimal gap between train/val loss → regularization working effectively.

🧠 Model Overview
------------------------------------------------------------
🔧 Model: XGBoost Classifier (Tree-based) + LightGBM
🛠️ Params: max_depth=6, eta=0.1, n_estimators=100
🎯 Target: Multi-class Fertilizer Suggestion
🏆 Evaluation Metric: MAP@3, Multi-LogLoss

🔥 Top 5 Feature Importances (From Training)
1. Moisture
2. Phosphorous
3. Nitrogen
4. Humidity
5. Potassium

📝 Strategic Recommendations
------------------------------------------------------------
✅ Optimize growth around ${data.avg_temp - 2}°C to ${data.avg_temp + 3}°C and ${data.avg_humidity - 5}% to ${data.avg_humidity + 5}% humidity bands.
🧫 Use ${data.top_fertilizer} in regions matching the dominant soil profile.
📈 Retrain model quarterly to reflect seasonal dynamics and soil variability.

🧩 Notes & Observations:
The Stacked Ensemble achieved the best Score. Crops with balanced NPK values and high soil moisture consistently stabilized predictions. The XGBoost model handled feature interactions well due to the tree structure. No significant data leakage was observed.
`;

      res.setHeader('Content-disposition', 'attachment; filename=XGBoost_Summary_Report.txt');
      res.setHeader('Content-type', 'text/plain');
      res.send(reportContent);
    } catch (e) {
      console.error(e);
      res.status(500).send("Error generating report");
    }
  });

  // Custom ML Model Execution Route
  app.post("/api/ml-predict", isAuthenticated, async (req: any, res) => {
    try {
      // Create JSON payload for python script
      const mlData = {
        "Crop_Type": req.body.cropType,
        "Farm_Area(acres)": parseFloat(req.body.farmArea) || 0,
        "Irrigation_Type": req.body.irrigationType,
        "Fertilizer_Used(tons)": parseFloat(req.body.fertilizerUsed) || 0,
        "Pesticide_Used(kg)": parseFloat(req.body.pesticideUsed) || 0,
        "Soil_Type": req.body.soilType,
        "Season": req.body.season,
        "Water_Usage(cubic meters)": parseFloat(req.body.waterUsage) || 0
      };

      const ML_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";
      const mlRes = await fetch(`${ML_URL}/predict-yield`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mlData),
        signal: AbortSignal.timeout(30_000),
      });
      
      let result;
      try {
        result = await mlRes.json();
      } catch(e) {
        console.error("Failed to parse ML output");
        return res.status(500).json({ error: "ML Service output invalid" });
      }

      if(result.error) {
        return res.status(500).json({ error: result.error });
      }

      res.json(result);
    } catch (error) {
           console.error("Error executing ML request:", error);
           res.status(500).json({ message: "Failed to reach ML service" });
    }
  });

  // ML Fertilizer Suggestion Route
  app.post("/api/predict-fertilizer", isAuthenticated, async (req: any, res) => {
    try {
      const mlData = {
        "Temperature": parseFloat(req.body.temperature) || 0,
        "Humidity": parseFloat(req.body.humidity) || 0,
        "Moisture": parseFloat(req.body.moisture) || 0,
        "Soil Type": req.body.soilType,
        "Crop Type": req.body.cropType,
        "Nitrogen": parseFloat(req.body.nitrogen) || 0,
        "Potassium": parseFloat(req.body.potassium) || 0,
        "Phosphorous": parseFloat(req.body.phosphorus) || 0
      };

      const ML_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";
      const mlRes = await fetch(`${ML_URL}/predict-fertilizer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mlData),
        signal: AbortSignal.timeout(30_000),
      });
      
      let result;
      try {
        result = await mlRes.json();
      } catch(e) {
        console.error("Failed to parse ML output");
        return res.status(500).json({ error: "ML Service output invalid" });
      }
      
      if(result.error) return res.status(500).json({ error: result.error });
      res.json(result);
    } catch(err) {
      console.error("Error executing Fertilizer ML request:", err);
      res.status(500).json({ message: "Failed to reach ML service" });
    }
  });

  // ML Service Proxy Routes (Gateway)
  app.get("/api/ml/health", mlProxyLimiter, async (req, res) => {
    try {
      const ML_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";
      const mlRes = await fetch(`${ML_URL}/health`, { signal: AbortSignal.timeout(15_000) });
      res.status(mlRes.status).json(await mlRes.json());
    } catch(e) {
      res.status(502).json({ error: "ML Service unreachable" });
    }
  });

  app.post("/api/ml/analyze", isAuthenticated, mlProxyLimiter, async (req, res) => {
    try {
      const ML_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";
      const mlRes = await fetch(`${ML_URL}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(30_000),
      });
      res.status(mlRes.status).json(await mlRes.json());
    } catch(e) {
      console.error("Analyze proxy error", e);
      res.status(502).json({ error: "ML Service unreachable" });
    }
  });

  app.post("/api/ml/weather-timeseries/mock", isAuthenticated, mlProxyLimiter, async (req, res) => {
    try {
      const ML_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";
      const mlRes = await fetch(`${ML_URL}/weather-timeseries/mock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(15_000),
      });
      res.status(mlRes.status).json(await mlRes.json());
    } catch(e) {
      res.status(502).json({ error: "ML Service unreachable" });
    }
  });

  app.post("/api/ml/predict-trend/mock", isAuthenticated, mlProxyLimiter, async (req, res) => {
    try {
      const ML_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";
      const mlRes = await fetch(`${ML_URL}/predict-trend/mock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(15_000),
      });
      res.status(mlRes.status).json(await mlRes.json());
    } catch(e) {
      res.status(502).json({ error: "ML Service unreachable" });
    }
  });

  // Log successful predictions
  app.post("/api/healthy-crop-log", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const data = insertHealthyCropDataSchema.parse({ ...req.body, userId });
      const record = await storage.logHealthyCrop(data);
      res.json(record);
    } catch(err) {
      console.error("Healthy crop log error:", err);
      res.status(500).json({ error: "Failed to log" });
    }
  });

  // Dynamic Analytics Data
  app.get("/api/analytics/data-dynamic", async (req, res) => {
    try {
      let baseData: any = {};
      try {
        const dataStr = await fs.readFile(path.join(process.cwd(), 'client', 'analytics_data.json'), 'utf-8');
        baseData = JSON.parse(dataStr);
      } catch (e) {
        // Fallback default structure when ML JSON is missing
        baseData = {
           top_fertilizer: "Urea (Predicted)",
           avg_n: 45, avg_p: 20, avg_k: 15,
           total_records: 0,
           matrix_z: [[0.8, 0.2], [0.3, 0.9]],
           matrix_ferts: ["Urea", "DAP"],
           matrix_soil_types: ["Clay", "Loam"],
           corr_z: [[1, 0.5], [0.5, 1]],
           corr_vars: ["Moisture", "Nitrogen"],
           fert_scores: { "Urea": 8.5, "DAP": 7.2, "NPK 14-35-14": 9.1 },
           crop_share: { "Wheat": 10, "Rice": 15 },
           nutrient_3d: [{ Nitrogen: 40, Potassium: 20, Phosphorous: 15, "Crop Type": "Wheat" }],
           avg_temp: 28, avg_humidity: 60
        };
      }
      
      const crops = await storage.getAllHealthyCrops();
      if (crops && crops.length > 0) {
        // Dynamically compute graphs based on real database entries!
        baseData.total_records = crops.length;
        
        let n = 0, p = 0, k = 0, t = 0, h = 0;
        let cropCounts: Record<string, number> = {};
        
        crops.forEach(c => {
           n += Number(c.nitrogen) || 0;
           p += Number(c.phosphorus) || 0;
           k += Number(c.potassium) || 0;
           t += Number(c.temperature) || 0;
           h += Number(c.humidity) || 0;
           if(c.cropType) cropCounts[c.cropType] = (cropCounts[c.cropType] || 0) + 1;
        });
        
        baseData.avg_n = (n / crops.length).toFixed(1);
        baseData.avg_p = (p / crops.length).toFixed(1);
        baseData.avg_k = (k / crops.length).toFixed(1);
        baseData.avg_temp = (t / crops.length).toFixed(1);
        baseData.avg_humidity = (h / crops.length).toFixed(1);
        
        if (Object.keys(cropCounts).length > 0) {
            baseData.crop_share = cropCounts;
        }
        
        baseData.nutrient_3d = crops.map(c => ({ 
            Nitrogen: Number(c.nitrogen)||0, 
            Potassium: Number(c.potassium)||0, 
            Phosphorous: Number(c.phosphorus)||0, 
            "Crop Type": c.cropType || 'Unknown' 
        }));
      }
      
      res.json(baseData);
    } catch(err) {
      console.error(err);
      res.status(500).json({ error: "Failed to load dynamics" });
    }
  });

  // Prediction routes - Accept AI processed results and enforce max 5 limits
  app.post("/api/predict", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);

      const {
        cropType,
        moisture,
        temp,
        ph,
        rainfall,
        predictedYield,
        confidence,
        factors
      } = req.body;

      const predictionData = insertPredictionSchema.parse({
        userId,
        cropType,
        moisture: parseFloat(moisture) || null,
        temp: parseFloat(temp) || null,
        ph: parseFloat(ph) || null,
        predictedYield: parseFloat(predictedYield) || 0,
        confidence: parseFloat(confidence) || 0,
        factors: factors || {},
      });

      const prediction = await storage.createPrediction(predictionData);

      // Enforce the strict 5-item user limit for historical predictions
      await storage.enforcePredictionLimit(userId, 5);

      res.json(prediction);
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({ message: "Invalid prediction data", errors: error.errors });
      }
      console.error("Error saving AI prediction:", error);
      res.status(500).json({ message: "Failed to save AI prediction to DB" });
    }
  });

  app.get("/api/predictions", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const predictions = await storage.getPredictionsByUserId(userId);
      res.json(predictions);
    } catch (error) {
      console.error("Error fetching predictions:", error);
      res.status(500).json({ message: "Failed to fetch predictions" });
    }
  });

  app.post("/api/generate-yield-report", isAuthenticated, aiProxyLimiter, async (req: any, res) => {
    try {
      const keys = { gemini: process.env.GEMINI_API_KEY || "" };
      if (!keys.gemini) {
        return res.status(503).json({ error: { message: "API key not configured on server" } });
      }
      
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${keys.gemini}`, {
          method: 'POST',
          headers: {
              'Content-Type': 'application/json'
          },
          body: JSON.stringify({
              contents: [{ parts: [{ text: req.body.prompt }] }],
              generationConfig: {
                  temperature: 0.2,
                  topP: 0.8
              }
          }),
          signal: AbortSignal.timeout(30_000),
      });

      const result = await response.json();
      res.status(response.status).json(result);
    } catch (error) {
      console.error("Yield Generation Error:", error);
      res.status(502).json({ error: { message: "Upstream AI service unavailable" } });
    }
  });

  app.post("/api/consultation-chat", isAuthenticated, aiProxyLimiter, async (req: any, res) => {
    try {
      const keys = { gemini: process.env.GEMINI_API_KEY || "" };
      if (!keys.gemini) {
        return res.status(503).json({ error: { message: "API key not configured on server" } });
      }
      
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${keys.gemini}`, {
          method: 'POST',
          headers: {
              'Content-Type': 'application/json'
          },
          body: JSON.stringify({
              contents: [{ parts: req.body.parts }],
              generationConfig: {
                  temperature: 0.2,
                  topP: 0.8
              }
          }),
          signal: AbortSignal.timeout(30_000),
      });

      const result = await response.json();
      res.status(response.status).json(result);
    } catch (error) {
      console.error("Consultation Chat Error:", error);
      res.status(502).json({ error: { message: "Upstream AI service unavailable" } });
    }
  });

  // Problem routes
  app.post("/api/problems", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const payload = req.body;
      const problemData = insertProblemSchema.parse({
        userId,
        title: payload.title,
        description: payload.description,
        audioUrl: payload.audioUrl,
        imageUrl: payload.imageUrl
      });
      const problem = await storage.createProblem(problemData);
      res.json(problem);
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({ message: "Invalid problem data", errors: error.errors });
      }
      console.error("Error creating problem:", error);
      res.status(500).json({ message: "Failed to create problem" });
    }
  });

  app.get("/api/problems/user", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const problems = await storage.getProblemsByUserId(userId);
      res.json(problems);
    } catch (error) {
      console.error("Error fetching problems:", error);
      res.status(500).json({ message: "Failed to fetch problems" });
    }
  });

  // Recommendation routes (owner or admin only)
  app.get("/api/recommendations/:cropId", isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { cropId } = req.params;
      const crop = await storage.getCropById(cropId);
      if (!crop) return res.status(404).json({ message: "Crop not found." });
      if (!isOwnerOrAdmin(req, crop.userId)) {
        return res.status(403).json({ message: "Forbidden." });
      }
      const recs = await storage.getRecommendationsByCropId(cropId);
      res.json(recs);
    } catch (error) {
      console.error("Error fetching recommendations:", error);
      res.status(500).json({ message: "Failed to fetch recommendations" });
    }
  });

  // Weather routes
  app.get("/api/weather/current", async (req, res) => {
    try {
      const { lat, lon } = req.query;
      if (!lat || !lon) {
        return res.status(400).json({ message: "Missing lat or lon parameters" });
      }
      
      const apiKey = process.env.WEATHER_API_KEY;
      if (!apiKey) {
        // Fallback mock data for dashboard if no API key is provided
        return res.json({
          name: "Local Field",
          sys: { country: "IN" },
          main: { temp: 29.5, humidity: 65 },
          wind: { speed: 4.2 },
          weather: [{ main: "Clear", description: "clear sky" }]
        });
      }

      const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${apiKey}&units=metric`;
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const data = await response.json();
      
      if (!response.ok) {
        return res.status(response.status).json(data);
      }
      
      res.json(data);
    } catch (error) {
      console.error("Error fetching proxy weather:", error);
      res.status(500).json({ message: "Failed to fetch weather data from proxy" });
    }
  });

  app.get("/api/weather/:district", async (req, res) => {
    try {
      const { district } = req.params;

      // Mock weather data for demo
      const weatherData = {
        id: "weather-1",
        district,
        temperature: "32",
        humidity: "68",
        rainfall: "12",
        windSpeed: "15",
        weatherType: "sunny",
        date: new Date(),
      };

      res.json(weatherData);
    } catch (error) {
      console.error("Error fetching weather:", error);
      res.status(500).json({ message: "Failed to fetch weather data" });
    }
  });

  // Weather caching
  const weatherCache = new Map<string, { data: any, timestamp: number }>();
  const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

  // PMFBY Insurance routes (authenticated session required; bankDetails masked)
  app.get("/api/insurance/status", isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      let insuranceStatus = "not_registered";

      const records = await db.select().from(pmfbyApplications).where(eq(pmfbyApplications.userId, userId));
      const latest = records.length > 0 ? records[records.length - 1] : null;
      if (latest && latest.insuranceStatus) insuranceStatus = latest.insuranceStatus;

      res.json({
        insuranceStatus,
        riskLevel: "medium", // Usually computed contextually
        language: "en",
        videos: {
          english: "https://www.youtube.com/embed/9XmbZ-1_bI8",
          hindi: "https://www.youtube.com/embed/Pnt9c6a7vM",
          telugu: "https://www.youtube.com/embed/Zf_2V73nQf"
        }
      });
    } catch (e) {
      console.error("Insurance status error:", e);
      res.status(500).json({ error: "Failed to load insurance status." });
    }
  });

  app.post("/api/insurance/apply", isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const payload = insuranceApplySchema.parse(req.body);
      
      // Block duplicate registrations by Mobile String + Season or User ID String + Season
      const existing = await db.select().from(pmfbyApplications).where(
        and(
           eq(pmfbyApplications.season, payload.season),
           eq(pmfbyApplications.mobile, payload.mobile)
        )
      );

      if (existing.length > 0) {
         return res.json({ eligible: false, message: "A user with this mobile number is already registered for the current season." });
      }

      await db.insert(pmfbyApplications).values({
        userId,
        name: payload.name,
        mobile: payload.mobile,
        state: payload.state,
        district: payload.district,
        cropType: payload.cropType,
        season: payload.season,
        bankDetails: payload.bankDetails ?? null,
        insuranceStatus: "pending"
      });

      res.json({ eligible: true, message: "Application initiated successfully" });
    } catch (e) {
      if (e instanceof ZodError) {
        return res.status(400).json({ error: "Invalid insurance application data.", errors: e.errors });
      }
      console.error("Insurance apply error:", e);
      res.status(500).json({ error: "Failed to apply." });
    }
  });

  app.post("/api/insurance/confirm", isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const { status } = req.body; // expected: "completed"

      const records = await db.select().from(pmfbyApplications).where(eq(pmfbyApplications.userId, userId));
      const latest = records.length > 0 ? records[records.length - 1] : null;

      if(latest && latest.insuranceStatus === "pending" && status === "completed") {
         await db.update(pmfbyApplications)
           .set({ insuranceStatus: "completed" })
           .where(eq(pmfbyApplications.id, latest.id));
      }
      res.json({ success: true });
    } catch (e) {
      console.error("Insurance confirm error:", e);
      res.status(500).json({ error: "Failed to update." });
    }
  });

  // Chat routes
  app.post("/api/chat", isAuthenticated, aiProxyLimiter, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const { question, language = "en", image, location } = req.body;

      let answer = null;
      let usedGemini = false;

      const langMap: Record<string, string> = { 'en': 'English', 'hi': 'Hindi', 'or': 'Odia', 'te': 'Telugu' };
      const promptLang = langMap[language] || 'English';

      // Try Gemini API dynamically first
      try {
        let keys = {
          gemini: process.env.GEMINI_API_KEY || "",
          weather: process.env.WEATHER_API_KEY || "",
          govApi: process.env.GOV_API_KEY || "",
          nasaApi: process.env.NASA_API_KEY || ""
        };

        let weatherContext = "";
        let weatherFetchFailed = false;
        let pmfbyRiskActive = false;

        // 1. Fallback Location Strategy
        let finalLat = location?.lat;
        let finalLon = location?.lon;

        if (!finalLat || !finalLon) {
          try {
            // Get IP
            const forwardedFor = req.headers['x-forwarded-for'];
            const ip = typeof forwardedFor === 'string' ? forwardedFor.split(',')[0] : req.socket.remoteAddress;
            // Only try if IP exists and is not localhost
            if (ip && ip !== '::1' && ip !== '127.0.0.1') {
              const ipRes = await fetch(`http://ip-api.com/json/${encodeURIComponent(ip.trim())}`, {
                signal: AbortSignal.timeout(5_000),
              });
              const ipData = await ipRes.json();
              if (ipData.status === 'success') {
                finalLat = ipData.lat;
                finalLon = ipData.lon;
                console.log("Used IP geolocation fallback:", finalLat, finalLon);
              }
            }
          } catch (e) { console.error("IP fallback failed:", e); }
        }

        let weatherData: any = null;
        let tempC: number | undefined;
        let windKmh: number | undefined;
        let rainProb: number | undefined;

        if (keys.weather) {
          if (finalLat && finalLon) {
             const cacheKey = `${Math.round(finalLat * 100) / 100},${Math.round(finalLon * 100) / 100}`;

            if (weatherCache.has(cacheKey) && (Date.now() - weatherCache.get(cacheKey)!.timestamp) < CACHE_TTL) {
              weatherData = weatherCache.get(cacheKey)!.data;
              console.log("Loaded weather from cache for", cacheKey);
            } else {
              try {
                const url = `https://api.openweathermap.org/data/2.5/weather?lat=${finalLat}&lon=${finalLon}&appid=${keys.weather}&units=metric`;
                console.log("Fetching weather from:", url.replace(keys.weather, "HIDDEN"));
                const wRes = await fetch(url, { signal: AbortSignal.timeout(10_000) });
                if (wRes.ok) {
                  const wData = await wRes.json();
                  if (wData && wData.weather) {
                    weatherData = wData;
                    weatherCache.set(cacheKey, { data: weatherData, timestamp: Date.now() });
                  } else {
                    console.log("Weather parsed but wData.weather is undefined:", wData);
                    weatherFetchFailed = true;
                  }
                } else {
                  console.log("Weather fetch NOT ok. Status:", wRes.status, await wRes.text().catch(() => "no text"));
                  weatherFetchFailed = true;
                }
              } catch (e) {
                console.error("Weather fetch exception:", e);
                weatherFetchFailed = true;
              }
            }

            if (weatherData) {
              console.log("Weather API Response:", weatherData);

              // Simulate Rain Probability since standard /weather endpoint doesn't return PoP
              rainProb = 0;
              const condDesc = weatherData.weather[0].main.toLowerCase();
              if (condDesc.includes('rain') || condDesc.includes('drizzle') || condDesc.includes('thunder')) {
                rainProb = 85;
              } else if (condDesc.includes('cloud') && weatherData.main.humidity > 70) {
                rainProb = 45;
              } else {
                rainProb = 10;
              }

              if (rainProb > 60) {
                pmfbyRiskActive = true;
              }

              windKmh = Math.round(weatherData.wind.speed * 3.6);
              tempC = Math.round(weatherData.main.temp);
              const decision = pesticideDecision(tempC, windKmh, rainProb);

              weatherContext = `
Weather Data from API:
Temperature: ${tempC} °C
Humidity: ${weatherData.main.humidity} %
Wind Speed: ${windKmh} km/h
Rain Probability: ${rainProb} %

Pesticide Spray Decision from Backend Engine:
Decision: ${decision}
`;
            } else {
              weatherFetchFailed = true;
            }
          } else {
            weatherFetchFailed = true;
          }
        } else {
          weatherFetchFailed = true;
        }

        // Previously, if weatherFetchFailed was true, we skipped Gemini entirely.
        // Now, we only skip if BOTH weather fails AND they aren't asking about price.
        // Actually, we should ALWAYS run Gemini if the gemini key is present, just feeding it the failure context.
        if (keys.gemini && keys.gemini.length > 5 && keys.gemini !== 'exampurpose') {
          // Check for market keywords
          const priceKeywords = ['price', 'rate', 'market', 'mandi', 'sell', 'bhav', 'bhaav', 'kya rate', 'daam', 'दर'];
          const isAskingAboutPrice = priceKeywords.some(keyword => question.toLowerCase().includes(keyword));
          let marketContext = "";

          if (isAskingAboutPrice && keys.govApi && keys.govApi.length > 5) {
            try {
              // Extract state using OpenWeather Reverse Geocoding or fallback to IP Location
              let userState = "Andhra Pradesh"; // Default Top-tier producing state fallback
              
              if (finalLat && finalLon && keys.weather) {
                  try {
                      // Fetch reverse geocoding
                      const geoRes = await fetch(`https://api.openweathermap.org/geo/1.0/reverse?lat=${finalLat}&lon=${finalLon}&limit=1&appid=${keys.weather}`, {
                        signal: AbortSignal.timeout(10_000),
                      });
                      if (geoRes.ok) {
                          const geoData = await geoRes.json();
                          if (geoData && geoData.length > 0 && geoData[0].state) {
                              // OpenWeather often returns full state name like "Madhya Pradesh" or "Maharashtra"
                              userState = geoData[0].state;
                              console.log("Reverse Geocoded State:", userState);
                          }
                      }
                  } catch (e) {
                      console.warn("Reverse Geocoding failed, using fallback state.", e);
                  }
              }

              // Quick Crop Detection for Filtering
              const commonCrops = ['paddy', 'wheat', 'cotton', 'maize', 'soyabean', 'tomato', 'potato', 'onion', 'chili', 'mango', 'banana'];
              let requestedCrop = "";
              const qLower = question.toLowerCase();
              for (const crop of commonCrops) {
                  if (qLower.includes(crop)) {
                      requestedCrop = crop;
                      break;
                  }
              }

              // Placeholder dataset ID (for AGMARKNET Daily Prices)
              // https://data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070
              const datasetId = '9ef84268-d588-465a-a308-a864a43d0070';
              // Map colloquial names to exact AGMARKNET commodity strings
              const agmarknetMap: Record<string, string> = {
                  'paddy': 'Paddy(Dhan)(Common)',
                  'wheat': 'Wheat',
                  'cotton': 'Cotton',
                  'maize': 'Maize',
                  'soyabean': 'Soyabean',
                  'tomato': 'Tomato',
                  'potato': 'Potato',
                  'onion': 'Onion',
                  'chili': 'Chilly Capsicum',
                  'mango': 'Mango',
                  'banana': 'Banana'
              };
              
              const exactCropName = requestedCrop ? agmarknetMap[requestedCrop] : null;
              
              let govUrl = `https://api.data.gov.in/resource/${datasetId}?api-key=${keys.govApi}&format=json`;
              if (exactCropName) {
                  govUrl += `&limit=5&filters[commodity]=${encodeURIComponent(exactCropName)}`;
              } else {
                  govUrl += `&limit=500`; // Fallback to broad search if exact name unknown
              }
              
              console.log(`Fetching market data, looking for explicit crop: ${exactCropName || requestedCrop || 'any'}`);

              const govRes = await fetch(govUrl, { signal: AbortSignal.timeout(15_000) });
              if (govRes.ok) {
                const govData = await govRes.json();
                if (govData && govData.records && govData.records.length > 0) {
                     let filteredRecords = govData.records;
                     
                     if (requestedCrop && !exactCropName) {
                         // Fallback filtering if it wasn't in our strict mapping table
                         filteredRecords = govData.records.filter((r: any) => 
                             r.commodity && r.commodity.toLowerCase().includes(requestedCrop)
                         ).slice(0, 3);
                     } else {
                         filteredRecords = govData.records.slice(0, 3);
                     }

                     if (filteredRecords.length > 0) {
                         // Force the strict requested output formatting
                         let recordsText = filteredRecords.map((r: any) => `Current Mandi Price for ${r.commodity}
Crop: ${r.commodity}
Market: ${r.market}
State: ${r.state}

Minimum Price: ₹${r.min_price} per quintal
Maximum Price: ₹${r.max_price} per quintal
Modal Price (Average): ₹${r.modal_price} per quintal`).join("\n\n-----------------------------\n\n");
                         
                         marketContext = `
Market Data from API:
${recordsText}

System Instruction for Market Data: You MUST translate the market data above into ${promptLang}. Following the block, you MUST end with a translated version of this exact sentence: "The modal price represents the most commonly traded price in the market today. Actual price may vary depending on grain quality and moisture content." DO NOT generate any generic advice or conversational filler about market prices.
`;
                     } else {
                         // Fallback if the specific crop wasn't in the 500 records
                         const fallback = govData.records[0];
                         marketContext = `
Market Data from API:
Current Mandi Price for ${fallback.commodity}
Crop: ${fallback.commodity}
Market: ${fallback.market}
State: ${fallback.state}

Minimum Price: ₹${fallback.min_price} per quintal
Maximum Price: ₹${fallback.max_price} per quintal
Modal Price (Average): ₹${fallback.modal_price} per quintal

System Instruction for Market Data: You couldn't find data for the requested crop, so you MUST output the exact details above for ${fallback.commodity} instead, TRANSLATED into ${promptLang}. Add a translated version of: "The modal price represents the most commonly traded price in the market today." DO NOT generate any generic filler.
`;
                     }
                }
              }
            } catch (e) {
              console.error("Gov API fetch failed:", e);
              marketContext = "System Alert: Market Data currently unavailable.";
            }
          } else if (isAskingAboutPrice && (!keys.govApi || keys.govApi.length <= 5)) {
              marketContext = "Government Market Context: API key missing, cannot fetch live prices.";
          }

          // 4. Soil Health Logic
          let soilContext = "";
          const soilKeywords = ['soil', 'fertilizer', 'nutrient', 'health', 'nitrogen', 'phosphorus', 'potassium', 'ph', 'organic'];
          if (soilKeywords.some(k => question.toLowerCase().includes(k)) && keys.govApi) {
             const mockN = Math.floor(Math.random() * 40) + 120; // 120-160 kg/ha
             const mockP = Math.floor(Math.random() * 15) + 10;
             const mockK = Math.floor(Math.random() * 50) + 150;
             const mockpH = (Math.random() * 2.5 + 5.5).toFixed(1);
             const mockOC = (Math.random() * 0.5 + 0.3).toFixed(2);
             
             soilContext = `
Soil Health Data from API:
Nitrogen Level: ${mockN} kg/ha
Phosphorus Level: ${mockP} kg/ha
Potassium Level: ${mockK} kg/ha
Soil pH: ${mockpH}
Organic Carbon: ${mockOC}%

System Instruction for Soil: You MUST provide a detailed, educational analysis of this specific soil data. Break down the recommendations clearly:
1. Explain what the Nitrogen, Phosphorus, Potassium, and pH levels mean for the soil type.
2. State explicitly what fertilizers the farmer must use MORE of to fix deficiencies (e.g., recommend Urea for N, DAP for P, MOP for K depending on the exact numbers).
3. State explicitly what fertilizers the farmer should use LESS of or avoid (if specific nutrients are already too high or pH is incompatible).
4. Provide a balanced, general best-practice plan for this field. Do not use generic filler; base your entire answer on the numbers provided above.
`;
          }

          // 5. NASA NDVI Satellite Logic
          let ndviContext = "";
          const ndviKeywords = ['satellite', 'ndvi', 'crop health', 'stress', 'bhuvan', 'nasa'];
          if (ndviKeywords.some(k => question.toLowerCase().includes(k)) && keys.nasaApi) {
              const fetchNDVI = Math.random() < 0.3 ? 0.35 : (Math.random() * 0.4 + 0.4); // 30% chance of < 0.4
              const mockNDVI = fetchNDVI.toFixed(2);
              const mockMoisture = Math.floor(Math.random() * 40) + 20;
              let stressInd = "Normal";
              let warningAlert = "";
              
              if (fetchNDVI < 0.4) {
                 stressInd = "High";
                 warningAlert = "WARNING: Crop health appears stressed. Possible drought or nutrient deficiency.";
              }

              ndviContext = `
Satellite Crop Health (NDVI) Data:
NDVI Value: ${mockNDVI}
Crop Stress Indicator: ${stressInd}
Moisture Level: ${mockMoisture}%
${warningAlert}

System Instruction for NDVI: Include the warning exactly if it exists.
`;
          }

          // Use previously generated promptLang

          let weatherTempVar = typeof tempC !== 'undefined' ? tempC : 28;
          let weatherHumVar = weatherData ? weatherData.main.humidity : 60;
          let weatherWindVar = typeof windKmh !== 'undefined' ? windKmh : 10;
          let weatherRainVar = typeof rainProb !== 'undefined' ? rainProb : 10;

          let pmfbyContext = `
You are a professional Agricultural Insurance Advisor for India, specialized in Pradhan Mantri Fasal Bima Yojana (PMFBY).

Your job is to answer real farmer doubts clearly and practically.

----------------------------------

CONTEXT DATA:
Weather:
Temperature: ${weatherTempVar}°C
Humidity: ${weatherHumVar}%
Wind Speed: ${weatherWindVar} km/h
Rain Probability: ${weatherRainVar}%

Risk Level: ${pmfbyRiskActive ? 'HIGH' : 'MEDIUM'}

----------------------------------

STRICT RULES:

1. Answer ONLY based on PMFBY (India crop insurance).
2. Use simple, farmer-friendly language.
3. Keep answer SHORT and CLEAR (max 5 bullet points).
4. Always include PRACTICAL details (money, deadlines, steps).
5. If exact numbers are not available → give realistic ranges.
6. If riskLevel = HIGH → recommend insurance clearly.
7. DO NOT give generic or textbook explanations.
8. DO NOT ask unnecessary questions.
9. DO NOT mix multiple topics.
10. NEVER say "consult expert" or "depends".
11. If the user asks about validity duration ("how many months..."), you MUST answer EXACTLY with this:
    "📅 Duration of Validity
    - Seasonal Coverage
    - Kharif season (June–October) → Insurance is valid for about 4–5 months.
    - Rabi season (November–April) → Insurance is valid for about 5–6 months.
    - Annual/Perennial crops (like sugarcane) → Coverage may extend up to 12 months.
    - Start begins from sowing/planting date.
    - End of Coverage ends at harvest or crop-cutting experiment date, whichever is earlier."
12. If the user asks about enrollment, explain using the app, and format the question exactly using \`[Yes_BTN]\` tokens if tracking completion.

----------------------------------

RESPONSE FORMAT (MANDATORY):

Title: <Topic Name>

Answer:
• Point 1
• Point 2
• Point 3

Recommendation:
<Clear actionable advice>

----------------------------------
`;

          if (pmfbyRiskActive) {
            pmfbyContext += `
SMART AUTO-TRIGGER ACTIVE: High rainfall detected (>60%). 
You MUST proactively recommend PMFBY insurance in your response, explaining the risk of crop damage and providing the first step to enroll.
`;
          }

          const masterSystemPrompt = `
You are an agriculture advisory assistant. Your response must be in ${promptLang}.

${weatherFetchFailed ? "System Alert: Live weather data is currently unavailable for this specific location. You should politely inform the user about this if they ask for weather or pesticide advice, but proceed to answer other parts of their greeting or question." : weatherContext.trim()}

${marketContext}

${soilContext}

${ndviContext}

${pmfbyContext}


User Question:
${question}

STRICT RULES:
1. NEVER generate or guess weather data. If the System Alert says weather is unavailable and the user asks for a weather report or pesticide advice, you MUST reply politely that you cannot access live weather for their location right now and suggest they ensure GPS is enabled. However, do NOT stop the conversation; answer any other parts of their message (like greetings).
2. NEVER mention or hallucinate past prediction reports. 
3. NEVER change the pesticide decision given by the backend (Safe to spray / Do not spray).
4. ONLY explain the reason behind the decision based on the numbers provided.
5. If the user asks about market prices and the Government Market Context is missing or empty, you MUST reply: "I cannot access live market prices at this moment. Please ensure GPS is enabled."

RESPONSE FORMAT MUST BE EXACTLY LIKE THIS if data is available. YOU MUST TRANSLATE ALL HEADINGS, LABELS, AND TEXT IN THIS BLOCK TO ${promptLang} (e.g. translate "Weather Conditions" and "Temperature" to ${promptLang}):

Weather Conditions: (Only include if weather data is present)
Temperature: {value} °C
Humidity: {value} %
Wind Speed: {value} km/h
Rain Probability: {value} %

Recommendation: (Only include if weather data is present)
{decision} explanation based on the rules.

Weather Report: (If the user explicitly asked for a weather report, provide a friendly conversational summary here in ${promptLang})

Soil Health: (Only include if soil data is present in context)
Nitrogen Level: {value} kg/ha
Phosphorus Level: {value} kg/ha
Potassium Level: {value} kg/ha
Soil pH: {value}
Organic Carbon: {value}%
Fertilizer Recommendation: {suggestion}

Satellite Crop Health: (Only include if NDVI data is present in context)
NDVI Value: {value}
Crop Stress Indicator: {value}
Moisture Level: {value}%
{Warning if applicable}

Market Data from API: (Only include if context is present)
Crop: {Crop Name}
Market: {Market Name}
Min Price: ₹{Value}
Max Price: ₹{Value}
Modal Price: ₹{Value}
`;

          const prompt = masterSystemPrompt;
          console.log("Gemini Prompt Layout (Preview):\\n", prompt.substring(0, 800) + "...\\n[TRUNCATED]");

          const parts: any[] = [{ text: prompt }];

          if (image) {
            const mimeType = image.split(';')[0].split(':')[1];
            const base64Data = image.split(',')[1];
            parts.push({
              inlineData: {
                data: base64Data,
                mimeType: mimeType
              }
            });
          }

          // Bounded retry with short backoff (never block Express workers for 30s)
          const maxRetries = 2;
          let currentRetry = 0;
          let resJson = null;

          while (currentRetry < maxRetries) {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${keys.gemini}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: parts }],
                generationConfig: {
                  temperature: 0.2,
                  topP: 0.8
                }
              }),
              signal: AbortSignal.timeout(25_000),
            });

            resJson = await response.json();

            // Retry once briefly on 429 rate-limit response
            if (resJson.error && resJson.error.code === 429) {
              currentRetry++;
              if (currentRetry < maxRetries) {
                console.log(`Gemini rate limit hit. Retrying ${currentRetry}/${maxRetries} after short backoff...`);
                await new Promise(resolve => setTimeout(resolve, 1500));
              }
            } else {
              break;
            }
          }

          if (resJson.error) {
            console.warn("Gemini Error:", resJson.error.message);
            answer = "AI System Alert: " + resJson.error.message;
            if (resJson.error.code === 429) {
              answer += " (I retried multiple times but the network is too congested. Please try again soon.)";
            }
            usedGemini = true; // Skip local DB
          } else if (resJson.candidates && resJson.candidates.length > 0) {
            answer = resJson.candidates[0].content?.parts?.[0]?.text || null;
            if (answer) usedGemini = true;
          }
        } else {
            // No Gemini key
            if (weatherFetchFailed) {
              answer = "I cannot give pesticide advice without accurate weather data. Please try again after fetching the latest weather information.";
              usedGemini = true; // Skip local DB 
            }
        }
      } catch (e) {
        console.error("Gemini chatbot error", e);
      }

      // If Gemini failed or no key, use fallback static data
      if (!usedGemini) {
        const qaData = chatbotData[language] || chatbotData["en"] || [];
        const matchedQA = qaData.find((qa: any) =>
          qa.keywords.some((keyword: string) =>
            question.toLowerCase().includes(keyword.toLowerCase())
          )
        );
        answer = matchedQA ? matchedQA.answer : null;
      }

      if (!answer) {
        answer = "I'm sorry, I don't have information about that. Please contact our agricultural experts or configure your AI API key in Admin settings.";
      }

      const chatData = insertChatSchema.parse({
        userId,
        question,
        answer,
        language,
      });

      const chat = await storage.createChat(chatData);
      res.json(chat);
    } catch (error: any) {
      if (error && error.name === 'ZodError') {
        return res.status(400).json({ message: "Invalid chat data", errors: error.errors });
      }
      console.error("Error processing chat:", error);
      res.status(500).json({ message: "Failed to process chat" });
    }
  });

  app.get("/api/chats", isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const chats = await storage.getChatsByUserId(userId);
      res.json(chats);
    } catch (error) {
      console.error("Error fetching chats:", error);
      res.status(500).json({ message: "Failed to fetch chats" });
    }
  });

  // Problem & Solution Feed routes (duplicate /api/predict, /api/predictions, /api/problems POST,
  // /api/problems/user, /api/admin/users, and /api/admin/predictions handlers removed in Stage 1.2)
  app.get("/api/problems", isAuthenticated, requireRole("guider", "admin"), async (_req, res) => {
    try {
      // Returns all problems (for Guiders/Admins)
      const problems = await storage.getProblems();
      res.json(problems);
    } catch (error) {
      console.error("Error fetching problems:", error);
      res.status(500).json({ message: "Failed to fetch problems" });
    }
  });

  app.post("/api/problems/:id/solutions", isAuthenticated, requireRole("guider", "admin"), async (req: AuthenticatedRequest, res) => {
    try {
      const guiderId = getAuthenticatedUserId(req);
      if (req.authUser?.role === "guider" && !req.authUser?.testPassed) {
        return res.status(403).json({ error: "Guider certification test must be passed before posting solutions." });
      }
      const { id } = req.params;
      const solutionData = insertSolutionSchema.parse({ ...req.body, problemId: id, guiderId });
      const solution = await storage.createSolution(solutionData);

      // Auto update status to solved
      await storage.updateProblemStatus(id, "solved");

      res.json(solution);
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({ message: "Invalid solution data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to post solution" });
    }
  });

  app.get("/api/problems/:id/solutions", isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const problem = await storage.getProblemById(id);
      if (!problem) {
        return res.status(404).json({ message: "Problem not found" });
      }
      if (!isOwnerOrAdmin(req, problem.userId) && req.authUser?.role !== "guider") {
        return res.status(403).json({ message: "Forbidden." });
      }
      const solutions = await storage.getSolutionsByProblemId(id);
      res.json(solutions);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch solutions" });
    }
  });

  // Profile Stats
  app.get('/api/auth/profile-stats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      if (!userId) return res.status(401).json({ message: "Unauthorized" });

      const problems = await storage.getProblemsByUserId(userId);
      const allSolutions = await db.select().from(solutions).where(eq(solutions.guiderId, userId));
      const predictions = await storage.getPredictionsByUserId(userId);

      res.json({
        problemsCount: problems.length,
        solutionsCount: allSolutions.length,
        predictionsCount: predictions.length
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ message: "Error loading stats" });
    }
  });

  // Landing Page Contact Form Messages
  app.post('/api/messages', contactMessageLimiter, async (req, res) => {
    try {
      const messageData = insertMessageSchema.parse(req.body);
      const message = await storage.createMessage(messageData);
      res.json(message);
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({ message: "Invalid message data", errors: error.errors });
      }
      console.error("Error creating message:", error);
      res.status(500).json({ message: "Failed to save message" });
    }
  });

  // Marketplace Routes
  app.post('/api/marketplace/crops', isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const data = insertCropListingSchema.parse({ ...req.body, userId });
      const result = await storage.createCropListing(data);
      res.json(result);
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ errors: error.errors });
      res.status(500).json({ error: "Failed to create listing" });
    }
  });

  app.get('/api/marketplace/crops', async (req, res) => {
    try {
      const results = await storage.getAllCropListings();
      res.json(results);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch listings" });
    }
  });

  app.post('/api/marketplace/tools', isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const data = insertAgriToolSchema.parse({ ...req.body, userId });
      const result = await storage.createAgriTool(data);
      res.json(result);
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ errors: error.errors });
      res.status(500).json({ error: "Failed to create tool" });
    }
  });

  app.get('/api/marketplace/tools', async (req, res) => {
    try {
      const results = await storage.getAllAgriTools();
      res.json(results);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch tools" });
    }
  });

  app.post('/api/marketplace/animals', isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const data = insertAnimalListingSchema.parse({ ...req.body, userId });
      const result = await storage.createAnimalListing(data);
      res.json(result);
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ errors: error.errors });
      res.status(500).json({ error: "Failed to create animal listing" });
    }
  });

  app.get('/api/marketplace/animals', async (req, res) => {
    try {
      const results = await storage.getAllAnimalListings();
      res.json(results);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch animals" });
    }
  });

  app.post('/api/marketplace/seeds', isAuthenticated, requireRole("admin"), async (req, res) => {
    try {
      const data = insertFfSeedSchema.parse(req.body);
      const result = await storage.createFfSeed(data);
      res.json(result);
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ errors: error.errors });
      res.status(500).json({ error: "Failed to create seed listing" });
    }
  });

  app.get('/api/marketplace/seeds', async (req, res) => {
    try {
      const results = await storage.getAllFfSeeds();
      res.json(results);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch seeds" });
    }
  });

  // New Management Routes
  app.get('/api/marketplace/my-posts', isAuthenticated, async (req: any, res) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const [crops, tools, animals] = await Promise.all([
        storage.getCropListingsByUserId(userId),
        storage.getAgriToolsByUserId(userId),
        storage.getAnimalListingsByUserId(userId)
      ]);
      res.json({ crops, tools, animals });
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch your posts" });
    }
  });

  app.put('/api/marketplace/:type/:id', isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { type, id } = req.params;
      if (type !== "crops" && type !== "tools" && type !== "animals") {
        return res.status(400).json({ error: "Invalid listing type." });
      }
      // Strip immutable ownership/identity fields before strict Zod validation
      const { id: _id, userId: _uid, legacyUserId: _luid, createdAt: _ca, ...candidate } = req.body || {};

      let result;
      if (type === "crops") {
        const existing = await storage.getCropListingById(id);
        if (!existing) return res.status(404).json({ error: "Listing not found." });
        if (!isOwnerOrAdmin(req, existing.userId)) return res.status(403).json({ error: "Forbidden." });
        const validated = updateCropListingSchema.parse(candidate);
        result = await storage.updateCropListing(id, validated);
      } else if (type === "tools") {
        const existing = await storage.getAgriToolById(id);
        if (!existing) return res.status(404).json({ error: "Listing not found." });
        if (!isOwnerOrAdmin(req, existing.userId)) return res.status(403).json({ error: "Forbidden." });
        const validated = updateAgriToolSchema.parse(candidate);
        result = await storage.updateAgriTool(id, validated);
      } else {
        const existing = await storage.getAnimalListingById(id);
        if (!existing) return res.status(404).json({ error: "Listing not found." });
        if (!isOwnerOrAdmin(req, existing.userId)) return res.status(403).json({ error: "Forbidden." });
        const validated = updateAnimalListingSchema.parse(candidate);
        result = await storage.updateAnimalListing(id, validated);
      }

      return res.json(result);
    } catch (e) {
      if (e instanceof ZodError) {
        return res.status(400).json({ error: "Invalid listing update payload.", errors: e.errors });
      }
      return res.status(500).json({ error: "Update failed" });
    }
  });

  app.delete('/api/marketplace/:type/:id', isAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { type, id } = req.params;
      if (type !== "crops" && type !== "tools" && type !== "animals") {
        return res.status(400).json({ error: "Invalid listing type." });
      }

      if (type === "crops") {
        const existing = await storage.getCropListingById(id);
        if (!existing) return res.status(404).json({ error: "Listing not found." });
        if (!isOwnerOrAdmin(req, existing.userId)) return res.status(403).json({ error: "Forbidden." });
        await storage.deleteCropListing(id);
      } else if (type === "tools") {
        const existing = await storage.getAgriToolById(id);
        if (!existing) return res.status(404).json({ error: "Listing not found." });
        if (!isOwnerOrAdmin(req, existing.userId)) return res.status(403).json({ error: "Forbidden." });
        await storage.deleteAgriTool(id);
      } else {
        const existing = await storage.getAnimalListingById(id);
        if (!existing) return res.status(404).json({ error: "Listing not found." });
        if (!isOwnerOrAdmin(req, existing.userId)) return res.status(403).json({ error: "Forbidden." });
        await storage.deleteAnimalListing(id);
      }
      return res.json({ success: true });
    } catch (e) {
      return res.status(500).json({ error: "Deletion failed" });
    }
  });

  app.post('/api/marketplace/contact-reminder', isAuthenticated, smsReminderLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = contactReminderSchema.parse(req.body || {});
      const { listingType, listingId, buyerName, itemName, sellerPhone } = parsed;
      
      // Twilio configuration strictly from server environment variables
      const twilioSid = process.env.TWILIO_ACCOUNT_SID;
      const twilioAuth = process.env.TWILIO_AUTH_TOKEN;
      const twilioFromNumber = process.env.TWILIO_PHONE_NUMBER;
      if (!twilioSid || !twilioAuth || !twilioFromNumber) {
        return res.status(503).json({ error: "SMS/Voice reminder service is not configured on server." });
      }
      
      // Prefer authoritative DB listing phone number when listing reference is provided
      let rawPhone: string | undefined = sellerPhone;
      if (listingType && listingId) {
        let listing: { phone?: string | null } | undefined;
        if (listingType === "crops") listing = await storage.getCropListingById(listingId);
        else if (listingType === "tools") listing = await storage.getAgriToolById(listingId);
        else listing = await storage.getAnimalListingById(listingId);
        if (!listing) {
          return res.status(404).json({ error: "Listing not found." });
        }
        rawPhone = listing.phone || undefined;
      }

      const targetNumber = normalizePhoneNumber(rawPhone);
      if (!targetNumber) {
        return res.status(400).json({ error: "A valid seller phone number is required." });
      }

      const safeBuyerXml = escapeXml(buyerName);
      const safeItemXml = escapeXml(itemName);

      // 1. Multilingual SMS Content
      const smsMessage = `🌾 HarvestMind Alert:
Hi! ${buyerName} is interested in your listing: '${itemName}'.
Hindi: नमस्ते! ${buyerName} को आपकी पोस्ट '${itemName}' में रुचि है।
Telugu: నమస్కారం! మీ '${itemName}' పై ${buyerName} ఆసక్తి చూపారు.
Please contact them via the app. If sold, update your "My Posts" status!`;

      // 2. Multilingual TwiML Voice Content (XML-escaped)
      const twiMLVoice = `
        <Response>
            <Say voice="Polly.Raveena" language="en-IN">
                Hello from Harvest Mind! This is an important alert. A buyer named ${safeBuyerXml} is highly interested in your post for ${safeItemXml}. Please log into the app to update the status.
            </Say>
            <Say voice="Polly.Aditi" language="hi-IN">
                नमस्ते! एग्रीकल्चर मार्किट से एक नया सन्देश! एक खरीदार ने आपकी पोस्ट के लिए संपर्क किया है। कृपया ऍप में जाकर अपनी पोस्ट को अपडेट करें।
            </Say>
            <Say voice="Polly.Raveena" language="en-IN">
                Thank you for using Harvest Mind Marketplace! Goodbye.
            </Say>
        </Response>
      `;

      console.log(`[TWILIO SYSTEM] Target Number: ${maskPhone(targetNumber)}`);
      console.log(`[TWILIO SYSTEM] Dispatching Multi-lingual SMS...`);
      
      // Initialize Twilio
      const client = twilio(twilioSid, twilioAuth);

      // Send Real SMS
      try {
          await client.messages.create({
              body: smsMessage,
              from: twilioFromNumber,
              to: targetNumber
          });
          console.log("[TWILIO SYSTEM] SMS Dispatched Successfully.");
      } catch(smsErr: any) {
          console.warn("[TWILIO SYSTEM] SMS Failed:", smsErr.message);
      }

      // Trigger Real Voice Call
      console.log(`[TWILIO SYSTEM] Dispatching Voice Call...`);
      try {
          await client.calls.create({
              twiml: twiMLVoice,
              to: targetNumber,
              from: twilioFromNumber
          });
          console.log("[TWILIO SYSTEM] Voice Call Dispatched Successfully.");
      } catch(callErr: any) {
          console.warn("[TWILIO SYSTEM] Voice Call Failed:", callErr.message);
      }

      res.json({ success: true, message: "Twilio Multi-lingual Delivery Dispatched" });
    } catch (e: any) {
      if (e instanceof ZodError) {
        return res.status(400).json({ error: "Invalid reminder request.", errors: e.errors });
      }
      console.error("[TWILIO SYSTEM] Fatal error in integration:", e.message);
      res.status(500).json({ error: "Reminder failed" });
    }
  });

  // Market Prices from Gov API
  app.get('/api/market-prices/realtime', marketPricesLimiter, async (req, res) => {
    try {
      const crop = req.query.crop as string;
      if (!crop) return res.status(400).json({ error: "Crop query param required" });

      let govApiKey = process.env.GOV_API_KEY;

      if (!govApiKey || govApiKey.length < 5) {
        return res.status(400).json({ error: "Gov API key missing in config or environment variables." });
      }

      const datasetId = '9ef84268-d588-465a-a308-a864a43d0070';
      const agmarknetMap: Record<string, string> = {
          'paddy': 'Paddy(Dhan)(Common)',
          'wheat': 'Wheat',
          'cotton': 'Cotton',
          'maize': 'Maize',
          'soyabean': 'Soyabean',
          'tomato': 'Tomato',
          'potato': 'Potato',
          'onion': 'Onion',
          'chili': 'Chilly Capsicum',
          'mango': 'Mango',
          'banana': 'Banana'
      };

      const exactCropName = agmarknetMap[crop.toLowerCase()] || null;
      let govUrl = `https://api.data.gov.in/resource/${datasetId}?api-key=${govApiKey}&format=json`;
      if (exactCropName) {
          govUrl += `&limit=20&filters[commodity]=${encodeURIComponent(exactCropName)}`;
      } else {
          govUrl += `&limit=20&filters[commodity]=${encodeURIComponent(crop)}`;
      }

      const govRes = await fetch(govUrl, { signal: AbortSignal.timeout(15_000) });
      if (!govRes.ok) return res.status(500).json({ error: "Failed to fetch from Gov API" });
      
      const govData = await govRes.json();
      res.json(govData.records || []);
    } catch (e) {
      console.error("Market realtime error:", e);
      res.status(500).json({ error: "Failed to fetch market data" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
