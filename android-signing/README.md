`showdown.keystore` signs every APK build so phones accept new versions as updates (Android refuses an update signed with a different key).
It's a PKCS12 keystore, alias `androiddebugkey`, password `android`, valid until 2056.

It's in the repo so the GitHub Action can use it. Because the repo is public, someone could in theory sign a fake update with it — only install the APK from this repo's release link.
To use a private key instead, add a repository secret `SIGNING_KEYSTORE_B64` (the keystore, base64-encoded); the workflow prefers it. Changing keys means everyone uninstalls once.
