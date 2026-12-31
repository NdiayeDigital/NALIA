import "dotenv/config";
import { eq } from "drizzle-orm";
import { users } from "../drizzle/schema";
import { getDb } from "./db";

async function main() {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_URL est requis pour initialiser le compte propriétaire.");
  const ownerEmail = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  if (!ownerEmail) {
    throw new Error("Définissez OWNER_EMAIL dans vos variables d’environnement avant d’exécuter le seed.");
  }
  const openId = `email:${ownerEmail}`;
  await db
    .insert(users)
    .values({
      openId,
      name: "Administrateur NALIA",
      email: ownerEmail,
      role: "admin",
    })
    .onConflictDoUpdate({
      target: users.openId,
      set: { role: "admin", updatedAt: new Date() },
    });
  const ownerRows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  console.log(`Compte administrateur prêt : ${ownerRows[0]?.email ?? ownerEmail}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
