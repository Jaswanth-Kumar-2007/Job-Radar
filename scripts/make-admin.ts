/** Create or promote an admin:  npm run make-admin -- you@example.com [password]
 *  Existing user -> flagged admin. New user -> needs a password (min 8 chars). */
import { pool, SCHEMA } from "../src/lib/db";
import { hashPassword, normEmail, validEmail, validPassword } from "../src/lib/auth";
const [emailArg, pw] = process.argv.slice(2);
const email = normEmail(emailArg ?? "");
if (!validEmail(email)) { console.error("Usage: npm run make-admin -- email [password]"); process.exit(1); }
await pool.query(SCHEMA);
const u = await pool.query("SELECT id FROM users WHERE email=$1", [email]);
if (u.rows[0]) { await pool.query("UPDATE users SET is_admin=true WHERE id=$1", [u.rows[0].id]); console.log(`${email} is now an admin.`); }
else {
  if (!pw || !validPassword(pw)) { console.error("No such user. Pass a password (8+ chars) to create one."); process.exit(1); }
  await pool.query("INSERT INTO users(email,password_hash,is_admin) VALUES ($1,$2,true)", [email, await hashPassword(pw)]);
  console.log(`Admin ${email} created.`);
}
await pool.end();
