/**
 * The entry InjectOverlay inlines into Live Preview pages: starts the overlay with the config
 * script it writes before </body>. The npm package starts overlay.ts itself, headless.
 */
import { readConfig, start } from './overlay';
import { parseConfig } from './overlay-model';

const config = parseConfig(readConfig());

if (config && window.parent !== window) start(config);
