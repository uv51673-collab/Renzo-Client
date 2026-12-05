# Renzo Client - release kaise kare (Hinglish)

## Ek baar ka setup
1. GitHub par 2 repo banao:
   - `renzo-client`  -> PRIVATE (ye source code)
   - `renzo-client_` -> PUBLIC (sirf installers; users ke launcher yahin se update check karte hain)
   (dusre naam rakhna ho to renzo-client repo > Settings > Variables > Actions > `RELEASES_REPO` me naam daalo)
2. Token banao: GitHub > Settings > Developer settings > Fine-grained tokens > Generate.
   - Repository access: sirf `renzo-client_`
   - Permissions: Contents = Read and write
3. renzo-client repo > Settings > Secrets and variables > Actions > New secret:
   Name `RELEASES_TOKEN`, Value = wo token.
4. Source push karo (is folder me):
   git init && git add -A && git commit -m "Renzo Client"
   git branch -M main
   git remote add origin git@github.com:<TUMHARA-USERNAME>/renzo-client.git
   git push -u origin main

## Har release
1. package.json me "version" badhao (0.1.0 -> 0.1.1). Har release me badhana zaroori hai.
2. `renderer/home.js` ke upar RENZO_NOTES me "What's new" text daalo .
3. git add -A && git commit -m "v0.1.1" && git tag v0.1.1 && git push && git push --tags
4. GitHub > renzo-client > Actions me build dekho (~10 min). Hone par renzo-client_ > Releases me
   RenzoClient-Setup.exe, RenzoClient.AppImage, RenzoClient.deb, latest.yml, latest-linux.yml dikhengi.

## Dhyan
- Tag aur package.json version same hona chahiye (workflow check karta hai).
- Token launcher ke andar kabhi mat daalna; wo sirf GitHub Secrets me rehta hai.
- .deb auto-update nahi hota; Windows .exe aur Linux AppImage hote hain.
- Pehli updater wali build users ko ek baar manually install karni padegi.
- Fabric mod jar assets/mods me bundle karke commit karo (tools/bundle-frost-mod.py), warna Right Shift menu nahi aayega.

## Mod apne aap bundle hota hai
Release workflow mod/ ko build karke jar launcher me bundle kar deta hai (assets/mods). Isliye Fabric launch par Fabric API + Renzo menu + skin mod
users ke PC par apne aap install ho jaate hain. Mod ka version mod/gradle.properties (mod_version) me badlo.
Mod sirf us Minecraft version ke liye bundle hota hai jo mod/gradle.properties me hai (abhi 1.21.11).
