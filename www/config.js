// Online play server (Firebase project "pokemonshowdown-3e934").
// These values are meant to be public; the Firestore security rules protect the data.
window.SHOWDOWN_CONFIG = {
  firebase: {
    apiKey: "AIzaSyCBGVNy18Qad42JjMR0bwNyFyhxwFXTfIA",
    authDomain: "pokemonshowdown-3e934.firebaseapp.com",
    projectId: "pokemonshowdown-3e934",
    appId: "1:415899383822:web:38d95402676fcfac6ea45f"
  },
  // One shared players list for everyone with the app.
  globalGroup: "PKMN26", // shared players list (started fresh with v5, when the signing key changed)
  // Tap-to-pick usernames on the first-run screen (hidden once taken).
  suggestedNames: ["Tall Guy", "Steamy Boy", "Sammy Spenny"]
};
