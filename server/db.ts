import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "@shared/schema";
import * as dotenv from "dotenv";

dotenv.config();

const connectionStr = process.env.DATABASE_URL;
if (!connectionStr) {
  throw new Error("DATABASE_URL environment variable is required.");
}

const isLocalDb = /@(localhost|127\.0\.0\.1)(:|\/)/i.test(connectionStr);
const hasSslParam = /[?&]ssl=/i.test(connectionStr);

export const poolConnection = mysql.createPool({
  uri: connectionStr,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ...(!isLocalDb && !hasSslParam
    ? { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } }
    : {}),
});

export const db = drizzle(poolConnection, { schema, mode: "default" });