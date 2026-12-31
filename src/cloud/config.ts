import { Platform } from 'react-native';

/**
 * Where the ladder lives: the Padel Elregala server on Cloudflare. The web app is served by that same server,
 * so in a browser the address is simply this site.
 */
export const API_URL: string = process.env.EXPO_PUBLIC_API || (Platform.OS === 'web' ? '' : 'https://padel-elregala.rnker-web.workers.dev');

/** This app's build number. When the ladder's `min_build` in the database is higher, the app asks for an update. */
export const BUILD = 21;
