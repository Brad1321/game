// Run after `npx cap add android`: applies everything the generated Android project needs.
// Fails loudly if a plugin or template changes, rather than shipping an app with silent notification problems.
import fs from "node:fs";
const edit = (p, fn) => { const a = fs.readFileSync(p, "utf8"), b = fn(a); if (a === b) throw new Error("nothing changed in " + p); fs.writeFileSync(p, b) };
const swap = (s, a, b) => { if (!s.includes(a)) throw new Error("not found: " + a); return s.replace(a, b) };

edit("android/app/src/main/AndroidManifest.xml", s => {
  s = swap(s, 'xmlns:android="http://schemas.android.com/apk/res/android"', 'xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools"');
  s = swap(s, 'android:name=".MainActivity"', 'android:name=".MainActivity" android:screenOrientation="portrait"');
  // Tapping a notification opens the app through this action.
  s = swap(s, "</activity>", '    <intent-filter>\n                <action android:name=".NOTIFICATION_CLICKED" />\n                <category android:name="android.intent.category.DEFAULT" />\n            </intent-filter>\n        </activity>');
  // The background-runner plugin asks for location and exact alarms; this app uses neither.
  const drop = ["ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "SCHEDULE_EXACT_ALARM"].map(x => `    <uses-permission android:name="android.permission.${x}" tools:node="remove" />`).join("\n");
  return swap(s, "</manifest>", drop + "\n</manifest>");
});
edit("android/app/build.gradle", s => swap(s, "flatDir{", "flatDir{\n        dirs '../../node_modules/@capacitor/background-runner/android/src/main/libs', 'libs'"));

const api = "node_modules/@capacitor/background-runner/android/src/main/java/io/ionic/backgroundrunner/plugin/api/";
// The plugin has a channelId field but never reads it.
edit(api + "Notification.kt", s => s.includes('optString("channelId"') ? s + "\n" : swap(s, '        actionTypeId = jsonObject.optString("actionTypeId", null)', '        actionTypeId = jsonObject.optString("actionTypeId", null)\n        channelId = jsonObject.optString("channelId", null)'));
// It also adds two unused channels called "Default" and "Badge" to the app's notification settings.
edit(api + "Notifications.kt", s => s.includes("// channels: app") ? s + "\n" : swap(s, "        this.createNotificationChannel()\n        this.createBadgeNotificationChannel()", "        // channels: app creates its own (www/js/notify.js)"));

fs.mkdirSync("android/app/src/main/res/drawable", { recursive: true });
fs.copyFileSync("resources/ic_stat_ball.xml", "android/app/src/main/res/drawable/ic_stat_ball.xml");
console.log("Android project set up");
