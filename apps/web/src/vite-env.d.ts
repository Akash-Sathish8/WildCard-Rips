/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The API's origin, e.g. https://api.ripwildcard.com. Default http://localhost:4000. */
  readonly VITE_API_BASE_URL?: string;
  /** Development only: the region the local API assumes (X-Dev-Region). Default US-NC. */
  readonly VITE_DEV_REGION?: string;
  /** Google OAuth web client id (the OpenID Connect popup). Unset hides "Continue with Google". */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** MapKit JS token (domain-restricted). Unset: the address form has no suggestions. */
  readonly VITE_MAPKIT_TOKEN?: string;
  /** Whop's environment for the embedded checkout: `production` on app.ripwildcard.com; anything else is the sandbox. */
  readonly VITE_WHOP_ENV?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
