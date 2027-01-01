import { query, type Row } from "./db";

export interface User {
  id: string;
  name: string;
  email: string;
  ssn: string | null;
}

function toUser(row: Row): User {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    ssn: row.ssn == null ? null : String(row.ssn),
  };
}

export async function getUser(id: string): Promise<User | undefined> {
  const [row] = await query("SELECT * FROM users WHERE id = $1", [id]);
  return row && toUser(row);
}

export async function updateUserProfile(id: string, patch: Partial<User>): Promise<User | undefined> {
  const before = await getUser(id);
  if (!before) return undefined;
  const after: User = { ...before, ...patch, id };
  await query("UPDATE users SET name = $2, email = $3, ssn = $4 WHERE id = $1", [
    id,
    after.name,
    after.email,
    after.ssn,
  ]);
  return after;
}
