/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The API's origin, e.g. https://api.ripwildcard.com. Default http://localhost:4000. */
  readonly VITE_API_BASE_URL?: string;
  /** Development only: the region the local API assumes (X-Dev-Region). Default US-NC. */
  readonly VITE_DEV_REGION?: string;
  /** Google OAuth web client id (the OpenID Connect popup). Unset hides "Continue with Google". */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Sign in with Apple Services ID (the API's APPLE_WEB_CLIENT_ID). Unset hides "Continue with Apple". */
  readonly VITE_APPLE_SERVICES_ID?: string;
  /** MapKit JS token (domain-restricted). Unset: the address form has no suggestions. */
  readonly VITE_MAPKIT_TOKEN?: string;
  /** Whop's checkout: `production` on app.ripwildcard.com, else sandbox (test cards). */
  readonly VITE_WHOP_ENV?: 'production' | 'sandbox';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
