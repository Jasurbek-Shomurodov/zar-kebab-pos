import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const migration = readFileSync(new URL('../migrations/320_customer_tables_server_only.sql', import.meta.url), 'utf8')
const TABLES = ['customers', 'telegram_users']

test('only the server reads or changes customers and Telegram users (320)', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      grant usage on schema auth to anon, authenticated, service_role;
      create function auth.role() returns text language sql stable as $$ select nullif(current_setting('test.role', true), '') $$;
      create table public.customers (id int primary key, name text, telegram_user_id text unique);
      create table public.telegram_users (id int primary key, telegram_user_id text unique, chat_id text,
        customer_id int references public.customers(id) on delete set null);
      create table public.orders (id int primary key, customer_id int references public.customers(id) on delete set null,
        telegram_user_id text references public.telegram_users(telegram_user_id) on delete set null);
      ${TABLES.map(table => `
        alter table public.${table} enable row level security;
        create policy staff_all_${table} on public.${table}
          for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');`).join('')}
      grant all on public.customers, public.telegram_users, public.orders to anon, authenticated, service_role;
      insert into public.customers values (1, 'A', '10');
      insert into public.telegram_users values (1, '10', '10', 1);
    `)
    const as = async (role, sql) => {
      await db.exec(`select set_config('test.role', '${role}', false); set role ${role};`)
      try {
        return await db.query(sql)
      } finally {
        await db.exec('reset role')
      }
    }

    for (const table of TABLES) {
      assert.equal((await as('authenticated', `select * from public.${table}`)).rows.length, 1, `${table} was open before`)
    }

    await db.exec(migration)
    await db.exec(migration)

    for (const role of ['anon', 'authenticated']) {
      for (const table of TABLES) {
        for (const sql of [
          `select * from public.${table}`,
          `insert into public.${table} (id) values (9)`,
          `update public.${table} set telegram_user_id = '99'`,
          `delete from public.${table}`,
        ]) await assert.rejects(as(role, sql), /permission denied/, `${role}: ${sql}`)
      }
    }

    // The bot, Mini App sign-in and order messages keep working with the service key.
    await as('service_role', `insert into public.customers values (2, 'B', '20')
      on conflict (telegram_user_id) do update set name = excluded.name`)
    await as('service_role', `insert into public.telegram_users values (2, '20', '20', 2)
      on conflict (telegram_user_id) do update set chat_id = excluded.chat_id`)
    assert.equal((await as('service_role', 'select * from public.telegram_users')).rows.length, 2)

    // Staff still save orders that point at a customer: the link check runs as the table owner.
    await as('authenticated', `insert into public.orders values (1, 2, '20')`)
    await as('authenticated', `update public.orders set customer_id = 1, telegram_user_id = '10' where id = 1`)
  } finally {
    await db.close()
  }
})
