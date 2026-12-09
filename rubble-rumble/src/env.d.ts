// Build-time settings Vite reads from the environment or a .env file.
interface ImportMetaEnv {
  /**
   * The deployed room server, e.g. `wss://rubble-rumble.<subdomain>.workers.dev`. Read by production
   * builds only (see lobby/serverUrl.ts).
   */
  readonly VITE_RUBBLE_RUMBLE_URL?: string;
}
