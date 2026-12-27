import crypto from "crypto";
import {
  mysqlTable,
  varchar,
  text,
  int,
  float,
  timestamp,
  json,
  boolean,
  mediumtext,
} from "drizzle-orm/mysql-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Dedicated persistent session storage (compatible with express-mysql-session DDL)
export const expressSessions = mysqlTable("express_sessions", {
  sessionId: varchar("session_id", { length: 128 }).primaryKey(),
  expires: int("expires", { unsigned: true }).notNull(),
  data: mediumtext("data"),
});

// Fresh active users table (Phase 2B: no plaintext passwords, no firebase_uid collision, email unique only)
export const users = mysqlTable("users", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  firstName: varchar("first_name", { length: 100 }).notNull(),
  lastName: varchar("last_name", { length: 100 }).notNull().default(""),
  phone: varchar("phone", { length: 50 }),
  age: int("age"),
  address: text("address"),
  avatarUrl: varchar("avatar_url", { length: 1024 }),
  role: varchar("role", { length: 20 }).notNull().default("farmer"), // farmer | guider | admin
  status: varchar("status", { length: 20 }).notNull().default("active"), // active | disabled
  language: varchar("language", { length: 10 }).notNull().default("en"),
  testPassed: boolean("test_passed").notNull().default(false),
  testAttempts: int("test_attempts").notNull().default(0),
  lastTestDate: timestamp("last_test_date"),
  emailVerifiedAt: timestamp("email_verified_at"),
  failedLoginAttempts: int("failed_login_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
});

// Password reset tokens (SHA-256 hash only, never raw tokens)
export const passwordResetTokens = mysqlTable("password_reset_tokens", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Sanitized archive of retired legacy accounts (NO passwords/tokens)
export const legacyUsersArchive = mysqlTable("legacy_users_archive", {
  legacyUserId: varchar("legacy_user_id", { length: 36 }).primaryKey(),
  legacyEmailSha256: varchar("legacy_email_sha256", { length: 64 }),
  legacyFirstName: varchar("legacy_first_name", { length: 100 }),
  legacyLastName: varchar("legacy_last_name", { length: 100 }),
  legacyPhoneLast4: varchar("legacy_phone_last4", { length: 4 }),
  legacyRole: varchar("legacy_role", { length: 50 }).notNull(),
  legacyTestPassed: boolean("legacy_test_passed").default(false),
  archivedAt: timestamp("archived_at").defaultNow(),
});

// Verified account-claim workflow requests (no auto-linking by email)
export const accountClaimRequests = mysqlTable("account_claim_requests", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  newUserId: varchar("new_user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | approved | rejected | revoked
  verificationMethod: varchar("verification_method", { length: 50 }),
  evidenceSummary: text("evidence_summary"),
  reviewedByAdminId: varchar("reviewed_by_admin_id", { length: 36 }),
  reviewedAt: timestamp("reviewed_at"),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Immutable audit trail for every ownership reassignment
export const ownershipAuditLog = mysqlTable("ownership_audit_log", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  tableName: varchar("table_name", { length: 64 }).notNull(),
  recordId: varchar("record_id", { length: 36 }).notNull(),
  previousLegacyUserId: varchar("previous_legacy_user_id", { length: 36 }),
  previousUserId: varchar("previous_user_id", { length: 36 }),
  newUserId: varchar("new_user_id", { length: 36 }),
  claimRequestId: varchar("claim_request_id", { length: 36 }),
  actorAdminId: varchar("actor_admin_id", { length: 36 }),
  action: varchar("action", { length: 32 }).notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const crops = mysqlTable("crops", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  cropType: varchar("crop_type", { length: 100 }).notNull(),
  soilType: varchar("soil_type", { length: 100 }).notNull(),
  farmArea: float("farm_area").notNull(),
  sowingDate: timestamp("sowing_date").notNull(),
  district: varchar("district", { length: 100 }).notNull(),
  state: varchar("state", { length: 100 }).notNull(),
  fieldBoundaries: json("field_boundaries"),
  smsAlertsEnabled: boolean("sms_alerts_enabled").default(true),
  phoneNumber: varchar("phone_number", { length: 20 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const predictions = mysqlTable("predictions", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  cropId: varchar("crop_id", { length: 36 }).references(() => crops.id, { onDelete: "cascade" }),
  cropType: varchar("crop_type", { length: 100 }),
  moisture: float("moisture"),
  temp: float("temp"),
  ph: float("ph"),
  npkStr: varchar("npk_str", { length: 50 }),
  predictedYield: float("predicted_yield").notNull(),
  confidence: float("confidence").notNull(),
  factors: json("factors"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const recommendations = mysqlTable("recommendations", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  cropId: varchar("crop_id", { length: 36 }).notNull().references(() => crops.id, { onDelete: "cascade" }),
  irrigationSchedule: text("irrigation_schedule"),
  fertilizerType: varchar("fertilizer_type", { length: 100 }),
  fertilizerAmount: varchar("fertilizer_amount", { length: 100 }),
  pestControl: text("pest_control"),
  confidence: float("confidence").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const chats = mysqlTable("chats", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  language: varchar("language", { length: 10 }).notNull(),
  timestamp: timestamp("timestamp").defaultNow(),
});

export const weather = mysqlTable("weather", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  district: varchar("district", { length: 100 }).notNull(),
  temperature: float("temperature"),
  humidity: float("humidity"),
  rainfall: float("rainfall"),
  windSpeed: float("wind_speed"),
  weatherType: varchar("weather_type", { length: 50 }),
  date: timestamp("date").defaultNow(),
});

export const iotData = mysqlTable("iot_data", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  deviceId: varchar("device_id", { length: 100 }),
  moisture: float("moisture"),
  temperature: float("temperature"),
  ph: float("ph"),
  npkIndex: varchar("npk_index", { length: 50 }),
  timestamp: timestamp("timestamp").defaultNow(),
});

export const problems = mysqlTable("problems", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  audioUrl: mediumtext("audio_url"),
  imageUrl: mediumtext("image_url"),
  status: varchar("status", { length: 50 }).notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const solutions = mysqlTable("solutions", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  problemId: varchar("problem_id", { length: 36 }).notNull().references(() => problems.id, { onDelete: "cascade" }),
  guiderId: varchar("guider_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyGuiderId: varchar("legacy_guider_id", { length: 36 }),
  solutionText: text("solution_text").notNull(),
  audioUrl: mediumtext("audio_url"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const messages = mysqlTable("messages", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 150 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 50 }),
  farmSize: varchar("farm_size", { length: 100 }),
  message: text("message").notNull(),
  status: varchar("status", { length: 50 }).notNull().default("unread"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const healthyCropData = mysqlTable("healthy_crop_data", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  cropType: varchar("crop_type", { length: 100 }),
  soilType: varchar("soil_type", { length: 100 }),
  temperature: float("temperature"),
  humidity: float("humidity"),
  moisture: float("moisture"),
  nitrogen: float("nitrogen"),
  phosphorus: float("phosphorus"),
  potassium: float("potassium"),
  fertilizerUsed: varchar("fertilizer_used", { length: 100 }),
  yieldScore: float("yield_score"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const cropListings = mysqlTable("crop_listings", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  cropName: varchar("crop_name", { length: 150 }).notNull(),
  category: varchar("category", { length: 100 }).notNull(),
  quantity: float("quantity").notNull(),
  unit: varchar("unit", { length: 50 }).notNull(),
  pricePerUnit: float("price_per_unit").notNull(),
  state: varchar("state", { length: 100 }).notNull(),
  district: varchar("district", { length: 100 }).notNull(),
  location: text("location").notNull(),
  sellerName: varchar("seller_name", { length: 150 }).notNull(),
  phone: varchar("phone", { length: 50 }).notNull(),
  notes: text("notes"),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const agriTools = mysqlTable("agri_tools", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  toolName: varchar("tool_name", { length: 150 }).notNull(),
  category: varchar("category", { length: 100 }).notNull(),
  rentPricePerDay: float("rent_price_per_day").default(0),
  salePrice: float("sale_price").default(0),
  state: varchar("state", { length: 100 }).notNull(),
  district: varchar("district", { length: 100 }).notNull(),
  ownerName: varchar("owner_name", { length: 150 }).notNull(),
  phone: varchar("phone", { length: 50 }).notNull(),
  availability: varchar("availability", { length: 50 }).default("Available"),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const animalListings = mysqlTable("animal_listings", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  animalType: varchar("animal_type", { length: 100 }).notNull(),
  breed: varchar("breed", { length: 100 }).notNull(),
  age: varchar("age", { length: 50 }).notNull(),
  price: float("price").notNull(),
  healthStatus: varchar("health_status", { length: 100 }).default("Healthy"),
  vaccinated: boolean("vaccinated").default(true),
  state: varchar("state", { length: 100 }).notNull(),
  district: varchar("district", { length: 100 }).notNull(),
  sellerName: varchar("seller_name", { length: 150 }).notNull(),
  phone: varchar("phone", { length: 50 }).notNull(),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const ffSeeds = mysqlTable("ff_seeds", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  seedName: varchar("seed_name", { length: 150 }).notNull(),
  cropType: varchar("crop_type", { length: 100 }).notNull(),
  pricePerKg: float("price_per_kg").notNull(),
  growthDays: int("growth_days"),
  refundPolicy: text("refund_policy"),
  availableStates: text("available_states"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const pmfbyApplications = mysqlTable("pmfby_applications", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  legacyUserId: varchar("legacy_user_id", { length: 36 }),
  name: varchar("name", { length: 150 }).notNull(),
  mobile: varchar("mobile", { length: 50 }).notNull(),
  state: varchar("state", { length: 100 }).notNull(),
  district: varchar("district", { length: 100 }).notNull(),
  cropType: varchar("crop_type", { length: 100 }).notNull(),
  season: varchar("season", { length: 20 }).notNull(),
  bankDetails: varchar("bank_details", { length: 255 }),
  insuranceStatus: varchar("insurance_status", { length: 50 }).default("pending"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Insert schemas
export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertCropSchema = createInsertSchema(crops).omit({ id: true, createdAt: true });
export const insertPredictionSchema = createInsertSchema(predictions).omit({ id: true, createdAt: true });
export const insertRecommendationSchema = createInsertSchema(recommendations).omit({ id: true, createdAt: true });
export const insertChatSchema = createInsertSchema(chats).omit({ id: true, timestamp: true });
export const insertProblemSchema = createInsertSchema(problems).omit({ id: true, createdAt: true });
export const insertSolutionSchema = createInsertSchema(solutions).omit({ id: true, createdAt: true });
export const insertMessageSchema = createInsertSchema(messages).omit({ id: true, createdAt: true, status: true });
export const insertHealthyCropDataSchema = createInsertSchema(healthyCropData).omit({ id: true, createdAt: true });
export const insertCropListingSchema = createInsertSchema(cropListings).omit({ id: true, createdAt: true });
export const insertAgriToolSchema = createInsertSchema(agriTools).omit({ id: true, createdAt: true });
export const insertAnimalListingSchema = createInsertSchema(animalListings).omit({ id: true, createdAt: true });
export const insertFfSeedSchema = createInsertSchema(ffSeeds).omit({ id: true, createdAt: true });
export const insertPmfbyApplicationSchema = createInsertSchema(pmfbyApplications).omit({ id: true, createdAt: true });

// Types
export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;
export type SafeUser = Omit<User, "passwordHash" | "failedLoginAttempts" | "lockedUntil">;
export type InsertCrop = z.infer<typeof insertCropSchema>;
export type Crop = typeof crops.$inferSelect;
export type InsertPrediction = z.infer<typeof insertPredictionSchema>;
export type Prediction = typeof predictions.$inferSelect;
export type InsertRecommendation = z.infer<typeof insertRecommendationSchema>;
export type Recommendation = typeof recommendations.$inferSelect;
export type InsertChat = z.infer<typeof insertChatSchema>;
export type Chat = typeof chats.$inferSelect;
export type Weather = typeof weather.$inferSelect;
export type InsertProblem = z.infer<typeof insertProblemSchema>;
export type Problem = typeof problems.$inferSelect;
export type InsertSolution = z.infer<typeof insertSolutionSchema>;
export type Solution = typeof solutions.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Message = typeof messages.$inferSelect;
export type InsertHealthyCropData = z.infer<typeof insertHealthyCropDataSchema>;
export type HealthyCropData = typeof healthyCropData.$inferSelect;
export type InsertCropListing = z.infer<typeof insertCropListingSchema>;
export type CropListing = typeof cropListings.$inferSelect;
export type InsertAgriTool = z.infer<typeof insertAgriToolSchema>;
export type AgriTool = typeof agriTools.$inferSelect;
export type InsertAnimalListing = z.infer<typeof insertAnimalListingSchema>;
export type AnimalListing = typeof animalListings.$inferSelect;
export type InsertFfSeed = z.infer<typeof insertFfSeedSchema>;
export type FfSeed = typeof ffSeeds.$inferSelect;
export type InsertPmfbyApplication = z.infer<typeof insertPmfbyApplicationSchema>;
export type PmfbyApplication = typeof pmfbyApplications.$inferSelect;
