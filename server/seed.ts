import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { salonMembers, salons, services, users } from "../drizzle/schema";
import { getDb } from "./db";

async function main() {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_URL est requis pour le seed.");
  const openId = process.env.OWNER_OPEN_ID || "local-owner";
  await db.insert(users).values({ openId, name: "Responsable NALIA", email: process.env.SEED_OWNER_EMAIL || "responsable@nalia.local", role: "admin" }).onConflictDoUpdate({ target: users.openId, set: { name: "Responsable NALIA", role: "admin", updatedAt: new Date() } });
  const ownerRows = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  const owner = ownerRows[0];
  if (!owner) throw new Error("Impossible de retrouver le responsable.");
  await db.insert(salons).values({ ownerUserId: owner.id, name: "Maison Nia", publicCode: "NIA247", city: "Dakar", address: "12, rue Félix-Faure, Dakar", phone: "+221 77 000 24 70", description: "Un espace de beauté où coiffure et maquillage sont pensés pour vous.", status: "approved", plan: "monthly" }).onConflictDoUpdate({ target: salons.publicCode, set: { ownerUserId: owner.id, status: "approved", updatedAt: new Date() } });
  const salonRows = await db.select().from(salons).where(eq(salons.publicCode, "NIA247")).limit(1);
  const salon = salonRows[0];
  if (!salon) throw new Error("Impossible de retrouver le salon.");
  await db.insert(salonMembers).values({ salonId: salon.id, userId: owner.id, role: "principal", active: true }).onConflictDoUpdate({ target: [salonMembers.salonId, salonMembers.userId], set: { active: true } });
  const seedServices = [
    ["Coupe & mise en forme", "Diagnostic, coupe et coiffage personnalisé.", "coiffure", 45, 12000],
    ["Nattes collées", "Un style précis, réalisé avec soin.", "coiffure", 90, 18000],
    ["Soin profond", "Rituel nourrissant et massage du cuir chevelu.", "coiffure", 60, 15000],
    ["Maquillage naturel", "Teint léger et mise en beauté personnalisée.", "maquillage", 45, 10000],
    ["Maquillage de cérémonie", "Une mise en beauté pour votre événement.", "maquillage", 75, 20000],
  ] as const;
  for (const [name, description, category, durationMinutes, priceXof] of seedServices) {
    const existing = await db.select({ id: services.id }).from(services).where(and(eq(services.salonId, salon.id), eq(services.name, name))).limit(1);
    if (existing[0]) {
      await db.update(services).set({ description, category, durationMinutes, priceXof, active: true, updatedAt: new Date() }).where(eq(services.id, existing[0].id));
    } else {
      await db.insert(services).values({ salonId: salon.id, name, description, category, durationMinutes, priceXof, active: true });
    }
  }
  console.log(`Seed NALIA terminé pour ${salon.name} (${salon.publicCode}).`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
