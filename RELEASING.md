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

## Mod ko Modrinth / CurseForge par publish karna
Ye sirf in-game mod (menu + HUD) ke liye hai. Launcher ka release upar wale steps se hi hota hai. Workflow haath se chalta hai: GitHub -> Actions -> **Publish mod** -> Run workflow.

1. **Project banao** (ek baar, apne account se):
   - Modrinth: modrinth.com -> Dashboard -> Create a project (type: Mod). Project id Settings mein milta hai.
   - CurseForge: authors.curseforge.com -> Create Project (Mods). Project id project page par "About Project" mein dikhta hai.
   - Pehla upload dono jagah approval/review mein jaata hai.
2. **Token banao**:
   - Modrinth: Settings -> Personal access tokens (scopes: Create versions).
   - CurseForge: authors.curseforge.com/account/api-tokens.
3. **GitHub mein daalo** (repo -> Settings -> Secrets and variables -> Actions):
   - Secrets: `MODRINTH_TOKEN`, `CURSEFORGE_TOKEN`
   - Variables: `MODRINTH_ID`, `CURSEFORGE_ID`
   - Jis site ka token aur id dono nahi hai, wo site skip ho jaati hai.
4. **Run workflow**: Minecraft versions chuno (jaise `1.21.11 1.21.10 1.21.9`) aur changelog likho. Jo version compile nahi hota wo upload nahi hota.
