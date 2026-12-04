# Tests
    npm test
Runs against fake local servers (fake Mojang / Fabric / Modrinth) and a mocked Electron, so no internet is needed.
They do NOT replace trying the real app: real Mojang/Fabric/Modrinth servers and the real window are only tested by running it.
`ui_smoke.js` is a manual helper (see the top of the file): it renders the real UI code against a tiny fake DOM.
