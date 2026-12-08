// Build-time settings Vite reads from the environment or a .env file.
interface ImportMetaEnv {
  /** The high-scores Lambda function URL. Unset means no shared table (see datastore.ts). */
  readonly VITE_HIGH_SCORES_URL?: string;
}
