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
_Updated for v4 (challenge games). If you published rules before, paste and publish them again._

In Firestore, open the **Rules** tab, delete what's there, paste everything from [`firestore.rules`](firestore.rules), and press **Publish**.

## 4. Get the app's config
**Project Overview** → **+ Add app** → the **Web** icon (`</>`) → nickname `showdown-app` → **Register app** (skip Hosting).
Copy the `firebaseConfig` values (`apiKey`, `authDomain`, `projectId`, `appId`) into [`www/config.js`](../www/config.js), commit, and the GitHub Action builds a new APK at the usual download link.

These config values are designed to be public — the security rules protect the data:
- Groups can only be found with their 6-letter invite code; only members see players and battles.
- You can only change your own team, and a recorded battle must use both players' saved teams.

## Playing
- Tap the 🌐 globe → **Create a group** (host) or **Join a group** with the invite code. Everyone who joins is on the **Members** list.
- Tap **Challenge** next to a friend, choose **Take turns** or **Auto battle**, and pick a lineup for that one game. It's locked once sent, and your friend can't see it.
- Your friend sees the challenge under **Games**, taps **Accept**, and locks in their own lineup.
  - **Take turns:** each of you picks a move whenever you open the app; the turn plays out once you've both picked. Your games stay open — come back any time.
  - **Auto battle:** the CPU fights both lineups straight away and you both watch the same result.
- You can have several games going at once. Lineups are revealed on the result screen when a game ends; anyone in the game can **Replay** it.
- **Forfeit** ends a turn-by-turn game early.

## Good to know
- Free limits are 50,000 reads and 20,000 writes per day — far more than a group of friends uses.
- Firebase projects on Spark don't pause when idle.
- Everyone should use the same app version; the members list marks friends on an older one.
- Uninstalling the app (or clearing its data) gives that phone a new player ID. Leave the group first if you can; otherwise rejoin with a different name.
