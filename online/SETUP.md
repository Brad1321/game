# Online play — one-time Firebase setup (about 10 minutes, free)

Online play uses Firebase on the free **Spark** plan: **Cloud Firestore** stores teams and battles, and **Anonymous sign-in** gives each phone a private player ID without anyone making an account. No credit card and no SQL Connect / Cloud SQL needed.

Only the host does this once. Friends just install the app and join with an invite code.

## 1. Turn on anonymous sign-in
Firebase console → **Security → Authentication** (older menus: **Build → Authentication**) → **Get started** → **Sign-in method** tab → **Anonymous** → **Enable** → **Save**.

## 2. Create the database
**Databases & Storage → Firestore Database** → **Create database**.
- Edition: **Standard**. Database ID: leave as **(default)**.
- Location: one near you, e.g. `northamerica-northeast1 (Montréal)` or `us-west1 (Oregon)`. This can't be changed later.
- Choose **Start in production mode** → **Create**.

## 3. Add the security rules
_Updated for v6 (games now carry a legendaries setting and an in-progress flag). If you published rules before, paste and publish them again._

In Firestore, open the **Rules** tab, delete what's there, paste everything from [`firestore.rules`](firestore.rules), and press **Publish**.

## 4. Get the app's config
**Project Overview** → **+ Add app** → the **Web** icon (`</>`) → nickname `showdown-app` → **Register app** (skip Hosting).
Copy the `firebaseConfig` values (`apiKey`, `authDomain`, `projectId`, `appId`) into [`www/config.js`](../www/config.js), commit, and the GitHub Action builds a new APK at the usual download link.

These config values are designed to be public — the security rules protect the data:
- Groups can only be found with their 6-letter invite code; only members see players and battles.
- You can only change your own team, and a recorded battle must use both players' saved teams.

## Playing
- The first time the app opens it asks for a **username** (tap a suggestion or type one). That puts you on the **Players** list everyone shares — no rooms or codes. Change it any time with **Edit** on the Battles screen.
- The 🌐 button opens **Battles**; its red badge counts battle requests, your moves and new results.
- Tap **Challenge** next to a player, choose **Take turns** or **Auto battle** (and whether legendaries are allowed), and pick a lineup for that one battle. It's locked once sent, and your friend can't see it.
- Your friend sees it under **Battle requests**, taps **Accept**, and locks in their own lineup.
  - **Take turns:** each of you picks a move whenever you open the app; the turn plays out once you've both picked.
  - **Auto battle:** the CPU fights both lineups straight away; you both see the result under **Results**.
- Several battles can run at once. Lineups are revealed on the result screen; anyone in a battle can **Replay** it. **Forfeit** ends a turn-by-turn battle early.
- Config lives in `www/config.js`: the Firebase keys, `globalGroup` (the shared players list) and `suggestedNames` for the first-run screen.

## Notifications

In **Battles → Turn on notifications** (Android asks once). Each phone then checks for battles about every 15 minutes, even with the app closed, and tells you about:
- a new challenge, or a turn waiting for your move
- reminders if it's still waiting after 1, 3, 5 and 7 days (none sent between 22:00 and 08:00; they wait until morning)

They aren't instant: Android decides exactly when a check runs. If they arrive late, open the phone's Settings → Apps → Pokémon Showdown → Battery and choose **Unrestricted**. "Force stop" turns the checks off until the app is opened again. No Firebase changes and no paid plan are needed.

## Good to know
- Free limits are 50,000 reads and 20,000 writes per day. The app only downloads games that are still in progress (finished ones are kept on the phone), so usage stays small however many games you play.
- Firebase projects on Spark don't pause when idle.
- Everyone should use the same app version; the members list marks friends on an older one.
- Uninstalling the app (or clearing its data) gives that phone a new player ID. Leave the group first if you can; otherwise rejoin with a different name.

## Installing updates
Every APK is signed with the same key (`android-signing/`), so a new version installs straight over the old one and keeps your username. The very first install of v5 needs the old app uninstalled once, because earlier builds were each signed with a different temporary key.
