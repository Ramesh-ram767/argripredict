import crypto from "crypto";
import {
  users,
  crops,
  predictions,
  recommendations,
  chats,
  weather,
  type User,
  type SafeUser,
  type UpsertUser,
  type InsertCrop,
  type Crop,
  type InsertPrediction,
  type Prediction,
  type InsertRecommendation,
  type Recommendation,
  type InsertChat,
  type Chat,
  type Weather,
  problems,
  solutions,
  type InsertProblem,
  type Problem,
  type InsertSolution,
  type Solution,
  messages,
  type InsertMessage,
  type Message,
  healthyCropData,
  type InsertHealthyCropData,
  type HealthyCropData,
  cropListings,
  type InsertCropListing,
  type CropListing,
  agriTools,
  type InsertAgriTool,
  type AgriTool,
  animalListings,
  type InsertAnimalListing,
  type AnimalListing,
  ffSeeds,
  type InsertFfSeed,
  type FfSeed,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc } from "drizzle-orm";

export function toSafeUser(user: User): SafeUser {
  const { passwordHash: _ph, failedLoginAttempts: _fl, lockedUntil: _lu, ...safe } = user;
  return safe;
}

export class DatabaseStorage {
  toSafeUser(user: User): SafeUser {
    return toSafeUser(user);
  }

  // User operations
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const normalized = email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, normalized));
    return user;
  }

  async createUser(userData: Omit<UpsertUser, "id"> & { id?: string }): Promise<User> {
    const id = userData.id || crypto.randomUUID();
    const email = userData.email.trim().toLowerCase();
    await db.insert(users).values({ ...userData, id, email });
    const [created] = await db.select().from(users).where(eq(users.id, id));
    return created;
  }

  async updateUser(id: string, data: Partial<UpsertUser>): Promise<User | undefined> {
    await db
      .update(users)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(users.id, id));
    return this.getUser(id);
  }

  /**
   * Safe upsert: explicit lookup by id or normalized email avoids TiDB multi-unique
   * ON DUPLICATE KEY UPDATE pitfalls and prevents returning undefined on conflicts.
   */
  async upsertUser(userData: UpsertUser): Promise<User> {
    const existingById = userData.id ? await this.getUser(userData.id) : undefined;
    const existing = existingById ?? (userData.email ? await this.getUserByEmail(userData.email) : undefined);

    if (existing) {
      const updated = await this.updateUser(existing.id, {
        firstName: userData.firstName ?? existing.firstName,
        lastName: userData.lastName ?? existing.lastName,
        phone: userData.phone !== undefined ? userData.phone : existing.phone,
        age: userData.age !== undefined ? userData.age : existing.age,
        address: userData.address !== undefined ? userData.address : existing.address,
        avatarUrl: userData.avatarUrl !== undefined ? userData.avatarUrl : existing.avatarUrl,
        role: userData.role ?? existing.role,
        language: userData.language ?? existing.language,
        testPassed: userData.testPassed !== undefined ? userData.testPassed : existing.testPassed,
        testAttempts: userData.testAttempts !== undefined ? userData.testAttempts : existing.testAttempts,
        lastTestDate: userData.lastTestDate !== undefined ? userData.lastTestDate : existing.lastTestDate,
      });
      return updated!;
    }

    return this.createUser(userData);
  }

  // Crop operations
  async createCrop(crop: InsertCrop): Promise<Crop> {
    const id = crypto.randomUUID();
    await db.insert(crops).values({ ...crop, id });
    const [newCrop] = await db.select().from(crops).where(eq(crops.id, id));
    return newCrop;
  }

  async getCropsByUserId(userId: string): Promise<Crop[]> {
    return await db.select().from(crops).where(eq(crops.userId, userId)).orderBy(desc(crops.createdAt));
  }

  async getCropById(id: string): Promise<Crop | undefined> {
    const [crop] = await db.select().from(crops).where(eq(crops.id, id));
    return crop;
  }

  // Prediction operations
  async createPrediction(prediction: InsertPrediction): Promise<Prediction> {
    const id = crypto.randomUUID();
    await db.insert(predictions).values({ ...prediction, id });
    const [newPrediction] = await db.select().from(predictions).where(eq(predictions.id, id));
    return newPrediction;
  }

  async getPredictionsByUserId(userId: string): Promise<Prediction[]> {
    return await db.select().from(predictions).where(eq(predictions.userId, userId)).orderBy(desc(predictions.createdAt));
  }

  async getPredictionsByCropId(cropId: string): Promise<Prediction[]> {
    return await db.select().from(predictions).where(eq(predictions.cropId, cropId)).orderBy(desc(predictions.createdAt));
  }

  async enforcePredictionLimit(userId: string, limit: number): Promise<void> {
    const userPredictions = await this.getPredictionsByUserId(userId);
    if (userPredictions.length > limit) {
      const excessPredictions = userPredictions.slice(limit);
      for (const p of excessPredictions) {
        await db.delete(predictions).where(eq(predictions.id, p.id));
      }
    }
  }

  // Recommendation operations
  async createRecommendation(recommendation: InsertRecommendation): Promise<Recommendation> {
    const id = crypto.randomUUID();
    await db.insert(recommendations).values({ ...recommendation, id });
    const [newRecommendation] = await db.select().from(recommendations).where(eq(recommendations.id, id));
    return newRecommendation;
  }

  async getRecommendationsByCropId(cropId: string): Promise<Recommendation[]> {
    return await db.select().from(recommendations).where(eq(recommendations.cropId, cropId)).orderBy(desc(recommendations.createdAt));
  }

  // Chat operations
  async createChat(chat: InsertChat): Promise<Chat> {
    const id = crypto.randomUUID();
    await db.insert(chats).values({ ...chat, id });
    const [newChat] = await db.select().from(chats).where(eq(chats.id, id));
    return newChat;
  }

  async getChatsByUserId(userId: string): Promise<Chat[]> {
    return await db.select().from(chats).where(eq(chats.userId, userId)).orderBy(desc(chats.timestamp));
  }

  // Weather operations
  async getWeatherByDistrict(district: string): Promise<Weather | undefined> {
    const [weatherData] = await db.select().from(weather).where(eq(weather.district, district)).orderBy(desc(weather.date)).limit(1);
    return weatherData;
  }

  // Problem operations
  async createProblem(problem: InsertProblem): Promise<Problem> {
    const id = crypto.randomUUID();
    await db.insert(problems).values({ ...problem, id });
    const [newProblem] = await db.select().from(problems).where(eq(problems.id, id));
    return newProblem;
  }

  async getProblems(): Promise<Problem[]> {
    return await db.select().from(problems).orderBy(desc(problems.createdAt));
  }

  async getProblemsByUserId(userId: string): Promise<Problem[]> {
    return await db.select().from(problems).where(eq(problems.userId, userId)).orderBy(desc(problems.createdAt));
  }

  async getProblemById(id: string): Promise<Problem | undefined> {
    const [problem] = await db.select().from(problems).where(eq(problems.id, id));
    return problem;
  }

  async updateProblemStatus(id: string, status: string): Promise<Problem | undefined> {
    await db.update(problems).set({ status }).where(eq(problems.id, id));
    return this.getProblemById(id);
  }

  // Solution operations
  async createSolution(solution: InsertSolution): Promise<Solution> {
    const id = crypto.randomUUID();
    await db.insert(solutions).values({ ...solution, id });
    const [newSolution] = await db.select().from(solutions).where(eq(solutions.id, id));
    return newSolution;
  }

  async getSolutionsByProblemId(problemId: string): Promise<Solution[]> {
    return await db.select().from(solutions).where(eq(solutions.problemId, problemId)).orderBy(desc(solutions.createdAt));
  }

  async getSolutionsByGuiderId(guiderId: string): Promise<Solution[]> {
    return await db.select().from(solutions).where(eq(solutions.guiderId, guiderId)).orderBy(desc(solutions.createdAt));
  }

  // Message operations
  async createMessage(msg: InsertMessage): Promise<Message> {
    const id = crypto.randomUUID();
    await db.insert(messages).values({ ...msg, id });
    const [newMessage] = await db.select().from(messages).where(eq(messages.id, id));
    return newMessage;
  }

  async getMessages(): Promise<Message[]> {
    return await db.select().from(messages).orderBy(desc(messages.createdAt));
  }

  // Admin operations (never return password hashes!)
  async getAllUsers(): Promise<User[]> {
    return await db.select().from(users).orderBy(desc(users.createdAt));
  }

  async getAllSafeUsers(): Promise<SafeUser[]> {
    const rows = await this.getAllUsers();
    return rows.map(toSafeUser);
  }

  async getAllPredictions(): Promise<Prediction[]> {
    return await db.select().from(predictions).orderBy(desc(predictions.createdAt));
  }

  // Healthy Crop Data operations
  async logHealthyCrop(data: InsertHealthyCropData): Promise<HealthyCropData> {
    const id = crypto.randomUUID();
    await db.insert(healthyCropData).values({ ...data, id });
    const [newCrop] = await db.select().from(healthyCropData).where(eq(healthyCropData.id, id));
    return newCrop;
  }

  async getAllHealthyCrops(): Promise<HealthyCropData[]> {
    return await db.select().from(healthyCropData).orderBy(desc(healthyCropData.createdAt));
  }

  // Marketplace operations
  async createCropListing(listing: InsertCropListing): Promise<CropListing> {
    const id = crypto.randomUUID();
    await db.insert(cropListings).values({ ...listing, id });
    const [newListing] = await db.select().from(cropListings).where(eq(cropListings.id, id));
    return newListing;
  }

  async getCropListingById(id: string): Promise<CropListing | undefined> {
    const [listing] = await db.select().from(cropListings).where(eq(cropListings.id, id));
    return listing;
  }

  async getAllCropListings(): Promise<CropListing[]> {
    return await db.select().from(cropListings).where(eq(cropListings.status, "active")).orderBy(desc(cropListings.createdAt));
  }

  async getCropListingsByUserId(userId: string): Promise<CropListing[]> {
    return await db.select().from(cropListings).where(eq(cropListings.userId, userId)).orderBy(desc(cropListings.createdAt));
  }

  async updateCropListing(id: string, data: Partial<InsertCropListing>): Promise<CropListing | undefined> {
    await db.update(cropListings).set(data).where(eq(cropListings.id, id));
    return this.getCropListingById(id);
  }

  async deleteCropListing(id: string): Promise<void> {
    await db.delete(cropListings).where(eq(cropListings.id, id));
  }

  async createAgriTool(tool: InsertAgriTool): Promise<AgriTool> {
    const id = crypto.randomUUID();
    await db.insert(agriTools).values({ ...tool, id });
    const [newTool] = await db.select().from(agriTools).where(eq(agriTools.id, id));
    return newTool;
  }

  async getAgriToolById(id: string): Promise<AgriTool | undefined> {
    const [tool] = await db.select().from(agriTools).where(eq(agriTools.id, id));
    return tool;
  }

  async getAllAgriTools(): Promise<AgriTool[]> {
    return await db.select().from(agriTools).where(eq(agriTools.status, "active")).orderBy(desc(agriTools.createdAt));
  }

  async getAgriToolsByUserId(userId: string): Promise<AgriTool[]> {
    return await db.select().from(agriTools).where(eq(agriTools.userId, userId)).orderBy(desc(agriTools.createdAt));
  }

  async updateAgriTool(id: string, data: Partial<InsertAgriTool>): Promise<AgriTool | undefined> {
    await db.update(agriTools).set(data).where(eq(agriTools.id, id));
    return this.getAgriToolById(id);
  }

  async deleteAgriTool(id: string): Promise<void> {
    await db.delete(agriTools).where(eq(agriTools.id, id));
  }

  async createAnimalListing(animal: InsertAnimalListing): Promise<AnimalListing> {
    const id = crypto.randomUUID();
    await db.insert(animalListings).values({ ...animal, id });
    const [newAnimal] = await db.select().from(animalListings).where(eq(animalListings.id, id));
    return newAnimal;
  }

  async getAnimalListingById(id: string): Promise<AnimalListing | undefined> {
    const [animal] = await db.select().from(animalListings).where(eq(animalListings.id, id));
    return animal;
  }

  async getAllAnimalListings(): Promise<AnimalListing[]> {
    return await db.select().from(animalListings).where(eq(animalListings.status, "active")).orderBy(desc(animalListings.createdAt));
  }

  async getAnimalListingsByUserId(userId: string): Promise<AnimalListing[]> {
    return await db.select().from(animalListings).where(eq(animalListings.userId, userId)).orderBy(desc(animalListings.createdAt));
  }

  async updateAnimalListing(id: string, data: Partial<InsertAnimalListing>): Promise<AnimalListing | undefined> {
    await db.update(animalListings).set(data).where(eq(animalListings.id, id));
    return this.getAnimalListingById(id);
  }

  async deleteAnimalListing(id: string): Promise<void> {
    await db.delete(animalListings).where(eq(animalListings.id, id));
  }

  async createFfSeed(seed: InsertFfSeed): Promise<FfSeed> {
    const id = crypto.randomUUID();
    await db.insert(ffSeeds).values({ ...seed, id });
    const [newSeed] = await db.select().from(ffSeeds).where(eq(ffSeeds.id, id));
    return newSeed;
  }

  async getAllFfSeeds(): Promise<FfSeed[]> {
    return await db.select().from(ffSeeds).orderBy(desc(ffSeeds.createdAt));
  }
}

export const storage = new DatabaseStorage();
