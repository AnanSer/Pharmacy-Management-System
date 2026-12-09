import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { audit, one, pool, Problem, transaction } from './db.js';

const derive = promisify(scrypt);
const hash = value => createHash('sha256').update(value).digest('hex');

export async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}

async function passwordMatches(password, stored) {
  const [salt, expected] = stored?.split(':') || ['0'.repeat(32), '0'.repeat(128)];
  const actual = await derive(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex')) && Boolean(stored);
}

export async function signIn(email, password) {
  const staff = await one(pool, 'select * from pharmacy.staff where email=$1 and active', [email]);
  if (!(await passwordMatches(password, staff?.password_hash))) throw new Problem(401, 'Email or password is incorrect.');
  const token = randomBytes(32).toString('hex');
  return transaction(async db => {
    const current = await one(db, 'select id,name,email,role from staff where id=$1 and active and password_hash=$2', [staff.id, staff.password_hash]);
    if (!current) throw new Problem(401, 'Email or password is incorrect.');
    await db.query('delete from sessions where staff_id=$1 and expires_at <= now()', [staff.id]);
    await db.query("insert into sessions values ($1,$2,now()+interval '10 hours')", [hash(token), staff.id]);
    await audit(db, staff.id, 'signed_in', staff.id);
    return { token, staff: current };
  });
}

export async function session(db, authorization) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization || '')?.[1];
  if (!token) throw new Problem(401, 'Sign in to continue.');
  const tokenHash = hash(token);
  const staff = await one(db, `select s.id,s.name,s.email,s.role
    from pharmacy.staff s join pharmacy.sessions a on a.staff_id=s.id
    where a.token_hash=$1 and s.active and a.expires_at>now()`, [tokenHash]);
  if (!staff) throw new Problem(401, 'Your session ended. Sign in to continue.');
  return { ...staff, tokenHash };
}

export function requireManager(staff) {
  if (staff.role !== 'manager') throw new Problem(403, 'A manager account is required.');
}
