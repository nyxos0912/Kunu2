/**
 * Central in-code application configuration (no environment variables required).
 * Render.com automatically detects the bound port when listening on 0.0.0.0.
 */
export const APP_CONFIG = {
  /** HTTP & Socket.IO server listen port. */
  serverPort: 3000,
  /** Bind interface for container hosts like Render.com. */
  serverHost: '0.0.0.0',
  /** Allow cross-origin Socket.IO connections when needed. */
  corsOrigin: true as boolean | string[],
  /** Special invite route that auto-joins as the Birthday Boy named Kunnu. */
  birthdayBoyPath: '/kunu',
  birthdayBoyName: 'Kunnu',
} as const;
