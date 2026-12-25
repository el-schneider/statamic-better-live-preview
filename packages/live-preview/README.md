# @el-schneider/statamic-better-live-preview

Click-to-edit in Statamic's Live Preview for headless frontends. Needs the [Better Live Preview](https://github.com/el-schneider/statamic-better-live-preview) addon on the Statamic site.

```bash
npm install @el-schneider/statamic-better-live-preview
```

```js
import { enableLivePreview } from '@el-schneider/statamic-better-live-preview';

// In the browser, once the page has rendered, with the URL of your Statamic site.
// Outside the Live Preview frame it does nothing.
const stop = enableLivePreview({ cpOrigin: 'https://cms.example.com' });
```

Setup, options and framework examples: https://github.com/el-schneider/statamic-better-live-preview/blob/main/docs/headless.md
