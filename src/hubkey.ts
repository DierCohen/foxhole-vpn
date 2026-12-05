// The key hub.json is sealed with (hub.ts): base64 of 32 bytes, or null, a build without it, which has no hub. It's
// never written here, as the repo is public: the build's last step (hub-key.mjs) writes it into dist/hubkey.js, from
// the repository's secret FOXHOLE_HUB_KEY (release.yml) or the developer's ~/.foxhole-release/hub.key, so only the
// apps built with it carry it.
export const HUB_KEY: string | null = null;
