import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export const INITIAL_FESTIVAL_CLOCK = 19 * 60 + 5; // 19:05 = 1145

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      festival_clock INTEGER NOT NULL,
      reset_epoch INTEGER NOT NULL,
      duplicate_scans_blocked INTEGER NOT NULL DEFAULT 0,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shows (
      id TEXT PRIMARY KEY,
      stage TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      time_minutes INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      booth_zone TEXT NOT NULL,
      title TEXT NOT NULL,
      start_time INTEGER NOT NULL,
      end_time INTEGER NOT NULL,
      cutoff_time INTEGER NOT NULL,
      capacity INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id),
      group_name TEXT NOT NULL,
      group_size INTEGER NOT NULL,
      pass_code TEXT NOT NULL UNIQUE,
      current_zone TEXT NOT NULL,
      flexible INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      source TEXT NOT NULL,
      verified_count INTEGER,
      checked_in_at INTEGER,
      replaced_by_pass_code TEXT,
      onward_stage TEXT,
      onward_show_id TEXT,
      buffer_minutes INTEGER,
      created_at_clock INTEGER NOT NULL,
      locked_by_offer_id TEXT
    );

    CREATE TABLE IF NOT EXISTS standby_requests (
      id TEXT PRIMARY KEY,
      group_name TEXT NOT NULL,
      group_size INTEGER NOT NULL,
      origin_zone TEXT NOT NULL,
      stay_until_end INTEGER NOT NULL DEFAULT 0,
      stay_until_show_id TEXT,
      available_from INTEGER NOT NULL,
      next_stage TEXT,
      next_show_id TEXT,
      next_show_time INTEGER,
      buffer_minutes INTEGER NOT NULL DEFAULT 15,
      target_arrival INTEGER,
      status TEXT NOT NULL,
      assigned_pass_code TEXT,
      created_at_clock INTEGER NOT NULL,
      created_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS swap_offers (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      resolution_code TEXT,
      opened_session_id TEXT NOT NULL,
      target_session_id TEXT NOT NULL,
      flex_booking_id TEXT,
      flex_pass_code TEXT,
      flex_group_name TEXT,
      standby_request_id TEXT NOT NULL,
      standby_group_name TEXT NOT NULL,
      offer_a_text_ro TEXT,
      offer_b_text_ro TEXT NOT NULL,
      flex_accepted INTEGER NOT NULL DEFAULT 0,
      standby_accepted INTEGER NOT NULL DEFAULT 0,
      expires_at_ms INTEGER NOT NULL,
      explanation_ro TEXT,
      new_flex_pass_code TEXT,
      new_standby_pass_code TEXT,
      created_at_clock INTEGER NOT NULL,
      created_at_ms INTEGER NOT NULL
    );
  `);
}

function insertBaselineSeedRows(db: Database.Database): void {
  const insertShow = db.prepare(`
    INSERT INTO shows (id, stage, title, kind, time_minutes)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertShow.run('show_side', 'Side Stage', 'Side Stage Live Set', 'END', 1170); // 19:30
  insertShow.run('show_main', 'Main Stage', 'Main Stage Headliner', 'START', 1230); // 20:30

  const insertSession = db.prepare(`
    INSERT INTO sessions (id, booth_zone, title, start_time, end_time, cutoff_time, capacity)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertSession.run(
    'west_1920',
    'West Booth',
    'Filming Your Own Music Video',
    1160, // 19:20
    1170, // 19:30
    1157, // 19:17
    4,
  );
  insertSession.run(
    'east_1950',
    'East Booth',
    'Filming Your Own Music Video',
    1190, // 19:50
    1200, // 20:00
    1187, // 19:47
    4,
  );

  const insertBooking = db.prepare(`
    INSERT INTO bookings (
      id,
      session_id,
      group_name,
      group_size,
      pass_code,
      current_zone,
      flexible,
      status,
      source,
      verified_count,
      checked_in_at,
      replaced_by_pass_code,
      onward_stage,
      onward_show_id,
      buffer_minutes,
      created_at_clock,
      locked_by_offer_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Booking 1: Group C on West Booth 19:20 - 19:30 (W401)
  insertBooking.run(
    'booking_w401',
    'west_1920',
    'Group C',
    4,
    'W401',
    'Main Stage',
    0,
    'ACTIVE',
    'INITIAL',
    null,
    null,
    null,
    null,
    null,
    null,
    INITIAL_FESTIVAL_CLOCK,
    null,
  );

  // Booking 2: Grupul lui Andrew on East Booth 19:50 - 20:00 (E892), flexible = 1, onward fields NULL
  insertBooking.run(
    'booking_e892',
    'east_1950',
    'Grupul lui Andrew',
    4,
    'E892',
    'Plaza',
    1,
    'ACTIVE',
    'INITIAL',
    null,
    null,
    null,
    null,
    null,
    null,
    INITIAL_FESTIVAL_CLOCK,
    null,
  );
}

export function ensureSeeded(db: Database.Database, nowMs: number = Date.now()): void {
  const existing = db
    .prepare('SELECT id FROM system_state WHERE id = 1')
    .get() as { id: number } | undefined;

  if (existing) return;

  const seedTx = db.transaction(() => {
    db.prepare(`
      INSERT INTO system_state (id, festival_clock, reset_epoch, duplicate_scans_blocked, updated_at_ms)
      VALUES (1, ?, 1, 0, ?)
    `).run(INITIAL_FESTIVAL_CLOCK, nowMs);

    insertBaselineSeedRows(db);
  });

  seedTx();
}

export function resetToInitialSeed(db: Database.Database, nowMs: number = Date.now()): number {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT reset_epoch FROM system_state WHERE id = 1')
      .get() as { reset_epoch: number } | undefined;
    const nextEpoch = (row?.reset_epoch ?? 0) + 1;

    db.prepare('DELETE FROM swap_offers').run();
    db.prepare('DELETE FROM standby_requests').run();
    db.prepare('DELETE FROM bookings').run();
    db.prepare('DELETE FROM sessions').run();
    db.prepare('DELETE FROM shows').run();

    if (row) {
      db.prepare(`
        UPDATE system_state
        SET festival_clock = ?,
            reset_epoch = ?,
            duplicate_scans_blocked = 0,
            updated_at_ms = ?
        WHERE id = 1
      `).run(INITIAL_FESTIVAL_CLOCK, nextEpoch, nowMs);
    } else {
      db.prepare(`
        INSERT INTO system_state (id, festival_clock, reset_epoch, duplicate_scans_blocked, updated_at_ms)
        VALUES (1, ?, ?, 0, ?)
      `).run(INITIAL_FESTIVAL_CLOCK, nextEpoch, nowMs);
    }

    insertBaselineSeedRows(db);
    return nextEpoch;
  });

  return tx();
}

export function createDatabase(dbPath?: string): Database.Database {
  const resolvedPath =
    dbPath ?? process.env.SQLITE_DB_PATH ?? path.resolve(process.cwd(), 'data/setroute.sqlite');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new Database(resolvedPath);
  if (resolvedPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('foreign_keys = ON');

  initSchema(db);
  ensureSeeded(db);
  return db;
}
