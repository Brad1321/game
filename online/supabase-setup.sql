-- Pokémon Showdown — online play database
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run again: it only creates what is missing and replaces the functions.
--
-- Security model: the tables cannot be read or written directly by the app.
-- Everything goes through the ps_* functions below. A group's invite code is
-- the password for seeing it, and each phone keeps a private secret that proves
-- which player it is, so friends can only change their own team.

create table if not exists ps_groups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists ps_players (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references ps_groups(id) on delete cascade,
  name text not null,
  secret_hash text not null,
  team jsonb,
  app_version text,
  wins int not null default 0,
  losses int not null default 0,
  draws int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ps_players_group_name on ps_players (group_id, lower(name));

create table if not exists ps_battles (
  id bigint generated always as identity primary key,
  group_id uuid not null references ps_groups(id) on delete cascade,
  challenger_id uuid references ps_players(id) on delete set null,
  defender_id uuid references ps_players(id) on delete set null,
  challenger_name text not null,
  defender_name text not null,
  challenger_team jsonb not null,
  defender_team jsonb not null,
  seed bigint not null,
  winner smallint not null,          -- 0 = challenger won, 1 = defender won, -1 = draw
  survivors smallint not null default 0,
  app_version text,
  created_at timestamptz not null default now()
);
create index if not exists ps_battles_group_time on ps_battles (group_id, created_at desc);

alter table ps_groups  enable row level security;
alter table ps_players enable row level security;
alter table ps_battles enable row level security;
revoke all on ps_groups, ps_players, ps_battles from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on ps_groups, ps_players, ps_battles from anon, authenticated';
  end if;
end $$;

-- ---------- helpers ----------
create or replace function ps_hash(p_secret text) returns text
language sql immutable as $$ select encode(sha256(convert_to(coalesce(p_secret,''), 'UTF8')), 'hex') $$;

create or replace function ps_clean_name(p_name text) returns text
language plpgsql immutable as $$
declare n text := btrim(regexp_replace(coalesce(p_name,''), '\s+', ' ', 'g'));
begin
  if length(n) < 1 or length(n) > 20 then raise exception 'Names must be 1 to 20 characters'; end if;
  return n;
end $$;

create or replace function ps_check_secret(p_secret text) returns void
language plpgsql immutable as $$
begin
  if p_secret is null or length(p_secret) < 16 then raise exception 'Invalid device key'; end if;
end $$;

-- Returns the caller's player row, or raises if the player id and secret don't match.
create or replace function ps_me(p_player_id uuid, p_secret text) returns ps_players
language plpgsql stable security definer set search_path = public as $$
declare me ps_players;
begin
  select * into me from ps_players where id = p_player_id and secret_hash = ps_hash(p_secret);
  if not found then raise exception 'You are not in this group any more. Join again with the invite code.'; end if;
  return me;
end $$;

create or replace function ps_valid_team(p_team jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p_team) = 'array'
     and jsonb_array_length(p_team) = 6
     and not exists (select 1 from jsonb_array_elements(p_team) e
                     where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 20)
$$;

-- ---------- public API ----------
create or replace function ps_create_group(p_group_name text, p_player_name text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g ps_groups; p ps_players; c text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  perform ps_check_secret(p_secret);
  loop
    c := '';
    for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from ps_groups where code = c);
  end loop;
  insert into ps_groups(code, name) values (c, ps_clean_name(coalesce(nullif(btrim(p_group_name),''), 'Showdown crew'))) returning * into g;
  insert into ps_players(group_id, name, secret_hash) values (g.id, ps_clean_name(p_player_name), ps_hash(p_secret)) returning * into p;
  return jsonb_build_object('code', g.code, 'group_name', g.name, 'player_id', p.id, 'player_name', p.name);
end $$;

create or replace function ps_join_group(p_code text, p_player_name text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g ps_groups; p ps_players; n text := ps_clean_name(p_player_name);
begin
  perform ps_check_secret(p_secret);
  select * into g from ps_groups where code = upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
  if not found then raise exception 'No group found with that invite code'; end if;
  select * into p from ps_players where group_id = g.id and lower(name) = lower(n);
  if found then
    if p.secret_hash <> ps_hash(p_secret) then raise exception 'Someone in this group already uses the name %', p.name; end if;
  else
    if (select count(*) from ps_players where group_id = g.id) >= 30 then raise exception 'This group is full'; end if;
    insert into ps_players(group_id, name, secret_hash) values (g.id, n, ps_hash(p_secret)) returning * into p;
  end if;
  return jsonb_build_object('code', g.code, 'group_name', g.name, 'player_id', p.id, 'player_name', p.name);
end $$;

create or replace function ps_set_team(p_player_id uuid, p_secret text, p_team jsonb, p_version text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me ps_players := ps_me(p_player_id, p_secret);
begin
  if not ps_valid_team(p_team) then raise exception 'A team needs exactly 6 Pokémon'; end if;
  update ps_players set team = p_team, app_version = left(p_version, 20), updated_at = now() where id = me.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function ps_group_state(p_player_id uuid, p_secret text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me ps_players := ps_me(p_player_id, p_secret); g ps_groups;
begin
  select * into g from ps_groups where id = me.group_id;
  return jsonb_build_object(
    'group', jsonb_build_object('name', g.name, 'code', g.code),
    'me', me.id,
    'players', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'team', p.team, 'app_version', p.app_version,
        'wins', p.wins, 'losses', p.losses, 'draws', p.draws, 'updated_at', p.updated_at)
        order by p.wins desc, p.losses asc, lower(p.name))
      from ps_players p where p.group_id = g.id), '[]'::jsonb),
    'battles', coalesce((select jsonb_agg(b order by b.created_at desc) from (
        select id, challenger_id, defender_id, challenger_name, defender_name, challenger_team, defender_team,
               seed, winner, survivors, app_version, created_at
        from ps_battles where group_id = g.id order by created_at desc limit 40) b), '[]'::jsonb)
  );
end $$;

create or replace function ps_record_battle(p_player_id uuid, p_secret text, p_opponent_id uuid,
  p_my_team jsonb, p_opp_team jsonb, p_seed bigint, p_winner int, p_survivors int, p_version text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me ps_players := ps_me(p_player_id, p_secret); opp ps_players; bid bigint;
begin
  select * into opp from ps_players where id = p_opponent_id and group_id = me.group_id;
  if not found then raise exception 'That player is not in your group'; end if;
  if opp.id = me.id then raise exception 'You cannot battle yourself'; end if;
  if not ps_valid_team(p_my_team) or not ps_valid_team(p_opp_team) then raise exception 'Both teams need 6 Pokémon'; end if;
  if p_winner not in (-1, 0, 1) then raise exception 'Invalid result'; end if;
  if exists (select 1 from ps_battles where challenger_id = me.id and created_at > now() - interval '3 seconds') then
    raise exception 'Slow down — one battle at a time';
  end if;
  insert into ps_battles(group_id, challenger_id, defender_id, challenger_name, defender_name,
                         challenger_team, defender_team, seed, winner, survivors, app_version)
  values (me.group_id, me.id, opp.id, me.name, opp.name, p_my_team, p_opp_team, p_seed, p_winner,
          greatest(0, least(6, coalesce(p_survivors, 0))), left(p_version, 20))
  returning id into bid;
  update ps_players set
    wins   = wins   + case when (id = me.id and p_winner = 0) or (id = opp.id and p_winner = 1) then 1 else 0 end,
    losses = losses + case when (id = me.id and p_winner = 1) or (id = opp.id and p_winner = 0) then 1 else 0 end,
    draws  = draws  + case when p_winner = -1 then 1 else 0 end
  where id in (me.id, opp.id);
  return jsonb_build_object('ok', true, 'battle_id', bid);
end $$;

create or replace function ps_leave_group(p_player_id uuid, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me ps_players := ps_me(p_player_id, p_secret);
begin
  delete from ps_players where id = me.id;
  delete from ps_groups g where g.id = me.group_id and not exists (select 1 from ps_players where group_id = g.id);
  return jsonb_build_object('ok', true);
end $$;

-- Only the public API functions are callable by the app.
revoke all on function ps_hash(text), ps_clean_name(text), ps_check_secret(text), ps_me(uuid, text), ps_valid_team(jsonb),
  ps_create_group(text, text, text), ps_join_group(text, text, text), ps_set_team(uuid, text, jsonb, text),
  ps_group_state(uuid, text), ps_record_battle(uuid, text, uuid, jsonb, jsonb, bigint, int, int, text),
  ps_leave_group(uuid, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function ps_hash(text), ps_clean_name(text), ps_check_secret(text), ps_me(uuid, text), ps_valid_team(jsonb) from anon, authenticated';
    execute 'grant execute on function ps_create_group(text, text, text), ps_join_group(text, text, text),
      ps_set_team(uuid, text, jsonb, text), ps_group_state(uuid, text),
      ps_record_battle(uuid, text, uuid, jsonb, jsonb, bigint, int, int, text), ps_leave_group(uuid, text)
      to anon, authenticated';
  end if;
end $$;

notify pgrst, 'reload schema';
