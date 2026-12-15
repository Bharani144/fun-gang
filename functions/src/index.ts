import { setGlobalOptions } from "firebase-functions/v2";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "crypto";

initializeApp();
setGlobalOptions({ region: "asia-south1", maxInstances: 5 });

const SETUP_KEY = defineSecret("SETUP_KEY");
const db = getFirestore();
const authDoc = () => db.doc("_private/auth");

// ---------- helpers ----------
function hashSecret(secret: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(secret, salt, 64);
  return salt.toString("hex") + ":" + h.toString("hex");
}

function verifySecret(secret: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(":");
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(secret, Buffer.from(saltHex, "hex"), 64);
  return timingSafeEqual(actual, expected);
}

function sameText(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

function attemptRef(prefix: string, ip: string) {
  const key = createHash("sha256").update(ip).digest("hex").slice(0, 32);
  return db.doc(`_private/attempt_${prefix}_${key}`);
}

async function assertNotLocked(ref: FirebaseFirestore.DocumentReference) {
  const s = await ref.get();
  const lockedUntil = s.data()?.lockedUntil || 0;
  if (lockedUntil > Date.now()) {
    throw new HttpsError("resource-exhausted", "Too many wrong attempts. Try again in 15 minutes.");
  }
}

async function recordFailure(ref: FirebaseFirestore.DocumentReference) {
  await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    const count = (s.data()?.count || 0) + 1;
    if (count >= 5) {
      t.set(ref, { count: 0, lockedUntil: Date.now() + 15 * 60 * 1000 });
    } else {
      t.set(ref, { count, lockedUntil: 0 });
    }
  });
}

function text(v: unknown, name: string, min: number, max: number): string {
  if (typeof v !== "string" || v.length < min || v.length > max) {
    throw new HttpsError("invalid-argument", `${name} must be ${min} to ${max} characters.`);
  }
  return v;
}

// ---------- one-time setup ----------
export const bootstrapCredentials = onCall({ secrets: [SETUP_KEY] }, async (request) => {
  const data = request.data || {};
  const setupKey = text(data.setupKey, "Setup key", 1, 200);
  if (!sameText(setupKey, SETUP_KEY.value())) {
    throw new HttpsError("permission-denied", "Wrong setup key.");
  }
  const existing = await authDoc().get();
  if (existing.exists) {
    throw new HttpsError("already-exists", "Login is already set up.");
  }
  const username = text(data.username, "Username", 3, 40).trim().toLowerCase();
  const password = text(data.password, "Password", 8, 100);
  const adminPin = text(data.adminPin, "Admin PIN", 4, 12);
  if (!/^\d+$/.test(adminPin)) {
    throw new HttpsError("invalid-argument", "Admin PIN must be digits only.");
  }
  await authDoc().set({
    username,
    passwordHash: hashSecret(password),
    adminPinHash: hashSecret(adminPin),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

// ---------- shared member login ----------
export const memberLogin = onCall(async (request) => {
  const data = request.data || {};
  const username = text(data.username, "Username", 1, 40).trim().toLowerCase();
  const password = text(data.password, "Password", 1, 100);

  const ref = attemptRef("login", request.rawRequest.ip || "unknown");
  await assertNotLocked(ref);

  const snap = await authDoc().get();
  if (!snap.exists) {
    throw new HttpsError("failed-precondition", "Login is not set up yet.");
  }
  const d = snap.data()!;
  const userOk = sameText(username, d.username);
  const passOk = verifySecret(password, d.passwordHash);
  if (!userOk || !passOk) {
    await recordFailure(ref);
    throw new HttpsError("unauthenticated", "Wrong username or password.");
  }
  await ref.delete();
  const token = await getAuth().createCustomToken("shared-member", { role: "member" });
  return { token };
});

// ---------- admin unlock (treasurer PIN) ----------
export const unlockAdmin = onCall(async (request) => {
  const role = request.auth?.token?.role;
  if (role !== "member" && role !== "admin") {
    throw new HttpsError("unauthenticated", "Please log in first.");
  }
  const pin = text((request.data || {}).pin, "PIN", 4, 12);

  const ref = attemptRef("admin", request.rawRequest.ip || "unknown");
  await assertNotLocked(ref);

  const snap = await authDoc().get();
  if (!snap.exists) {
    throw new HttpsError("failed-precondition", "Login is not set up yet.");
  }
  if (!verifySecret(pin, snap.data()!.adminPinHash)) {
    await recordFailure(ref);
    throw new HttpsError("permission-denied", "Wrong PIN.");
  }
  await ref.delete();
  const token = await getAuth().createCustomToken("shared-admin", { role: "admin" });
  return { token };
});

// ---------- change the common password (admin only) ----------
export const changeCommonPassword = onCall(async (request) => {
  if (request.auth?.token?.role !== "admin") {
    throw new HttpsError("permission-denied", "Admin unlock required.");
  }
  const newPassword = text((request.data || {}).newPassword, "New password", 8, 100);
  await authDoc().update({
    passwordHash: hashSecret(newPassword),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await db.collection("audit_logs").add({
    actorId: "admin",
    action: "common_password_changed",
    targetCollection: "_private",
    targetDocumentId: "auth",
    details: "Common password changed",
    timestamp: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});