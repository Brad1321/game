`www/firebase.js` is the Firebase JS SDK (Auth + Firestore Lite) bundled from `entry.js`, so the app works without loading code from the internet.
Rebuild: `npm i firebase esbuild && npx esbuild entry.js --bundle --minify --format=iife --target=es2019 --outfile=../../www/firebase.js`
