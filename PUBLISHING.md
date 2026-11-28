# Publishing Hyderabad 3D to Google Play and the App Store

Everything below is one-time setup, in this order. The parts only you can do (accounts, payments, signing) are marked **you**.
Rough timeline: map + first builds in a day; Play internal test in a day; production depends on the account type (step 5).

---

## 1. Put the code on GitHub (**you**, 5 min)
1. Create an empty private repo, e.g. `hyderabad3d`.
2. Unzip this project and push it:
   ```bash
   cd hyderabad3d && git init && git add . && git commit -m "Hyderabad 3D v0.1.0" \
     && git branch -M main && git remote add origin git@github.com:<you>/hyderabad3d.git && git push -u origin main
   ```

## 2. Map tiles on Cloudflare R2 (**you**: 2 dashboard steps; CI does the rest)
1. Cloudflare dashboard → **R2** → enable R2 for the account (one time; the free tier covers 10 GB, and all of GHMC is expected to be a few hundred MB).
2. My Profile → **API Tokens** → Create token → *Create custom token*: permission **Account · Workers R2 Storage · Edit**, for your account. Copy the token.
3. GitHub repo → Settings → Secrets and variables → Actions → add two secrets:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the Account ID (dashboard home → right sidebar, or the URL after `dash.cloudflare.com/`)
4. Actions → **Bake map tiles** → Run workflow. The first run creates the `hyd3d-tiles` bucket, turns on its public URL, derives upload keys from the token and prints the tile URL in the run summary.
   - Quick test first: `place` = `17.3616,78.4747`, `radius` = `2` (25 tiles around Charminar, ~10 min).
   - Then run it again with `place` empty for all of GHMC (~1,560 tiles; a few hours the first time, cached after).

The game builds look the tile URL up with the same token, so there's nothing to copy by hand. Optional: set a `TILE_BASE_URL` repository *variable* to override it, e.g. once you connect a custom domain such as `tiles.hyderabad3d.in` (recommended before launch: the free `r2.dev` URL is rate-limited and meant for testing).

To refresh the map later (OSM changes daily), re-run with **refresh** ticked. Players get the new tiles automatically: the app clears its tile cache when the manifest's build date changes.

## 3. Open the game in Unity (**you**, optional but recommended before CI)
1. Install Unity Hub → Unity **6000.0.85f1** (Unity 6 LTS) with *Android Build Support* (incl. OpenJDK + SDK/NDK) and *iOS Build Support*.
2. Open the `unity/` folder. Menu **Hyderabad 3D → Set up project**. This creates the scene and all player settings.
3. Put the tile URL from the bake run summary into `Assets/Scripts/Geo.cs` (`GameConfig.TileBaseUrl`) for local testing (CI does this automatically).
4. Press Play. Keyboard: W/A/S/D, Space = drift, Shift = boost, C = camera, R = back on road.
5. Plug in an Android phone with USB debugging and use File → Build Profiles → Android → **Build and Run** to try it on a device.

The scripts already compile in CI (*C# compile check*). If something looks or feels wrong when you press Play, send me a screenshot or the Console output.

## 4. Unity licence for CI (**you**)
game-ci needs your (free) Unity Personal licence. Follow https://game.ci/docs/github/activation and add secrets:
`UNITY_LICENSE` (contents of the `.ulf` file), `UNITY_EMAIL`, `UNITY_PASSWORD`.

## 5. Google Play (**you**: account + first upload)
**Account type matters.** New *personal* Play accounts must run a closed test with at least 12 testers for 14 continuous days before production. *Organisation* accounts skip that. Since you have Mockman.ai Private Limited, registering the Play account as an organisation avoids the wait — it needs a free D-U-N-S number for the company, which can take a few weeks to issue, so apply for it now. You can use the same D-U-N-S for Apple.

1. Create the Play Console account ($25 one-time), as organisation if you go that route.
2. **Upload key** (keep it forever, back it up):
   ```bash
   keytool -genkeypair -v -keystore upload.keystore -alias hyd3d -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 upload.keystore > upload.keystore.b64     # macOS: base64 -i upload.keystore
   ```
   Secrets: `ANDROID_KEYSTORE_BASE64` (file contents), `ANDROID_KEYSTORE_PASS`, `ANDROID_KEYALIAS_NAME` (= `hyd3d`), `ANDROID_KEYALIAS_PASS`.
3. Actions → **Build Android** → version `0.1.0`, versionCode `1`. Download the `.aab` artifact.
4. Play Console → Create app → *Hyderabad 3D*, Game, Free. Use **Play App Signing** (default).
5. Testing → Internal testing → Create release → upload the `.aab` (the first upload must be manual).
6. Fill in: store listing (`store/listing.md`, icon, feature graphic, screenshots), content rating, data safety (*no data collected*), privacy policy URL, target audience (13+ recommended for a driving game), ads = none.
7. Later uploads from CI: create a Google Cloud service account with access to the Play Console app, add its JSON key as `PLAY_SERVICE_ACCOUNT_JSON`, then run **Build Android** with *publish* ticked → internal track.
8. Promote internal → closed (if personal account: 12+ testers, 14 days) → production.

## 6. App Store (**you**: account; CI does the build)
1. Apple Developer Program ($99/year) — as an organisation with the D-U-N-S number, or as an individual.
2. Certificates, IDs & Profiles → Identifiers → register App ID `in.hyderabad3d.game`.
3. App Store Connect → My Apps → **+** → New app with that bundle ID.
4. Users and Access → Integrations → App Store Connect API → generate a key with **Admin** access (needed for cloud signing). Secrets:
   `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (contents of the `.p8`), `APPLE_TEAM_ID`.
5. Actions → **Build iOS** → tick *testflight*. The build appears in TestFlight after processing (~15–30 min).
6. Fill in the listing (same copy), App Privacy = *Data Not Collected*, age rating 4+, screenshots (6.9" iPhone), then submit for review.

No Mac? The `xcode-project` job builds on Linux and the `testflight` job uses a GitHub-hosted Mac, so you never need one.

## 7. Before you press "publish"
- [ ] **Bundle ID**: `in.hyderabad3d.game` is a placeholder and can never change after the first upload. Change it in `unity/Assets/Editor/BuildScript.cs` **and** `.github/workflows/build-android.yml` if you want e.g. `ai.mockman.hyderabad3d`.
- [ ] Drive each race once and adjust checkpoint coordinates in `Geo.cs` if any land somewhere odd (they're approximate and snap to the nearest road).
- [ ] Screenshots from a real device (landscape).
- [ ] Privacy policy hosted at a public URL.
- [ ] Test on a low-end Android (2–3 GB RAM) at *Low* graphics.
