# Online play — one-time setup (about 10 minutes)

Online play uses a free **Supabase** database to share teams, results and replays between friends' phones.
Only one person (the group's host) does this once. Friends just install the app and join with an invite code.

## 1. Create the database
1. Go to https://supabase.com and sign up (free plan).
2. **New project** → name it `pokemon-showdown`, pick any database password (you won't need it again), choose the region closest to you (e.g. *West US*), and create it. Wait a minute or two while it sets up.

## 2. Install the game's tables
1. In the project, open **SQL Editor** → **New query**.
2. Copy everything in [`supabase-setup.sql`](supabase-setup.sql), paste it in, and press **Run**. You should see "Success. No rows returned".

## 3. Connect the app
1. Open **Project Settings → API Keys** (or **Connect**).
2. Copy the **Project URL** (looks like `https://abcd1234.supabase.co`) and the **publishable** key (starts `sb_publishable_…`; older projects call it the `anon` `public` key).
3. Put them in [`www/config.js`](../www/config.js), commit, and the GitHub Action builds a new APK at the usual download link.

The publishable key is designed to be public. The database refuses direct reads and writes; the app can only call the game's own functions, and every player's phone keeps a private key so nobody can change anyone else's team.

## Playing
- Tap the 🌐 globe on the main screen → **Create a group** (host) or **Join a group** with the invite code.
- **Set your team**: the 6 Pokémon friends will battle against (you also fight with it).
- Tap **Battle** next to a friend. The result goes on the leaderboard, and anyone in the group can **Replay** it — same seed, same fight.

## Good to know
- Free Supabase projects **pause after 7 days with no activity**. If the app says it can't reach the server, open the Supabase dashboard and press **Restore project**.
- Everyone should use the same app version; the leaderboard marks players on an older version.
- Uninstalling the app (or clearing its data) loses that phone's player key. Joining again with the same name won't work — pick a new name, or leave the group first.
